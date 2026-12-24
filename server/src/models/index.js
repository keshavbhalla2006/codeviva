const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

// ---------- Users & auth ----------
const User = sequelize.define('User', {
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(150), allowNull: false, unique: true },
  password_hash: { type: DataTypes.STRING, allowNull: false },
  role: { type: DataTypes.ENUM('student', 'instructor'), allowNull: false, defaultValue: 'student' },
});

// We store only a hash of each refresh token, never the token itself.
const RefreshToken = sequelize.define('RefreshToken', {
  token_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  expires_at: { type: DataTypes.DATE, allowNull: false },
  revoked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});

// ---------- Assignments & submissions ----------
const Assignment = sequelize.define('Assignment', {
  title: { type: DataTypes.STRING(200), allowNull: false },
  description: { type: DataTypes.TEXT },
  requirements: { type: DataTypes.TEXT },
  deadline: { type: DataTypes.DATE },
  submission_type: { type: DataTypes.ENUM('code', 'general'), allowNull: false, defaultValue: 'code' },
  submission_mode: { type: DataTypes.ENUM('editor', 'upload'), allowNull: false, defaultValue: 'editor' },
  language: { type: DataTypes.STRING(30) }, // for code assignments, e.g. "java"
  viva_mode: { type: DataTypes.ENUM('text', 'voice'), allowNull: false, defaultValue: 'text' }, // only text is built
  max_questions: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 6 }, // the "session budget"
  test_cases: { type: DataTypes.JSON }, // [{ input, expected_output }]
});

const Submission = sequelize.define(
  'Submission',
  {
    student_id: { type: DataTypes.INTEGER, allowNull: false },
    assignment_id: { type: DataTypes.INTEGER, allowNull: false },
    content: { type: DataTypes.TEXT('long'), allowNull: false },
    file_name: { type: DataTypes.STRING(255) },
    status: {
      type: DataTypes.ENUM('submitted', 'analyzing', 'analyzed', 'failed'),
      allowNull: false,
      defaultValue: 'submitted',
    },
    knowledge_profile: { type: DataTypes.JSON }, // output of the AI analysis (Phase 3)
    execution_result: { type: DataTypes.JSON }, // stub until Piston is available
    analysis_error: { type: DataTypes.STRING(500) }, // why the AI analysis failed, if it did
    test_pass_rate: { type: DataTypes.FLOAT },
  },
  // One submission per student per assignment (blocks duplicate submissions)
  { indexes: [{ unique: true, fields: ['student_id', 'assignment_id'] }] }
);

// ---------- Viva ----------
const VivaSession = sequelize.define(
  'VivaSession',
  {
    submission_id: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.ENUM('in_progress', 'completed'), allowNull: false, defaultValue: 'in_progress' },
    // Adaptive interview state: topics covered, depth per topic, pending question, question budget
    state: { type: DataTypes.JSON },
    busy_since: { type: DataTypes.DATE }, // set while an answer is being processed (blocks double submits)
    started_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    completed_at: { type: DataTypes.DATE },
  },
  // One viva per submission in this version
  { indexes: [{ unique: true, fields: ['submission_id'] }] }
);

const Question = sequelize.define('Question', {
  order_index: { type: DataTypes.INTEGER, allowNull: false },
  topic: { type: DataTypes.STRING(150) },
  depth: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }, // 1 foundational .. 3 deep reasoning
  question_type: {
    type: DataTypes.ENUM('base', 'deeper', 'clarifying', 'foundational', 'execution'),
    allowNull: false,
    defaultValue: 'base',
  },
  text: { type: DataTypes.TEXT, allowNull: false },
  execution_input: { type: DataTypes.TEXT }, // execution-type questions only
  expected_output: { type: DataTypes.TEXT }, // filled by the (stubbed) executor
});

const Response = sequelize.define('Response', {
  answer_text: { type: DataTypes.TEXT, allowNull: false },
  classification: { type: DataTypes.ENUM('strong', 'partial', 'weak') },
  score: { type: DataTypes.FLOAT }, // 0..1 for this answer
  feedback: { type: DataTypes.TEXT },
  execution_match: { type: DataTypes.BOOLEAN }, // null when not verified
  evaluation: { type: DataTypes.JSON }, // points hit/missed, consistency check from the evaluator
  input_mode: { type: DataTypes.ENUM('text', 'voice'), allowNull: false, defaultValue: 'text' }, // 'voice' = at least partly dictated
  answered_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
});

// ---------- Assessment ----------
const Assessment = sequelize.define(
  'Assessment',
  {
    viva_session_id: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.ENUM('pending', 'ready', 'failed'), allowNull: false, defaultValue: 'pending' },
    error: { type: DataTypes.STRING(500) }, // why report generation failed, if it did
    overall_score: { type: DataTypes.FLOAT },
    summary: { type: DataTypes.TEXT },
    strengths: { type: DataTypes.JSON },
    weak_areas: { type: DataTypes.JSON },
    flags: { type: DataTypes.JSON }, // items for instructor review
  },
  // One assessment per viva session
  { indexes: [{ unique: true, fields: ['viva_session_id'] }] }
);

const EvaluationEvidence = sequelize.define('EvaluationEvidence', {
  dimension: { type: DataTypes.STRING(60), allowNull: false },
  score: { type: DataTypes.FLOAT }, // per-dimension score (0..1); null = not assessed, // per-dimension score (0..1)
  evidence_text: { type: DataTypes.TEXT },
  execution_match: { type: DataTypes.BOOLEAN },
});

// ---------- Associations ----------
User.hasMany(RefreshToken, { foreignKey: 'user_id', onDelete: 'CASCADE' });
RefreshToken.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(Assignment, { foreignKey: 'instructor_id', as: 'assignments' });
Assignment.belongsTo(User, { foreignKey: 'instructor_id', as: 'instructor' });

User.hasMany(Submission, { foreignKey: 'student_id' });
Submission.belongsTo(User, { foreignKey: 'student_id', as: 'student' });

Assignment.hasMany(Submission, { foreignKey: 'assignment_id' });
Submission.belongsTo(Assignment, { foreignKey: 'assignment_id' });

Submission.hasMany(VivaSession, { foreignKey: 'submission_id' });
VivaSession.belongsTo(Submission, { foreignKey: 'submission_id' });

VivaSession.hasMany(Question, { foreignKey: 'viva_session_id' });
Question.belongsTo(VivaSession, { foreignKey: 'viva_session_id' });

Question.hasOne(Response, { foreignKey: 'question_id' });
Response.belongsTo(Question, { foreignKey: 'question_id' });

VivaSession.hasOne(Assessment, { foreignKey: 'viva_session_id' });
Assessment.belongsTo(VivaSession, { foreignKey: 'viva_session_id' });

Assessment.hasMany(EvaluationEvidence, { foreignKey: 'assessment_id', as: 'evidence' });
EvaluationEvidence.belongsTo(Assessment, { foreignKey: 'assessment_id' });

module.exports = {
  sequelize,
  User,
  RefreshToken,
  Assignment,
  Submission,
  VivaSession,
  Question,
  Response,
  Assessment,
  EvaluationEvidence,
};