# anysale

[![CI](https://github.com/p-pikman/anysale/actions/workflows/ci.yml/badge.svg)](https://github.com/p-pikman/anysale/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[Русский](docs/ru.md) · [Self-hosting](docs/hosting.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)

**A self-hosted workspace for selling things together.** Start with a photo, keep offers and replies next to the item, and see what needs your attention today.

Imagine six items for sale before a move. One buyer asks for a photo. Another suggests a dealer. A third has already replied to someone else in the household. Open the item to see that conversation before sending another message.

![Sales dashboard with six fictional items, a thirty-day activity chart, replies and completed sales](docs/images/dashboard.png)

## What you can do

| Start with | What happens next |
| --- | --- |
| A collection of items | Add photos, choose a strategy, share a campaign or keep it private. |
| A possible buyer | Draft a message, attach selected files and review the contact history. |
| A new reply | Read the thread, inspect the agent's summary and follow its suggestion back to the source. |
| A busy week | Filter the dashboard, open the underlying events, record a sale and export CSV. |

The web interface is currently in Russian. The docs are in English with a [Russian quickstart](docs/ru.md). This is an early release for trusted groups. Test each integration before relying on it for a sale.

## Try it locally

Use Node.js 24 from [`.nvmrc`](.nvmrc), npm, and Docker Compose v2 with a running Docker engine. The preview starts only PostgreSQL. The separate agents profile includes OpenClaw and Hindsight. You can also [use an existing PostgreSQL server](docs/hosting.md#existing-postgresql).

```sh
git clone https://github.com/p-pikman/anysale.git
cd anysale
npm ci
npm run configure
docker compose up -d --wait db
npm run db:init
npm run demo
npm run build
npm start
```

Open [127.0.0.1:5221](http://127.0.0.1:5221) in Chromium. Enter `owner@example.org` and click **Получить код**. Copy the six-digit code from the terminal running `npm start`. Then open [Дашборд](http://127.0.0.1:5221/dashboard) and click **Входящие** to see the sample replies.

- **No external accounts needed.** Preview disables delivery, agent requests and browser automation. Keep this mode local. Anyone with access to the terminal can read the sign-in code.
- **Optional sample data.** Skip `npm run demo` to start empty. The sample campaign is paused and contains only fictional events.
- **Restart.** Stop with Ctrl+C. Run `docker compose stop db` to stop the database. Next time use `docker compose up -d --wait db` and `npm start`. Database initialization is for an empty database only.

## Connect a real workspace

Use a separate database, an HTTPS origin and [a dedicated mailbox](docs/mail.md). Connect directly with IMAP or POP3 for incoming mail and SMTP for delivery. IMAP also imports replies from your other mail clients when the provider exposes a Sent folder. Read [what gets stored](docs/hosting.md#data-and-backups) before enabling real mail. The API process also runs the delivery worker. Run the optional planner separately.

The connected defaults are **[OpenClaw and Hindsight](docs/stack.md)**. OpenClaw handles agent requests. Hindsight adds separate market and negotiation memories per campaign. The planner can keep working from PostgreSQL when memory is offline. Run `npm run doctor` to check setup without sending mail or using paid inference.

You can also route tasks to OpenAI Responses, compatible chat endpoints, Dify or a JSON webhook. The [agent guide](docs/agents.md) explains the capabilities and limits of each. Model calls may incur costs. Website automation depends on the target site's forms, access rules and verification requirements.

**Review is the default.** A campaign can opt into automatic email and form submissions for configured recipients and URLs. Public listings still need review. The planner recommends actions and records evidence. A sale is recorded by a person.

## Develop

```sh
npm run check
npm run format:check
npm test
npm run build
```

See the [contribution guide](CONTRIBUTING.md) to run the PostgreSQL and Chromium tests with fake providers. Explore [the data model](docs/architecture.md), [HTTP routes](docs/api.md) or [release notes](CHANGELOG.md). Report bugs with a [reproducible example](https://github.com/p-pikman/anysale/issues/new/choose). Report security issues [privately](SECURITY.md).

## License

[Apache License 2.0](LICENSE) · [Notices](NOTICE) · [Third-party software](THIRD_PARTY.md)
