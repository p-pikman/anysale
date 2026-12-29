# Security policy

## Reporting privately

Use [GitHub private vulnerability reporting](https://github.com/p-pikman/anysale/security/advisories/new). Include the affected commit or release, the configuration required, the impact and minimal steps using synthetic accounts. English and Russian are welcome.

Keep details out of public issues and pull requests until a fix is coordinated. Never include a real mailbox, session cookie, private key, full environment, customer photo or database dump. If a credential was exposed, revoke it at its provider and review its use.

Reports are reviewed for the current main branch and the latest 0.x release. There is no guaranteed response time or long-term support branch. Fixes are documented in the [changelog](CHANGELOG.md) and, where appropriate, a security advisory.

## Operator responsibilities

- Keep local preview on your own machine. It prints one-time codes to the terminal. Use a separate database, a dedicated mailbox, HTTPS and an explicit allowlist in live mode.
- Restrict who can administer agents and who can join a shared campaign. Only grant integrations the access required. Review both mailbox permissions and the tools configured inside remote agents.
- Protect uploads and backups as sensitive data. The vault protects stored integration keys. The service process can decrypt them. Ordinary messages and files require separate storage protection.
- Run browsers in an isolated environment. Avoid untrusted files and limit network egress. Inspect photos for personal details before permitting public use.
- Check external delivery history when the outcome is uncertain. Disable automatic delivery first if a provider is behaving unexpectedly.

Read the [hosting guide](docs/hosting.md) for storage, permissions, backup and recovery. No independent security audit is claimed.
