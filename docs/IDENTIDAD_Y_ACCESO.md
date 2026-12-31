# ZENTHARA — Diseño del módulo de identidad y acceso

**Estado:** diseño técnico inicial; todavía no hay autenticación operativa.

## 1. Tipos de acceso
- Personal interno: identificador de cuenta + contraseña; segundo factor obligatorio.
- Compradores: teléfono verificado por código SMS y la contraseña independiente entregada al formalizar el contrato. El código SMS no sustituye la contraseña.
- Cada usuario interno pertenece a una o más empresas mediante una membresía explícita. El comprador solo queda vinculado al expediente que le corresponde.

## 2. Segundo factor
- Personal: aplicación autenticadora TOTP o llave de acceso compatible. Se ofrecerán códigos de recuperación de un solo uso.
- Compradores: código temporal por SMS para verificar el teléfono y proteger el alta/recuperación; se evaluará un segundo factor adicional según riesgo.
- Nunca registrar códigos, contraseñas, secretos TOTP ni códigos de recuperación en bitácoras.

## 3. Contraseñas y sesiones
- Almacenar contraseñas únicamente con un algoritmo de derivación resistente a ataques, preferentemente Argon2id con parámetros vigentes y sal individual.
- Nunca cifrar contraseñas de forma reversible ni guardarlas en texto claro.
- Sesiones revocables, de duración limitada y rotación después del inicio de sesión y de cambios de privilegios.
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

## 6. Eventos de auditoría
Registrar: accesos correctos/fallidos, alta y baja de factores, recuperación, revocación de sesiones, cambios de rol/membresía y operaciones sensibles. Guardar fecha, usuario, empresa, resultado y metadatos mínimos; nunca secretos.

## 7. Secuencia de implementación
1. Aprobar proveedor/canal de SMS y método de segundo factor del personal.
2. Implementar almacenamiento de credenciales y sesiones con pruebas.
3. Implementar verificación telefónica y alta de compradores.
4. Integrar autorización por empresa y recurso.
5. Probar recuperación, revocación, bloqueo de abuso y auditoría.
6. Revisión independiente de seguridad antes de producción.

## 8. Límites actuales
No se han creado cuentas, contraseñas, códigos SMS, secretos MFA ni sesiones reales. No hay endpoint de inicio de sesión. El documento y los tipos de programación son base de diseño, no una barrera de seguridad desplegada.
