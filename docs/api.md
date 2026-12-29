# HTTP API

This is the same-origin application API for the bundled client. Routes and JSON shapes can change in 0.x. Payload collections have no public REST endpoints.

## Session

All paths below start with `/api`. Send an exact `Origin` header on writes. Use JSON with `Content-Type: application/json` except for file uploads. Keep the session cookie in the browser.

1. `POST /auth/code` with `{"email":"owner@example.org"}`. Preview uses the terminal. Live mode sends mail.
2. `POST /auth/login` with the same email and a six-digit `code` string. The code is single use and expires in ten minutes.
3. `GET /me` returns the signed-in person, accessible campaigns, items, collections, settings and task counts.
4. `POST /auth/logout` deletes the session.

A typical failure is a JSON object with an `error` message. Check the HTTP status first. Expect 400 for bad input, 401 for a missing session, 403 or 404 for inaccessible records, 409 for conflicting state and 429 for rate limits. Refresh before submitting a stale change. Never blindly retry a delivery.

## Mail connections

Authenticated `POST /mail` accepts `address`, `protocol` (imap or pop3), `host`, `password`, `smtpHost`, numeric `smtpPort` and explicit `archive: true`. Optional fields are `user`, `smtpUser` and `smtpPassword`. Use an HTTPS session. The server authenticates both connections before storing credentials and returns account metadata. Reconnecting the same user's address updates that account. `POST /mail/:id/remove` requires an unlinked personal mailbox. `POST /archive/sync` requests an asynchronous refresh. See [protocol limits](mail.md).

## Read paths

| Method and path | Use |
| --- | --- |
| `GET /campaigns/:id` | Selected campaign activity, files and conversation context |
| `GET /campaigns/:id/monitor` | Current progress and worker state |
| `GET /campaigns/:id/conversations/:lot` | Conversations for one item |
| `GET /threads/:campaign/:id` | Campaign-scoped email thread |
| `GET /archive?q=example` | Search the current user's personal archive |
| `GET /dashboard?campaign=1&zone=UTC` | Aggregate metrics and sale records |
| `GET /feed?important=1` | Highlighted activity |
| `GET /tasks?bucket=reply` | Pending replies. Other buckets include approve, confirm, fix, history and notice. |
| `GET /files/:token` | Media after a campaign access check |

## Create a draft without sending

In local preview, first create a personal, paused campaign with `POST /campaigns`.

```json
{"title":"Moving sale","shelf":"Audio","market":"France"}
```

Use the returned campaign ID in `POST /campaigns/:id`. Find its shelf ID in `GET /me`. Replace the illustrative numeric IDs below with the returned IDs.

```json
{
  "op":"lot",
  "data":{"title":"Turntable","category":"Audio","strategy":"Баланс","shelf":1,"images":[]}
}
```

The same endpoint accepts the following command using the new item ID.

```json
{
  "op":"draft",
  "lot":1,
  "channel":"email",
  "target":"shop@example.org",
  "title":"Turntable appraisal",
  "body":"Do you buy used turntables?",
  "files":[]
}
```

Draft creation and delivery are separate commands. For files, send one multipart field named `file` to `POST /files/:id` using the campaign ID. The current limit is 15,000,000 bytes. Use returned tokens in `images` or `files`. A public listing also checks the item's approved public images.

See the [command handler](../server/index.mjs) and the [integration tests](../tests/platform.integration.mjs) for versioned decisions, access checks and response examples.
