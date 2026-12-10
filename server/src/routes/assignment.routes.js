const router = require('express').Router();
const { protect, requireRole } = require('../middleware/auth');
const assignments = require('../controllers/assignment.controller');
const submissions = require('../controllers/submission.controller');

router.use(protect);

router.post('/', requireRole('instructor'), assignments.create);
router.get('/', assignments.list);
router.get('/:id', assignments.getOne);
router.put('/:id', requireRole('instructor'), assignments.update);
router.get('/:id/submissions', requireRole('instructor'), assignments.listSubmissions);

router.post('/:assignmentId/submissions', requireRole('student'), submissions.create);

module.exports = router;