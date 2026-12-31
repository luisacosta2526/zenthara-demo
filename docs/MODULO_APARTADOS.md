# Apartados de lotes — diseño técnico inicial

## Reglas funcionales aprobadas
- El plazo inicial se configura por desarrollo y no puede exceder 15 días; valor inicial 15.
- El enganche requerido se configura por desarrollo; valor inicial sugerido $10,000 MXN, editable por administración.
- Crear el apartado no requiere aprobación administrativa previa.
- El lote queda retenido durante la vigencia mientras se verifica el enganche.
- El apartado registra el enganche como pendiente; crear un apartado NO significa que el dinero se recibió ni que el pago quedó validado.
- La secretaría puede capturar información del pago; solo administración valida transferencias.
- El vendedor o la secretaría pueden solicitar prórroga; administración (owner_admin o backup_admin) decide.
- El sistema no debe permitir dos apartados vigentes del mismo lote.

## Esquema preparado
- `developments.reservation_deposit_mxn`: enganche requerido por desarrollo, predeterminado $10,000 MXN.
- `developments.reservation_days`: plazo de 1 a 15 días, predeterminado 15.
- `lot_reservations`: comprador titular, lote, vendedor, enganche requerido, estado del enganche, vigencia y estado del apartado.
- `reservation_extension_requests`: solicitud justificada, días solicitados y decisión administrativa.
- Índice único parcial: una sola reserva activa o con prórroga pendiente por lote.
- Trigger transaccional: bloquea la fila del lote y expira apartados vencidos antes de aceptar otro, con el índice único como segunda protección frente a concurrencia.

## Estados
- Apartado: `active`, `extension_requested`, `expired`, `cancelled`, `converted`.
- Enganche: `pending`, `verified`, `rejected`.
- Prórroga: `pending`, `approved`, `rejected`.

## Límites actuales
- La migración 009 es un borrador de esquema, no está aplicada a producción.
- Aún falta conectar endpoints de API, bitácora de cada decisión, validación administrativa del enganche, conciliación bancaria, notificaciones y pruebas de concurrencia con dos solicitudes simultáneas.
- La expiración automática se activa cuando se intenta crear otro apartado para el mismo lote; se debe agregar además un proceso periódico antes de producción.
- No se deben registrar datos reales ni recibir dinero mediante este borrador.
