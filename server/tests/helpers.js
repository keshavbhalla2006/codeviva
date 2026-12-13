const bcrypt = require('bcryptjs');
const app = require('../src/app');
const models = require('../src/models');
const { signAccess } = require('../src/utils/tokens');

const resetDb = () => models.sequelize.sync({ force: true });

// Creates a user straight in the database and returns a ready-to-use token (skips the login rate limiter)
async function makeUser(role, name) {
  const user = await models.User.create({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '')}@test.com`,
    password_hash: await bcrypt.hash('password123', 4),
    role,
  });
  return { user, token: signAccess(user) };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

// Polls until fn() returns something truthy (used for work that happens in the background)
async function waitFor(fn, { timeout = 8000, interval = 40 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, interval));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fake AI. It tells the three kinds of request apart by the system prompt and
// reads markers (STRONG, WEAK, ...) that the tests put in the student's text.
async function fakeLLM({ system, user }) {
  if (system.includes('knowledge profile')) {
    const content = (user.match(/<submission>\n([\s\S]*?)\n<\/submission>/) || [])[1] || '';
    if (content.includes('FAILANALYSIS')) throw new Error('Groq API error 500');
    return {
      summary: 'A stack.',
      technologies: ['Java'],
      concepts: ['stacks'],
      design_decisions: [],
      topics: [1, 2, 3, 2].map((d, i) => ({ name: `T${i + 1}`, why_ask: 'why', evidence: 'ev', suggested_depth: d })),
      risks: [],
      execution_candidates: [],
    };
  }
  if (system.includes('grade ONE answer')) {
    const answer = (user.match(/<answer>\n([\s\S]*?)\n<\/answer>/) || [])[1] || '';
    if (answer.includes('EVALDOWN')) throw new Error('Groq API error 500');
    if (answer.includes('SLOW')) await sleep(500);
    const score = answer.includes('STRONG') ? 0.9 : answer.includes('PARTIAL') ? 0.5 : 0.1;
    return {
      score,
      points_hit: [],
      points_missed: [],
      feedback: 'note',
      consistency: answer.includes('CONTRA') ? 'inconsistent' : 'consistent',
      consistency_note: answer.includes('CONTRA') ? 'says a linked list but the code uses an array' : '',
    };
  }
  if (system.includes('completed oral viva')) {
    return {
      dimensions: {
        conceptual_understanding: { score: 1.0, questions: [2], evidence: 'Claims top marks' }, // question 2 is weak: gets clamped
        technical_knowledge: { score: 0.8, questions: [1, 3], evidence: 'Good facts' },
        reasoning_justification: { score: 0.9, questions: [99], evidence: 'cites a question that does not exist' },
        problem_solving: { score: null, questions: [], evidence: 'Not enough depth' },
      },
      summary: 'Summary text.',
      strengths: ['one'],
      weak_areas: ['two'],
    };
  }
  const topic = (user.match(/Name: (T\d)/) || [])[1];
  const type = (user.match(/Question type: (\w+)/) || [])[1];
  return { question: `Question about ${topic} of type ${type}?` };
}

module.exports = { app, models, resetDb, makeUser, auth, waitFor, sleep, fakeLLM };