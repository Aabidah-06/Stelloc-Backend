# Mainnet go/no-go release record

Status is **NO-GO** until every required evidence item below is attached and
the named accountable owners sign this release record. CI, a code merge, or a
Testnet deployment never changes this status.

## Release identity

- Release date/time (UTC):
- Backend revision and immutable deployment artifact:
- Mainnet vault contract ID and verified WASM hash:
- Target frontend origin(s):
- Proposed Mainnet fee and operating-cost budget:

## Gate evidence

| Gate                                                 | Evidence link | Accountable owner         | Approved date |
| ---------------------------------------------------- | ------------- | ------------------------- | ------------- |
| Independent contract security review                 |               | Smart-contract lead       |               |
| Two-wallet Testnet release rehearsal                 |               | Backend + frontend leads  |               |
| Tenant/access-control review                         |               | Security lead             |               |
| Migration, audit cursor and backup-restore rehearsal |               | Data lead                 |               |
| Managed secrets and rotation rehearsal               |               | Platform lead             |               |
| Monitoring, alert and incident rehearsal             |               | Platform + incident leads |               |
| Legal, custody and treasury policy approval          |               | Product/treasury owner    |               |
| Mainnet cost and funding approval                    |               | Executive/treasury owner  |               |

## Decision

- [ ] **APPROVED_FOR_MAINNET** — every row has evidence and the accountable
      owner has signed.
- [ ] **NO-GO** — missing evidence, unresolved risk or insufficient approved
      Mainnet funding. Record the remediation issue(s):

Security lead signature/date:

Treasury owner signature/date:

Incident commander signature/date:

## Machine-verifiable record

The human ticket above is accompanied by `STELLOC_MAINNET_RELEASE_JSON`. Begin
with [`mainnet-release-no-go.example.json`](mainnet-release-no-go.example.json)
and keep `status: "NO_GO"` while evidence is incomplete. The validator requires
all of these gates before it accepts `APPROVED_FOR_MAINNET`:

1. Contract security and reproducible artifact.
2. Transaction integrity.
3. Tenant access control.
4. Audit data and migrations.
5. Testnet end-to-end evidence.
6. Secrets and rotation.
7. Backup and clean restore.
8. Monitoring and incident rehearsal.
9. Legal, custody and treasury approval.

Each gate carries a named owner, approval time, private evidence URL and
SHA-256. Separate security, platform and product/treasury owners must sign the
final record. The record also requires security, on-call, incident commander
and treasury escalation references plus a tested rollback-plan hash.

The cost section records the quote time and expiry, observed XLM/USD rate,
current Stellar base reserve, estimated account reserve and transaction fees,
RPC, database, backend, frontend, monitoring and contingency costs. The
validator rejects estimates above the approved USD/XLM caps or an expired
approval. Values must come from current ledger/vendor evidence; this repository
does not hard-code prices.

Validate a local access-controlled record with:

```sh
npm run release:verify -- path/to/release-record.json
```

For the real decision, store the JSON as the
`STELLOC_MAINNET_RELEASE_JSON` secret in GitHub's protected
`mainnet-approval` environment and manually run the **Mainnet release gate**
workflow. Configure required environment reviewers outside the repository.

Runtime configuration cross-checks the approved backend commit, vault contract,
WASM hash, legal-policy hash and frontend origins. A mismatch stops startup.
The public `/release` endpoint exposes status and immutable identifiers but not
owner names, contacts or evidence URLs.
