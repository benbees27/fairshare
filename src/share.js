// The whole ledger fits in a link: JSON → deflate → base64url, in the URL hash (never sent to a server).

const LIMITS = { people: 50, expenses: 2000, text: 120 };

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

const toB64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function encode(state) {
  const json = JSON.stringify({
    v: 1, n: state.name, c: state.currency, p: state.people,
    e: state.expenses.map((e) => [e.desc, e.amount, e.payer, e.weights, e.date, e.payment ? 1 : 0]),
  });
  return toB64url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

/** Decode and validate. Throws a readable Error on anything malformed. */
export async function decode(text) {
  let raw;
  try {
    raw = JSON.parse(new TextDecoder().decode(await pipe(fromB64url(text), new DecompressionStream('deflate-raw'))));
  } catch {
    throw new Error('This link is damaged or incomplete.');
  }
  return validate(raw);
}

const str = (v, max = LIMITS.text) => (typeof v === 'string' ? v.slice(0, max) : '');

export function validate(raw) {
  const bad = (msg) => {
    throw new Error(`Invalid ledger: ${msg}`);
  };
  if (!raw || raw.v !== 1) bad('unknown version');
  if (!Array.isArray(raw.p) || raw.p.length > LIMITS.people) bad('people');
  if (!Array.isArray(raw.e) || raw.e.length > LIMITS.expenses) bad('expenses');
  const people = raw.p.map((p) => str(p, 40).trim() || '?');
  const currency = /^[A-Z]{3}$/.test(raw.c) ? raw.c : 'USD';
  const expenses = raw.e.map((e, k) => {
    if (!Array.isArray(e)) bad(`expense ${k + 1}`);
    const [desc, amount, payer, weights, date, payment] = e;
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1e11) bad(`amount of expense ${k + 1}`);
    if (!Number.isInteger(payer) || payer < 0 || payer >= people.length) bad(`payer of expense ${k + 1}`);
    if (!Array.isArray(weights) || weights.length !== people.length || weights.some((w) => typeof w !== 'number' || !(w >= 0) || w > 1000) || !weights.some((w) => w > 0)) {
      bad(`split of expense ${k + 1}`);
    }
    return { desc: str(desc), amount, payer, weights, date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '', payment: payment === 1 };
  });
  return { name: str(raw.n, 60), currency, people, expenses };
}
