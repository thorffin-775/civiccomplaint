const mongoose = require('mongoose');

const complaintActivityLogSchema = new mongoose.Schema({
  complaintId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true, index: true },
  actionTaken: { type: String, required: true },
  actionBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  actorName: { type: String, default: 'System' },
  role: { type: String, default: 'system' },
  notes: { type: String, default: '' },
  /** public = visible on citizen-facing views; internal = officers only */
  visibility: { type: String, enum: ['public', 'internal'], default: 'internal' },
  metadata: { type: Object, default: {} },
  timestamp: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('ComplaintActivityLog', complaintActivityLogSchema);
