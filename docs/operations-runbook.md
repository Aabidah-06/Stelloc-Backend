# Operations and incident runbook

Stelloc remains Testnet-only until this runbook has named owners and recorded
rehearsal evidence in the Mainnet release ticket.

## Monitoring

- Use `/health` for process liveness and `/ready` for deployment readiness.
  In production `/ready` verifies PostgreSQL connectivity.
- Alert the on-call platform owner on five minutes of readiness failures,
  database connection failures, or Stellar RPC 5xx/timeout errors.
- Preserve structured API logs and the relevant Stellar transaction hashes.

## Backup and restore procedure

The production database provider must provide encrypted, daily point-in-time
recovery with a retention period approved by the data lead. Once a provider is
selected, record the backup policy, encryption key ownership and restore target
in the release ticket. At least quarterly, restore an isolated copy, run the
migration verifier, and record the timestamp, backup identifier, row-count
checks and operator. Do not put database URLs or customer data in the evidence.

## Incident response

| Severity                                               | Response                                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| SEV-1: suspected fund, credential or policy compromise | Disable transaction preparation, preserve evidence, notify incident commander immediately. |
| SEV-2: API/RPC/database outage                         | Pause affected actions, notify platform on-call, update treasury administrators.           |
| SEV-3: degraded non-transaction feature                | Create an incident record and remediate in normal support hours.                           |

The release ticket must name the platform lead, data lead, incident commander,
security lead and communications owner with an escalation contact. Rehearse a
SEV-1 pause and recovery on Testnet before Mainnet approval.
