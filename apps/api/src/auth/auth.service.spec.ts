import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';

const userRecord = (passwordHash: string, roles = ['STUDENT']) => ({
  id: 'user-1', email: 'student@example.edu', passwordHash,
  profile: { name: 'Student' }, roles: roles.map(role => ({ role })),
});

describe('AuthService', () => {
  let prisma: any;
  let service: AuthService;
  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn(), create: jest.fn() } };
    service = new AuthService(prisma, new JwtService({ secret: 'unit-test-secret-that-is-long-enough-123' }));
  });

  it('registers with a salted password hash and attendee-only student role', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data, select }: any) => {
      expect(data.passwordHash).not.toBe('CorrectHorse9!');
      expect(data.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(data.roles.create.role).toBe('STUDENT');
      expect(data.email).toBe('student@example.edu');
      return { id: 'u1', email: data.email, profile: { name: 'Student' }, roles: [{ role: 'STUDENT' }] };
    });
    const result = await service.register({ email: ' Student@Example.edu ', name: ' Student ', password: 'CorrectHorse9!' });
    expect(result.accessToken).toBeTruthy();
    expect(result.user.roles).toEqual(['STUDENT']);
    await expect(new JwtService({ secret: 'unit-test-secret-that-is-long-enough-123' }).verifyAsync(result.accessToken)).resolves.toMatchObject({ sub: 'u1' });
  });

  it('rejects duplicate email registration', async () => {
    prisma.user.findUnique.mockResolvedValue(userRecord('hash'));
    await expect(service.register({ email: 'student@example.edu', name: 'Student', password: 'CorrectHorse9!' })).rejects.toMatchObject({ status: 409 });
  });

  it('authenticates valid passwords and rejects invalid credentials', async () => {
    const bcrypt = await import('bcryptjs');
    const hash = await bcrypt.hash('CorrectHorse9!', 4);
    prisma.user.findUnique.mockResolvedValue(userRecord(hash));
    await expect(service.login({ email: 'student@example.edu', password: 'CorrectHorse9!' })).resolves.toMatchObject({ user: { roles: ['STUDENT'] } });
    await expect(service.login({ email: 'student@example.edu', password: 'wrong-pass' })).rejects.toMatchObject({ status: 401 });
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.login({ email: 'absent@example.edu', password: 'wrong-pass' })).rejects.toMatchObject({ status: 401 });
  });

  it('rejects expired and missing bearer tokens', async () => {
    const jwt = new JwtService({ secret: 'unit-test-secret-that-is-long-enough-123' });
    const guard = new AuthGuard(jwt);
    const expired = await jwt.signAsync({ sub: 'u1' }, { expiresIn: -1 });
    const context = (authorization?: string): any => ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) });
    await expect(guard.canActivate(context(`Bearer ${expired}`))).rejects.toMatchObject({ status: 401 });
    await expect(guard.canActivate(context())).rejects.toMatchObject({ status: 401 });
  });
});

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const guard = new RolesGuard(reflector as any);
  const context = (roles: string[]): any => ({
    getHandler: () => ({}), getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  });
  it('denies students access to administrator routes', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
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
