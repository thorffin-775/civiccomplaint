const mongoose = require('mongoose');

const complaintAssignmentSchema = new mongoose.Schema({
  complaintId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true, index: true },
  fromRole: { type: String, default: 'system' },
  toRole: { type: String, required: true },
  assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assigneeLabel: { type: String, default: '' },
  state: { type: String, default: 'Haryana' },
  notes: { type: String, default: '' },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignedAt: { type: Date, default: Date.now }
}, { timestamps: true });

complaintAssignmentSchema.index({ complaintId: 1, toRole: 1, assigneeLabel: 1 });
complaintAssignmentSchema.index({ complaintId: 1, toRole: 1, assigneeId: 1 });

module.exports = mongoose.model('ComplaintAssignment', complaintAssignmentSchema);
