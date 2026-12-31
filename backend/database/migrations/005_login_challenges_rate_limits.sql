-- ZENTHARA | Migración 005: desafíos MFA de acceso y límite de intentos
-- Borrador. Requiere PostgreSQL real, revisión de RLS y pruebas de integración.
BEGIN;

ALTER TABLE auth_challenges
  DROP CONSTRAINT IF EXISTS auth_challenges_channel_check;

ALTER TABLE auth_challenges
  ADD CONSTRAINT auth_challenges_channel_check
  CHECK (channel IN ('sms', 'totp_enrollment', 'password_reset', 'login_mfa'));

CREATE TABLE IF NOT EXISTS auth_login_rate_limits (
  identifier_hash text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
