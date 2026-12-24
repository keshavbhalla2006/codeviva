jest.mock('../src/services/llm.service', () => ({ callLLM: jest.fn(), LLMError: class extends Error { } }));
const request = require('supertest');
const { callLLM } = require('../src/services/llm.service');
const { app, models, resetDb, makeUser, auth, waitFor, fakeLLM } = require('./helpers');

beforeAll(async () => {
  callLLM.mockImplementation(fakeLLM);
  await resetDb();
});

describe('authentication', () => {
  test('register, log in and read /me', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'Sam', email: 'Sam@Test.com', password: 'password123' });
    expect(reg.status).toBe(201);
    expect(reg.body.user).toEqual(expect.objectContaining({ email: 'sam@test.com', role: 'student' }));

    const login = await request(app).post('/api/auth/login').send({ email: 'sam@test.com', password: 'password123' });
    expect(login.status).toBe(200);
    const me = await request(app).get('/api/auth/me').set(auth(login.body.accessToken));
    expect(me.body.user.name).toBe('Sam');
  });

  test('rejects duplicates, weak passwords, wrong passwords and missing tokens', async () => {
    expect((await request(app).post('/api/auth/register').send({ name: 'Sam', email: 'sam@test.com', password: 'password123' })).status).toBe(409);
    expect((await request(app).post('/api/auth/register').send({ name: 'X', email: 'x@test.com', password: 'short' })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'sam@test.com', password: 'wrongpassword' })).status).toBe(401);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  test('instructor accounts need the signup code', async () => {
    const body = { name: 'Ira', email: 'ira@test.com', password: 'password123', role: 'instructor' };
    expect((await request(app).post('/api/auth/register').send(body)).status).toBe(403);
    expect((await request(app).post('/api/auth/register').send({ ...body, instructorCode: 'wrong' })).status).toBe(403);
    expect((await request(app).post('/api/auth/register').send({ ...body, instructorCode: 'test-code' })).status).toBe(201);
  });

  test('refresh tokens rotate, and reusing an old one revokes the whole family', async () => {
    const { body: first } = await request(app).post('/api/auth/login').send({ email: 'sam@test.com', password: 'password123' });
    const second = await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(second.status).toBe(200);
    expect(second.body.refreshToken).not.toBe(first.refreshToken);

    const reuse = await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.message).toMatch(/reuse/i);

    // the newer token was revoked too
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: second.body.refreshToken })).status).toBe(401);
  });
});

