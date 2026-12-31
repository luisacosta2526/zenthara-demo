import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class ReservationsService {
  constructor(private readonly database: DatabaseService) {}

  private async context(client: PoolClient, userId: string, tenantId: string) {
    await client.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.tenant_id', $2, true)`,
      [userId, tenantId],
    );
  }

  async list(userId: string, tenantId: string, role: string) {
    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const result = await client.query(
        `SELECT r.id, r.lot_id, r.buyer_id, r.seller_user_id,
                r.deposit_required_mxn, r.deposit_status,
                CASE WHEN r.status IN ('active', 'extension_requested')
                           AND r.expires_at <= now()
                           AND r.deposit_status <> 'verified'
                     THEN 'expired' ELSE r.status END AS status,
                r.starts_at, r.expires_at, r.created_at,
                b.primary_name AS buyer_name, l.development_id,
                l.block, l.lot_number
         FROM lot_reservations r
         JOIN buyers b ON b.id = r.buyer_id AND b.tenant_id = r.tenant_id
         JOIN lots l ON l.id = r.lot_id AND l.tenant_id = r.tenant_id
         WHERE r.tenant_id = $1
           AND ($2::text <> 'seller' OR r.seller_user_id = $3::uuid)
         ORDER BY r.created_at DESC
         LIMIT 200`,
        [tenantId, role, userId],
      );
      return result.rows;
    });
  }

  async create(userId: string, tenantId: string, buyerId: string, lotId: string) {
    try {
      return await this.database.withTransaction(async (client) => {
        await this.context(client, userId, tenantId);
        const lot = await client.query(
          `SELECT l.id, l.development_id,
                  zenthara_lot_effective_status(l.tenant_id, l.id, l.status) AS status,
                  d.reservation_deposit_mxn, d.reservation_days
           FROM lots l
           JOIN developments d
             ON d.id = l.development_id AND d.tenant_id = l.tenant_id
           WHERE l.id = $1 AND l.tenant_id = $2`,
          [lotId, tenantId],
        );
        if (lot.rowCount !== 1) throw new NotFoundException('No se encontró el lote en esta empresa.');
        if (lot.rows[0].status !== 'available') {
          throw new ConflictException('Este lote no está disponible para apartado.');
        }

        const buyer = await client.query(
          `SELECT id, development_id, seller_user_id
           FROM buyers
           WHERE id = $1 AND tenant_id = $2 AND status = 'active'`,
          [buyerId, tenantId],
        );
        if (buyer.rowCount !== 1) throw new NotFoundException('No se encontró el comprador en esta empresa.');
        if (buyer.rows[0].development_id &&
            buyer.rows[0].development_id !== lot.rows[0].development_id) {
          throw new BadRequestException('El comprador pertenece a otro desarrollo.');
        }
        if (!buyer.rows[0].seller_user_id) {
          throw new BadRequestException('Asigna un vendedor al comprador antes de apartar.');
        }
        const sellerMembership = await client.query(
          `SELECT 1 FROM tenant_memberships
           WHERE tenant_id = $1 AND user_id = $2
             AND role = 'seller' AND status = 'active'`,
          [tenantId, buyer.rows[0].seller_user_id],
        );
        if (sellerMembership.rowCount !== 1) {
          throw new BadRequestException('El vendedor asignado ya no está activo en esta empresa.');
        }

        const result = await client.query(
          `INSERT INTO lot_reservations
            (tenant_id, lot_id, buyer_id, seller_user_id,
             deposit_required_mxn, status, starts_at, expires_at, created_by)
           VALUES ($1, $2, $3, $4, $5, 'active', now(),
                   now() + make_interval(days => $6), $7)
           RETURNING id, lot_id, buyer_id, seller_user_id,
                     deposit_required_mxn, deposit_status, status,
                     starts_at, expires_at, created_at`,
          [
            tenantId,
            lotId,
            buyerId,
            buyer.rows[0].seller_user_id,
            lot.rows[0].reservation_deposit_mxn,
            lot.rows[0].reservation_days,
            userId,
          ],
        );
        const reservation = result.rows[0];
        await client.query(
          `INSERT INTO audit_events
            (tenant_id, actor_user_id, action, resource_type, resource_id, details)
           VALUES ($1, $2, 'reservation.created', 'lot_reservation', $3, $4::jsonb)`,
          [tenantId, userId, reservation.id, JSON.stringify({
            lotId,
            buyerId,
            depositRequiredMxn: reservation.deposit_required_mxn,
            depositStatus: 'pending',
            expiresAt: reservation.expires_at,
          })],
        );
        return reservation;
      });
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new ConflictException('Otro apartado vigente ya ocupa este lote. Actualiza el inventario.');
      }
      throw error;
    }
  }

  async requestExtension(
    userId: string,
    tenantId: string,
    reservationId: string,
    requestedDays: number,
    reason: string,
  ) {
    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const reservation = await client.query(
        `SELECT id, seller_user_id, status, expires_at
         FROM lot_reservations
         WHERE id = $1 AND tenant_id = $2`,
        [reservationId, tenantId],
      );
      if (reservation.rowCount !== 1) throw new NotFoundException('No se encontró el apartado.');
      if (!['active', 'extension_requested'].includes(reservation.rows[0].status) ||
          new Date(reservation.rows[0].expires_at).getTime() <= Date.now()) {
        throw new BadRequestException('El apartado ya no está vigente.');
      }
      if (reservation.rows[0].seller_user_id &&
          reservation.rows[0].seller_user_id !== userId) {
        const membership = await client.query(
          `SELECT role FROM tenant_memberships
           WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'`,
          [tenantId, userId],
        );
        if (!['owner_admin', 'backup_admin', 'secretary'].includes(membership.rows[0]?.role)) {
          throw new NotFoundException('No se encontró el apartado.');
        }
      }
      const pending = await client.query(
        `SELECT 1 FROM reservation_extension_requests
         WHERE tenant_id = $1 AND reservation_id = $2 AND status = 'pending'`,
        [tenantId, reservationId],
      );
      if (pending.rowCount) throw new ConflictException('Este apartado ya tiene una prórroga pendiente.');
      const result = await client.query(
        `INSERT INTO reservation_extension_requests
          (tenant_id, reservation_id, requested_by, requested_days, reason)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, reservation_id, requested_days, reason, status, created_at`,
        [tenantId, reservationId, userId, requestedDays, reason],
      );
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'reservation.extension_requested', 'lot_reservation', $3, $4::jsonb)`,
        [tenantId, userId, reservationId, JSON.stringify({ requestId: result.rows[0].id, requestedDays })],
      );
      return result.rows[0];
    });
  }

  async decideExtension(
    userId: string,
    tenantId: string,
    requestId: string,
    approve: boolean,
  ) {
    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const request = await client.query(
        `SELECT id, reservation_id, requested_days, status
         FROM reservation_extension_requests
         WHERE id = $1 AND tenant_id = $2
         FOR UPDATE`,
        [requestId, tenantId],
      );
      if (request.rowCount !== 1) throw new NotFoundException('No se encontró la solicitud.');
      if (request.rows[0].status !== 'pending') {
        throw new ConflictException('La solicitud ya fue atendida.');
      }
      if (approve) {
        const updated = await client.query(
          `UPDATE lot_reservations
           SET expires_at = GREATEST(expires_at, now()) +
               make_interval(days => $3), updated_at = now()
           WHERE id = $1 AND tenant_id = $2
             AND status IN ('active', 'extension_requested')
           RETURNING id`,
          [request.rows[0].reservation_id, tenantId, request.rows[0].requested_days],
        );
        if (updated.rowCount !== 1) throw new ConflictException('El apartado ya venció o fue cancelado.');
      }
      const result = await client.query(
        `UPDATE reservation_extension_requests
         SET status = $3, decided_by = $4, decided_at = now()
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, reservation_id, requested_days, status, decided_at`,
        [requestId, tenantId, approve ? 'approved' : 'rejected', userId],
      );
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, $3, 'reservation_extension_request', $4, $5::jsonb)`,
        [tenantId, userId, approve ? 'reservation.extension_approved' : 'reservation.extension_rejected',
          requestId, JSON.stringify({ reservationId: request.rows[0].reservation_id,
            requestedDays: request.rows[0].requested_days })],
      );
      return result.rows[0];
    });
  }

  async verifyDeposit(userId: string, tenantId: string, reservationId: string, verified: boolean) {
    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const result = await client.query(
        `UPDATE lot_reservations
         SET deposit_status = $3, updated_at = now()
         WHERE id = $1 AND tenant_id = $2
           AND status = 'active' AND deposit_status = 'pending'
         RETURNING id, deposit_status, status`,
        [reservationId, tenantId, verified ? 'verified' : 'rejected'],
      );
      if (result.rowCount !== 1) {
        throw new ConflictException('No se puede validar el enganche: revisa el estado del apartado.');
      }
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, $3, 'lot_reservation', $4, $5::jsonb)`,
        [tenantId, userId, verified ? 'reservation.deposit_verified' : 'reservation.deposit_rejected',
          reservationId, JSON.stringify({ decision: verified ? 'verified' : 'rejected' })],
      );
      return result.rows[0];
    });
  }
}
