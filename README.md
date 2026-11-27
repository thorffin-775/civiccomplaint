#CiviTrack

### A citizen portal for reporting and tracking road and public infrastructure issues

CiviTrack is a web application that helps people report road defects and other local infrastructure issues with a photo and location. Citizens can follow submitted complaints, while authorized administrators and officers can review reports, assign work, and update status. A TensorFlow Lite image classifier checks **pothole** submissions; other complaint categories go through the regular registration flow without pothole-model validation.

> **Project summary:** Citizens submit a located photo report, the server routes it through the appropriate validation path, and municipal staff can manage the resulting complaint through role-based dashboards.

---

## Objectives

- Make it straightforward for citizens to report road and neighborhood infrastructure problems.
- Attach photo evidence and GPS coordinates to a complaint.
- Give citizens a complaint ID and a way to follow progress.
- Help administrators and officers review, assign, and update complaints.
- Provide basic public statistics and a conversational assistant for complaint information.

## Main Features

### Citizen reporting

- Submit a complaint as a guest or while signed in.
- Choose from pothole, broken manhole, water logging, sewage, garbage, drainage, streetlights, damaged roads, and other categories.
- Capture a photo using the device camera.
- Request geolocation and use Google Maps reverse geocoding for a readable address when available.
- Review a JPEG containing the address (when available), coordinates, GPS accuracy, and capture time before submission.
- Receive a generated complaint ID after successful registration.


### Pothole image classification

- The Flask service loads the project's MobileNetV2 pothole/no-pothole classifier in TensorFlow Lite format from `ml-backend/models/pothole.tflite`.
- It resizes and preprocesses an image for the model and returns pothole and no-pothole scores.
- The default decision threshold is `0.5`; it can be changed with `ML_THRESHOLD`.
- A pothole complaint is registered only when the configured model accepts its image for automatic validation if image indeed is true in nature.

### Complaint operations

- Staff roles are **Admin**, **Municipal Admin**, **XEN / SE**, **AE / SDO**, **Junior Engineer (JE)**, and **Contractor**. Citizen accounts remain a separate `user` role. Admins can create all staff sign-ins; Municipal Admins can create XEN / SE, AE / SDO, JE, and Contractor sign-ins in their district. The project no longer seeds sample officer credentials.
- Complaint forwarding follows the staff chain: Municipal Admin → XEN / SE → AE / SDO → JE → Contractor. Admin can assign a report to any staff role.
- Authenticated citizens can view and track their reports.
- Role-protected dashboards support complaint review, status changes, assignment, forwarding, notes, and resolution workflows.
- Complaint activity and assignments are stored alongside the report in MongoDB.
- Public endpoints provide portal statistics and complaint lookup functionality.

### Civic assistant

The optional CiviTrack Sahayak chatbot uses the Google Gemini API and project data to answer civic questions and help with complaint status, statistics, and a user's reports. It can ask releveant ansmwers to the questions asked.

---

## Architecture

flowchart LR
    Citizen[Citizen browser]
    Staff[Officer or admin browser]
    Express[Node.js and Express API]
    Multer[Multer image upload]
    Uploads[(Local uploads directory)]
    Mongo[(MongoDB)]
    Flask[Flask ML service]
    Model[TensorFlow Lite pothole model]
    SQLite[(SQLite prediction log)]
    Maps[Google Maps JavaScript API]
    Gemini[Google Gemini API]

    Citizen -->|GPS camera, map, report form| Maps
    Citizen -->|multipart image and complaint data| Express
    Staff -->|authenticated dashboard requests| Express
    Express --> Multer
    Multer --> Uploads
    Express -->|complaint, activity, and assignment records| Mongo
    Express -->|pothole category only: image path| Flask
    Uploads -->|shared filesystem path| Flask
    Flask --> Model
    Flask --> SQLite
    Express -->|optional chatbot requests| Gemini
    Express --> Citizen
    Express --> Staff
