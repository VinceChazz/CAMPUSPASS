import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { PosterUploadOptions } from './storage.options';

export interface StoredFile {
  /** Storage key / public URL path, e.g. `/uploads/9f2c….png` */
  url: string;
  contentType: string;
  size: number;
}

/**
 * Storage abstraction. `LocalStorage` writes to a directory served by the API;
 * an S3-compatible implementation can replace it later without touching callers.
 */
export abstract class StorageService {
  abstract save(file: { buffer: Buffer; mimetype: string }): Promise<StoredFile>;
  /** Remove a file previously returned by `save`. Unknown keys are ignored. */
  abstract removeByUrl(url: string): Promise<void>;
}

const MAGIC: Array<{ test: (buffer: Buffer) => boolean; ext: string; type: string }> = [
  {
    test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ext: 'png',
    type: 'image/png',
  },
  {
    test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    ext: 'jpg',
    type: 'image/jpeg',
  },
  {
    test: (b) =>
      b.length > 12 &&
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
    ext: 'webp',
    type: 'image/webp',
  },
];

@Injectable()
export class LocalStorageService extends StorageService {
  private readonly logger = new Logger(LocalStorageService.name);
  private readonly root: string;

  constructor() {
    super();
    this.root = resolve(process.env.UPLOAD_DIR || 'uploads');
    if (!existsSync(this.root)) {
      // Best effort; save() re-checks before writing.
      void mkdir(this.root, { recursive: true }).catch(() => undefined);
    }
  }

  async save(file: { buffer: Buffer; mimetype: string }): Promise<StoredFile> {
    if (!file?.buffer?.length) throw new BadRequestException('Poster file is required');
    if (file.buffer.length > PosterUploadOptions.limits().fileSize!) {
      throw new BadRequestException('Poster exceeds the maximum allowed size');
    }
    const signature = MAGIC.find((entry) => entry.test(file.buffer));
    if (!signature) {
      throw new BadRequestException('File content is not a valid PNG, JPEG or WebP image');
    }
    if (!Object.values(PosterUploadOptions.allowedExtensions).includes(signature.ext)) {
      throw new BadRequestException('Unsupported poster type');
    }

    const key = `${randomUUID()}.${signature.ext}`;
    try {
      await mkdir(this.root, { recursive: true });
      await writeFile(resolve(this.root, key), file.buffer, { flag: 'wx' });
    } catch (error) {
      this.logger.error(`Failed to store poster: ${(error as Error).message}`);
      throw new InternalServerErrorException('Could not store the poster file');
    }
    return { url: `/uploads/${key}`, contentType: signature.type, size: file.buffer.length };
  }

  async removeByUrl(url: string): Promise<void> {
    const name = basename(url.split('?')[0]);
    // Only ever delete generated names (uuid + whitelisted extension).
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/.test(name)) {
      return;
    }
    await rm(resolve(this.root, name), { force: true });
  }
}
