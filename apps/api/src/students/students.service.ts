import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { UpdateStudentDto } from './dto/update-student.dto';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Authenticated student's own profile plus booking/ticket history (Phase 3 fills these). */
  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        createdAt: true,
        profile: { select: { name: true, phone: true } },
        roles: { select: { role: true } },
      },
    });
    if (!user) throw new NotFoundException('Account not found');

    const [bookings, tickets] = await Promise.all([
      this.prisma.booking.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          reference: true,
          status: true,
          subtotal: true,
          fees: true,
          createdAt: true,
          confirmedAt: true,
          event: {
            select: {
              id: true,
              title: true,
              posterUrl: true,
              status: true,
              schedules: { select: { startsAt: true }, orderBy: { startsAt: 'asc' as const }, take: 1 },
            },
          },
        },
      }),
      this.prisma.ticket.findMany({
        where: { booking: { userId } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          ticketNumber: true,
          status: true,
          usedAt: true,
          createdAt: true,
          event: { select: { id: true, title: true, posterUrl: true } },
          ticketType: { select: { name: true, price: true } },
          booking: { select: { reference: true, status: true } },
        },
      }),
    ]);

    return {
      account: {
        id: user.id,
        email: user.email,
        roles: user.roles.map((row) => row.role),
        createdAt: user.createdAt.toISOString(),
      },
      profile: {
        name: user.profile?.name ?? '',
        phone: user.profile?.phone ?? null,
      },
      bookings: bookings.map((booking) => ({
        id: booking.id,
        reference: booking.reference,
        status: booking.status,
        subtotal: Number(booking.subtotal),
        fees: Number(booking.fees),
        createdAt: booking.createdAt.toISOString(),
        confirmedAt: booking.confirmedAt?.toISOString() ?? null,
        event: {
          id: booking.event.id,
          title: booking.event.title,
          posterUrl: booking.event.posterUrl,
          status: booking.event.status,
          startsAt: booking.event.schedules[0]?.startsAt.toISOString() ?? null,
        },
      })),
      tickets: tickets.map((ticket) => ({
        id: ticket.id,
        ticketNumber: ticket.ticketNumber,
        status: ticket.status,
        usedAt: ticket.usedAt?.toISOString() ?? null,
        createdAt: ticket.createdAt.toISOString(),
        event: ticket.event,
        ticketType: { name: ticket.ticketType.name, price: Number(ticket.ticketType.price) },
        booking: ticket.booking,
      })),
    };
  }

  /** Update only the student's own profile fields (name, phone). */
  async update(userId: string, dto: UpdateStudentDto) {
    if (dto.name === undefined && dto.phone === undefined) {
      throw new BadRequestException('Provide at least one field to update');
    }
    const phone = dto.phone === undefined ? undefined : dto.phone.trim() || null;

    const existing = await this.prisma.userProfile.findUnique({ where: { userId } });
    if (!existing) {
      if (!dto.name) throw new BadRequestException('Profile name is required');
      await this.prisma.userProfile.create({
        data: { userId, name: dto.name.trim(), phone },
      });
    } else {
      await this.prisma.userProfile.update({
        where: { userId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(phone !== undefined && { phone }),
        },
      });
    }
    return this.me(userId);
  }
}
