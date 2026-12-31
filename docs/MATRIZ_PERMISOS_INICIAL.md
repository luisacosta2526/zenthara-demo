# ZENTHARA — Matriz inicial de permisos

| Función | Propietario | Respaldo | Secretaría | Vendedor | Comprador |
|---|---|---|---|---|---|
| Panel general | Total | Total | Consulta | Consulta limitada | No |
| Desarrollos e inventario | Administra | Administra | Consulta | Consulta | Consulta propia |
| Compradores | Todos | Todos | Consulta operativa | Asignados | Solo expediente propio |
| Capturar efectivo | Sí | Sí | Sí | No | No |
| Capturar transferencia | Sí | Sí | Sí | No | No |
| Validar transferencia | Sí | Sí | No | No | No |
| Emitir/aprobar contratos | Sí | Sí | No | No | Consulta propia |
| Aprobar gastos/devoluciones | Sí | Sí | No | No | No |
| Aprobar comisiones | Sí | Sí | No | No | No |
| Administrar usuarios | Sí | Sí | No | No | No |
| Consultar auditoría | Sí | Sí | No | No | No |

## Reglas complementarias
- El propietario y la administradora de respaldo tienen autoridad administrativa equivalente.
- El vendedor solo accede a su cartera asignada y a su grupo por desarrollo, según reglas aprobadas.
- El comprador titular y su beneficiario tendrán acceso limitado al expediente autorizado.
- Las operaciones sensibles requieren autorización administrativa y registro de auditoría.
- La matriz debe validarse contra cada flujo antes de producción.
- Esta tabla documenta el diseño; todavía no demuestra que exista autenticación o aplicación efectiva de permisos.


## Bitácora y trazabilidad

- Las invitaciones creadas y aceptadas generan eventos de auditoría asociados a la empresa.
- El backend debe fijar el usuario y la empresa autenticados dentro de la transacción; el navegador no puede definir el contexto RLS.
- La migración borrador `006_audit_integrity.sql` agrega una política de inserción vinculada al usuario/empresa activos y un trigger que rechaza UPDATE/DELETE ordinarios.
- La bitácora no debe contener contraseñas, tokens de invitación, secretos MFA, códigos de recuperación ni datos financieros sensibles innecesarios.
- La migración no se ha ejecutado. Antes de producción se deben definir privilegios del rol SQL de ejecución, protección contra TRUNCATE, retención, exportación y pruebas de integración con PostgreSQL.
