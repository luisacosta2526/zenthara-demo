import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from './audit.service';
import { RequireTenantRoles, SessionGuard, TenantRoleGuard } from './auth.guards';
import type { UserRole } from './roles';

type AuditRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

/** Consulta de bitácora solo para administradores de la empresa activa. */
@Controller('audit/events')
@UseGuards(SessionGuard, TenantRoleGuard)
@RequireTenantRoles('owner_admin', 'backup_admin')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  async list(
    @Req() request: AuditRequest,
    @Query('limit') rawLimit?: string,
    @Query('before') before?: string,
  ) {
    const user = request.zentharaUser;
    const tenant = request.zentharaTenant;
    if (!user || !tenant) {
      throw new BadRequestException('No se pudo determinar la sesión o empresa activa.');
    }

    const parsedLimit = rawLimit === undefined ? 50 : Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw new BadRequestException('El límite debe ser un número entre 1 y 100.');
    }
    if (before !== undefined &&
        (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(before) ||
         Number.isNaN(Date.parse(before)))) {
      throw new BadRequestException('El cursor de fecha no es válido.');
    }

    const events = await this.audit.listTenantEvents(
      user.userId,
      tenant.tenantId,
      parsedLimit,
      before,
    );
    return { events, nextBefore: events.length ? events[events.length - 1].createdAt : null };
  }
}
