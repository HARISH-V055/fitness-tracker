const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { chat, suggest } = require('../controllers/coachController');

router.post('/chat', auth, chat);
router.post('/suggest', auth, suggest);

module.exports = router;
