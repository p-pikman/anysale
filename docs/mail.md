# Connect a sales mailbox

[Hosting](hosting.md) · [Agent stack](stack.md) · [API](api.md)

Use a dedicated mailbox. The server needs permission to read incoming mail and submit messages. It may also receive private login codes. Prefer a separate app password that you can revoke. Providers requiring an OAuth-only sign-in need a different adapter.

## Pick a protocol

| Choice | When to use it | What appears in anysale |
| --- | --- | --- |
| IMAP over TLS, port 993 | Recommended for work from multiple devices | Inbox and the folder advertised as Sent. The reader uses read-only mailbox access. |
| POP3 over TLS, port 995 | A mailbox with POP3 and stable UIDL support | Messages exposed by the POP3 server. The reader leaves messages on the server. No remote Sent folder. |
| SMTP over TLS, port 465 | Default for sending | Server acceptance updates the delivery record. |
| SMTP with mandatory STARTTLS, port 587 | When required by the provider | The client upgrades before authentication. |

An SMTP acceptance records a submission. It cannot prove delivery to the recipient's inbox. Check bounces before following up. The connector supports public DNS hostnames with a public IPv4 address, these ports and a trusted TLS certificate. It rejects plain connections, raw IPs and private network destinations. A username can differ from the sender. Configure an address you own and are allowed to send from.

## Owner mailbox

1. Generate a private `.env` with `npm run configure`. Keep its generated secrets. Read [connected setup](hosting.md#connected-installation) before enabling jobs.
2. Set `OWNER_EMAIL` to the sales address. Enter the actual mail hosts from your provider. These example domains do not deliver mail.

```dotenv
OWNER_EMAIL=seller@example.org
MAIL_PROVIDER=native
MAIL_PROTOCOL=imap
MAIL_HOST=imap.example.org
MAIL_USER=
MAIL_PASSWORD=
SMTP_HOST=smtp.example.org
SMTP_PORT=465
SMTP_USER=
SMTP_PASSWORD=
ARCHIVE_OWNER_MAIL=no
```

3. Supply `MAIL_PASSWORD` privately. The incoming username defaults to the owner address. SMTP inherits the login and password unless you set separate values. Quote values with special characters as required by your environment loader.
4. After database initialization and build, run `npm run doctor`. It tests authentication without sending a message. An actual sign-in tests delivery. Never paste passwords or raw logs in an issue.
5. Enable `ARCHIVE_OWNER_MAIL=yes` only to copy the owner's general correspondence. With the default setting the sales worker can still read the mailbox to identify sales replies. It stores matched activities, synchronization markers and delivery references.

## Add a mailbox in the web app

Open **Почта → Подключения → Подключить почту**. Enter the address, password and both server names. Select POP3 or change the SMTP port if necessary. Use **Логин и отдельный пароль SMTP** for custom credentials. Confirm personal archive storage and click **Проверить и подключить**. Select the mailbox under **Каналы продаж** in the campaign.

To rotate credentials, reconnect the same address. Verification precedes the update. Mailbox secrets are encrypted with the installation's vault key. To disconnect, first unlink the mailbox from your campaigns. Disconnecting preserves the archive.

## Synchronization and recovery

- Sync checks at most 40 new messages per folder per pass, newest first. Messages above 24 MiB are skipped. Attachment names and sizes are indexed. Use your provider to open incoming files. Sales uploads have a separate 16 MB total attachment limit.
- IMAP uses the folder, UIDVALIDITY and UID. POP3 uses UIDL. MIME Message-ID deduplicates copies within an account. Without it, the connector hashes the message. Archive-enabled accounts also reconstruct accepted outgoing sales messages from local records when the provider has no Sent copy.
- Conversations use Message-ID, References and In-Reply-To. Sharing requires a matching mailbox, sales contact and unambiguous item thread. Missing references, rewritten IDs or a different reply address may leave a message in the private archive. A reply from a different device needs IMAP and the provider's Sent folder.
- An interrupted send can remain uncertain. Check the provider, stored receipt and conversation before taking action. Do not automatically resend an uncertain message.
- The legacy Composio transport remains available for existing Gmail installations. Set `MAIL_PROVIDER=composio` and retain the original `COMPOSIO_CONSUMER_KEY`. Old Gmail IDs and MIME identities differ. Changing transport can produce separate archive records and interrupt old reply links. Finish active conversations before switching.
