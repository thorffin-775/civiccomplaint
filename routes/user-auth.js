const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { validatePassword } = require('../utils/password-validation');
const GOOGLE_USER_EMAIL = 'jeemains2023april@gmail.com';
const GOOGLE_OFFICER_EMAIL = 'bikramkumaryadav69@gmail.com';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const signToken = (user) => jwt.sign(
  { id: user._id, entity: 'user', role: user.role || 'user' },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
);

// POST /api/user-auth/register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name, mobile } = req.body;
    if (!email || !password || !name || !mobile) {
      return res.status(400).json({ message: 'All fields required' });
    }
    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'User already exists' });

    const pwCheck = validatePassword(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ message: 'Password must satisfy these conditions' });
    }

    const hash = await bcrypt.hash(password, 10);
    const user = new User({
      email: email.toLowerCase().trim(),
      passwordHash: hash,
      name: name.trim(),
      mobile: mobile.trim(),
      role: 'user'
    });
    await user.save();
    res.json({ message: 'User registered successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

// POST /api/user-auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: (email || '').toLowerCase().trim() });
    if (!user) return res.status(401).json({ message: 'Invalid credentials' });
    if (user.role !== 'user') return res.status(403).json({ message: 'Use officer portal for this account' });
    
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ message: 'Invalid credentials' });
    
    const token = signToken(user);
    res.json({ token, user: { email: user.email, name: user.name, mobile: user.mobile, role: user.role } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

// POST /api/user-auth/google
router.post('/google', async (req, res) => {
  try {
    const { idToken } = req.body;
    if (!idToken) return res.status(400).json({ message: 'Missing Google ID token' });

    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    if (!payload?.email) return res.status(401).json({ message: 'Invalid Google profile' });

    const email = payload.email.toLowerCase();
    let role = null;
    if (email === GOOGLE_USER_EMAIL) role = 'user';
    if (email === GOOGLE_OFFICER_EMAIL) role = req.body.roleHint || 'admin';
    if (!role || !['user', 'admin', 'pwd', 'municipal', 'contractor', 'revenue'].includes(role)) {
      return res.status(403).json({ message: 'Unauthorized Google account' });
    }

    let user = await User.findOne({ email });
    if (!user) {
      user = new User({
        email,
        name: payload.name || email.split('@')[0],
        mobile: '',
        role,
        googleId: payload.sub,
        department: role === 'user' ? '' : 'Government',
        state: 'Haryana'
      });
    } else {
      user.googleId = payload.sub;
      if (role === 'user') user.role = 'user';
      if (email === GOOGLE_OFFICER_EMAIL && req.body.roleHint) user.role = req.body.roleHint;
    }
    await user.save();

    const token = signToken(user);
    res.json({
      token,
      user: { email: user.email, name: user.name, mobile: user.mobile, role: user.role }
    });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

module.exports = router;