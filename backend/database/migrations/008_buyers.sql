-- ZENTHARA | Migración 008: expedientes de compradores
-- BORRADOR TÉCNICO: ejecutar únicamente en PostgreSQL de pruebas hasta revisión final.
-- No almacenar identificaciones oficiales ni documentos sensibles en esta tabla.

BEGIN;

CREATE TABLE IF NOT EXISTS buyers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  development_id uuid,
  seller_user_id uuid,
  primary_name text NOT NULL CHECK (length(trim(primary_name)) BETWEEN 3 AND 160),
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\\+[1-9][0-9]{7,14}$'),
  email text,
  beneficiary_name text,
  beneficiary_phone_e164 text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyers_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT buyers_development_same_tenant_fk
    FOREIGN KEY (tenant_id, development_id)
    REFERENCES developments(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT buyers_seller_same_tenant_fk
    FOREIGN KEY (tenant_id, seller_user_id)
    REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT buyers_beneficiary_complete
    CHECK (
      (beneficiary_name IS NULL AND beneficiary_phone_e164 IS NULL)
      OR
      (beneficiary_name IS NOT NULL AND beneficiary_phone_e164 IS NOT NULL
       AND length(trim(beneficiary_name)) BETWEEN 3 AND 160
       AND beneficiary_phone_e164 ~ '^\\+[1-9][0-9]{7,14}$')
    ),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_buyers_tenant_created
  ON buyers(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_buyers_tenant_seller
  ON buyers(tenant_id, seller_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_buyers_tenant_development
  ON buyers(tenant_id, development_id, created_at DESC);

ALTER TABLE buyers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS buyers_staff_read ON buyers;
CREATE POLICY buyers_staff_read ON buyers
  FOR SELECT
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = buyers.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND (
          m.role IN ('owner_admin', 'backup_admin', 'secretary')
          OR (m.role = 'seller' AND buyers.seller_user_id = m.user_id)
        )
    )
  );

DROP POLICY IF EXISTS buyers_staff_insert ON buyers;
CREATE POLICY buyers_staff_insert ON buyers
  FOR INSERT
  WITH CHECK (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = buyers.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND (
          m.role IN ('owner_admin', 'backup_admin', 'secretary')
          OR (m.role = 'seller' AND buyers.seller_user_id = m.user_id)
        )
    )
  );

DROP POLICY IF EXISTS buyers_admin_update ON buyers;
CREATE POLICY buyers_admin_update ON buyers
  FOR UPDATE
  USING (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = buyers.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin', 'secretary')
    )
  )
  WITH CHECK (
    tenant_id = zenthara_current_tenant_id()
    AND EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = buyers.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
        AND m.role IN ('owner_admin', 'backup_admin', 'secretary')
    )
  );

COMMENT ON TABLE buyers IS
  'Expediente mínimo de comprador titular y un beneficiario opcional, aislado por empresa y vendedor asignado.';

COMMIT;
