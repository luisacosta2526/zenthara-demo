-- ZENTHARA | Migración 010: registro y validación inicial de pagos
-- BORRADOR: ejecutar solo en PostgreSQL de CI hasta revisión y aprobación de producción.
-- No guarda datos completos de cuentas bancarias ni tarjetas.

BEGIN;

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  buyer_id uuid NOT NULL,
  development_id uuid,
  reservation_id uuid,
  idempotency_key uuid NOT NULL,
  amount_mxn numeric(14,2) NOT NULL CHECK (amount_mxn > 0),
  method text NOT NULL CHECK (method IN ('cash', 'bank_transfer')),
  status text NOT NULL CHECK (status IN ('pending_validation', 'validated', 'rejected', 'reversed')),
  reference text CHECK (reference IS NULL OR length(trim(reference)) BETWEEN 1 AND 120),
  captured_by uuid NOT NULL,
  validated_by uuid,
  validated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_buyer_same_tenant_fk
    FOREIGN KEY (tenant_id, buyer_id) REFERENCES buyers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payments_development_same_tenant_fk
    FOREIGN KEY (tenant_id, development_id) REFERENCES developments(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payments_reservation_same_tenant_fk
    FOREIGN KEY (tenant_id, reservation_id) REFERENCES lot_reservations(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payments_capturer_same_tenant_fk
    FOREIGN KEY (tenant_id, captured_by) REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT payments_validator_same_tenant_fk
    FOREIGN KEY (tenant_id, validated_by) REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT payments_validation_fields_check CHECK (
    (status IN ('validated', 'reversed') AND validated_by IS NOT NULL AND validated_at IS NOT NULL)
    OR (status IN ('pending_validation', 'rejected'))
  ),
  CONSTRAINT payments_transfer_reference_check CHECK (
    method <> 'bank_transfer' OR reference IS NOT NULL
  ),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_created
  ON payments(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_buyer_created
  ON payments(tenant_id, buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_pending
  ON payments(tenant_id, created_at)
  WHERE status = 'pending_validation';
CREATE INDEX IF NOT EXISTS idx_payments_reservation
  ON payments(tenant_id, reservation_id)
  WHERE reservation_id IS NOT NULL;

-- Validar el saldo del enganche también en la base de datos y serializar
-- cobros concurrentes del mismo apartado.
CREATE OR REPLACE FUNCTION zenthara_guard_reservation_payment_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  required_deposit numeric(14,2);
  captured_total numeric(14,2);
BEGIN
  IF NEW.reservation_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT deposit_required_mxn INTO required_deposit
    FROM lot_reservations
   WHERE tenant_id = NEW.tenant_id
     AND id = NEW.reservation_id
     AND buyer_id = NEW.buyer_id
     AND status IN ('active', 'extension_requested')
     AND deposit_status = 'pending'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El apartado no admite pagos o no corresponde al comprador'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(sum(amount_mxn), 0) INTO captured_total
    FROM payments
   WHERE tenant_id = NEW.tenant_id
     AND reservation_id = NEW.reservation_id
     AND status IN ('pending_validation', 'validated');

  IF captured_total + NEW.amount_mxn > required_deposit THEN
    RAISE EXCEPTION 'El pago supera el saldo pendiente del enganche'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION zenthara_guard_reservation_payment_amount() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_guard_reservation_payment_amount ON payments;
CREATE TRIGGER trg_guard_reservation_payment_amount
BEFORE INSERT ON payments
FOR EACH ROW EXECUTE FUNCTION zenthara_guard_reservation_payment_amount();

-- Al validar pagos parciales que cubran el enganche, el apartado se marca
-- verificado. Un pago pendiente o rechazado nunca cuenta para el enganche.
CREATE OR REPLACE FUNCTION zenthara_apply_validated_reservation_deposit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  total_validated numeric(14,2);
  required_deposit numeric(14,2);
BEGIN
  IF NEW.status = 'validated' AND NEW.reservation_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    SELECT deposit_required_mxn INTO required_deposit
      FROM lot_reservations
     WHERE tenant_id = NEW.tenant_id AND id = NEW.reservation_id
       AND buyer_id = NEW.buyer_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El pago no corresponde al comprador del apartado'
        USING ERRCODE = '23514';
    END IF;

    SELECT COALESCE(sum(amount_mxn), 0) INTO total_validated
      FROM payments
     WHERE tenant_id = NEW.tenant_id
       AND reservation_id = NEW.reservation_id
       AND status = 'validated';

    IF total_validated >= required_deposit THEN
      UPDATE lot_reservations
         SET deposit_status = 'verified', updated_at = now()
       WHERE tenant_id = NEW.tenant_id AND id = NEW.reservation_id
         AND deposit_status = 'pending';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION zenthara_apply_validated_reservation_deposit() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_apply_validated_reservation_deposit ON payments;
CREATE TRIGGER trg_apply_validated_reservation_deposit
AFTER INSERT OR UPDATE OF status ON payments
FOR EACH ROW EXECUTE FUNCTION zenthara_apply_validated_reservation_deposit();

-- Los importes y la identidad del cobro son inmutables; solo cambia su decisión.
CREATE OR REPLACE FUNCTION zenthara_guard_payment_updates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id
     OR NEW.development_id IS DISTINCT FROM OLD.development_id
     OR NEW.reservation_id IS DISTINCT FROM OLD.reservation_id
     OR NEW.amount_mxn IS DISTINCT FROM OLD.amount_mxn
     OR NEW.method IS DISTINCT FROM OLD.method
     OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.captured_by IS DISTINCT FROM OLD.captured_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Los datos originales del pago no pueden modificarse'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (OLD.status = 'pending_validation' AND NEW.status IN ('validated', 'rejected'))
    OR (OLD.status = 'validated' AND NEW.status = 'reversed')
  ) THEN
    RAISE EXCEPTION 'Transición de estado de pago no permitida'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_payment_updates ON payments;
CREATE TRIGGER trg_guard_payment_updates
BEFORE UPDATE ON payments
FOR EACH ROW EXECUTE FUNCTION zenthara_guard_payment_updates();

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payments_staff_read ON payments;
CREATE POLICY payments_staff_read ON payments
FOR SELECT USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = payments.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND (
        m.role IN ('owner_admin', 'backup_admin', 'secretary')
        OR (m.role = 'seller' AND EXISTS (
          SELECT 1 FROM buyers b
           WHERE b.tenant_id = payments.tenant_id
             AND b.id = payments.buyer_id
             AND b.seller_user_id = m.user_id
        ))
      )
  )
);

DROP POLICY IF EXISTS payments_staff_insert ON payments;
CREATE POLICY payments_staff_insert ON payments
FOR INSERT WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND captured_by = zenthara_current_user_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = payments.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin', 'secretary')
  )
  AND (
    (method = 'cash' AND status = 'validated'
      AND validated_by = zenthara_current_user_id() AND validated_at IS NOT NULL)
    OR
    (method = 'bank_transfer' AND status = 'pending_validation'
      AND validated_by IS NULL AND validated_at IS NULL)
  )
);

DROP POLICY IF EXISTS payments_admin_update ON payments;
CREATE POLICY payments_admin_update ON payments
FOR UPDATE USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = payments.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
) WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = payments.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
);

COMMENT ON TABLE payments IS
  'Registro de cobros. Transferencias requieren validación administrativa; no almacena datos bancarios completos.';
COMMENT ON COLUMN payments.status IS
  'validated solo después de confirmación permitida; solo pagos validados cuentan para enganches.';

COMMIT;
