# Apartados de lotes — diseño técnico inicial

## Reglas funcionales aprobadas
- El plazo inicial se configura por desarrollo y no puede exceder 15 días; valor inicial 15.
- El enganche requerido se configura por desarrollo; valor inicial sugerido $10,000 MXN, editable por administración.
- Crear el apartado no requiere aprobación administrativa previa.
- El lote queda retenido durante la vigencia mientras se verifica el enganche.
- El apartado registra el enganche como pendiente; crear un apartado NO significa que el dinero se recibió ni que el pago quedó validado.
- La secretaría puede capturar efectivo (confirmando su recepción) y transferencias; solo administración valida transferencias. El apartado solo marca el enganche verificado cuando los pagos validados alcanzan el importe requerido.
- El vendedor o la secretaría pueden solicitar prórroga; administración (owner_admin o backup_admin) decide.
- El sistema no debe permitir dos apartados vigentes del mismo lote.

## Esquema preparado
- `developments.reservation_deposit_mxn`: enganche requerido por desarrollo, predeterminado $10,000 MXN.
- `developments.reservation_days`: plazo de 1 a 15 días, predeterminado 15.
- `lot_reservations`: comprador titular, lote, vendedor, enganche requerido, estado del enganche, vigencia y estado del apartado.
- `reservation_extension_requests`: solicitud justificada, días solicitados y decisión administrativa.
- Índice único parcial: una sola reserva activa o con prórroga pendiente por lote.
- Trigger transaccional: bloquea la fila del lote y expira apartados vencidos sin enganche verificado antes de aceptar otro, con el índice único como segunda protección frente a concurrencia.
- Triggers de sincronización: el lote pasa a reservado al crear el apartado; vuelve a disponible al expirar/cancelarse si no hay otro apartado abierto; pasa a vendido al convertirse en contrato.
- La consulta de inventario calcula el estado efectivo con una función limitada a la empresa activa, para que vendedores no vean detalles de apartados ajenos y tampoco crean que un lote está libre.

## Estados
- Apartado: `active`, `extension_requested`, `expired`, `cancelled`, `converted`.
- Enganche: `pending`, `verified`, `rejected`.
- Prórroga: `pending`, `approved`, `rejected`.

## Límites actuales
- La migración 009 es un borrador de esquema, no está aplicada a producción.
- La API incluye consulta/creación de apartados y solicitud/decisión de prórrogas. La validación manual de enganche se retiró para evitar marcarlo pagado sin un cobro registrado.
- La migración 010 y la API inicial de pagos registran efectivo y transferencias; los pagos parciales validados se acumulan y el enganche se verifica al cubrir el importe. Aún no hay recibos definitivos, conciliación bancaria ni base productiva.
- La prueba de concurrencia con dos solicitudes simultáneas está incorporada a CI y debe quedar aprobada antes de considerar cerrado el módulo.
- La expiración automática se activa cuando se intenta crear otro apartado para el mismo lote; se debe agregar además un proceso periódico antes de producción.
- No se deben registrar datos reales ni recibir dinero mediante este borrador.
