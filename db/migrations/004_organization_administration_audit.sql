CREATE TABLE organization_administration_events (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_member_id UUID NOT NULL REFERENCES members(id),
  event_type TEXT NOT NULL,
  target_member_id UUID REFERENCES members(id),
  target_authority_id UUID,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX organization_administration_events_tenant_idx
  ON organization_administration_events (organization_id, created_at, id);
