# Stelloc user disclosures baseline

This baseline is product language for qualified counsel to adapt and approve in
each supported jurisdiction. It is not legal advice and does not itself enable
Mainnet.

## Purpose-bound allocations

Stelloc helps an organisation place funds into a Soroban allocation with a
permitted token, recipient list, per-payment limit, expiry and independent
approver. The smart contract rejects payments that do not meet those rules.
Blockchain transactions are irreversible after confirmation; users must review
the allocation and wallet transaction before signing.

## Non-custodial boundary

Stelloc does not request, receive or store wallet secret keys. A user-controlled
wallet signs transactions. Stelloc prepares and may relay the signed envelope,
but cannot change a signed transaction or independently move allocation funds.
Users remain responsible for wallet access, recovery phrases and authorised
signers. Support cannot recover a lost wallet credential.

## Network, assets and availability

The public `/policy` endpoint identifies whether the service is on Testnet or
Mainnet and lists approved jurisdictions, organisation types, Stellar token
contract IDs, retention period, and current terms/privacy links. If it reports
`mainnetEnabled: false`, no real funds should be sent. Users must confirm the
token contract and issuer; token value, redemption and issuer solvency are not
guaranteed by Stelloc.

Stellar network, RPC, database, wallet and internet failures may delay a
transaction or audit view. An uncertain submission must be checked by its
transaction hash before retrying with the same idempotency key.

## Fees, records and support

The wallet displays network fees before signing. Organisations may incur wallet,
token issuer, hosting or service costs disclosed in their agreement. Stelloc
retains operational, authorisation and allocation audit records for the period
shown by `/policy`, subject to applicable law. Published terms and privacy
notices must state the support and incident contact appropriate to the target
jurisdiction.
