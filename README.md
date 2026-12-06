# Stelloc Backend

Application API and event indexer for Stelloc, a purpose-bound treasury system
on Stellar. The backend is deliberately _not_ an authority over fund balances
or payment restrictions: those are enforced by `Stelloc-Contracts` on Soroban.

## Responsibilities

- Organisation, member, role, and recipient-directory management.
- Payment request metadata and off-chain evidence references.
- Reading/indexing allocation and payment events from Stellar RPC.
- Preparing unsigned Soroban transactions for wallet signing.
- Relaying signed wallet XDR to Testnet RPC with an idempotency record.
- Audit views, exports, notifications, and reconciliation status.

## Contract integration boundary

The backend prepares unsigned transactions for a connected wallet to sign. It
never accepts or holds treasury private keys and never signs. It may relay a
wallet-signed XDR to Testnet RPC, using a caller-provided idempotency key; this
does not let it alter the signed transaction or override contract policy.

The first supported contract actions are:

`create_allocation`, `deposit`, `request_payment`, `approve_payment`, and
`execute_payment`.

See [Stelloc Contracts](https://github.com/Stellocation/Stelloc-Contracts) for
the canonical rules and data structures.

## Local development

Requires Node.js 22 or newer. The current development environment uses Node 24.

```sh
copy .env.example .env
npm install
npm run dev
```

On PowerShell installations where `npm.ps1` is blocked by execution policy,
run the same commands as `npm.cmd install` and `npm.cmd run dev`.

The server validates `.env` at startup. `STELLAR_RPC_URL` and
`STELLAR_NETWORK_PASSPHRASE` are required; startup fails with a structured
error if they are missing or invalid. Visit `http://127.0.0.1:3000/health` to
confirm it is running.

Production also requires `STELLOC_ACCESS_TOKENS`: a managed-secret JSON array
of `{ "token", "organizationId", "memberId" }` entries. Every `/v1` request
must send `Authorization: Bearer <token>` and a matching
`X-Stelloc-Organization-Id`; health remains public. Never place these tokens
in frontend code or the repository.

Production requires an explicit Stellar Mainnet passphrase and a non-Testnet
RPC endpoint. It fails closed if either is Testnet-configured. Local `.env`
defaults intentionally remain Testnet-only for safe development. See
[`docs/production-secrets.md`](docs/production-secrets.md) for the managed
secret contract, log-redaction policy and rotation procedure.

`STELLOC_VAULT_CONTRACT_ID` is also required and defaults in `.env.example` to
the deployed Testnet vault. `POST /v1/vault/transactions` validates one of the
five supported actions and returns simulated, unsigned transaction XDR for the
user's wallet to sign. Request bodies are strict: secret-key fields are
rejected rather than stored or ignored.

`POST /v1/vault/transactions/submit` accepts only `{ "signedTransactionXdr":
"..." }` plus a UUID `Idempotency-Key` header. It verifies that the envelope
has a wallet signature, relays it to the configured RPC, and returns its hash
with a `pending`, `success`, or `failed` confirmation state. Apply
[`db/migrations/003_wallet_transaction_submissions.sql`](db/migrations/003_wallet_transaction_submissions.sql)
in production so retries are durable.
Use `GET /v1/vault/transactions/:transactionHash/status` to refresh a stored
submission from Testnet RPC; it accepts a transaction hash only.

## Vault audit index

`POST /v1/audit/index` reads one cursor-paginated page of contract events from
Stellar RPC. Event IDs are idempotency keys and the next RPC cursor is saved
with the page, so a persistent store can safely resume after interruption.
`GET /v1/audit/allocations/:allocationId` and
`GET /v1/audit/payments/:paymentId` return the matching event histories.

Apply [`db/migrations/002_vault_audit_events.sql`](db/migrations/002_vault_audit_events.sql)
with the PostgreSQL migration runner before production and set `DATABASE_URL`.
The production configuration refuses to start without it. Development without
`DATABASE_URL` uses an in-memory store for fast local testing only.

The same database is used for organisations, member roles and allocation-scoped
approval authorities from migration `001_organizations_roles.sql`. With
`DATABASE_URL` configured, approval decisions are read from PostgreSQL and
therefore survive backend restarts; the in-memory organisation repository is
development-only.

## Database migrations

Run `npm run migrate` with `DATABASE_URL` set to apply the versioned SQL files
in `db/migrations`. The runner records each filename in `schema_migrations` and
is safe to re-run. Production startup verifies every repository migration is
already applied; deploy migrations before starting a new production instance.
Use expand/contract changes: deploy compatible schema additions first, deploy
application code next, and remove old columns only in a later release after a
backup/restore rehearsal.

## Quality commands

```sh
npm run format:check
npm run typecheck
npm test
npm run build
npm run check
```

GitHub Actions runs the combined checks and build for pull requests and pushes
to `main`.

## Mainnet status

Mainnet is blocked. See the mandatory
[production-readiness gate](docs/production-readiness.md) for the operational,
security, Testnet release, backup, monitoring and incident-response sign-offs
required before real funds can be supported.

For the mandatory real-wallet Testnet release journey, use the
[`testnet rehearsal procedure`](docs/testnet-release-rehearsal.md) and attach
the completed evidence template to the release ticket. The API never receives
wallet secret keys; wallets sign their own XDR.

Production must set `STELLOC_ALLOWED_ORIGINS` to exact comma-separated frontend
origins. Other browser origins are rejected; protected API calls are also
limited to 120 requests per client IP each minute by default.

Operational monitoring is available at `/metrics`. Protect it with a random
`STELLOC_METRICS_TOKEN` and configure `STELLOC_ALERT_WEBHOOK_URL` for redacted
database and Stellar RPC incident notifications. Encrypted PostgreSQL backup,
clean-restore commands, the automated monthly rehearsal and evidence template
are documented in the [operations runbook](docs/operations-runbook.md).

## Organisation roles and approval authority

The database schema begins in
[`db/migrations/001_organizations_roles.sql`](db/migrations/001_organizations_roles.sql).
It models organisations, members, the five Stelloc roles, and active approval
authority scoped to one vault contract and allocation. Apply it with your
PostgreSQL migration runner before connecting the persistence adapter.

The API's `POST /v1/payment-approvals/authorize` guard requires a requester
role, a distinct approver role, and active allocation-specific authority. It
rejects self-approval before a wallet-signed Soroban transaction is prepared;
the deployed vault still independently enforces its own approver rule.

## Planned stack

TypeScript, Node.js, PostgreSQL, and Stellar RPC. The API foundation is in
place; later issues add organization data, wallet-signed transaction
preparation, and event indexing.
