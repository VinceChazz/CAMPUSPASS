import { ServiceUnavailableException } from '@nestjs/common';
import { decryptExtractedFields, decryptStudentIdentifier, encryptExtractedFields, encryptStudentIdentifier } from './sensitive-fields';
describe('sensitive identity fields',()=>{
 const original=process.env.STUDENT_ID_ENCRYPTION_KEY;
 beforeEach(()=>{process.env.STUDENT_ID_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64url');});
 afterAll(()=>{if(original===undefined)delete process.env.STUDENT_ID_ENCRYPTION_KEY;else process.env.STUDENT_ID_ENCRYPTION_KEY=original;});
 it('encrypts identifiers at rest and decrypts only for authorized service paths',()=>{
  const encrypted=encryptStudentIdentifier('STU-2026-1001');
  expect(encrypted).not.toContain('STU-2026-1001');
  expect(decryptStudentIdentifier(encrypted)).toBe('STU-2026-1001');
 });
 it('encrypts extracted student ID fields while preserving non-ID confidence results',()=>{
  const fields={studentId:'STU-1',name:'Student',institution:'Example'};
  const encrypted=encryptExtractedFields(fields);
  expect(encrypted.studentId).not.toBe('STU-1');
  expect(decryptExtractedFields({fields:encrypted,confidence:.5})).toEqual({fields,confidence:.5});
 });
 it('fails closed without a 32-byte key and rejects tampered ciphertext',()=>{
  delete process.env.STUDENT_ID_ENCRYPTION_KEY;
  expect(()=>encryptStudentIdentifier('123')).toThrow(ServiceUnavailableException);
  process.env.STUDENT_ID_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64url');
  const token=encryptStudentIdentifier('123');
  process.env.STUDENT_ID_ENCRYPTION_KEY=Buffer.alloc(32,8).toString('base64url');
  expect(()=>decryptStudentIdentifier(token)).toThrow(ServiceUnavailableException);
 });
});
