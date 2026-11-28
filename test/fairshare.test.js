import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, splitCents, balances, settle, spending, toCsv, formatMoney } from '../src/money.js';
import { encode, decode } from '../src/share.js';

const trip = {
  name: 'Lisbon trip',
  currency: 'EUR',
  people: ['Ana', 'Ben', 'Chloé', 'Dev'],
  expenses: [
    { desc: 'Apartment', amount: 48000, payer: 0, weights: [1, 1, 1, 1], date: '2026-11-01', payment: false },
    { desc: 'Dinner', amount: 10000, payer: 1, weights: [1, 1, 1, 0], date: '2026-11-02', payment: false },
    { desc: 'Car (Dev drove, pays double)', amount: 9000, payer: 2, weights: [1, 1, 1, 2], date: '2026-11-03', payment: false },
  ],
};

test('parseAmount accepts what people type and rejects the rest', () => {
  assert.equal(parseAmount('12'), 1200);
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount(' $1,234.56 '), 123456);
  assert.equal(parseAmount('€0.01'), 1);
  for (const bad of ['', '0', '-5', '1.234', 'abc', '1e5', '12,34', '99999999999']) assert.equal(parseAmount(bad), null, bad);
});

test('splits are exact to the cent', () => {
  assert.deepEqual(splitCents(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(splitCents(1000, [2, 1]), [667, 333]);
  assert.deepEqual(splitCents(500, [1, 0, 1]), [250, 0, 250]);
  assert.deepEqual(splitCents(1, [1, 1, 1]), [1, 0, 0]);
  assert.throws(() => splitCents(100, [0, 0]));
  for (let n = 0; n < 500; n++) {
    const weights = Array.from({ length: 1 + (n % 7) }, (_, i) => ((n * 7 + i * 13) % 5) + (i === 0 ? 1 : 0));
    const total = (n * 7919) % 100_000 + 1;
    const parts = splitCents(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
    parts.forEach((p, i) => weights[i] === 0 && assert.equal(p, 0));
  }
});

test('balances sum to zero and match the trip', () => {
  const bal = balances(trip);
  assert.equal(bal.reduce((a, b) => a + b, 0), 0);
  // Ana paid 480 and consumed 120 + 33.34 (dinner's odd cent) + 18 = 171.34 → +308.66
  // Ben paid 100, consumed 120 + 33.33 + 18 = 171.33 → −71.33. Dev ate no dinner but pays double for the car.
  assert.deepEqual(bal, [30866, -7133, -8133, -15600]);
  assert.deepEqual(spending(trip), [17134, 17133, 17133, 15600]);
});

test('settle-up clears every balance in at most n-1 payments', () => {
  const transfers = settle(balances(trip));
  assert.ok(transfers.length <= trip.people.length - 1);
  assert.deepEqual(transfers, [
    { from: 3, to: 0, amount: 15600 },
    { from: 2, to: 0, amount: 8133 },
    { from: 1, to: 0, amount: 7133 },
  ]);
  for (let seed = 1; seed < 300; seed++) {
    const n = 2 + (seed % 9);
    const bal = Array.from({ length: n }, (_, i) => ((seed * 31 + i * 17) % 2001) - 1000);
    bal[n - 1] -= bal.reduce((a, b) => a + b, 0); // make it sum to zero
    const after = [...bal];
    const t = settle(bal);
    for (const { from, to, amount } of t) {
      assert.ok(amount > 0);
      after[from] += amount;
      after[to] -= amount;
    }
    assert.ok(after.every((v) => v === 0), `seed ${seed}`);
    assert.ok(t.length <= n - 1);
  }
});

test('recording a repayment moves balances toward zero', () => {
  const [first] = settle(balances(trip));
  const paid = { ...trip, expenses: [...trip.expenses, { desc: 'Repayment', amount: first.amount, payer: first.from, weights: trip.people.map((_, i) => (i === first.to ? 1 : 0)), date: '', payment: true }] };
  assert.equal(balances(paid)[first.from], 0);
  assert.equal(settle(balances(paid)).length, 2);
  assert.deepEqual(spending(paid), spending(trip), 'repayments are not spending');
});

test('CSV export escapes quotes and neutralises formulas', () => {
  const csv = toCsv({ ...trip, expenses: [{ desc: '=HYPERLINK("http://evil")', amount: 100, payer: 0, weights: [1, 1, 0, 0], date: '2026-11-04' }, { desc: 'Tapas, "the good ones"', amount: 300, payer: 1, weights: [1, 1, 1, 0], date: '2026-11-05' }] });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'Date,Description,Paid by,Amount,Share: Ana,Share: Ben,Share: Chloé,Share: Dev');
  assert.equal(lines[1], `2026-11-04,"'=HYPERLINK(""http://evil"")",Ana,1.00,0.50,0.50,0.00,0.00`);
  assert.equal(lines[2], '2026-11-05,"Tapas, ""the good ones""",Ben,3.00,1.00,1.00,1.00,0.00');
});

test('money formatting', () => {
  assert.equal(formatMoney(123456, 'USD', 'en-US'), '$1,234.56');
  assert.equal(formatMoney(-500, 'EUR', 'de-DE').replace(/\s/g, ' '), '-5,00 €');
});

test('share links round-trip, stay short, and reject tampering', async () => {
  const link = await encode(trip);
  assert.match(link, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decode(link), trip);
  assert.ok(link.length < 400, `link is ${link.length} chars`);
  await assert.rejects(decode('not-a-ledger'), /damaged/);
  const evil = { ...trip, expenses: [{ ...trip.expenses[0], payer: 9 }] };
  await assert.rejects(decode(await encode(evil)), /payer/);
  const noShares = { ...trip, expenses: [{ ...trip.expenses[0], weights: [0, 0, 0, 0] }] };
  await assert.rejects(decode(await encode(noShares)), /split/);
});
