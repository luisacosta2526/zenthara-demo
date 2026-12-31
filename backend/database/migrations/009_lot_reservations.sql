-- ZENTHARA | Migración 009: configuración y apartados de lotes
-- BORRADOR TÉCNICO. Solo pruebas hasta completar API, auditoría y revisión de permisos.
-- La reserva retiene el lote mientras se verifica el enganche; no acredita pagos.

BEGIN;

ALTER TABLE developments
  ADD COLUMN IF NOT EXISTS reservation_deposit_mxn numeric(14,2) NOT NULL DEFAULT 10000
    CHECK (reservation_deposit_mxn >= 0),
  ADD COLUMN IF NOT EXISTS reservation_days integer NOT NULL DEFAULT 15
    CHECK (reservation_days BETWEEN 1 AND 15);

CREATE TABLE IF NOT EXISTS lot_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  buyer_id uuid NOT NULL,
  seller_user_id uuid,
  deposit_required_mxn numeric(14,2) NOT NULL CHECK (deposit_required_mxn >= 0),
  deposit_status text NOT NULL DEFAULT 'pending'
    CHECK (deposit_status IN ('pending', 'verified', 'rejected')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'extension_requested', 'expired', 'cancelled', 'converted')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reservations_lot_same_tenant_fk
    FOREIGN KEY (tenant_id, lot_id) REFERENCES lots(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT reservations_buyer_same_tenant_fk
    FOREIGN KEY (tenant_id, buyer_id) REFERENCES buyers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT reservations_seller_same_tenant_fk
    FOREIGN KEY (tenant_id, seller_user_id)
    REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT reservations_creator_same_tenant_fk
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_open_reservation_per_lot
  ON lot_reservations(tenant_id, lot_id)
  WHERE status IN ('active', 'extension_requested');

CREATE INDEX IF NOT EXISTS idx_reservations_tenant_expiry
  ON lot_reservations(tenant_id, expires_at)
  WHERE status IN ('active', 'extension_requested');

CREATE TABLE IF NOT EXISTS reservation_extension_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  requested_days integer NOT NULL CHECK (requested_days BETWEEN 1 AND 15),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT extension_reservation_same_tenant_fk
    FOREIGN KEY (tenant_id, reservation_id)
    REFERENCES lot_reservations(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT extension_requester_same_tenant_fk
    FOREIGN KEY (tenant_id, requested_by)
    REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT extension_decider_same_tenant_fk
    FOREIGN KEY (tenant_id, decided_by)
    REFERENCES tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_pending_extension_per_reservation
  ON reservation_extension_requests(tenant_id, reservation_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_extension_requests_pending
  ON reservation_extension_requests(tenant_id, created_at DESC)
  WHERE status = 'pending';

-- El trigger bloquea la fila del lote y libera apartados vencidos antes
-- de permitir otro. El índice único es la segunda barrera ante concurrencia.
CREATE OR REPLACE FUNCTION zenthara_expire_old_lot_reservations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM lots
   WHERE id = NEW.lot_id AND tenant_id = NEW.tenant_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote no encontrado para la empresa seleccionada'
      USING ERRCODE = '23503';
  END IF;

  UPDATE lot_reservations
     SET status = 'expired', updated_at = now()
   WHERE tenant_id = NEW.tenant_id
     AND lot_id = NEW.lot_id
     AND status IN ('active', 'extension_requested')
     AND expires_at <= now()
     AND deposit_status <> 'verified';

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION zenthara_expire_old_lot_reservations() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_expire_old_lot_reservations ON lot_reservations;
CREATE TRIGGER trg_expire_old_lot_reservations
BEFORE INSERT ON lot_reservations
FOR EACH ROW EXECUTE FUNCTION zenthara_expire_old_lot_reservations();

-- Reflejar la solicitud de prórroga en el estado del apartado sin
-- conceder permisos de actualización directa al vendedor.
CREATE OR REPLACE FUNCTION zenthara_mark_extension_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE lot_reservations
     SET status = 'extension_requested', updated_at = now()
   WHERE tenant_id = NEW.tenant_id
     AND id = NEW.reservation_id
     AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El apartado ya no está disponible para solicitar prórroga'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION zenthara_clear_extension_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE lot_reservations
     SET status = 'active', updated_at = now()
   WHERE tenant_id = NEW.tenant_id
     AND id = NEW.reservation_id
     AND status = 'extension_requested';
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION zenthara_mark_extension_requested() FROM PUBLIC;
REVOKE ALL ON FUNCTION zenthara_clear_extension_requested() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_mark_extension_requested ON reservation_extension_requests;
CREATE TRIGGER trg_mark_extension_requested
AFTER INSERT ON reservation_extension_requests
FOR EACH ROW EXECUTE FUNCTION zenthara_mark_extension_requested();

DROP TRIGGER IF EXISTS trg_clear_extension_requested ON reservation_extension_requests;
CREATE TRIGGER trg_clear_extension_requested
AFTER UPDATE OF status ON reservation_extension_requests
FOR EACH ROW
WHEN (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected'))
EXECUTE FUNCTION zenthara_clear_extension_requested();

-- Mantener el estado del inventario sincronizado sin exponer datos de otros vendedores.
CREATE OR REPLACE FUNCTION zenthara_sync_lot_reservation_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('active', 'extension_requested') THEN
    UPDATE lots SET status = 'reserved', updated_at = now()
     WHERE tenant_id = NEW.tenant_id AND id = NEW.lot_id
       AND status = 'available';
  ELSIF NEW.status = 'converted' THEN
    UPDATE lots SET status = 'sold', updated_at = now()
     WHERE tenant_id = NEW.tenant_id AND id = NEW.lot_id;
  ELSIF NEW.status IN ('expired', 'cancelled') THEN
    IF NOT EXISTS (
      SELECT 1 FROM lot_reservations r
       WHERE r.tenant_id = NEW.tenant_id AND r.lot_id = NEW.lot_id
         AND r.id <> NEW.id
         AND r.status IN ('active', 'extension_requested')
         AND (r.deposit_status = 'verified' OR r.expires_at > now())
    ) THEN
      UPDATE lots SET status = 'available', updated_at = now()
       WHERE tenant_id = NEW.tenant_id AND id = NEW.lot_id
         AND status = 'reserved';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION zenthara_lot_effective_status(
  p_tenant_id uuid, p_lot_id uuid, p_current_status text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_tenant_id IS DISTINCT FROM zenthara_current_tenant_id() THEN
    RETURN p_current_status;
  END IF;
  IF p_current_status = 'reserved' AND NOT EXISTS (
    SELECT 1 FROM lot_reservations r
     WHERE r.tenant_id = p_tenant_id AND r.lot_id = p_lot_id
       AND r.status IN ('active', 'extension_requested')
       AND (r.deposit_status = 'verified' OR r.expires_at > now())
  ) THEN
    RETURN 'available';
  END IF;
  RETURN p_current_status;
END;
$$;

REVOKE ALL ON FUNCTION zenthara_sync_lot_reservation_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zenthara_lot_effective_status(uuid, uuid, text) TO PUBLIC;

DROP TRIGGER IF EXISTS trg_sync_lot_reservation_status ON lot_reservations;
CREATE TRIGGER trg_sync_lot_reservation_status
AFTER INSERT OR UPDATE OF status ON lot_reservations
FOR EACH ROW EXECUTE FUNCTION zenthara_sync_lot_reservation_status();

ALTER TABLE lot_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_extension_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reservations_staff_read ON lot_reservations;
CREATE POLICY reservations_staff_read ON lot_reservations
FOR SELECT USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = lot_reservations.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND (
        m.role IN ('owner_admin', 'backup_admin', 'secretary')
        OR (m.role = 'seller' AND lot_reservations.seller_user_id = m.user_id)
      )
  )
);

DROP POLICY IF EXISTS reservations_staff_insert ON lot_reservations;
CREATE POLICY reservations_staff_insert ON lot_reservations
FOR INSERT WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND created_by = zenthara_current_user_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = lot_reservations.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin', 'secretary', 'seller')
  )
);

DROP POLICY IF EXISTS reservations_admin_update ON lot_reservations;
CREATE POLICY reservations_admin_update ON lot_reservations
FOR UPDATE USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = lot_reservations.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
) WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = lot_reservations.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
);

