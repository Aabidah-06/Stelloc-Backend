# Testnet treasury release rehearsal

This is the evidence procedure for backend issue #15. It must be run against
the deployed Testnet vault with two different, funded Testnet wallet accounts:
an allocation owner/requester and an independent approver. The API, this
repository and the frontend must never receive either wallet's secret key.

## Preconditions

- Record the Testnet vault contract ID, backend revision and API base URL.
- Create a fresh Testnet allocation with an allowed recipient, payment limit
  and expiry sufficiently far ahead for the rehearsal.
- Ensure the API has PostgreSQL persistence, migrations applied and a tenant
  administrator configured for the two rehearsal members.
- Start an evidence file from
  [`testnet-release-evidence-template.md`](testnet-release-evidence-template.md).

## Required journey

1. The owner uses `POST /v1/vault/transactions` to prepare
   `create-allocation`, signs the returned XDR in their wallet, and submits it
   to `POST /v1/vault/transactions/submit`.
2. Refresh the submitted hash with
   `GET /v1/vault/transactions/:transactionHash/status` until successful.
3. Repeat preparation, wallet signing, submission and confirmation for
   `deposit` and `request-payment`.
4. A different wallet signs `approve-payment`; record its distinct public
   account and resulting transaction hash.
5. Sign and submit `execute-payment`, then confirm the recipient received the
   Testnet asset.
6. Run `POST /v1/audit/index`, then retrieve both
   `GET /v1/audit/allocations/:allocationId` and
   `GET /v1/audit/payments/:paymentId`. Save the API output with transaction
   hashes and event identifiers redacted only where necessary.

## Required rejection evidence

Capture the API response or wallet/contract result for each expected failure:

- requester attempts self-approval;
- recipient outside the allocation allowlist;
- payment above the allocation limit; and
- an expired allocation or a duplicate signed-XDR submission.

## Completion rule

Attach the completed evidence template, transaction hashes, audit API output
and wallet screenshots to the release ticket. A backend owner and frontend
owner must both attest that no private key was entered into either product.
Only then may issue #15 be closed.
