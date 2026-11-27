const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs/promises');
const { requireAdmin } = require('../middleware/auth');
const { requireUser } = require('../middleware/user-auth');
const { authenticate, requireRoles } = require('../middleware/rbac');
const Report = require('../models/Report');
const User = require('../models/User');
const ComplaintActivityLog = require('../models/ComplaintActivityLog');
const ComplaintAssignment = require('../models/ComplaintAssignment');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');

const generateComplaintId = () => {
  const prefix = 'CPL';
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.random().toString(36).substr(2, 4).toUpperCase();
  return `${prefix}${timestamp}${random}`;
};

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, '..', 'public', 'uploads'));
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    cb(null, 'report-' + Date.now() + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: parseInt(process.env.MAX_UPLOAD_SIZE || '5242880') },
  fileFilter: function (req, file, cb) {
    const ok = ['image/jpeg', 'image/png'].includes(file.mimetype);
    cb(ok ? null : new Error('Only jpg/png allowed'), ok);
  }
});

const cleanupUploadedFile = async (file) => {
  if (!file) return;
  try {
    await fs.unlink(file.path);
  } catch (err) {
    console.warn('Failed to remove uploaded file', file.path, err.message);
  }
};

const validateSubmissionEvidence = async (req) => {
  if (!req.file?.path) return 'A GPS-watermarked photo is required.';
  const latitude = Number(req.body.lat);
  const longitude = Number(req.body.lon);
  const accuracy = Number(req.body.gpsAccuracy);
  const capturedAt = Date.parse(req.body.capturedAt);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 100000 ||
      !Number.isFinite(capturedAt) || capturedAt > Date.now() + 60000) {
    return 'Valid location coordinates, GPS accuracy, and capture time are required. Reopen the camera and capture the photo again.';
  }
  const image = await fs.readFile(req.file.path);
  const hasJpegSignature = image.length >= 4 && image[0] === 0xff && image[1] === 0xd8 && image[image.length - 2] === 0xff && image[image.length - 1] === 0xd9;
  let hasJpegFrame = false;
  if (hasJpegSignature) {
    const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    let offset = 2;
    while (offset < image.length - 4) {
      if (image[offset] !== 0xff) { offset += 1; continue; }
      while (image[offset] === 0xff) offset += 1;
      const marker = image[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > image.length) break;
      const segmentLength = image.readUInt16BE(offset);
      if (segmentLength < 2 || offset + segmentLength > image.length) break;
      if (frameMarkers.has(marker) && segmentLength >= 7) {
        const height = image.readUInt16BE(offset + 3);
        const width = image.readUInt16BE(offset + 5);
        hasJpegFrame = width > 0 && height > 0;
        break;
      }
      offset += segmentLength;
    }
  }
  let hasPngStructure = false;
  if (image.length >= 45 && image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    let offset = 8, hasHeader = false, hasData = false;
    while (offset + 12 <= image.length) {
      const chunkLength = image.readUInt32BE(offset);
      const chunkType = image.toString('ascii', offset + 4, offset + 8);
      const nextOffset = offset + 12 + chunkLength;
      if (nextOffset > image.length) break;
      if (chunkType === 'IHDR' && chunkLength === 13) {
        hasHeader = image.readUInt32BE(offset + 8) > 0 && image.readUInt32BE(offset + 12) > 0;
      } else if (chunkType === 'IDAT') hasData = true;
      else if (chunkType === 'IEND' && chunkLength === 0) {
        hasPngStructure = hasHeader && hasData && nextOffset === image.length;
        break;
      }
      offset = nextOffset;
    }
  }
  if (!(hasJpegSignature && hasJpegFrame) && !hasPngStructure) return 'The photo is not a valid JPEG or PNG image.';
  return null;
};

const ML_VALIDATE_URL = process.env.ML_VALIDATE_URL || 'http://127.0.0.1:5001/detect';
const POTHOLE_TYPE = 'pothole on road';
const VALID_REPORT_TYPES = ['pothole on road', 'manhole cover broken', 'water logging', 'sewage outflowing on road', 'garbage', 'drainage', 'streetlights', 'damaged roads', 'other'];
const ENGINEERING_ROLES = ['xen_se', 'ae_sdo', 'je'];
const STAFF_ROLES = ['admin', 'municipal_admin', ...ENGINEERING_ROLES, 'contractor'];
const ALL_STATES_UTS = [
  'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana',
  'Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur',
  'Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana',
  'Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman and Nicobar Islands','Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu & Kashmir','Ladakh','Lakshadweep','Puducherry'
];

