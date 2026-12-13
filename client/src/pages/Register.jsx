import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { errorMessage } from '../lib/api.js';
import { Button, Field, Notice, inputClass } from '../components/ui.jsx';
import { AuthShell } from './Login.jsx';

export default function Register() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'student', instructorCode: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={homeFor(user)} replace />;

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const payload = { name: form.name.trim(), email: form.email.trim(), password: form.password, role: form.role };
      if (form.role === 'instructor') payload.instructorCode = form.instructorCode;
      const created = await register(payload);
      navigate(homeFor(created), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h2 className="text-2xl">Create your account</h2>
      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <Notice>{error}</Notice>
        <Field label="Full name" htmlFor="name">
          <input id="name" required autoComplete="name" value={form.name} onChange={set('name')} className={inputClass} />
        </Field>
        <Field label="Email" htmlFor="email">
          <input id="email" type="email" required autoComplete="email" value={form.email} onChange={set('email')} className={inputClass} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters.">
          <input id="password" type="password" required autoComplete="new-password" value={form.password} onChange={set('password')} className={inputClass} />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">I am a</legend>
          <div className="flex gap-6 text-sm">
            {['student', 'instructor'].map((r) => (
              <label key={r} className="flex items-center gap-2">
                <input type="radio" name="role" value={r} checked={form.role === r} onChange={set('role')} className="accent-tick" />
                {r === 'student' ? 'Student' : 'Instructor'}
              </label>
            ))}
          </div>
        </fieldset>
        {form.role === 'instructor' && (
          <Field label="Instructor signup code" htmlFor="code" hint="Ask your administrator for this code.">
            <input id="code" required value={form.instructorCode} onChange={set('instructorCode')} className={inputClass} />
          </Field>
        )}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Creating account...' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-ink-soft">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-tick-dark underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}