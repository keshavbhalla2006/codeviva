const { Op, UniqueConstraintError } = require('sequelize');
const { sequelize, Assignment, Submission, VivaSession, Question, Response, Assessment } = require('../models');
const { parseId } = require('../utils/validate');
const engine = require('../services/viva.engine');
const { generateQuestion, evaluateAnswer, ExaminerError } = require('../services/viva.service');
const { queueAssessment } = require('../services/assessment.service');

const MAX_ANSWER_CHARS = 3000;
const LOCK_TIMEOUT_MS = 60 * 1000; // a lock older than this is treated as abandoned (server crashed mid-answer)

const AI_BUSY = {
  message: 'The AI examiner is temporarily unavailable. Nothing was saved, so please send your answer again.',
};

// The student's own session, or (for viewing only) the session of an assignment the instructor owns.
// Anyone else gets null, which callers turn into 404.
async function loadSession(req, { studentOnly = false } = {}) {
  const id = parseId(req.params.id);
  if (!id) return null;

  const session = await VivaSession.findByPk(id, { include: [{ model: Submission, include: [Assignment] }] });
  if (!session) return null;

  const isOwner = session.Submission.student_id === req.user.id;
  const isInstructor =
    req.user.role === 'instructor' && session.Submission.Assignment.instructor_id === req.user.id;
  if (studentOnly) return isOwner ? session : null;
  return isOwner || isInstructor ? session : null;
}

// What the client sees. Students get questions and their own answers only. Grades, topics and depth
// stay hidden: showing them would let a student learn how the examiner adapts.
async function buildView(session, role) {
  const questions = await Question.findAll({
    where: { viva_session_id: session.id },
    include: [{ model: Response, required: false }],
    order: [['order_index', 'ASC']],
  });

  const forInstructor = role === 'instructor';
  const history = [];
  let pending = null;

  for (const q of questions) {
    if (q.Response) {
      const item = { order_index: q.order_index, question: q.text, answer: q.Response.answer_text };
      if (forInstructor) {
        Object.assign(item, {
          topic: q.topic,
          depth: q.depth,
          question_type: q.question_type,
          input_mode: q.Response.input_mode,
          classification: q.Response.classification,
          score: q.Response.score,
          feedback: q.Response.feedback,
          evaluation: q.Response.evaluation,
        });
      }
      history.push(item);
    } else {
      pending = { id: q.id, order_index: q.order_index, text: q.text };
    }
  }

  return {
    session: {
      id: session.id,
      status: session.status,
      answered: session.state.asked_total,
      total: session.state.max_questions,
      started_at: session.started_at,
      completed_at: session.completed_at,
    },
    history,
    pending_question: session.status === 'in_progress' ? pending : null,
  };
}

