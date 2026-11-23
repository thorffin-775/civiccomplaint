const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const Admin = require('../models/Admin');
const User = require('../models/User');
const Report = require('../models/Report');
const { authenticate, requireRoles } = require('../middleware/rbac');

const DEPT_TYPES = ['pwd_state', 'pwd_district', 'municipal', 'revenue', 'contractor'];

const roleFromDepartmentType = (dt) => {
  if (dt === 'pwd_state' || dt === 'pwd_district') return 'pwd';
  if (dt === 'municipal') return 'municipal';
  if (dt === 'revenue') return 'revenue';
  if (dt === 'contractor') return 'contractor';
  return null;
};

const canCreateDepartmentType = (creatorRole, departmentType) => {
  if (creatorRole === 'admin') return DEPT_TYPES.includes(departmentType);
  if (creatorRole === 'municipal') return ['revenue', 'contractor'].includes(departmentType);
  if (creatorRole === 'pwd') return departmentType === 'contractor';
  return false;
};

const officerListQueryFor = (viewerRole) => {
  if (viewerRole === 'admin') return { role: { $nin: ['user'] } };
  if (viewerRole === 'revenue') return { role: { $nin: ['user'] } };
  if (viewerRole === 'municipal') {
    return {
      $or: [
        { role: 'revenue' },
        { role: 'contractor' },
        { role: 'pwd', departmentType: 'pwd_district' }
      ]
    };
  }
  if (viewerRole === 'pwd') return { role: 'contractor' };
  return { _id: null };
};

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const OFFICER_EMAIL = 'bikramkumaryadav69@gmail.com';
const signOfficerToken = (user) => jwt.sign(
  { id: user._id, entity: 'user', role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
);

// POST /api/auth/register  -> optional, keep protected if used. For initial setup you can call once.
router.post('/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password required' });
    const exists = await Admin.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Admin exists' });
    const hash = await bcrypt.hash(password, 10);
    const admin = new Admin({ email, passwordHash: hash, name });
    await admin.save();
    res.json({ message: 'Admin created' });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalized = (email || '').toLowerCase().trim();
    let user = await User.findOne({ email: normalized });
    if (user && ['admin', 'pwd', 'municipal', 'contractor', 'revenue'].includes(user.role)) {
      const ok = await bcrypt.compare(password, user.passwordHash || '');
      if (!ok) return res.status(401).json({ message: 'Invalid credentials' });
      const token = signOfficerToken(user);
      return res.json({ token, admin: { email: user.email, name: user.name, role: user.role } });
    }

    const admin = await Admin.findOne({ email: normalized });
    if (!admin) return res.status(401).json({ message: 'Invalid credentials' });
    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) return res.status(401).json({ message: 'Invalid credentials' });
    const token = jwt.sign({ id: admin._id, entity: 'admin', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
    res.json({ token, admin: { email: admin.email, name: admin.name, role: 'admin' } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

// POST /api/auth/login/unlimited - for unlimited access
router.post('/login/unlimited', async (req, res) => {
  try {
    const { email, password, roleHint } = req.body;
    const normalized = (email || '').toLowerCase().trim();
    const officer = await User.findOne({ email: normalized, role: { $in: ['admin', 'pwd', 'municipal', 'contractor', 'revenue'] } });
    if (officer) {
      const effectiveRole = ['admin', 'pwd', 'municipal', 'contractor', 'revenue'].includes(roleHint)
        ? roleHint
        : officer.role;
      const token = jwt.sign(
        { id: officer._id, entity: 'user', role: effectiveRole },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
      );
      return res.json({ token, admin: { email: officer.email, name: officer.name, role: effectiveRole } });
    }
    const admin = await Admin.findOne({ email: normalized });
    if (!admin) return res.status(401).json({ message: 'Admin not found' });
    const token = jwt.sign({ id: admin._id, entity: 'admin', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
    res.json({ token, admin: { email: admin.email, name: admin.name, role: 'admin' } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/google', async (req, res) => {
  try {
    const { idToken, roleHint } = req.body;
    if (!idToken) return res.status(400).json({ message: 'Missing Google ID token' });
    const ticket = await googleClient.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    const email = payload?.email?.toLowerCase();
    if (!email || email !== OFFICER_EMAIL) {
      return res.status(403).json({ message: 'Unauthorized Google account for officer login' });
    }
    const role = ['admin', 'pwd', 'municipal', 'contractor', 'revenue'].includes(roleHint) ? roleHint : 'admin';
    let user = await User.findOne({ email });
    if (!user) {
      user = new User({
        email,
        name: payload.name || 'Officer',
        role,
        department: 'Government',
        district: 'Faridabad',
        state: 'Haryana',
        googleId: payload.sub
      });
    } else {
      user.googleId = payload.sub;
      user.role = role;
    }
    await user.save();
    const token = signOfficerToken(user);
    res.json({ token, admin: { email: user.email, name: user.name, role: user.role } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/users', authenticate, requireRoles('admin', 'pwd', 'municipal'), async (req, res) => {
  try {
    const base = officerListQueryFor(req.role);
    const query = { ...base };
    if (req.query.role) query.role = req.query.role;
    const users = await User.find(query).select('-passwordHash').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/users', authenticate, requireRoles('admin', 'pwd', 'municipal'), async (req, res) => {
  try {
    const { name, email, password, role, department, district, state } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ message: 'name, email, password, role required' });
    if (req.role === 'pwd' && role !== 'contractor') return res.status(403).json({ message: 'PWD can only create contractor accounts' });
    if (req.role === 'municipal' && !['contractor', 'revenue'].includes(role)) {
      return res.status(403).json({ message: 'Municipal can only create revenue or contractor accounts' });
    }
    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) return res.status(400).json({ message: 'User already exists' });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      passwordHash,
      role,
      departmentType: role === 'contractor' ? 'contractor' : role === 'revenue' ? 'revenue' : '',
      department: department || '',
      district: district || 'Faridabad',
      state: state || 'Haryana',
      createdBy: req.user._id,
      createdByName: req.user.name || req.user.email || ''
    });
    res.status(201).json({ message: 'User created', user: { _id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/officers/assignable', authenticate, requireRoles('admin', 'pwd', 'municipal'), async (req, res) => {
  try {
    const target = (req.query.target || '').trim();
    const map = {
      pwd: { role: 'pwd' },
      municipal: { role: 'municipal' },
      revenue: { role: 'revenue' },
      contractor: { role: 'contractor' }
    };
    if (req.role === 'pwd' || req.role === 'municipal') {
      if (target !== 'contractor') {
        return res.status(403).json({ message: 'You may only assign contractors' });
      }
    }
    const q = map[target];
    if (!q) return res.status(400).json({ message: 'Invalid target (pwd|municipal|revenue|contractor)' });
    const officers = await User.find({ ...q, isActive: { $ne: false } })
      .select('name email role department departmentType district state mobile')
      .sort({ name: 1 });
    res.json(officers);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/officers', authenticate, requireRoles('admin', 'pwd', 'municipal', 'revenue'), async (req, res) => {
  try {
    if (req.role === 'contractor') return res.status(403).json({ message: 'Forbidden' });
    const parts = [officerListQueryFor(req.role)];
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      parts.push({
        $or: [
          { name: rx },
          { email: rx },
          { username: rx },
          { department: rx },
          { district: rx }
        ]
      });
    }
    const q = parts.length === 1 ? parts[0] : { $and: parts };
    const officers = await User.find(q).select('-passwordHash').sort({ createdAt: -1 }).limit(500);
    res.json(officers);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/officers/:id', authenticate, requireRoles('admin', 'pwd', 'municipal', 'revenue'), async (req, res) => {
  try {
    const officer = await User.findById(req.params.id).select('-passwordHash');
    if (!officer || officer.role === 'user') return res.status(404).json({ message: 'Not found' });
    const vis = officerListQueryFor(req.role);
    const ok = await User.countDocuments({ _id: officer._id, ...vis });
    if (!ok) return res.status(403).json({ message: 'Forbidden' });
    const assignedComplaints = await Report.countDocuments({
      deleted: false,
      $or: [
        { assignedPwdOfficer: officer._id },
        { assignedMunicipalOfficer: officer._id },
        { assignedRevenueOfficer: officer._id },
        { assignedContractor: officer._id }
      ]
    });
    res.json({ ...officer.toObject(), assignedComplaints });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/officers', authenticate, requireRoles('admin', 'pwd', 'municipal'), async (req, res) => {
  try {
    const {
      name,
      departmentType,
      state,
      district,
      email,
      username,
      password,
      mobile,
      address,
      department
    } = req.body;
    if (!name || !email || !password || !departmentType) {
      return res.status(400).json({ message: 'name, email, password, departmentType required' });
    }
    if (!DEPT_TYPES.includes(departmentType)) return res.status(400).json({ message: 'Invalid departmentType' });
    if (!canCreateDepartmentType(req.role, departmentType)) {
      return res.status(403).json({ message: 'You cannot create this officer type' });
    }
    const role = roleFromDepartmentType(departmentType);
    if (!role) return res.status(400).json({ message: 'Invalid role mapping' });

    const emailNorm = email.toLowerCase().trim();
    const existsEmail = await User.findOne({ email: emailNorm });
    if (existsEmail) return res.status(400).json({ message: 'Email already in use' });
    if (username) {
      const existsUser = await User.findOne({ username: String(username).trim() });
      if (existsUser) return res.status(400).json({ message: 'User ID already in use' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: emailNorm,
      username: username ? String(username).trim() : undefined,
      passwordHash,
      role,
      departmentType,
      department: (department || '').trim() || (departmentType === 'municipal' ? 'municipal_faridabad' : departmentType.startsWith('pwd') ? 'pwd_faridabad' : ''),
      district: (district || '').trim() || 'Faridabad',
      state: (state || '').trim() || 'Haryana',
      mobile: (mobile || '').trim(),
      address: (address || '').trim(),
      createdBy: req.user._id,
      createdByName: req.user.name || req.user.email || ''
    });
    res.status(201).json({ message: 'Officer created', user: { _id: user._id, name: user.name, email: user.email, role: user.role, departmentType: user.departmentType } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

module.exports = router;
