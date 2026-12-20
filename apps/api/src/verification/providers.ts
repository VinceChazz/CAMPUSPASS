import { Injectable } from '@nestjs/common';
import { ApplicantIdentity, InstitutionalRecord } from './matching';

export interface ProviderRequest { applicationId: string; identity: ApplicantIdentity; idempotencyKey: string; timeoutMs: number }
export interface ProviderResult { providerKey: string; synthetic: boolean; available: boolean; records: InstitutionalRecord[]; sourceRef?: string; policyVersion: string; reasonCodes: string[] }
export interface InstitutionalVerificationProvider { readonly key: string; lookup(request: ProviderRequest): Promise<ProviderResult> }

/** Test/development-only provider. It is marked synthetic and can never authorize approval. */
@Injectable()
export class SyntheticInstitutionProvider implements InstitutionalVerificationProvider {
  readonly key = 'synthetic';
  async lookup(request: ProviderRequest): Promise<ProviderResult> {
    const testRecord = request.identity.studentId.startsWith('SYNTH-');
    return {
      providerKey: this.key, synthetic: true, available: true,
      records: testRecord ? [{ studentId: request.identity.studentId, name: request.identity.name, institution: request.identity.institution, department: request.identity.department, status: 'active' }] : [],
      sourceRef: `synthetic:${request.idempotencyKey.slice(0, 12)}`, policyVersion: 'synthetic-v1',
      reasonCodes: ['SYNTHETIC_DATA_NOT_AUTHORITATIVE'],
    };
  }
}
