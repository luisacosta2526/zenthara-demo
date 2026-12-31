# ZENTHARA — Plan técnico de construcción

**Estado:** planificación técnica inicial. La demostración publicada no es todavía una aplicación operativa.

## 1. Repositorios y protección
- Este repositorio público `zenthara-demo` contiene únicamente la demostración visual y documentación sin datos reales.
- El repositorio privado de ZENTHARA queda fuera de esta etapa y no debe modificarse ni publicarse.
- No guardar contraseñas, claves API, tokens, datos personales ni documentos de compradores en este repositorio.

## 2. Arquitectura objetivo aprobada
- Interfaz: Next.js + React + TypeScript.
- Servicios de aplicación: NestJS.
- Base de datos: PostgreSQL.
- Procesos en segundo plano: Redis + BullMQ.
- Archivos y documentos: almacenamiento compatible con S3.
- Contenedores: Docker.
- Infraestructura gestionada al inicio, con crecimiento gradual según demanda.

## 3. Principios obligatorios
- SaaS multiempresa: separación estricta de datos por empresa (tenant).
- Español de México, MXN, fechas DD-MM-AAAA y horario de 24 horas.
- Diseño adaptable a teléfono, tableta y computadora.
- Autenticación segura y segundo factor para todos los usuarios.
- Roles y permisos aplicados en el servidor, nunca solo ocultando botones en la interfaz.
- Registro de auditoría para operaciones sensibles.
- Cifrado en tránsito y en reposo, respaldos probados y recuperación controlada.
- La empresa cliente conserva la propiedad y capacidad de exportar sus datos.
- ZENTHARA Inteligencia solo asiste y analiza; no autoriza operaciones sensibles.

## 4. Orden de construcción
1. Base del proyecto, configuración por entorno y controles de calidad.
2. Identidad, inicio de sesión, segundo factor, empresas, usuarios, roles y permisos.
3. Catálogo de desarrollos y configuración independiente por desarrollo.
4. Inventario de lotes y estados; importación controlada de planos.
5. Compradores, expedientes y portal de consulta.
6. Contratos, pagos, validaciones, cobranza y tesorería.
7. Comisiones, reportes, auditoría, documentos y respaldos.
8. Pruebas de seguridad, aceptación y despliegue controlado.

## 5. Primera entrega funcional
La primera entrega real debe usar datos de prueba y demostrar:
- acceso autenticado;
- dos cuentas administrativas de prueba con segundo factor preparado;
- aislamiento entre dos empresas ficticias;
- permisos distintos para administración, secretaría, vendedor y comprador;
- registro y consulta de desarrollos e inventario de prueba;
- bitácora de acciones administrativas.

No se habilitarán pagos bancarios reales, firma legal, CFDI ni datos reales de compradores hasta diseñar, probar y aprobar sus integraciones y controles.

## 6. Límite de GitHub Pages
GitHub Pages sirve archivos estáticos. Puede alojar la demostración visual, pero no proporciona por sí solo una base de datos, autenticación segura, API privada ni procesamiento de pagos. La aplicación real requerirá servicios de alojamiento para la interfaz y el servidor, una base de datos gestionada y almacenamiento privado.

## 7. Decisiones económicas antes de contratar infraestructura
Antes de incurrir en cargos, se presentarán opciones y costos estimados de alojamiento, base de datos, almacenamiento, respaldos y dominio para autorización del propietario.
