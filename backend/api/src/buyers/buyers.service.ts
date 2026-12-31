import { BadRequestException, Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

export interface CreateBuyerInput {
  developmentId?: string;
  sellerUserId?: string;
  primaryName: string;
  phoneE164: string;
  email?: string;
  beneficiaryName?: string;
  beneficiaryPhoneE164?: string;
}

@Injectable()
export class BuyersService {
  constructor(private readonly database: DatabaseService) {}

  private async setTenantContext(client: PoolClient, userId: string, tenantId: string) {
    await client.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.tenant_id', $2, true)`,
      [userId, tenantId],
    );
  }

  async list(userId: string, tenantId: string, role: string, developmentId?: string) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const result = await client.query(
        `SELECT id, development_id, seller_user_id, primary_name, phone_e164,
                email, beneficiary_name, beneficiary_phone_e164, status,
                created_at, updated_at
         FROM buyers
         WHERE tenant_id = $1
           AND ($2::uuid IS NULL OR development_id = $2::uuid)
           AND ($3::text <> 'seller' OR seller_user_id = $4::uuid)
         ORDER BY created_at DESC, primary_name ASC`,
        [tenantId, developmentId ?? null, role, userId],
      );
      return result.rows.map((row) => this.toView(row));
    });
  }

  async create(userId: string, tenantId: string, role: string, input: CreateBuyerInput) {
    return this.database.withTransaction(async (client) => {
      await this.setTenantContext(client, userId, tenantId);
      const sellerUserId = role === 'seller' ? userId : (input.sellerUserId ?? null);

      if (sellerUserId) {
        const seller = await client.query(
          `SELECT 1 FROM tenant_memberships
           WHERE tenant_id = $1 AND user_id = $2
             AND role = 'seller' AND status = 'active'`,
          [tenantId, sellerUserId],
        );
        if (seller.rowCount !== 1) {
          throw new BadRequestException('El vendedor asignado no pertenece activamente a esta empresa.');
        }
      }

      const result = await client.query(
        `INSERT INTO buyers
          (tenant_id, development_id, seller_user_id, primary_name, phone_e164,
           email, beneficiary_name, beneficiary_phone_e164)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, development_id, seller_user_id, primary_name, phone_e164,
                   email, beneficiary_name, beneficiary_phone_e164, status,
                   created_at, updated_at`,
        [
          tenantId,
          input.developmentId ?? null,
          sellerUserId,
          input.primaryName,
          input.phoneE164,
          input.email ?? null,
          input.beneficiaryName ?? null,
          input.beneficiaryPhoneE164 ?? null,
        ],
      );
      const row = result.rows[0];
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'buyer.created', 'buyer', $3, $4::jsonb)`,
        [tenantId, userId, row.id, JSON.stringify({
          developmentId: row.development_id,
          sellerUserId: row.seller_user_id,
          beneficiaryIncluded: Boolean(row.beneficiary_name),
        })],
      );
      return this.toView(row);
    });
  }

  private toView(row: any) {
    return {
      id: row.id,
      developmentId: row.development_id,
      sellerUserId: row.seller_user_id,
      primaryName: row.primary_name,
      phoneE164: row.phone_e164,
      email: row.email,
      beneficiaryName: row.beneficiary_name,
      beneficiaryPhoneE164: row.beneficiary_phone_e164,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
