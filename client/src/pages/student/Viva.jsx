import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api.js';
import { SPEECH_LANG, canSpeak, getRecognitionClass, speak, speechErrorMessage, stopSpeaking } from '../../lib/speech.js';
import { Button, Notice, Spinner, inputClass } from '../../components/ui.jsx';

const MAX_ANSWER = 3000; // same limit as the server

export default function Viva() {
  const { submissionId } = useParams();
  const [phase, setPhase] = useState('loading'); // loading | intro | blocked | active | done
  const [info, setInfo] = useState(null); // { title, total, voice }
  const [session, setSession] = useState(null);
  const [history, setHistory] = useState([]); // answered questions
  const [pending, setPending] = useState(null); // the question waiting for an answer
  const [draft, setDraft] = useState('');
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // Voice (only when the instructor allowed it)
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState(''); // words the browser is still working out
  const [usedVoice, setUsedVoice] = useState(false); // was any of this answer dictated?
  const [readAloud, setReadAloud] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);

  // Load a short summary so the intro screen can name the assignment
  useEffect(() => {
    let cancelled = false;
    api
      .get(`/api/submissions/${submissionId}`)
      .then(({ data }) => {
        if (cancelled) return;
        const s = data.submission;
        setInfo({ title: s.Assignment.title, total: s.Assignment.max_questions, voice: s.Assignment.viva_mode === 'voice' });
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

  // Read each new question aloud, if the student asked for that
  const pendingId = pending ? pending.id : null;
  const voiceAllowed = Boolean(info && info.voice);
  useEffect(() => {
    if (voiceAllowed && readAloud && pending) speak(pending.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingId, readAloud, voiceAllowed]);

  // Stop the microphone and the voice if the student leaves the page
  useEffect(
    () => () => {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      }
      stopSpeaking();
    },
    []
  );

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

  function startDictation() {
    const Recognition = getRecognitionClass();
    if (!Recognition) return;
    setSpeechError('');
    stopSpeaking(); // do not talk over the student
    const recognition = new Recognition();
    recognition.lang = SPEECH_LANG;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interimText += result[0].transcript;
      }
      if (finalText.trim()) {
        setDraft((d) => `${d.trimEnd()}${d.trim() ? ' ' : ''}${finalText.trim()}`);
        setUsedVoice(true);
      }
      setInterim(interimText);
    };
    recognition.onerror = (event) => setSpeechError(speechErrorMessage(event.error));
    recognition.onend = () => {
      setListening(false);
      setInterim('');
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setSpeechError(speechErrorMessage(''));
    }
  }

  function stopDictation() {
    if (recognitionRef.current) recognitionRef.current.stop();
  }

  async function send() {
    const answer = draft.trim();
    if (!answer) return setError('Write an answer before sending.');
    if (answer.length > MAX_ANSWER) return setError(`Your answer is too long. The limit is ${MAX_ANSWER} characters.`);

    stopDictation();
    setSending(true);
    setError('');
    try {
      const { data } = await api.post(`/api/viva/${session.id}/answer`, {
        answer,
        input_mode: voiceAllowed && usedVoice ? 'voice' : 'text',
      });
      setHistory((h) => [...h, { order_index: pending.order_index, question: pending.text, answer }]);
      setDraft('');
      setUsedVoice(false);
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
          {info.voice ? ' and you can type or speak your answers.' : ' typed instead of spoken.'}
        </p>
        <ul className="mt-6 list-disc space-y-2 pl-5 text-sm">
          <li>Answer in your own words. Short, honest answers are fine, and so is saying you are not sure.</li>
          <li>Later questions depend on how you answer earlier ones.</li>
          <li>You will not see grades. Your instructor reads a report and makes the final decision.</li>
          <li>Your submission and answers are processed by an AI service to write and assess the questions.</li>
          <li>Once you begin, you cannot change your submission. If you leave, you can come back and carry on.</li>
          {info.voice && (
            <li>
              Voice is optional. Dictation uses your browser&apos;s speech service (Chrome or Edge), which may process your
              audio. You check and edit the text before you send it, and you can always type instead.
            </li>
          )}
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
  const recognitionSupported = Boolean(getRecognitionClass());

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

            {voiceAllowed && canSpeak() && (
              <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                <Button variant="secondary" onClick={() => speak(pending.text)} className="px-3 py-1.5">
                  Listen to the question
                </Button>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} className="accent-tick" />
                  Read each new question aloud
                </label>
              </div>
            )}

            <div className="mt-4 space-y-3">
              <label htmlFor="answer" className="sr-only">
                Your answer
              </label>
              <textarea
                id="answer"
                rows={6}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (!e.target.value.trim()) setUsedVoice(false);
                }}
                onKeyDown={handleKeyDown}
                disabled={sending}
                placeholder={voiceAllowed ? 'Type your answer here, or use Dictate' : 'Type your answer here'}
                className={inputClass}
              />

              {voiceAllowed && (
                <div className="space-y-2">
                  {recognitionSupported ? (
                    <Button
                      variant={listening ? 'danger' : 'secondary'}
                      onClick={listening ? stopDictation : startDictation}
                      disabled={sending}
                      aria-pressed={listening}
                    >
                      {listening ? 'Stop dictating' : 'Dictate your answer'}
                    </Button>
                  ) : (
                    <Notice tone="info">Dictation is not available in this browser. Use Chrome or Edge, or type your answer.</Notice>
                  )}
                  {listening && (
                    <p className="text-sm text-ink-soft">
                      Listening... {interim && <em>{interim}</em>}
                    </p>
                  )}
                  {usedVoice && !listening && (
                    <p className="text-sm text-ink-soft">Check the text before sending: speech recognition can mishear technical words.</p>
                  )}
                  <Notice tone="warn">{speechError}</Notice>
                </div>
              )}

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