```

### Complaint submission flow

1. The browser captures a photo, obtains geolocation, and adds the location and capture time to the image with Canvas.
2. The user confirms the resulting JPEG and submits it with the selected category and report details.
3. Express receives the multipart form through Multer, checks the category, image, and GPS fields, then saves the upload in `public/uploads/`.
4. For `pothole on road`, Express sends the saved image path to Flask. A rejected image prevents complaint registration. For every other valid category, Flask is skipped.
5. Express registers the accepted report in MongoDB, creates its complaint ID, and writes the related assignment and activity records.


---

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript, Bootstrap 5, Bootstrap Icons |
| Maps and location | Google Maps JavaScript API, browser Geolocation API, HTML Canvas |
| Application server | Node.js, Express 5 |
| File uploads | Multer 2, local `public/uploads/` directory |
| Database | MongoDB, Mongoose |
| Authentication | JWT, bcrypt/bcryptjs |
| ML service | Python, Flask, TensorFlow Lite, NumPy, Pillow |
| Prediction logging | SQLite |
| Chat assistant | Google Gemini API through `@google/genai` |

---

## Project Structure

```text
.
├── app.js                    # Express application and page routes
├── routes/                   # Authentication, reports, public data, chatbot APIs
├── middleware/               # Authentication and role checks
├── models/                   # Mongoose schemas, including reports and assignments
├── services/                 # Chatbot and application services
├── utils/                    # Shared helpers and seed routines
├── public/
│   ├── report.html            # Citizen report form and GPS camera
│   ├── ml-demo.html           # Standalone pothole model demo
│   ├── user-dashboard.html    # Citizen dashboard
│   ├── admin/                 # Officer/admin pages and dashboard code
│   ├── css/ js/ assets/       # Frontend styles, scripts, and images
│   └── uploads/               # Multer report image storage
└── ml-backend/
    ├── app.py                 # Flask inference API
    ├── models/pothole.tflite  # TensorFlow Lite model artifact
    └── requirements.txt       # Python service dependencies
```

---

## Run Locally

### Prerequisites

- Node.js 18 or later and npm.
- MongoDB running locally or a MongoDB connection URI.
- Python and versions of TensorFlow, NumPy, and Pillow compatible with the environment.
- The model file at `ml-backend/models/pothole.tflite`.
- A Google Maps API key for maps and reverse geocoding. Camera and geolocation access in browsers generally require HTTPS; `localhost` is suitable for local development.

### 1. Install Node dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env`, then set values for your local environment. At minimum, configure a MongoDB URI and a strong JWT secret.

The Node application loads `.env` with `dotenv`. The Python Flask script does not load `.env` itself, so set Python-only values such as `ML_THRESHOLD`, `ML_HOST`, `ML_PORT`, `POTHOLE_TFLITE_MODEL`, and `ML_SQLITE_PATH` in the environment of the Flask process.

### 3. Install Python dependencies

Create and activate a virtual environment, then install the ML requirements:

```bash
python -m venv .venv
```

Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
python -m pip install -r ml-backend/requirements.txt
```

macOS/Linux:

```bash
source .venv/bin/activate
python -m pip install -r ml-backend/requirements.txt
```

### 4. Start MongoDB and the Flask ML service

In one terminal, make sure MongoDB is running. In another terminal, activate the Python environment and run:

```bash
python ml-backend/app.py
```

The Flask service listens on `http://127.0.0.1:5001` by default. Its health endpoint is `GET /health`.

### 5. Start the web application

In another terminal:

```bash
npm run dev
```

Open these local pages:

