import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { StudentsService } from './students.service';
import { UpdateStudentDto } from './dto/update-student.dto';

@Controller('students')
@UseGuards(AuthGuard, RolesGuard)
@Roles('STUDENT')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get('me')
  me(@CurrentUser() user: { sub: string }) {
    return this.students.me(user.sub);
  }

  @Patch('me')
  update(@CurrentUser() user: { sub: string }, @Body() dto: UpdateStudentDto) {
    return this.students.update(user.sub, dto);
  }
}
