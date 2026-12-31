import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireTenantRoles, SessionGuard, TenantRoleGuard } from '../authorization/auth.guards';
import type { UserRole } from '../authorization/roles';
import { ReservationsService } from './reservations.service';

type ReservationsRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

function context(request: ReservationsRequest) {
  if (!request.zentharaUser || !request.zentharaTenant) {
    throw new BadRequestException('No se pudo determinar la sesión o empresa activa.');
  }
  return {
    userId: request.zentharaUser.userId,
    tenantId: request.zentharaTenant.tenantId,
    role: request.zentharaTenant.role,
  };
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException(`${field} no es válido.`);
  }
  return value;
}

@Controller('reservations')
@UseGuards(SessionGuard, TenantRoleGuard)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  list(@Req() request: ReservationsRequest) {
    const ctx = context(request);
    return this.reservations.list(ctx.userId, ctx.tenantId, ctx.role);
  }

  @Post()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  create(@Req() request: ReservationsRequest, @Body() body: Record<string, unknown>) {
    const ctx = context(request);
    return this.reservations.create(
      ctx.userId,
      ctx.tenantId,
      uuid(body?.buyerId, 'El comprador'),
      uuid(body?.lotId, 'El lote'),
    );
  }

  @Post(':id/extension-requests')
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  requestExtension(
    @Req() request: ReservationsRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const ctx = context(request);
    const days = Number(body?.requestedDays);
    if (!Number.isInteger(days) || days < 1 || days > 15) {
      throw new BadRequestException('Los días solicitados deben estar entre 1 y 15.');
    }
    if (typeof body?.reason !== 'string' || body.reason.trim().length < 5 || body.reason.trim().length > 500) {
      throw new BadRequestException('La justificación debe tener entre 5 y 500 caracteres.');
    }
    return this.reservations.requestExtension(
      ctx.userId, ctx.tenantId, uuid(id, 'El apartado'), days, body.reason.trim(),
    );
  }

  @Post('extension-requests/:requestId/decision')
  @RequireTenantRoles('owner_admin', 'backup_admin')
  decideExtension(
    @Req() request: ReservationsRequest,
    @Param('requestId') requestId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const ctx = context(request);
    if (typeof body?.approve !== 'boolean') {
      throw new BadRequestException('Indica si la prórroga se autoriza o se rechaza.');
    }
    return this.reservations.decideExtension(
      ctx.userId, ctx.tenantId, uuid(requestId, 'La solicitud'), body.approve,
    );
  }

  @Post(':id/deposit-decision')
  @RequireTenantRoles('owner_admin', 'backup_admin')
  verifyDeposit(
    @Req() request: ReservationsRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const ctx = context(request);
    if (typeof body?.verified !== 'boolean') {
      throw new BadRequestException('Indica si el enganche quedó verificado o rechazado.');
    }
    return this.reservations.verifyDeposit(
      ctx.userId, ctx.tenantId, uuid(id, 'El apartado'), body.verified,
    );
  }
}
