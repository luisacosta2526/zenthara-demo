# Módulo inicial: desarrollos e inventario

**Estado: código inicial integrado; validación de CI pendiente. No desplegado y no conectado a datos reales.**

## Alcance entregado

- Catálogo de desarrollos por empresa.
- Inventario de lotes asociado obligatoriamente a un desarrollo de la misma empresa.
- Precio en MXN y superficie en m².
- Estados iniciales: disponible, apartado, vendido y solo socios.
- Los lotes `partner_only` solo son visibles para owner_admin y backup_admin.
- Solo owner_admin y backup_admin pueden crear desarrollos y lotes.
- Secretaría y vendedores pueden consultar el inventario comercial.
- Compradores no pueden consultar el inventario general desde estas rutas.
- Creaciones registran eventos en la bitácora dentro de la misma transacción.

## Rutas iniciales

Todas requieren sesión válida y cabecera `x-tenant-id`, que el servidor contrasta con la membresía activa.

| Método | Ruta | Roles | Función |
|---|---|---|---|
| GET | `/api/developments` | Administradores, secretaría, vendedores | Listar desarrollos de la empresa activa |
| POST | `/api/developments` | Administradores | Crear desarrollo |
| GET | `/api/lots` | Administradores, secretaría, vendedores | Consultar lotes; admite `?developmentId=` |
| POST | `/api/lots` | Administradores | Crear lote disponible |

### Ejemplo: crear desarrollo

```json
{
  "code": "SANTA-LUCIA",
  "name": "Santa Lucía",
  "description": "Desarrollo de demostración"
}
```

### Ejemplo: crear lote

```json
{
  "developmentId": "UUID-DEL-DESARROLLO",
  "block": "A",
  "lotNumber": "01",
  "areaM2": 130,
  "frontageM": 6.5,
  "depthM": 20,
  "priceMxn": 910000
}
```

El lote se crea como `available`. No se permite marcarlo vendido o apartado desde este endpoint. Esos cambios se implementarán junto con el flujo de apartado, contrato y cobranza para evitar inventario inconsistente.

## Protección de base de datos

La migración 007 incorpora RLS y claves foráneas compuestas por empresa. Un lote no puede referenciar un desarrollo de otra empresa. El rol vendedor no puede crear ni modificar inventario y no puede ver lotes exclusivos de socios.

La integración de PostgreSQL comprueba dos empresas, visibilidad de desarrollos y lotes, ocultamiento de lotes de socios para vendedores y rechazo de inserciones por un vendedor.

## Pendientes antes de producción

- Esperar resultado de CI del módulo completo.
- Añadir pruebas unitarias de controladores/servicios y pruebas de API con sesión.
- Diseñar cambios de precio y transiciones de estado con autorización y auditoría.
- Incorporar plano PDF y mapa interactivo por desarrollo.
- Completar el endurecimiento del contexto RLS descrito en `docs/ESTANDAR_AISLAMIENTO_DATOS.md`.
- No ejecutar migraciones en una base real ni conectar datos de LA & BA en esta etapa.
