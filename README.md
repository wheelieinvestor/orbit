# Orbit

Created by [Wheelie Investor](https://github.com/wheelieinvestor) · [Apache 2.0](LICENSE)

I built Orbit as an independent, open-source remake of the **thinkorswim desktop experience**. Pick a symbol in your watchlist, follow it across three linked charts and place a paper trade from the order ladder.

**Start with simulated data or [connect Public or Aries locally](#connect-market-data).** Orbit runs on your computer. All orders are paper trades, even with a data connection.

## Support Orbit

If you’re opening an account with one of the platforms that supplies data to the hosted version of Orbit, please use my referral links to support my work. I may receive compensation for qualifying sign-ups.

- **[Public](https://public.com/atg)** — Market data through the Public API in the hosted version. Referral link.
- **[Aries](https://try.aries.com/wheelie-investor)** — Market data and optional account and trading access in the hosted version. Paid partnership. For U.S. customers. Brokerage services provided by RAM Financial LLC (d/b/a Aries), member FINRA/SIPC.

Both links are optional. Opening an account does not connect it to Orbit automatically.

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

## Connect market data

Start Orbit with `npm start`. In the local app, choose **Connect data** on a wide desktop or open **Demo** in the top bar. You can also use **Workspace settings → Market data**.

- **Public** — Open Settings → API in Public and create a [secret key](https://public.com/api/docs/resources/authorization/create-personal-access-token). Choose **Public**, paste the key and select **Connect Public**. Orbit looks up the first eligible brokerage account locally to request market data.
- **Aries** — In Client Center, choose **API → Generate Key**. Use a [personal client](https://www.aries.com/docs/api-reference/oauth2/client-credentials) with market data and options access. Copy both the personal client ID and the one-time secret. Choose **Aries**, paste each value into its own field and select **Connect Aries**. Partner and MCP keys use different sign-in flows.

Orbit checks a SPY quote before switching the desk. Look for the provider name in the top bar. Choose it and select **Disconnect** to return to the demo or change providers. Reloading starts a fresh demo. To disable credential entry entirely, stop the server and run `npm run start:demo`.

The local connections poll for quotes, chart history, option expirations and option chains. Coverage, delays and available fields depend on your provider and permissions. Some views require additional feeds, including streaming prints and company research. **Monitor** shows your paper account. This build has no live order route.

## Where the data lives

Use a trusted build on your own computer. The browser sends credentials to the included server on `127.0.0.1`. It keeps them in memory for this session, renews short-lived tokens and contacts the selected provider over HTTPS. There is no Orbit cloud relay. See [security and privacy](SECURITY.md) for limits, timeouts and key safety.

Paper trades, layouts, notes and imported files may contain sensitive information. Keep them private, especially on shared computers. Clearing browser data can erase saved work. Paper fills are illustrative and cannot predict actual execution prices.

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
