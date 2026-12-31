# ZENTHARA | API inicial de acceso

Estado: endpoints de autenticación añadidos al backend; compilación automática pendiente. No desplegado ni conectado a una base real.

## Rutas

Todas las rutas están bajo `/api`.

- `POST /auth/login`: valida identificador y contraseña. Si MFA ya está activo, inicia un desafío temporal de segundo factor. Si la cuenta todavía no tiene MFA, inicia el enrolamiento inicial y devuelve el secreto/URI de configuración una sola vez.
- `POST /auth/mfa/enrollment/confirm`: recibe `factorId` y `code`, confirma MFA y entrega diez códigos de recuperación una sola vez.
- `POST /auth/verify-second-factor`: consume el desafío temporal con TOTP o un código de recuperación.
- `GET /auth/me`: valida la cookie de sesión y devuelve el identificador interno del usuario.
- `POST /auth/logout`: revoca la sesión y limpia las cookies.

## Controles incorporados

- Cookies HttpOnly, SameSite=Strict y Secure cuando NODE_ENV=production.
- Verificación exacta de Origin para operaciones que cambian estado; requiere APP_ORIGIN configurado.
- Desafíos MFA de cinco minutos y enrolamiento de diez minutos.
- Máximo de cinco intentos para cada desafío MFA.
- Límite inicial de ocho intentos de contraseña por combinación de IP e identificador durante una ventana de quince minutos.
- Sesiones de ocho horas, almacenadas mediante hash de token y revocables.
- Mensajes genéricos al fallar la contraseña.

## Variables y migraciones

Configurar `APP_ORIGIN` con el origen exacto de la aplicación web. En producción, servir siempre sobre HTTPS y establecer `NODE_ENV=production`.

Aplicar las migraciones en orden, de 001 a 005, únicamente en una base de pruebas revisada. La API no crea tablas automáticamente.

## Límites y pendientes antes de producción

- No hay todavía controlador de invitaciones ni endpoint para aceptar invitaciones; los servicios de invitación son internos.
- El alta inicial del tenant y de la primera cuenta propietaria requiere un procedimiento de bootstrap privado, que aún no está implementado.
- El proveedor de correo/SMS no está integrado.
- Falta protección distribuida por IP/identidad con Redis, gestión de proxy confiable, CSRF reforzado para despliegues con varios subdominios y rotación de sesiones.
- `/auth/me` aún no devuelve membresías, empresa activa ni permisos; falta guard de autorización por tenant.
- Falta RLS y rol SQL de runtime con privilegios mínimos para las tablas nuevas.
- Faltan pruebas de integración PostgreSQL, pruebas de abuso/concurrencia, revisión externa de seguridad y despliegue.
- No colocar secretos, cuentas reales ni datos de compradores en el repositorio.

Esta API es una base técnica en construcción, no un servicio listo para usuarios reales.
