const { authenticate, requireRoles } = require('./rbac');

module.exports = {
  requireAdmin: [authenticate, requireRoles('admin')]
};
