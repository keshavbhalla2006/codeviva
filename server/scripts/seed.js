// Fills the database with a small demo: one instructor, two students, one assignment,
// one student with a FINISHED viva and report, and one student ready to try the viva live.
// No AI calls are made, so it works without a Groq key.
//
//   npm run seed
//
// Safe to run twice: it stops if the demo instructor already exists.

require('dotenv').config();
const bcrypt = require('bcryptjs');
const {
  sequelize,
  User,
  Assignment,
  Submission,
  VivaSession,
  Question,
  Response,
  Assessment,
  EvaluationEvidence,
} = require('../src/models');
const engine = require('../src/services/viva.engine');
const { normalizeDimensions, consistencyRow, buildFlags } = require('../src/services/assessment.service');

const PASSWORD = 'password123';

const CODE = `import java.util.Scanner;

public class Stack {
    private int[] data = new int[10];
    private int top = -1;

    public void push(int x) {
        if (top == data.length - 1) {
            int[] bigger = new int[data.length * 2];
            System.arraycopy(data, 0, bigger, 0, data.length);
            data = bigger;
        }
        data[++top] = x;
    }

    public int pop() {
        if (top == -1) throw new RuntimeException("empty");
        return data[top--];
    }

    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        Stack s = new Stack();
        while (sc.hasNextInt()) s.push(sc.nextInt());
        while (s.top != -1) System.out.println(s.pop());
    }
}
`;

const PROFILE = {
  summary: 'An array-backed integer stack in Java that grows by doubling and reads numbers from standard input.',
  technologies: ['Java', 'Scanner'],
  concepts: ['stacks', 'dynamic arrays', 'amortised cost', 'exceptions'],
  design_decisions: [
    { decision: 'Back the stack with an int array that doubles when full', evidence: 'push() copies into data.length * 2' },
    { decision: 'Throw a RuntimeException when popping an empty stack', evidence: 'pop() checks top == -1' },
  ],
  topics: [
    { name: 'Array-backed storage', why_ask: 'Core design choice', evidence: 'int[] data and top index', suggested_depth: 1 },
    { name: 'Dynamic resizing', why_ask: 'Cost and correctness of growth', evidence: 'push() doubles the array', suggested_depth: 2 },
    { name: 'Empty-stack handling', why_ask: 'Edge case behaviour', evidence: 'pop() throws when top == -1', suggested_depth: 2 },
    { name: 'Input loop', why_ask: 'How the program is driven', evidence: 'main() reads ints with Scanner', suggested_depth: 1 },
  ],
  risks: ['push() and pop() are not synchronised', 'main() reads the private field top directly'],
  execution_candidates: [{ description: 'Push three numbers and print them back', input: '1 2 3' }],
  meta: { model: 'seed-data', truncated: false, generated_at: new Date().toISOString() },
};

// The scripted viva. The engine decides each next question, so the seed asserts that the
// path below is the one the engine really takes (if you change the engine, this tells you).
const SCRIPT = [
  { expect: 'T0/base/d1', q: 'What data structure holds the elements of your stack, and how do you track the top?', a: 'It is an int array called data, and an int called top that holds the index of the last pushed element, starting at minus one.', score: 0.85, consistency: 'consistent' },
  { expect: 'T0/deeper/d2', q: 'Why did you choose an array here instead of a linked list, and what does that cost you?', a: 'Arrays are simpler and fast to index. The cost is that I have to copy everything when it fills up.', score: 0.55, consistency: 'consistent' },
  { expect: 'T0/clarifying/d2', q: 'You mentioned copying. Where in your code does that copy happen, and when?', a: 'In push, when top reaches the last index, I make a bigger array and use System.arraycopy, then point data at it.', score: 0.8, consistency: 'consistent' },
  { expect: 'T1/base/d2', q: 'When push needs more room, how large is the new array and why that size?', a: 'I think it grows by one each time, so it never wastes space.', score: 0.2, consistency: 'inconsistent', note: 'Says the array grows by one, but push() doubles the capacity' },
  { expect: 'T1/foundational/d1', q: 'In plain terms, what happens to the old array after the new one is created?', a: 'I am not sure. I think it stays in memory.', score: 0.15, consistency: 'unclear' },
];

const label = (p) => `T${p.topicIndex}/${p.type}/d${p.depth}`;

