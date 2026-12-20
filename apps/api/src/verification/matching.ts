export interface ApplicantIdentity { studentId: string; name: string; institution: string; department?: string | null }
export interface InstitutionalRecord { studentId?: string | null; name?: string | null; institution?: string | null; department?: string | null; status?: string | null }
export type MatchDisposition = 'EXACT' | 'PARTIAL' | 'CONFLICT' | 'MISSING' | 'DUPLICATE' | 'INACTIVE';
export interface MatchResult { disposition: MatchDisposition; reasonCodes: string[]; score: number }
const norm = (v?: string | null) => (v || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');

/** Deterministic comparison; only an authorized real source can inform a decision. */
export function matchIdentity(applicant: ApplicantIdentity, records: InstitutionalRecord[]): MatchResult {
  if (!records.length) return { disposition: 'MISSING', reasonCodes: ['RECORD_NOT_FOUND'], score: 0 };
  if (records.length > 1) return { disposition: 'DUPLICATE', reasonCodes: ['DUPLICATE_STUDENT_IDENTIFIER'], score: 0 };
  const r = records[0]; const reasons: string[] = [];
  if (norm(r.studentId) !== norm(applicant.studentId)) reasons.push('STUDENT_ID_MISMATCH');
  if (!r.name || norm(r.name) !== norm(applicant.name)) reasons.push('NAME_MISMATCH');
  if (!r.institution || norm(r.institution) !== norm(applicant.institution)) reasons.push('INSTITUTION_MISMATCH');
  if (applicant.department && (!r.department || norm(r.department) !== norm(applicant.department))) reasons.push('DEPARTMENT_MISMATCH');
  if (r.status && ['inactive', 'graduated', 'withdrawn', 'suspended'].includes(norm(r.status))) return { disposition: 'INACTIVE', reasonCodes: ['INACTIVE_OR_GRADUATED_RECORD'], score: 0.5 };
  if (reasons.length) return { disposition: reasons.length >= 2 ? 'CONFLICT' : 'PARTIAL', reasonCodes: reasons, score: Math.max(0, 1 - reasons.length * 0.25) };
  return { disposition: 'EXACT', reasonCodes: ['ALL_REQUIRED_FIELDS_MATCH'], score: 1 };
}
