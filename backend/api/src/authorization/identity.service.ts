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

  /**
   * Inicia el alta de un autenticador. El llamador debe exigir una sesión
   * administrativa ya autenticada y mostrar el secreto solo una vez.
   */
  async beginTotpEnrollment(
    userId: string,
    label = 'Autenticador principal',
  ): Promise<{ factorId: string; secret: string; otpauthUri: string }> {
    const safeLabel = label.trim().slice(0, 80) || 'Autenticador principal';
    const secret = this.crypto.createTotpSecret();
    const encrypted = this.crypto.encryptTotpSecret(secret);

    const factor = await this.database.withTransaction(async (client) => {
      await client.query(
        `DELETE FROM user_mfa_factors
         WHERE user_id = $1
           AND factor_type = 'totp'
           AND enabled_at IS NULL`,
        [userId],
      );
      const result = await client.query<{ id: string }>(
        `INSERT INTO user_mfa_factors
           (user_id, factor_type, label, secret_ciphertext,
            secret_key_version, enrollment_expires_at)
         VALUES ($1, 'totp', $2, $3, 'v1', now() + interval '10 minutes')
         RETURNING id`,
        [userId, safeLabel, encrypted],
      );
      return result.rows[0];
    });

    const accountLabel = encodeURIComponent(`ZENTHARA:${safeLabel}`);
    const issuer = encodeURIComponent('ZENTHARA');
    const otpauthUri =
      `otpauth://totp/${accountLabel}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    return { factorId: factor.id, secret, otpauthUri };
  }

  /**
   * Activa el factor solo después de validar un código. La activación y la
   * emisión de códigos de recuperación ocurren en una sola transacción.
   * Los códigos se devuelven una sola vez al llamador.
   */
  async confirmTotpEnrollment(
    userId: string,
    factorId: string,
    suppliedCode: string,
  ): Promise<{ recoveryCodes: string[] } | null> {
    const recoveryCodes = this.crypto.createRecoveryCodes();
    const recoveryHashes = recoveryCodes.map((code) =>
      this.crypto.hashRecoveryCode(code),
    );

    return this.database.withTransaction(async (client) => {
      const pending = await client.query<{
        secret_ciphertext: string;
      }>(
        `SELECT secret_ciphertext
         FROM user_mfa_factors
         WHERE id = $1
           AND user_id = $2
           AND factor_type = 'totp'
           AND enabled_at IS NULL
           AND enrollment_expires_at > now()
         FOR UPDATE`,
        [factorId, userId],
      );

      const factor = pending.rows[0];
      if (!factor) return null;

      let secret: string;
      try {
        secret = this.crypto.decryptTotpSecret(factor.secret_ciphertext);
      } catch {
        return null;
      }

      const acceptedStep = this.crypto.verifyTotp(secret, suppliedCode.trim());
      if (acceptedStep === null) return null;

      const activated = await client.query(
        `UPDATE user_mfa_factors
         SET enabled_at = now(),
             last_used_at = now(),
             last_totp_step = $3,
             enrollment_expires_at = NULL
         WHERE id = $1
           AND user_id = $2
           AND enabled_at IS NULL
         RETURNING id`,
        [factorId, userId, acceptedStep],
      );
      if (activated.rowCount !== 1) return null;

      await client.query(
        `UPDATE user_recovery_codes
         SET used_at = COALESCE(used_at, now())
         WHERE user_id = $1 AND used_at IS NULL`,
        [userId],
      );
      await client.query(
        `INSERT INTO user_recovery_codes (user_id, code_hash)
         SELECT $1, code_hash FROM unnest($2::text[]) AS code_hash`,
        [userId, recoveryHashes],
      );
      await client.query(
        `UPDATE app_users
         SET second_factor_enabled = true, updated_at = now()
         WHERE id = $1`,
        [userId],
      );

      return { recoveryCodes };
    });
  }

  /**
   * Emite un token opaco únicamente para una cuenta activa con MFA habilitado.
   * El token en claro se devuelve una sola vez; en la base solo queda su hash.
   * El controlador deberá entregarlo en cookie Secure/HttpOnly/SameSite.
   */
  async issueSession(
    userId: string,
    userAgentSummary?: string,
    ipPrefix?: string,
  ): Promise<{ token: string; expiresAt: string } | null> {
    const eligible = await this.database.query<{ id: string }>(
      `SELECT id
       FROM app_users
       WHERE id = $1
         AND status = 'active'
         AND second_factor_enabled = true
       LIMIT 1`,
      [userId],
    );
    if (!eligible.rows[0]) return null;

    const token = this.crypto.createSessionToken();
    const tokenHash = this.crypto.hashSessionToken(token);
    const inserted = await this.database.query<{ expires_at: Date }>(
      `INSERT INTO user_sessions
         (user_id, session_token_hash, expires_at, user_agent_summary, ip_prefix)
       VALUES ($1, $2, now() + interval '8 hours', $3, $4)
       RETURNING expires_at`,
      [userId, tokenHash, userAgentSummary?.slice(0, 300) ?? null, ipPrefix ?? null],
    );

    return {
      token,
      expiresAt: inserted.rows[0].expires_at.toISOString(),
    };
  }

  /** Comprueba y actualiza la actividad de una sesión no revocada. */
  async validateSession(token: string): Promise<{ userId: string } | null> {
    if (!token || token.length > 128) return null;
    const tokenHash = this.crypto.hashSessionToken(token);
    const result = await this.database.query<{ user_id: string }>(
      `UPDATE user_sessions s
       SET last_seen_at = now()
       FROM app_users u
       WHERE s.user_id = u.id
         AND s.session_token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > now()
         AND u.status = 'active'
       RETURNING s.user_id`,
      [tokenHash],
    );
    return result.rows[0] ? { userId: result.rows[0].user_id } : null;
  }

  /** Revoca una sesión concreta sin revelar si el token existía. */
  async revokeSession(token: string): Promise<void> {
    if (!token || token.length > 128) return;
    await this.database.query(
      `UPDATE user_sessions
       SET revoked_at = now()
       WHERE session_token_hash = $1
         AND revoked_at IS NULL`,
      [this.crypto.hashSessionToken(token)],
    );
  }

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
      // El controlador debe responder con el mismo mensaje genérico y aplicar
      // limitación de intentos para reducir la enumeración de cuentas.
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
