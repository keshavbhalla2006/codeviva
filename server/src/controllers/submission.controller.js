const { UniqueConstraintError } = require('sequelize');
const { Assignment, Submission, VivaSession, User } = require('../models');
const { parseId } = require('../utils/validate');
const { queueAnalysis } = require('../services/analysis.service');

const MAX_CONTENT_CHARS = 100000;
const STALE_ANALYSIS_MS = 2 * 60 * 1000; // "analyzing" for longer than this means it got stuck

function validateContent(body) {
  const { content, file_name } = body;
  if (typeof content !== 'string' || !content.trim()) return { error: 'content is required' };
  if (content.length > MAX_CONTENT_CHARS) {
    return { error: `content is too long (max ${MAX_CONTENT_CHARS} characters)` };
  }
  if (file_name !== undefined && typeof file_name !== 'string') return { error: 'file_name must be text' };
  return { data: { content, file_name: file_name ? file_name.slice(0, 255) : null } };
}

// A submission is visible to its student and to the instructor who owns the assignment.
// Anyone else gets null, which callers turn into 404 so we don't reveal that it exists.
async function loadAccessible(req) {
  const id = parseId(req.params.id);
  if (!id) return null;

  const submission = await Submission.findByPk(id, {
    include: [
      { model: Assignment },
      { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
    ],
  });
  if (!submission) return null;

  const isOwner = submission.student_id === req.user.id;
  const isInstructor = req.user.role === 'instructor' && submission.Assignment.instructor_id === req.user.id;
  return isOwner || isInstructor ? submission : null;
}

// POST /api/assignments/:assignmentId/submissions   (student)
exports.create = async (req, res, next) => {
  try {
    const assignmentId = parseId(req.params.assignmentId);
    if (!assignmentId) return res.status(400).json({ message: 'Invalid assignment id' });

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) return res.status(404).json({ message: 'Assignment not found' });

    if (assignment.deadline && new Date() > assignment.deadline) {
      return res.status(403).json({ message: 'The deadline for this assignment has passed' });
    }

    const { error, data } = validateContent(req.body);
    if (error) return res.status(400).json({ message: error });

    const existing = await Submission.findOne({
      where: { student_id: req.user.id, assignment_id: assignment.id },
    });
    if (existing) {
      return res.status(409).json({
        message: 'You have already submitted. Use PUT /api/submissions/:id to resubmit before your viva starts.',
        submission_id: existing.id,
      });
    }

    try {
      const submission = await Submission.create({
        ...data,
        student_id: req.user.id,
        assignment_id: assignment.id,
        status: 'analyzing',
      });
      queueAnalysis(submission.id); // runs in the background; the frontend polls the status
      res.status(201).json({ submission: { id: submission.id, status: submission.status } });
    } catch (err) {
      // Two requests at the same moment: the unique index in the DB catches the loser
      if (err instanceof UniqueConstraintError) {
        return res.status(409).json({ message: 'You have already submitted to this assignment' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
};

// GET /api/submissions/mine   (student)
exports.listMine = async (req, res, next) => {
  try {
    const submissions = await Submission.findAll({
      where: { student_id: req.user.id },
      attributes: { exclude: ['content', 'knowledge_profile', 'execution_result', 'analysis_error'] },
      include: [{ model: Assignment, attributes: ['id', 'title', 'submission_type', 'deadline', 'max_questions'] }],
      order: [['createdAt', 'DESC']],
    });
    res.json({ submissions });
  } catch (err) {
    next(err);
  }
};

// GET /api/submissions/:id   (owner student or the assignment's instructor)
exports.getOne = async (req, res, next) => {
  try {
    const submission = await loadAccessible(req);
    if (!submission) return res.status(404).json({ message: 'Submission not found' });

    const json = submission.toJSON();
    if (req.user.role === 'student') {
      // The knowledge profile steers the viva questions, so students must not see it before the viva.
      delete json.knowledge_profile;
      delete json.Assignment.test_cases;
      // Raw API errors are for the instructor, not the student
      json.analysis_error = json.analysis_error ? 'Analysis failed' : null;
    }
    res.json({ submission: json });
  } catch (err) {
    next(err);
  }
};

// PUT /api/submissions/:id   (student): resubmit, only until the viva has started
exports.update = async (req, res, next) => {
  try {
    const submission = await loadAccessible(req);
    if (!submission || submission.student_id !== req.user.id) {
      return res.status(404).json({ message: 'Submission not found' });
    }

    const { Assignment: assignment } = submission;
    if (assignment.deadline && new Date() > assignment.deadline) {
      return res.status(403).json({ message: 'The deadline for this assignment has passed' });
    }
    if (await VivaSession.count({ where: { submission_id: submission.id } })) {
      return res.status(409).json({ message: 'Your viva has already started, so you cannot resubmit' });
    }

    const { error, data } = validateContent(req.body);
    if (error) return res.status(400).json({ message: error });

    // New content means the old analysis is stale
    await submission.update({
      ...data,
      status: 'analyzing',
      knowledge_profile: null,
      execution_result: null,
      test_pass_rate: null,
      analysis_error: null,
    });
    queueAnalysis(submission.id);
    res.json({ submission: { id: submission.id, status: submission.status } });
  } catch (err) {
    next(err);
  }
};

// POST /api/submissions/:id/analyze   (owner student or the assignment's instructor)
// Retry button: for failed analyses, or ones stuck in "analyzing" (e.g. the server restarted mid-run).
exports.analyze = async (req, res, next) => {
  try {
    const submission = await loadAccessible(req);
    if (!submission) return res.status(404).json({ message: 'Submission not found' });

    if (await VivaSession.count({ where: { submission_id: submission.id } })) {
      return res.status(409).json({ message: 'The viva has already started, so the analysis can no longer change' });
    }

    const stuck =
      submission.status === 'analyzing' && Date.now() - new Date(submission.updatedAt).getTime() > STALE_ANALYSIS_MS;
    if (!['failed', 'submitted'].includes(submission.status) && !stuck) {
      return res.status(409).json({ message: `Analysis is "${submission.status}", nothing to retry` });
    }

    await submission.update({ status: 'analyzing', analysis_error: null });
    queueAnalysis(submission.id);
    res.status(202).json({ submission: { id: submission.id, status: 'analyzing' } });
  } catch (err) {
    next(err);
  }
};