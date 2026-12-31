# API de ZENTHARA

Base inicial de API con NestJS.

## Preparación local
1. Instalar dependencias: `npm install`.
2. Copiar `.env.example` a `.env`.
3. Configurar `DATABASE_URL` solo en el entorno local; no subir secretos a Git.
4. Ejecutar en desarrollo: `npm run start:dev`.
5. Compilar: `npm run build`.

## Comprobaciones
- `GET /api/health`: confirma que el proceso HTTP responde.
- `GET /api/health/ready`: confirma que PostgreSQL está configurado y acepta una consulta sencilla.

La aplicación no está desplegada ni conectada a una base de datos real. No introducir datos personales o financieros.

## Seguridad pendiente antes de producción
- Autenticación, sesiones y segundo factor.
- Autorización por empresa y rol en cada endpoint.
- Contexto de empresa establecido por el servidor, nunca confiado al navegador.
- Migraciones probadas con un rol de base de datos de privilegios mínimos.
- Secretos en un gestor seguro, TLS, respaldos y pruebas de restauración.
- Pruebas automatizadas, análisis de dependencias y revisión de seguridad.
