# Hosting anysale

[Quickstart](../README.md) · [Data model](architecture.md) · [Agents](agents.md)

Use a single host with PostgreSQL 17 and a Node.js process running as an unprivileged user. The example Compose service is for local development. Use a dedicated database and media directory for each installation.

## Existing PostgreSQL

1. Install Node.js from [the version file](../.nvmrc), clone the repository and run `npm ci`.
2. Run `npm run configure`. It generates independent secrets and an installation namespace, writes a new `.env` and leaves an existing file alone. Process environment variables take precedence.
3. Create a fresh database and a role that owns it. Set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `SALE_DB` in `.env`. Use a local connection or provide a separately secured connection to the database. Never share this database with another application.
4. For a preview, leave the other defaults alone. For a connected installation, read the next section **before initializing**.
5. Run `npm run db:init` once with `NODE_ENV=development`. This creates Payload tables, worker triggers and the initial owner. A nonempty public schema stops the installer. A failed partial install needs investigation or a new empty database.
6. Run `npm run build` then `npm start` from the repository root. Start the optional planner separately only for connected installations.

## Connected installation

Do this on a fresh instance with real credentials kept outside Git. Keep a preview database isolated from live jobs. Use a dedicated sales mailbox. The owner mailbox handles both login codes and sales correspondence.

| Variable | Setting |
| --- | --- |
| `LOCAL_PREVIEW` | Explicitly set to `no` to enable integrations. Preview requires a loopback origin. |
| `ORIGIN` | Exact public HTTPS origin with no trailing slash, e.g. `https://sales.example.org`. |
| `OWNER_EMAIL` | Address authorized by the sales SMTP server. This becomes the administrator on first install. |
| `ALLOWED_EMAILS` | Comma-separated additional sign-in addresses. The owner is always included. Review group membership separately in **Доступ**. |
| `MAIL_PROVIDER`, `MAIL_PROTOCOL` | Use `native` and `imap` or `pop3`. See [mail settings](mail.md) for all fields and legacy Composio support. |
| `MAIL_HOST`, `MAIL_PASSWORD`, `SMTP_HOST`, `SMTP_PORT` | Provider hosts, app password and outgoing port 465 or 587. |
| `ARCHIVE_OWNER_MAIL` | Set to `yes` to import the owner's mailbox into the searchable archive. The default is off. Sales thread synchronization is separate. |
| `MESSAGE_ID_DOMAIN` | Optional domain for outgoing Message-ID headers. Defaults to the origin hostname. Keep it stable for reconciliation. |
| `OPENAI_API_KEY`, `SALE_MODEL` | The bundled [OpenClaw and Hindsight services](stack.md) and optional web research use the selected provider and model. Configure budgets first. |
| `MEDIA` | Private directory for uploads, outside public directories and any web-server document root. |
| `PAYLOAD_SECRET` | Persistent high-entropy secret of at least 48 characters. |
| `VAULT_KEY` | Separate 32-byte key encoded as 64 hex characters. Losing this key makes stored credentials unreadable. |
| `NODE_ENV` | Use `development` for the one-time setup. Set to `production` before starting live processes. |

Set up [direct mail](mail.md), then [start the agent services](stack.md) or configure your own providers. Run `npm run doctor` after database initialization and build. A successful check verifies service reachability and mailbox authentication. Test actual delivery and model output separately.

### Serving the app

Run the API on the same host as a TLS reverse proxy. Proxy **all** paths to `127.0.0.1:5221`. Serve the app at the origin root. Preserve the browser Origin and replace forwarded headers at the proxy. The API trusts loopback proxies. This example fits inside an existing Nginx HTTPS virtual host.

```nginx
location / {
    proxy_pass http://127.0.0.1:5221;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
    client_max_body_size 16m;
    proxy_read_timeout 180s;
}
```

Install Chromium for the service user with `npx playwright install chromium --only-shell` before using browser tasks. Linux hosts may also need Chromium system libraries. Isolate browser execution and limit network access to the services you intend to use.

Start one supervised `npm start` process. It serves the web build and runs the delivery and synchronization queues. A second supervised process running `npm run planner` handles next steps and thread briefs. Both need the same working directory and configuration. Configure provider budgets, choose a model, and review the task routing in **Настройки → Администрирование** before starting campaigns.

### First checks

- The home page loads over HTTPS. A signed-out request to `GET /api/me` returns 401.
- A login code arrives at the owner mailbox. Access for another email requires the allowlist. Add a member to a shared group separately.
- Start with a paused campaign, check selected photos and verify the recipient. Use an account you control for the first approved message. Check the reply in the same thread.
- Stop the API and planner before restoring data. Restarting on a copy of live data may deliver queued messages.

## Data and backups

PostgreSQL stores catalog details, contacts, user sessions, activities, messages, agent outputs and jobs. Campaign members share associated sales history. The personal mail archive is scoped to the connected user. Archive sync can copy unrelated sent and received messages, their text and attachment metadata. IMAP reads the Inbox and advertised Sent folder. POP3 sees whatever the server exposes. Treat imported mail as sensitive even when an automatic code filter is active. Removing access or disconnecting a provider does not erase existing copies.

Secrets for added accounts and agents are encrypted in the vault. The database, ordinary messages, uploads, environment and backups still require private storage. Protect the host, restrict filesystem permissions, and define retention before connecting a mailbox.

Back up the database, media, Hindsight data volume and configuration together. Store the vault key separately from data backups. Test a restore in an isolated environment with workers stopped and outbound traffic disabled. Keep the previous application revision for rollback. There is no automated upgrade path from older private deployments.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No code in preview | Use the configured owner address, check the API terminal and wait a minute between requests. |
| Sign-in loops | Use the exact configured origin. For local preview use Chromium on the documented loopback address. Check secure-cookie handling and the reverse proxy. |
| PostgreSQL connection refused | Check port conflicts, database health and process environment overrides. Changing a Compose password does not change a role in an existing volume. |
| Model unavailable | Check that the selected adapter is enabled, tested and assigned to the task. |
| No next steps | Check campaign status, agent switches, the planner process and recent activity. Idle periods and call limits are expected. |
| Uncertain delivery | Inspect the actual sent thread or listing before taking further action. Avoid duplicate submissions. |
