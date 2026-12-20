import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { resolveJwtSecret } from '../config/jwt-secret';
import { SESSION_TTL_SECONDS } from './auth.constants';
import { AccountService } from './account.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLockout } from './login-lockout';
import { AccessController } from './access.controller';
import { AuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { EmailVerificationService } from './email-verification.service';

@Module({
  imports: [
    // Resolved when the module is instantiated (application start-up), so a missing or weak secret stops the boot.
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: resolveJwtSecret(),
        signOptions: { algorithm: 'HS256', expiresIn: SESSION_TTL_SECONDS },
      }),
    }),
  ],
  controllers: [AuthController, AccessController],
  providers: [
    AuthService,
    AccountService,
    EmailVerificationService,
    AuthGuard,
    RolesGuard,
    { provide: LoginLockout, useFactory: () => new LoginLockout() },
  ],
  exports: [JwtModule, AuthGuard, RolesGuard, AuthService, AccountService],
})
export class AuthModule {}
