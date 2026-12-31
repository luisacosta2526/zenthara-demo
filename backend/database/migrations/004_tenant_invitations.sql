-- ZENTHARA | Migración 004: invitaciones privadas por empresa
-- Borrador: no ejecutar en producción hasta validar PostgreSQL, permisos y RLS.
BEGIN;

CREATE TABLE IF NOT EXISTS tenant_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  invited_by_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  email text,
  phone_e164 text,
  role text NOT NULL
    CHECK (role IN ('owner_admin', 'backup_admin', 'secretary', 'seller', 'buyer')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  accepted_by_user_id uuid REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_tenant_invitations_pending
  ON tenant_invitations(tenant_id, expires_at)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_invitation_pending_email
  ON tenant_invitations(tenant_id, lower(email), role)
  WHERE email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_invitation_pending_phone
  ON tenant_invitations(tenant_id, phone_e164, role)
  WHERE phone_e164 IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

-- No hay registro público. Las invitaciones solo las crea una administración
-- autenticada y el token se entrega por un canal externo verificado.
COMMIT;
