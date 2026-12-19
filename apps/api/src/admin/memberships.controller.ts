import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { InstitutionAdminService } from './institution-admin.service';
import { CreateMembershipDto } from './dto/create-membership.dto';
import { ListMembershipsQueryDto } from './dto/list-memberships.query.dto';
import { MembershipDecisionDto, MembershipRejectionDto, MembershipRevocationDto } from './dto/membership-decision.dto';

@Controller('admin/memberships')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class MembershipsController {
  constructor(private readonly memberships: InstitutionAdminService) {}

  @Get()
  list(@Query() query: ListMembershipsQueryDto) {
    return this.memberships.listMemberships(query);
  }

  @Post()
  create(@Body() dto: CreateMembershipDto, @CurrentUser() actor: { sub: string }) {
    return this.memberships.createMembership(dto, actor.sub);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.memberships.membershipDetail(id);
  }

  @Patch(':id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MembershipDecisionDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.memberships.approveMembership(id, dto, actor.sub);
  }

  @Patch(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MembershipRejectionDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.memberships.rejectMembership(id, dto, actor.sub);
  }

  @Patch(':id/suspend')
  suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MembershipRevocationDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.memberships.revokeMembership(id, dto, actor.sub, 'SUSPEND');
  }

  @Patch(':id/deactivate')
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MembershipRevocationDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.memberships.revokeMembership(id, dto, actor.sub, 'DEACTIVATE');
  }
}
