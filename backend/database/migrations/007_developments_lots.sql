-- ZENTHARA | Migración 007: desarrollos e inventario de lotes
-- BORRADOR TÉCNICO: aplicar solo en bases de prueba hasta completar revisión.
-- Cada registro pertenece a un tenant y toda relación incluye tenant_id.

BEGIN;

CREATE TABLE IF NOT EXISTS developments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'closed')),
  currency char(3) NOT NULL DEFAULT 'MXN'
    CHECK (currency = 'MXN'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_developments_tenant_status
  ON developments(tenant_id, status);

CREATE TABLE IF NOT EXISTS lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  development_id uuid NOT NULL,
  block text NOT NULL DEFAULT '',
  lot_number text NOT NULL,
  area_m2 numeric(12,2) NOT NULL CHECK (area_m2 > 0),
  frontage_m numeric(10,2) CHECK (frontage_m IS NULL OR frontage_m > 0),
  depth_m numeric(10,2) CHECK (depth_m IS NULL OR depth_m > 0),
  price_mxn numeric(14,2) NOT NULL CHECK (price_mxn >= 0),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'reserved', 'sold', 'partner_only')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lots_development_same_tenant_fk
    FOREIGN KEY (tenant_id, development_id)
    REFERENCES developments(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, development_id, block, lot_number),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_lots_tenant_development_status
  ON lots(tenant_id, development_id, status);

ALTER TABLE developments ENABLE ROW LEVEL SECURITY;
ALTER TABLE lots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS development_staff_read ON developments;
CREATE POLICY development_staff_read ON developments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = developments.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin', 'secretary', 'seller')
    )
  );

DROP POLICY IF EXISTS development_admin_write ON developments;
CREATE POLICY development_admin_write ON developments
  FOR ALL
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = developments.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin')
    )
  )
  WITH CHECK (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = developments.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin')
    )
  );

DROP POLICY IF EXISTS lot_staff_read ON lots;
CREATE POLICY lot_staff_read ON lots
  FOR SELECT
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = lots.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin', 'secretary', 'seller')
        AND (lots.status <> 'partner_only' OR m.role IN ('owner_admin', 'backup_admin'))
    )
  );

DROP POLICY IF EXISTS lot_admin_write ON lots;
CREATE POLICY lot_admin_write ON lots
  FOR ALL
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = lots.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin')
    )
  )
  WITH CHECK (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = lots.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin')
    )
  );

COMMENT ON TABLE developments IS
  'Catálogo de desarrollos inmobiliarios aislado por empresa; solo administradores pueden modificarlo.';
COMMENT ON TABLE lots IS
  'Inventario de lotes aislado por empresa; partner_only solo es visible para administradores.';

COMMIT;
