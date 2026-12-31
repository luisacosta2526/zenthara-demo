import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { IdentityService } from './identity.service';
import { EmailDeliveryService } from './email-delivery.service';
import { RequireTenantRoles, SessionGuard, TenantRoleGuard } from './auth.guards';
import type { UserRole } from './roles';

type InvitationRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

const INVITABLE_ROLES = ['backup_admin', 'secretary', 'seller', 'buyer'] as const;

/**
 * Solo un administrador propietario puede iniciar invitaciones.
 * El envío está cerrado hasta que exista un proveedor de correo verificado.
 */
@Controller('auth/tenant-invitations')
@UseGuards(SessionGuard, TenantRoleGuard)
@RequireTenantRoles('owner_admin', 'backup_admin')
export class TenantInvitationsController {
  constructor(
    private readonly identity: IdentityService,
    private readonly email: EmailDeliveryService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async create(
    @Req() request: InvitationRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const configuredOrigin = process.env.APP_ORIGIN;
    if (!configuredOrigin || request.headers.origin !== configuredOrigin) {
      throw new ForbiddenException('Origen no permitido.');
    }

    const user = request.zentharaUser;
    const tenant = request.zentharaTenant;
    if (!user || !tenant) {
      throw new ForbiddenException('No fue posible validar la empresa y el usuario.');
    }

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const role = typeof body?.role === 'string' ? body.role : '';
    if (email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !INVITABLE_ROLES.includes(role as (typeof INVITABLE_ROLES)[number])) {
      throw new BadRequestException('Indica un correo válido y un rol permitido.');
    }

    // Comprobar el proveedor ANTES de crear la invitación evita dejar tokens
    // huérfanos cuando todavía no hay un canal real para entregarlos.
    if (!this.email.isReady()) {
      throw new ServiceUnavailableException(
        'Las invitaciones están preparadas, pero el correo aún no está conectado.',
      );
    }

    const invitation = await this.identity.createInvitation(
      user.userId,
      tenant.tenantId,
      role as (typeof INVITABLE_ROLES)[number],
      { email },
    );
    if (!invitation) {
      throw new ForbiddenException('No fue posible crear la invitación con esos permisos.');
    }

    const link = new URL('/invitaciones/aceptar', configuredOrigin);
    link.searchParams.set('token', invitation.token);

    try {
      await this.email.sendInvitation(email, link.toString(), role);
    } catch {
      // No se expone el token ni detalles internos al navegador.
      throw new ServiceUnavailableException(
        'No se pudo entregar la invitación. Solicita asistencia antes de volver a intentarlo.',
      );
    }

    return { created: true, invitationId: invitation.invitationId, expiresAt: invitation.expiresAt };
  }
}
