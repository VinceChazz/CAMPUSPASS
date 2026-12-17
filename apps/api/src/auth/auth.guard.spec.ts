import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from './auth.guard';
import { SESSION_COOKIE } from './auth.constants';
import { AccountService } from './account.service';

const SECRET = 'unit-test-secret-that-is-long-enough-123';
const UPDATED_AT = new Date('2026-12-01T10:00:00.000Z');

function makeContext(request: Record<string, unknown>): any {
  return { switchToHttp: () => ({ getRequest: () => request }) };
}

describe('AuthGuard', () => {
  let prisma: any;
  let jwt: JwtService;
  let guard: AuthGuard;
  let account: { updatedAt: Date; roles: string[] };

  beforeEach(() => {
    account = { updatedAt: UPDATED_AT, roles: ['STUDENT'] };
    prisma = {
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user-1',
          email: 'student@example.edu',
          updatedAt: account.updatedAt,
          roles: account.roles.map((role) => ({ role })),
        })),
      },
    };
    jwt = new JwtService({ secret: SECRET });
    guard = new AuthGuard(jwt, prisma);
  });

  const tokenFor = (sv = UPDATED_AT.getTime()) =>
    jwt.signAsync({ sub: 'user-1', sv }, { algorithm: 'HS256' });

  it('authenticates a Bearer token (mobile) and attaches fresh roles from the database', async () => {
    const request: any = { headers: { authorization: `Bearer ${await tokenFor()}` } };
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request.user).toEqual({ sub: 'user-1', email: 'student@example.edu', roles: ['STUDENT'] });
    expect(request.authSource).toBe('bearer');
  });

  it('authenticates the httpOnly session cookie (web) when no Authorization header is sent', async () => {
    const request: any = { headers: {}, cookies: { [SESSION_COOKIE]: await tokenFor() } };
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request.authSource).toBe('cookie');
  });

  it('rejects a malformed Authorization header instead of falling back to the cookie', async () => {
    const request: any = {
      headers: { authorization: 'Basic abc' },
      cookies: { [SESSION_COOKIE]: await tokenFor() },
    };
    await expect(guard.canActivate(makeContext(request))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects requests with neither a bearer token nor a session cookie', async () => {
    await expect(guard.canActivate(makeContext({ headers: {}, cookies: {} }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects tokens signed with another key or a different algorithm', async () => {
    const forged = await new JwtService({ secret: 'attacker-controlled-secret-0123456789ab' }).signAsync({
      sub: 'user-1',
      sv: UPDATED_AT.getTime(),
    });
    const hs512 = await new JwtService({ secret: SECRET }).signAsync(
      { sub: 'user-1', sv: UPDATED_AT.getTime() },
      { algorithm: 'HS512' },
    );
    for (const token of [forged, hs512, 'not-a-jwt']) {
      await expect(
        guard.canActivate(makeContext({ headers: { authorization: `Bearer ${token}` } })),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('rejects a token issued before the account was changed (revoked session)', async () => {
    const oldToken = await tokenFor(UPDATED_AT.getTime());
    account.updatedAt = new Date(UPDATED_AT.getTime() + 1000); // e.g. role change or logout-all
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${oldToken}` } })),
    ).rejects.toMatchObject({ message: 'Session has been revoked' });
  });

  it('rejects tokens for accounts that no longer have any role (deactivated)', async () => {
    account.roles = [];
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${await tokenFor()}` } })),
    ).rejects.toMatchObject({ message: 'Account is disabled' });
  });

  it('rejects tokens whose account has been deleted', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${await tokenFor()}` } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('uses roles from the database, so a demoted admin loses access on the next request', async () => {
    const token = await tokenFor();
    account.roles = ['ADMIN'];
    const admin: any = { headers: { authorization: `Bearer ${token}` } };
    await guard.canActivate(makeContext(admin));
    expect(admin.user.roles).toEqual(['ADMIN']);

    account.roles = ['STUDENT'];
    const demoted: any = { headers: { authorization: `Bearer ${token}` } };
    await guard.canActivate(makeContext(demoted));
    expect(demoted.user.roles).toEqual(['STUDENT']);
  });

  it('is invalidated by AccountService.setRoles (integration with the session version bump)', async () => {
    const token = await tokenFor();
    let stored = new Date(UPDATED_AT);
    const tx = {
      user: {
        findUnique: jest.fn(async () => ({ updatedAt: stored })),
        update: jest.fn(async ({ data }: any) => {
          stored = data.updatedAt;
          return {};
        }),
      },
      userRole: { deleteMany: jest.fn(), createMany: jest.fn() },
    };
    const accounts = new AccountService({ $transaction: (fn: any) => fn(tx) } as any);
    await accounts.setRoles('user-1', []);

    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'student@example.edu',
      updatedAt: stored,
      roles: [],
    });
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${token}` } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
