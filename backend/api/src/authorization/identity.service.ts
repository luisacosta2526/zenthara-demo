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

  /**
   * Crea una invitación de un solo uso. El controlador debe autenticar al
   * invitador, validar CSRF y enviar el enlace por un canal verificado.
   * Las invitaciones no habilitan registro público.
   */
  async createInvitation(
    inviterUserId: string,
    tenantId: string,
    role: 'owner_admin' | 'backup_admin' | 'secretary' | 'seller' | 'buyer',
    contact: { email?: string; phoneE164?: string },
  ): Promise<{ invitationId: string; token: string; expiresAt: string } | null> {
    const email = contact.email?.trim().toLowerCase() || null;
    const phone = contact.phoneE164?.trim() || null;
    if ((!email && !phone) || (email && email.length > 254) ||
        (phone && !/^\+[1-9]\d{7,14}$/.test(phone))) return null;

    const token = this.crypto.createSessionToken();
    const tokenHash = this.crypto.hashSessionToken(token);

    return this.database.withTransaction(async (client) => {
      // El contexto RLS se fija en el servidor dentro de esta transacción.
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.tenant_id', $2, true)`,
        [inviterUserId, tenantId],
      );
      const inviter = await client.query<{ role: string }>(
        `SELECT role
         FROM tenant_memberships
         WHERE tenant_id = $1
           AND user_id = $2
           AND status = 'active'
         FOR UPDATE`,
        [tenantId, inviterUserId],
      );
      const inviterRole = inviter.rows[0]?.role;
      const allowed =
        inviterRole === 'owner_admin' ||
        (inviterRole === 'backup_admin' &&
          ['secretary', 'seller', 'buyer'].includes(role));
      if (!allowed) return null;

      const inserted = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO tenant_invitations
           (tenant_id, invited_by_user_id, email, phone_e164, role,
            token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + interval '72 hours')
         RETURNING id, expires_at`,
        [tenantId, inviterUserId, email, phone, role, tokenHash],
      );

      await client.query(
        `INSERT INTO audit_events
           (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'invitation.created', 'tenant_invitation', $3,
                 jsonb_build_object('role', $4))`,
        [tenantId, inviterUserId, inserted.rows[0].id, role],
      );

      return {
        invitationId: inserted.rows[0].id,
        token,
        expiresAt: inserted.rows[0].expires_at.toISOString(),
      };
    });
  }

  /**
   * Acepta invitación, crea o reutiliza identidad y asigna la membresía
   * dentro de una transacción. La contraseña nunca se guarda en claro.
   */
  async acceptInvitation(
    token: string,
    fullName: string,
    password: string,
  ): Promise<{ userId: string; tenantId: string; role: string } | null> {
    if (!token || token.length > 128 || fullName.trim().length < 2 ||
        fullName.trim().length > 160) return null;
    const passwordHash = await this.crypto.hashPassword(password);
    const tokenHash = this.crypto.hashSessionToken(token);

    return this.database.withTransaction(async (client) => {
      const found = await client.query<{
        id: string;
        tenant_id: string;
        email: string | null;
        phone_e164: string | null;
        role: string;
      }>(
        `SELECT id, tenant_id, email, phone_e164, role
         FROM tenant_invitations
         WHERE token_hash = $1
           AND accepted_at IS NULL
           AND revoked_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [tokenHash],
      );
      const invitation = found.rows[0];
      if (!invitation) return null;

      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status
         FROM app_users
         WHERE ($1::text IS NOT NULL AND lower(email) = $1)
            OR ($2::text IS NOT NULL AND phone_e164 = $2)
         LIMIT 1
         FOR UPDATE`,
        [invitation.email, invitation.phone_e164],
      );

      let userId: string;
      if (existing.rows[0]) {
        // Nunca permitir que una invitación sobrescriba la contraseña de una
        // cuenta ya activa. Solo se puede completar una identidad precreada
        // con estado invited y sin credenciales previas.
        if (existing.rows[0].status !== 'invited') return null;
        const credentials = await client.query(
          `SELECT user_id FROM user_auth_credentials WHERE user_id = $1`,
          [existing.rows[0].id],
        );
        if (credentials.rowCount !== 0) return null;
        const membership = await client.query(
          `SELECT id FROM tenant_memberships
           WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE`,
          [invitation.tenant_id, existing.rows[0].id],
        );
        if (membership.rowCount !== 0) return null;
        userId = existing.rows[0].id;
        await client.query(
          `UPDATE app_users
           SET full_name = $2, status = 'active', updated_at = now()
           WHERE id = $1`,
          [userId, fullName.trim()],
        );
        await client.query(
          `INSERT INTO user_auth_credentials
             (user_id, password_hash, password_changed_at, password_reset_required)
           VALUES ($1, $2, now(), false)`,
          [userId, passwordHash],
        );
      } else {
        const created = await client.query<{ id: string }>(
          `INSERT INTO app_users (email, phone_e164, full_name, status)
           VALUES ($1, $2, $3, 'active')
           RETURNING id`,
          [invitation.email, invitation.phone_e164, fullName.trim()],
        );
        userId = created.rows[0].id;
        await client.query(
          `INSERT INTO user_auth_credentials
             (user_id, password_hash, password_changed_at, password_reset_required)
           VALUES ($1, $2, now(), false)`,
          [userId, passwordHash],
        );
      }

      await client.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role, status)
         VALUES ($1, $2, $3, 'active')`,
        [invitation.tenant_id, userId, invitation.role],
      );
      await client.query(
        `UPDATE tenant_invitations
         SET accepted_at = now(), accepted_by_user_id = $2
         WHERE id = $1 AND accepted_at IS NULL`,
        [invitation.id, userId],
      );
      // La aceptación ya creó la membresía; ahora fija el contexto del
      // nuevo usuario para que la política de auditoría valide su identidad.
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.tenant_id', $2, true)`,
        [userId, invitation.tenant_id],
      );
      await client.query(
        `INSERT INTO audit_events
           (tenant_id, actor_user_id, action, resource_type, resource_id, details)
         VALUES ($1, $2, 'invitation.accepted', 'tenant_invitation', $3,
                 jsonb_build_object('role', $4))`,
        [invitation.tenant_id, userId, invitation.id, invitation.role],
      );

      return {
        userId,
        tenantId: invitation.tenant_id,
        role: invitation.role,
      };
    });
  }

  async createEnrollmentChallenge(userId: string): Promise<string | null> {
    const eligible = await this.database.query<{ id: string }>(
      `SELECT id FROM app_users
       WHERE id = $1 AND status = 'active' AND second_factor_enabled = false`,
      [userId],
    );
    if (!eligible.rows[0]) return null;
    const token = this.crypto.createSessionToken();
    await this.database.query(
      `INSERT INTO auth_challenges
         (user_id, channel, challenge_hash, expires_at)
       VALUES ($1, 'totp_enrollment', $2, now() + interval '10 minutes')`,
      [userId, this.crypto.hashSessionToken(token)],
    );
    return token;
  }

  async getEnrollmentChallengeUser(token: string): Promise<{ userId: string } | null> {
    if (!token || token.length > 128) return null;
    const result = await this.database.query<{ user_id: string }>(
      `SELECT user_id
       FROM auth_challenges
       WHERE challenge_hash = $1
         AND channel = 'totp_enrollment'
         AND consumed_at IS NULL
         AND expires_at > now()
         AND failed_attempts < 5`,
      [this.crypto.hashSessionToken(token)],
    );
    return result.rows[0] ? { userId: result.rows[0].user_id } : null;
  }

  async recordEnrollmentFailure(token: string): Promise<void> {
    if (!token || token.length > 128) return;
    await this.database.query(
      `UPDATE auth_challenges
       SET failed_attempts = failed_attempts + 1
       WHERE challenge_hash = $1
         AND channel = 'totp_enrollment'
         AND consumed_at IS NULL`,
      [this.crypto.hashSessionToken(token)],
    );
  }

  async consumeEnrollmentChallenge(token: string): Promise<boolean> {
    const result = await this.database.query(
      `UPDATE auth_challenges
       SET consumed_at = now()
       WHERE challenge_hash = $1
         AND channel = 'totp_enrollment'
         AND consumed_at IS NULL
         AND expires_at > now()
       RETURNING id`,
      [this.crypto.hashSessionToken(token)],
    );
    return result.rowCount === 1;
  }

  async isLoginRateLimited(identifierKey: string): Promise<boolean> {
    const hash = this.crypto.hashSessionToken(identifierKey);
    const result = await this.database.query<{ failed_attempts: number }>(
      `SELECT failed_attempts
       FROM auth_login_rate_limits
       WHERE identifier_hash = $1
         AND window_started_at > now() - interval '15 minutes'`,
      [hash],
    );
    return (result.rows[0]?.failed_attempts ?? 0) >= 8;
  }

  async recordFailedLogin(identifierKey: string): Promise<void> {
    const hash = this.crypto.hashSessionToken(identifierKey);
    await this.database.query(
      `INSERT INTO auth_login_rate_limits
         (identifier_hash, window_started_at, failed_attempts, updated_at)
       VALUES ($1, now(), 1, now())
       ON CONFLICT (identifier_hash) DO UPDATE
       SET failed_attempts = CASE
             WHEN auth_login_rate_limits.window_started_at < now() - interval '15 minutes'
               THEN 1
             ELSE auth_login_rate_limits.failed_attempts + 1
           END,
           window_started_at = CASE
             WHEN auth_login_rate_limits.window_started_at < now() - interval '15 minutes'
               THEN now()
             ELSE auth_login_rate_limits.window_started_at
           END,
           updated_at = now()`,
      [hash],
    );
  }

  async clearLoginFailures(identifierKey: string): Promise<void> {
    await this.database.query(
      `DELETE FROM auth_login_rate_limits WHERE identifier_hash = $1`,
      [this.crypto.hashSessionToken(identifierKey)],
    );
  }

  async createLoginChallenge(userId: string): Promise<string | null> {
    const eligible = await this.database.query<{ id: string }>(
      `SELECT id FROM app_users
       WHERE id = $1 AND status = 'active' AND second_factor_enabled = true`,
      [userId],
    );
    if (!eligible.rows[0]) return null;

    const token = this.crypto.createSessionToken();
    await this.database.query(
      `INSERT INTO auth_challenges
         (user_id, channel, challenge_hash, expires_at)
       VALUES ($1, 'login_mfa', $2, now() + interval '5 minutes')`,
      [userId, this.crypto.hashSessionToken(token)],
    );
    return token;
  }

  async consumeLoginChallenge(
    token: string,
    suppliedCode: string,
  ): Promise<{ userId: string } | null> {
    if (!token || token.length > 128 || !suppliedCode || suppliedCode.length > 128) {
      return null;
    }
    const tokenHash = this.crypto.hashSessionToken(token);

    return this.database.withTransaction(async (client) => {
      const found = await client.query<{ id: string; user_id: string; failed_attempts: number }>(
        `SELECT id, user_id, failed_attempts
         FROM auth_challenges
         WHERE challenge_hash = $1
           AND channel = 'login_mfa'
           AND consumed_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [tokenHash],
      );
      const challenge = found.rows[0];
      if (!challenge || challenge.failed_attempts >= 5) return null;

      const valid = await this.verifySecondFactor(challenge.user_id, suppliedCode);
      if (!valid) {
        await client.query(
          `UPDATE auth_challenges
           SET failed_attempts = failed_attempts + 1
           WHERE id = $1`,
          [challenge.id],
        );
        return null;
      }

      const consumed = await client.query(
        `UPDATE auth_challenges
         SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL
         RETURNING id`,
        [challenge.id],
      );
      return consumed.rowCount === 1 ? { userId: challenge.user_id } : null;
    });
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
