# Identidad y acceso

Este directorio inicia los contratos internos del módulo de identidad.

- `AuthenticatedPrincipal` representa una identidad ya autenticada y verificada por el servidor.
- `IdentitySummary` contiene solo datos no secretos que pueden exponerse en la interfaz.

Todavía no se implementan endpoints, validación de contraseñas, SMS, MFA, cookies ni sesiones. No usar estos tipos como sustituto de autenticación. El diseño completo está en `docs/IDENTIDAD_Y_ACCESO.md`.
