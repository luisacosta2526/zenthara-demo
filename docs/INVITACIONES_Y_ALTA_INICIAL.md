# ZENTHARA | Invitaciones y alta inicial

Estado: aceptación de invitaciones incorporada en código; creación administrativa protegida añadida, pero bloqueada de forma segura hasta configurar un proveedor de correo.

## Flujo previsto

1. Un operador de despliegue provisiona la empresa (tenant) y la primera cuenta propietaria mediante un procedimiento privado. No existe registro público.
2. El propietario inicia sesión con contraseña y segundo factor.
3. Un administrador autorizado invita a la persona desde la empresa seleccionada. El enlace se entrega por correo verificado.
4. La invitación vence en 72 horas y solo puede aceptarse una vez.
5. La persona invitada define su nombre y contraseña. La contraseña se almacena con Argon2id.
6. La persona inicia sesión y configura su segundo factor; solo después de completar MFA podrá obtener una sesión autenticada.
7. Las altas, invitaciones y aceptaciones quedan registradas en la bitácora de la empresa.

## Endpoint de creación administrativa

- `POST /api/auth/tenant-invitations`
- Requiere sesión válida, cabecera `x-tenant-id` y rol `owner_admin` o `backup_admin` en esa empresa.
- Requiere origen exacto configurado en `APP_ORIGIN`.
- Acepta correo y rol: `backup_admin`, `secretary`, `seller` o `buyer`.
- La lógica de identidad limita a `backup_admin` para que solo pueda invitar `secretary`, `seller` o `buyer`; no puede crear otro administrador.
- Nunca devuelve el token al navegador ni lo escribe en logs.
- Por seguridad, comprueba que el proveedor de correo esté listo ANTES de crear la invitación.
- Actualmente el proveedor está deliberadamente deshabilitado; el endpoint responde servicio no disponible y no crea registros.

## Endpoint de aceptación

- `POST /api/auth/invitations/accept`
- Requiere origen exacto configurado en `APP_ORIGIN`.
- Recibe token de invitación, nombre completo y contraseña de 12 a 256 caracteres.
- El token se consume una sola vez; la respuesta no devuelve datos de cuenta ni inicia sesión.
- Después de aceptar, la persona debe iniciar sesión y configurar MFA.

## Límites de autoridad

- `owner_admin` puede invitar roles de administración, operación, ventas y compradores.
- `backup_admin` puede invitar secretarias, vendedores y compradores; no puede crear otro propietario ni otro administrador de respaldo.
- Una invitación no puede cambiar la contraseña de una cuenta activa.
- No se permite duplicar una membresía de la misma persona en la misma empresa.

## Pendiente antes de habilitar

- Integrar un proveedor de correo transaccional, verificar dominio/remitente y guardar credenciales fuera del repositorio.
- Añadir outbox transaccional y reintentos idempotentes para cubrir fallos de entrega después de crear una invitación.
- Integrar SMS solo si se decide habilitar invitaciones por teléfono.
- Límites de abuso adicionales y monitoreo de intentos de aceptación.
- Cookies Secure, HttpOnly y SameSite; TLS, rotación y revocación de sesiones.
- Validación de colisiones entre correo y teléfono.
- Políticas RLS y privilegios mínimos para tablas de invitaciones y autenticación.
- Pruebas de integración contra PostgreSQL real, pruebas de concurrencia y revisión de seguridad.
- Procedimiento seguro de bootstrap del primer tenant y propietario; no incluir nombres, correos, teléfonos ni secretos reales en el repositorio.

## Estado operativo

Las migraciones SQL no se han ejecutado; no hay proveedor de correo/SMS, base de datos productiva ni cuentas reales conectadas. El backend no está desplegado. Los endpoints forman parte del código fuente, pero no están operativos.
