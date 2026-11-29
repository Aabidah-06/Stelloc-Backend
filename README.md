# Stelloc Backend

Application API and event indexer for Stelloc, a purpose-bound treasury system
on Stellar. The backend is deliberately *not* an authority over fund balances
or payment restrictions: those are enforced by `Stelloc-Contracts` on Soroban.

## Responsibilities

- Organisation, member, role, and recipient-directory management.
- Payment request metadata and off-chain evidence references.
- Reading/indexing allocation and payment events from Stellar RPC.
- Preparing unsigned Soroban transactions for wallet signing.
- Audit views, exports, notifications, and reconciliation status.

## Contract integration boundary

The backend reads contract state and submits transactions on the user's behalf
only after the required wallet signatures are supplied. It never holds treasury
keys and must not mirror or override policy decisions.

The first supported contract actions are:

`create_allocation`, `deposit`, `request_payment`, `approve_payment`, and
`execute_payment`.

See [Stelloc Contracts](https://github.com/Stellocation/Stelloc-Contracts) for
the canonical rules and data structures.

## Planned stack

TypeScript, Node.js, PostgreSQL, and Stellar RPC. This repository will add the
runtime once the contract interface has passed its initial testnet test suite.