const STATUS = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  FORWARDED_XEN_SE: 'Forwarded to XEN/SE',
  FORWARDED_AE_SDO: 'Forwarded to AE/SDO',
  FORWARDED_JE: 'Forwarded to JE',
  FORWARDED_MUNICIPAL_ADMIN: 'Forwarded to Municipal Admin',
  FORWARDED_CONTRACTOR: 'Forwarded to Contractor',
  IN_PROGRESS: 'In Progress',
  HIGH_PRIORITY: 'High Priority',
  RESOLVED: 'Resolved',
  REJECTED: 'Rejected'
};

const MAX_ACTIVE_COMPLAINTS = 5;
const CLOSED_COMPLAINT_STATUSES = ['Resolved', 'fixed', 'Rejected'];
const ACTIVE_COMPLAINT_LIMIT_MESSAGE = '5 complaints already filed.Kindly wait until earlier complaints gets resolved';

const PRIORITY_LEVELS = ['Very High', 'High', 'Normal', 'Low'];

const normalizeState = (value) => {
  const input = (value || '').trim();
  if (!input) return 'Haryana';
  const matched = ALL_STATES_UTS.find((s) => s.toLowerCase() === input.toLowerCase());
  return matched || 'Haryana';
};

const normalizePriority = (value) => {
  const v = (value || '').trim();
  if (PRIORITY_LEVELS.includes(v)) return v;
  if (v === 'High') return 'High';
  if (v === 'Normal') return 'Normal';
  return 'Normal';
};

const normalizeDistrict = (value) => {
  const input = (value || '').trim();
  if (!input) return 'Faridabad';
  const lower = input.toLowerCase();
  if (lower === 'chandigarh' || lower === 'chadigarh') return 'Chandigarh';
  if (lower === 'faridabad') return 'Faridabad';
  return input;
};

const getDistrictDepartmentCodes = (district) => {
  const d = normalizeDistrict(district);
  if (d === 'Chandigarh') {
    return {
      district: 'Chandigarh',
      assignedPwd: 'engineering_chandigarh',
      assignedMunicipality: 'municipal_chandigarh',
      pwdLabel: 'engineering_chandigarh',
      municipalLabel: 'municipal_chandigarh'
    };
  }
  return {
    district: 'Faridabad',
    assignedPwd: 'engineering_faridabad',
    assignedMunicipality: 'municipal_faridabad',
    pwdLabel: 'engineering_faridabad',
    municipalLabel: 'municipal_faridabad'
  };
};

const logActivity = async (report, actor, actionTaken, notes = '', metadata = {}, visibility = 'internal') => {
  await ComplaintActivityLog.create({
    complaintId: report._id,
    actionTaken,
    actionBy: actor?._id || null,
    actorName: actor?.name || actor?.email || 'System',
    role: actor?.role || 'system',
    notes,
    visibility,
    metadata
  });
};

const upsertDefaultAssignments = async (report, actor) => {
  const state = normalizeState(report.state);
  const codes = getDistrictDepartmentCodes(report.district);
  const defaultAssignments = [
    { toRole: 'xen_se', assigneeLabel: codes.pwdLabel },
    { toRole: 'municipal_admin', assigneeLabel: codes.municipalLabel }
  ];

  for (const item of defaultAssignments) {
    const exists = await ComplaintAssignment.findOne({
      complaintId: report._id,
      toRole: item.toRole,
      assigneeLabel: item.assigneeLabel
    });
    if (!exists) {
      await ComplaintAssignment.create({
        complaintId: report._id,
        fromRole: 'system',
        toRole: item.toRole,
        assigneeLabel: item.assigneeLabel,
        state,
        assignedBy: actor?._id || null,
        notes: 'Auto assignment on complaint submission'
      });
    }
  }
};

const sanitizeReportForCitizen = (doc) => {
  const o = doc.toObject ? doc.toObject() : { ...doc };
  if (Array.isArray(o.notes)) {
    o.notes = o.notes.filter((n) => n.visibility === 'public');
  }
  return o;
};

