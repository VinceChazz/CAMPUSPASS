import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async register(input: { email: string; name: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('An account with this email already exists');
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.prisma.user.create({
      data: { email, passwordHash, roles: { create: { role: 'ATTENDEE' } }, profile: { create: { name: input.name.trim() } } },
      select: { id: true, email: true, profile: { select: { name: true } }, roles: { select: { role: true } } },
    });
    return this.issueToken(user);
  }

  async login(input: { email: string; password: string }) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() }, include: { profile: true, roles: true } });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
    return this.issueToken({ id: user.id, email: user.email, profile: user.profile, roles: user.roles });
  }

  private issueToken(user: any) {
    const roles = user.roles.map((r: any) => r.role);
    return { accessToken: this.jwt.sign({ sub: user.id, email: user.email, roles }), user: { id: user.id, email: user.email, name: user.profile?.name, roles } };
  }
}
