const { Assignment, Submission, User, VivaSession, Assessment } = require('../models');
const { parseId } = require('../utils/validate');

const LANGUAGES = ['java', 'javascript', 'python', 'cpp', 'c'];

// Checks and cleans the request body. Returns { error } or { data }.
// partial = true for updates: only fields that are present get validated.
function validateAssignment(body, { partial = false } = {}) {
  const data = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('title')) {
    if (typeof body.title !== 'string' || !body.title.trim()) return { error: 'title is required' };
    data.title = body.title.trim().slice(0, 200);
  }

  for (const field of ['description', 'requirements']) {
    if (has(field)) {
      if (typeof body[field] !== 'string') return { error: `${field} must be text` };
      data[field] = body[field].trim();
    }
  }

  if (has('deadline')) {
    if (body.deadline === null || body.deadline === '') {
      data.deadline = null;
    } else {
      const d = new Date(body.deadline);
      if (Number.isNaN(d.getTime())) return { error: 'deadline is not a valid date' };
      data.deadline = d;
    }
  }

  if (has('viva_mode')) {
    if (!['text', 'voice'].includes(body.viva_mode)) return { error: 'viva_mode must be text or voice' };
    data.viva_mode = body.viva_mode;
  }

  if (has('max_questions')) {
    const n = Number(body.max_questions);
    if (!Number.isInteger(n) || n < 3 || n > 15) {
      return { error: 'max_questions must be a whole number between 3 and 15' };
    }
    data.max_questions = n;
  }

  if (has('test_cases')) {
    const tc = body.test_cases;
    const ok =
      Array.isArray(tc) &&
      tc.length <= 20 &&
      tc.every((t) => t && typeof t.input === 'string' && typeof t.expected_output === 'string');
    if (!ok) return { error: 'test_cases must be an array (max 20) of { input, expected_output } strings' };
    data.test_cases = tc;
  }

  // These cannot be changed after creation (submissions depend on them)
  if (!partial) {
    const type = body.submission_type || 'code';
    const mode = body.submission_mode || 'editor';
    if (!['code', 'general'].includes(type)) return { error: 'submission_type must be code or general' };
    if (!['editor', 'upload'].includes(mode)) return { error: 'submission_mode must be editor or upload' };
    data.submission_type = type;
    data.submission_mode = mode;

    if (type === 'code') {
      const lang = String(body.language || '').toLowerCase();
      if (!LANGUAGES.includes(lang)) return { error: `language must be one of: ${LANGUAGES.join(', ')}` };
      data.language = lang;
    }
  }

  return { data };
}

// Loads an assignment and checks that the logged-in instructor owns it.
// Returns the assignment, or sends the error response and returns null.
async function loadOwnedAssignment(req, res) {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ message: 'Invalid assignment id' });
    return null;
  }
  const assignment = await Assignment.findByPk(id);
  if (!assignment) {
    res.status(404).json({ message: 'Assignment not found' });
    return null;
  }
  if (assignment.instructor_id !== req.user.id) {
    res.status(403).json({ message: 'This is not your assignment' });
    return null;
  }
  return assignment;
}

exports.create = async (req, res, next) => {
  try {
    const { error, data } = validateAssignment(req.body);
    if (error) return res.status(400).json({ message: error });

    const assignment = await Assignment.create({ ...data, instructor_id: req.user.id });
    res.status(201).json({ assignment });
  } catch (err) {
    next(err);
  }
};

// Instructor: their own assignments. Student: all assignments (no enrollment in the MVP),
// each with the student's own submission status. Test cases are hidden from students.
exports.list = async (req, res, next) => {
  try {
    if (req.user.role === 'instructor') {
      const rows = await Assignment.findAll({
        where: { instructor_id: req.user.id },
        include: [{ model: Submission, attributes: ['id'] }],
        order: [['createdAt', 'DESC']],
      });
      const assignments = rows.map((a) => {
        const json = a.toJSON();
        json.submission_count = json.Submissions.length;
        delete json.Submissions;
        return json;
      });
      return res.json({ assignments });
    }

    const rows = await Assignment.findAll({
      attributes: { exclude: ['test_cases'] },
      include: [
        { model: User, as: 'instructor', attributes: ['id', 'name'] },
        { model: Submission, where: { student_id: req.user.id }, required: false, attributes: ['id', 'status'] },
      ],
      order: [['createdAt', 'DESC']],
    });
    const assignments = rows.map((a) => {
      const json = a.toJSON();
      json.my_submission = json.Submissions[0] || null;
      delete json.Submissions;
      return json;
    });
    res.json({ assignments });
  } catch (err) {
    next(err);
  }
};

exports.getOne = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid assignment id' });

    const assignment = await Assignment.findByPk(id, {
      include: [{ model: User, as: 'instructor', attributes: ['id', 'name'] }],
    });
    if (!assignment) return res.status(404).json({ message: 'Assignment not found' });

    const json = assignment.toJSON();
    if (req.user.role === 'student') {
      delete json.test_cases; // hidden tests stay hidden
    } else if (assignment.instructor_id !== req.user.id) {
      return res.status(403).json({ message: 'This is not your assignment' });
    }
    res.json({ assignment: json });
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const assignment = await loadOwnedAssignment(req, res);
    if (!assignment) return;

    const { error, data } = validateAssignment(req.body, { partial: true });
    if (error) return res.status(400).json({ message: error });

    await assignment.update(data);
    res.json({ assignment });
  } catch (err) {
    next(err);
  }
};

// Instructor: everyone who submitted to one of their assignments (no code content in the list)
// Instructor: everyone who submitted to one of their assignments, with viva and report status (no code content)
exports.listSubmissions = async (req, res, next) => {
  try {
    const assignment = await loadOwnedAssignment(req, res);
    if (!assignment) return;

    const rows = await Submission.findAll({
      where: { assignment_id: assignment.id },
      attributes: ['id', 'student_id', 'status', 'test_pass_rate', 'createdAt', 'updatedAt'],
      include: [
        { model: User, as: 'student', attributes: ['id', 'name', 'email'] },
        {
          model: VivaSession,
          required: false,
          attributes: ['id', 'status', 'completed_at'],
          include: [{ model: Assessment, required: false, attributes: ['status', 'overall_score', 'flags'] }],
        },
      ],
      order: [['createdAt', 'ASC']],
    });

    const submissions = rows.map((row) => {
      const json = row.toJSON();
      const v = json.VivaSessions && json.VivaSessions[0];
      delete json.VivaSessions;
      json.viva = v
        ? {
          session_id: v.id,
          status: v.status,
          completed_at: v.completed_at,
          report_status: v.Assessment ? v.Assessment.status : null,
          overall_score: v.Assessment ? v.Assessment.overall_score : null,
          flag_count: v.Assessment && Array.isArray(v.Assessment.flags) ? v.Assessment.flags.length : 0,
        }
        : null;
      return json;
    });
    res.json({ assignment: { id: assignment.id, title: assignment.title }, submissions });
  } catch (err) {
    next(err);
  }
};