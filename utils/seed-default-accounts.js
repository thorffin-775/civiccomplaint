const bcrypt = require('bcrypt');
const User = require('../models/User');

const defaults = [
  {
    name: 'Revenue Office Haryana',
    email: 'revenue.haryana@sadaksuchna.local',
    password: 'Revenue@123',
    role: 'revenue',
    departmentType: 'revenue',
    department: 'Revenue Office Haryana',
    district: 'Chandigarh',
    state: 'Haryana'
  },
  {
    name: 'Revenue Office Faridabad',
    email: 'revenue.faridabad@sadaksuchna.local',
    password: 'RevenueFbd@123',
    role: 'revenue',
    departmentType: 'revenue',
    department: 'Revenue Office Faridabad',
    district: 'Faridabad',
    state: 'Haryana'
  },
  {
    name: 'Municipal Corporation Faridabad',
    email: 'municipal.faridabad@sadaksuchna.local',
    password: 'Municipal@123',
    role: 'municipal',
    departmentType: 'municipal',
    department: 'municipal_faridabad',
    district: 'Faridabad',
    state: 'Haryana'
  },
  {
    name: 'PWD Faridabad',
    email: 'pwd.faridabad@sadaksuchna.local',
    password: 'PWD@12345',
    role: 'pwd',
    departmentType: 'pwd_district',
    department: 'pwd_faridabad',
    district: 'Faridabad',
    state: 'Haryana'
  },
  {
    name: 'PWD Chandigarh',
    email: 'pwd.chandigarh@sadaksuchna.local',
    password: 'PWD@12345',
    role: 'pwd',
    departmentType: 'pwd_district',
    department: 'pwd_chandigarh',
    district: 'Chandigarh',
    state: 'Punjab'
  },
  {
    name: 'Municipal Corporation Chandigarh',
    email: 'municipal.chandigarh@sadaksuchna.local',
    password: 'Municipal@123',
    role: 'municipal',
    departmentType: 'municipal',
    department: 'municipal_chandigarh',
    district: 'Chandigarh',
    state: 'Punjab'
  },
  {
    name: 'Revenue Office Chandigarh',
    email: 'revenue.chandigarh@sadaksuchna.local',
    password: 'RevenueChd@123',
    role: 'revenue',
    departmentType: 'revenue',
    department: 'Revenue Office Chandigarh',
    district: 'Chandigarh',
    state: 'Punjab'
  },
  {
    name: 'Shiv Prasad',
    email: 'contractor.shiv@sadaksuchna.local',
    password: 'Contractor@123',
    role: 'contractor',
    departmentType: 'contractor',
    department: 'Contractor',
    district: 'Faridabad',
    state: 'Haryana'
  }
];

async function seedDefaultAccounts() {
  for (const account of defaults) {
    const existing = await User.findOne({ email: account.email });
    if (existing) continue;
    const passwordHash = await bcrypt.hash(account.password, 10);
    await User.create({ ...account, passwordHash });
  }
  await User.updateMany(
    { role: 'pwd', $or: [{ departmentType: '' }, { departmentType: { $exists: false } }] },
    { $set: { departmentType: 'pwd_district' } }
  );
  await User.updateMany(
    { role: 'municipal', $or: [{ departmentType: '' }, { departmentType: { $exists: false } }] },
    { $set: { departmentType: 'municipal' } }
  );
  await User.updateMany(
    { role: 'revenue', $or: [{ departmentType: '' }, { departmentType: { $exists: false } }] },
    { $set: { departmentType: 'revenue' } }
  );
  await User.updateMany(
    { role: 'contractor', $or: [{ departmentType: '' }, { departmentType: { $exists: false } }] },
    { $set: { departmentType: 'contractor' } }
  );
}

module.exports = { seedDefaultAccounts, defaultSeedCredentials: defaults.map(({ passwordHash, ...rest }) => rest) };
