import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { rateLimitPerMinute } from './config/security-env';
import { AuthModule } from './auth/auth.module';
import { CsrfGuard } from './auth/csrf.guard';
import { EventsModule } from './events/events.module';
import { AdminModule } from './admin/admin.module';
import { OrganizerModule } from './organizer/organizer.module';
import { StudentsModule } from './students/students.module';
import { StorageModule } from './storage/storage.module';
import { PrismaModule } from './prisma/prisma.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: rateLimitPerMinute() }]),
    PrismaModule,
    StorageModule,
    AuthModule,
    EventsModule,
    AdminModule,
    OrganizerModule,
    StudentsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Global request budget (per-route stricter limits live on the auth routes).
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Global CSRF defence for cookie-authenticated, state-changing requests.
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
