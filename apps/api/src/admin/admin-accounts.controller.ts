import {
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AccountService } from '../auth/account.service';

@Controller('admin/accounts')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminAccountsController {
  constructor(private readonly accounts: AccountService) {}

  @Post(':id/organizer')
  async grantOrganizer(@Param('id', ParseUUIDPipe) id: string): Promise<{ organizer: true }> {
    await this.accounts.grantOrganizer(id);
    return { organizer: true };
  }

  @Delete(':id/organizer')
  @HttpCode(204)
  async revokeOrganizer(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.accounts.revokeOrganizer(id);
  }
}
