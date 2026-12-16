import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { EventsModule } from './events/events.module';
import { AdminModule } from './admin/admin.module';
import { StudentsModule } from './students/students.module';
import { StorageModule } from './storage/storage.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    StorageModule,
    AuthModule,
    EventsModule,
    AdminModule,
    StudentsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
