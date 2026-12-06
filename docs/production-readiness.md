# Production readiness gate

Stelloc is **Testnet-only**. Mainnet deployment is prohibited until every item
below is marked complete by the named accountable owner and recorded in the
release ticket. A passing build does not override this gate.

## Required sign-off

| Gate                  | Evidence required                                                                                                                 | Owner                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Contract security     | Independent Soroban review, remediation of findings, verified WASM hash and mainnet deployment plan                               | Smart-contract lead      |
| Transaction integrity | Wallet signs; API accepts no secret keys, never signs, durably de-duplicates signed-XDR relay, and Testnet end-to-end flow passes | Backend + frontend leads |
| Access control        | Organisation tenant isolation, role/approval tests, and no self-approval                                                          | Security lead            |
| Auditability          | PostgreSQL audit migration applied, cursor recovery tested, source transaction hashes retained                                    | Data lead                |
| Secrets               | Managed secret store, least privilege, rotation, no secrets in CI/logs/repository                                                 | Platform lead            |
| Operations            | Encrypted backups restored in rehearsal; RPC/database monitoring, alerts, runbook and on-call contacts tested                     | Platform lead            |
| Incident response     | Severity matrix, pause/disable procedure, communication owner and rollback rehearsal                                              | Incident commander       |
| Legal/treasury        | Asset, custody, user disclosures and organisational approvals documented for target jurisdiction                                  | Product owner            |

## Release procedure

1. Run `npm run check` and the contract test suite.
2. Run the Testnet journey: create allocation, deposit, request, independent
   approval, execute, index events, and verify the audit receipt against its
   Stellar transaction hash.
3. Attach command output, Testnet transaction hashes, deployment artifact hash,
   database backup-restore evidence, and all sign-offs to the release ticket.
4. Security lead changes the release ticket to `APPROVED_FOR_MAINNET` only when
   all gates are complete. Until then, deployments must use Testnet credentials
   and the Testnet network passphrase.

Use the [legal, custody and treasury sign-off pack](legal-treasury-signoff.md)
to collect the non-technical approvals required for this gate.

Use the [Mainnet go/no-go release record](mainnet-go-no-go-template.md) to
assemble all evidence and record the final funding decision.

Mainnet startup also requires the machine-verifiable release record documented
there. It must be `APPROVED_FOR_MAINNET`, unexpired and match the deployed
backend revision, vault ID, WASM hash, legal-policy hash and frontend origins.
Use the protected `mainnet-approval` GitHub environment to require human review
before the release-gate workflow can access that record.

## Incident minimums

- Stop new transaction preparation when transaction integrity is uncertain.
- Preserve audit/database/RPC evidence; do not alter records.
- Notify the incident commander and affected treasury administrators.
- Publish a recovery decision only after root-cause review and Testnet replay.

## Security review checklist

- [ ] Authentication and role checks are enforced server-side.
- [ ] Organisation, vault and allocation scope cannot cross tenants.
- [ ] Source account, network passphrase and contract ID are validated.
- [ ] Unsigned transaction XDR is simulated; private keys are neither accepted
      nor logged. A wallet-signed envelope may be relayed unchanged with a
      durable idempotency key.
- [ ] Contract policy remains authoritative for recipients, limits, expiry,
      balance and independent approval.
- [ ] Audit event IDs are idempotent and cursors advance atomically with records.
