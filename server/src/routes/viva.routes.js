const router = require('express').Router();
const { protect, requireRole } = require('../middleware/auth');
const viva = require('../controllers/viva.controller');

router.use(protect);

router.post('/start', requireRole('student'), viva.start);
router.get('/:id', viva.getOne);
router.post('/:id/answer', requireRole('student'), viva.answer);

module.exports = router;
