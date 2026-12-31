import { Injectable, InternalServerErrorException } from '@nestjs/common';
import * as argon2 from 'argon2';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  createHash,
  timingSafeEqual,
} from 'node:crypto';

const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const RECOVERY_CODE_COUNT = 10;

@Injectable()
export class AuthCryptoService {
  async hashPassword(password: string): Promise<string> {
    if (password.length < 12 || password.length > 256) {
      throw new Error('La contraseña debe tener entre 12 y 256 caracteres.');
    }
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verifyPassword(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  createTotpSecret(): string {
    return this.toBase32(randomBytes(20));
  }

  encryptTotpSecret(secret: string): string {
    const key = this.getMfaEncryptionKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [iv, tag, encrypted].map((part) => part.toString('base64url')).join('.');
  }

  decryptTotpSecret(payload: string): string {
    const [ivPart, tagPart, encryptedPart] = payload.split('.');
    if (!ivPart || !tagPart || !encryptedPart) {
      throw new Error('Formato de secreto MFA no válido.');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.getMfaEncryptionKey(),
      Buffer.from(ivPart, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Devuelve el contador TOTP aceptado. El servicio de identidad debe
   * actualizar last_totp_step atómicamente para impedir su reutilización.
   */
  verifyTotp(secret: string, code: string, nowMs = Date.now()): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);

    for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
      const expected = this.createTotpCode(secret, step);
      const expectedBuffer = Buffer.from(expected);
      const suppliedBuffer = Buffer.from(code);
      if (
        expectedBuffer.length === suppliedBuffer.length &&
        timingSafeEqual(expectedBuffer, suppliedBuffer)
      ) {
        return step;
      }
    }
    return null;
  }

  createRecoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () =>
      randomBytes(9).toString('base64url').toUpperCase(),
    );
  }

  hashRecoveryCode(code: string): string {
    return createHash('sha256')
      .update(code.trim().toUpperCase(), 'utf8')
      .digest('hex');
  }

  hashSessionToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  createSessionToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private createTotpCode(secret: string, step: number): string {
    const key = this.fromBase32(secret);
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac('sha1', key).update(counter).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
  }

  private toBase32(input: Buffer): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of input) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += alphabet[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
    return output;
  }

  private fromBase32(input: string): Buffer {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const output: number[] = [];
    for (const char of input.toUpperCase().replace(/=+$/g, '')) {
      const index = alphabet.indexOf(char);
      if (index < 0) throw new Error('Secreto TOTP no válido.');
      value = (value << 5) | index;
      bits += 5;
      if (bits >= 8) {
        output.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(output);
  }

  private getMfaEncryptionKey(): Buffer {
    const configured = process.env.MFA_ENCRYPTION_KEY;
    if (!configured) {
      throw new InternalServerErrorException(
        'La clave de cifrado MFA no está configurada.',
      );
    }
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32) {
      throw new InternalServerErrorException(
        'MFA_ENCRYPTION_KEY debe ser una clave base64 de 32 bytes.',
      );
    }
    return key;
  }
}