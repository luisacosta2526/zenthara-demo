const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

const { AuthCryptoService } = require('../dist/authorization/auth-crypto.service.js');
const cryptoService = new AuthCryptoService();

test('passwords are hashed and verified without storing the original', async () => {
  const password = 'Clave-de-prueba-2026!';
  const hash = await cryptoService.hashPassword(password);
  assert.notEqual(hash, password);
  assert.equal(await cryptoService.verifyPassword(hash, password), true);
  assert.equal(await cryptoService.verifyPassword(hash, 'otra-clave'), false);
});

test('TOTP secrets are encrypted and decrypted with authenticated encryption', () => {
  const secret = cryptoService.createTotpSecret();
  const encrypted = cryptoService.encryptTotpSecret(secret);
  assert.notEqual(encrypted, secret);
  assert.equal(cryptoService.decryptTotpSecret(encrypted), secret);
  assert.throws(() => cryptoService.decryptTotpSecret('dato.alterado.invalido'));
});

test('recovery codes are random, normalized and stored as hashes', () => {
  const codes = cryptoService.createRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.equal(
    cryptoService.hashRecoveryCode(codes[0]),
    cryptoService.hashRecoveryCode(codes[0].toLowerCase()),
  );
  assert.notEqual(cryptoService.hashRecoveryCode(codes[0]), codes[0]);
});

test('session tokens are random and only their hashes should be persisted', () => {
  const token = cryptoService.createSessionToken();
  assert.equal(token.length > 30, true);
  assert.notEqual(cryptoService.hashSessionToken(token), token);
  assert.notEqual(token, cryptoService.createSessionToken());
});

test('TOTP rejects malformed codes', () => {
  assert.equal(cryptoService.verifyTotp('INVALID', '12ab56'), null);
  assert.equal(cryptoService.verifyTotp('INVALID', '12345'), null);
});

test('TOTP matches the published RFC 6238 SHA-1 test vector', () => {
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  // RFC vector at Unix time 59 seconds: 6-digit SHA-1 code 287082.
  assert.equal(cryptoService.verifyTotp(rfcSecret, '287082', 59000), 1);
});
