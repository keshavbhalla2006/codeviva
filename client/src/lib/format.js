export const LANGUAGES = [
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'cpp', label: 'C++' },
  { value: 'c', label: 'C' },
];

export const languageLabel = (value) => (LANGUAGES.find((l) => l.value === value) || {}).label || value;

export const typeLabel = (assignment) =>
  assignment.submission_type === 'code' ? `Code (${languageLabel(assignment.language)})` : 'General';

export const formatDateTime = (iso, empty = 'No deadline') =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : empty;

export const percent = (n) => (n === null || n === undefined ? '-' : `${Math.round(n * 100)}%`);

// ISO date -> value for <input type="datetime-local"> in the user's own time zone
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const isPast = (iso) => Boolean(iso) && new Date(iso) < new Date();

// Status words and the colour tone each one gets
export const SUBMISSION_STATUS = {
  submitted: { tone: 'neutral', label: 'Submitted' },
  analyzing: { tone: 'info', label: 'Analyzing' },
  analyzed: { tone: 'ok', label: 'Ready for viva' },
  failed: { tone: 'bad', label: 'Analysis failed' },
};
export const VIVA_STATUS = {
  in_progress: { tone: 'info', label: 'In progress' },
  completed: { tone: 'ok', label: 'Completed' },
};
export const REPORT_STATUS = {
  pending: { tone: 'info', label: 'Generating' },
  ready: { tone: 'ok', label: 'Ready' },
  failed: { tone: 'bad', label: 'Failed' },
};