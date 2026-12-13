import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { Button, Notice, Spinner, inputClass } from '../../components/ui.jsx';

const MAX_ANSWER = 3000; // same limit as the server

export default function Viva() {
  const { submissionId } = useParams();
  const [phase, setPhase] = useState('loading'); // loading | intro | blocked | active | done
  const [info, setInfo] = useState(null); // { title, total }
  const [session, setSession] = useState(null);
  const [history, setHistory] = useState([]); // answered questions
  const [pending, setPending] = useState(null); // the question waiting for an answer
  const [draft, setDraft] = useState('');
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  // Load a short summary so the intro screen can name the assignment
  useEffect(() => {
    let cancelled = false;
    api
      .get(`/api/submissions/${submissionId}`)
      .then(({ data }) => {
        if (cancelled) return;
        const s = data.submission;
        setInfo({ title: s.Assignment.title, total: s.Assignment.max_questions });
        setPhase(s.status === 'analyzed' ? 'intro' : 'blocked');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setPhase('blocked');
      });
    return () => {
      cancelled = true;
    };
  }, [submissionId]);

  // Keep the newest question in view
  useEffect(() => {
    if (bottomRef.current && bottomRef.current.scrollIntoView) bottomRef.current.scrollIntoView({ block: 'end' });
  }, [history.length, phase]);

  // "Start" is safe to repeat: if a viva already exists the server returns it, so this also resumes.
  async function begin() {
    setStarting(true);
    setError('');
    try {
      const { data } = await api.post('/api/viva/start', { submission_id: Number(submissionId) });
      setSession(data.session);
      setHistory(data.history);
      setPending(data.pending_question);
      setPhase(data.session.status === 'completed' ? 'done' : 'active');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  async function send() {
    const answer = draft.trim();
    if (!answer) return setError('Write an answer before sending.');
    if (answer.length > MAX_ANSWER) return setError(`Your answer is too long. The limit is ${MAX_ANSWER} characters.`);

    setSending(true);
    setError('');
    try {
      const { data } = await api.post(`/api/viva/${session.id}/answer`, { answer });
      setHistory((h) => [...h, { order_index: pending.order_index, question: pending.text, answer }]);
      setDraft('');
      setSession((s) => ({ ...s, answered: data.progress.answered }));
      if (data.completed) {
        setPending(null);
        setPhase('done');
      } else {
        setPending(data.question);
      }
    } catch (err) {
      // Your typed answer stays in the box, so you can simply send it again
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !sending) {
      e.preventDefault();
      send();
    }
  }

  if (phase === 'loading') return <Spinner label="Loading your viva" />;

  if (phase === 'blocked') {
    return (
      <div className="max-w-xl space-y-4">
        <Notice tone="warn">{error || 'Your submission is not ready for a viva yet.'}</Notice>
        <Link to="/student" className="font-bold text-tick-dark underline">
          Back to my assignments
        </Link>
      </div>
    );
  }

  if (phase === 'intro') {
    return (
      <div className="max-w-2xl">
        <h1 className="text-3xl">Viva: {info.title}</h1>
        <p className="mt-3 text-ink-soft">
          You will be asked {info.total} questions about your own submission, one at a time. It works like a short oral exam,
          typed instead of spoken.
        </p>
        <ul className="mt-6 list-disc space-y-2 pl-5 text-sm">
          <li>Answer in your own words. Short, honest answers are fine, and so is saying you are not sure.</li>
          <li>Later questions depend on how you answer earlier ones.</li>
          <li>You will not see grades. Your instructor reads a report and makes the final decision.</li>
          <li>Your submission and answers are processed by an AI service to write and assess the questions.</li>
          <li>Once you begin, you cannot change your submission. If you leave, you can come back and carry on.</li>
        </ul>
        <div className="mt-6 space-y-4">
          <Notice>{error}</Notice>
          <Button onClick={begin} disabled={starting}>
            {starting ? 'Preparing your first question...' : 'Begin or resume viva'}
          </Button>
        </div>
      </div>
    );
  }

  const total = session.total;
  const current = session.answered + 1;
  const progress = Math.min(100, Math.round((session.answered / total) * 100));

  return (
    <div className="max-w-2xl">
      <div className="mb-8">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-2xl">Viva: {info.title}</h1>
          <p className="text-sm text-ink-soft">
            {phase === 'done' ? `${total} of ${total} answered` : `Question ${current} of ${total}`}
          </p>
        </div>
        <div className="mt-3 h-1.5 rounded-full bg-rule" role="img" aria-label={`${progress} percent complete`}>
          <div className="h-1.5 rounded-full bg-tick transition-all" style={{ width: `${phase === 'done' ? 100 : progress}%` }} />
        </div>
      </div>

      <ol className="space-y-8">
        {history.map((h) => (
          <li key={h.order_index}>
            <p className="text-xs font-bold text-ink-soft">Question {h.order_index}</p>
            <p className="mt-1 font-serif text-lg">{h.question}</p>
            <div className="mt-3 ml-auto max-w-[88%] whitespace-pre-wrap rounded-lg bg-tick-wash px-4 py-3 text-sm">{h.answer}</div>
          </li>
        ))}

        {phase === 'active' && pending && (
          <li>
            <p className="text-xs font-bold text-ink-soft">Question {pending.order_index}</p>
            <p className="mt-1 font-serif text-xl">{pending.text}</p>
            <div className="mt-4 space-y-3">
              <label htmlFor="answer" className="sr-only">
                Your answer
              </label>
              <textarea
                id="answer"
                rows={6}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending}
                placeholder="Type your answer here"
                className={inputClass}
              />
              <div className="flex items-center justify-between gap-4 text-sm text-ink-soft">
                <span>
                  {draft.length}/{MAX_ANSWER}. Press Ctrl+Enter to send.
                </span>
                <Button onClick={send} disabled={sending || !draft.trim()}>
                  {sending ? 'Sending...' : 'Send answer'}
                </Button>
              </div>
              {sending && <Spinner label="The examiner is reading your answer. This can take a few seconds." />}
              <Notice>{error}</Notice>
            </div>
          </li>
        )}
      </ol>

      {phase === 'done' && (
        <div className="mt-10 space-y-3 rounded-lg border border-tick bg-tick-wash px-6 py-5">
          <h2 className="text-xl">Viva complete</h2>
          <p className="text-sm text-ink-soft">
            Thank you. Your instructor will review a report of your answers. There is nothing more for you to do.
          </p>
          <Link to="/student" className="inline-block font-bold text-tick-dark underline">
            Back to my assignments
          </Link>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}