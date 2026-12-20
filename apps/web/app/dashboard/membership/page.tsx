'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { canReplaceMembershipEvidence, institutionAvailableForApplication, isMembershipTerminal, membershipReasonMessage, membershipStatusLabel, needsHumanReview } from '../../../lib/membership-verification';

type Dept = { id: string; name: string };
type Institution = { id: string; name: string; departments: Dept[] };
type Application = { id: string; status: string; submittedAt: string; institution: { id: string; name: string }; department: { name: string } | null; membership: {status:string;verifiedAt:string|null}|null; evidence: { id: string; status: string; evidenceType: string }[]; verificationHistory: { source: string; outcome: string; reasonCodes: string[]; at: string }[] };
type StudentNotification = { id:string; title:string; body:string; createdAt:string; readAt:string|null };
const evidenceTypes = ['STUDENT_ID','ENROLMENT_LETTER','INSTITUTION_ID','OTHER'];

export default function MembershipVerificationPage() {
  const { ready, user } = useAuth(); const router = useRouter();
  const [institutions, setInstitutions] = useState<Institution[]>([]); const [applications, setApplications] = useState<Application[]>([]);
  const [institutionId, setInstitutionId] = useState(''); const [departmentId, setDepartmentId] = useState(''); const [studentId, setStudentId] = useState('');
  const [evidenceType, setEvidenceType] = useState('STUDENT_ID'); const [file, setFile] = useState<File | null>(null); const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [emailVerified, setEmailVerified] = useState(false); const [notifications,setNotifications]=useState<StudentNotification[]>([]);
  const refresh = async () => { const [i,a,email,n] = await Promise.all([apiGet<{items: Institution[]}>('/students/institutions'), apiGet<{items: Application[]}>('/students/membership-applications'), apiGet<{verified:boolean}>('/auth/email-verification/status'), apiGet<{items:StudentNotification[]}>('/students/notifications')]); setInstitutions(i.items); setApplications(a.items); setEmailVerified(email.verified); setNotifications(n.items.filter(x=>x.title.toLowerCase().includes('application')||x.title.toLowerCase().includes('membership')||x.title.toLowerCase().includes('resubmission')||x.title.toLowerCase().includes('review'))); };
  useEffect(() => { if (ready && !user) router.replace('/login?next=/dashboard/membership'); else if (ready && user) { refresh().catch(e => setError(e.message)); const timer=window.setInterval(()=>refresh().catch(e=>setError(e.message)),15000); return ()=>window.clearInterval(timer); } }, [ready,user,router]);
  const submit = async (app?: Application) => {
    setBusy(true); setError(''); setNotice('');
    try {
      if (!file) throw new Error('Choose an evidence image or PDF first.');
      const body = new FormData(); body.set('file', file); body.set('studentId', studentId); body.set('evidenceType', evidenceType);
      if (!app) { body.set('institutionId', institutionId); if (departmentId) body.set('departmentId', departmentId); await apiPost('/students/membership-applications', body); }
      else await apiPost(`/students/membership-applications/${app.id}/resubmit`, body);
      setFile(null); setStudentId(''); await refresh(); setNotice('Your application was received. Email verification and institutional membership verification are separate checks.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit your application.'); } finally { setBusy(false); }
  };
  if (!ready || !user) return <div className="loading-row" style={{minHeight:'50vh'}}>Loading membership verification…</div>;
  const selected = institutions.find(i => i.id === institutionId);
  const institutionsAvailableToApply = institutions.filter(i => institutionAvailableForApplication(i.id, applications));
  const canStartApplication = institutionsAvailableToApply.length > 0;
  return <div className="page-container" style={{maxWidth:1000, paddingTop:40, paddingBottom:70}}>
    <Link href="/dashboard" className="muted">← Back to dashboard</Link>
    <div className="section-heading" style={{marginTop:24}}><div><p className="eyebrow">STUDENT MEMBERSHIP</p><h1>Verify your student identity</h1><p className="muted">Upload an ID card or enrollment document. We use documents only as supporting evidence; OCR or a plausible ID never approves membership by itself.</p></div></div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}{notice && <div className="alert alert-success" role="status">{notice}</div>}
    <section className="surface-card" style={{padding:18,marginTop:18}}><strong>Email ownership: {emailVerified ? 'verified' : 'not verified'}</strong><p className="muted">Email confirmation is separate from student identity and institutional membership verification.</p>{!emailVerified&&<button className="btn btn-secondary" onClick={async()=>{try{const r=await apiPost<{message:string}>('/auth/email-verification/request');setNotice(r.message);}catch(e){setError(e instanceof Error?e.message:'Could not request an email verification link.');}}}>Send email verification link</button>}</section>
    {notifications.length>0&&<section className="surface-card" style={{padding:18,marginTop:18}}><h2>Recent updates</h2>{notifications.map(n=><p key={n.id}><strong>{n.title}</strong> — {n.body} <small className="muted">{new Date(n.createdAt).toLocaleString()}</small></p>)}</section>}
    {applications.map(app => <section key={app.id} className="surface-card" style={{padding:24,margin:'18px 0'}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:16,flexWrap:'wrap'}}><div><h2 style={{margin:'0 0 8px'}}>{app.institution.name}{app.department ? ` · ${app.department.name}` : ''}</h2><p className="muted">Submitted {new Date(app.submittedAt).toLocaleDateString()}</p></div><strong>{membershipStatusLabel(app.status)}</strong></div>{app.membership&&<p>Membership record: {app.membership.status.replaceAll('_',' ')}{app.membership.verifiedAt?` since ${new Date(app.membership.verifiedAt).toLocaleDateString()}`:''}</p>}
      {!isMembershipTerminal(app.status)&&<button className="btn btn-secondary" disabled={busy} onClick={async()=>{if(!window.confirm('Withdraw this application? The application history will be retained.'))return;try{await apiPost(`/students/membership-applications/${app.id}/withdraw`);await refresh();setNotice('Application withdrawn. Its history is retained.');}catch(e){setError(e instanceof Error?e.message:'Could not withdraw this application.');}}}>Withdraw application</button>}
      {app.status === 'PROCESSING' && <p>Automated checks are running. Any uncertain result is referred to an administrator.</p>}
      {needsHumanReview(app.status) && <p>Automated verification could not establish a result. An authorized reviewer will assess your application.</p>}
      {canReplaceMembershipEvidence(app.status) && <div style={{marginTop:16}}><p>Replace your evidence and resubmit. The reviewer will share a non-sensitive reason code below.</p><label>Student ID<input value={studentId} onChange={e=>setStudentId(e.target.value)} maxLength={100}/></label><label>Evidence type<select value={evidenceType} onChange={e=>setEvidenceType(e.target.value)}>{evidenceTypes.map(x=><option key={x}>{x}</option>)}</select></label><label>Replacement file<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setFile(e.target.files?.[0] || null)}/></label><button className="btn btn-primary" disabled={busy || !studentId.trim()} onClick={()=>submit(app)}>{busy?'Uploading…':'Resubmit evidence'}</button></div>}
      {app.verificationHistory.length>0 && <details style={{marginTop:14}}><summary>Verification history</summary><ul>{app.verificationHistory.map((x,i)=><li key={i}>{x.source.replaceAll('_',' ')} — {x.outcome.replaceAll('_',' ').toLowerCase()}{x.reasonCodes.length?`: ${x.reasonCodes.map(membershipReasonMessage).join(' ')}`:''}</li>)}</ul></details>}
    </section>)}
    {canStartApplication && <form className="surface-card" style={{padding:24,marginTop:20}} onSubmit={e=>{e.preventDefault();void submit();}}>
      <h2>Start a membership application</h2><p className="muted">Use your institutional student identifier. It is not shown in your application status view.</p>
      <label>Institution<select required value={institutionId} onChange={e=>{setInstitutionId(e.target.value);setDepartmentId('');}}><option value="">Choose institution</option>{institutionsAvailableToApply.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>Department (optional)<select value={departmentId} onChange={e=>setDepartmentId(e.target.value)}><option value="">Choose department</option>{selected?.departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label>Student ID<input required maxLength={100} autoComplete="off" value={studentId} onChange={e=>setStudentId(e.target.value)}/></label>
      <label>Evidence type<select value={evidenceType} onChange={e=>setEvidenceType(e.target.value)}>{evidenceTypes.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>ID card or supporting document<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setFile(e.target.files?.[0] || null)}/><small>Private upload, maximum 8 MB. Supported: JPEG, PNG, WebP, PDF.</small></label>
      <button className="btn btn-primary" disabled={busy || !institutionId || !studentId.trim()}>{busy?'Submitting…':'Submit for verification'}</button>
    </form>}
  </div>;
}
