# ZENTHARA — Diseño del módulo de identidad y acceso

**Estado:** diseño y esquema de datos inicial guardados; autenticación todavía no operativa.

## 1. Tipos de acceso
- Personal interno: identificador de cuenta + contraseña; segundo factor obligatorio.
- Compradores: teléfono verificado por código SMS y contraseña independiente entregada al formalizar el contrato. El SMS no sustituye la contraseña.
- Cada usuario interno pertenece a una o más empresas mediante una membresía explícita. El comprador solo queda vinculado al expediente que le corresponde.
- Propietario administrador y administradora de respaldo tienen autoridad equivalente en LA & BA; sus cuentas y factores de seguridad son individuales, nunca compartidos.

## 2. Segundo factor del personal
- Método inicial aprobado: aplicación autenticadora compatible con TOTP (RFC 6238); se deja abierta la incorporación de passkeys.
- Parámetros iniciales propuestos: código de 6 dígitos, intervalo de 30 segundos y tolerancia máxima de un intervalo de reloj. La implementación deberá rechazar la reutilización del mismo intervalo/código.
- El secreto TOTP se mostrará una sola vez durante el enrolamiento y se almacenará cifrado en la base de datos mediante una clave de aplicación administrada fuera de la base de datos.
- Activación solo después de confirmar correctamente el primer código.
- Códigos de recuperación aleatorios, de un solo uso; se almacenan como hashes y se muestran una sola vez al usuario. Se podrán regenerar tras reautenticación.
- Nunca registrar códigos, contraseñas, secretos TOTP ni códigos de recuperación en bitácoras.

## 3. Contraseñas y sesiones
- Almacenar contraseñas únicamente con un algoritmo de derivación resistente a ataques, preferentemente Argon2id con parámetros vigentes y sal individual.
- Nunca cifrar contraseñas de forma reversible ni guardarlas en texto claro.
- Tokens de sesión aleatorios; guardar únicamente su hash. Sesiones revocables, de duración limitada y rotación después del inicio de sesión y de cambios de privilegios.
- En navegador: cookies HttpOnly, Secure y SameSite; protección CSRF en operaciones que cambian datos. No guardar tokens de sesión en localStorage.
- Limitar intentos, aplicar esperas progresivas y mensajes que no revelen si un teléfono o cuenta existe.

## 4. Recuperación de cuenta
- Personal: verificación por canales previamente registrados y segundo factor/códigos de recuperación; recuperación administrativa con doble control y auditoría para acciones excepcionales.
- Compradores: verificación del teléfono registrado y comprobación adicional del expediente/contrato antes de restablecer acceso.
- Cambiar teléfono, correo o segundo factor requiere reautenticación, notificación y registro de auditoría.
- El soporte técnico no puede leer ni establecer contraseñas de usuarios.

## 5. Separación por empresa
- La empresa activa se determina desde la sesión y membresía validada en el servidor; nunca se acepta como autoridad un tenant_id enviado por el navegador.
- Cada consulta y modificación debe aplicar aislamiento por empresa y autorización por rol y recurso.
- Los vendedores solo consultan compradores asignados. Los compradores solo consultan su propio expediente.
- Propietario y administradora de respaldo mantienen autoridad equivalente dentro de LA & BA.

## 6. Esquema de datos preparado
La migración `002_auth_credentials_mfa_sessions.sql` define borradores de tablas para hashes de contraseña, factores MFA, códigos de recuperación, sesiones y desafíos temporales. Incluye un contador para impedir reutilizar un código TOTP. La migración no ha sido ejecutada ni probada.

## 7. Eventos de auditoría
Registrar accesos correctos/fallidos, alta y baja de factores, recuperación, revocación de sesiones, cambios de rol/membresía y operaciones sensibles. Guardar fecha, usuario, empresa, resultado y metadatos mínimos; nunca secretos.

## 8. Secuencia de implementación
1. Revisar y probar migraciones en una base de datos de desarrollo.
2. Implementar Argon2id, cifrado de secretos TOTP y generación/verificación de códigos de recuperación.
3. Implementar sesiones seguras, revocación y protección CSRF.
4. Implementar enrolamiento TOTP y exigirlo al personal antes de habilitar su acceso.
5. Implementar verificación telefónica de compradores al seleccionar y autorizar proveedor SMS.
6. Integrar autorización por empresa y recurso.
7. Probar recuperación, revocación, bloqueo de abuso y auditoría; realizar revisión independiente antes de producción.

## 9. Límites actuales
No se han creado cuentas, contraseñas, códigos SMS, secretos MFA ni sesiones reales. No hay endpoint de inicio de sesión. El documento y las migraciones son base de diseño, no una barrera de seguridad desplegada. No cargar datos reales ni ejecutar estas migraciones en producción todavía.