| Page | URL |
|---|---|
| Citizen home | [http://localhost:5000/](http://localhost:5000/) |
| Submit a complaint | [http://localhost:5000/report](http://localhost:5000/report) |
| Standalone ML demo | [http://localhost:5000/ml-demo](http://localhost:5000/ml-demo) |
| Citizen login | [http://localhost:5000/user-login](http://localhost:5000/user-login) |
| Citizen dashboard | [http://localhost:5000/user-dashboard](http://localhost:5000/user-dashboard) |
| Officer/admin login | [http://localhost:5000/admin/login](http://localhost:5000/admin/login) |

The Node server connects to MongoDB and migrates existing municipal accounts to the Municipal Admin role before it begins listening. It does not create sample officer accounts.

---

## Key API Routes

| Method and route | Purpose |
|---|---|
| `POST /api/reports/guest` | Submit a guest complaint |
| `POST /api/reports` | Submit an authenticated citizen complaint |
| `POST /api/reports/demo-detect` | Upload an image to the model demo without registering a complaint |
| `GET /api/reports/my` | List the signed-in citizen's reports |
| `GET /api/reports/track/:complaintId` | Retrieve a complaint's tracking information |
| `GET /api/public/stats` | Public complaint statistics |
| `POST /api/chatbot/message` | Send a message to the civic assistant |
| `GET /health` (Flask) | Check that the ML service is responding |
| `POST /detect` (Flask) | Run pothole classification for an image path in the configured upload directory |

Staff report-management endpoints are defined in `routes/reports.js` and protected by authentication and role middleware.

---

## Limitations and Assumptions

- **Pothole-only model:** The classifier is trained/configured for pothole versus no-pothole images. It does not identify garbage, drainage, streetlights, or other categories; those reports bypass this model.
- **Model performance depends on training data:** Accuracy, precision, recall, and robustness must be measured on a representative held-out dataset. A successful single prediction is not an accuracy result. Training scripts and dataset provenance are not included in this repository.
- **Browser location is not independent verification:** Coordinates and watermark are generated on the client and can be inaccurate or manipulated. The server validates the submitted fields but cannot prove physical presence at the location.
- **Camera and maps require browser permissions and configuration:** The camera/geolocation experience needs a compatible browser and secure context. Reverse geocoding depends on a valid Google Maps API key and enabled API/billing configuration; coordinates remain available if address lookup fails.
- **Local file storage:** Uploaded images are stored on the server filesystem. A production deployment needs persistent, access-controlled storage, backups, retention rules, and appropriate privacy controls.
- **Local service coupling:** Express forwards an image path to Flask, so both services must share access to the same upload directory. Separate-host/cloud deployment needs an authenticated image-transfer design.
- **Geographic routing is limited:** The current department assignment helper maps Chandigarh separately and otherwise falls back to Faridabad. Wider municipal deployment requires a maintained location-to-authority mapping.
- **Ward-level boundaries are not modeled yet:** Engineering roles can see reports for their configured district; the application does not yet enforce separate zone, division, sub-division, or ward boundaries.
- **Configuration and deployment hardening:** Configure secrets, HTTPS, CORS, API key restrictions, rate limits, database backups, and production logging for the target environment. The local development defaults are not a production deployment plan.
- **Automated checks:** The repository currently defines a development command but no dedicated test or build scripts. Validate the full camera, database, authentication, Flask, and officer workflows in the intended deployment environment.

---

## Future Applications and Improvements

- Collect a diverse, consented, and correctly labeled dataset to evaluate and improve model performance across weather, lighting, camera quality, and road surfaces.
- Add separately trained models for other issue types, such as blocked drains or damaged road signs, with category-specific evaluation and thresholds.
- Add map-based complaint clustering and dashboards to help identify recurring hotspots and prioritize inspections.
- Integrate assignment and status updates with municipal work-order systems and service-level targets.
- Support offline or low-connectivity reporting with safe upload retry and duplicate protection.
- Move images to secure object storage and deploy the API and ML service independently with authenticated service-to-service communication.
- Add privacy controls such as retention limits, removal of unnecessary image metadata, and explicit consent and data-use notices.
- Build automated tests for category routing, image validation, GPS and camera errors, authorization, model rejection, and complaint lifecycle workflows.

---

## Presentation Outline

This README can be used as a source for a project presentation:

1. **Problem:** Road and infrastructure issues are difficult to report with clear evidence and track consistently.
2. **Objective:** Provide a location-aware citizen reporting and complaint-management portal.
3. **Solution:** Photo capture, GPS metadata, complaint tracking, staff workflows, and a pothole-specific ML validation step.
4. **Architecture:** Browser → Express/Multer → Flask/TFLite when category is pothole → MongoDB registration and dashboards.
5. **Demonstration:** Show `/ml-demo` with both pothole and non-pothole samples, then show the citizen complaint workflow.
6. **Responsible evaluation:** Present held-out test metrics and discuss limitations; do not use a single live example as proof of model accuracy.
7. **Future scope:** Broader categories, regional routing, improved evaluation, and municipal integrations.

---

## License and Project Status

No license file is currently included. Add a license before redistributing or reusing the project outside its intended academic or demonstration context. This repository is a development project; assess security, privacy, accessibility, model quality, and operational requirements before production use.
