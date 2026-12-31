# Diseño funcional del módulo de pagos y cobranza

## Objetivo
Registrar cobros de compradores en MXN, conservar evidencia, aplicar validaciones según el medio de pago y permitir que el saldo del comprador cambie únicamente después de una validación autorizada.

## Reglas operativas aprobadas
- La secretaría puede registrar cobros en efectivo y validar su recepción.
- La secretaría puede capturar transferencias, pero no acreditarlas.
- Solo owner_admin o backup_admin valida transferencias.
- El sistema no debe reducir saldos ni marcar un enganche como pagado mientras el cobro esté pendiente o rechazado.
- Todo pago debe pertenecer a una empresa y comprador; puede vincularse a desarrollo, apartado o contrato.
- El sistema debe conservar quién capturó, quién validó, fecha, método, importe y referencia.
- Los recibos definitivos se emiten después de la validación; un comprobante cargado no equivale a un recibo definitivo.
- Los pagos parciales se registran por separado. El sistema puede proponer su distribución, pero los cambios de aplicación requieren autorización administrativa.
- Las devoluciones y reversos requieren autorización administrativa y no borran el registro original.
- Los cortes de caja deben poder filtrarse por día, semana, mes, usuario y medio de pago.
- La integración bancaria automática se deja para una fase posterior; al inicio las transferencias se capturan manualmente y se validan por administración.

## Primera API implementada en la rama de demostración
- `GET /api/payments`: lista pagos visibles para el rol y empresa activos; vendedor solo ve pagos de compradores asignados.
- `POST /api/payments`: owner_admin, backup_admin y secretary pueden capturar efectivo o transferencia. Efectivo queda validado por quien confirma recepción; transferencia queda pendiente. Requiere `idempotencyKey` UUID para que los reintentos no dupliquen cobros.
- `POST /api/payments/:id/transfer-decision`: solo owner_admin y backup_admin pueden validar o rechazar transferencias pendientes.
- Los pagos parciales vinculados a un apartado se suman únicamente cuando están validados. Al cubrir el enganche requerido, PostgreSQL cambia el estado del enganche a verificado mediante trigger.
- La política RLS de inserción impide registrar una transferencia directamente como validada, incluso si se intenta omitir la API.
- La clave de idempotencia es única por empresa; reutilizarla con datos diferentes genera conflicto. Los campos originales del pago son inmutables y solo se permiten transiciones de estado explícitas.
- La migración 010 y los endpoints son código de demostración sujeto a pruebas automatizadas; no se han ejecutado en una base de datos productiva.

## Estados propuestos
- `captured`: capturado, aún sin validación.
- `pending_validation`: evidencia recibida y en revisión.
- `validated`: autorizado y aplicado al saldo.
- `rejected`: rechazado, sin afectar el saldo.
- `reversed`: pago previamente validado que fue revertido mediante autorización y evento separado.

## Matriz inicial
| Acción | Secretaría | Vendedor | Administrador |
|---|---:|---:|---:|
| Capturar efectivo | Sí | No | Sí |
| Confirmar recepción de efectivo | Sí | No | Sí |
| Capturar transferencia | Sí | No | Sí |
| Validar transferencia | No | No | Sí |
| Aplicar pago a saldo | Según regla automática validada | No | Sí autoriza excepciones |
| Emitir recibo definitivo | Automático tras validación | No | Puede consultar |
| Autorizar devolución/reverso | No | No | Sí |

## Integración con apartados
- Cada apartado conserva el enganche requerido configurado por desarrollo.
- Uno o varios pagos validados pueden cubrir el enganche; la suma validada debe alcanzar el mínimo.
- Una transferencia capturada pero no validada no satisface el enganche.
- Cuando el enganche requerido queda cubierto, el módulo de pagos emite un evento interno verificable para que el apartado cambie `deposit_status` a `verified`.
- La API de apartados no debe permitir marcar un enganche como pagado mediante un simple indicador booleano una vez que el módulo de pagos esté conectado; la validación debe provenir del registro de pago autorizado.

## Controles técnicos necesarios
- Transacciones SQL y bloqueo de filas al aplicar pagos para evitar doble aplicación.
- Clave de idempotencia para impedir cobros duplicados por reintentos.
- Importe positivo, MXN y precisión de dos decimales.
- Evidencia y referencias sin guardar datos bancarios completos ni información de tarjetas.
- Bitácora inmutable de captura, validación, rechazo, aplicación y reverso.
- RLS por empresa y alcance por vendedor cuando aplique.
- Separar el registro del cobro de su distribución a enganche, mensualidad, recargos u otros conceptos.
- Pruebas de concurrencia, pagos parciales, sobrepagos, transferencias duplicadas y reversos.

## Límites
Este documento describe la primera API de pagos en la rama de demostración. Aún no hay una base de datos productiva, integración bancaria, carga segura de comprobantes, conciliación, distribución general de pagos a mensualidades/recargos, reversos administrativos ni recibos fiscales. No registrar pagos reales en la API de demostración.
