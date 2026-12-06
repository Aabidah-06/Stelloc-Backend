# Operations rehearsal evidence

Copy this record into the access-controlled release ticket. Do not commit
customer data, database URLs, credentials, phone numbers or webhook URLs.

## Ownership and escalation

| Responsibility     | Named owner | Private escalation record | Acknowledged (UTC) |
| ------------------ | ----------- | ------------------------- | ------------------ |
| Platform/on-call   |             |                           |                    |
| Database/restore   |             |                           |                    |
| Security           |             |                           |                    |
| Incident commander |             |                           |                    |
| Communications     |             |                           |                    |

## Backup and clean restore

- Workflow run or provider rehearsal reference:
- Encrypted backup identifier and SHA-256:
- Encryption-key owner (never paste the key):
- Clean restore target and UTC time:
- Source/restored migration count:
- Aggregate source/restored row-count checks:
- Operator and reviewer:
- Result: `PASS` / `FAIL`

## Alert and incident rehearsal

- Alert test UTC time and redacted delivery reference:
- Database failure alert delivered: `YES` / `NO`
- Stellar RPC failure alert delivered: `YES` / `NO`
- SEV-1 transaction-preparation pause start/end:
- Evidence preservation location:
- Treasury administrator notification reference:
- Incident commander and reviewer:
- Result: `PASS` / `FAIL`

Mainnet remains `NO-GO` if any owner is unnamed, an alert is undelivered, the
restore does not reproduce the expected schema/data totals, or the SEV-1 pause
cannot be demonstrated.
