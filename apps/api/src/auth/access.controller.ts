import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';
@Controller('access')
@UseGuards(AuthGuard, RolesGuard)
export class AccessController {
  @Get('student') @Roles('STUDENT') student() { return { scope: 'student' }; }
  @Get('staff') @Roles('STAFF', 'ADMIN') staff() { return { scope: 'staff' }; }
  @Get('admin') @Roles('ADMIN') admin() { return { scope: 'admin' }; }
}