async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production');

  await sequelize.authenticate();
  await sequelize.sync();

  if (await User.findOne({ where: { email: 'demo.instructor@codeviva.test' } })) {
    console.log('Demo data already exists. To start over, drop and recreate the database, then run this again.');
    return;
  }

  const password_hash = await bcrypt.hash(PASSWORD, 12);
  const instructor = await User.create({ name: 'Dr. Demo Instructor', email: 'demo.instructor@codeviva.test', password_hash, role: 'instructor' });
  const asha = await User.create({ name: 'Asha Verma', email: 'asha@codeviva.test', password_hash, role: 'student' });
  const ravi = await User.create({ name: 'Ravi Menon', email: 'ravi@codeviva.test', password_hash, role: 'student' });

  const assignment = await Assignment.create({
    instructor_id: instructor.id,
    title: 'Stack in Java (demo)',
    description: 'Implement an integer stack backed by an array. It must grow when full.',
    requirements: 'Use an array, not java.util collections. Include push, pop and a main method that reads numbers from standard input.',
    submission_type: 'code',
    submission_mode: 'editor',
    language: 'java',
    max_questions: SCRIPT.length,
    test_cases: [{ input: '1 2 3', expected_output: '3\n2\n1' }],
  });

  // Asha: finished viva and a ready report
  const submission = await Submission.create({
    student_id: asha.id, assignment_id: assignment.id, content: CODE, file_name: 'Stack.java',
    status: 'analyzed', knowledge_profile: PROFILE,
  });

  let state = engine.startState(PROFILE, assignment.max_questions);
  const session = await VivaSession.create({ submission_id: submission.id, state, status: 'in_progress' });
  const transcript = [];

  for (let i = 0; i < SCRIPT.length; i += 1) {
    const step = SCRIPT[i];
    const pending = state.pending;
    if (label(pending) !== step.expect) {
      throw new Error(`Seed script out of date: question ${i + 1} should be ${step.expect} but the engine chose ${label(pending)}`);
    }
    const question = await Question.create({
      viva_session_id: session.id, order_index: i + 1, topic: state.topics[pending.topicIndex].name,
      depth: pending.depth, question_type: pending.type, text: step.q,
    });
    const classification = engine.scoreToClass(step.score);
    const feedback = classification === 'strong' ? 'Accurate and specific to the code.' : classification === 'partial' ? 'Correct idea, but generic.' : 'Incorrect or no real attempt.';
    await Response.create({
      question_id: question.id, answer_text: step.a, classification, score: step.score, feedback,
      evaluation: { points_hit: [], points_missed: [], consistency: step.consistency, consistency_note: step.note || '' },
    });
    transcript.push({
      n: i + 1, topic: question.topic, type: question.question_type, depth: question.depth, question: step.q, answer: step.a,
      score: step.score, classification, feedback, consistency: step.consistency, consistency_note: step.note || '',
    });
    state = engine.applyAnswer(state, classification).state;
  }
  await session.update({ state, status: 'completed', completed_at: new Date() });

  // The report, built with the same functions the real pipeline uses
  const dimensions = normalizeDimensions(
    {
      dimensions: {
        conceptual_understanding: { score: 0.6, questions: [1, 2], evidence: 'Understands why an array was chosen but is vague on trade-offs.' },
        technical_knowledge: { score: 0.55, questions: [1, 3, 4], evidence: 'Accurate on the array and the copy step, wrong about how much it grows.' },
        reasoning_justification: { score: 0.5, questions: [2, 4], evidence: 'Justified the array choice, but could not justify the growth strategy.' },
        problem_solving: { score: null, questions: [], evidence: 'No depth 3 questions were asked.' },
        submission_familiarity: { score: 0.5, questions: [3, 4, 5], evidence: 'Knew where copying happens but misdescribed the growth rule in the code.' },
      },
    },
    transcript
  );
  const rows = [
    ...dimensions,
    consistencyRow(transcript),
    { dimension: 'Functional Correctness', score: null, evidence_text: 'Not assessed: Code execution is disabled on this server.', execution_match: null },
  ];
  const scored = rows.filter((r) => r.score !== null);
  const overall = Math.round((scored.reduce((sum, r) => sum + r.score, 0) / scored.length) * 100) / 100;

  const assessment = await Assessment.create({
    viva_session_id: session.id, status: 'ready', overall_score: overall,
    summary: 'The student understands the basic structure of the stack and where resizing happens, but described the growth rule incorrectly and was unsure what happens to the old array.',
    strengths: ['Clear explanation of the array and the top index', 'Knows that resizing copies the elements in push()'],
    weak_areas: ['Growth strategy (doubling versus growing by one)', 'Memory behaviour after copying'],
    flags: buildFlags(transcript),
  });
  await EvaluationEvidence.bulkCreate(rows.map((r) => ({ ...r, assessment_id: assessment.id })));

  // Ravi: analysed submission, ready for a LIVE viva (needs a working Groq key)
  await Submission.create({
    student_id: ravi.id, assignment_id: assignment.id, content: CODE, file_name: 'Stack.java',
    status: 'analyzed', knowledge_profile: PROFILE,
  });

  console.log('Demo data created. Everyone signs in with the password:', PASSWORD);
  console.log('  Instructor: demo.instructor@codeviva.test  (open the assignment, then the report for Asha)');
  console.log('  Student with a finished viva: asha@codeviva.test');
  console.log('  Student ready to take a live viva: ravi@codeviva.test');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());