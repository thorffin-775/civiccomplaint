// models/Report.js
const mongoose = require('mongoose');

const geoSchema = new mongoose.Schema({
  type: { type: String, enum: ['Point'], required: true },
  coordinates: {
    type: [Number],
    validate: {
      validator: (value) => Array.isArray(value) && value.length === 2,
      message: 'Coordinates must be [longitude, latitude]'
    },
    required: true
  }
}, { _id: false });

const reportSchema = new mongoose.Schema({
  complaintId: { type: String, unique: true, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  mobile: { type: String, required: true },
  type: {
    type: String,
    enum: ['pothole on road', 'manhole cover broken', 'water logging', 'sewage outflowing on road', 'garbage', 'drainage', 'streetlights', 'damaged roads', 'other'],
    default: 'pothole on road'
  },
  description: { type: String },
  landmark: { type: String },
  state: { type: String, default: 'Haryana' },
  district: { type: String, default: '' },

  /* Keep imageUrl for backward compatibility (optional now) */
  imageUrl: { type: String },

  /* NEW: embed image as Buffer directly in the document */
  image: {
    data: { type: Buffer },
    contentType: { type: String } // e.g. 'image/jpeg'
  },

  /* Location is optional — only include when both coordinates exist */
  location: {
    type: geoSchema,
    default: undefined
  },

  address: { type: String },
  status: {
    type: String,
    enum: [
      'pending',
      'fixed',
      'Submitted',
      'Under Review',
      'Forwarded to PWD',
      'Forwarded to XEN/SE',
      'Forwarded to AE/SDO',
      'Forwarded to JE',
      'Forwarded to Municipal Corporation',
      'Forwarded to Municipal Admin',
      'Forwarded to Revenue Office',
      'Forwarded to Contractor',
      'In Progress',
      'High Priority',
      'Resolved',
      'Rejected'
    ],
    default: 'Submitted'
  },
  currentStatus: { type: String, default: 'Submitted' },
  /** Very High | High | Normal | Low (legacy values like "High" still accepted) */
  priority: { type: String, default: 'Normal' },
  assignedPwd: { type: String, default: 'engineering_faridabad' },
  assignedMunicipality: { type: String, default: 'municipal_faridabad' },
  assignedPwdOfficer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedPwdOfficerName: { type: String, default: '' },
  assignedMunicipalOfficer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedMunicipalOfficerName: { type: String, default: '' },
  assignedRevenueOfficer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedRevenueOfficerName: { type: String, default: '' },
  assignedContractor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedContractorName: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectionReason: { type: String, default: '' },
  resolutionRemarks: { type: String, default: '' },
  notes: [{
    note: { type: String, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
    role: { type: String, default: 'system' },
    visibility: { type: String, enum: ['public', 'internal'], default: 'internal' },
    createdAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now },
  fixedAt: { type: Date, default: null },
  deleted: { type: Boolean, default: false } // soft-delete
});

// 2dsphere index — sparse to skip documents without a location
reportSchema.index({ location: '2dsphere' }, { sparse: true });

module.exports = mongoose.model('Report', reportSchema);
