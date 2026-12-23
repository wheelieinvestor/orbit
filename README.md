# Orbit

Created by [Wheelie Investor](https://github.com/wheelieinvestor) · [Apache 2.0](LICENSE)

I built Orbit as an independent, open-source remake of the **thinkorswim desktop experience**. Pick a symbol in your watchlist, follow it across three linked charts and place a paper trade from the order ladder.

**This version runs locally with simulated data.** You can try it without a brokerage account, API key or real money.

## Support Orbit

If you’re opening an account with one of the platforms that supplies data to the hosted version of Orbit, please use my referral links to support my work. I may receive compensation for qualifying sign-ups.

- **[Public](https://public.com/atg)** — Market data through the Public API in the hosted version. Referral link.
- **[Aries](https://try.aries.com/wheelie-investor)** — Market data and optional account and trading access in the hosted version. Paid partnership. For U.S. customers. Brokerage services provided by RAM Financial LLC (d/b/a Aries), member FINRA/SIPC.

Both links are optional. Opening an account does not enable a live connection in this simulator.

![Orbit’s Classic desktop with three simulated charts, a watchlist and a paper trading ladder](docs/desktop.png)

## Try it

Install [Node.js](https://nodejs.org/) 22.14 or newer and Git. To get a local copy, run

```sh
git clone https://github.com/wheelieinvestor/orbit.git
cd orbit
```

From the project folder, run

```sh
npm ci
npm run build
npm start
```

Open [the Classic desktop](http://127.0.0.1:4966/demo) on the same computer. Use [the compact starting layout](http://127.0.0.1:4966/) for a different view. The browser remembers saved layouts. To switch layouts, open **Workspace** and choose a preset. Stop the server with **Ctrl+C**.

1. Pick a symbol from the watchlist and compare its one-minute, five-minute and daily charts. Pin a panel to keep a second symbol in view.
2. Open **Trade** and select a bid or ask to model an order. The ticket shows its simulated value before you confirm.
3. Open **Monitor** to see paper positions and the account statement. Explore **Scan** for filters and **Tools → Strategy Lab** for historical tests.

Use **Alt+K** or **Option+K** to find a command. **Workspace → Workstation guide** explains the tools and their limits.

## Where the data lives

The included session is fixed. Charts, prices and fills are illustrative. They do not predict actual execution prices or investment results. Imported files, notes and paper trades can contain sensitive information. Keep them private, especially on shared computers. Clearing browser data can erase saved work.

This edition has no brokerage login, order gateway or production deployment. Do not put credentials in a settings file, issue or pull request. The hosted service is maintained separately. See [security and privacy](SECURITY.md).

## For contributors

The app is written in React and TypeScript. Start with the [contribution guide](CONTRIBUTING.md) for the project structure and tests.

- [Local price generator](src/fixtures/demo.ts) and [market data requests](src/fixtures/read.ts)
- [Charts and drawings](src/charts), [options](src/options) and [scanners](src/discovery)
- [Paper order engine](src/broker/engine.ts) and [strategy tools](src/strategy)

## License and credits

Copyright © 2026 Wheelie Investor. Orbit’s original code is available under the [Apache License 2.0](LICENSE). You can use, modify and distribute it, including commercially.

When distributing a modified version, include the license, mark the files you changed and preserve applicable notices, including the Wheelie Investor credit in [NOTICE](NOTICE). [Third-party components](THIRD_PARTY_NOTICES.md) retain their own licenses.

Suggested credit

> Based on [Orbit](https://github.com/wheelieinvestor/orbit) by [Wheelie Investor](https://github.com/wheelieinvestor).

TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc. [TradingView](https://www.tradingview.com/)

Orbit is independent of Charles Schwab. Product names and trademarks belong to their respective owners.
