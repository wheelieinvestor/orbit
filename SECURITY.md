# Security and privacy

Orbit starts in simulation. `npm start` also makes optional personal market data connections available on this computer. To run without credential routes, use `npm run start:demo`. All orders are simulated.

## Before entering a key

- Verify the source and dependency lockfile. Run your own trusted build on `http://127.0.0.1` and check the port printed by the local server. Never enter a key into an unfamiliar site, a shared deployment or an unreviewed fork. Do not expose this server through a tunnel, reverse proxy or LAN port.
- Use the narrowest provider permissions available. A brokerage key may authorize more than price reads, even though this application cannot place real orders. Create a dedicated key if possible. Never share it in a screenshot, issue, pull request, browser trace, shell command or settings file.
- Use a trusted browser and computer. Extensions, password managers, malware, developer tools, memory dumps or a modified build could capture a key. Orbit cannot protect a compromised device.

## Connection lifetime

The page submits credentials once over HTTP on the loopback interface. The server checks the exact host and origin, requires JSON and a random tab handle, and keeps credentials and provider access tokens in process memory for renewal. Provider traffic goes over HTTPS with redirects disabled. Orbit never intentionally writes these secrets to disk, browser storage, cookies or logs. Local HTTP is unencrypted. Avoid network recording and debugging while connected.

Public requires an account ID for market data. The server requests the account list, keeps only the first eligible brokerage ID for routing and does not return account details to the browser. Aries uses a personal client ID and secret. The server checks a SPY quote and returns only supported market fields. The included app has no portfolio or order endpoint.

Choose **Disconnect** to drop the session. Reloading or leaving the page requests a disconnect and loses the in-memory handle. If the request cannot reach the server, the server removes idle sessions after 20 minutes and limits each session to eight hours. Active tabs poll for prices, which counts as activity. Stop the process to end all local sessions. Disconnecting does not revoke a provider key. If you suspect exposure, revoke it with the provider immediately.

## Data and limits

The local process spaces requests by at least 260 ms per provider across tabs, including authentication. It pauses on HTTP 429, respects `Retry-After` and reduces its request rate after throttling. Other processes and devices can also consume your provider allowance. See the [Public API FAQ](https://public.com/api/docs/faq) and [Aries documentation](https://www.aries.com/docs).

Browser storage can contain workspaces, watchlists, notes, paper fills and associated price data after disconnect. Use a separate browser profile on a shared machine. Keep personal imports, exports and test artifacts out of version control.

## Reporting a security issue

Use [Report a vulnerability](https://github.com/wheelieinvestor/orbit/security/advisories/new) in the upstream GitHub repository. See [GitHub’s private reporting guide](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability). If the option is unavailable, ask the maintainer for a private channel without posting the details.

Include the affected version, browser, impact and steps using synthetic data. Do not attach secrets, account identifiers, cookies, account screenshots or full network logs. If a credential was exposed, revoke it with its issuer and replace it.
