import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../src/lib/api.js', () => {
  const api = { get: vi.fn(), post: vi.fn(), put: vi.fn() };
  const store = {};
  return {
    api,
    tokens: { get access() { return store.a || null; }, get refresh() { return store.r || null; }, set(a, r) { store.a = a; store.r = r; }, clear() { store.a = null; store.r = null; } },
    setAuthFailureHandler: () => { },
    errorMessage: (e) => (e && e.response && e.response.data && e.response.data.message) || 'Something went wrong. Please try again.',
  };
});
import { api, tokens } from '../src/lib/api.js';
import { AuthProvider } from '../src/context/AuthContext.jsx';
import App from '../src/App.jsx';
import AssignmentForm from '../src/components/AssignmentForm.jsx';

const renderApp = (path) => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const loginAs = (user) => { tokens.set('a', 'r'); api.get.mockImplementation((url) => (url === '/api/auth/me' ? Promise.resolve({ data: { user } }) : routes(url))); };
let routes = () => Promise.reject(new Error('unmocked'));
const instructor = { id: 1, name: 'Ira', email: 'i@x.com', role: 'instructor' };
const student = { id: 2, name: 'Sam', email: 's@x.com', role: 'student' };

beforeEach(() => { vi.clearAllMocks(); tokens.clear(); routes = () => Promise.reject(new Error('unmocked')); });

describe('auth screens', () => {
  it('redirects a logged-out visitor to login', async () => {
    renderApp('/student');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('logs in, shows server errors, then lands on the role home', async () => {
    api.post.mockRejectedValueOnce({ response: { data: { message: 'Invalid credentials' } } });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), 'a@b.com');
    await user.type(screen.getByLabelText('Password'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid credentials');

    api.post.mockResolvedValueOnce({ data: { user: student, accessToken: 'a', refreshToken: 'r' } });
    api.get.mockImplementation(() => Promise.resolve({ data: { assignments: [] } }));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'My assignments' })).toBeInTheDocument();
    expect(tokens.access).toBe('a');
  });

  it('register: instructor code field appears only for instructors; short password blocked', async () => {
    renderApp('/register');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Create your account' });
    expect(screen.queryByLabelText('Instructor signup code')).toBeNull();
    await user.click(screen.getByLabelText('Instructor'));
    expect(screen.getByLabelText('Instructor signup code')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Full name'), 'Ira');
    await user.type(screen.getByLabelText('Email'), 'i@x.com');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.type(screen.getByLabelText('Instructor signup code'), 'code');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 8 characters');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('a student cannot open instructor pages', async () => {
    loginAs(student); routes = () => Promise.resolve({ data: { assignments: [] } });
    renderApp('/instructor');
    expect(await screen.findByRole('heading', { name: 'My assignments' })).toBeInTheDocument();
  });
});

