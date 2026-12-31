-- ZENTHARA | Migración inicial de identidad multiempresa
-- BORRADOR TÉCNICO: no ejecutar en producción sin revisión y pruebas de seguridad.
-- El servidor debe establecer app.user_id y app.tenant_id después de autenticar
-- al usuario. Nunca confiar en valores enviados directamente por el navegador.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial', 'active', 'suspended', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  phone_e164 text UNIQUE,
  full_name text NOT NULL,
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'active', 'locked', 'disabled')),
  second_factor_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS tenant_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  role text NOT NULL
    CHECK (role IN ('owner_admin', 'backup_admin', 'secretary', 'seller', 'buyer')),
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user_status
  ON tenant_memberships(user_id, status);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES app_users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_tenant_created
  ON audit_events(tenant_id, created_at DESC);

-- Contexto de sesión establecido exclusivamente por el backend autenticado.
CREATE OR REPLACE FUNCTION zenthara_current_user_id()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION zenthara_current_tenant_id()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

-- Un usuario solo ve las empresas a las que pertenece activamente.
DROP POLICY IF EXISTS tenant_member_can_read_tenant ON tenants;
CREATE POLICY tenant_member_can_read_tenant ON tenants
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = tenants.id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
    )
  );

-- El usuario puede consultar su propio perfil.
DROP POLICY IF EXISTS user_can_read_self ON app_users;
CREATE POLICY user_can_read_self ON app_users
  FOR SELECT
  USING (id = zenthara_current_user_id());

-- El usuario solo puede consultar sus propias membresías.
DROP POLICY IF EXISTS user_can_read_own_memberships ON tenant_memberships;
CREATE POLICY user_can_read_own_memberships ON tenant_memberships
  FOR SELECT
  USING (user_id = zenthara_current_user_id());

-- La bitácora solo se consulta dentro de la empresa activa.
DROP POLICY IF EXISTS tenant_member_can_read_audit ON audit_events;
CREATE POLICY tenant_member_can_read_audit ON audit_events
  FOR SELECT
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = audit_events.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
    )
  );

-- No se crean políticas UPDATE/DELETE para audit_events: la bitácora es inmutable
-- para los roles de aplicación. El backend deberá usar un rol SQL restringido.

COMMIT;
