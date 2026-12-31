import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireTenantRoles, SessionGuard, TenantRoleGuard } from '../authorization/auth.guards';
import type { UserRole } from '../authorization/roles';
import { BuyersService, CreateBuyerInput } from './buyers.service';

type BuyersRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

function context(request: BuyersRequest) {
  if (!request.zentharaUser || !request.zentharaTenant) {
    throw new BadRequestException('No se pudo determinar la sesión o empresa activa.');
  }
  return {
    userId: request.zentharaUser.userId,
    tenantId: request.zentharaTenant.tenantId,
    role: request.zentharaTenant.role,
  };
}

function text(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new BadRequestException(`${field} debe tener entre ${min} y ${max} caracteres.`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, field, 1, max);
}

function phone(value: unknown, field: string): string {
  const result = text(value, field, 9, 16);
  if (!/^\\+[1-9][0-9]{7,14}$/.test(result)) {
    throw new BadRequestException(`${field} debe estar en formato internacional, por ejemplo +523312345678.`);
  }
  return result;
}

function uuid(value: unknown, field: string): string {
  const result = text(value, field, 36, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) {
    throw new BadRequestException(`${field} no es válido.`);
  }
  return result;
}

@Controller('buyers')
@UseGuards(SessionGuard, TenantRoleGuard)
export class BuyersController {
  constructor(private readonly buyers: BuyersService) {}

  @Get()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  list(@Req() request: BuyersRequest, @Query('developmentId') developmentId?: string) {
    const ctx = context(request);
    const parsedDevelopment = developmentId ? uuid(developmentId, 'El desarrollo') : undefined;
    return this.buyers.list(ctx.userId, ctx.tenantId, ctx.role, parsedDevelopment);
  }

  @Post()
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  create(@Req() request: BuyersRequest, @Body() body: Record<string, unknown>) {
    const ctx = context(request);
    const beneficiaryName = optionalText(body?.beneficiaryName, 'El nombre del beneficiario', 160);
    const beneficiaryPhone = body?.beneficiaryPhoneE164 === undefined ||
      body.beneficiaryPhoneE164 === null || body.beneficiaryPhoneE164 === ''
      ? undefined
      : phone(body.beneficiaryPhoneE164, 'El teléfono del beneficiario');
    if (Boolean(beneficiaryName) !== Boolean(beneficiaryPhone)) {
      throw new BadRequestException('Para registrar beneficiario se necesitan nombre y teléfono.');
    }

    const input: CreateBuyerInput = {
      developmentId: body?.developmentId ? uuid(body.developmentId, 'El desarrollo') : undefined,
      sellerUserId: body?.sellerUserId ? uuid(body.sellerUserId, 'El vendedor') : undefined,
      primaryName: text(body?.primaryName, 'El nombre del comprador', 3, 160),
      phoneE164: phone(body?.phoneE164, 'El teléfono del comprador'),
      email: optionalText(body?.email, 'El correo', 254),
      beneficiaryName,
      beneficiaryPhoneE164: beneficiaryPhone,
    };
    if (input.email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(input.email)) {
      throw new BadRequestException('El correo no tiene un formato válido.');
    }
    return this.buyers.create(ctx.userId, ctx.tenantId, ctx.role, input);
  }
}
