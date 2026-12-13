// Small shared pieces so every page looks and behaves the same.

const BUTTON_STYLES = {
  primary: 'bg-tick text-white hover:bg-tick-dark',
  secondary: 'border border-rule bg-surface text-ink hover:bg-paper',
  danger: 'border border-error bg-surface text-error hover:bg-error-wash',
};

export function Button({ variant = 'primary', className = '', type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_STYLES[variant]} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  'w-full rounded-md border border-rule bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-soft/70 focus:border-tick';

export function Field({ label, htmlFor, hint, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-bold">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}

const NOTICE_STYLES = {
  error: 'border-error bg-error-wash text-error',
  warn: 'border-flag bg-flag-wash text-flag',
  info: 'border-info bg-info-wash text-info',
  ok: 'border-tick bg-tick-wash text-tick-dark',
};

export function Notice({ tone = 'error', children }) {
  if (!children) return null;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-md border-l-4 px-4 py-3 text-sm ${NOTICE_STYLES[tone]}`}>
      {children}
    </div>
  );
}

// The "examiner's mark" next to anything that has a status: a tick, an ellipsis, a flag or a cross.
const PILL_STYLES = {
  ok: ['border-tick text-tick-dark bg-tick-wash', '\u2713'],
  info: ['border-info text-info bg-info-wash', '\u2026'],
  warn: ['border-flag text-flag bg-flag-wash', '!'],
  bad: ['border-error text-error bg-error-wash', '\u2717'],
  neutral: ['border-rule text-ink-soft bg-surface', '\u2022'],
};

export function StatusPill({ status }) {
  if (!status) return <span className="text-ink-soft">-</span>;
  const [style, mark] = PILL_STYLES[status.tone] || PILL_STYLES.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-bold ${style}`}>
      <span aria-hidden="true">{mark}</span>
      {status.label}
    </span>
  );
}

export function Spinner({ label = 'Loading' }) {
  return (
    <div role="status" className="flex items-center gap-3 text-sm text-ink-soft">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-rule border-t-tick" aria-hidden="true" />
      {label}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-3">{actions}</div>}
    </div>
  );
}