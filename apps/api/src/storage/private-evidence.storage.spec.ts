import { BadRequestException } from '@nestjs/common';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrivateEvidenceStorage } from './private-evidence.storage';

describe('PrivateEvidenceStorage', () => {
  let root: string; let storage: PrivateEvidenceStorage;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'cp-evidence-test-')); process.env.EVIDENCE_DIR = root; delete process.env.CLAMSCAN_BIN; storage = new PrivateEvidenceStorage(); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); delete process.env.EVIDENCE_DIR; });
  it('stores opaque private object identifiers and verifies actual file bytes', async () => {
    const png = Buffer.alloc(24); Buffer.from([137,80,78,71,13,10,26,10]).copy(png); Buffer.from('IHDR').copy(png,12);
    const saved = await storage.put({ buffer: png, mimetype: 'image/png', originalname: 'card.png' } as Express.Multer.File);
    expect(saved.key).toMatch(/^ev\/[0-9a-f-]{36}$/); expect(saved.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect((await readFile(join(root, saved.key.slice(3)))).equals(png)).toBe(true);
  });
  it('rejects MIME and content mismatches', async () => {
    await expect(storage.put({ buffer: Buffer.from('%PDF-1.7\n%%EOF'), mimetype: 'image/png', originalname: 'doc.png' } as Express.Multer.File)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects filename extension mismatch and traversal keys', async () => {
    await expect(storage.put({ buffer: Buffer.from('%PDF-1.7\n%%EOF'), mimetype: 'application/pdf', originalname: '../x.png' } as Express.Multer.File)).rejects.toBeInstanceOf(BadRequestException);
    await expect(storage.get('ev/../../secret')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects evidence retrieval when size or SHA-256 integrity differs', async () => {
    const png = Buffer.alloc(24); Buffer.from([137,80,78,71,13,10,26,10]).copy(png); Buffer.from('IHDR').copy(png,12);
    const saved = await storage.put({ buffer: png, mimetype: 'image/png', originalname: 'card.png' } as Express.Multer.File);
    await expect(storage.get(saved.key, '0'.repeat(64), png.length)).rejects.toBeInstanceOf(BadRequestException);
    await expect(storage.get(saved.key, saved.sha256, png.length + 1)).rejects.toBeInstanceOf(BadRequestException);
  });
});
