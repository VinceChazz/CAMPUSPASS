import { GLOBAL_MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { StudentsModule } from '../students/students.module';
import { PrismaService } from '../prisma.service';
import { PrismaModule } from './prisma.module';
import { AdminEventsService } from '../admin/admin-events.service';

describe('PrismaModule (single shared client)', () => {
  beforeAll(() => {
    process.env.DATABASE_URL ||= 'postgresql://user:pass@127.0.0.1:5999/unused?schema=public';
  });

  it('is a global module that is the only place PrismaService is provided', () => {
    expect(Reflect.getMetadata(GLOBAL_MODULE_METADATA, PrismaModule)).toBe(true);
    expect(Reflect.getMetadata('providers', PrismaModule)).toContain(PrismaService);
    for (const feature of [AuthModule, AdminModule, EventsModule, StudentsModule, AppModule]) {
      const providers: unknown[] = Reflect.getMetadata('providers', feature) ?? [];
      expect(providers).not.toContain(PrismaService);
    }
  });

  it('resolves one PrismaService instance for every feature module', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    try {
      const shared = moduleRef.get(PrismaService, { strict: false });
      const adminService = moduleRef.get(AdminEventsService, { strict: false });
      expect(shared).toBeDefined();
      expect(moduleRef.get(PrismaService, { strict: false })).toBe(shared);
      expect((adminService as any).prisma).toBe(shared);
    } finally {
      await moduleRef.close();
    }
  });
});
