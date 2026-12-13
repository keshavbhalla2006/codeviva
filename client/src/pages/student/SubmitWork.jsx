import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { formatDateTime, isPast, typeLabel } from '../../lib/format.js';
import { Button, Field, Notice, PageHeader, Spinner, inputClass } from '../../components/ui.jsx';

const MAX_CHARS = 100000; // same limit as the server
const CODE_FILES = '.java,.js,.py,.cpp,.c,.h,.txt,.md';
const TEXT_FILES = '.txt,.md';
const POLL_MS = 2000;
const MAX_POLLS = 60; // about 2 minutes

export default function SubmitWork() {
  const { id } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [submission, setSubmission] = useState(null); // { id, status }
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stalled, setStalled] = useState(false);

  // Load the assignment and any submission this student already made for it
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [a, mine] = await Promise.all([api.get(`/api/assignments/${id}`), api.get('/api/submissions/mine')]);
        if (cancelled) return;
        setAssignment(a.data.assignment);
        const existing = mine.data.submissions.find((s) => s.assignment_id === Number(id));
        if (existing) {
          const { data } = await api.get(`/api/submissions/${existing.id}`);
          if (cancelled) return;
          setSubmission({ id: data.submission.id, status: data.submission.status });
          setContent(data.submission.content);
          setFileName(data.submission.file_name || '');
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // While the AI is analysing the submission, check its status every 2 seconds
  const submissionId = submission && submission.id;
  const status = submission && submission.status;
  useEffect(() => {
    if (status !== 'analyzing') return undefined;
    let polls = 0;
    const timer = setInterval(async () => {
      polls += 1;
      try {
        const { data } = await api.get(`/api/submissions/${submissionId}`);
        if (data.submission.status !== 'analyzing') {
          setSubmission((s) => ({ ...s, status: data.submission.status }));
          clearInterval(timer);
        }
      } catch {
        // ignore one failed check, the next one may work
      }
      if (polls >= MAX_POLLS) {
        setStalled(true);
        clearInterval(timer);
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [submissionId, status]);

  async function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError('');
    const text = await file.text();
    if (text.length > MAX_CHARS) {
      setError(`That file is too long (${text.length} characters). The limit is ${MAX_CHARS}.`);
      return;
    }
    setContent(text);
    setFileName(file.name);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setStalled(false);
    if (!content.trim()) return setError('Add your work before submitting.');
    if (content.length > MAX_CHARS) return setError(`Your work is too long. The limit is ${MAX_CHARS} characters.`);

    setSaving(true);
    try {
      const body = { content, file_name: fileName || undefined };
      const res = submission
        ? await api.put(`/api/submissions/${submission.id}`, body)
        : await api.post(`/api/assignments/${id}/submissions`, body);
      setSubmission({ id: res.data.submission.id, status: res.data.submission.status });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function retry() {
    setError('');
    try {
      await api.post(`/api/submissions/${submission.id}/analyze`);
      setSubmission((s) => ({ ...s, status: 'analyzing' }));
      setStalled(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (loading) return <Spinner label="Loading assignment" />;
  if (!assignment) return <Notice>{error || 'Assignment not found.'}</Notice>;

  const closed = isPast(assignment.deadline);
  const isCode = assignment.submission_type === 'code';
  const upload = assignment.submission_mode === 'upload';

  return (
    <>
      <Link to="/student" className="mb-4 inline-block text-sm font-bold text-tick-dark underline">
        Back to my assignments
      </Link>
      <PageHeader
        title={assignment.title}
        subtitle={`${typeLabel(assignment)}. Deadline: ${formatDateTime(assignment.deadline)}. ${assignment.max_questions} viva questions.`}
      />

      <section className="mb-8 grid gap-6 text-sm sm:grid-cols-2">
        <div>
          <h2 className="mb-1 text-lg">What to do</h2>
          <p className="whitespace-pre-wrap text-ink-soft">{assignment.description || 'No description.'}</p>
        </div>
        <div>
          <h2 className="mb-1 text-lg">Requirements</h2>
          <p className="whitespace-pre-wrap text-ink-soft">{assignment.requirements || 'No requirements listed.'}</p>
        </div>
      </section>

      {submission && (
        <section className="mb-8">
          {submission.status === 'analyzing' && !stalled && (
            <div className="rounded-lg border border-info bg-info-wash px-5 py-4">
              <Spinner label="We are reading your submission. This usually takes a few seconds." />
            </div>
          )}
          {submission.status === 'analyzing' && stalled && (
            <div className="space-y-3 rounded-lg border border-flag bg-flag-wash px-5 py-4 text-sm text-flag">
              <p>This is taking longer than expected.</p>
              <Button onClick={retry}>Retry analysis</Button>
            </div>
          )}
          {submission.status === 'analyzed' && (
            <div className="space-y-3 rounded-lg border border-tick bg-tick-wash px-5 py-4">
              <p className="font-bold text-tick-dark">Your submission is ready. You can start your viva now.</p>
              <p className="text-sm text-ink-soft">
                Once you start, you cannot change your submission. You can leave and come back: the viva resumes where you stopped.
              </p>
              <Link to={`/student/viva/${submission.id}`} className="inline-block rounded-md bg-tick px-4 py-2 text-sm font-bold text-white hover:bg-tick-dark">
                Start or resume viva
              </Link>
            </div>
          )}
          {submission.status === 'failed' && (
            <div className="space-y-3 rounded-lg border border-error bg-error-wash px-5 py-4 text-sm text-error">
              <p>We could not analyse your submission. This is usually temporary.</p>
              <Button onClick={retry}>Retry analysis</Button>
            </div>
          )}
        </section>
      )}

      <Notice>{error}</Notice>

      {closed ? (
        <Notice tone="warn">The deadline has passed, so submissions are closed.</Notice>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-5 rounded-lg border border-rule bg-surface p-6">
          <h2 className="text-xl">{submission ? 'Replace your submission' : 'Your submission'}</h2>
          {submission && (
            <p className="text-sm text-ink-soft">You can resubmit until you start the viva. A new submission is analysed again.</p>
          )}

          {upload ? (
            <>
              <Field label="Choose a file" htmlFor="file" hint={`Accepted: ${(isCode ? CODE_FILES : TEXT_FILES).replaceAll(',', ' ')}`}>
                <input id="file" type="file" accept={isCode ? CODE_FILES : TEXT_FILES} onChange={handleFile} className="block w-full text-sm" />
              </Field>
              {content && (
                <p className="text-sm text-ink-soft">
                  Ready to submit: <strong className="text-ink">{fileName || 'your file'}</strong> ({content.length} characters)
                </p>
              )}
            </>
          ) : (
            <Field label={isCode ? 'Your code' : 'Your text'} htmlFor="content" hint={`Up to ${MAX_CHARS.toLocaleString()} characters.`}>
              <textarea
                id="content"
                rows={isCode ? 18 : 14}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                spellCheck={!isCode}
                className={`${inputClass} ${isCode ? 'font-mono' : ''}`}
              />
            </Field>
          )}

          {!upload && isCode && (
            <Field label="File name (optional)" htmlFor="fname" hint="For example Stack.java">
              <input id="fname" value={fileName} onChange={(e) => setFileName(e.target.value)} className={inputClass} />
            </Field>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? 'Submitting...' : submission ? 'Resubmit' : 'Submit'}
          </Button>
        </form>
      )}
    </>
  );
}