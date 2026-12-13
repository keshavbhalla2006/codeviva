import { Link, NavLink, Outlet } from 'react-router-dom';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { Button } from './ui.jsx';

export default function Layout() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3">
          <Link to={homeFor(user)} className="font-serif text-xl font-semibold">
            CodeViva
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <NavLink
              to={homeFor(user)}
              end
              className={({ isActive }) => `font-bold ${isActive ? 'text-tick-dark' : 'text-ink-soft hover:text-ink'}`}
            >
              {user.role === 'instructor' ? 'Assignments' : 'My assignments'}
            </NavLink>
            <span className="hidden text-ink-soft sm:inline">
              {user.name} ({user.role})
            </span>
            <Button variant="secondary" onClick={logout} className="px-3 py-1.5">
              Sign out
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-10">
        <Outlet />
      </main>
    </div>
  );
}