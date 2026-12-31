import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PoolClient } from 'pg';

export interface CreateDevelopmentInput {
  code: string;
  name: string;
  description?: string;
}

export interface CreateLotInput {
  developmentId: string;
  block?: string;
  lotNumber: string;
  areaM2: number;
  frontageM?: number;
  depthM?: number;
  priceMxn: number;
}

@Injectable()
export class RealEstateService {
  constructor(private readonly database: DatabaseService) {}

  private async setTenantContext(client: PoolClient,
    userId: string, tenantId: string): Promise<void> {
    await client.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.tenant_id', $2, true)`,
      [userId, tenantId],
    );
  }

  async listDevelopments(userId: string, tenantId: string) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `SELECT id, code, name, description, status, currency, created_at, updated_at
         FROM developments
         WHERE tenant_id = $1
         ORDER BY created_at DESC, name ASC`,
        [tenantId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        status: row.status,
        currency: row.currency,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    });
  }

  async createDevelopment(userId: string, tenantId: string, input: CreateDevelopmentInput) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `INSERT INTO developments (tenant_id, code, name, description)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, name, description, status, currency, created_at, updated_at`,
        [tenantId, input.code, input.name, input.description ?? null],
      );
      const row = result.rows[0];
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'development.created', 'development', $3, $4::jsonb)`,
        [tenantId, userId, row.id, JSON.stringify({ code: row.code, name: row.name })],
      );
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        status: row.status,
        currency: row.currency,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  async listLots(userId: string, tenantId: string, developmentId?: string) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `SELECT l.id, l.development_id, l.block, l.lot_number, l.area_m2, l.frontage_m,
                l.depth_m, l.price_mxn,
                zenthara_lot_effective_status(l.tenant_id, l.id, l.status) AS status,
                l.created_at, l.updated_at
         FROM lots l
         WHERE l.tenant_id = $1
           AND ($2::uuid IS NULL OR l.development_id = $2::uuid)
         ORDER BY l.development_id, l.block, l.lot_number`,
        [tenantId, developmentId ?? null],
      );
      return result.rows.map((row) => ({
        id: row.id,
        developmentId: row.development_id,
        block: row.block,
        lotNumber: row.lot_number,
        areaM2: Number(row.area_m2),
        frontageM: row.frontage_m === null ? null : Number(row.frontage_m),
        depthM: row.depth_m === null ? null : Number(row.depth_m),
        priceMxn: Number(row.price_mxn),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    });
  }

  async createLot(userId: string, tenantId: string, input: CreateLotInput) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `INSERT INTO lots
          (tenant_id, development_id, block, lot_number, area_m2,
           frontage_m, depth_m, price_mxn)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, development_id, block, lot_number, area_m2, frontage_m,
                   depth_m, price_mxn, status, created_at, updated_at`,
        [
          tenantId,
          input.developmentId,
          input.block ?? '',
          input.lotNumber,
          input.areaM2,
          input.frontageM ?? null,
          input.depthM ?? null,
          input.priceMxn,
        ],
      );
      const row = result.rows[0];
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'lot.created', 'lot', $3, $4::jsonb)`,
        [tenantId, userId, row.id, JSON.stringify({
          developmentId: row.development_id,
          block: row.block,
          lotNumber: row.lot_number,
        })],
      );
      return {
        id: row.id,
        developmentId: row.development_id,
        block: row.block,
        lotNumber: row.lot_number,
        areaM2: Number(row.area_m2),
        frontageM: row.frontage_m === null ? null : Number(row.frontage_m),
        depthM: row.depth_m === null ? null : Number(row.depth_m),
        priceMxn: Number(row.price_mxn),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }
}
async createLot(userId: string, tenantId: string, input: CreateLotInput) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `INSERT INTO lots
          (tenant_id, development_id, block, lot_number, area_m2,
           frontage_m, depth_m, price_mxn)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, development_id, block, lot_number, area_m2, frontage_m,
                   depth_m, price_mxn, status, created_at, updated_at`,
        [
          tenantId,
          input.developmentId,
          input.block ?? '',
          input.lotNumber,
          input.areaM2,
          input.frontageM ?? null,
          input.depthM ?? null,
          input.priceMxn,
        ],
      );
      const row = result.rows[0];
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'lot.created', 'lot', $3, $4::jsonb)`,
        [tenantId, userId, row.id, JSON.stringify({
          developmentId: row.development_id,
          block: row.block,
          lotNumber: row.lot_number,
        })],
      );
      return {
        id: row.id,
        developmentId: row.development_id,
        block: row.block,
        lotNumber: row.lot_number,
        areaM2: Number(row.area_m2),
        frontageM: row.frontage_m === null ? null : Number(row.frontage_m),
        depthM: row.depth_m === null ? null : Number(row.depth_m),
        priceMxn: Number(row.price_mxn),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }
}
