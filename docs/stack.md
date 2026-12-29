# OpenClaw and Hindsight

[Hosting](hosting.md) · [Agent routing](agents.md) · [Mail](mail.md) · [Architecture](architecture.md)

The connected template uses OpenClaw for the built-in agent and Hindsight for graph memory. PostgreSQL holds the application records and approvals. A clean local preview starts only PostgreSQL and makes no model calls.

## Start the connected stack

1. Follow [connected installation](hosting.md#connected-installation) with a dedicated database and [sales mailbox](mail.md). Keep the generated `OPENCLAW_GATEWAY_TOKEN`, `HINDSIGHT_API_KEY` and unique `HINDSIGHT_NAMESPACE` private and stable. Use different credentials per installation.
2. Set `AGENT_PROVIDER=openclaw`, `MEMORY_PROVIDER=hindsight`, a provider key in `OPENAI_API_KEY` and an available `SALE_MODEL`. The bundled services use the configured provider for inference. Configure spending limits before starting jobs. Containers may download embedding and ranking models on first use.
3. From the project directory start both services. Use the default loopback URLs if the API and planner run on the same machine.

```sh
docker compose --profile agents up -d openclaw memory-api
docker compose --profile agents ps
npm run doctor
```

4. Start the application with `npm start`. In a second process run `npm run planner`. In **Настройки → Администрирование** test the built-in route, then try a question in a paused campaign. A provider test uses real inference. Monitor the runs before enabling automated work.
5. Stop the app and planner before maintenance. Use `docker compose --profile agents stop openclaw memory-api hindsight`. Keep the memory volume and its backups private.

The containers run the versions in [compose.yaml](../compose.yaml). The [gateway configuration](../infra/openclaw.json) uses the OpenResponses endpoint, a temporary session directory and a tool deny list. The gateway has no Docker socket, mail account, repository or application database credentials. The memory API is exposed via a [token-checking proxy](../infra/Caddyfile) on loopback. Never expose these ports through a public reverse proxy. Treat the gateway token as an administrator credential. Protect the host and other local users.

## What crosses the boundary

| Component | Receives | Returns |
| --- | --- | --- |
| [OpenClaw](https://docs.openclaw.ai/gateway/openresponses-http-api) | The selected task, sales context and relevant documents, including mail when requested. Each request starts a separate session. | Structured output validated by the application. |
| Research | The optional OpenAI search call gets the item name, category, market and enabled channels. | Source candidates. The router checks the gateway's proposed contacts against these or user-supplied sources. Verify the underlying websites before relying on them. |
| [Hindsight](https://hindsight.ai/oss/developer/installation) | An event summary with identifiers, channel, timestamp, status, a bounded classification and a hashed category. | Related records and a tentative daily pattern. The planner checks source IDs, campaign and category against PostgreSQL. |
| Delivery worker | Reviewed actions or eligible configured automatic actions. | Delivery records for email, forms and listings. |

Gateway input supports inline JPEG, PDF and extracted DOCX text. Complex Word formatting is omitted. Large inputs are subject to gateway limits. The model provider may retain requests under its own policy. The Hindsight writer omits raw chats, mail, filenames, contact addresses, prices and credentials.

## Memory lifecycle

Each campaign has separate negotiation and market banks. A database trigger schedules inserts, changes and removals. An independent loop in the planner handles one event at a time, replaces a stable document ID on updates and applies deletions even after the source row has gone. A new installation with existing activities schedules eligible history on first enable. Budget for that work. Reflection runs once a day per changed bank after the queue drains. Failed writes remain queued and retry with increasing delays. Inspect pending work without reading private content.

```sql
SELECT bank, count(*) FILTER (WHERE due IS NOT NULL) AS pending,
       count(*) FILTER (WHERE attempts > 0) AS retrying
FROM sales_memory GROUP BY bank;
```

During an outage the planner continues with SQL context. Edits invalidate previous hypotheses. Memory cannot write approvals, prices or delivery statuses. Restore the application and graph backup together. Drain outstanding deletions before retiring a memory service. Deleting local data cannot erase provider logs or historical backups.

## Bring your own infrastructure

Set `OPENCLAW_URL` and `HINDSIGHT_URL` to bare HTTPS origins with no trailing slash, credentials or query string. HTTP is limited to loopback. Use a dedicated gateway with `gateway.http.endpoints.responses.enabled` and a default agent without privileged tools. External Hindsight must accept the configured bearer token and use an isolated namespace. Use `MEMORY_PROVIDER=off` to disable the graph calls or `AGENT_PROVIDER=openai` to use the direct Responses adapter. Dify, compatible chat and webhook routes remain available per task.

## Upgrade from 0.1

Back up the database, uploads and secrets. Stop the old worker processes. Retain existing environment values and install with `npm ci` and `npm run build`. Start the API first so it can create the new bookkeeping tables, then restart the planner. Skip `db:init` on a populated database. An existing Composio installation without the new provider variables keeps its previous defaults. Opt into the new services explicitly after testing. For rollback, stop both processes, restore the matching backup and previous version, and check any in-flight deliveries before restarting.
