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
