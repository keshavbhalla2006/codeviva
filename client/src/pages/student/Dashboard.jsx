import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { SUBMISSION_STATUS, formatDateTime, isPast, typeLabel } from '../../lib/format.js';
import { Notice, PageHeader, Spinner, StatusPill } from '../../components/ui.jsx';

export default function StudentDashboard() {
  const [assignments, setAssignments] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/api/assignments')
      .then(({ data }) => setAssignments(data.assignments))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  return (
    <>
      <PageHeader title="My assignments" subtitle="Submit your work, then take a short viva about it." />
      <Notice>{error}</Notice>
      {!assignments && !error && <Spinner label="Loading assignments" />}

      {assignments && assignments.length === 0 && (
        <div className="rounded-lg border border-dashed border-rule bg-surface px-6 py-12 text-center">
          <p className="font-serif text-xl">Nothing to do yet</p>
          <p className="mt-1 text-ink-soft">When an instructor posts an assignment, it will appear here.</p>
        </div>
      )}

      {assignments && assignments.length > 0 && (
        <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
          {assignments.map((a) => {
            const closed = isPast(a.deadline);
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <Link to={`/student/assignments/${a.id}`} className="text-lg font-bold text-tick-dark underline">
                    {a.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    {typeLabel(a)}. From {a.instructor ? a.instructor.name : 'your instructor'}. Deadline: {formatDateTime(a.deadline)}
                    {closed ? ' (closed)' : ''}
                  </p>
                </div>
                {a.my_submission ? (
                  <StatusPill status={SUBMISSION_STATUS[a.my_submission.status]} />
                ) : (
                  <span className="text-sm text-ink-soft">Not submitted</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}