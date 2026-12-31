import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

type PaymentMethod = 'cash' | 'bank_transfer';

@Injectable()
export class PaymentsService {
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
        `SELECT p.id, p.buyer_id, b.primary_name AS buyer_name,
                p.development_id, p.reservation_id, p.amount_mxn,
                p.method, p.status, p.reference, p.captured_by,
                p.validated_by, p.validated_at, p.created_at
         FROM payments p
         JOIN buyers b ON b.tenant_id = p.tenant_id AND b.id = p.buyer_id
         WHERE p.tenant_id = $1
           AND ($2::text <> 'seller' OR b.seller_user_id = $3::uuid)
         ORDER BY p.created_at DESC
         LIMIT 250`,
        [tenantId, role, userId],
      );
      return result.rows;
    });
  }

  async capture(
    userId: string,
    tenantId: string,
    buyerId: string,
    amountMxn: number,
    method: PaymentMethod,
    reference: string | undefined,
    reservationId: string | undefined,
    idempotencyKey: string,
  ) {
    if (!Number.isFinite(amountMxn) || amountMxn <= 0 || Math.round(amountMxn * 100) !== amountMxn * 100) {
      throw new BadRequestException('El importe debe ser mayor a cero y tener máximo dos decimales.');
    }
    if (method === 'bank_transfer' && !reference) {
      throw new BadRequestException('La transferencia requiere una referencia bancaria.');
    }

    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const priorOperation = await client.query(
        `SELECT id, buyer_id, reservation_id, amount_mxn, method, reference,
                status, created_at
         FROM payments
         WHERE tenant_id = $1 AND idempotency_key = $2`,
        [tenantId, idempotencyKey],
      );
      if (priorOperation.rowCount === 1) {
        const prior = priorOperation.rows[0];
        if (prior.buyer_id !== buyerId ||
            prior.reservation_id !== (reservationId ?? null) ||
            Number(prior.amount_mxn) !== amountMxn ||
            prior.method !== method ||
            prior.reference !== (reference ?? null)) {
          throw new ConflictException('La clave de operación ya se utilizó para otro cobro.');
        }
        return prior;
      }
      const buyer = await client.query(
        `SELECT id, development_id
         FROM buyers
         WHERE tenant_id = $1 AND id = $2 AND status = 'active'`,
        [tenantId, buyerId],
      );
      if (buyer.rowCount !== 1) throw new NotFoundException('No se encontró el comprador activo.');

      let developmentId = buyer.rows[0].development_id as string | null;
      if (reservationId) {
        const reservation = await client.query(
          `SELECT r.id, r.buyer_id, r.status, r.deposit_status,
                  r.deposit_required_mxn, l.development_id
           FROM lot_reservations r
           JOIN lots l ON l.tenant_id = r.tenant_id AND l.id = r.lot_id
           WHERE r.tenant_id = $1 AND r.id = $2
           FOR UPDATE OF r`,
          [tenantId, reservationId],
        );
        if (reservation.rowCount !== 1 || reservation.rows[0].buyer_id !== buyerId) {
          throw new NotFoundException('No se encontró el apartado de este comprador.');
        }
        const concurrentRetry = await client.query(
          `SELECT id, buyer_id, reservation_id, amount_mxn, method, reference,
                  status, created_at
           FROM payments
           WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, idempotencyKey],
        );
        if (concurrentRetry.rowCount === 1) {
          const prior = concurrentRetry.rows[0];
          if (prior.buyer_id !== buyerId ||
              prior.reservation_id !== reservationId ||
              Number(prior.amount_mxn) !== amountMxn ||
              prior.method !== method ||
              prior.reference !== (reference ?? null)) {
            throw new ConflictException('La clave de operación ya se utilizó para otro cobro.');
          }
          return prior;
        }
        if (!['active', 'extension_requested'].includes(reservation.rows[0].status) ||
            reservation.rows[0].deposit_status === 'verified') {
          throw new ConflictException('El apartado no admite nuevos pagos de enganche.');
        }
        const capturedTotal = await client.query(
          `SELECT COALESCE(sum(amount_mxn), 0) AS total
           FROM payments
           WHERE tenant_id = $1 AND reservation_id = $2
             AND status IN ('pending_validation', 'validated')`,
          [tenantId, reservationId],
        );
        const remainingDeposit = Number(reservation.rows[0].deposit_required_mxn) -
          Number(capturedTotal.rows[0].total);
        if (amountMxn > remainingDeposit) {
          throw new BadRequestException('El importe supera el saldo pendiente del enganche.');
        }
        developmentId = reservation.rows[0].development_id;
      }

      const initialStatus = method === 'cash' ? 'validated' : 'pending_validation';
      const result = await client.query(
        `INSERT INTO payments
          (tenant_id, buyer_id, development_id, reservation_id, idempotency_key,
           amount_mxn, method, status, reference, captured_by, validated_by, validated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                 CASE WHEN $8 = 'validated' THEN $10 ELSE NULL END,
                 CASE WHEN $8 = 'validated' THEN now() ELSE NULL END)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
         RETURNING id, buyer_id, development_id, reservation_id, idempotency_key,
                   amount_mxn, method, status, reference, captured_by, validated_by,
                   validated_at, created_at`,
        [tenantId, buyerId, developmentId, reservationId ?? null, idempotencyKey,
          amountMxn, method, initialStatus, reference ?? null, userId],
      );
      if (result.rowCount === 0) {
        const existing = await client.query(
          `SELECT id, buyer_id, reservation_id, idempotency_key, amount_mxn, method,
                  status, reference, captured_by, validated_by, validated_at, created_at
           FROM payments WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, idempotencyKey],
        );
        if (existing.rowCount !== 1 || existing.rows[0].buyer_id !== buyerId ||
            existing.rows[0].reservation_id !== (reservationId ?? null) ||
            Number(existing.rows[0].amount_mxn) !== amountMxn ||
            existing.rows[0].method !== method ||
            existing.rows[0].reference !== (reference ?? null)) {
          throw new ConflictException('La clave de operación ya se utilizó para otro cobro.');
        }
        return existing.rows[0];
      }
      const payment = result.rows[0];
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'payment.captured', 'payment', $3, $4::jsonb)`,
        [tenantId, userId, payment.id, JSON.stringify({
          buyerId, amountMxn, method, status: initialStatus,
          reservationId: reservationId ?? null,
        })],
      );
      if (method === 'cash') {
        await client.query(
          `INSERT INTO audit_events
            (tenant_id, actor_user_id, action, resource_type, resource_id, details)
           VALUES ($1, $2, 'payment.cash_validated', 'payment', $3, $4::jsonb)`,
          [tenantId, userId, payment.id, JSON.stringify({ amountMxn })],
        );
      }
      return payment;
    });
  }

  async decideTransfer(
    userId: string,
    tenantId: string,
    paymentId: string,
    approve: boolean,
  ) {
    return this.database.withTransaction(async (client) => {
      await this.context(client, userId, tenantId);
      const payment = await client.query(
        `SELECT id, method, status, buyer_id, amount_mxn
         FROM payments
         WHERE tenant_id = $1 AND id = $2
         FOR UPDATE`,
        [tenantId, paymentId],
      );
      if (payment.rowCount !== 1) throw new NotFoundException('No se encontró el pago.');
      if (payment.rows[0].method !== 'bank_transfer' ||
          payment.rows[0].status !== 'pending_validation') {
        throw new ConflictException('El pago no es una transferencia pendiente de validación.');
      }
      const result = await client.query(
        `UPDATE payments
         SET status = $3,
             validated_by = CASE WHEN $3 = 'validated' THEN $4::uuid ELSE NULL END,
             validated_at = CASE WHEN $3 = 'validated' THEN now() ELSE NULL END,
             updated_at = now()
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, buyer_id, amount_mxn, method, status,
                   validated_by, validated_at`,
        [tenantId, paymentId, approve ? 'validated' : 'rejected', userId],
      );
      await client.query(
        `INSERT INTO audit_events
          (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, $3, 'payment', $4, $5::jsonb)`,
        [tenantId, userId, approve ? 'payment.transfer_validated' : 'payment.transfer_rejected',
          paymentId, JSON.stringify({ buyerId: payment.rows[0].buyer_id,
            amountMxn: payment.rows[0].amount_mxn })],
      );
      return result.rows[0];
    });
  }
}
