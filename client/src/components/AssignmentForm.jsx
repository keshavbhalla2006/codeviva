import { useState } from 'react';
import { LANGUAGES, languageLabel, toLocalInput } from '../lib/format.js';
import { Button, Field, Notice, inputClass } from './ui.jsx';

const EMPTY_CASE = { input: '', expected_output: '' };

// Used for both creating and editing an assignment.
// Type, mode and language are fixed after creation because submissions depend on them.
export default function AssignmentForm({ mode = 'create', initial, onSubmit, onCancel, busy, serverError }) {
  const editing = mode === 'edit';
  const [form, setForm] = useState({
    title: initial?.title || '',
    description: initial?.description || '',
    requirements: initial?.requirements || '',
    deadline: toLocalInput(initial?.deadline),
    submission_type: initial?.submission_type || 'code',
    submission_mode: initial?.submission_mode || 'editor',
    language: initial?.language || 'java',
    max_questions: initial?.max_questions ?? 6,
    viva_mode: initial?.viva_mode || 'text',
    test_cases: initial?.test_cases?.length ? initial.test_cases : [],
  });
  const [error, setError] = useState('');

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const isCode = form.submission_type === 'code';

  const updateCase = (index, field, value) =>
    setForm((f) => ({ ...f, test_cases: f.test_cases.map((c, i) => (i === index ? { ...c, [field]: value } : c)) }));
  const addCase = () => setForm((f) => ({ ...f, test_cases: [...f.test_cases, { ...EMPTY_CASE }] }));
  const removeCase = (index) => setForm((f) => ({ ...f, test_cases: f.test_cases.filter((_, i) => i !== index) }));

  function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (!form.title.trim()) return setError('Give the assignment a title.');
    const max = Number(form.max_questions);
    if (!Number.isInteger(max) || max < 3 || max > 15) return setError('Questions per viva must be a whole number from 3 to 15.');
    if (form.test_cases.length > 20) return setError('Use at most 20 test cases.');

    // Rows left completely empty are ignored
    const test_cases = form.test_cases.filter((c) => c.input.trim() || c.expected_output.trim());

    const payload = {
      title: form.title.trim(),
      description: form.description,
      requirements: form.requirements,
      max_questions: max,
      viva_mode: form.viva_mode,
      deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
    };
    if (isCode) payload.test_cases = test_cases;
    if (!editing) {
      payload.submission_type = form.submission_type;
      payload.submission_mode = form.submission_mode;
      if (isCode) payload.language = form.language;
    }
    onSubmit(payload);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <Notice>{error || serverError}</Notice>

      <Field label="Title" htmlFor="title">
        <input id="title" value={form.title} onChange={set('title')} className={inputClass} placeholder="Stack in Java" />
      </Field>

      <Field label="Description" htmlFor="description" hint="What students are asked to build or write.">
        <textarea id="description" rows={3} value={form.description} onChange={set('description')} className={inputClass} />
      </Field>

      <Field label="Requirements" htmlFor="requirements" hint="Anything the work must include. The examiner reads this too.">
        <textarea id="requirements" rows={3} value={form.requirements} onChange={set('requirements')} className={inputClass} />
      </Field>

      {editing ? (
        <p className="rounded-md border border-rule bg-paper px-4 py-3 text-sm text-ink-soft">
          Type: <strong className="text-ink">{isCode ? `Code (${languageLabel(form.language)})` : 'General'}</strong>. How
          students submit: <strong className="text-ink">{form.submission_mode === 'editor' ? 'Type in the editor' : 'Upload a file'}</strong>.
          These cannot change after creation.
        </p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1.5 text-sm font-bold">Submission type</legend>
            <div className="space-y-1.5 text-sm">
              {[['code', 'Code'], ['general', 'General (reports, essays)']].map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="type" value={value} checked={form.submission_type === value} onChange={set('submission_type')} className="accent-tick" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-bold">How students submit</legend>
            <div className="space-y-1.5 text-sm">
              {[['editor', 'Type or paste in the editor'], ['upload', 'Upload a text file']].map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="mode" value={value} checked={form.submission_mode === value} onChange={set('submission_mode')} className="accent-tick" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      {!editing && isCode && (
        <Field label="Language" htmlFor="language">
          <select id="language" value={form.language} onChange={set('language')} className={inputClass}>
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
      )}

      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Deadline" htmlFor="deadline" hint="Optional. Students cannot submit or resubmit after it.">
          <input id="deadline" type="datetime-local" value={form.deadline} onChange={set('deadline')} className={inputClass} />
        </Field>
        <Field label="Questions per viva" htmlFor="max_questions" hint="From 3 to 15. This is the session budget.">
          <input id="max_questions" type="number" min={3} max={15} value={form.max_questions} onChange={set('max_questions')} className={inputClass} />
        </Field>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={form.viva_mode === 'voice'}
          onChange={(e) => setForm((f) => ({ ...f, viva_mode: e.target.checked ? 'voice' : 'text' }))}
          className="mt-1 accent-tick"
        />
        <span>
          <span className="font-bold">Let students answer by voice</span>
          <br />
          <span className="text-ink-soft">
            Students can have questions read aloud and dictate answers with their browser&apos;s speech recognition (Chrome or
            Edge). They can still type, and they review the text before sending.
          </span>
        </span>
      </label>

      {isCode && (
        <section>
          <h3 className="text-lg">Test cases</h3>
          <p className="mb-3 text-sm text-ink-soft">
            Optional. Each case gives the program some input and the exact output it should print. They are used to score
            Functional Correctness when code execution is switched on, and students never see them.
          </p>
          <div className="space-y-3">
            {form.test_cases.map((c, i) => (
              <div key={i} className="grid gap-3 rounded-md border border-rule bg-surface p-3 sm:grid-cols-[1fr_1fr_auto]">
                <div>
                  <label htmlFor={`in-${i}`} className="mb-1 block text-xs font-bold">
                    Input {i + 1}
                  </label>
                  <textarea id={`in-${i}`} rows={2} value={c.input} onChange={(e) => updateCase(i, 'input', e.target.value)} className={`${inputClass} font-mono`} />
                </div>
                <div>
                  <label htmlFor={`out-${i}`} className="mb-1 block text-xs font-bold">
                    Expected output {i + 1}
                  </label>
                  <textarea id={`out-${i}`} rows={2} value={c.expected_output} onChange={(e) => updateCase(i, 'expected_output', e.target.value)} className={`${inputClass} font-mono`} />
                </div>
                <Button variant="danger" onClick={() => removeCase(i)} className="self-end px-3 py-1.5">
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <Button variant="secondary" onClick={addCase} className="mt-3" disabled={form.test_cases.length >= 20}>
            Add a test case
          </Button>
        </section>
      )}

      <div className="flex gap-3 border-t border-rule pt-6">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving...' : editing ? 'Save changes' : 'Create assignment'}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}