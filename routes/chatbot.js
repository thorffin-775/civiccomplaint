const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Admin = require('../models/Admin');
const { handleChatMessage } = require('../services/chatbotService');

// Rate limiter for chatbot queries (30 requests per minute per IP)
const chatbotLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: {
    success: false,
    message: 'Too many requests. Please wait a moment before sending another message.'
  }
});

/**
 * Optional authentication middleware:
 * Attaches user context if a valid Bearer token is sent,
 * but does NOT block anonymous public citizens.
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (decoded.entity === 'admin') {
        const admin = await Admin.findById(decoded.id);
        if (admin) req.user = { _id: admin._id, name: admin.name || 'Admin', role: 'admin' };
      } else {
        const user = await User.findById(decoded.id);
        if (user && user.isActive !== false) {
          req.user = user;
        }
      }
    }
  } catch (e) {
    // Ignore invalid/expired tokens for chatbot queries
    req.user = null;
  }
  next();
};

/**
 * Check chatbot status & whether Gemini is configured
 */
router.get('/status', (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  const isConfigured = Boolean(apiKey && apiKey !== 'your_gemini_api_key_here' && apiKey.trim().length > 0);
  res.json({
    active: true,
    geminiConfigured: isConfigured,
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  });
});

/**
 * Main chat message handler
 */
router.post('/message', chatbotLimiter, optionalAuth, async (req, res) => {
  try {
    const { message, history } = req.body;
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Message is required.' });
    }

    const reply = await handleChatMessage({
      message: message.trim(),
      history: Array.isArray(history) ? history : [],
      userContext: req.user || null
    });

    res.json({
      success: true,
      reply
    });
  } catch (err) {
    console.error('Chatbot route error:', err);
    res.status(500).json({
      success: false,
      message: 'Failed to process chat message',
      error: err.message
    });
  }
});

module.exports = router;
