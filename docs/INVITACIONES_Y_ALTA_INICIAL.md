# ZENTHARA | Invitaciones y alta inicial

Estado: endpoint de aceptación incorporado; creación administrativa de invitaciones y entrega por correo todavía pendientes.

## Flujo previsto

1. Un operador de despliegue provisiona la empresa (tenant) y la primera cuenta propietaria mediante un procedimiento privado. No existe registro público.
2. El propietario inicia sesión con contraseña y segundo factor.
3. El propietario invita a Belén con el rol `backup_admin`. El enlace se envía por un canal verificado que deberá integrar el backend.
4. La invitación vence en 72 horas y solo puede aceptarse una vez.
5. La persona invitada define su nombre y contraseña. La contraseña se almacena con Argon2id.
6. La persona inicia sesión y configura su segundo factor; solo después de completar MFA podrá obtener una sesión autenticada.
7. Las altas, invitaciones y aceptaciones quedan registradas en la bitácora de la empresa.

## Endpoint incorporado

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

- Endpoint administrativo de creación de invitaciones protegido por sesión y rol.
- Entrega de enlaces por correo/SMS con proveedor verificado; nunca registrar tokens en logs.
- Límites de abuso adicionales y monitoreo de intentos de aceptación.
- Cookies Secure, HttpOnly y SameSite; TLS, rotación y revocación de sesiones.
- Validación de colisiones entre correo y teléfono.
- Políticas RLS y privilegios mínimos para tablas de invitaciones y autenticación.
- Pruebas de integración contra PostgreSQL real, pruebas de concurrencia y revisión de seguridad.
- Procedimiento seguro de bootstrap del primer tenant y propietario; no incluir nombres, correos, teléfonos ni secretos reales en el repositorio.

## Estado operativo

La migración SQL no se ha ejecutado; no hay proveedor de correo/SMS, base de datos productiva ni cuentas reales conectadas. El endpoint forma parte del código fuente, pero no está desplegado en un servicio backend.
