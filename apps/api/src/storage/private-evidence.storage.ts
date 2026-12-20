import { BadRequestException, Injectable, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);

const configuredMax = Number(process.env.MAX_EVIDENCE_BYTES || 8 * 1024 * 1024);
export const MAX_EVIDENCE_BYTES = Number.isFinite(configuredMax) ? Math.min(10 * 1024 * 1024, Math.max(1024, configuredMax)) : 8 * 1024 * 1024;
const MAX_BYTES = MAX_EVIDENCE_BYTES;
const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
export interface PrivateEvidence { key: string; contentType: string; sizeBytes: number; sha256: string; bytes: Buffer }

/** Private local evidence vault. The directory is deliberately not registered as static assets. */
@Injectable()
export class PrivateEvidenceStorage {
  private readonly root = resolve(process.env.EVIDENCE_DIR || 'private-evidence');

  async put(file: Express.Multer.File): Promise<Omit<PrivateEvidence, 'bytes'>> {
    if (!file?.buffer?.length) throw new BadRequestException('Evidence file is required');
    if (file.buffer.length > MAX_BYTES) throw new BadRequestException('Evidence file exceeds the 8 MB limit');
    const ext = MIME_EXT[file.mimetype];
    if (!ext || !file.originalname || !file.originalname.toLowerCase().endsWith(`.${ext}`)) {
      throw new BadRequestException('File extension and supported MIME type must match');
    }
    if (!this.isContent(file.buffer, file.mimetype)) throw new BadRequestException('File contents do not match the declared file type');
    await this.scan(file.buffer, ext);
    const key = `ev/${randomUUID()}`;
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await chmod(this.root, 0o700);
      await writeFile(this.path(key), file.buffer, { flag: 'wx', mode: 0o600 });
    } catch {
      throw new InternalServerErrorException('Could not securely store the evidence file');
    }
    return { key, contentType: file.mimetype, sizeBytes: file.buffer.length, sha256: createHash('sha256').update(file.buffer).digest('hex') };
  }

  async get(key: string, expectedSha256?: string, expectedSizeBytes?: number): Promise<Buffer> {
    try {
      const bytes = await readFile(this.path(key));
      if (expectedSizeBytes !== undefined && bytes.length !== expectedSizeBytes) {
        throw new BadRequestException('Evidence integrity check failed');
      }
      if (expectedSha256) {
        const digest = createHash('sha256').update(bytes).digest('hex');
        if (digest !== expectedSha256) throw new BadRequestException('Evidence integrity check failed');
      }
      return bytes;
    }
    catch { throw new BadRequestException('Evidence is unavailable'); }
  }

  async remove(key: string): Promise<void> { await rm(this.path(key), { force: true }); }

  private path(key: string): string {
    if (!/^ev\/[0-9a-f-]{36}$/.test(key)) throw new BadRequestException('Evidence is unavailable');
    return resolve(this.root, key.slice(3));
  }

  private async scan(bytes: Buffer, ext: string): Promise<void> {
    const configured = process.env.CLAMSCAN_BIN;
    if (!configured) {
      if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Evidence scanning is not configured');
      return;
    }
    const dir = await mkdtemp(join(tmpdir(), 'cp-upload-scan-'));
    try {
      const path = join(dir, `${randomUUID()}.${ext}`);
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
      try { await execFileAsync(configured, ['--no-summary', path], { timeout: 20_000, maxBuffer: 16_384, windowsHide: true }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ServiceUnavailableException('Evidence scanning is unavailable');
        if (typeof (error as { code?: unknown }).code === 'number' && (error as { code: number }).code === 1) throw new BadRequestException('Evidence file did not pass security scanning');
        if (typeof (error as { code?: unknown }).code === 'number' && (error as { code: number }).code === 2) throw new ServiceUnavailableException('Evidence scanning could not complete');
        throw new ServiceUnavailableException('Evidence scanning could not complete');
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  }

  private isContent(bytes: Buffer, mime: string): boolean {
    if (mime === 'image/png') return bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.subarray(12,16).toString() === 'IHDR';
    if (mime === 'image/jpeg') return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
    if (mime === 'image/webp') return bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (mime === 'application/pdf') return bytes.length >= 12 && bytes.subarray(0, 5).toString('ascii') === '%PDF-' && bytes.lastIndexOf(Buffer.from('%%EOF')) > 5;
    return false;
  }
}
