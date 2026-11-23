const { authenticate, requireRoles } = require('./rbac');

/** Spread into routes: `router.get('/my', ...requireUser, handler)` */
const requireUser = [authenticate, requireRoles('user')];

module.exports = { requireUser };