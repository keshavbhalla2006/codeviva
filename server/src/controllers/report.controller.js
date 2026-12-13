const { Submission, Assignment, VivaSession, User, Assessment, EvaluationEvidence } = require('../models');
const { parseId } = require('../utils/validate');
const { queueAssessment, loadTranscript, STALE_MS } = require('../services/assessment.service');

// Reports are for the instructor who owns the assignment. Anyone else gets null, which becomes 404.
async function loadOwnedSession(req) {
  const id = parseId(req.params.sessionId);
  if (!id) return null;

  const session = await VivaSession.findByPk(id, {
    include: [
      {
        model: Submission,
        include: [Assignment, { model: User, as: 'student', attributes: ['id', 'name', 'email'] }],
      },
    ],
  });
  if (!session || session.Submission.Assignment.instructor_id !== req.user.id) return null;
  return session;
}

// GET /api/reports/:sessionId   (instructor)
exports.get = async (req, res, next) => {
  try {
    const session = await loadOwnedSession(req);
    if (!session) return res.status(404).json({ message: 'Viva session not found' });
    if (session.status !== 'completed') return res.status(409).json({ message: 'The viva is not finished yet' });

    const { Submission: submission } = session;
    const { Assignment: assignment } = submission;
    const assessment = await Assessment.findOne({ where: { viva_session_id: session.id } });

    const report = {
      notice:
        'Advisory report. It shows demonstrated understanding and answer consistency as evidence for instructor review. It does not prove authorship or academic dishonesty.',
      report_status: assessment ? assessment.status : 'missing',
      report_error: assessment && assessment.status === 'failed' ? assessment.error : null,
      student: submission.student,
      assignment: {
        id: assignment.id,
        title: assignment.title,
        submission_type: assignment.submission_type,
        language: assignment.language,
      },
      submission: { id: submission.id, file_name: submission.file_name },
      session: {
        id: session.id,
        started_at: session.started_at,
        completed_at: session.completed_at,
        answered: session.state.asked_total,
        total: session.state.max_questions,
      },
      topics: session.state.topics.map((t) => ({ name: t.name, asked: t.asked, depth_reached: t.depth_reached })),
      transcript: await loadTranscript(session.id),
    };

    if (assessment && assessment.status === 'ready') {
      report.assessment = {
        overall_score: assessment.overall_score,
        summary: assessment.summary,
        strengths: assessment.strengths,
        weak_areas: assessment.weak_areas,
        flags: assessment.flags,
        generated_at: assessment.updatedAt,
      };
      report.dimensions = await EvaluationEvidence.findAll({
        where: { assessment_id: assessment.id },
        attributes: ['dimension', 'score', 'evidence_text', 'execution_match'],
        order: [['id', 'ASC']],
      });
    }

    res.json({ report });
  } catch (err) {
    next(err);
  }
};

// POST /api/reports/:sessionId/regenerate   (instructor)
// For failed reports, reports stuck in "pending", and viva sessions that finished before reports existed.
exports.regenerate = async (req, res, next) => {
  try {
    const session = await loadOwnedSession(req);
    if (!session) return res.status(404).json({ message: 'Viva session not found' });
    if (session.status !== 'completed') return res.status(409).json({ message: 'The viva is not finished yet' });

    const [assessment] = await Assessment.findOrCreate({
      where: { viva_session_id: session.id },
      defaults: { status: 'failed', error: 'Report was never generated' },
    });

    const stuck = assessment.status === 'pending' && Date.now() - new Date(assessment.updatedAt).getTime() > STALE_MS;
    if (assessment.status === 'ready' || (assessment.status === 'pending' && !stuck)) {
      return res.status(409).json({ message: `The report is "${assessment.status}", nothing to regenerate` });
    }

    await assessment.update({ status: 'pending', error: null });
    queueAssessment(session.id);
    res.status(202).json({ report_status: 'pending' });
  } catch (err) {
    next(err);
  }
};