const officerCanAccessReport = (req, report) => {
  if (req.role === 'admin') return true;
  if (req.role === 'municipal_admin') {
    if (report.assignedMunicipalOfficer && String(report.assignedMunicipalOfficer) === String(req.user._id)) return true;
    return normalizeDistrict(report.district) === normalizeDistrict(req.user.district);
  }
  if (req.role === 'contractor') {
    return report.assignedContractor && String(report.assignedContractor) === String(req.user._id);
  }
  if (ENGINEERING_ROLES.includes(req.role)) {
    if (report.assignedPwdOfficer && String(report.assignedPwdOfficer) === String(req.user._id)) return true;
    return normalizeDistrict(report.district) === normalizeDistrict(req.user.district);
  }
  return false;
};

const officerCanResolveReport = (req, report) => {
  if (req.role === 'admin') return true;
  if (req.role === 'contractor') {
    return report.assignedContractor && String(report.assignedContractor) === String(req.user._id);
  }
  return officerCanAccessReport(req, report);
};

const buildOfficerListQuery = (req) => {
  const and = [];
  if (ENGINEERING_ROLES.includes(req.role)) {
    and.push({ $or: [{ assignedPwdOfficer: req.user._id }, { district: normalizeDistrict(req.user.district) }] });
  } else if (req.role === 'municipal_admin') {
    and.push({ $or: [{ assignedMunicipalOfficer: req.user._id }, { district: normalizeDistrict(req.user.district) }] });
  } else if (req.role === 'contractor') {
    and.push({ assignedContractor: req.user._id });
  }
  return and;
};

const validatePotholeImage = async (file) => {
  if (!file?.path) {
    return { ok: false, error: 'Image file missing for pothole validation' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(ML_VALIDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_path: file.path
      }),
      signal: controller.signal
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, error: payload.message || 'ML validation server error' };
    }

    if (!payload.is_pothole) {
      return { ok: false, error: 'Kindly Upload photo clearly.No Pothole detected currently.' };
    }

    return {
      ok: true,
      message: payload.message || 'Pothole detected'
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { ok: false, error: 'ML validation timed out' };
    }
    return { ok: false, error: `ML validation failed: ${err.message}` };
  } finally {
    clearTimeout(timeout);
  }
};

const publicLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Too many reports from this IP, try later.'
});

router.post('/guest', publicLimiter, upload.single('image'), async (req, res) => {
  try {
    const { name, mobile, description, landmark, address, lat, lon, type, state, district } = req.body;

    if (!name || !name.trim()) {
      await cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Name is required' });
    }
    if (!mobile || !mobile.trim()) {
      await cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Mobile number is required' });
    }
    if (!VALID_REPORT_TYPES.includes(type)) {
      await cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Invalid or missing type' });
    }
    const evidenceError = await validateSubmissionEvidence(req);
    if (evidenceError) { await cleanupUploadedFile(req.file); return res.status(400).json({ message: evidenceError }); }

    const imageUrl = `/uploads/${req.file.filename}`;
    let detectionMessage = '';

    if (type === POTHOLE_TYPE) {
      const validationResult = await validatePotholeImage(req.file);
      if (!validationResult.ok) {
        await cleanupUploadedFile(req.file);
        return res.status(400).json({ message: validationResult.error });
      }
      detectionMessage = validationResult.message;
    }

    const location = { type: 'Point', coordinates: [Number(lon), Number(lat)] };

    const guestUserId = new mongoose.Types.ObjectId();
    const complaintId = generateComplaintId();

    const districtCodes = getDistrictDepartmentCodes(district);
    const reportData = {
      complaintId,
      userId: guestUserId,
      name: name.trim(),
      mobile: mobile.trim(),
      type,
      description: description?.trim() || '',
      landmark: landmark?.trim() || '',
      address: address?.trim() || '',
      state: normalizeState(state),
      district: districtCodes.district,
      imageUrl,
      status: STATUS.SUBMITTED,
      currentStatus: STATUS.SUBMITTED,
      assignedPwd: districtCodes.assignedPwd,
      assignedMunicipality: districtCodes.assignedMunicipality,
      priority: 'Normal'
    };
    reportData.location = location;
    const report = new Report(reportData);

    await report.save();
    await upsertDefaultAssignments(report, null);
    await logActivity(report, null, STATUS.SUBMITTED, 'Complaint submitted by guest user', {}, 'public');

    return res.json({
      message: 'Report created successfully',
      detectionMessage,
      complaintId: report.complaintId,
      id: report._id
    });
  } catch (err) {
    await cleanupUploadedFile(req.file);
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ message: err.message || 'Server error' });
  }
});

