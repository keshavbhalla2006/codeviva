import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { errorMessage } from '../lib/api.js';
import { Button, Field, Notice, inputClass } from '../components/ui.jsx';

// Shared left-hand panel for the login and register screens
export function AuthShell({ children }) {
  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-12 px-5 py-10 md:grid-cols-2">
      <section>
        <p className="font-serif text-2xl font-semibold">CodeViva</p>
        <h1 className="mt-8 text-4xl leading-tight">Explain the work you submitted.</h1>
        <p className="mt-4 max-w-md text-ink-soft">
          CodeViva reads your submission and asks questions about it, like a short oral exam. Your instructor reviews the
          evidence and makes the final call.
        </p>
        <blockquote className="mt-8 max-w-md border-l-4 border-tick pl-4">
          <p className="font-serif text-lg">Why does push double the array instead of growing it by one?</p>
          <footer className="mt-1 text-sm text-ink-soft">An example of the kind of question you may get</footer>
        </blockquote>
      </section>
      <section className="rounded-lg border border-rule bg-surface p-7">{children}</section>
    </div>
  );
}

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={homeFor(user)} replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const loggedIn = await login(email.trim(), password);
      const from = location.state && location.state.from && location.state.from.pathname;
      navigate(from || homeFor(loggedIn), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h2 className="text-2xl">Sign in</h2>
      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <Notice>{error}</Notice>
        <Field label="Email" htmlFor="email">
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Password" htmlFor="password">
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-ink-soft">
        New here?{' '}
        <Link to="/register" className="font-bold text-tick-dark underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}