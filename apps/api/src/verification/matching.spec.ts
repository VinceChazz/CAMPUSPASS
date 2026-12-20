import { matchIdentity } from './matching';
const applicant = { studentId: ' 23CS1001 ', name: 'Asha Rao', institution: 'Example University', department: 'Computer Science' };
const record = { studentId: '23CS1001', name: 'Asha Rao', institution: 'Example University', department: 'Computer Science', status: 'active' };
describe('matchIdentity', () => {
  it('normalizes whitespace and case for exact identity matching', () => expect(matchIdentity(applicant, [record]).disposition).toBe('EXACT'));
  it('returns missing rather than rejecting on an empty authorized source', () => expect(matchIdentity(applicant, []).reasonCodes).toContain('RECORD_NOT_FOUND'));
  it('routes duplicate student identifiers to exception handling', () => expect(matchIdentity(applicant, [record, record]).disposition).toBe('DUPLICATE'));
  it('marks mismatched department and institution as conflict', () => expect(matchIdentity(applicant, [{ ...record, institution: 'Other', department: 'Physics' }]).disposition).toBe('CONFLICT'));
  it('flags inactive and graduated records', () => expect(matchIdentity(applicant, [{ ...record, status: 'graduated' }]).disposition).toBe('INACTIVE'));
  it('returns partial for a single field mismatch', () => expect(matchIdentity(applicant, [{ ...record, name: 'Asha R.' }]).disposition).toBe('PARTIAL'));
});