// Standalone model demo: use the same upload restrictions and Flask model without creating a complaint.
router.post('/demo-detect', publicLimiter, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose an image to analyze.' });
    const response = await fetch(ML_VALIDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_path: req.file.path, log_prediction: false }),
      signal: AbortSignal.timeout(20000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status >= 500 ? 503 : response.status).json({
        message: payload.message || 'The model could not analyze this image.'
      });
    }
    if (typeof payload.is_pothole !== 'boolean' || !Number.isFinite(Number(payload.scores?.pothole)) ||
        !Number.isFinite(Number(payload.scores?.['no-pothole']))) {
      return res.status(502).json({ message: 'The model returned an unexpected result. Please try again.' });
    }
    return res.json({
      is_pothole: payload.is_pothole,
      scores: payload.scores,
      threshold: payload.threshold
    });
  } catch (err) {
    const message = err.name === 'TimeoutError' || err.name === 'AbortError'
      ? 'Model analysis took too long. Please try again.'
      : 'The model service is unavailable. Start the Flask ML service and try again.';
    return res.status(503).json({ message });
  } finally {
    await cleanupUploadedFile(req.file);
  }
});

router.post('/', ...requireUser, publicLimiter, upload.single('image'), async (req, res) => {
  try {
    const activeCount = await Report.countDocuments({
      userId: req.user._id,
      deleted: false,
      status: { $nin: CLOSED_COMPLAINT_STATUSES },
      currentStatus: { $nin: CLOSED_COMPLAINT_STATUSES }
    });
    if (activeCount >= MAX_ACTIVE_COMPLAINTS) {
      await cleanupUploadedFile(req.file);
      return res.status(400).json({ message: ACTIVE_COMPLAINT_LIMIT_MESSAGE });
    }

    const { description, landmark, address, lat, lon, type, state, district } = req.body;

    if (!VALID_REPORT_TYPES.includes(type)) {
      await cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Invalid or missing type' });
    }
    const evidenceError = await validateSubmissionEvidence(req);
    if (evidenceError) { await cleanupUploadedFile(req.file); return res.status(400).json({ message: evidenceError }); }

    const imageUrl = `/uploads/${req.file.filename}`;
    let detectionMessage = '';

    if (type === POTHOLE_TYPE) {
      const validationResult = await validatePotholeImage(req.file);
      if (!validationResult.ok) {
        await cleanupUploadedFile(req.file);
        return res.status(400).json({ message: validationResult.error });
      }
      detectionMessage = validationResult.message;
    }

    const location = { type: 'Point', coordinates: [Number(lon), Number(lat)] };

    const complaintId = generateComplaintId();

    const districtCodes = getDistrictDepartmentCodes(district || req.user.district);
    const reportData = {
      complaintId,
      userId: req.user._id,
      name: req.user.name,
      mobile: req.user.mobile,
      type,
      description: description?.trim() || '',
      landmark: landmark?.trim() || '',
      address: address?.trim() || '',
      state: normalizeState(state || req.user.state),
      district: districtCodes.district,
      imageUrl,
      status: STATUS.SUBMITTED,
      currentStatus: STATUS.SUBMITTED,
      assignedPwd: districtCodes.assignedPwd,
      assignedMunicipality: districtCodes.assignedMunicipality,
      createdBy: req.user._id,
      priority: 'Normal'
    };
    reportData.location = location;
    const report = new Report(reportData);

    await report.save();
    await upsertDefaultAssignments(report, req.user);
    await logActivity(report, req.user, STATUS.SUBMITTED, 'Complaint submitted by user', {}, 'public');

    return res.json({
      message: 'Report created successfully',
      detectionMessage,
      complaintId: report.complaintId,
      id: report._id
    });
  } catch (err) {
    await cleanupUploadedFile(req.file);
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ message: err.message || 'Server error' });
  }
});

