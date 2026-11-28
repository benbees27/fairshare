# fairshare
**Live: [https://benbees27.github.io/fairshare/](https://benbees27.github.io/fairshare/)**

Split shared costs for a trip, flat or dinner, then settle up with the fewest payments. No sign-up and no server: **the link is the ledger**.

![fairshare](docs/screenshot.jpg)

## Features

- People, expenses, who paid, and who shared each cost: split **equally** or by **shares** (someone pays double, someone skips dinner)
- **Settle up**: the list of payments that clears every balance, at most *n−1* transfers. "Mark paid" records the repayment.
- Balances chart, total spent per person, 18 currencies with locale formatting
- **Share by link**: the whole ledger is compressed into the URL (a 4-person trip is about 300 characters). Also autosaves in the browser.
- **Export CSV** with a per-person share column for every expense
- Light/dark, keyboard accessible, works on phones

## The money is exact

- Amounts are stored as **integer cents**, never floating point.
- `splitCents` uses the largest-remainder method, so €100 between 3 is 33.34 / 33.33 / 33.33 and the parts always add up exactly (property-tested over 500 random splits).
- `balances` always sum to zero, and `settle` uses a greedy largest-debtor/largest-creditor match. That is provably at most *n−1* transfers; finding the absolute minimum is NP-hard. It's property-tested to clear every balance over 300 random groups.
- CSV export neutralises cells starting with `= + - @`, so a malicious description can't run as a spreadsheet formula.
- Shared links are validated on load (payer indexes, split weights, sizes), so a tampered link is rejected with a clear message instead of corrupting the ledger.

## Run / deploy

```
npm start      # python -m http.server 8793 → http://127.0.0.1:8793
npm test       # parsing, exact splits, balances, settle-up, repayments, CSV safety, link round-trip
```

Static site with no build step and no dependencies. Uses `CompressionStream` (all current browsers).

## Privacy note

There is no backend. A ledger exists only in your browser and in the links you share, so anyone you send the link to can read it.
