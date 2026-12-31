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
import { CreateDevelopmentInput, CreateLotInput, RealEstateService } from './real-estate.service';

type RealEstateRequest = Request & {
  zentharaUser?: { userId: string };
  zentharaTenant?: { tenantId: string; role: UserRole };
};

function context(request: RealEstateRequest) {
  const user = request.zentharaUser;
  const tenant = request.zentharaTenant;
  if (!user || !tenant) {
    throw new BadRequestException('No se pudo determinar la sesión o empresa activa.');
  }
  return { userId: user.userId, tenantId: tenant.tenantId };
}

function requiredText(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new BadRequestException(`${field} debe tener entre ${min} y ${max} caracteres.`);
  }
  return value.trim();
}

function optionalPositiveNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1000000) {
    throw new BadRequestException(`${field} debe ser un número positivo válido.`);
  }
  return parsed;
}

function requiredNumber(value: unknown, field: string, allowZero = false): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || (!allowZero && parsed === 0) || parsed > 100000000000) {
    throw new BadRequestException(`${field} no tiene un valor válido.`);
  }
  return parsed;
}

@Controller()
@UseGuards(SessionGuard, TenantRoleGuard)
export class RealEstateController {
  constructor(private readonly realEstate: RealEstateService) {}

  @Get('developments')
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  listDevelopments(@Req() request: RealEstateRequest) {
    const ctx = context(request);
    return this.realEstate.listDevelopments(ctx.userId, ctx.tenantId);
  }

  @Post('developments')
  @RequireTenantRoles('owner_admin', 'backup_admin')
  createDevelopment(@Req() request: RealEstateRequest, @Body() body: Record<string, unknown>) {
    const ctx = context(request);
    const input: CreateDevelopmentInput = {
      code: requiredText(body?.code, 'El código', 2, 32),
      name: requiredText(body?.name, 'El nombre', 3, 120),
      description: body?.description === undefined || body.description === ''
        ? undefined
        : requiredText(body.description, 'La descripción', 1, 1000),
    };
    if (!/^[A-Za-z0-9_-]+$/.test(input.code)) {
      throw new BadRequestException('El código solo puede contener letras, números, guiones y guiones bajos.');
    }
    return this.realEstate.createDevelopment(ctx.userId, ctx.tenantId, input);
  }

  @Get('lots')
  @RequireTenantRoles('owner_admin', 'backup_admin', 'secretary', 'seller')
  listLots(
    @Req() request: RealEstateRequest,
    @Query('developmentId') developmentId?: string,
  ) {
    const ctx = context(request);
    if (developmentId !== undefined &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(developmentId)) {
      throw new BadRequestException('El identificador del desarrollo no es válido.');
    }
    return this.realEstate.listLots(ctx.userId, ctx.tenantId, developmentId);
  }

  @Post('lots')
  @RequireTenantRoles('owner_admin', 'backup_admin')
  createLot(@Req() request: RealEstateRequest, @Body() body: Record<string, unknown>) {
    const ctx = context(request);
    const developmentId = requiredText(body?.developmentId, 'El desarrollo', 36, 36);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(developmentId)) {
      throw new BadRequestException('El identificador del desarrollo no es válido.');
    }
    const input: CreateLotInput = {
      developmentId,
      block: body?.block === undefined ? '' : requiredText(body.block, 'La manzana', 0, 20),
      lotNumber: requiredText(body?.lotNumber, 'El número de lote', 1, 20),
      areaM2: requiredNumber(body?.areaM2, 'La superficie'),
      frontageM: optionalPositiveNumber(body?.frontageM, 'El frente'),
      depthM: optionalPositiveNumber(body?.depthM, 'El fondo'),
      priceMxn: requiredNumber(body?.priceMxn, 'El precio', true),
    };
    return this.realEstate.createLot(ctx.userId, ctx.tenantId, input);
  }
}
