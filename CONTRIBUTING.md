# Contributing to Orbit

Keep changes focused. A useful report includes the browser, screen size, selected layout, steps to reproduce and the expected behavior. Use the built-in simulated session.

## Development

Use Node.js 22.14 or newer and npm. Run `npm ci`, make your change and run `npm run build`. The build checks TypeScript and writes the workstation to `dist/`. Start the loopback server with `npm start`. It prints the Classic desktop URL. To use another local port, set `ORBIT_PORT` before starting the server.

- `src/main.tsx` starts the app. `src/App.tsx` arranges the workstation.
- `src/lib/workstationTransport.ts` keeps demo reads in the browser. Local connections use `src/lib/localMarkets.ts` and the loopback handler in `scripts/http.ts`.
- `shared/` defines common types and market calculations. The provider adapters in `scripts/local/` accept only validated market reads. Keep order entry in the paper engine.
- `src/broker/` models paper orders and fills. Keep the simulator separate from external accounts.
- `tests/` contains unit tests. `e2e/` exercises the compiled app, including narrow screens and detached windows.

## Before submitting

```sh
npm run format:check
npm run lint
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The browser tests start a separate local server on port 4968. To use an installed Google Chrome on macOS or Linux, run `CURRENT_TEST_BROWSER=chrome npm run test:e2e` instead of installing Chromium.

Add focused tests for changes to calculations, imports, paper orders and storage. When changing layouts, check both desktop and phone widths. Submit only source files and synthetic examples. Test provider changes with injected HTTP fixtures and synthetic data. Never use real credentials, account payloads, deployment configuration or recorded brokerage traffic in tests or pull requests. See [SECURITY.md](SECURITY.md) for private reports.

## Licensing

By default, contributions intentionally submitted for inclusion in Orbit are covered by the [Apache License 2.0](LICENSE). Keep the applicable credits in [NOTICE](NOTICE).

If a change introduces a runtime dependency or asset, include its origin, license and required notices. Only contribute material you have permission to share.
