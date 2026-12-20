import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename,'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const workflow = require('./membership-verification.ts');
test('status lifecycle distinguishes active review, resubmission and terminal states',()=>{
 assert.equal(workflow.membershipStatusLabel('REVIEW_REQUIRED'),'Awaiting manual review');
 assert.equal(workflow.canReplaceMembershipEvidence('NEEDS_RESUBMISSION'),true);
 assert.equal(workflow.canReplaceMembershipEvidence('REVIEW_REQUIRED'),false);
 assert.equal(workflow.needsHumanReview('REVIEW_REQUIRED'),true);
 assert.equal(workflow.isMembershipTerminal('APPROVED'),true);
 assert.equal(workflow.isMembershipTerminal('PROCESSING'),false);
});
test('email verification is not membership proof and cannot replace institutional review',()=>assert.equal(workflow.emailVerificationIsMembershipProof(),false));
test('application form availability is scoped to each institution',()=>{
  const applications=[{institution:{id:'inst-a'},status:'PROCESSING'}];
  assert.equal(workflow.institutionAvailableForApplication('inst-a',applications),false);
  assert.equal(workflow.institutionAvailableForApplication('inst-b',applications),true);
});
test('admin decisions are limited to active, undecided review states',()=>{
 assert.equal(workflow.canIssueAdminDecision('REVIEW_REQUIRED'),true);
 assert.equal(workflow.canIssueAdminDecision('APPROVED'),false);
});
test('client evidence picker accepts only supported declared MIME types',()=>{
 assert.equal(workflow.isSupportedEvidenceMime('application/pdf'),true);
 assert.equal(workflow.isSupportedEvidenceMime('image/png'),true);
 assert.equal(workflow.isSupportedEvidenceMime('application/x-msdownload'),false);
});
