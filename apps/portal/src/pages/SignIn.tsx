import { useState, type FormEvent } from 'react';

import { useAuth } from '../auth';

export function SignIn() {
  const { signIn, register } = useAuth();
  const [mode, setMode] = useState<'in' | 'new'>('in');
  const [form, setForm] = useState({ name: '', email: '', password: '', license_number: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'in') await signIn(form.email.trim(), form.password);
      else await register({ ...form, email: form.email.trim(), name: form.name.trim() });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <form
        className="card signin"
        onSubmit={(e) => void submit(e)}
        aria-label={mode === 'in' ? 'Sign in' : 'Create account'}>
        <h1>
          Human<span style={{ color: 'var(--twin)' }}>Twin</span> for dietitians
        </h1>
        <p className="muted">
          Read what people chose to share with you and review the meals the app suggested to them. You cannot change
          their records.
        </p>
        {mode === 'new' ? (
          <>
            <label>
              Your name
              <input value={form.name} onChange={set('name')} required autoComplete="name" />
            </label>
            <label>
              Licence number
              <input value={form.license_number} onChange={set('license_number')} required />
            </label>
            <p className="small">It is shown to the people you review for. The app does not verify it.</p>
          </>
        ) : null}
        <label>
          Email address
          <input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            required
            minLength={mode === 'new' ? 10 : undefined}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          />
        </label>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy}>
          {mode === 'in' ? 'Sign in' : 'Create dietitian account'}
        </button>
        <button type="button" className="quiet" onClick={() => setMode(mode === 'in' ? 'new' : 'in')}>
          {mode === 'in' ? 'New here? Create a dietitian account' : 'I already have an account'}
        </button>
      </form>
    </main>
  );
}
