# Legal, custody and treasury sign-off

This document is a release-gate checklist, not legal advice. Stelloc must not
operate with Mainnet funds until qualified counsel and each treasury owner have
completed and signed the release ticket for the jurisdictions in scope.

## Required decisions

- **Jurisdiction and users:** identify every country where Stelloc is offered,
  the organisation types served, and any licensing, payments, AML/sanctions,
  data-protection or consumer-disclosure obligations.
- **Custody:** confirm that users keep wallet credentials and that Stelloc does
  not custody assets, sign transactions, or have unilateral transfer access.
  Document the wallet/recovery-support boundary in user-facing language.
- **Treasury authority:** for every organisation, record who may create an
  allocation, request a payment, approve it, administer roles, and revoke
  authority. Verify that independent approval matches its board/finance policy.
- **Asset policy:** identify permitted Stellar assets, issuer due diligence,
  valuation/accounting treatment, recipient screening and transaction limits.
- **User disclosures:** publish plain-language Testnet/Mainnet status, fees,
  irreversibility, supported assets, support contacts, incident procedure and
  privacy/data-retention terms.

## Release ticket evidence

Record links—not sensitive files—to the following:

| Evidence                                               | Accountable signatory      | Status |
| ------------------------------------------------------ | -------------------------- | ------ |
| Jurisdictional legal review and required registrations | Qualified counsel          |        |
| Custody and wallet recovery policy                     | Product + security leads   |        |
| Organisation treasury authority resolution             | Organisation finance owner |        |
| Asset, sanctions and recipient policy                  | Compliance owner           |        |
| User disclosures and privacy notice                    | Product owner              |        |
| Mainnet funds and fee-cost approval                    | Executive/treasury owner   |        |

Any unresolved item blocks Mainnet. A code merge, Testnet transaction, or
passing CI check does not substitute for an approval.

## Enforced release-policy record

After all approvals are complete, operators encode the approved public scope
and evidence references in the managed-secret `STELLOC_RELEASE_POLICY_JSON`.
The record is schema-validated at startup and must contain:

- `schemaVersion: 1` and `status: "approved"`;
- ISO two-letter jurisdictions and permitted organisation types (`ngo`,
  `government`, `corporate`, or `community`);
- `custodyModel: "non-custodial"`;
- exact supported Stellar token contract IDs;
- retention days plus published HTTPS terms and privacy URLs;
- one named, timestamped evidence reference and SHA-256 from qualified counsel,
  product, security, compliance and treasury owners.

Mainnet startup fails if any approval role is absent, the policy is draft, or
the custody model differs. Allocation preparation rejects a token outside the
policy. `/policy` publishes only the operational scope and disclosure links; it
deliberately excludes signatory and private evidence details.

Counsel should adapt and approve the
[user disclosure baseline](user-disclosures.md). Each organisation must retain
the authority described in the
[treasury authorization baseline](treasury-authorization-policy.md).
