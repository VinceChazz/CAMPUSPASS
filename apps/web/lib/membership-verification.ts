export type MembershipApplicationStatus = 'SUBMITTED'|'PROCESSING'|'NEEDS_RESUBMISSION'|'REVIEW_REQUIRED'|'APPROVED'|'REJECTED'|'WITHDRAWN';
const labels: Record<MembershipApplicationStatus,string> = { SUBMITTED:'Submitted', PROCESSING:'Processing', NEEDS_RESUBMISSION:'Resubmission requested', REVIEW_REQUIRED:'Awaiting manual review', APPROVED:'Verified', REJECTED:'Not approved', WITHDRAWN:'Withdrawn' };
export function membershipStatusLabel(status: string): string { return labels[status as MembershipApplicationStatus] ?? 'Status unavailable'; }
export function canReplaceMembershipEvidence(status: string): boolean { return status === 'NEEDS_RESUBMISSION'; }
export function needsHumanReview(status: string): boolean { return status === 'REVIEW_REQUIRED'; }
export function isMembershipTerminal(status: string): boolean { return ['APPROVED','REJECTED','WITHDRAWN'].includes(status); }
export function institutionAvailableForApplication(institutionId: string, applications: Array<{ institution: { id: string }; status: string }>): boolean {
  return !applications.some(application => application.institution.id === institutionId && !isMembershipTerminal(application.status));
}
export function isSupportedEvidenceMime(mime: string): boolean { return ['image/jpeg','image/png','image/webp','application/pdf'].includes(mime); }
export function canIssueAdminDecision(status: string): boolean { return ['SUBMITTED','PROCESSING','REVIEW_REQUIRED'].includes(status); }
export function emailVerificationIsMembershipProof(): false { return false; }
const reasonLabels: Record<string,string> = {
  INVALID_EVIDENCE: 'The uploaded file could not be read as supported evidence.',
  IDENTITY_MISMATCH: 'The submitted identity details did not match the evidence. Check your details or provide clearer documents.',
  OTHER_DOCUMENTATION_REQUIRED: 'Please provide additional supporting documentation.',
  AUTHORIZED_INSTITUTIONAL_SOURCE_NOT_CONFIGURED: 'An authorized university data source is unavailable; your application was not rejected and needs manual review.',
  DOCUMENT_UNREADABLE: 'The document could not be read. Please upload a clear, complete image or PDF.',
  OCR_LOW_FIELD_CONFIDENCE: 'Document text was unclear; an administrator will review it.',
  OCR_STUDENT_ID_MISMATCH: 'The document identifier did not match the application details.',
  OCR_NAME_MISMATCH: 'The document name did not match the application details.',
  OCR_INSTITUTION_MISMATCH: 'The institution shown on the document needs review.',
  OCR_DEPARTMENT_MISMATCH: 'The department shown on the document needs review.',
  RECORD_NOT_FOUND: 'No matching record was available from the authorized source; manual review is required.',
  DUPLICATE_STUDENT_IDENTIFIER: 'More than one record matched; an administrator must resolve the duplicate.',
  STUDENT_ID_MISMATCH: 'The identifier did not match the institutional record.',
  NAME_MISMATCH: 'The name did not match the institutional record.',
  INSTITUTION_MISMATCH: 'The institution did not match the institutional record.',
  DEPARTMENT_MISMATCH: 'The department did not match the institutional record.',
  INACTIVE_OR_GRADUATED_RECORD: 'The source indicates an inactive or graduated record and requires review.',
};
export function membershipReasonMessage(code: string): string { return reasonLabels[code] ?? 'Additional documentation or manual review is required.'; }
