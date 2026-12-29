# Architecture

The browser speaks to one Express API. Payload is used through its Local API. Its admin UI and public collection endpoints are not mounted. The application owns access checks. PostgreSQL holds the durable records and coordinates work across processes.

```mermaid
flowchart LR
  UI[Svelte client] --> API[Express API]
  API --> CMS[Payload Local API]
  API --> Files[Private uploads]
  CMS --> DB[(PostgreSQL)]
  API --> Jobs[Delivery and sync]
  Jobs --> DB
  Jobs --> Mail[IMAP or POP3 and SMTP]
  Jobs -. legacy .-> Gmail[Composio]
  DB --> Queue[Memory queue]
  Queue --> Graph[(Hindsight)]
  Graph --> Planner
  Models --> Gateway[OpenClaw]
  Jobs --> Browser[Playwright]
  DB --> Planner[Separate planner]
  Planner --> DB
  Planner --> Models[Agent adapters]
  Jobs --> Models
  API --> Models
```

[Mail transports](mail.md) keep provider credentials on the server. The [agent stack](stack.md) stores event references in a PostgreSQL queue and separates graph memory by campaign. The provider registry can override each task. The worker checks delivery permissions at execution.

## Ownership and relationships

| Boundary | Records | Rule |
| --- | --- | --- |
| Identity | people, families, sessions | The installation allowlist controls sign-in. A family record grants group membership. |
| Campaign | campaigns, shelves, lots, receipts | A campaign is personal or shared. A shelf is a collection. Receipts store minor units and currency. |
| Communication | contacts, threads, activity, routes | A contact belongs to a campaign. A thread links the external conversation to a specific campaign and item. Each action has a status and identity. |
| Personal | mailstore, mailnotes, dialog | Archive access follows the user. Dialog queries also select the campaign. Matching sales correspondence may appear in the shared activity history. |
| Assets | mediafiles, vault | Documents reference private media records. Public listing photos are a subset of item photos. Vault records carry encrypted provider credentials. |
| Coordination | stream, runs, Payload jobs, sales tables | Changes produce timeline entries. Planner and thread queues coalesce events and retain revisions. |

Start with [schema.mjs](../server/schema.mjs) for Payload collections, relations, versions, hooks and jobs. [cms.mjs](../server/cms.mjs) translates media references, checks membership and provides advisory locks. [workers.sql](../server/workers.sql) installs application-owned tables and triggers. [install.mjs](../server/install.mjs) serializes first setup and refuses an occupied schema. Regular startup keeps schema push disabled.

## From draft to result

1. [The sales agent](../server/agent.mjs) or a person creates a draft. The server validates the item, channel, attachments and target. A normal draft waits in `review`.
2. [The runtime](../server/runtime.mjs) checks the campaign, collection, item, channel, prior contacts and contact budget. Eligible actions enter `queued`. Automatic approval is limited to enabled email and form targets already in campaign sources.
3. Delivery takes a campaign lock, rereads state and marks the attempt `sending` before the external action. A confirmed email becomes `sent`, a submitted form becomes `submitted`, and a verified listing becomes `live`.
4. A submitted form may carry `no_receipt`. That means the submit action occurred without direct confirmation. An uncertain attempt can remain `unknown`. Check the provider before retrying. The state machine cannot guarantee exactly-once behavior across arbitrary external systems.
5. [Mail synchronization](../server/mail.mjs) matches replies. [Thread synchronization](../server/thread-sync.mjs) can link additional messages from the archive, including emails sent outside anysale. [The dashboard](../server/analytics.mjs) distinguishes counts, replied threads and actual recorded sales.

## Planning without blocking delivery

[Timeline hooks](../server/timeline.mjs) write stream events. SQL triggers record signals. A separate [process](../server/planner-worker.mjs) groups them by item, limits model calls, and asks for a next step with supporting evidence. It also creates [conversation briefs](../server/conversations.mjs). Revisions prevent a late answer from replacing a newer decision. The planner records suggestions. Delivery remains in the API worker.

## Extending the project

- To add a provider, implement a transport in [providers.mjs](../server/providers.mjs), update the supported adapter list, validate capabilities, and test with a mock. Read the [agent contract](agents.md).
- To add a channel, review schema choices, campaign settings, approval rules, state transitions, recovery, metrics, and the UI together. Test failure before and after submission.
- To change stored data, include an upgrade and rollback plan for existing installations in addition to the fresh-install path. Check cross-campaign access and deletion behavior.
- To add a dashboard metric, define its unit and denominator, implement a matching drill-down, and test time zones, missing values and multiple currencies.
