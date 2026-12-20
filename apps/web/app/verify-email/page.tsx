'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { apiPost } from '../../lib/api';
function VerifyContent(){
 const params=useSearchParams(); const [message,setMessage]=useState('Checking your verification link…'); const [error,setError]=useState(false);
 useEffect(()=>{const token=params.get('token');if(!token){setError(true);setMessage('This verification link is invalid or expired.');return;}window.history.replaceState({},'', '/verify-email');apiPost<{message:string}>('/auth/email-verification/confirm',{token}).then(r=>setMessage(r.message)).catch(e=>{setError(true);setMessage(e instanceof Error?e.message:'This verification link is invalid or expired.');});},[params]);
 return <main className="protected-guard"><div className="surface-card" style={{padding:32,maxWidth:560}}><p className="eyebrow">EMAIL OWNERSHIP</p><h1>Verify your email</h1><p role="status" className={error?'alert alert-error':'muted'}>{message}</p><p>Email verification confirms control of your email address only. It is not proof of university enrollment or membership.</p><Link className="btn btn-primary" href="/dashboard/membership">Continue to membership verification</Link></div></main>;
}
export default function VerifyEmailPage(){return <Suspense fallback={<main className="loading-row" style={{minHeight:'60vh'}}>Loading…</main>}><VerifyContent/></Suspense>;}
