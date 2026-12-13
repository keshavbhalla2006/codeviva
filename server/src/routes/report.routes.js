const router = require('express').Router();
const { protect, requireRole } = require('../middleware/auth');
const reports = require('../controllers/report.controller');

router.use(protect, requireRole('instructor'));

router.get('/:sessionId', reports.get);
router.post('/:sessionId/regenerate', reports.regenerate);

module.exports = router;