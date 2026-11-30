-- Soroban RPC event IDs are immutable and unique. They make replays safe.
CREATE TABLE vault_audit_events (
  event_id TEXT PRIMARY KEY,
  vault_contract_id TEXT NOT NULL,
  transaction_hash TEXT NOT NULL,
  ledger_sequence BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  allocation_id NUMERIC,
  payment_id NUMERIC,
  payload JSONB NOT NULL,
  ledger_closed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX vault_audit_events_allocation_history_idx
  ON vault_audit_events (vault_contract_id, allocation_id, ledger_sequence, event_id);

CREATE INDEX vault_audit_events_payment_history_idx
  ON vault_audit_events (vault_contract_id, payment_id, ledger_sequence, event_id);

-- Advance this only in the same database transaction that upserts a page of events.
CREATE TABLE vault_event_cursors (
  vault_contract_id TEXT PRIMARY KEY,
  rpc_cursor TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