describe('assignments and submissions: who can see and do what', () => {
  let inst1; let inst2; let stu1; let stu2; let assignmentId; let submissionId;

  beforeAll(async () => {
    inst1 = await makeUser('instructor', 'Inst One');
    inst2 = await makeUser('instructor', 'Inst Two');
    stu1 = await makeUser('student', 'Stu One');
    stu2 = await makeUser('student', 'Stu Two');
  });

  test('only instructors create assignments, and the input is validated', async () => {
    const body = { title: 'Stack', language: 'java', max_questions: 5, test_cases: [{ input: '1', expected_output: '2' }] };
    expect((await request(app).post('/api/assignments').set(auth(stu1.token)).send(body)).status).toBe(403);
    expect((await request(app).post('/api/assignments').set(auth(inst1.token)).send({ ...body, language: 'cobol' })).status).toBe(400);
    expect((await request(app).post('/api/assignments').set(auth(inst1.token)).send({ ...body, max_questions: 99 })).status).toBe(400);
    expect((await request(app).post('/api/assignments').set(auth(inst1.token)).send({ ...body, viva_mode: 'telepathy' })).status).toBe(400);
    const ok = await request(app).post('/api/assignments').set(auth(inst1.token)).send(body);
    expect(ok.status).toBe(201);
    assignmentId = ok.body.assignment.id;
  });

  test('students never see test cases; other instructors cannot see or edit the assignment', async () => {
    const list = await request(app).get('/api/assignments').set(auth(stu1.token));
    expect(list.body.assignments[0].test_cases).toBeUndefined();
    expect(list.body.assignments[0].my_submission).toBeNull();
    const one = await request(app).get(`/api/assignments/${assignmentId}`).set(auth(stu1.token));
    expect(one.body.assignment.test_cases).toBeUndefined();

    expect((await request(app).get(`/api/assignments/${assignmentId}`).set(auth(inst2.token))).status).toBe(403);
    expect((await request(app).put(`/api/assignments/${assignmentId}`).set(auth(inst2.token)).send({ title: 'hijack' })).status).toBe(403);
    expect((await request(app).get(`/api/assignments/${assignmentId}/submissions`).set(auth(inst2.token))).status).toBe(403);
  });

  test('a student submits, the analysis runs in the background, and duplicates are refused', async () => {
    const res = await request(app).post(`/api/assignments/${assignmentId}/submissions`).set(auth(stu1.token)).send({ content: 'class Stack {}', file_name: 'Stack.java' });
    expect(res.status).toBe(201);
    expect(res.body.submission.status).toBe('analyzing');
    submissionId = res.body.submission.id;

    await waitFor(async () => (await models.Submission.findByPk(submissionId)).status === 'analyzed');
    expect((await request(app).post(`/api/assignments/${assignmentId}/submissions`).set(auth(stu1.token)).send({ content: 'again' })).status).toBe(409);
    expect((await request(app).post(`/api/assignments/${assignmentId}/submissions`).set(auth(stu2.token)).send({ content: '   ' })).status).toBe(400);
  });

  test('a submission is private to its student and the assignment\'s instructor (others get 404)', async () => {
    const url = `/api/submissions/${submissionId}`;
    expect((await request(app).get(url).set(auth(stu2.token))).status).toBe(404);
    expect((await request(app).get(url).set(auth(inst2.token))).status).toBe(404);
    expect((await request(app).put(url).set(auth(stu2.token)).send({ content: 'hijack' })).status).toBe(404);
    expect((await request(app).post(`${url}/analyze`).set(auth(stu2.token))).status).toBe(404);

    const owner = await request(app).get(url).set(auth(inst1.token));
    expect(owner.status).toBe(200);
    expect(owner.body.submission.knowledge_profile.topics.length).toBeGreaterThanOrEqual(3);
    expect(owner.body.submission.content).toBe('class Stack {}');

    const own = await request(app).get(url).set(auth(stu1.token));
    expect(own.body.submission.knowledge_profile).toBeUndefined(); // the profile steers the viva, so students do not see it
    expect(own.body.submission.Assignment.test_cases).toBeUndefined();
  });

  test('a student can resubmit, which triggers a fresh analysis', async () => {
    const res = await request(app).put(`/api/submissions/${submissionId}`).set(auth(stu1.token)).send({ content: 'class Stack { int x; }' });
    expect(res.status).toBe(200);
    expect(res.body.submission.status).toBe('analyzing');
    await waitFor(async () => (await models.Submission.findByPk(submissionId)).status === 'analyzed');
  });

  test('a failed analysis is recorded and can be retried; students see no technical detail', async () => {
    const res = await request(app).post(`/api/assignments/${assignmentId}/submissions`).set(auth(stu2.token)).send({ content: 'FAILANALYSIS' });
    const id = res.body.submission.id;
    await waitFor(async () => (await models.Submission.findByPk(id)).status === 'failed');

    const studentView = await request(app).get(`/api/submissions/${id}`).set(auth(stu2.token));
    expect(studentView.body.submission.analysis_error).toBe('Analysis failed');
    const instructorView = await request(app).get(`/api/submissions/${id}`).set(auth(inst1.token));
    expect(instructorView.body.submission.analysis_error).toMatch(/Groq/);

    expect((await request(app).post(`/api/submissions/${id}/analyze`).set(auth(stu2.token))).status).toBe(202);
    await waitFor(async () => (await models.Submission.findByPk(id)).status === 'failed'); // fails again (same content), but it ran
  });

  test('nobody can submit after the deadline', async () => {
    const late = await request(app).post('/api/assignments').set(auth(inst1.token)).send({ title: 'Old', language: 'java', deadline: '2020-01-01' });
    const res = await request(app).post(`/api/assignments/${late.body.assignment.id}/submissions`).set(auth(stu1.token)).send({ content: 'x' });
    expect(res.status).toBe(403);
  });
});