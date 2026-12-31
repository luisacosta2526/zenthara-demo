import { Injectable } from '@nestjs/common';
import { AuthCryptoService } from './auth-crypto.service';
import { DatabaseService } from '../database/database.service';

export interface PasswordCheckResult {
  userId: string;
}

/**
 * Núcleo de comprobación de identidad.
 * No crea cookies ni sesiones por sí mismo: el controlador de acceso deberá
 * aplicar límites de intentos, CSRF, cookies seguras y completar MFA antes
 * de emitir una sesión autenticada.
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: AuthCryptoService,
  ) {}

  async verifyPassword(
    identifier: string,
    password: string,
  ): Promise<PasswordCheckResult | null> {
    const normalized = identifier.trim().toLowerCase();
    if (!normalized || normalized.length > 254 || password.length > 256) {
      return null;
    }

    const result = await this.database.query<{
      user_id: string;
      password_hash: string;
    }>(
      `SELECT u.id AS user_id, c.password_hash
       FROM app_users u
       INNER JOIN user_auth_credentials c ON c.user_id = u.id
       WHERE (lower(u.email) = $1 OR u.phone_e164 = $2)
         AND u.status = 'active'
       LIMIT 1`,
      [normalized, identifier.trim()],
    );

    const account = result.rows[0];
    if (!account) {
      // Mantiene un camino de verificación de hash también para identificadores
      // inexistentes, reduciendo diferencias de tiempo evidentes.
      await this.crypto.verifyPassword(
        '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$MDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDA',
        password,
      );
      return null;
    }

    const valid = await this.crypto.verifyPassword(
      account.password_hash,
      password,
    );
    return valid ? { userId: account.user_id } : null;
  }

  async verifySecondFactor(userId: string, suppliedCode: string): Promise<boolean> {
    const code = suppliedCode.trim();
    if (!code || code.length > 128) return false;

    const factors = await this.database.query<{
      id: string;
      secret_ciphertext: string;
      last_totp_step: string | null;
    }>(
      `SELECT id, secret_ciphertext, last_totp_step
       FROM user_mfa_factors
       WHERE user_id = $1
         AND factor_type = 'totp'
         AND enabled_at IS NOT NULL`,
      [userId],
    );

    for (const factor of factors.rows) {
      let secret: string;
      try {
        secret = this.crypto.decryptTotpSecret(factor.secret_ciphertext);
      } catch {
        // No se continúa con un secreto que no pudo descifrarse.
        continue;
      }

      const acceptedStep = this.crypto.verifyTotp(secret, code);
      if (acceptedStep === null) continue;

      const consumed = await this.database.query(
        `UPDATE user_mfa_factors
         SET last_totp_step = $2, last_used_at = now()
         WHERE id = $1
           AND (last_totp_step IS NULL OR last_totp_step < $2)
         RETURNING id`,
        [factor.id, acceptedStep],
      );

      if (consumed.rowCount === 1) return true;
    }

    // Los códigos de recuperación son hashes y se consumen mediante una sola
    // operación SQL atómica: una misma clave no puede aceptarse dos veces.
    const recoveryHash = this.crypto.hashRecoveryCode(code);
    const recovery = await this.database.query(
      `UPDATE user_recovery_codes
       SET used_at = now()
       WHERE user_id = $1
         AND code_hash = $2
         AND used_at IS NULL
       RETURNING id`,
      [userId, recoveryHash],
    );

    return recovery.rowCount === 1;
  }
}
