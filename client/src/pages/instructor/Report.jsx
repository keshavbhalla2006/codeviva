import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { formatDateTime, percent } from '../../lib/format.js';
import { Button, Notice, Spinner, StatusPill } from '../../components/ui.jsx';

const CLASS_PILL = {
  strong: { tone: 'ok', label: 'Strong' },
  partial: { tone: 'neutral', label: 'Partial' },
  weak: { tone: 'bad', label: 'Weak' },
};
const TYPE_LABEL = {
  base: 'Opening question',
  deeper: 'Deeper follow-up',
  clarifying: 'Clarifying follow-up',
  foundational: 'Foundational question',
  execution: 'Execution check',
};

function ScoreBar({ value }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-3">
      <div className="h-2 w-28 rounded-full bg-rule" role="img" aria-label={`${pct} percent`}>
        <div className="h-2 rounded-full bg-tick" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-sm font-bold">{pct}%</span>
    </div>
  );
}

export default function Report() {
  const { sessionId } = useParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [work, setWork] = useState(null); // the submitted work, loaded when the instructor opens it

  const load = useCallback(async () => {
    const { data } = await api.get(`/api/reports/${sessionId}`);
    setReport(data.report);
  }, [sessionId]);

  useEffect(() => {
    load().catch((err) => setError(errorMessage(err)));
  }, [load]);

  // While the report is being written, check again every 3 seconds
  useEffect(() => {
    if (!report || report.report_status !== 'pending') return undefined;
    const timer = setInterval(() => load().catch(() => { }), 3000);
    return () => clearInterval(timer);
  }, [report, load]);

  async function regenerate() {
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/reports/${sessionId}/regenerate`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openWork(e) {
    if (!e.target.open || work) return;
    try {
      const { data } = await api.get(`/api/submissions/${report.submission.id}`);
      setWork(data.submission.content);
    } catch (err) {
      setWork(`Could not load the submission: ${errorMessage(err)}`);
    }
  }

  if (error && !report) return <Notice>{error}</Notice>;
  if (!report) return <Spinner label="Loading report" />;

  const { assessment, dimensions, student, assignment } = report;

  return (
    <>
      <Link to={`/instructor/assignments/${assignment.id}`} className="mb-4 inline-block text-sm font-bold text-tick-dark underline">
        Back to {assignment.title}
      </Link>
      <h1 className="text-3xl">{student.name}</h1>
      <p className="mt-1 text-ink-soft">
        {student.email}. {assignment.title}. Finished {formatDateTime(report.session.completed_at, 'in progress')}.{' '}
        {report.session.answered} of {report.session.total} questions answered.
      </p>

      <div className="mt-6 space-y-6">
        <Notice tone="info">{report.notice}</Notice>
        <Notice>{error}</Notice>

        {report.report_status === 'pending' && (
          <div className="rounded-lg border border-info bg-info-wash px-5 py-4">
            <Spinner label="Writing the report. This page updates by itself." />
          </div>
        )}

        {(report.report_status === 'failed' || report.report_status === 'missing') && (
          <div className="space-y-3 rounded-lg border border-error bg-error-wash px-5 py-4 text-sm text-error">
            <p>The report could not be generated{report.report_error ? `: ${report.report_error}` : '.'}</p>
            <Button onClick={regenerate} disabled={busy}>
              {busy ? 'Starting...' : 'Generate the report again'}
            </Button>
          </div>
        )}

        {assessment && (
          <>
            <section className="grid gap-6 rounded-lg border border-rule bg-surface p-6 sm:grid-cols-[auto_1fr]">
              <div>
                <p className="text-sm font-bold text-ink-soft">Overall</p>
                <p className="font-serif text-5xl">{percent(assessment.overall_score)}</p>
                <p className="mt-1 max-w-40 text-xs text-ink-soft">Average of the dimensions that could be assessed</p>
              </div>
              <div className="space-y-3 text-sm">
                <p>{assessment.summary}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <h3 className="text-base">Strengths</h3>
                    <ul className="list-disc pl-5 text-ink-soft">
                      {assessment.strengths.length ? assessment.strengths.map((s) => <li key={s}>{s}</li>) : <li>None noted</li>}
                    </ul>
                  </div>
                  <div>
                    <h3 className="text-base">Weak areas</h3>
                    <ul className="list-disc pl-5 text-ink-soft">
                      {assessment.weak_areas.length ? assessment.weak_areas.map((s) => <li key={s}>{s}</li>) : <li>None noted</li>}
                    </ul>
                  </div>
                </div>
              </div>
            </section>

            {assessment.flags.length > 0 && (
              <section>
                <h2 className="mb-2 text-2xl">For your review</h2>
                <ul className="space-y-2">
                  {assessment.flags.map((f, i) => (
                    <li key={i} className="rounded-md border-l-4 border-flag bg-flag-wash px-4 py-3 text-sm text-flag">
                      {f.question ? `Question ${f.question}: ` : ''}
                      {f.message}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h2 className="mb-2 text-2xl">Dimensions</h2>
              <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-rule bg-paper text-ink-soft">
                    <tr>
                      <th className="px-4 py-3 font-bold">Dimension</th>
                      <th className="px-4 py-3 font-bold">Score</th>
                      <th className="px-4 py-3 font-bold">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule align-top">
                    {dimensions.map((d) => (
                      <tr key={d.dimension}>
                        <td className="px-4 py-3 font-bold">{d.dimension}</td>
                        <td className="px-4 py-3">{d.score === null ? <span className="text-ink-soft">Not assessed</span> : <ScoreBar value={d.score} />}</td>
                        <td className="px-4 py-3 text-ink-soft">{d.evidence_text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <section>
          <h2 className="mb-2 text-2xl">Topics covered</h2>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {report.topics.map((t) => (
              <li key={t.name} className="flex justify-between rounded-md border border-rule bg-surface px-4 py-2">
                <span className="font-bold">{t.name}</span>
                <span className="text-ink-soft">
                  {t.asked === 0 ? 'Not asked' : `${t.asked} asked, deepest strong level ${t.depth_reached}`}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-2xl">Transcript</h2>
          {report.transcript.some((t) => t.input_mode === 'voice') && (
            <p className="mb-3 text-sm text-ink-soft">
              Answers marked Dictated were spoken and transcribed by the student&apos;s browser, so some spelling mistakes may come
              from the transcription.
            </p>
          )}
          <ol className="space-y-4">
            {report.transcript.map((t) => (
              <li key={t.n} className="rounded-lg border border-rule bg-surface p-5">
                <div className="mb-2 flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-bold text-ink-soft">
                    Question {t.n}. {t.topic}. {TYPE_LABEL[t.type] || t.type}, level {t.depth}
                  </span>
                  <StatusPill status={CLASS_PILL[t.classification]} />
                  <span className="font-bold">{percent(t.score)}</span>
                  {t.consistency === 'inconsistent' && <StatusPill status={{ tone: 'warn', label: 'Inconsistent with submission' }} />}
                  {t.input_mode === 'voice' && <StatusPill status={{ tone: 'info', label: 'Dictated' }} />}
                </div>
                <p className="font-serif text-lg">{t.question}</p>
                <p className="mt-3 whitespace-pre-wrap rounded-md bg-paper px-4 py-3 text-sm">{t.answer}</p>
                {t.feedback && <p className="mt-3 text-sm text-ink-soft">Grader note: {t.feedback}</p>}
                {t.consistency === 'inconsistent' && t.consistency_note && (
                  <p className="mt-1 text-sm text-flag">Inconsistency: {t.consistency_note}</p>
                )}
              </li>
            ))}
          </ol>
        </section>

        <details onToggle={openWork} className="rounded-lg border border-rule bg-surface p-5">
          <summary className="cursor-pointer text-lg font-bold">Submitted work</summary>
          <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-paper p-4 font-mono text-sm">
            {work === null ? 'Loading...' : work}
          </pre>
        </details>
      </div>
    </>
  );
}