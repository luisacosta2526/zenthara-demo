# Módulo de expedientes de compradores

## Alcance inicial
- Un expediente corresponde a un comprador titular.
- Se permite cero o un beneficiario; cuando se registra, nombre y teléfono son obligatorios.
- Cada expediente pertenece a una sola empresa y puede vincularse a un desarrollo.
- Un vendedor solo puede consultar y crear expedientes asignados a sí mismo.
- Administración y secretaría pueden consultar la cartera de la empresa; solo administración y secretaría pueden asignar otro vendedor.
- La bitácora registra la creación sin copiar teléfonos, correos ni datos del beneficiario en el detalle.

## API
- `GET /api/buyers` lista expedientes permitidos por la política del tenant.
- `GET /api/buyers?developmentId=<uuid>` filtra por desarrollo.
- `POST /api/buyers` crea expediente titular y beneficiario opcional.
- Requiere sesión autenticada, MFA completado y cabecera `x-tenant-id`.
- Teléfonos en formato internacional E.164; México, por ejemplo, `+523312345678`.

## Seguridad y privacidad
- RLS separa empresas y limita al vendedor a sus expedientes asignados.
- Relaciones de desarrollo y vendedor exigen pertenencia al mismo tenant.
- El rol vendedor no puede asignar expedientes a otro vendedor.
- No se guardan identificaciones oficiales, fotografías ni documentos sensibles en esta primera tabla.
- La API usa consultas parametrizadas y el contexto RLS se fija dentro de la transacción del servidor.
- Las variables personalizadas de sesión PostgreSQL no protegen por sí solas contra ejecución arbitraria de SQL bajo el mismo rol; RLS es defensa adicional, no sustituto de consultas seguras y permisos SQL mínimos.

## Pendiente antes de producción
- Ejecutar migraciones únicamente en una base PostgreSQL controlada y revisar permisos del rol de aplicación.
- Probar integración, concurrencia, acceso de secretaría y vendedor con cuentas aisladas.
- Añadir consentimiento, retención, exportación y acceso del portal del comprador antes de manejar expedientes reales.
- No incluir INE, contratos ni documentos personales hasta implementar almacenamiento cifrado, control de acceso y auditoría documental.
