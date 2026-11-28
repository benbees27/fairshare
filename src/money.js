// Money logic. All amounts are integer minor units (cents), never floats, so totals always add up.

const MAX = 1_000_000_000_00; // 1 billion

/** "1,234.56" / "12" / "$9.5" → cents, or null if it isn't a sensible positive amount. */
export function parseAmount(input) {
  const s = String(input).trim().replace(/[\s$€£¥₹]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return cents > 0 && cents <= MAX ? cents : null;
}

/**
 * Split `total` cents by `weights` so the parts are whole cents that add up exactly.
 * Leftover cents go to the largest fractional remainders (ties: earlier people first).
 */
export function splitCents(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error('split needs at least one person with a positive share');
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).filter(([, i]) => weights[i] > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k][1]]++;
  return parts;
}

/** Net balance per person: positive = is owed money, negative = owes money. Always sums to 0. */
export function balances(state) {
  const bal = state.people.map(() => 0);
  for (const e of state.expenses) {
    bal[e.payer] += e.amount;
    splitCents(e.amount, e.weights).forEach((share, i) => (bal[i] -= share));
  }
  return bal;
}

/** Total each person consumed (excluding repayments). */
export function spending(state) {
  const spent = state.people.map(() => 0);
  for (const e of state.expenses) if (!e.payment) splitCents(e.amount, e.weights).forEach((s, i) => (spent[i] += s));
  return spent;
}

/**
 * Turn balances into payments. Greedy largest-debtor → largest-creditor needs at most n−1
 * transfers (the true minimum is NP-hard; greedy is what Splitwise-style apps use).
 */
export function settle(bal) {
  const debtors = bal.map((v, i) => ({ i, v: -v })).filter((x) => x.v > 0);
  const creditors = bal.map((v, i) => ({ i, v })).filter((x) => x.v > 0);
  const transfers = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.v - a.v || a.i - b.i);
    creditors.sort((a, b) => b.v - a.v || a.i - b.i);
    const d = debtors[0];
    const c = creditors[0];
    const amount = Math.min(d.v, c.v);
    transfers.push({ from: d.i, to: c.i, amount });
    d.v -= amount;
    c.v -= amount;
    if (!d.v) debtors.shift();
    if (!c.v) creditors.shift();
  }
  return transfers;
}

export function formatMoney(cents, currency = 'USD', locale = undefined) {
  // shortcut: amounts are always stored with 2 decimals, so zero-decimal currencies (JPY) just round for display.
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/** CSV export. Cells that spreadsheets would run as formulas are neutralised with a leading quote. */
export function toCsv(state) {
  const cell = (v) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Date', 'Description', 'Paid by', 'Amount', ...state.people.map((p) => `Share: ${p}`)]];
  for (const e of state.expenses) {
    const shares = splitCents(e.amount, e.weights);
    rows.push([e.date, e.desc, state.people[e.payer], (e.amount / 100).toFixed(2), ...shares.map((s) => (s / 100).toFixed(2))]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