DROP POLICY IF EXISTS extensions_staff_read ON reservation_extension_requests;
CREATE POLICY extensions_staff_read ON reservation_extension_requests
FOR SELECT USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = reservation_extension_requests.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND (
        m.role IN ('owner_admin', 'backup_admin', 'secretary')
        OR (m.role = 'seller' AND reservation_extension_requests.requested_by = m.user_id)
      )
  )
);

DROP POLICY IF EXISTS extensions_seller_insert ON reservation_extension_requests;
CREATE POLICY extensions_seller_insert ON reservation_extension_requests
FOR INSERT WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND requested_by = zenthara_current_user_id()
  AND status = 'pending'
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = reservation_extension_requests.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin', 'seller', 'secretary')
  )
);

DROP POLICY IF EXISTS extensions_admin_update ON reservation_extension_requests;
CREATE POLICY extensions_admin_update ON reservation_extension_requests
FOR UPDATE USING (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = reservation_extension_requests.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
) WITH CHECK (
  tenant_id = zenthara_current_tenant_id()
  AND EXISTS (
    SELECT 1 FROM tenant_memberships m
    WHERE m.tenant_id = reservation_extension_requests.tenant_id
      AND m.user_id = zenthara_current_user_id()
      AND m.status = 'active'
      AND m.role IN ('owner_admin', 'backup_admin')
  )
);

COMMENT ON TABLE lot_reservations IS
  'Apartados con enganche requerido, vigencia configurable hasta 15 días y unicidad por lote.';
COMMENT ON TABLE reservation_extension_requests IS
  'Solicitudes de prórroga sujetas a autorización de owner_admin o backup_admin.';

COMMIT;
