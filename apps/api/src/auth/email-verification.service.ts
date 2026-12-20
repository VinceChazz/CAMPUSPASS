import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import nodemailer from 'nodemailer';
@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);
  constructor(private readonly prisma: PrismaService) {}
  async status(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true } });
    return { verified: Boolean(user?.emailVerifiedAt), verifiedAt: user?.emailVerifiedAt ?? null };
  }
  async request(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerifiedAt: true } });
    if (!user) throw new BadRequestException('Account unavailable');
    if (user.emailVerifiedAt) return { accepted: true, message: 'Email address is already verified.' };
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.prisma.$transaction(async tx => {
      const t = tx as any;
      await t.emailVerificationToken.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } });
      await t.emailVerificationToken.create({ data: { userId, tokenHash, expiresAt: new Date(Date.now() + 24 * 60 * 60_000) } });
    });
    const host = process.env.EMAIL_HOST; const from = process.env.EMAIL_FROM; const webUrl = process.env.WEB_URL;
    if (!host || !from || !webUrl) return { accepted: true, delivery: 'not_configured', message: 'Email delivery is not configured. Contact an administrator.' };
    try {
      const port = Number(process.env.EMAIL_PORT || 587);
      const transporter = nodemailer.createTransport({ host, port, secure: port === 465, auth: process.env.EMAIL_USER && process.env.EMAIL_PASSWORD ? { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD } : undefined, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000 });
      const link = `${webUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
      await transporter.sendMail({ from, to: user.email, subject: 'Verify your CampusPass email', text: `Confirm your email address using this link (valid for 24 hours): ${link}\n\nEmail verification does not verify student membership.` });
      return { accepted: true, delivery: 'sent', message: 'A verification link was sent to your email address.' };
    } catch {
      this.logger.warn('Email verification delivery failed; account email and token were not logged.');
      throw new ServiceUnavailableException('Email delivery is temporarily unavailable. Try again later.');
    }
  }
  async confirm(token: string) {
    if (!token || token.length > 128) throw new BadRequestException('Verification token is invalid or expired');
    const hash = createHash('sha256').update(token).digest('hex'); const db = this.prisma as any; const now = new Date();
    const row = await db.emailVerificationToken.findUnique({ where: { tokenHash: hash }, select: { id: true, userId: true, expiresAt: true, consumedAt: true } });
    if (!row || row.consumedAt || row.expiresAt <= now) throw new BadRequestException('Verification token is invalid or expired');
    await this.prisma.$transaction(async tx => {
      const t = tx as any;
      const consumed = await t.emailVerificationToken.updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
      if (!consumed.count) throw new BadRequestException('Verification token is invalid or expired');
      await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: now } });
      await tx.auditLog.create({ data: { actorId: row.userId, action: 'EMAIL_VERIFIED', entityType: 'User', entityId: row.userId } });
    });
    return { verified: true, message: 'Email address verified. This does not verify institutional membership.' };
  }
}
