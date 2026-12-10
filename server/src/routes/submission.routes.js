const router = require('express').Router();
const { protect, requireRole } = require('../middleware/auth');
const submissions = require('../controllers/submission.controller');

router.use(protect);

// '/mine' must be declared before '/:id', otherwise Express treats "mine" as an id
router.get('/mine', requireRole('student'), submissions.listMine);
router.get('/:id', submissions.getOne);
router.put('/:id', requireRole('student'), submissions.update);
router.post('/:id/analyze', submissions.analyze);

module.exports = router;