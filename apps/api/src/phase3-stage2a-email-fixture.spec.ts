import { normalizeStage2aEmailLabel } from './phase3-stage2a-admin.integration.spec';

describe('Stage 2A integration email fixture normalization', () => {
  it('normalizes labels containing whitespace and capitalization', () => {
    expect(normalizeStage2aEmailLabel('  Stage 2A Admin  ')).toBe('stage-2a-admin');
  });

  it('removes punctuation and other non-email-safe characters', () => {
    expect(normalizeStage2aEmailLabel('Admin / QA + #1')).toBe('admin-qa-1');
  });

  it('normalizes accented characters and falls back safely', () => {
    expect(normalizeStage2aEmailLabel('Étudiant Élève')).toBe('etudiant-eleve');
    expect(normalizeStage2aEmailLabel('***')).toBe('test-user');
  });

  it('keeps labels short enough for the existing email validation', () => {
    expect(normalizeStage2aEmailLabel('A'.repeat(100)).length).toBeLessThanOrEqual(40);
  });
});
