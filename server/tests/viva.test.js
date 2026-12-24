jest.mock('../src/services/llm.service', () => ({ callLLM: jest.fn(), LLMError: class extends Error {} }));
const request = require('supertest');
const { callLLM } = require('../src/services/llm.service');
const { app, models, resetDb, makeUser, auth, waitFor, fakeLLM } = require('./helpers');

let inst; let otherInst; let stu; let otherStu; let assignmentId;

// Creates a student with an analysed submission and returns { student, submissionId }
async function studentWithSubmission(name, content = 'class Stack {}', forAssignment = assignmentId) {
  const student = await makeUser('student', name);
  const res = await request(app).post(`/api/assignments/${forAssignment}/submissions`).set(auth(student.token)).send({ content });
  const submissionId = res.body.submission.id;
  await waitFor(async () => ['analyzed', 'failed'].includes((await models.Submission.findByPk(submissionId)).status));
  return { student, submissionId };
}

const start = (student, submissionId) => request(app).post('/api/viva/start').set(auth(student.token)).send({ submission_id: submissionId });
const answer = (student, sessionId, text) => request(app).post(`/api/viva/${sessionId}/answer`).set(auth(student.token)).send({ answer: text });
const instructorView = (sessionId) => request(app).get(`/api/viva/${sessionId}`).set(auth(inst.token));
const reportReady = (sessionId) => waitFor(async () => (await models.Assessment.findOne({ where: { viva_session_id: sessionId } }))?.status === 'ready');

beforeAll(async () => {
  callLLM.mockImplementation(fakeLLM);
  await resetDb();
  inst = await makeUser('instructor', 'Inst One');
  otherInst = await makeUser('instructor', 'Inst Two');
  stu = await makeUser('student', 'Stu One');
  otherStu = await makeUser('student', 'Stu Two');
  const a = await request(app).post('/api/assignments').set(auth(inst.token)).send({ title: 'Stack', language: 'java', max_questions: 4 });
  assignmentId = a.body.assignment.id;
});

describe('starting a viva', () => {
  test('is refused until the submission has been analysed', async () => {
    const { student, submissionId } = await studentWithSubmission('Broken Case', 'FAILANALYSIS');
    const res = await start(student, submissionId);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/failed/);
  });

  test('only the student who owns the submission can start it', async () => {
    const { submissionId } = await studentWithSubmission('Owner Case');
    expect((await start(otherStu, submissionId)).status).toBe(404);
    expect((await request(app).post('/api/viva/start').set(auth(inst.token)).send({ submission_id: submissionId })).status).toBe(403);
  });

  test('returns the first question, and starting again resumes the same one', async () => {
    const { student, submissionId } = await studentWithSubmission('Resume Case');
    const first = await start(student, submissionId);
    expect(first.status).toBe(201);
    expect(first.body.session).toEqual(expect.objectContaining({ status: 'in_progress', answered: 0, total: 4 }));
    expect(first.body.pending_question.text).toMatch(/Question about T1/);

    const again = await start(student, submissionId);
    expect(again.status).toBe(200);
    expect(again.body.pending_question.id).toBe(first.body.pending_question.id);

    // after the viva has started the submission is frozen
    const resubmit = await request(app).put(`/api/submissions/${submissionId}`).set(auth(student.token)).send({ content: 'changed' });
    expect(resubmit.status).toBe(409);
  });
});

describe('the adaptive loop', () => {
  let student; let sessionId;

  beforeAll(async () => {
    const s = await studentWithSubmission('Adaptive Case');
    student = s.student;
    sessionId = (await start(student, s.submissionId)).body.session.id;
  });

  test('strong goes deeper, weak gets a foundational question, and students never see grades', async () => {
    const r1 = await answer(student, sessionId, 'STRONG answer one');
    expect(r1.status).toBe(200);
    expect(r1.body).toEqual({ completed: false, question: expect.any(Object), progress: { answered: 1, total: 4 } });
    expect(JSON.stringify(r1.body)).not.toMatch(/score|classification|strong|weak/i);

    await answer(student, sessionId, 'WEAK answer two');
    const view = await instructorView(sessionId);
    expect(view.body.history.map((h) => [h.question_type, h.classification])).toEqual([['base', 'strong'], ['deeper', 'weak']]);
    expect(view.body.pending_question.text).toMatch(/foundational/); // the next question after a weak answer

    const studentView = await request(app).get(`/api/viva/${sessionId}`).set(auth(student.token));
    expect(Object.keys(studentView.body.history[0]).sort()).toEqual(['answer', 'order_index', 'question']);
  });

  test('bad input is rejected and other people cannot read or answer the session', async () => {
    expect((await answer(student, sessionId, '   ')).status).toBe(400);
    expect((await answer(student, sessionId, 'a'.repeat(3001))).status).toBe(400);
    expect((await answer(otherStu, sessionId, 'hi')).status).toBe(404);
    expect((await request(app).get(`/api/viva/${sessionId}`).set(auth(otherStu.token))).status).toBe(404);
    expect((await request(app).get(`/api/viva/${sessionId}`).set(auth(otherInst.token))).status).toBe(404);
  });

  test('an AI failure saves nothing and the same answer can simply be sent again', async () => {
    const before = await request(app).get(`/api/viva/${sessionId}`).set(auth(student.token));
    const failed = await answer(student, sessionId, 'EVALDOWN please');
    expect(failed.status).toBe(502);

    const after = await request(app).get(`/api/viva/${sessionId}`).set(auth(student.token));
    expect(after.body.session.answered).toBe(before.body.session.answered);
    expect(after.body.pending_question.id).toBe(before.body.pending_question.id);

    expect((await answer(student, sessionId, 'PARTIAL a real answer')).status).toBe(200); // lock was released
  });
});

