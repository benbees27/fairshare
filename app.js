import { parseAmount, splitCents, balances, settle, spending, formatMoney, toCsv } from './src/money.js';
import { encode, decode, validate } from './src/share.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const STORE = 'fairshare-ledger';

let state = { name: '', currency: 'USD', people: [], expenses: [] };
let useShares = false;
const money = (c) => formatMoney(c, state.currency);

async function load() {
  const m = location.hash.match(/^#l=([\w-]+)$/);
  if (m) {
    try {
      return await decode(m[1]);
    } catch (e) {
      alert(`${e.message} Starting from your last saved ledger instead.`);
    }
  }
  try {
    const saved = localStorage.getItem(STORE);
    if (saved) return validate(JSON.parse(saved));
  } catch {
    /* corrupt local copy: start fresh */
  }
  return state;
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const link = await encode(state);
    history.replaceState(null, '', state.people.length ? `#l=${link}` : location.pathname);
    localStorage.setItem(STORE, JSON.stringify({ v: 1, n: state.name, c: state.currency, p: state.people, e: state.expenses.map((e) => [e.desc, e.amount, e.payer, e.weights, e.date, e.payment ? 1 : 0]) }));
  }, 150);
}

function render() {
  $('#ledger-name').value = state.name;
  $('#currency').value = state.currency;
  const n = state.people.length;

  // People
  $('#people').innerHTML = n
    ? state.people.map((p, i) => `<li>${esc(p)}<button class="x" data-remove-person="${i}" aria-label="Remove ${esc(p)}">×</button></li>`).join('')
    : '<li class="empty" style="border:0;padding:0">Add everyone who shares costs. <button class="link" id="example">Or load an example trip</button></li>';

  // Expense form
  $('#expense-card').hidden = n < 2;
  const prevPayer = $('#payer').value;
  $('#payer').innerHTML = state.people.map((p, i) => `<option value="${i}">${esc(p)}</option>`).join('');
  if (prevPayer && prevPayer < n) $('#payer').value = prevPayer;
  const prevSplit = [...document.querySelectorAll('#split [data-w]')].map((el) => (el.type === 'checkbox' ? (el.checked ? 1 : 0) : Number(el.value)));
  $('#split').innerHTML = state.people
    .map((p, i) => {
      const w = prevSplit.length === n ? prevSplit[i] : 1;
      return useShares
        ? `<label><input type="number" min="0" max="100" step="0.5" value="${w}" data-w="${i}" aria-label="Shares for ${esc(p)}"> ${esc(p)}</label>`
        : `<label><input type="checkbox" ${w > 0 ? 'checked' : ''} data-w="${i}"> ${esc(p)}</label>`;
    })
    .join('');
  $('#toggle-shares').textContent = useShares ? 'split equally' : 'use shares';

  // Settle up
  const bal = balances(state);
  const transfers = settle(bal);
  $('#transfers').innerHTML = !state.expenses.length
    ? '<li class="empty">Add an expense and the payments needed to even things out will show here.</li>'
    : transfers.length
      ? transfers
          .map((t, k) => `<li><span><b>${esc(state.people[t.from])}</b> pays <b>${esc(state.people[t.to])}</b></span><span class="amt">${money(t.amount)}</span><button class="small ghost" data-paid="${k}">Mark paid</button></li>`)
          .join('')
      : '<li class="done">✓ Everyone is settled up.</li>';

  // Balances
  const spent = spending(state);
  const max = Math.max(1, ...bal.map(Math.abs));
  $('#total').textContent = state.expenses.length ? `total spent ${money(spent.reduce((a, b) => a + b, 0))}` : '';
  $('#balances').innerHTML = state.people
    .map((p, i) => {
      const v = bal[i];
      const w = (Math.abs(v) / max) * 50;
      const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
      return `<li title="${esc(p)} spent ${money(spent[i])} in total"><span>${esc(p)}</span><span class="bar">${v ? `<i class="${cls}" style="width:${w}%"></i>` : ''}</span><span class="val ${cls}">${v > 0 ? '+' : ''}${money(v)}</span></li>`;
    })
    .join('');

  // Expenses
  $('#expenses').innerHTML = state.expenses.length
    ? state.expenses
        .map((e, k) => ({ e, k }))
        .reverse()
        .map(({ e, k }) => {
          const who = e.weights.map((w, i) => (w > 0 ? state.people[i] : null)).filter(Boolean);
          const split = e.payment ? '' : who.length === n && new Set(e.weights).size === 1 ? 'split equally' : `split: ${who.join(', ')}`;
          return e.payment
            ? `<li class="payment"><span class="what">💸 ${esc(state.people[e.payer])} paid ${esc(who[0])}</span><span class="who">${esc(e.date)}</span><span class="amt">${money(e.amount)}</span><button class="x" data-remove-expense="${k}" aria-label="Delete payment">×</button></li>`
            : `<li><span class="what">${esc(e.desc)}</span><span class="who">${esc(e.date)} · ${esc(state.people[e.payer])} paid · ${esc(split)}</span><span class="amt">${money(e.amount)}</span><button class="x" data-remove-expense="${k}" aria-label="Delete ${esc(e.desc)}">×</button></li>`;
        })
        .join('')
    : '<li class="empty">No expenses yet.</li>';

  save();
}

