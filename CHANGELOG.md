# Changelog

## 0.2.0

- [Direct mail](docs/mail.md) with read-only IMAP, POP3 UIDL and SMTP over TLS. Added mailbox setup in the web app and retained the Composio transport for upgrades.
- [OpenClaw and Hindsight](docs/stack.md) as connected defaults, with independent graph memory per campaign, retries, corrections and deletion handling.
- Configuration diagnostics with `npm run doctor`, a graph queue indicator and expanded browser, protocol and container tests.
- [Upgrade instructions](docs/stack.md#upgrade-from-01). The API creates new bookkeeping tables on startup. Keep the original vault keys and back up before upgrading.

## 0.1.0

First public source release.

- Private and shared sales campaigns, item collections, photos and an activity feed.
- Review queue for email, forms and listings, plus a separate next-step planner.
- Gmail through Composio, thread history, optional owner archive and agent adapters.
- Dashboard, item-level drill-downs, recorded sales and CSV export.
- Local preview with generated secrets, six fictional items and no live integrations.
- Initial PostgreSQL setup, unit tests and Chromium integration tests.

The interface is in Russian. This release targets a fresh install and a single application host. Remote integrations require operator configuration. There is no migration from earlier private installations.
