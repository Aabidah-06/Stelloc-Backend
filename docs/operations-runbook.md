# Operations and incident runbook

Stelloc remains Testnet-only until this runbook has named owners and recorded
rehearsal evidence in the Mainnet release ticket.

## Monitoring

- Use `/health` for process liveness and `/ready` for deployment readiness.
  In production `/ready` verifies PostgreSQL connectivity.
- Scrape `/metrics` with `Authorization: Bearer <STELLOC_METRICS_TOKEN>`.
  Store that token in the platform secret manager. The endpoint exposes HTTP
  status-class counts, database/RPC failures and alert-delivery outcomes; it
  never exports wallet XDR, access tokens, database URLs or request bodies.
- Alert the on-call platform owner on five minutes of readiness failures,
  database connection failures, or Stellar RPC 5xx/timeout errors.
- Set `STELLOC_ALERT_WEBHOOK_URL` to the private incident channel integration.
  Database readiness and Stellar event-index failures send a redacted critical
  alert immediately, with a five-minute per-operation deduplication window.
- Preserve structured API logs and the relevant Stellar transaction hashes.

Suggested alert rules:

- Page immediately when `stelloc_alert_delivery_total{outcome="failed"}` rises.
- Page after two consecutive `/ready` failures or any database failure.
- Page on any `stellar_rpc` failure affecting transaction submission/indexing;
  do not retry payments outside their idempotency key.
- Warn when 5xx responses exceed 2% for five minutes.

## Backup and restore procedure

The production database provider must provide encrypted, daily point-in-time
recovery with a retention period approved by the data lead. In addition,
`scripts/backup-postgres.sh` creates an AES-256 encrypted logical backup and a
SHA-256 manifest. The passphrase is read only from
`BACKUP_ENCRYPTION_PASSPHRASE`; store it separately from both PostgreSQL and the
backup destination. `scripts/restore-postgres.sh` verifies the checksum and
refuses to overwrite a non-empty database.

The monthly `Operations rehearsal` workflow applies every migration, creates
an encrypted backup, restores it into a clean PostgreSQL database, compares the
migration inventory, rehearses dependency alert delivery, and uploads a
redacted evidence artifact. Production operators must also run a quarterly
provider backup restore and record its timestamp, backup identifier, aggregate
row-count checks and operator. Never put database URLs, encryption keys or
customer data in evidence.

Example production commands (run from an approved operations runner):

```sh
DATABASE_URL=... BACKUP_ENCRYPTION_PASSPHRASE=... BACKUP_DIRECTORY=... \
  npm run backup:postgres
BACKUP_FILE=... RESTORE_DATABASE_URL=... BACKUP_ENCRYPTION_PASSPHRASE=... \
  npm run restore:postgres
```

## Incident response

| Severity                                               | Response                                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| SEV-1: suspected fund, credential or policy compromise | Disable transaction preparation, preserve evidence, notify incident commander immediately. |
| SEV-2: API/RPC/database outage                         | Pause affected actions, notify platform on-call, update treasury administrators.           |
| SEV-3: degraded non-transaction feature                | Create an incident record and remediate in normal support hours.                           |

The release ticket must name the platform lead, data lead, incident commander,
security lead and communications owner with an escalation contact. Use
[`operations-evidence-template.md`](operations-evidence-template.md); private
phone numbers and webhook URLs belong in the access-controlled incident system,
not Git. Rehearse a SEV-1 pause and recovery on Testnet before Mainnet approval.
