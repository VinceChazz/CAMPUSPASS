import { SyntheticInstitutionProvider } from './providers';
describe('SyntheticInstitutionProvider', () => {
  const provider = new SyntheticInstitutionProvider();
  it('labels fixture responses as synthetic and non-authoritative', async () => {
    const result = await provider.lookup({ applicationId: 'app', identity: { studentId: 'SYNTH-123', name: 'Test Student', institution: 'Test University' }, idempotencyKey: 'stable-key', timeoutMs: 1000 });
    expect(result.synthetic).toBe(true);
    expect(result.reasonCodes).toContain('SYNTHETIC_DATA_NOT_AUTHORITATIVE');
    expect(result.records).toHaveLength(1);
  });
  it('does not invent matches for ordinary identifiers', async () => {
    const result = await provider.lookup({ applicationId: 'app', identity: { studentId: 'REAL-123', name: 'Person', institution: 'University' }, idempotencyKey: 'stable-key', timeoutMs: 1000 });
    expect(result.synthetic).toBe(true);
    expect(result.records).toHaveLength(0);
  });
});
