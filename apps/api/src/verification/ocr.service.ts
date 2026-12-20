import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
type OcrFields = { studentId?: string; name?: string; institution?: string; department?: string };
export interface OcrResult { supported: boolean; readable: boolean; confidence: number; fields: OcrFields; fieldConfidence: Partial<Record<keyof OcrFields, number>>; reasonCodes: string[] }
interface OcrLine { text: string; words: Array<{ text: string; confidence: number }> }
const FIELD_LABELS: Record<keyof OcrFields, RegExp> = {
  studentId: /(?:student\s*id|roll\s*(?:no|number)|registration\s*(?:no|number))/i,
  name: /(?:student\s*)?name/i,
  institution: /institution|university|college/i,
  department: /department|branch/i,
};

@Injectable()
export class OcrService {
  async extract(bytes: Buffer, contentType: string): Promise<OcrResult> {
    if (!contentType.startsWith('image/')) return { supported: false, readable: false, confidence: 0, fields: {}, fieldConfidence: {}, reasonCodes: ['OCR_FORMAT_UNSUPPORTED'] };
    const dir = await mkdtemp(join(tmpdir(), 'cp-ocr-'));
    try {
      const ext = contentType === 'image/jpeg' ? 'jpg' : contentType === 'image/png' ? 'png' : 'webp';
      const input = join(dir, `${randomUUID()}.${ext}`);
      await writeFile(input, bytes, { mode: 0o600, flag: 'wx' });
      let lines: OcrLine[];
      try {
        const result = await execFileAsync(process.env.TESSERACT_BIN || 'tesseract', [input, 'stdout', '--psm', '6', 'tsv'], { timeout: 12_000, maxBuffer: 256 * 1024, windowsHide: true });
        lines = parseTesseractTsv(result.stdout);
      } catch {
        return { supported: true, readable: false, confidence: 0, fields: {}, fieldConfidence: {}, reasonCodes: ['OCR_ENGINE_UNAVAILABLE_OR_FAILED'] };
      }
      const text = lines.map(line => line.text).join('\n');
      // Extract only explicitly labeled fields. The raw OCR transcript remains in memory only.
      const fields: OcrFields = {};
      const find = (label: RegExp) => text.match(new RegExp(`(?:${label.source})\\s*[:#-]?\\s*([A-Z0-9][A-Z0-9 .,'/-]{1,80})`, 'i'))?.[1]?.trim();
      const studentId = find(FIELD_LABELS.studentId);
      const name = find(FIELD_LABELS.name);
      const institution = find(FIELD_LABELS.institution);
      const department = find(FIELD_LABELS.department);
      if (studentId) fields.studentId = studentId;
      if (name) fields.name = name;
      if (institution) fields.institution = institution;
      if (department) fields.department = department;

      const fieldConfidence: OcrResult['fieldConfidence'] = {};
      for (const field of Object.keys(fields) as Array<keyof OcrFields>) {
        const label = FIELD_LABELS[field];
        const line = lines.find(candidate => label.test(candidate.text));
        if (!line) continue;
        const match = line.text.match(label);
        const labelEnd = match ? (match.index || 0) + match[0].length : 0;
        let cursor = 0;
        const values = line.words.filter(word => {
          const start = cursor;
          cursor += word.text.length + 1;
          return start >= labelEnd && word.confidence >= 0;
        }).map(word => word.confidence / 100);
        if (values.length) fieldConfidence[field] = values.reduce((a, b) => a + b, 0) / values.length;
      }
      const confidences = Object.values(fieldConfidence);
      const confidence = confidences.length ? confidences.reduce((a, b) => a + b, 0) / confidences.length : 0;
      return { supported: true, readable: text.trim().length > 20, confidence, fields, fieldConfidence, reasonCodes: Object.keys(fields).length >= 2 ? [] : ['OCR_LOW_FIELD_CONFIDENCE'] };
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
}

export function parseTesseractTsv(tsv: string): OcrLine[] {
  const groups = new Map<string, OcrLine>();
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const columns = row.split('\t');
    if (columns[0] !== '5' || !columns[11]?.trim()) continue;
    const text = columns[11].trim();
    const confidence = Number(columns[10]);
    const key = columns.slice(1, 5).join(':');
    const group = groups.get(key) || { text: '', words: [] };
    group.text = group.text ? `${group.text} ${text}` : text;
    group.words.push({ text, confidence });
    groups.set(key, group);
  }
  return [...groups.values()];
}