// ---- events ----
$('#ledger-name').addEventListener('input', (e) => {
  state.name = e.target.value;
  save();
});
$('#currency').addEventListener('change', (e) => {
  state.currency = e.target.value;
  render();
});

$('#add-person').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#person-name').value.trim();
  if (!name) return;
  if (state.people.some((p) => p.toLowerCase() === name.toLowerCase())) {
    $('#person-name').setCustomValidity('That name is already in the group');
    return $('#person-name').reportValidity();
  }
  if (state.people.length >= 50) return;
  state.people.push(name);
  state.expenses.forEach((x) => x.weights.push(0)); // newcomers didn't share past costs
  $('#person-name').value = '';
  render();
});
$('#person-name').addEventListener('input', (e) => e.target.setCustomValidity(''));

$('#people').addEventListener('click', (e) => {
  if (e.target.id === 'example') return loadExample();
  const btn = e.target.closest('[data-remove-person]');
  if (!btn) return;
  const i = Number(btn.dataset.removePerson);
  const used = state.expenses.some((x) => x.payer === i || x.weights[i] > 0);
  if (used) return alert(`${state.people[i]} is part of some expenses. Delete those first.`);
  state.people.splice(i, 1);
  state.expenses.forEach((x) => {
    x.weights.splice(i, 1);
    if (x.payer > i) x.payer--;
  });
  render();
});

$('#toggle-shares').addEventListener('click', () => {
  useShares = !useShares;
  render();
});

$('#add-expense').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = $('#form-error');
  const amount = parseAmount($('#amount').value);
  if (!amount) return (err.textContent = 'Enter an amount like 42 or 42.50.');
  const weights = [...document.querySelectorAll('#split [data-w]')].map((el) => (el.type === 'checkbox' ? (el.checked ? 1 : 0) : Math.max(0, Number(el.value) || 0)));
  if (!weights.some((w) => w > 0)) return (err.textContent = 'Pick at least one person to split with.');
  err.textContent = '';
  state.expenses.push({ desc: $('#desc').value.trim(), amount, payer: Number($('#payer').value), weights, date: $('#date').value || today(), payment: false });
  $('#desc').value = '';
  $('#amount').value = '';
  $('#desc').focus();
  render();
});

$('#transfers').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-paid]');
  if (!btn) return;
  const t = settle(balances(state))[Number(btn.dataset.paid)];
  state.expenses.push({ desc: 'Repayment', amount: t.amount, payer: t.from, weights: state.people.map((_, i) => (i === t.to ? 1 : 0)), date: today(), payment: true });
  render();
});

$('#expenses').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove-expense]');
  if (btn && confirm('Delete this entry?')) {
    state.expenses.splice(Number(btn.dataset.removeExpense), 1);
    render();
  }
});

$('#share').addEventListener('click', async () => {
  clearTimeout(saveTimer);
  history.replaceState(null, '', `#l=${await encode(state)}`);
  await navigator.clipboard.writeText(location.href).catch(() => {});
  $('#share').textContent = 'Link copied ✓';
  setTimeout(() => ($('#share').textContent = 'Copy link'), 2000);
});

$('#csv').addEventListener('click', () => {
  const blob = new Blob(['﻿', toCsv(state)], { type: 'text/csv' }); // BOM so Excel reads UTF-8 names
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${(state.name || 'fairshare').replace(/[^\w -]+/g, '')}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

$('#reset').addEventListener('click', () => {
  if (state.expenses.length && !confirm('Start a new, empty ledger? Copy the link first if you want to keep this one.')) return;
  state = { name: '', currency: state.currency, people: [], expenses: [] };
  render();
});

function loadExample() {
  state = {
    name: 'Lisbon trip',
    currency: 'EUR',
    people: ['Ana', 'Ben', 'Chloé', 'Dev'],
    expenses: [
      { desc: 'Apartment (3 nights)', amount: 48000, payer: 0, weights: [1, 1, 1, 1], date: '2026-11-01', payment: false },
      { desc: 'Dinner at Taberna', amount: 10000, payer: 1, weights: [1, 1, 1, 0], date: '2026-11-02', payment: false },
      { desc: 'Car rental (Dev drove, pays double)', amount: 9000, payer: 2, weights: [1, 1, 1, 2], date: '2026-11-03', payment: false },
      { desc: 'Pastéis de nata', amount: 1260, payer: 3, weights: [1, 1, 1, 1], date: '2026-11-03', payment: false },
    ],
  };
  render();
}

$('#date').value = today();
state = await load();
render();
