# Dual-Mode Upload & Two-Stage Complaint Registration — Implementation Plan

## Architecture Findings

### Existing Stack
| Layer | Tech | Key Details |
|---|---|---|
| Backend | Node.js + Express | `app.js`, routes in `/routes/` |
| Database | MongoDB + Mongoose | `models/Report.js` (main complaints), `models/User.js`, `models/ComplaintActivityLog.js`, `models/ComplaintAssignment.js` |
| Auth | JWT | `middleware/auth.js` (officers), `middleware/user-auth.js` (citizens), `middleware/rbac.js` (role-based) |
| ML | Python Flask | `ml-backend/app.py` at `http://127.0.0.1:5001/detect` |
| Frontend | Vanilla HTML/CSS/JS | Bootstrap 5.3.2 + Bootstrap Icons |
| Maps | Google Maps JS API | Key: `AIzaSyDr8oQe_Ef_qOajWg6Bh8oyZASItzP0bBM`, in `report.html` |
| File Upload | multer → disk | `/public/uploads/` as `report-<timestamp>.ext` |

### Existing Complaint ID Generation
```js
const generateComplaintId = () => {
  const prefix = 'CPL';
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.random().toString(36).substr(2, 4).toUpperCase();
  return `${prefix}${timestamp}${random}`;
};
```

### Officer Roles
- `admin` — full access
- `pwd` — PWD officer
- `municipal` — Municipal officer  
- `revenue` — read-only
- `contractor` — limited mutate

---

## Files to Modify / Create

### New Files
| File | Purpose |
|---|---|
| `models/PendingComplaint.js` | New Mongoose schema for gallery-uploaded pending complaints |
| `routes/pending-complaints.js` | API routes: submit, list, approve, reject |

### Modified Files
| File | Changes |
|---|---|
| `app.js` | Register `/api/pending-complaints` route |
| `public/report.html` | Dual-mode upload modal + camera capture + gallery upload logic |
| `public/user-dashboard.html` | Show both regular + pending complaints with badges |
| `public/admin/dashboard.html` | Add "Pending Manual Verification" section/tab |
| `public/admin/dashboard-app.js` | Load pending complaints, approve/reject actions |

---

## Database Design

### New Collection: `PendingComplaint`

Reuses all same fields as `Report`, plus:

```js
{
  tempComplaintId:  String,   // e.g. "TEMP-CMP-20261123-XXXX"
  status:           String,   // 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
  approvedComplaintId: String,// Set on approval (permanent CPL... id)
  rejectionReason:  String,
  uploadSource:     'gallery', // Always 'gallery' for this collection
  captureMetadata: {           // GPS/timestamp from camera (not applicable here)
    capturedAt: Date,
    accuracy: Number
  }
  // All existing Report fields: name, mobile, type, description, landmark,
  // address, state, district, imageUrl, location, userId, createdAt, ...
}
```

> [!IMPORTANT]
> Camera-captured complaints go DIRECTLY into the existing `Report` collection (via existing `/api/reports` endpoint) — they do NOT enter pending flow.

---

## API Changes

### New Endpoints on `/api/pending-complaints`

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST /` | Citizen (JWT) | Submit gallery upload → creates PendingComplaint |
| `GET /my` | Citizen (JWT) | Citizen's own pending complaints |
| `GET /` | Officer (admin/pwd/municipal) | List all pending complaints |
| `GET /:id` | Officer | Detail view |
| `POST /:id/approve` | Officer (admin/pwd/municipal) | Approve → move to Report collection |
| `POST /:id/reject` | Officer (admin/pwd/municipal) | Reject → update status to REJECTED |

---

## Frontend Changes

### `report.html` — Dual-Mode Modal

Replace plain `<input type="file">` trigger with a custom rectangular card UI:

```
┌─────────────────────────────────────────────┐
│          How would you like to upload?       │
├───────────────────┬─────────────────────────┤
│  📷 Capture Image │   🖼️ Upload From Gallery │
│  (Camera)         │   (File picker)          │
└───────────────────┴─────────────────────────┘
```

**Camera path:**
1. `navigator.mediaDevices.getUserMedia({video:true})`
2. Live preview in `<video>`
3. Capture to `<canvas>` → `.toBlob()` → File object
4. Auto-fetch GPS → `setMapLocation()` → reverse geocode → populate address
5. Submit via existing `/api/reports` → permanent `complaintId`

**Gallery path:**
1. Regular `<input type="file">` picker
2. Image preview displayed
3. User manually clicks map to set location
4. Submit via new `/api/pending-complaints` → `tempComplaintId`

> [!NOTE]
> ML validation (Flask) runs for BOTH paths. The difference is registration workflow, not validation.

---

## Workflow Diagram

```mermaid
flowchart TD
    A[User clicks Upload Photo] --> B[Dual-Mode Modal appears]
    B --> C{User choice}
    C -->|Capture Image| D[Open camera preview]
    C -->|Upload from Gallery| E[Open file picker]
    
    D --> F[User captures photo]
    F --> G[Auto-fetch GPS coordinates]
    G --> H[Auto-move map marker]
    H --> I[Reverse geocode → populate address]
    I --> J[User reviews & submits]
    J --> K[Flask ML validation]
    K -->|Rejected| L[Show error, stay on form]
    K -->|Approved| M[POST /api/reports]
    M --> N[Permanent complaintId generated]
    N --> O[Visible in User + Officer dashboards]
    
    E --> P[User selects image]
    P --> Q[User manually sets map location]
    Q --> R[Reverse geocode → populate address]
    R --> S[User reviews & submits]
    S --> T[Flask ML validation]
    T -->|Rejected| L
    T -->|Approved| U[POST /api/pending-complaints]
    U --> V[tempComplaintId generated: TEMP-CMP-YYYYMMDD-XXXX]
    V --> W[Status: PENDING_APPROVAL]
    W --> X[Visible in User Dashboard with badge]
    W --> Y[Visible in Officer Pending Verification tab]
    
    Y --> Z{Officer Action}
    Z -->|Approve| AA[Generate permanent complaintId]
    AA --> AB[Move to Report collection]
    AB --> AC[User sees permanent ID]
    Z -->|Reject| AD[Status → REJECTED]
    AD --> AE[User sees rejection badge]
```

---

## Status Badges

| Complaint Type | Badge Color | Label |
|---|---|---|
| Camera / registered | 🟡 warning or 🟢 success | Status as-is (Submitted, In Progress, Resolved…) |
| Gallery pending | 🔵 info | **Pending Officer Approval** |
| Gallery approved | 🟢 success | **Approved** (shows permanent ID) |
| Gallery rejected | 🔴 danger | **Rejected** |

---

## Temp ID Format

```
TEMP-CMP-YYYYMMDD-XXXX
e.g. TEMP-CMP-20261123-A3F7
```

Pattern mirrors existing `CPL` prefix convention but uses `TEMP-CMP` prefix + date + 4-char random suffix.
