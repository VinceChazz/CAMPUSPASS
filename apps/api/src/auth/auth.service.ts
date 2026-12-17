import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { isUniqueConstraintError } from '../prisma/prisma-errors';
import { LoginLockout } from './login-lockout';

export const EMAIL_TAKEN_MESSAGE = 'An account with this email already exists';
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  roles: string[];
}

export interface AuthSession {
  accessToken: string;
  user: AuthUser;
}

interface AccountRecord {
  id: string;
  email: string;
  updatedAt: Date;
  profile: { name: string } | null;
  roles: Array<{ role: string }>;
}

let dummyHashPromise: Promise<string> | null = null;
/** Hash compared on unknown emails so response timing does not reveal which accounts exist. */
function dummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash('timing-equaliser-not-a-real-password', 12);
  return dummyHashPromise;
}

export function toAuthUser(account: AccountRecord): AuthUser {
  return {
    id: account.id,
    email: account.email,
    name: account.profile?.name,
    roles: account.roles.map((row) => row.role),
  };
}

/**
 * Registration, login and session issuance. Tokens carry only `sub` (user id)
 * and `sv` (session version = the user's updatedAt in ms). Roles are never
 * trusted from the token; AuthGuard reloads them and rejects tokens whose `sv`
 * no longer matches (see AccountService.revokeSessions).
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly lockout: LoginLockout = new LoginLockout(),
  ) {}

  async register(input: { email: string; name: string; password: string }): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException(EMAIL_TAKEN_MESSAGE);

    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          roles: { create: { role: 'STUDENT' } },
          profile: { create: { name: input.name.trim() } },
        },
        select: {
          id: true,
          email: true,
          updatedAt: true,
          profile: { select: { name: true } },
          roles: { select: { role: true } },
        },
      });
      return this.issueSession(user);
    } catch (error) {
      // Two concurrent registrations can both pass the pre-check; the loser hits the unique index.
      if (isUniqueConstraintError(error)) throw new ConflictException(EMAIL_TAKEN_MESSAGE);
      throw error;
    }
  }

  async login(input: { email: string; password: string }): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    // Checked before any password work, so a locked account reveals nothing about the password.
    this.lockout.assertNotLocked(email);

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { profile: true, roles: true },
    });
    const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? (await dummyHash()));
    if (!user || !passwordMatches) {
      this.lockout.recordFailure(email);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }
    this.lockout.reset(email);
    if (user.roles.length === 0) throw new ForbiddenException('This account is disabled');
    return this.issueSession(user);
  }

  /** Current account for an already-authenticated request (used by GET /auth/me). */
  async currentUser(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        updatedAt: true,
        profile: { select: { name: true } },
        roles: { select: { role: true } },
      },
    });
    if (!user || user.roles.length === 0) throw new UnauthorizedException('Account is unavailable');
    return toAuthUser(user);
  }

  private async issueSession(user: AccountRecord): Promise<AuthSession> {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, sv: user.updatedAt.getTime() },
      { algorithm: 'HS256' },
    );
    return { accessToken, user: toAuthUser(user) };
  }
}
