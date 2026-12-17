import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AccessController } from './access.controller';
import { AuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { PrismaService } from '../prisma.service';
const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'development-only-secret-change-me');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be configured with at least 32 characters');

@Module({
  imports: [JwtModule.register({ secret: jwtSecret, signOptions: { expiresIn: '12h' } })],
  controllers: [AuthController, AccessController],
  providers: [AuthService, PrismaService, AuthGuard, RolesGuard],
  exports: [JwtModule, AuthGuard, RolesGuard],
})
export class AuthModule {}
