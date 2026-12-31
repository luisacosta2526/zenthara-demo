import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  HttpException,
  ServiceUnavailableException,
  ForbiddenException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdentityService } from './identity.service';

const SESSION_COOKIE = 'zenthara_session';
const LOGIN_COOKIE = 'zenthara_login';
const ENROLL_COOKIE = 'zenthara_enroll';

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function cookieOptions(path: string, maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path,
    maxAge,
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly identity: IdentityService) {}

  private assertSameOrigin(request: Request): void {
    const configuredOrigin = process.env.APP_ORIGIN;
    const requestOrigin = request.headers.origin;
    if (!configuredOrigin || requestOrigin !== configuredOrigin) {
      throw new ForbiddenException('Origen no permitido.');
    }
  }

  private loginKey(request: Request, identifier: string): string {
    return `${request.ip ?? 'unknown'}:${identifier.trim().toLowerCase()}`;
  }

  @Post('login')
  @HttpCode(HttpStatus.ACCEPTED)
  async login(
    @Req() request: Request,
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertSameOrigin(request);
    const identifier = typeof body?.identifier === 'string' ? body.identifier : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!identifier || identifier.length > 254 || !password || password.length > 256) {
      throw new UnauthorizedException('No fue posible validar el acceso.');
    }

    const key = this.loginKey(request, identifier);
    if (await this.identity.isLoginRateLimited(key)) {
      throw new HttpException('Intenta nuevamente más tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const verified = await this.identity.verifyPassword(identifier, password);
    if (!verified) {
      await this.identity.recordFailedLogin(key);
      throw new UnauthorizedException('No fue posible validar el acceso.');
    }

    const challenge = await this.identity.createLoginChallenge(verified.userId);
    if (!challenge) {
      // La cuenta aún no tiene MFA. Debe completar el enrolamiento inicial.
      const enrollment = await this.identity.createEnrollmentChallenge(verified.userId);
      if (!enrollment) throw new ForbiddenException('El acceso requiere configuración de seguridad.');
      const setup = await this.identity.beginTotpEnrollment(verified.userId);
      response.cookie(ENROLL_COOKIE, enrollment, cookieOptions('/api/auth', 10 * 60 * 1000));
      await this.identity.clearLoginFailures(key);
      return {
        step: 'configure_second_factor',
        factorId: setup.factorId,
        secret: setup.secret,
        otpauthUri: setup.otpauthUri,
        expiresInSeconds: 600,
      };
    }

    response.cookie(LOGIN_COOKIE, challenge, cookieOptions('/api/auth', 5 * 60 * 1000));
    await this.identity.clearLoginFailures(key);
    return { step: 'verify_second_factor', expiresInSeconds: 300 };
  }

  @Post('mfa/enrollment/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmEnrollment(
    @Req() request: Request,
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertSameOrigin(request);
    const token = readCookie(request, ENROLL_COOKIE);
    const factorId = typeof body?.factorId === 'string' ? body.factorId : '';
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!token || !factorId || !/^\d{6}$/.test(code)) {
      throw new UnauthorizedException('No fue posible completar la verificación.');
    }

    const challenge = await this.identity.getEnrollmentChallengeUser(token);
    if (!challenge) throw new UnauthorizedException('La verificación venció. Inicia nuevamente.');
    const enrolled = await this.identity.confirmTotpEnrollment(
      challenge.userId,
      factorId,
      code,
    );
    if (!enrolled) {
      await this.identity.recordEnrollmentFailure(token);
      throw new UnauthorizedException('Código incorrecto o vencido.');
    }

    const consumed = await this.identity.consumeEnrollmentChallenge(token);
    if (!consumed) throw new UnauthorizedException('La verificación ya no está disponible.');
    const session = await this.identity.issueSession(challenge.userId, request.get('user-agent'), request.ip);
    if (!session) throw new ServiceUnavailableException('No fue posible iniciar la sesión.');

    response.clearCookie(ENROLL_COOKIE, { path: '/api/auth' });
    response.cookie(SESSION_COOKIE, session.token, cookieOptions('/api', 8 * 60 * 60 * 1000));
    return { authenticated: true, expiresAt: session.expiresAt, recoveryCodes: enrolled.recoveryCodes };
  }

  @Post('verify-second-factor')
  @HttpCode(HttpStatus.OK)
  async verifySecondFactor(
    @Req() request: Request,
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertSameOrigin(request);
    const token = readCookie(request, LOGIN_COOKIE);
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!token || !code || code.length > 128) {
      throw new UnauthorizedException('No fue posible validar el segundo factor.');
    }

    const verified = await this.identity.consumeLoginChallenge(token, code);
    if (!verified) throw new UnauthorizedException('Código incorrecto o vencido.');
    const session = await this.identity.issueSession(verified.userId, request.get('user-agent'), request.ip);
    if (!session) throw new ServiceUnavailableException('No fue posible iniciar la sesión.');

    response.clearCookie(LOGIN_COOKIE, { path: '/api/auth' });
    response.cookie(SESSION_COOKIE, session.token, cookieOptions('/api', 8 * 60 * 60 * 1000));
    return { authenticated: true, expiresAt: session.expiresAt };
  }

  @Get('me')
  async me(@Req() request: Request) {
    const token = readCookie(request, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException('Sesión no válida.');
    const session = await this.identity.validateSession(token);
    if (!session) throw new UnauthorizedException('Sesión vencida o revocada.');
    return { authenticated: true, userId: session.userId };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertSameOrigin(request);
    const token = readCookie(request, SESSION_COOKIE);
    if (token) await this.identity.revokeSession(token);
    response.clearCookie(SESSION_COOKIE, { path: '/api' });
    response.clearCookie(LOGIN_COOKIE, { path: '/api/auth' });
    response.clearCookie(ENROLL_COOKIE, { path: '/api/auth' });
    return { authenticated: false };
  }
}
