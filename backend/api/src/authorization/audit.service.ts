import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export interface AuditEventView {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Consulta paginada de solo lectura. El contexto de usuario y empresa
   * procede de los guards del servidor y vive únicamente en esta transacción.
   */
  async listTenantEvents(
    userId: string,
    tenantId: string,
    limit: number,
    before?: string,
  ): Promise<AuditEventView[]> {
    return this.database.withTransaction(async (client) => {
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.tenant_id', $2, true)`,
        [userId, tenantId],
      );

      const result = await client.query<{
        id: string;
        actor_user_id: string | null;
        action: string;
        resource_type: string;
        resource_id: string | null;
        details: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id, actor_user_id, action, resource_type, resource_id,
                details, created_at
         FROM audit_events
         WHERE tenant_id = $1
           AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
         ORDER BY created_at DESC, id DESC
         LIMIT $3`,
        [tenantId, before ?? null, limit],
      );

      return result.rows.map((row) => ({
        id: row.id,
        actorUserId: row.actor_user_id,
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        details: row.details,
        createdAt: row.created_at.toISOString(),
      }));
    });
  }
}
