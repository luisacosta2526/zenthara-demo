import { UserRole } from '../authorization/roles';

/**
 * Identidad autenticada creada exclusivamente por el servidor después
 * de validar credenciales, segundo factor y membresía activa.
 * Nunca construir este objeto copiando campos de una petición del cliente.
 */
export interface AuthenticatedPrincipal {
  userId: string;
  tenantId: string;
  role: UserRole;
  sessionId: string;
  authenticatedAt: Date;
  secondFactorVerified: boolean;
}

/** Datos no secretos que la API puede devolver al cliente. */
export interface IdentitySummary {
  userId: string;
  displayName: string;
  role: UserRole;
  tenantId: string;
  secondFactorEnabled: boolean;
}
