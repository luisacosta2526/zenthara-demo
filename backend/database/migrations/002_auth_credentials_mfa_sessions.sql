-- ZENTHARA | Migración 002: credenciales, MFA y sesiones
-- BORRADOR NO EJECUTADO. Requiere revisión de seguridad y pruebas en PostgreSQL.
-- Los secretos TOTP deben cifrarse en la aplicación con una clave externa a la BD.
-- Nunca guardar contraseñas, tokens de sesión ni códigos de recuperación en claro.

BEGIN;

CREATE TABLE IF NOT EXISTS user_auth_credentials (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE RESTRICT,
  password_hash text NOT NULL,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  password_reset_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_mfa_factors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  factor_type text NOT NULL CHECK (factor_type IN ('totp', 'passkey')),
  label text NOT NULL,
  secret_ciphertext text,
  secret_key_version text,
  credential_public_data jsonb,
  enabled_at timestamptz,
  last_used_at timestamptz,
  last_totp_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (factor_type = 'totp' AND secret_ciphertext IS NOT NULL AND secret_key_version IS NOT NULL)
    OR
    (factor_type = 'passkey' AND credential_public_data IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_mfa_user_enabled
  ON user_mfa_factors(user_id, enabled_at);

CREATE TABLE IF NOT EXISTS user_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_unused
  ON user_recovery_codes(user_id, created_at)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  session_token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent_summary text,
  ip_prefix inet
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON user_sessions(user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES app_users(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('sms', 'totp_enrollment', 'password_reset')),
  destination_hash text,
  challenge_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_expiry
  ON auth_challenges(expires_at)
  WHERE consumed_at IS NULL;

-- last_totp_step permite rechazar la reutilización de un código TOTP válido.
-- Las tablas de autenticación no se exponen directamente al navegador.
-- El backend usará un rol SQL de runtime con privilegios mínimos; nunca el rol
-- propietario de migraciones. La política RLS se completará antes de producción.

COMMIT;
