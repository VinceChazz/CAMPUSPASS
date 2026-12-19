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
import { CreateDepartmentDto } from './dto/create-department.dto';
import { ListDepartmentsQueryDto } from './dto/list-departments.query.dto';
import { ListInstitutionsQueryDto } from './dto/list-institutions.query.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { UpdateInstitutionDto } from './dto/update-institution.dto';

@Controller('admin/institutions')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class InstitutionsController {
  constructor(private readonly institutions: InstitutionAdminService) {}

  @Get()
  list(@Query() query: ListInstitutionsQueryDto) {
    return this.institutions.listInstitutions(query);
  }

  @Get(':institutionId')
  detail(@Param('institutionId', ParseUUIDPipe) institutionId: string) {
    return this.institutions.institutionDetail(institutionId);
  }

  @Patch(':institutionId')
  update(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Body() dto: UpdateInstitutionDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.updateInstitution(institutionId, dto, actor.sub);
  }

  @Patch(':institutionId/activate')
  activate(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.setInstitutionActive(institutionId, true, actor.sub);
  }

  @Patch(':institutionId/deactivate')
  deactivate(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.setInstitutionActive(institutionId, false, actor.sub);
  }

  @Get(':institutionId/departments')
  listDepartments(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Query() query: ListDepartmentsQueryDto,
  ) {
    return this.institutions.listDepartments(institutionId, query.active);
  }

  @Post(':institutionId/departments')
  createDepartment(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Body() dto: CreateDepartmentDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.createDepartment(institutionId, dto, actor.sub);
  }

  @Get(':institutionId/departments/:departmentId')
  departmentDetail(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Param('departmentId', ParseUUIDPipe) departmentId: string,
  ) {
    return this.institutions.departmentDetail(institutionId, departmentId);
  }

  @Patch(':institutionId/departments/:departmentId')
  updateDepartment(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Param('departmentId', ParseUUIDPipe) departmentId: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.updateDepartment(institutionId, departmentId, dto, actor.sub);
  }

  @Patch(':institutionId/departments/:departmentId/activate')
  activateDepartment(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Param('departmentId', ParseUUIDPipe) departmentId: string,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.setDepartmentActive(institutionId, departmentId, true, actor.sub);
  }

  @Patch(':institutionId/departments/:departmentId/deactivate')
  deactivateDepartment(
    @Param('institutionId', ParseUUIDPipe) institutionId: string,
    @Param('departmentId', ParseUUIDPipe) departmentId: string,
    @CurrentUser() actor: { sub: string },
  ) {
    return this.institutions.setDepartmentActive(institutionId, departmentId, false, actor.sub);
  }
}
