-- A wallet may retry after a dropped response. Persisting the caller-provided
-- key stops that retry from broadcasting a second copy of the same intent.
CREATE TABLE wallet_transaction_submissions (
  idempotency_key UUID PRIMARY KEY,
  transaction_hash TEXT NOT NULL,
  submission_status TEXT NOT NULL,
  confirmation_state TEXT NOT NULL CHECK (confirmation_state IN ('pending', 'success', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX wallet_transaction_submissions_transaction_hash_idx
  ON wallet_transaction_submissions (transaction_hash);
