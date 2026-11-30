CREATE TYPE member_role AS ENUM (
  'organization_admin',
  'allocation_owner',
  'approver',
  'requester',
  'auditor'
);

CREATE TABLE organizations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE members (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  stellar_address TEXT NOT NULL,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, stellar_address)
);

CREATE TABLE member_roles (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  role member_role NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, role)
);

CREATE TABLE approval_authorities (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  vault_contract_id TEXT NOT NULL,
  allocation_id BIGINT NOT NULL CHECK (allocation_id >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  CHECK ((active AND revoked_at IS NULL) OR (NOT active AND revoked_at IS NOT NULL)),
  UNIQUE (organization_id, member_id, vault_contract_id, allocation_id)
);

CREATE INDEX approval_authorities_active_lookup
  ON approval_authorities (organization_id, vault_contract_id, allocation_id, member_id)
  WHERE active;
