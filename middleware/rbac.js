const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Admin = require('../models/Admin');

const ROLE_LABELS = {
  user: 'User',
  admin: 'Admin',
  pwd: 'Public Works Department',
  municipal: 'Municipal Corporation',
  contractor: 'Contractor',
  revenue: 'Revenue Office'
};

const authenticate = async (req, res, next) => {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'No token' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    let principal = null;

    if (decoded.entity === 'admin') {
      const admin = await Admin.findById(decoded.id);
      if (admin) {
        principal = { _id: admin._id, email: admin.email, name: admin.name || 'Admin', role: 'admin' };
      }
    } else {
      const user = await User.findById(decoded.id);
      if (user && user.isActive !== false) {
        principal = user;
      }
    }

    if (!principal) return res.status(401).json({ message: 'Invalid token' });
    req.actor = principal;
    req.user = principal;
    let inferred = principal.role;
    if (!inferred && decoded.entity === 'admin') inferred = 'admin';
    /** Session role from JWT (e.g. role hint at login) overrides stored role for this request */
    req.role = (decoded.role && String(decoded.role)) || inferred || 'user';
    next();
  } catch (err) {
    res.status(401).json({ message: 'Unauthorized', error: err.message });
  }
};

const requireRoles = (...roles) => (req, res, next) => {
  if (!req.role) return res.status(401).json({ message: 'Unauthorized' });
  if (!roles.includes(req.role)) return res.status(403).json({ message: 'Forbidden: insufficient role permissions' });
  next();
};

module.exports = {
  ROLE_LABELS,
  authenticate,
  requireRoles
};