describe('double submits', () => {
  test('two answers sent at the same moment: one is processed, the other is refused', async () => {
    const { student, submissionId } = await studentWithSubmission('Double Case');
    const sessionId = (await start(student, submissionId)).body.session.id;

    const [a, b] = await Promise.all([answer(student, sessionId, 'STRONG SLOW first'), answer(student, sessionId, 'STRONG second')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const view = await instructorView(sessionId);
    expect(view.body.session.answered).toBe(1);
    expect(view.body.history).toHaveLength(1);
  });
});

describe('finishing a viva and the report', () => {
  let student; let sessionId;

  beforeAll(async () => {
    const s = await studentWithSession();
    student = s.student;
    sessionId = s.sessionId;
  });

  async function studentWithSession() {
    const made = await studentWithSubmission('Finisher Case');
    const sessionId = (await start(made.student, made.submissionId)).body.session.id;
    await answer(made.student, sessionId, 'STRONG one');
    await answer(made.student, sessionId, 'WEAK two CONTRA'); // contradicts the code
    await answer(made.student, sessionId, 'WEAK three');
    return { ...made, sessionId };
  }

  test('the last answer completes the viva; nothing more can be answered', async () => {
    const last = await answer(student, sessionId, 'PARTIAL four');
    expect(last.body).toEqual({ completed: true, question: null, progress: { answered: 4, total: 4 } });
    expect((await answer(student, sessionId, 'one more')).status).toBe(409);
    const view = await request(app).get(`/api/viva/${sessionId}`).set(auth(student.token));
    expect(view.body.session.status).toBe('completed');
    expect(view.body.pending_question).toBeNull();
    await reportReady(sessionId);
  });

  test('the report has dimensions with evidence, a consistency flag, and neutral wording', async () => {
    const res = await request(app).get(`/api/reports/${sessionId}`).set(auth(inst.token));
    expect(res.status).toBe(200);
    const { report } = res.body;
    expect(report.report_status).toBe('ready');
    expect(report.transcript).toHaveLength(4);

    const dims = Object.fromEntries(report.dimensions.map((d) => [d.dimension, d]));
    expect(dims['Conceptual Understanding'].score).toBe(0.3); // the model said 1.0, but the answer it cited scored 0.1
    expect(dims['Technical Knowledge'].evidence_text).toMatch(/Based on questions 1, 3/);
    expect(dims['Reasoning and Justification'].score).toBeNull(); // cited a question that does not exist
    expect(dims['Problem Solving'].score).toBeNull();
    expect(dims['Submission-Answer Consistency'].evidence_text).toMatch(/Q2: says a linked list/);
    expect(dims['Functional Correctness'].score).toBeNull(); // this assignment has no test cases
    expect(dims['Functional Correctness'].evidence_text).toMatch(/No test cases/);
    expect(report.assessment.flags.map((f) => f.type)).toContain('inconsistency');
    expect(JSON.stringify(report.assessment)).not.toMatch(/cheat|plagiar|dishonest/i);
    expect(report.notice).toMatch(/does not prove/);
  });

  test('only the owning instructor can read or regenerate it', async () => {
    expect((await request(app).get(`/api/reports/${sessionId}`).set(auth(student.token))).status).toBe(403);
    expect((await request(app).get(`/api/reports/${sessionId}`).set(auth(otherInst.token))).status).toBe(404);
    expect((await request(app).post(`/api/reports/${sessionId}/regenerate`).set(auth(otherInst.token))).status).toBe(404);
    expect((await request(app).post(`/api/reports/${sessionId}/regenerate`).set(auth(inst.token))).status).toBe(409); // already ready
  });

  test('the instructor list shows viva status, score and flags', async () => {
    const res = await request(app).get(`/api/assignments/${assignmentId}/submissions`).set(auth(inst.token));
    const row = res.body.submissions.find((s) => s.student.name === 'Finisher Case');
    expect(row.viva).toEqual(expect.objectContaining({ status: 'completed', report_status: 'ready' }));
    expect(row.viva.flag_count).toBeGreaterThanOrEqual(1);
    expect(typeof row.viva.overall_score).toBe('number');
  });

  test('a failed report is recorded and can be generated again', async () => {
    const made = await studentWithSubmission('Report Fail');
    const id = (await start(made.student, made.submissionId)).body.session.id;
    callLLM.mockImplementation(async (args) => {
      if (args.system.includes('completed oral viva')) throw new Error('Groq API error 429');
      return fakeLLM(args);
    });
    for (const text of ['STRONG a', 'STRONG b', 'STRONG c', 'STRONG d']) await answer(made.student, id, text);
    await waitFor(async () => (await models.Assessment.findOne({ where: { viva_session_id: id } }))?.status === 'failed');

    const failed = await request(app).get(`/api/reports/${id}`).set(auth(inst.token));
    expect(failed.body.report.report_status).toBe('failed');
    expect(failed.body.report.report_error).toMatch(/429/);
    expect(failed.body.report.assessment).toBeUndefined();

    callLLM.mockImplementation(fakeLLM); // the AI is back
    expect((await request(app).post(`/api/reports/${id}/regenerate`).set(auth(inst.token))).status).toBe(202);
    await reportReady(id);
    expect((await request(app).get(`/api/reports/${id}`).set(auth(inst.token))).body.report.report_status).toBe('ready');
  });
});


describe('voice dictation', () => {
  let voiceAssignmentId;
  const gradingPrompts = () => callLLM.mock.calls.map(([a]) => a).filter((a) => a.system.includes('grade ONE answer')).map((a) => a.user);

  beforeAll(async () => {
    const a = await request(app).post('/api/assignments').set(auth(inst.token)).send({ title: 'Voice', language: 'java', max_questions: 3, viva_mode: 'voice' });
    voiceAssignmentId = a.body.assignment.id;
    expect(a.body.assignment.viva_mode).toBe('voice');
  });

  test('voice answers are refused when the assignment does not allow them, and nothing is saved', async () => {
    const { student, submissionId } = await studentWithSubmission('Text Only Case');
    const sessionId = (await start(student, submissionId)).body.session.id;
    const res = await request(app).post(`/api/viva/${sessionId}/answer`).set(auth(student.token)).send({ answer: 'STRONG spoken', input_mode: 'voice' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not enabled/);
    expect((await instructorView(sessionId)).body.session.answered).toBe(0);
  });

  test('an unknown input_mode is refused; leaving it out means text', async () => {
    const { student, submissionId } = await studentWithSubmission('Mode Case');
    const sessionId = (await start(student, submissionId)).body.session.id;
    const bad = await request(app).post(`/api/viva/${sessionId}/answer`).set(auth(student.token)).send({ answer: 'STRONG x', input_mode: 'telepathy' });
    expect(bad.status).toBe(400);
    expect((await answer(student, sessionId, 'STRONG typed')).status).toBe(200);
    expect((await instructorView(sessionId)).body.history[0].input_mode).toBe('text');
  });

  test('dictated answers are stored, the grader is told, and the report shows which answers were dictated', async () => {
    const { student, submissionId } = await studentWithSubmission('Voice Case', 'class Stack {}', voiceAssignmentId);
    const sessionId = (await start(student, submissionId)).body.session.id;
    const send = (text, mode) => request(app).post(`/api/viva/${sessionId}/answer`).set(auth(student.token)).send({ answer: text, input_mode: mode });

    expect((await send('STRONG spoken one', 'voice')).status).toBe(200);
    expect(gradingPrompts().pop()).toMatch(/DICTATED/);
    expect((await send('STRONG typed two', 'text')).status).toBe(200);
    expect(gradingPrompts().pop()).not.toMatch(/DICTATED/);
    expect((await send('STRONG spoken three', 'voice')).status).toBe(200);

    expect((await instructorView(sessionId)).body.history.map((h) => h.input_mode)).toEqual(['voice', 'text', 'voice']);
    const studentView = await request(app).get(`/api/viva/${sessionId}`).set(auth(student.token));
    expect(Object.keys(studentView.body.history[0]).sort()).toEqual(['answer', 'order_index', 'question']); // still no extras for students

    await reportReady(sessionId);
    const report = (await request(app).get(`/api/reports/${sessionId}`).set(auth(inst.token))).body.report;
    expect(report.transcript.map((t) => t.input_mode)).toEqual(['voice', 'text', 'voice']);
    const reportCall = callLLM.mock.calls.map(([a]) => a).filter((a) => a.system.includes('completed oral viva')).pop();
    expect(reportCall.user).toMatch(/answer dictated/);
    expect(reportCall.system).toMatch(/Do not penalise transcription errors/);
  });
});