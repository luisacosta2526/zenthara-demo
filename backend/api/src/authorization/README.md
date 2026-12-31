# Matriz inicial de permisos

Esta matriz traduce los roles aprobados para LA & BA a permisos de servidor.

- `owner_admin` y `backup_admin`: misma autoridad administrativa.
- `secretary`: captura de efectivo y transferencias; no valida transferencias ni aprueba contratos, gastos, devoluciones o comisiones.
- `seller`: consulta limitada a desarrollos, inventario y compradores asignados.
- `buyer`: consulta únicamente su propio portal.

## Importante
Este módulo es una primera definición de reglas, no un sistema de inicio de sesión. Todavía no hay autenticación, segundo factor, sesiones ni protección de controladores conectada. No se debe desplegar como control de seguridad hasta integrar identidad autenticada, membresía activa, aislamiento por empresa y pruebas negativas de autorización.
