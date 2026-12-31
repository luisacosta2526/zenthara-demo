# Estándar de aislamiento de datos por empresa

**Estado: diseño técnico inicial; no es autorización para producción.**

Toda tabla que contenga información propiedad de una empresa debe pertenecer explícitamente a un tenant. Esto incluye, como mínimo, desarrollos, lotes/inventario, compradores, contratos, cargos, pagos, recibos, comisiones, gastos y documentos.

## Reglas obligatorias de diseño

1. **Propiedad explícita:** cada registro empresarial lleva `tenant_id UUID NOT NULL`.
2. **Integridad referencial compuesta:** las relaciones entre registros de negocio deben incluir `tenant_id` en sus claves foráneas. Por ejemplo, un contrato no puede apuntar a un comprador o lote de otra empresa aunque se conozca su UUID.
3. **RLS en cada tabla:** habilitar Row Level Security y definir políticas de lectura y escritura con `USING` y `WITH CHECK`. No basta con filtrar desde la API.
4. **Contexto de servidor:** el backend autenticado fija usuario y empresa dentro de cada transacción. Nunca aceptar el tenant efectivo desde el cuerpo de la petición ni confiar en un identificador enviado por el navegador sin validar la membresía.
5. **Rol SQL de ejecución:** usar un rol distinto del propietario de tablas y migraciones, sin superusuario ni `BYPASSRLS`, con privilegios mínimos. No usar credenciales de migración en la API.
6. **Relaciones sensibles:** no exponer tablas de credenciales, MFA, sesiones, códigos de recuperación o invitaciones directamente a clientes.
7. **Pruebas cruzadas:** para cada tabla, preparar Empresa A y Empresa B; comprobar SELECT, INSERT, UPDATE, DELETE y referencias cruzadas. Verificar tanto el rol de aplicación como la API.
8. **Auditoría:** registrar actor, empresa, acción y recurso sin incluir contraseñas, tokens, secretos MFA ni datos bancarios completos.
9. **Operaciones financieras:** pagos, saldos, devoluciones y comisiones deben ser transaccionales, auditables y no modificables por roles sin autorización explícita.
10. **Sin excepciones silenciosas:** cualquier tabla nueva de negocio debe incluir sus políticas RLS y pruebas en el mismo cambio de código.

## Modelo de prueba previsto

- Empresa A y Empresa B con usuarios independientes.
- Un usuario de A intenta consultar, crear, cambiar y borrar registros de B.
- Un usuario de A intenta asociar un contrato a un comprador o lote de B.
- Se comprueba que la API rechace el acceso y que PostgreSQL también lo bloquee.
- Se prueba el rol SQL real de ejecución, nunca un superusuario para las verificaciones normales.

## Límite de seguridad importante

Las políticas actuales utilizan variables de sesión PostgreSQL `app.user_id` y `app.tenant_id` fijadas por el backend. Estas variables personalizadas no son por sí mismas una prueba criptográfica de identidad: un rol que pueda ejecutar SQL arbitrario también puede intentar cambiarlas. Por ello, RLS en este diseño es una segunda barrera frente a errores de consulta, no una defensa suficiente frente a inyección SQL arbitraria o acceso directo a las credenciales de base de datos.

Antes de producción debe cerrarse este límite mediante endurecimiento del acceso SQL, consultas parametrizadas, ausencia de ejecución SQL arbitraria y una decisión documentada sobre contexto de identidad verificable en base de datos (por ejemplo, contexto firmado validado por funciones controladas o credenciales/roles aislados). No afirmar aislamiento de grado producción hasta probar esa decisión.

## Estado de implementación

- Migraciones 001 y 006: borradores usados por pruebas de integración temporales; no ejecutadas en una base de datos real de clientes.
- Prueba PostgreSQL: ejecutada en CI con PostgreSQL temporal; la suite aún tiene fallos unitarios pendientes de corregir.
- Tablas de compradores, contratos, pagos e inventario: todavía no creadas en el backend.
- No se han conectado datos reales de LA & BA.
