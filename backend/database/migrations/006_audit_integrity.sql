-- ZENTHARA | Migración 006: integridad de la bitácora
-- BORRADOR: no ejecutar hasta revisar roles SQL, RLS y pruebas de integración.
-- El backend fija app.user_id y app.tenant_id dentro de cada transacción.
-- Nunca aceptar esos valores directamente del navegador.

BEGIN;

-- Solo un miembro activo de la empresa puede insertar un evento en su bitácora,
-- y el actor registrado debe ser el usuario autenticado de la transacción.
DROP POLICY IF EXISTS tenant_member_can_insert_audit ON audit_events;
CREATE POLICY tenant_member_can_insert_audit ON audit_events
  FOR INSERT
  WITH CHECK (
    tenant_id = zenthara_current_tenant_id()
    AND actor_user_id = zenthara_current_user_id()
    AND EXISTS (
      SELECT 1
      FROM tenant_memberships m
      WHERE m.tenant_id = audit_events.tenant_id
        AND m.user_id = zenthara_current_user_id()
        AND m.status = 'active'
    )
  );

-- Protección adicional: incluso si un rol obtiene UPDATE/DELETE por error,
-- el trigger rechaza modificaciones y borrados ordinarios de eventos.
CREATE OR REPLACE FUNCTION zenthara_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La bitácora de ZENTHARA es inmutable'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION zenthara_reject_audit_mutation();

COMMENT ON TABLE audit_events IS
  'Bitácora multiempresa: inserciones validadas por RLS; UPDATE/DELETE rechazados por trigger.';

COMMIT;
