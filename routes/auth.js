const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const Admin = require('../models/Admin');
const User = require('../models/User');
const Report = require('../models/Report');
const { authenticate, requireRoles } = require('../middleware/rbac');

const STAFF_ROLES = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je', 'contractor'];
const OFFICER_MANAGERS = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je'];
const roleFromDepartmentType = (departmentType) => STAFF_ROLES.includes(departmentType) ? departmentType : null;

const officerListQueryFor = (viewerRole) => {
  if (viewerRole === 'admin') return { role: { $in: STAFF_ROLES } };
  if (viewerRole === 'municipal_admin') return { role: { $in: STAFF_ROLES.filter((role) => role !== 'admin') } };
  if (viewerRole === 'xen_se') return { role: { $in: ['ae_sdo', 'je', 'contractor'] } };
  if (viewerRole === 'ae_sdo') return { role: { $in: ['je', 'contractor'] } };
  if (viewerRole === 'je') return { role: 'contractor' };
  return { _id: null };
};

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const OFFICER_EMAIL = 'bikramkumaryadav69@gmail.com';
const signOfficerToken = (user) => jwt.sign(
  { id: user._id, entity: 'user', role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
);

// Admin account creation is available only to an existing authenticated admin.
router.post('/register', authenticate, requireRoles('admin'), async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ message: 'Email and password required' });
    }
    const normalized = email.toLowerCase().trim();
    const exists = await Admin.findOne({ email: normalized });
    if (exists) return res.status(400).json({ message: 'Admin exists' });
    const hash = await bcrypt.hash(password, 10);
    const admin = new Admin({ email: normalized, passwordHash: hash, name });
    await admin.save();
    res.status(201).json({ message: 'Admin created' });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    const normalized = email.toLowerCase().trim();
    let user = await User.findOne({ email: normalized });
    if (user && STAFF_ROLES.includes(user.role)) {
      if (user.isActive === false) return res.status(403).json({ message: 'Account is inactive' });
      const ok = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
      if (!ok) return res.status(401).json({ message: 'Invalid credentials' });
      const token = signOfficerToken(user);
      return res.json({ token, admin: { email: user.email, name: user.name, role: user.role } });
    }

    const admin = await Admin.findOne({ email: normalized });
    if (!admin) return res.status(401).json({ message: 'Invalid credentials' });
    if (admin.isActive === false) return res.status(403).json({ message: 'Account is inactive' });
    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) return res.status(401).json({ message: 'Invalid credentials' });
    const token = jwt.sign({ id: admin._id, entity: 'admin', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
    res.json({ token, admin: { email: admin.email, name: admin.name, role: 'admin' } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/google', async (req, res) => {
  try {
    const { idToken } = req.body;
    if (!idToken) return res.status(400).json({ message: 'Missing Google ID token' });
    const ticket = await googleClient.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    const email = payload?.email?.toLowerCase();
    if (!email || email !== OFFICER_EMAIL) {
      return res.status(403).json({ message: 'Unauthorized Google account for officer login' });
    }
    let user = await User.findOne({ email });
    if (!user) {
      user = new User({
        email,
        name: payload.name || 'Officer',
        role: 'admin',
        department: 'Government',
        district: 'Faridabad',
        state: 'Haryana',
        googleId: payload.sub
      });
    } else {
      if (user.isActive === false) return res.status(403).json({ message: 'Account is inactive' });
      user.googleId = payload.sub;
    }
    await user.save();
    const token = signOfficerToken(user);
    res.json({ token, admin: { email: user.email, name: user.name, role: user.role } });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/users', authenticate, requireRoles(...OFFICER_MANAGERS), async (req, res) => {
  try {
    const base = officerListQueryFor(req.role);
    const query = req.query.role ? { $and: [base, { role: req.query.role }] } : base;
    const users = await User.find(query).select('-passwordHash').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/users', authenticate, requireRoles('admin'), async (req, res) => {
  try {
    const { name, email, password, role, department, district, state } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ message: 'name, email, password, role required' });
    if (!STAFF_ROLES.filter((item) => item !== 'admin').includes(role)) return res.status(400).json({ message: 'Invalid staff role' });
    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) return res.status(400).json({ message: 'User already exists' });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      passwordHash,
      role,
      departmentType: role,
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

router.get('/officers/assignable', authenticate, requireRoles(...OFFICER_MANAGERS), async (req, res) => {
  try {
    const target = (req.query.target || '').trim();
    const map = Object.fromEntries(STAFF_ROLES.filter((role) => role !== 'admin').map((role) => [role, { role }]));
    const nextRoles = {
      admin: STAFF_ROLES.filter((role) => role !== 'admin'),
      municipal_admin: ['xen_se'],
      xen_se: ['ae_sdo'],
      ae_sdo: ['je'],
      je: ['contractor']
    };
    if (!(nextRoles[req.role] || []).includes(target)) return res.status(403).json({ message: 'You cannot assign this role' });
    const q = map[target];
    const officers = await User.find({ ...q, isActive: { $ne: false } })
      .select('name email role department departmentType district state mobile')
      .sort({ name: 1 });
    res.json(officers);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/officers', authenticate, requireRoles(...OFFICER_MANAGERS), async (req, res) => {
  try {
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

router.get('/officers/:id', authenticate, requireRoles(...OFFICER_MANAGERS), async (req, res) => {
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
    const canEdit = ['admin', 'municipal_admin'].includes(req.role) &&
      STAFF_ROLES.includes(officer.role) && officer.role !== 'admin' &&
      String(officer.createdBy || '') === String(req.user._id);
    res.json({ ...officer.toObject(), assignedComplaints, canEdit });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.patch('/officers/:id', authenticate, requireRoles('admin', 'municipal_admin'), async (req, res) => {
  try {
    const officer = await User.findById(req.params.id);
    if (!officer || !STAFF_ROLES.includes(officer.role) || officer.role === 'admin') {
      return res.status(404).json({ message: 'Officer not found' });
    }
    if (String(officer.createdBy || '') !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only edit officer accounts you created' });
    }

    const { name, email, username, password, mobile, address } = req.body;
    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ message: 'Name and email are required' });
    }

    const emailNorm = email.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) return res.status(400).json({ message: 'Enter a valid email address' });
    const [emailExists, emailExistsInAdmin] = await Promise.all([
      User.findOne({ email: emailNorm, _id: { $ne: officer._id } }),
      Admin.findOne({ email: emailNorm })
    ]);
    if (emailExists || emailExistsInAdmin) return res.status(409).json({ message: 'Email already in use' });

    const usernameNorm = typeof username === 'string' ? username.trim() : '';
    if (usernameNorm) {
      const usernameExists = await User.findOne({ username: usernameNorm, _id: { $ne: officer._id } });
      if (usernameExists) return res.status(409).json({ message: 'User ID already in use' });
    }

    officer.name = name.trim();
    officer.email = emailNorm;
    officer.username = usernameNorm || undefined;
    officer.mobile = typeof mobile === 'string' ? mobile.trim() : '';
    officer.address = typeof address === 'string' ? address.trim() : '';
    if (typeof password === 'string' && password.length) {
      officer.passwordHash = await bcrypt.hash(password, 10);
    }
    await officer.save();
    return res.json({ message: 'Officer updated', user: { _id: officer._id, name: officer.name, email: officer.email, role: officer.role } });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    res.status(status).json({ message: err.message || 'Officer update failed' });
  }
});

router.post('/officers', authenticate, requireRoles('admin', 'municipal_admin'), async (req, res) => {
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
    const creatableRoles = req.role === 'admin'
      ? STAFF_ROLES.filter((item) => item !== 'admin')
      : ['xen_se', 'ae_sdo', 'je', 'contractor'];
    if (!creatableRoles.includes(departmentType)) return res.status(403).json({ message: 'You cannot create this staff role' });
    const role = roleFromDepartmentType(departmentType);
    if (!role) return res.status(400).json({ message: 'Invalid role mapping' });

    const emailNorm = email.toLowerCase().trim();
    const existsEmail = await User.findOne({ email: emailNorm });
    const existsAdminEmail = await Admin.findOne({ email: emailNorm });
    if (existsEmail || existsAdminEmail) return res.status(400).json({ message: 'Email already in use' });
    if (username) {
      const existsUser = await User.findOne({ username: String(username).trim() });
      if (existsUser) return res.status(400).json({ message: 'User ID already in use' });
    }

    const officerDistrict = (req.role === 'municipal_admin' ? req.user.district : district) || 'Faridabad';
    const officerState = (req.role === 'municipal_admin' ? req.user.state : state) || 'Haryana';
    const districtCode = officerDistrict.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const defaultDepartment = departmentType === 'municipal_admin'
      ? `municipal_${districtCode}`
      : ['xen_se', 'ae_sdo', 'je'].includes(departmentType)
        ? `engineering_${districtCode}`
        : '';
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: emailNorm,
      username: username ? String(username).trim() : undefined,
      passwordHash,
      role,
      departmentType,
      department: (department || '').trim() || defaultDepartment,
      district: officerDistrict,
      state: officerState,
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
