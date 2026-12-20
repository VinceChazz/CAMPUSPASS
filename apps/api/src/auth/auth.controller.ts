import { Body, Controller, Get, Header, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { EmailVerificationService } from './email-verification.service';
import type { Response } from 'express';
import { AccountService } from './account.service';
import { AuthService, AuthSession } from './auth.service';
import { AuthGuard } from './auth.guard';
import { CSRF_COOKIE, SESSION_COOKIE, csrfCookieOptions, sessionCookieOptions } from './auth.constants';
import { CurrentUser } from './current-user.decorator';
import { SkipCsrf } from './csrf.guard';
import { randomBytes } from 'node:crypto';

class RegisterDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  // bcrypt only uses the first 72 bytes; the upper bound prevents hashing very large inputs.
  @IsString() @MinLength(8) @MaxLength(72) password!: string;
}

class EmailVerificationDto {
  @IsString() @MinLength(20) @MaxLength(128) token!: string;
}

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) @MaxLength(72) password!: string;
}

// Per-route budgets (counters are keyed per route, so these do not interfere with each other).
const LOGIN_LIMIT = { default: { limit: 10, ttl: 15 * 60 * 1000 } };
const REGISTER_LIMIT = { default: { limit: 5, ttl: 60 * 60 * 1000 } };

/** Sets the httpOnly session cookie and a readable CSRF cookie for the web client. */
function attachWebSession(res: Response, session: AuthSession): void {
  res.cookie(SESSION_COOKIE, session.accessToken, sessionCookieOptions());
  res.cookie(CSRF_COOKIE, randomBytes(32).toString('hex'), csrfCookieOptions());
}

function clearWebSession(res: Response): void {
  const { maxAge: _session, ...sessionOptions } = sessionCookieOptions();
  const { maxAge: _csrf, ...csrfOptions } = csrfCookieOptions();
  res.clearCookie(SESSION_COOKIE, sessionOptions);
  res.clearCookie(CSRF_COOKIE, csrfOptions);
}

/**
 * Web clients (`/auth/register`, `/auth/login`) receive the session only as an
 * httpOnly cookie and never see the token. Mobile clients use `/auth/mobile/*`,
 * which returns the bearer token for secure device storage.
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly accounts: AccountService,
    private readonly emailVerification: EmailVerificationService,
  ) {}

  @Post('register')
  @Throttle(REGISTER_LIMIT)
  @SkipCsrf()
  @Header('Cache-Control', 'no-store')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.register(dto);
    void this.emailVerification.request(session.user.id).catch(() => undefined);
    attachWebSession(res, session);
    return { user: session.user };
  }

  @Post('login')
  @Throttle(LOGIN_LIMIT)
  @SkipCsrf()
  @Header('Cache-Control', 'no-store')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.login(dto);
    attachWebSession(res, session);
    return { user: session.user };
  }

  @Post('mobile/register')
  @Throttle(REGISTER_LIMIT)
  @SkipCsrf()
  @Header('Cache-Control', 'no-store')
  async mobileRegister(@Body() dto: RegisterDto) {
    const session = await this.auth.register(dto);
    void this.emailVerification.request(session.user.id).catch(() => undefined);
    return session;
  }

  @Post('mobile/login')
  @Throttle(LOGIN_LIMIT)
  @SkipCsrf()
  @Header('Cache-Control', 'no-store')
  @HttpCode(201)
  mobileLogin(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'no-store')
  me(@CurrentUser() user: { sub: string }) {
    return this.auth.currentUser(user.sub).then((account) => ({ user: account }));
  }

  @Get('email-verification/status')
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'no-store')
  emailStatus(@CurrentUser() user: { sub: string }) { return this.emailVerification.status(user.sub); }

  @Post('email-verification/request')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60 * 60 * 1000 } })
  @Header('Cache-Control', 'no-store')
  requestEmailVerification(@CurrentUser() user: { sub: string }) { return this.emailVerification.request(user.sub); }

  @Post('email-verification/confirm')
  @SkipCsrf()
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @Header('Cache-Control', 'no-store')
  confirmEmailVerification(@Body() dto: EmailVerificationDto) { return this.emailVerification.confirm(dto.token); }

  /** Clears this browser's session cookies. Other devices' tokens remain valid until they expire or logout-all is used. */
  @Post('logout')
  @HttpCode(204)
  @SkipCsrf()
  logout(@Res({ passthrough: true }) res: Response): void {
    clearWebSession(res);
  }

  /** Invalidates every session for the account (all web and mobile tokens) and clears this browser's cookies. */
  @Post('logout-all')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  async logoutAll(@CurrentUser() user: { sub: string }, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.accounts.revokeSessions(user.sub);
    clearWebSession(res);
  }
}
