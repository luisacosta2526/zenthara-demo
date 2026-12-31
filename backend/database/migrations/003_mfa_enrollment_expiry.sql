-- ZENTHARA | Migración 003: caducidad del enrolamiento MFA
-- Borrador pendiente de ejecutar y validar en PostgreSQL.
BEGIN;

ALTER TABLE user_mfa_factors
  ADD COLUMN IF NOT EXISTS enrollment_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_mfa_pending_enrollment
  ON user_mfa_factors(user_id, enrollment_expires_at)
  WHERE enabled_at IS NULL AND factor_type = 'totp';

COMMIT;
