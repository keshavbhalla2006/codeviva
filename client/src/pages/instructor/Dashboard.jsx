import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { formatDateTime, typeLabel } from '../../lib/format.js';
import { Notice, PageHeader, Spinner } from '../../components/ui.jsx';

export default function InstructorDashboard() {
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
      <PageHeader
        title="Assignments"
        subtitle="Create an assignment, let students submit, then review the viva reports."
        actions={
          <Link to="/instructor/assignments/new" className="rounded-md bg-tick px-4 py-2 text-sm font-bold text-white hover:bg-tick-dark">
            New assignment
          </Link>
        }
      />
      <Notice>{error}</Notice>
      {!assignments && !error && <Spinner label="Loading assignments" />}

      {assignments && assignments.length === 0 && (
        <div className="rounded-lg border border-dashed border-rule bg-surface px-6 py-12 text-center">
          <p className="font-serif text-xl">No assignments yet</p>
          <p className="mt-1 text-ink-soft">Create your first one so students have something to submit.</p>
        </div>
      )}

      {assignments && assignments.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-rule bg-paper text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-bold">Title</th>
                <th className="px-4 py-3 font-bold">Type</th>
                <th className="px-4 py-3 font-bold">Deadline</th>
                <th className="px-4 py-3 text-right font-bold">Submissions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {assignments.map((a) => (
                <tr key={a.id} className="hover:bg-paper/60">
                  <td className="px-4 py-3">
                    <Link to={`/instructor/assignments/${a.id}`} className="font-bold text-tick-dark underline">
                      {a.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{typeLabel(a)}</td>
                  <td className="px-4 py-3">{formatDateTime(a.deadline)}</td>
                  <td className="px-4 py-3 text-right">{a.submission_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}