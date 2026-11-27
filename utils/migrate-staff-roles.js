const User = require('../models/User');

async function migrateLegacyStaffRoles() {
  // Preserve existing municipal accounts under the replacement Municipal Admin role.
  await User.updateMany(
    { role: 'municipal' },
    { $set: { role: 'municipal_admin', departmentType: 'municipal_admin' } }
  );
  await User.updateMany(
    { role: 'contractor' },
    { $set: { departmentType: 'contractor' } }
  );
}

module.exports = { migrateLegacyStaffRoles };
