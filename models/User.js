const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, default: null },
  googleId: { type: String, default: null },
  /** Optional login / display id (unique when set) */
  username: { type: String, trim: true, sparse: true, unique: true },
  name: { type: String, required: true },
  mobile: { type: String, default: '' },
  address: { type: String, default: '' },
  role: {
    type: String,
    enum: ['user', 'admin', 'pwd', 'municipal', 'contractor', 'revenue'],
    default: 'user'
  },
  /** PWD State | PWD District | Municipal | Revenue | Contractor — used for hierarchy & visibility */
  departmentType: {
    type: String,
    enum: ['', 'pwd_state', 'pwd_district', 'municipal', 'revenue', 'contractor'],
    default: ''
  },
  department: { type: String, default: '' },
  district: { type: String, default: '' },
  state: { type: String, default: 'Haryana' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdByName: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

userSchema.pre('save', function onSave(next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('User', userSchema);