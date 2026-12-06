# Treasury authorization policy baseline

Each organisation must approve a private treasury authority record before
Mainnet onboarding. The record must identify:

- the governing body or finance owner granting authority;
- who may administer members and roles;
- who may create and fund allocations;
- who may request payments;
- a distinct allocation approver and the limits of that authority;
- permitted Stellar token contract IDs, issuers, recipients and transaction
  limits;
- how authority is revoked, how wallet signers are recovered, and who responds
  to incidents;
- the retention location for board resolutions, grant restrictions, invoices,
  approvals and Stellar transaction hashes.

The backend role and allocation-authority records are supporting controls, not
a replacement for the organisation's legal authority. The Soroban vault remains
the final enforcement layer for allocation recipient, amount, approval, balance
and expiry restrictions.

Mainnet onboarding must be refused when the organisation type or jurisdiction
is absent from the approved release policy, a requested token contract is not
listed, or the organisation cannot identify independent request and approval
authority.
