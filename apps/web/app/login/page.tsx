'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { defaultDashboardPath } from '../../lib/dashboard-routing';
import { safeRedirectPath } from '../../lib/redirect';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!email.trim()) nextErrors.email = 'Email is required';
    if (!password) nextErrors.password = 'Password is required';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setBusy(true);
    setFormError('');
    try {
      const user = await login(email.trim(), password);
      const next = searchParams.get('next');
      if (next) router.push(safeRedirectPath(next));
      else router.push(defaultDashboardPath(user.roles));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-card">
      <h1>Welcome back</h1>
      <p className="sub">Log in to your CampusPass account.</p>

      {formError && <div className="alert alert-error mb-4">{formError}</div>}

      <form onSubmit={submit} noValidate>
        <div className={`field${errors.email ? ' invalid' : ''}`}>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@college.edu"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {errors.email && <span className="error">{errors.email}</span>}
        </div>

        <div className={`field${errors.password ? ' invalid' : ''}`}>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {errors.password && <span className="error">{errors.password}</span>}
        </div>

        <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>
          {busy ? <span className="spinner" /> : 'Log in'}
        </button>
      </form>

      <p className="auth-switch">
        New to CampusPass? <Link href="/register">Create an account</Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="auth-wrap">
      <Suspense fallback={<span className="spinner" />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
