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
import { PaymentsService } from './payments.service';

type PaymentsRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

function context(request: PaymentsRequest) {
  if (!request.zentharaUser || !request.zentharaTenant) {
    throw new BadRequestException('No se pudo determinar la sesión o empresa activa.');
  }
  return {
    userId: request.zentharaUser.userId,
    tenantId: request.zentharaTenant.tenantId,
    role: request.zentharaTenant.role,
  };
}

function uuid(value: unknown, field: string, optional = false): string | undefined {
  if (optional && value === undefined) return undefined;
  if (typeof value !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException(`${field} no es válido.`);
  }
  return value;
}

@Controller('payments')
@UseGuards(SessionGuard, TenantRoleGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  list(@Req() request: PaymentsRequest) {
    const ctx = context(request);
    return this.payments.list(ctx.userId, ctx.tenantId, ctx.role);
  }

  @Post()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary')
  capture(@Req() request: PaymentsRequest, @Body() body: Record<string, unknown>) {
    const ctx = context(request);
    const amount = typeof body?.amountMxn === 'number'
      ? body.amountMxn
      : typeof body?.amountMxn === 'string' && /^\d+(?:\.\d{1,2})?$/.test(body.amountMxn)
        ? Number(body.amountMxn) : NaN;
    if (body?.method !== 'cash' && body?.method !== 'bank_transfer') {
      throw new BadRequestException('El medio de pago debe ser cash o bank_transfer.');
    }
    if (body?.reference !== undefined &&
        (typeof body.reference !== 'string' || body.reference.trim().length > 120)) {
      throw new BadRequestException('La referencia no puede exceder 120 caracteres.');
    }
    return this.payments.capture(
      ctx.userId,
      ctx.tenantId,
      uuid(body?.buyerId, 'El comprador')!,
      amount,
      body.method,
      typeof body.reference === 'string' ? body.reference.trim() : undefined,
      uuid(body?.reservationId, 'El apartado', true),
      uuid(body?.idempotencyKey, 'La clave de operación')!,
    );
  }

  @Post(':id/transfer-decision')
  @RequireTenantRoles('owner_admin', 'backup_admin')
  decideTransfer(
    @Req() request: PaymentsRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const ctx = context(request);
    if (typeof body?.approve !== 'boolean') {
      throw new BadRequestException('Indica si la transferencia se valida o se rechaza.');
    }
    return this.payments.decideTransfer(
      ctx.userId, ctx.tenantId, uuid(id, 'El pago')!, body.approve,
    );
  }
}
