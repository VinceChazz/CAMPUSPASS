import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma.service';
import { SESSION_COOKIE } from './auth.constants';

export type AuthSource = 'bearer' | 'cookie';

/**
 * Authenticates a request from either an `Authorization: Bearer` token (mobile
 * clients) or the httpOnly session cookie (web). Every request reloads the
 * account: roles come from the database, and tokens are rejected once the
 * account's session version has changed or the account has no roles left.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const { token, source } = extractToken(request);

    let claims: { sub?: unknown; sv?: unknown };
    try {
      claims = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }
    if (typeof claims.sub !== 'string') throw new UnauthorizedException('Invalid or expired session');

    const account = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true,
        email: true,
        updatedAt: true,
        roles: { select: { role: true } },
      },
    });
    if (!account) throw new UnauthorizedException('Invalid or expired session');
    if (claims.sv !== account.updatedAt.getTime()) throw new UnauthorizedException('Session has been revoked');
    const roles = account.roles.map((row) => row.role);
    if (roles.length === 0) throw new UnauthorizedException('Account is disabled');

    request.user = { sub: account.id, email: account.email, roles };
    request.authSource = source;
    return true;
  }
}

function extractToken(request: {
  headers: Record<string, string | undefined>;
  cookies?: Record<string, string | undefined>;
}): { token: string; source: AuthSource } {
  const header = request.headers.authorization;
  if (header !== undefined) {
    const [scheme, token] = header.split(' ');
    // A malformed Authorization header is rejected outright; it never falls back to the cookie.
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Bearer token required');
    return { token, source: 'bearer' };
  }
  const cookie = request.cookies?.[SESSION_COOKIE];
  if (cookie) return { token: cookie, source: 'cookie' };
  throw new UnauthorizedException('Authentication required');
}
