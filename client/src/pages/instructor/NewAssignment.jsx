import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import AssignmentForm from '../../components/AssignmentForm.jsx';
import { PageHeader } from '../../components/ui.jsx';

export default function NewAssignment() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(payload) {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/api/assignments', payload);
      navigate(`/instructor/assignments/${data.assignment.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="New assignment" />
      <div className="max-w-2xl rounded-lg border border-rule bg-surface p-6">
        <AssignmentForm mode="create" onSubmit={handleSubmit} onCancel={() => navigate('/instructor')} busy={busy} serverError={error} />
      </div>
    </>
  );
}