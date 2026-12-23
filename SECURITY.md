# Security and privacy

Orbit runs with simulated data. This edition has no login or live order service. It does not need a brokerage key. Treat a fork asking for credentials as a different product.

## Running locally

- Install from the checked-in dependency lockfile. Build before starting the server.
- The included server listens on the loopback address and serves a small set of compiled assets. Keep it local.
- The browser stores layouts, paper history and some preferences. Treat those records like other personal files. Anyone using that browser profile may be able to read them.
- Sample data is generated on the device. Dependencies are downloaded during installation. Documentation and referral links open external websites only when followed.
- Avoid importing real account statements or personal data. Keep exports, browser profiles, debug traces and screenshots containing sensitive information out of version control.

## Reporting a security issue

Use [Report a vulnerability](https://github.com/wheelieinvestor/orbit/security/advisories/new) in the upstream GitHub repository. See [GitHub’s private reporting guide](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability). If the option is unavailable, ask the maintainer for a private channel without posting the details.

Include the affected version, browser, impact and steps using synthetic data. Do not attach secrets, account identifiers, cookies, account screenshots or full network logs. If a credential was exposed, revoke it with its issuer and replace it.
