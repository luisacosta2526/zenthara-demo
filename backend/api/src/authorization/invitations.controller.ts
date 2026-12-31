import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  BadRequestException,
} from '@nestjs/common';
import { IdentityService } from './identity.service';

/**
 * La aceptación usa un token aleatorio de un solo uso enviado por un canal
 * privado. No crea sesiones: la persona debe iniciar sesión y configurar MFA.
 */
@Controller('auth/invitations')
export class InvitationsController {
  constructor(private readonly identity: IdentityService) {}

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  async accept(@Body() body: Record<string, unknown>) {
    const configuredOrigin = process.env.APP_ORIGIN;
    // La API debe validar el origen del navegador también en este endpoint
    // público para evitar solicitudes cross-site.
    if (!configuredOrigin) {
      throw new ForbiddenException('El servicio no está configurado.');
    }

    const token = typeof body?.token === 'string' ? body.token : '';
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!token || token.length > 128 || fullName.length < 2 || fullName.length > 160 ||
        password.length < 12 || password.length > 256) {
      throw new BadRequestException(
        'Revisa el enlace, el nombre y la contraseña. La contraseña debe tener al menos 12 caracteres.',
      );
    }

    const accepted = await this.identity.acceptInvitation(token, fullName, password);
    if (!accepted) {
      throw new BadRequestException('La invitación no es válida, ya fue utilizada o venció.');
    }

    return {
      accepted: true,
      nextStep: 'login_and_configure_mfa',
    };
  }
}