describe('AssignmentForm', () => {
  it('builds the create payload (code, test cases, deadline) and ignores empty test rows', async () => {
    const onSubmit = vi.fn();
    render(<AssignmentForm mode="create" onSubmit={onSubmit} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Create assignment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('title');
    await user.type(screen.getByLabelText('Title'), 'Stack in Java');
    await user.click(screen.getByRole('button', { name: 'Add a test case' }));
    await user.click(screen.getByRole('button', { name: 'Add a test case' }));
    await user.type(screen.getByLabelText('Input 1'), '1');
    await user.type(screen.getByLabelText('Expected output 1'), '2');
    await user.click(screen.getByRole('button', { name: 'Create assignment' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const p = onSubmit.mock.calls[0][0];
    expect(p).toMatchObject({ title: 'Stack in Java', submission_type: 'code', submission_mode: 'editor', language: 'java', max_questions: 6, deadline: null });
    expect(p.test_cases).toEqual([{ input: '1', expected_output: '2' }]);
  });

  it('general type hides language and test cases; validates question budget', async () => {
    const onSubmit = vi.fn();
    render(<AssignmentForm mode="create" onSubmit={onSubmit} />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/General/));
    expect(screen.queryByLabelText('Language')).toBeNull();
    expect(screen.queryByText('Test cases')).toBeNull();
    await user.type(screen.getByLabelText('Title'), 'Report');
    const q = screen.getByLabelText('Questions per viva'); await user.clear(q); await user.type(q, '2');
    await user.click(screen.getByRole('button', { name: 'Create assignment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('3 to 15');
    await user.clear(q); await user.type(q, '5');
    await user.click(screen.getByRole('button', { name: 'Create assignment' }));
    const p = onSubmit.mock.calls[0][0];
    expect(p.submission_type).toBe('general'); expect(p.language).toBeUndefined(); expect(p.test_cases).toBeUndefined();
  });

  it('edit mode does not send immutable fields', async () => {
    const onSubmit = vi.fn();
    render(<AssignmentForm mode="edit" initial={{ title: 'T', description: 'd', requirements: 'r', submission_type: 'code', submission_mode: 'upload', language: 'java', max_questions: 5, deadline: '2030-01-01T10:00:00.000Z', test_cases: [{ input: 'a', expected_output: 'b' }] }} onSubmit={onSubmit} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save changes' }));
    const p = onSubmit.mock.calls[0][0];
    expect(p.submission_type).toBeUndefined(); expect(p.language).toBeUndefined(); expect(p.submission_mode).toBeUndefined();
    expect(p.test_cases).toEqual([{ input: 'a', expected_output: 'b' }]);
    expect(p.deadline).toBe('2030-01-01T10:00:00.000Z');
  });
});

describe('instructor pages', () => {
  it('lists assignments', async () => {
    loginAs(instructor);
    routes = () => Promise.resolve({ data: { assignments: [{ id: 3, title: 'Stack in Java', submission_type: 'code', language: 'java', deadline: null, submission_count: 4 }] } });
    renderApp('/instructor');
    const link = await screen.findByRole('link', { name: 'Stack in Java' });
    expect(link).toHaveAttribute('href', '/instructor/assignments/3');
    expect(screen.getByText('Code (Java)')).toBeInTheDocument();
  });

  it('assignment detail shows submissions with viva/report columns and a report link', async () => {
    loginAs(instructor);
    routes = (url) => {
      if (url === '/api/assignments/3') return Promise.resolve({ data: { assignment: { id: 3, title: 'Stack', submission_type: 'code', language: 'java', max_questions: 5, deadline: null, description: 'D', requirements: 'R' } } });
      if (url === '/api/assignments/3/submissions') return Promise.resolve({
        data: {
          submissions: [
            { id: 1, status: 'analyzed', test_pass_rate: 0.5, student: { name: 'Sam', email: 's@x.com' }, viva: { session_id: 9, status: 'completed', report_status: 'ready', overall_score: 0.83, flag_count: 2 } },
            { id: 2, status: 'failed', test_pass_rate: null, student: { name: 'Pia', email: 'p@x.com' }, viva: null },
          ]
        }
      });
    };
    renderApp('/instructor/assignments/3');
    const row = (await screen.findByText('Sam')).closest('tr');
    expect(within(row).getByText('83%')).toBeInTheDocument();
    expect(within(row).getByText('50%')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Open report' })).toHaveAttribute('href', '/instructor/reports/9');
    const row2 = screen.getByText('Pia').closest('tr');
    api.post.mockResolvedValue({ data: {} });
    await userEvent.setup().click(within(row2).getByRole('button', { name: 'Retry analysis' }));
    expect(api.post).toHaveBeenCalledWith('/api/submissions/2/analyze');
  });
});

describe('student submit flow', () => {
  const assignment = { id: 3, title: 'Stack', submission_type: 'code', submission_mode: 'editor', language: 'java', max_questions: 5, deadline: null, description: 'D', requirements: 'R' };

  it('submits, polls analysis status, then offers the viva', async () => {
    loginAs(student);
    routes = (url) => {
      if (url === '/api/assignments/3') return Promise.resolve({ data: { assignment } });
      if (url === '/api/submissions/mine') return Promise.resolve({ data: { submissions: [] } });
      if (url === '/api/submissions/7') return Promise.resolve({ data: { submission: { id: 7, status: 'analyzed', content: 'x' } } });
    };
    api.post.mockResolvedValue({ data: { submission: { id: 7, status: 'analyzing' } } });
    renderApp('/student/assignments/3');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Submit' })); // empty -> error
    expect(await screen.findByRole('alert')).toHaveTextContent('Add your work');
    await user.type(screen.getByLabelText('Your code'), 'class A {{}'); // {{ is how this test library types a single {
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(api.post).toHaveBeenCalledWith('/api/assignments/3/submissions', { content: 'class A {}', file_name: undefined });
    expect(await screen.findByText(/reading your submission/)).toBeInTheDocument();
    const start = await screen.findByRole('link', { name: 'Start or resume viva' }, { timeout: 4000 });
    expect(start).toHaveAttribute('href', '/student/viva/7');
  }, 10000);

  it('shows existing submission, uses PUT to resubmit, shows server rejection', async () => {
    loginAs(student);
    routes = (url) => {
      if (url === '/api/assignments/3') return Promise.resolve({ data: { assignment } });
      if (url === '/api/submissions/mine') return Promise.resolve({ data: { submissions: [{ id: 7, assignment_id: 3, status: 'analyzed' }] } });
      if (url === '/api/submissions/7') return Promise.resolve({ data: { submission: { id: 7, status: 'analyzed', content: 'old code', file_name: 'A.java' } } });
    };
    api.put.mockRejectedValue({ response: { data: { message: 'Your viva has already started, so you cannot resubmit' } } });
    renderApp('/student/assignments/3');
    const box = await screen.findByLabelText('Your code');
    expect(box).toHaveValue('old code');
    expect(screen.getByRole('link', { name: 'Start or resume viva' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Resubmit' }));
    expect(api.put).toHaveBeenCalledWith('/api/submissions/7', { content: 'old code', file_name: 'A.java' });
    expect(await screen.findByRole('alert')).toHaveTextContent('viva has already started');
  });

  it('failed analysis offers retry; closed assignment hides the form', async () => {
    loginAs(student);
    routes = (url) => {
      if (url === '/api/assignments/3') return Promise.resolve({ data: { assignment: { ...assignment, deadline: '2020-01-01T00:00:00.000Z' } } });
      if (url === '/api/submissions/mine') return Promise.resolve({ data: { submissions: [{ id: 7, assignment_id: 3, status: 'failed' }] } });
      if (url === '/api/submissions/7') return Promise.resolve({ data: { submission: { id: 7, status: 'failed', content: 'x' } } });
    };
    api.post.mockResolvedValue({ data: {} });
    renderApp('/student/assignments/3');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Retry analysis' }));
    expect(api.post).toHaveBeenCalledWith('/api/submissions/7/analyze');
    expect(screen.getByText(/deadline has passed/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your code')).toBeNull();
  });

  it('upload mode reads the chosen file', async () => {
    loginAs(student);
    routes = (url) => {
      if (url === '/api/assignments/3') return Promise.resolve({ data: { assignment: { ...assignment, submission_mode: 'upload' } } });
      if (url === '/api/submissions/mine') return Promise.resolve({ data: { submissions: [] } });
    };
    api.post.mockResolvedValue({ data: { submission: { id: 8, status: 'analyzing' } } });
    renderApp('/student/assignments/3');
    const user = userEvent.setup();
    const input = await screen.findByLabelText('Choose a file');
    await user.upload(input, new File(['public class Stack {}'], 'Stack.java', { type: 'text/plain' }));
    expect(await screen.findByText(/Stack.java/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(api.post).toHaveBeenCalledWith('/api/assignments/3/submissions', { content: 'public class Stack {}', file_name: 'Stack.java' });
  });
});

describe('viva chat (student)', () => {
  const submission = { id: 7, status: 'analyzed', Assignment: { title: 'Stack', max_questions: 3 } };
  const q = (n, text) => ({ id: n, order_index: n, text });
  const open = () => {
    loginAs(student);
    routes = (url) => (url === '/api/submissions/7' ? Promise.resolve({ data: { submission } }) : Promise.reject(new Error('unmocked ' + url)));
    renderApp('/student/viva/7');
  };

  it('shows the rules, starts the viva, sends answers, and finishes without showing grades', async () => {
    open();
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: /Viva: Stack/ })).toBeInTheDocument();
    expect(screen.getByText(/cannot change your submission/)).toBeInTheDocument();
    expect(screen.getByText(/3 questions/)).toBeInTheDocument();

    api.post.mockResolvedValueOnce({ data: { session: { id: 1, status: 'in_progress', answered: 0, total: 3 }, history: [], pending_question: q(1, 'Why does push resize the array?') } });
    await user.click(screen.getByRole('button', { name: 'Begin or resume viva' }));
    expect(api.post).toHaveBeenCalledWith('/api/viva/start', { submission_id: 7 });
    expect(await screen.findByText('Why does push resize the array?')).toBeInTheDocument();
    expect(screen.getByText('Question 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeDisabled(); // empty draft

    api.post.mockResolvedValueOnce({ data: { completed: false, question: q(2, 'What happens when pop is called on an empty stack?'), progress: { answered: 1, total: 3 } } });
    await user.type(screen.getByLabelText('Your answer'), 'It doubles the capacity.');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(api.post).toHaveBeenLastCalledWith('/api/viva/1/answer', { answer: 'It doubles the capacity.', input_mode: 'text' });
    expect(await screen.findByText('What happens when pop is called on an empty stack?')).toBeInTheDocument();
    expect(screen.getByText('It doubles the capacity.')).toBeInTheDocument(); // earlier exchange stays visible
    expect(screen.getByText('Question 2 of 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Your answer')).toHaveValue('');

    api.post.mockResolvedValueOnce({ data: { completed: true, question: null, progress: { answered: 3, total: 3 } } });
    await user.type(screen.getByLabelText('Your answer'), 'It throws an exception.');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByRole('heading', { name: 'Viva complete' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Your answer')).toBeNull();
    expect(screen.queryByText(/score|strong|weak/i)).toBeNull();
  });

  it('keeps the typed answer when the AI is unavailable, and lets the student resend', async () => {
    open();
    const user = userEvent.setup();
    api.post.mockResolvedValueOnce({ data: { session: { id: 1, status: 'in_progress', answered: 0, total: 3 }, history: [], pending_question: q(1, 'First question here?') } });
    await user.click(await screen.findByRole('button', { name: 'Begin or resume viva' }));
    await screen.findByText('First question here?');

    api.post.mockRejectedValueOnce({ response: { status: 502, data: { message: 'The AI examiner is temporarily unavailable. Nothing was saved, so please send your answer again.' } } });
    await user.type(screen.getByLabelText('Your answer'), 'My careful answer');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable');
    expect(screen.getByLabelText('Your answer')).toHaveValue('My careful answer');
    expect(screen.queryByText('Question 2 of 3')).toBeNull();

    api.post.mockResolvedValueOnce({ data: { completed: false, question: q(2, 'Second question here?'), progress: { answered: 1, total: 3 } } });
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByText('Second question here?')).toBeInTheDocument();
  });

  it('resumes: earlier questions and answers are shown, with the pending question below', async () => {
    open();
    api.post.mockResolvedValueOnce({
      data: {
        session: { id: 1, status: 'in_progress', answered: 2, total: 3 },
        history: [{ order_index: 1, question: 'Q one text here?', answer: 'A one' }, { order_index: 2, question: 'Q two text here?', answer: 'A two' }],
        pending_question: q(3, 'Q three text here?'),
      }
    });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Begin or resume viva' }));
    expect(await screen.findByText('Q three text here?')).toBeInTheDocument();
    expect(screen.getByText('A one')).toBeInTheDocument();
    expect(screen.getByText('Question 3 of 3')).toBeInTheDocument();
  });

  it('is blocked when the submission is not analysed yet', async () => {
    loginAs(student);
    routes = () => Promise.resolve({ data: { submission: { ...submission, status: 'analyzing' } } });
    renderApp('/student/viva/7');
    expect(await screen.findByText(/not ready for a viva/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Begin or resume viva' })).toBeNull();
  });
});

describe('instructor report', () => {
  const base = {
    notice: 'Advisory report. It does not prove authorship.',
    report_status: 'ready', report_error: null,
    student: { name: 'Sam', email: 's@x.com' },
    assignment: { id: 3, title: 'Stack', submission_type: 'code', language: 'java' },
    submission: { id: 7, file_name: 'Stack.java' },
    session: { id: 9, completed_at: '2030-01-01T10:00:00.000Z', answered: 2, total: 2 },
    topics: [{ name: 'Resizing', asked: 2, depth_reached: 1 }, { name: 'Input loop', asked: 0, depth_reached: 0 }],
    transcript: [
      { n: 1, topic: 'Resizing', type: 'base', depth: 1, question: 'Why double the array?', answer: 'Amortised cost.', score: 0.9, classification: 'strong', feedback: 'Correct.', consistency: 'consistent', consistency_note: '' },
      { n: 2, topic: 'Resizing', type: 'deeper', depth: 2, question: 'What data structure backs it?', answer: 'A linked list.', score: 0.1, classification: 'weak', feedback: 'Wrong.', consistency: 'inconsistent', consistency_note: 'Says linked list but the code uses an array' },
    ],
    assessment: { overall_score: 0.62, summary: 'Mixed understanding.', strengths: ['Knows resizing'], weak_areas: [], flags: [{ type: 'inconsistency', question: 2, message: 'Submission-answer inconsistency requiring instructor review: Says linked list' }], generated_at: '2030-01-01T10:05:00.000Z' },
    dimensions: [
      { dimension: 'Technical Knowledge', score: 0.8, evidence_text: 'Good facts (Based on question 1.)', execution_match: null },
      { dimension: 'Problem Solving', score: null, evidence_text: 'Not assessed: not enough supporting evidence in the questions asked.', execution_match: null },
    ],
  };
  const open = (report) => {
    loginAs(instructor);
    routes = (url) => {
      if (url === '/api/reports/9') return Promise.resolve({ data: { report } });
      if (url === '/api/submissions/7') return Promise.resolve({ data: { submission: { content: 'public class Stack {}' } } });
    };
    renderApp('/instructor/reports/9');
  };

  it('renders scores, evidence, flags, transcript, and loads the submitted work on demand', async () => {
    open(base);
    expect(await screen.findByRole('heading', { name: 'Sam' })).toBeInTheDocument();
    expect(screen.getByText('62%')).toBeInTheDocument();
    expect(screen.getByText('Mixed understanding.')).toBeInTheDocument();
    expect(screen.getByText(/Submission-answer inconsistency requiring instructor review/)).toBeInTheDocument();
    expect(screen.getByText('Not assessed')).toBeInTheDocument(); // null score is not shown as 0%
    expect(screen.getByRole('img', { name: '80 percent' })).toBeInTheDocument();
    expect(screen.getByText('Not asked')).toBeInTheDocument();
    expect(screen.getByText('Inconsistent with submission')).toBeInTheDocument();
    expect(screen.getByText(/Question 2. Resizing. Deeper follow-up, level 2/)).toBeInTheDocument();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByText('Submitted work'));
    expect(await screen.findByText('public class Stack {}')).toBeInTheDocument();
  });

  it('a failed report offers to generate it again', async () => {
    const failed = { ...base, report_status: 'failed', report_error: 'Groq API error 429', assessment: undefined, dimensions: undefined };
    open(failed);
    api.post.mockResolvedValue({ data: { report_status: 'pending' } });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Generate the report again' }));
    expect(api.post).toHaveBeenCalledWith('/api/reports/9/regenerate');
    expect(screen.getByText(/Groq API error 429/)).toBeInTheDocument();
  });

  it('a pending report shows a progress message instead of scores', async () => {
    open({ ...base, report_status: 'pending', assessment: undefined, dimensions: undefined });
    expect(await screen.findByText(/Writing the report/)).toBeInTheDocument();
    expect(screen.queryByText('62%')).toBeNull();
    expect(screen.getByText('Transcript')).toBeInTheDocument();
  });
});

describe('voice dictation (student)', () => {
  const q = (n, text) => ({ id: n, order_index: n, text });
  const voiceSubmission = { id: 7, status: 'analyzed', Assignment: { title: 'Stack', max_questions: 3, viva_mode: 'voice' } };

  // A stand-in for the browser's speech recogniser: the test decides what "was heard"
  class FakeRecognition {
    constructor() { FakeRecognition.last = this; }
    start() { this.started = true; }
    stop() { if (this.onend) this.onend(); }
    hear(text, isFinal = true) { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  }

  const open = (submission = voiceSubmission) => {
    loginAs(student);
    routes = (url) => (url === '/api/submissions/7' ? Promise.resolve({ data: { submission } }) : Promise.reject(new Error('unmocked ' + url)));
    renderApp('/student/viva/7');
  };
  const begin = async (user) => {
    api.post.mockResolvedValueOnce({ data: { session: { id: 1, status: 'in_progress', answered: 0, total: 3 }, history: [], pending_question: q(1, 'Why does push resize the array?') } });
    await user.click(await screen.findByRole('button', { name: 'Begin or resume viva' }));
    await screen.findByText('Why does push resize the array?');
  };

  beforeEach(() => {
    window.webkitSpeechRecognition = FakeRecognition;
    window.speechSynthesis = { speak: vi.fn(), cancel: vi.fn() };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    FakeRecognition.last = null;
  });
  afterEach(() => { delete window.webkitSpeechRecognition; delete window.speechSynthesis; delete window.SpeechSynthesisUtterance; });

  it('shows no voice controls when the instructor did not enable voice', async () => {
    open({ ...voiceSubmission, Assignment: { ...voiceSubmission.Assignment, viva_mode: 'text' } });
    const user = userEvent.setup();
    expect(screen.queryByText(/Voice is optional/)).toBeNull();
    await begin(user);
    expect(screen.queryByRole('button', { name: 'Dictate your answer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Listen to the question' })).toBeNull();
  });

  it('dictation fills the answer box, is sent as voice, and a typed answer afterwards is sent as text', async () => {
    open();
    const user = userEvent.setup();
    expect(await screen.findByText(/Voice is optional/)).toBeInTheDocument(); // privacy note on the intro screen
    await begin(user);

    await user.click(screen.getByRole('button', { name: 'Dictate your answer' }));
    expect(FakeRecognition.last.started).toBe(true);
    expect(screen.getByText(/Listening/)).toBeInTheDocument();
    act(() => FakeRecognition.last.hear('it doubles the capacity '));
    act(() => FakeRecognition.last.hear('so the cost averages out'));
    expect(screen.getByLabelText('Your answer')).toHaveValue('it doubles the capacity so the cost averages out');
    await user.click(screen.getByRole('button', { name: 'Stop dictating' }));
    expect(screen.getByText(/mishear technical words/)).toBeInTheDocument();

    api.post.mockResolvedValueOnce({ data: { completed: false, question: q(2, 'What happens when pop is called on an empty stack?'), progress: { answered: 1, total: 3 } } });
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(api.post).toHaveBeenLastCalledWith('/api/viva/1/answer', { answer: 'it doubles the capacity so the cost averages out', input_mode: 'voice' });

    await screen.findByText('What happens when pop is called on an empty stack?');
    api.post.mockResolvedValueOnce({ data: { completed: true, question: null, progress: { answered: 3, total: 3 } } });
    await user.type(screen.getByLabelText('Your answer'), 'It throws an exception.');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(api.post).toHaveBeenLastCalledWith('/api/viva/1/answer', { answer: 'It throws an exception.', input_mode: 'text' });
  });

  it('clearing the box after dictating makes the next answer a text answer', async () => {
    open();
    const user = userEvent.setup();
    await begin(user);
    await user.click(screen.getByRole('button', { name: 'Dictate your answer' }));
    act(() => FakeRecognition.last.hear('wrong words'));
    await user.click(screen.getByRole('button', { name: 'Stop dictating' }));
    await user.clear(screen.getByLabelText('Your answer'));
    await user.type(screen.getByLabelText('Your answer'), 'typed instead');
    api.post.mockResolvedValueOnce({ data: { completed: false, question: q(2, 'Second question text?'), progress: { answered: 1, total: 3 } } });
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(api.post).toHaveBeenLastCalledWith('/api/viva/1/answer', { answer: 'typed instead', input_mode: 'text' });
  });

  it('explains a blocked microphone, and still lets the student type', async () => {
    open();
    const user = userEvent.setup();
    await begin(user);
    await user.click(screen.getByRole('button', { name: 'Dictate your answer' }));
    act(() => FakeRecognition.last.onerror({ error: 'not-allowed' }));
    expect(screen.getByText(/Microphone access is blocked/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your answer'), 'typing works');
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeEnabled();
  });

  it('says so when the browser has no speech recognition', async () => {
    delete window.webkitSpeechRecognition;
    open();
    await begin(userEvent.setup());
    expect(screen.getByText(/Dictation is not available in this browser/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dictate your answer' })).toBeNull();
  });

  it('reads the question aloud on request and when "read each new question" is on', async () => {
    open();
    const user = userEvent.setup();
    await begin(user);
    await user.click(screen.getByRole('button', { name: 'Listen to the question' }));
    expect(window.speechSynthesis.speak).toHaveBeenCalledTimes(1);
    expect(window.speechSynthesis.speak.mock.calls[0][0].text).toBe('Why does push resize the array?');

    await user.click(screen.getByLabelText('Read each new question aloud'));
    api.post.mockResolvedValueOnce({ data: { completed: false, question: q(2, 'Second question text?'), progress: { answered: 1, total: 3 } } });
    await user.type(screen.getByLabelText('Your answer'), 'my answer');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    await screen.findByText('Second question text?');
    const spoken = window.speechSynthesis.speak.mock.calls.map(([u]) => u.text);
    expect(spoken).toContain('Second question text?');
  });
});

describe('voice settings and report badge', () => {
  it('the assignment form sends the voice setting', async () => {
    const onSubmit = vi.fn();
    render(<AssignmentForm mode="create" onSubmit={onSubmit} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Title'), 'Voice test');
    await user.click(screen.getByLabelText(/Let students answer by voice/));
    await user.click(screen.getByRole('button', { name: 'Create assignment' }));
    expect(onSubmit.mock.calls[0][0].viva_mode).toBe('voice');
  });

  it('the report marks dictated answers', async () => {
    loginAs(instructor);
    const report = {
      notice: 'Advisory.', report_status: 'pending', report_error: null, student: { name: 'Sam', email: 's@x.com' },
      assignment: { id: 3, title: 'Stack', submission_type: 'code', language: 'java' }, submission: { id: 7 },
      session: { id: 9, completed_at: '2030-01-01T10:00:00.000Z', answered: 1, total: 1 }, topics: [],
      transcript: [{ n: 1, topic: 'T', type: 'base', depth: 1, question: 'Q?', answer: 'spoken words', score: 0.9, classification: 'strong', feedback: '', consistency: 'consistent', consistency_note: '', input_mode: 'voice' }],
    };
    routes = (url) => (url === '/api/reports/9' ? Promise.resolve({ data: { report } }) : Promise.reject(new Error('unmocked')));
    renderApp('/instructor/reports/9');
    expect(await screen.findByText('Dictated')).toBeInTheDocument();
    expect(screen.getByText(/spoken and transcribed by the student's browser/)).toBeInTheDocument();
  });
});