import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IdentityService } from './identity.service';
import { TenantAccessService } from './tenant-access.service';
import { UserRole } from './roles';

const REQUIRED_TENANT_ROLES = 'zenthara:required-tenant-roles';

type AuthenticatedRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const item of header.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(item.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/** Exige una sesión válida emitida después de completar MFA. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly identity: IdentityService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = cookieValue(request, 'zenthara_session');
    if (!token) throw new UnauthorizedException('Sesión no válida.');

    const session = await this.identity.validateSession(token);
    if (!session) throw new UnauthorizedException('Sesión vencida o revocada.');

    request.zentharaUser = { userId: session.userId };
    return true;
  }
}

/**
 * El tenant enviado en la cabecera nunca se considera confiable por sí solo:
 * se verifica una membresía activa para el usuario autenticado.
 */
@Injectable()
export class TenantRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantAccess: TenantAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.zentharaUser;
    if (!user) throw new UnauthorizedException('Sesión no válida.');

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      REQUIRED_TENANT_ROLES,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length) {
      throw new ForbiddenException('La ruta no tiene roles autorizados configurados.');
    }

    const rawTenantId = request.headers['x-tenant-id'];
    const tenantId = Array.isArray(rawTenantId) ? rawTenantId[0] : rawTenantId;
    if (typeof tenantId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
      throw new ForbiddenException('Selecciona una empresa válida.');
    }

    const membership = await this.tenantAccess.findActiveMembership(user.userId, tenantId);
    if (!membership || !requiredRoles.includes(membership.role)) {
      throw new ForbiddenException('No tienes permisos para esta empresa.');
    }

    request.zentharaTenant = { tenantId, role: membership.role };
    return true;
  }
}

/** Declara qué roles pueden acceder a una ruta protegida por TenantRoleGuard. */
export const RequireTenantRoles = (...roles: UserRole[]) =>
  SetMetadata(REQUIRED_TENANT_ROLES, roles);
