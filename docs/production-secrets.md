# Production secrets and configuration

Stelloc's API runs with configuration injected by the deployment platform's
managed secret store. Do not put production values in `.env` files, GitHub
Actions variables, images, source code, tickets or support messages.

## Required production secret contract

Create a production-only secret set in the chosen platform (for example,
Vercel/Render/Fly runtime secrets plus a managed PostgreSQL provider):

| Name                         | Purpose                                                             | Rotation owner      |
| ---------------------------- | ------------------------------------------------------------------- | ------------------- |
| `STELLAR_RPC_URL`            | Mainnet RPC endpoint, least-privilege provider credential if needed | Platform lead       |
| `STELLAR_NETWORK_PASSPHRASE` | Must be `Public Global Stellar Network ; September 2015`            | Platform lead       |
| `STELLOC_VAULT_CONTRACT_ID`  | Reviewed Mainnet vault contract ID                                  | Smart-contract lead |
| `DATABASE_URL`               | TLS-enabled, least-privilege application database user              | Data lead           |
| `STELLOC_ACCESS_TOKENS`      | API bearer-token set, stored only as a managed secret               | Security lead       |

Set `NODE_ENV=production` as a normal deployment environment variable. It is
not secret. Production startup rejects absent database/access credentials,
the Testnet network passphrase, and RPC URLs that identify as Testnet.

## Logging and CI controls

Fastify removes authorization, organisation, idempotency and known
secret-bearing request fields from logs. Configuration errors report variable
names only, never values. GitHub Actions runs Gitleaks for every pull request
and push. The scanner allowlists only the tracked local `.env.example` and
configuration-test fixtures; production source and deployment configuration
remain scanned. Treat a scan finding as a security incident: revoke the
exposed credential first, then remove it from source and history with
security-owner approval.

## Rotation rehearsal

Perform this in a non-production environment before every Mainnet release and
record the date, operator, affected secret name and rollback result in the
release ticket.

1. Add a new API-token entry or database credential to the managed secret
   store while keeping the old credential active.
2. Deploy a new instance and verify `/health`, authenticated tenant access,
   migration verification and a Testnet signed-transaction relay.
3. Shift traffic to the new instance and confirm old credentials are no longer
   used in database/RPC access logs.
4. Revoke the old credential, redeploy, and repeat the checks.
5. If any check fails, restore the previous managed-secret version, stop
   transaction preparation, and open an incident record.

Never paste secret values into the rehearsal evidence; record secret names and
managed-secret version identifiers only.