// POST /api/viva/start   body: { submission_id }   (student)
// Safe to call again: if a viva already exists it is returned, so this doubles as "resume".
exports.start = async (req, res, next) => {
  try {
    const submissionId = parseId(req.body.submission_id);
    if (!submissionId) return res.status(400).json({ message: 'submission_id is required' });

    const submission = await Submission.findByPk(submissionId, { include: [Assignment] });
    if (!submission || submission.student_id !== req.user.id) {
      return res.status(404).json({ message: 'Submission not found' });
    }

    const existing = await VivaSession.findOne({
      where: { submission_id: submission.id },
      include: [{ model: Submission }],
    });
    if (existing) return res.json(await buildView(existing, 'student'));

    if (submission.status !== 'analyzed') {
      return res.status(409).json({
        message: `Your submission is "${submission.status}". The viva can start once the analysis is finished.`,
      });
    }

    const assignment = submission.Assignment;
    const state = engine.startState(submission.knowledge_profile, assignment.max_questions);
    const first = state.pending;
    const topic = state.topics[first.topicIndex];

    let text;
    try {
      text = await generateQuestion({
        assignment,
        submission,
        topic,
        type: first.type,
        depth: first.depth,
        previous: null,
        askedQuestions: [],
      });
    } catch (err) {
      if (err instanceof ExaminerError) {
        console.error('Viva start failed:', err.message);
        return res.status(502).json(AI_BUSY);
      }
      throw err;
    }

    try {
      const session = await sequelize.transaction(async (t) => {
        const created = await VivaSession.create({ submission_id: submission.id, state }, { transaction: t });
        await Question.create(
          {
            viva_session_id: created.id,
            order_index: 1,
            topic: topic.name,
            depth: first.depth,
            question_type: first.type,
            text,
          },
          { transaction: t }
        );
        return created;
      });
      const full = await VivaSession.findByPk(session.id, { include: [{ model: Submission }] });
      res.status(201).json(await buildView(full, 'student'));
    } catch (err) {
      // Two start requests at the same moment: the unique index lets only one through
      if (err instanceof UniqueConstraintError) {
        const other = await VivaSession.findOne({
          where: { submission_id: submission.id },
          include: [{ model: Submission }],
        });
        return res.json(await buildView(other, 'student'));
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
};

// GET /api/viva/:id   (the student, or the instructor who owns the assignment)
exports.getOne = async (req, res, next) => {
  try {
    const session = await loadSession(req);
    if (!session) return res.status(404).json({ message: 'Viva session not found' });
    res.json(await buildView(session, req.user.role));
  } catch (err) {
    next(err);
  }
};

// POST /api/viva/:id/answer   body: { answer }   (student)
// One turn: grade the answer -> engine decides the next step -> write the next question -> save everything.
// All AI calls happen BEFORE anything is saved, so a failure never leaves half a turn behind.
exports.answer = async (req, res, next) => {
  let lockedId = null;
  try {
    const loaded = await loadSession(req, { studentOnly: true });
    if (!loaded) return res.status(404).json({ message: 'Viva session not found' });
    if (loaded.status !== 'in_progress') return res.status(409).json({ message: 'This viva is already finished' });

    const answer = typeof req.body.answer === 'string' ? req.body.answer.trim() : '';
    if (!answer) return res.status(400).json({ message: 'answer is required' });
    if (answer.length > MAX_ANSWER_CHARS) {
      return res.status(400).json({ message: `Answer is too long (max ${MAX_ANSWER_CHARS} characters)` });
    }

    const inputMode = req.body.input_mode === undefined ? 'text' : req.body.input_mode;
    if (!['text', 'voice'].includes(inputMode)) return res.status(400).json({ message: 'input_mode must be text or voice' });
    if (inputMode === 'voice' && loaded.Submission.Assignment.viva_mode !== 'voice') {
      return res.status(400).json({ message: 'Voice answers are not enabled for this assignment' });
    }

    // Take the lock: only one answer per session may be processed at a time (double click, two tabs).
    const [locked] = await VivaSession.update(
      { busy_since: new Date() },
      {
        where: {
          id: loaded.id,
          status: 'in_progress',
          [Op.or]: [{ busy_since: null }, { busy_since: { [Op.lt]: new Date(Date.now() - LOCK_TIMEOUT_MS) } }],
        },
      }
    );
    if (!locked) return res.status(409).json({ message: 'Your previous answer is still being processed' });
    lockedId = loaded.id;

    // Reload after taking the lock so we work with the latest state
    const session = await VivaSession.findByPk(loaded.id);
    const { Submission: submission } = loaded;
    const { Assignment: assignment } = submission;
    const state = session.state;

    const questions = await Question.findAll({
      where: { viva_session_id: session.id },
      include: [{ model: Response, required: false }],
      order: [['order_index', 'ASC']],
    });
    const pendingQuestion = questions.find((q) => !q.Response);
    if (!pendingQuestion || !state.pending) {
      return res.status(409).json({ message: 'There is no question waiting for an answer' });
    }

    const topic = state.topics[state.pending.topicIndex];

    // 1) Grade the answer
    let evaluation;
    let next;
    let newState;
    let nextText = null;
    try {
      evaluation = await evaluateAnswer({
        submission,
        question: pendingQuestion.text,
        answer,
        topic,
        inputMode,
      });
      const classification = engine.scoreToClass(evaluation.score);
      evaluation.classification = classification;

      // 2) The engine (plain code) decides what happens next
      ({ state: newState, next } = engine.applyAnswer(state, classification));

      // 3) If the viva continues, write the next question
      if (next) {
        const nextTopic = newState.topics[next.topicIndex];
        const sameTopic = next.topicIndex === state.pending.topicIndex;
        nextText = await generateQuestion({
          assignment,
          submission,
          topic: nextTopic,
          type: next.type,
          depth: next.depth,
          previous: sameTopic ? { question: pendingQuestion.text, answer } : null,
          askedQuestions: questions.map((q) => q.text),
        });
      }
    } catch (err) {
      if (err instanceof ExaminerError) {
        console.error('Viva turn failed:', err.message);
        return res.status(502).json(AI_BUSY);
      }
      throw err;
    }

    // 4) Save the whole turn together
    let newQuestion = null;
    await sequelize.transaction(async (t) => {
      await Response.create(
        {
          question_id: pendingQuestion.id,
          answer_text: answer,
          input_mode: inputMode,
          classification: evaluation.classification,
          score: evaluation.score,
          feedback: evaluation.feedback,
          evaluation: {
            points_hit: evaluation.points_hit,
            points_missed: evaluation.points_missed,
            consistency: evaluation.consistency,
            consistency_note: evaluation.consistency_note,
          },
        },
        { transaction: t }
      );

      const patch = { state: newState, busy_since: null };
      if (!next) {
        patch.status = 'completed';
        patch.completed_at = new Date();
      }
      await session.update(patch, { transaction: t });

      // The viva is over: create the (pending) report record in the same transaction
      if (!next) {
        await Assessment.create({ viva_session_id: session.id, status: 'pending' }, { transaction: t });
      }

      if (next) {
        newQuestion = await Question.create(
          {
            viva_session_id: session.id,
            order_index: pendingQuestion.order_index + 1,
            topic: newState.topics[next.topicIndex].name,
            depth: next.depth,
            question_type: next.type,
            text: nextText,
          },
          { transaction: t }
        );
      }
    });

    if (!next) queueAssessment(session.id); // build the report in the background


    // The student only learns whether there is another question. Never the grade.
    res.json({
      completed: !next,
      question: newQuestion
        ? { id: newQuestion.id, order_index: newQuestion.order_index, text: newQuestion.text }
        : null,
      progress: { answered: newState.asked_total, total: newState.max_questions },
    });
  } catch (err) {
    next(err);
  } finally {
    if (lockedId) {
      await VivaSession.update({ busy_since: null }, { where: { id: lockedId } }).catch(() => { });
    }
  }
};