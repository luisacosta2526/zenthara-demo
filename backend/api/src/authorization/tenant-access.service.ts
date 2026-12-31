import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { UserRole, USER_ROLES } from './roles';

@Injectable()
export class TenantAccessService {
  constructor(private readonly database: DatabaseService) {}

  async findActiveMembership(
    userId: string,
    tenantId: string,
  ): Promise<{ tenantId: string; role: UserRole } | null> {
    return this.database.withTransaction(async (client) => {
      // El contexto se establece en el servidor y solo dura esta transacción.
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.tenant_id', $2, true)`,
        [userId, tenantId],
      );
      const result = await client.query<{ tenant_id: string; role: string }>(
        `SELECT m.tenant_id, m.role
         FROM tenant_memberships m
         INNER JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = $1
           AND m.tenant_id = $2
           AND m.status = 'active'
           AND t.status IN ('trial', 'active')
         LIMIT 1`,
        [userId, tenantId],
      );
      const row = result.rows[0];
      if (!row || !USER_ROLES.includes(row.role as UserRole)) return null;
      return { tenantId: row.tenant_id, role: row.role as UserRole };
    });
  }
}
