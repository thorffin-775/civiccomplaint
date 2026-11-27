/**
 * Read-only public endpoints (no auth) for portal aggregates.
 */
const express = require('express');
const Report = require('../models/Report');
const User = require('../models/User');

const router = express.Router();

const OFFICER_ROLES = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je', 'contractor'];

router.get('/stats', async (req, res) => {
  try {
    const base = { deleted: { $ne: true } };
    const resolvedMatch = {
      ...base,
      $or: [
        { currentStatus: 'Resolved' },
        { status: 'fixed' },
        { currentStatus: 'fixed' }
      ]
    };

    const [complaintsRegistered, complaintsResolved, activeOfficers, districts] = await Promise.all([
      Report.countDocuments(base),
      Report.countDocuments(resolvedMatch),
      User.countDocuments({ role: { $in: OFFICER_ROLES }, isActive: true }),
      Report.distinct('district', { ...base, district: { $nin: [null, '', undefined] } })
    ]);

    const districtsCovered = districts.filter((d) => String(d).trim()).length;

    res.json({
      complaintsRegistered,
      complaintsResolved,
      activeOfficers,
      districtsCovered
    });
  } catch (err) {
    console.error('public/stats', err);
    res.status(500).json({ message: 'Could not load statistics', error: err.message });
  }
});

module.exports = router;
