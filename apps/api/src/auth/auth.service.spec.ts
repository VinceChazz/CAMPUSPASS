import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService, EMAIL_TAKEN_MESSAGE } from './auth.service';
import { RolesGuard } from './roles.guard';

const SECRET = 'unit-test-secret-that-is-long-enough-123';
const UPDATED_AT = new Date('2026-12-01T10:00:00.123Z');

const accountRecord = (passwordHash: string, roles = ['STUDENT']) => ({
  id: 'user-1',
  email: 'student@example.edu',
  passwordHash,
  updatedAt: UPDATED_AT,
  profile: { name: 'Student' },
  roles: roles.map((role) => ({ role })),
});

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`email`)', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['email'] },
  });
}

describe('AuthService', () => {
  let prisma: any;
  let jwt: JwtService;
  let service: AuthService;

  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn(), create: jest.fn() } };
    jwt = new JwtService({ secret: SECRET, signOptions: { algorithm: 'HS256' } });
    service = new AuthService(prisma, jwt);
  });

  describe('registration', () => {
    it('creates a salted STUDENT account and returns a session bound to its session version', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(async ({ data }: any) => {
        expect(data.passwordHash).toMatch(/^\$2[aby]\$/);
        expect(data.email).toBe('student@example.edu');
        expect(data.roles.create.role).toBe('STUDENT');
        return { id: 'u1', email: data.email, updatedAt: UPDATED_AT, profile: { name: 'Student' }, roles: [{ role: 'STUDENT' }] };
      });

      const result = await service.register({ email: ' Student@Example.edu ', name: ' Student ', password: 'CorrectHorse9!' });

      expect(result.user).toEqual({ id: 'u1', email: 'student@example.edu', name: 'Student', roles: ['STUDENT'] });
      await expect(jwt.verifyAsync(result.accessToken, { algorithms: ['HS256'] })).resolves.toMatchObject({
        sub: 'u1',
        sv: UPDATED_AT.getTime(),
      });
    });

    it('ignores self-requested elevated roles and always creates a STUDENT account', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(async ({ data }: any) => {
        expect(data.roles).toEqual({ create: { role: 'STUDENT' } });
        return {
          id: 'u1',
          email: data.email,
          updatedAt: UPDATED_AT,
          profile: { name: 'Student' },
          roles: [{ role: 'STUDENT' }],
        };
      });

      await expect(service.register({
        email: 'student@example.edu',
        name: 'Student',
        password: 'CorrectHorse9!',
        roles: ['ORGANIZER', 'ADMIN'],
      } as any)).resolves.toMatchObject({ user: { roles: ['STUDENT'] } });
    });

    it('rejects an email that already exists (pre-check) with 409', async () => {
      prisma.user.findUnique.mockResolvedValue(accountRecord('hash'));
      await expect(
        service.register({ email: 'student@example.edu', name: 'Student', password: 'CorrectHorse9!' }),
      ).rejects.toMatchObject({ status: 409, message: EMAIL_TAKEN_MESSAGE });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('translates a concurrent unique-constraint race into the same 409 without leaking database details', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(p2002());

      const error = await service
        .register({ email: 'student@example.edu', name: 'Student', password: 'CorrectHorse9!' })
        .catch((caught) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getStatus()).toBe(409);
      expect(error.message).toBe(EMAIL_TAKEN_MESSAGE);
      expect(JSON.stringify(error.getResponse())).not.toMatch(/Prisma|P2002|constraint|email`/);
    });

    it('does not swallow unrelated database errors', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(new Error('connection reset'));
      await expect(
        service.register({ email: 'x@example.edu', name: 'Student', password: 'CorrectHorse9!' }),
      ).rejects.toThrow('connection reset');
    });
  });

  describe('login', () => {
    it('authenticates valid credentials and rejects invalid ones with the same message', async () => {
      const hash = await bcrypt.hash('CorrectHorse9!', 4);
      prisma.user.findUnique.mockResolvedValue(accountRecord(hash));
      await expect(service.login({ email: 'student@example.edu', password: 'CorrectHorse9!' })).resolves.toMatchObject({
        user: { roles: ['STUDENT'] },
      });

      const wrongPassword = await service.login({ email: 'student@example.edu', password: 'wrong-pass' }).catch((e) => e);
      prisma.user.findUnique.mockResolvedValue(null);
      const unknownEmail = await service.login({ email: 'absent@example.edu', password: 'wrong-pass' }).catch((e) => e);

      expect(wrongPassword).toBeInstanceOf(UnauthorizedException);
      expect(unknownEmail).toBeInstanceOf(UnauthorizedException);
      expect(unknownEmail.message).toBe(wrongPassword.message);
    });

    it('still runs a bcrypt comparison for unknown emails to avoid a timing oracle', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const compare = jest.spyOn(bcrypt, 'compare');
      await expect(service.login({ email: 'absent@example.edu', password: 'whatever-123' })).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(compare).toHaveBeenCalledTimes(1);
      compare.mockRestore();
    });

    it('locks the account after repeated failures, even when the correct password is then supplied', async () => {
    const hash = await bcrypt.hash('CorrectHorse9!', 4);
    prisma.user.findUnique.mockResolvedValue(accountRecord(hash));
    for (let i = 0; i < 10; i += 1) {
      await service.login({ email: 'student@example.edu', password: 'wrong-pass' }).catch(() => undefined);
    }
    const attempts = prisma.user.findUnique.mock.calls.length;
    await expect(service.login({ email: 'STUDENT@example.edu', password: 'CorrectHorse9!' })).rejects.toMatchObject({
      status: 429,
    });
    expect(prisma.user.findUnique.mock.calls.length).toBe(attempts);
  });

  it('refuses a deactivated account (no roles) even with the right password', async () => {
      const hash = await bcrypt.hash('CorrectHorse9!', 4);
      prisma.user.findUnique.mockResolvedValue(accountRecord(hash, []));
      await expect(service.login({ email: 'student@example.edu', password: 'CorrectHorse9!' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('currentUser', () => {
    it('returns the account with fresh roles and rejects disabled accounts', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(accountRecord('h', ['ADMIN']));
      await expect(service.currentUser('user-1')).resolves.toEqual({
        id: 'user-1',
        email: 'student@example.edu',
        name: 'Student',
        roles: ['ADMIN'],
      });
      prisma.user.findUnique.mockResolvedValueOnce(accountRecord('h', []));
      await expect(service.currentUser('user-1')).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const guard = new RolesGuard(reflector as any);
  const context = (roles: string[]): any => ({
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  });

  it('denies students access to administrator routes', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(() => guard.canActivate(context(['STUDENT']))).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('does not allow organizers or students to access administrator routes', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(() => guard.canActivate(context(['ORGANIZER']))).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => guard.canActivate(context(['STUDENT']))).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('permits an administrator to access administrator routes', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(guard.canActivate(context(['ADMIN']))).toBe(true);
  });

  it('permits staff-only access for staff but not students', () => {
    reflector.getAllAndOverride.mockReturnValue(['STAFF', 'ADMIN']);
    expect(guard.canActivate(context(['STAFF']))).toBe(true);
    expect(() => guard.canActivate(context(['STUDENT']))).toThrow(expect.objectContaining({ status: 403 }));
  });
});