router.get('/', authenticate, requireRoles(...STAFF_ROLES), async (req, res) => {
  try {
    const { status, page = 1, limit = 10, search, from, to, state, department } = req.query;
    const q = { deleted: false };
    const and = [];

    if (status) {
      and.push({ $or: [{ status }, { currentStatus: status }] });
    }
    if (state) {
      and.push({ state: new RegExp(`^${String(state).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    }
    if (search) {
      const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      and.push({
        $or: [
          { name: rx },
          { mobile: rx },
          { landmark: rx },
          { address: rx },
          { description: rx },
          { state: rx },
          { complaintId: rx },
          { assignedPwdOfficerName: rx },
          { assignedMunicipalOfficerName: rx },
          { assignedContractorName: rx }
        ]
      });
    }
    if (from || to) {
      const range = {};
      if (from) range.$gte = new Date(from);
      if (to) range.$lte = new Date(to);
      and.push({ createdAt: range });
    }

    const scopeAnd = buildOfficerListQuery(req);
    and.push(...scopeAnd);

    if (department && req.role === 'admin') {
      if (department === 'engineering') {
        and.push({
          $or: [
            { assignedPwdOfficer: { $ne: null } },
            { assignedPwd: { $nin: [null, ''] } }
          ]
        });
      }
      if (department === 'municipal_admin') {
        and.push({
          $or: [
            { assignedMunicipalOfficer: { $ne: null } },
            { assignedMunicipality: { $nin: [null, ''] } }
          ]
        });
      }
      if (department === 'contractor') {
        and.push({ assignedContractor: { $ne: null } });
      }
    }

    if (and.length) q.$and = and;

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const [items, total] = await Promise.all([
      Report.find(q)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .populate('assignedPwdOfficer', 'name email')
        .populate('assignedMunicipalOfficer', 'name email')
        .populate('assignedRevenueOfficer', 'name email')
        .populate('assignedContractor', 'name email'),
      Report.countDocuments(q)
    ]);
    res.json({ items, total, page: parseInt(page, 10), limit: parseInt(limit, 10) });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/my', ...requireUser, async (req, res) => {
  try {
    const reports = await Report.find({ userId: req.user._id, deleted: false })
      .sort({ createdAt: -1 })
      .lean();
    const ids = reports.map((r) => r._id);
    const logs = ids.length
      ? await ComplaintActivityLog.find({ complaintId: { $in: ids }, visibility: 'public' })
        .sort({ timestamp: 1 })
        .lean()
      : [];
    const byComplaint = {};
    for (const log of logs) {
      const key = String(log.complaintId);
      if (!byComplaint[key]) byComplaint[key] = [];
      byComplaint[key].push(log);
    }
    const out = reports.map((r) => {
      const s = sanitizeReportForCitizen(r);
      s.timeline = (byComplaint[String(r._id)] || []).slice(-30);
      return s;
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/track/:complaintId', ...requireUser, async (req, res) => {
  try {
    const report = await Report.findOne({
      complaintId: req.params.complaintId,
      userId: req.user._id,
      deleted: false
    }).lean();
    if (!report) return res.status(404).json({ message: 'Complaint not found' });
    const timeline = await ComplaintActivityLog.find({
      complaintId: report._id,
      visibility: 'public'
    }).sort({ timestamp: 1 }).lean();
    res.json({ ...sanitizeReportForCitizen(report), timeline });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/meta/states/list', (req, res) => {
  res.json({ states: ALL_STATES_UTS });
});

router.get('/meta/priority-levels', authenticate, requireRoles(...STAFF_ROLES), (req, res) => {
  res.json({ priorities: PRIORITY_LEVELS });
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const r = await Report.findById(req.params.id)
      .populate('assignedPwdOfficer', 'name email mobile department departmentType')
      .populate('assignedMunicipalOfficer', 'name email mobile department departmentType')
      .populate('assignedRevenueOfficer', 'name email mobile')
      .populate('assignedContractor', 'name email mobile');
    if (!r) return res.status(404).json({ message: 'Not found' });
    if (req.role === 'user' && String(r.userId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    if (req.role && req.role !== 'user' && req.role !== 'admin') {
      if (!officerCanAccessReport(req, r)) return res.status(403).json({ message: 'Forbidden' });
    }
    res.json(r);
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

const resolveChain = [authenticate, requireRoles(...STAFF_ROLES)];
router.put('/:id/fix', ...resolveChain, async (req, res) => {
  try {
    const r = await Report.findById(req.params.id);
    if (!r) return res.status(404).json({ message: 'Not found' });
    if (!officerCanResolveReport(req, r)) {
      return res.status(403).json({ message: 'Not allowed to resolve this complaint' });
    }
    r.status = 'fixed';
    r.currentStatus = STATUS.RESOLVED;
    r.resolutionRemarks = (req.body?.resolutionRemarks || req.body?.notes || '').trim() || r.resolutionRemarks;
    r.fixedAt = new Date();
    await r.save();
    await logActivity(
      r,
      req.user,
      STATUS.RESOLVED,
      req.body?.notes || r.resolutionRemarks || 'Marked resolved',
      {},
      'public'
    );
    res.json({ message: 'Marked resolved', id: r._id });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.put('/:id', ...requireAdmin, async (req, res) => {
  try {
    const update = { ...req.body };
    delete update._id;
    delete update.userId;
    const r = await Report.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!r) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Updated', item: r });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.delete('/:id', ...requireAdmin, async (req, res) => {
  try {
    const r = await Report.findByIdAndUpdate(req.params.id, { deleted: true }, { new: true });
    if (!r) return res.status(404).json({ message: 'Not found' });
    res.json({ message: 'Deleted (soft)', id: r._id });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.get('/:id/activity', authenticate, async (req, res) => {
  try {
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (req.role === 'user' && String(report.userId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    if (req.role && req.role !== 'user' && req.role !== 'admin') {
      if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });
    }
    let logQuery = { complaintId: report._id };
    if (req.role === 'user') {
      logQuery.visibility = 'public';
    } else if (req.role === 'contractor') {
      logQuery = {
        complaintId: report._id,
        $or: [
          { visibility: 'public' },
          { role: { $in: STAFF_ROLES } }
        ]
      };
    }
    const [logs, assignments] = await Promise.all([
      ComplaintActivityLog.find(logQuery).sort({ timestamp: 1 }),
      ComplaintAssignment.find({ complaintId: report._id }).sort({ assignedAt: 1 }).populate('assigneeId', 'name email role')
    ]);
    res.json({ logs, assignments });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.put('/:id/priority', authenticate, requireRoles('admin', 'municipal_admin', 'xen_se', 'ae_sdo'), async (req, res) => {
  try {
    const { priority } = req.body;
    const p = normalizePriority(priority);
    if (!PRIORITY_LEVELS.includes(p)) return res.status(400).json({ message: 'Invalid priority' });
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });
    report.priority = p;
    await report.save();
    await logActivity(report, req.user, 'Priority Updated', `Priority set to ${p}`, { priority: p }, 'public');
    res.json({ message: 'Priority updated', item: report });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.put('/:id/forward', authenticate, requireRoles('admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je'), async (req, res) => {
  try {
    const { toRole, assigneeId, notes } = req.body;
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });

    const allowedTargets = {
      admin: ['municipal_admin', ...ENGINEERING_ROLES, 'contractor'],
      municipal_admin: ['xen_se'],
      xen_se: ['ae_sdo'],
      ae_sdo: ['je'],
      je: ['contractor']
    };
    const allowed = allowedTargets[req.role] || [];

    if (!allowed.includes(toRole)) return res.status(400).json({ message: 'Invalid forwarding target for your role' });
    if (!assigneeId) return res.status(400).json({ message: 'assigneeId is required' });

    const assignee = await User.findById(assigneeId);
    if (!assignee || !assignee.isActive) return res.status(404).json({ message: 'Officer not found' });

    if (assignee.role !== toRole) return res.status(400).json({ message: `Assignee must have the ${toRole} role` });

    const dup = await ComplaintAssignment.findOne({
      complaintId: report._id,
      toRole,
      assigneeId: assignee._id
    });
    if (dup) return res.status(409).json({ message: 'Already forwarded to this officer' });

    if (ENGINEERING_ROLES.includes(toRole)) {
      report.assignedPwdOfficer = assignee._id;
      report.assignedPwdOfficerName = assignee.name;
      report.assignedPwd = assignee.department || report.assignedPwd;
      report.currentStatus = toRole === 'xen_se' ? STATUS.FORWARDED_XEN_SE : toRole === 'ae_sdo' ? STATUS.FORWARDED_AE_SDO : STATUS.FORWARDED_JE;
      report.status = report.currentStatus;
    } else if (toRole === 'municipal_admin') {
      report.assignedMunicipalOfficer = assignee._id;
      report.assignedMunicipalOfficerName = assignee.name;
      report.assignedMunicipality = assignee.department || report.assignedMunicipality;
      report.currentStatus = STATUS.FORWARDED_MUNICIPAL_ADMIN;
      report.status = report.currentStatus;
    } else {
      report.assignedContractor = assignee._id;
      report.assignedContractorName = assignee.name;
      report.currentStatus = STATUS.FORWARDED_CONTRACTOR;
      report.status = STATUS.FORWARDED_CONTRACTOR;
    }

    await report.save();

    await ComplaintAssignment.create({
      complaintId: report._id,
      fromRole: req.role,
      toRole,
      assigneeId: assignee._id,
      assigneeLabel: assignee.name,
      state: report.state || 'Haryana',
      notes: (notes || '').trim(),
      assignedBy: req.user._id
    });

    await logActivity(
      report,
      req.user,
      report.currentStatus,
      notes || `Forwarded to ${assignee.name} (${toRole})`,
      { assigneeId: String(assignee._id), assigneeName: assignee.name, toRole },
      'public'
    );
    res.json({ message: 'Forwarded', item: report });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.put('/:id/assign-contractor', authenticate, requireRoles('admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je'), async (req, res) => {
  try {
    const { contractorId, notes } = req.body;
    const contractor = await User.findOne({ _id: contractorId, role: 'contractor' });
    if (!contractor) return res.status(404).json({ message: 'Contractor not found' });
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });

    const dup = await ComplaintAssignment.findOne({
      complaintId: report._id,
      toRole: 'contractor',
      assigneeId: contractor._id
    });
    if (dup) return res.status(409).json({ message: 'Already assigned to this contractor' });

    report.assignedContractor = contractor._id;
    report.assignedContractorName = contractor.name;
    report.currentStatus = STATUS.FORWARDED_CONTRACTOR;
    report.status = STATUS.FORWARDED_CONTRACTOR;
    await report.save();
    await ComplaintAssignment.create({
      complaintId: report._id,
      fromRole: req.role,
      toRole: 'contractor',
      assigneeId: contractor._id,
      assigneeLabel: contractor.name,
      state: report.state || 'Haryana',
      notes: notes || '',
      assignedBy: req.user._id
    });
    await logActivity(
      report,
      req.user,
      STATUS.FORWARDED_CONTRACTOR,
      notes || `Assigned to contractor ${contractor.name}`,
      {},
      'public'
    );
    res.json({ message: 'Contractor assigned', item: report });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.put('/:id/status', authenticate, requireRoles(...STAFF_ROLES), async (req, res) => {
  try {
    const { status, notes, rejectionReason, resolutionRemarks } = req.body;
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });

    const allowed = ['Under Review', 'In Progress', 'High Priority', 'Resolved', 'Rejected'];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    if (req.role === 'contractor' && !['In Progress', 'Resolved'].includes(status)) {
      return res.status(403).json({ message: 'Contractor cannot set this status' });
    }
    report.currentStatus = status;
    report.status = status;
    if (status === STATUS.HIGH_PRIORITY) report.priority = 'Very High';
    if (status === STATUS.RESOLVED) {
      report.fixedAt = new Date();
      report.resolutionRemarks = (resolutionRemarks || notes || '').trim();
      report.status = 'fixed';
    }
    if (status === STATUS.REJECTED) report.rejectionReason = (rejectionReason || notes || '').trim();
    await report.save();
    const vis = ['Resolved', 'Rejected', 'Under Review', 'In Progress', 'High Priority'].includes(status) ? 'public' : 'internal';
    await logActivity(report, req.user, status, notes || '', {}, vis);
    res.json({ message: 'Status updated', item: report });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

router.post('/:id/notes', authenticate, requireRoles(...STAFF_ROLES), async (req, res) => {
  try {
    const note = (req.body?.note || '').trim();
    if (!note) return res.status(400).json({ message: 'note is required' });
    const visibility = req.body?.visibility === 'public' ? 'public' : 'internal';
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Not found' });
    if (!officerCanAccessReport(req, report)) return res.status(403).json({ message: 'Forbidden' });

    report.notes.push({
      note,
      by: req.user._id,
      byName: req.user.name || req.user.email,
      role: req.role,
      visibility
    });
    await report.save();
    await logActivity(report, req.user, 'Note Added', note, { visibility }, visibility);
    res.status(201).json({ message: 'Note added' });
  } catch (err) {
    res.status(500).json({ message: 'Error', error: err.message });
  }
});

module.exports = router;
