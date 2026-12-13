import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import {
  REPORT_STATUS,
  SUBMISSION_STATUS,
  VIVA_STATUS,
  formatDateTime,
  percent,
  typeLabel,
} from '../../lib/format.js';
import AssignmentForm from '../../components/AssignmentForm.jsx';
import { Button, Notice, PageHeader, Spinner, StatusPill } from '../../components/ui.jsx';

export default function AssignmentDetail() {
  const { id } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [submissions, setSubmissions] = useState(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');

  const loadAssignment = useCallback(async () => {
    const { data } = await api.get(`/api/assignments/${id}`);
    setAssignment(data.assignment);
  }, [id]);

  const loadSubmissions = useCallback(async () => {
    const { data } = await api.get(`/api/assignments/${id}/submissions`);
    setSubmissions(data.submissions);
  }, [id]);

  useEffect(() => {
    Promise.all([loadAssignment(), loadSubmissions()]).catch((err) => setError(errorMessage(err)));
  }, [loadAssignment, loadSubmissions]);

  // While anything is still being analysed or a report is being written, refresh the table every 8 seconds
  useEffect(() => {
    if (!submissions) return undefined;
    const busy = submissions.some((s) => s.status === 'analyzing' || (s.viva && s.viva.report_status === 'pending'));
    if (!busy) return undefined;
    const timer = setInterval(() => loadSubmissions().catch(() => {}), 8000);
    return () => clearInterval(timer);
  }, [submissions, loadSubmissions]);

  async function handleSave(payload) {
    setSaving(true);
    setFormError('');
    try {
      await api.put(`/api/assignments/${id}`, payload);
      await loadAssignment();
      setEditing(false);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function retryAnalysis(submissionId) {
    try {
      await api.post(`/api/submissions/${submissionId}/analyze`);
      await loadSubmissions();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (error && !assignment) return <Notice>{error}</Notice>;
  if (!assignment) return <Spinner label="Loading assignment" />;

  return (
    <>
      <PageHeader
        title={assignment.title}
        subtitle={`${typeLabel(assignment)}. Deadline: ${formatDateTime(assignment.deadline)}. ${assignment.max_questions} questions per viva.`}
        actions={
          !editing && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit assignment
            </Button>
          )
        }
      />
      <Notice>{error}</Notice>

      {editing ? (
        <div className="mb-10 max-w-2xl rounded-lg border border-rule bg-surface p-6">
          <AssignmentForm mode="edit" initial={assignment} onSubmit={handleSave} onCancel={() => setEditing(false)} busy={saving} serverError={formError} />
        </div>
      ) : (
        <section className="mb-10 grid gap-6 text-sm sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-lg">Description</h2>
            <p className="whitespace-pre-wrap text-ink-soft">{assignment.description || 'No description.'}</p>
          </div>
          <div>
            <h2 className="mb-1 text-lg">Requirements</h2>
            <p className="whitespace-pre-wrap text-ink-soft">{assignment.requirements || 'No requirements listed.'}</p>
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-2xl">Submissions</h2>
          <Button variant="secondary" onClick={() => loadSubmissions().catch((err) => setError(errorMessage(err)))}>
            Refresh
          </Button>
        </div>

        {!submissions && <Spinner label="Loading submissions" />}
        {submissions && submissions.length === 0 && (
          <p className="rounded-lg border border-dashed border-rule bg-surface px-6 py-10 text-center text-ink-soft">
            Nobody has submitted yet.
          </p>
        )}

        {submissions && submissions.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-rule bg-paper text-ink-soft">
                <tr>
                  <th className="px-4 py-3 font-bold">Student</th>
                  <th className="px-4 py-3 font-bold">Submission</th>
                  <th className="px-4 py-3 font-bold">Viva</th>
                  <th className="px-4 py-3 font-bold">Report</th>
                  <th className="px-4 py-3 text-right font-bold">Score</th>
                  <th className="px-4 py-3 text-right font-bold">Flags</th>
                  <th className="px-4 py-3 text-right font-bold">Tests</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {submissions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold">{s.student.name}</div>
                      <div className="text-ink-soft">{s.student.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={SUBMISSION_STATUS[s.status]} />
                    </td>
                    <td className="px-4 py-3">
                      {s.viva ? <StatusPill status={VIVA_STATUS[s.viva.status]} /> : <span className="text-ink-soft">Not started</span>}
                    </td>
                    <td className="px-4 py-3">
                      {s.viva && s.viva.report_status ? <StatusPill status={REPORT_STATUS[s.viva.report_status]} /> : <span className="text-ink-soft">-</span>}
                    </td>
                    <td className="px-4 py-3 text-right">{s.viva ? percent(s.viva.overall_score) : '-'}</td>
                    <td className="px-4 py-3 text-right">
                      {s.viva && s.viva.flag_count > 0 ? <StatusPill status={{ tone: 'warn', label: String(s.viva.flag_count) }} /> : s.viva ? '0' : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">{percent(s.test_pass_rate)}</td>
                    <td className="px-4 py-3 text-right">
                      {s.status === 'failed' && (
                        <Button variant="secondary" onClick={() => retryAnalysis(s.id)} className="px-3 py-1.5">
                          Retry analysis
                        </Button>
                      )}
                      {s.viva && s.viva.status === 'completed' && (
                        <Link to={`/instructor/reports/${s.viva.session_id}`} className="font-bold text-tick-dark underline">
                          Open report
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}