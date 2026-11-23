# Sadak Suchna — Smart Road Complaint & Citizen Portal

Requirements: Node 18+, MongoDB running locally or URI, Python 3.9+ (for ML validation).

## Quick Start

1. Install Node dependencies:
   ```bash
   npm install
   ```

2. Configure `.env` (see `.env.example`):
   ```env
   PORT=5000
   MONGO_URI=mongodb://localhost:27017/pothole_updated
   JWT_SECRET=change_this_secret
   JWT_EXPIRES_IN=7d
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. Start backend server:
   ```bash
   npm run dev
   ```

4. Visit:
   - Citizen Home & Tracking: http://localhost:5000/
   - Report Defect: http://localhost:5000/report
   - Citizen Login / Dashboard: http://localhost:5000/user-login
   - Officer / Admin Login: http://localhost:5000/admin/login

---

## 🤖 Gemini AI Chatbot (SadakSuchna Sahayak)

An interactive civic assistant powered by Google Gemini and real-time MongoDB data queries:
- **Instant Complaint Status Tracking:** Check live progress and assigned department/contractor by complaint ID.
- **District Grievance Statistics:** Get aggregated counts and defect breakdowns for Faridabad and other districts.
- **User Grievance History:** Shows authenticated citizens their own submitted complaints.
- **Multilingual Support:** Answers naturally in English, Hindi (हिंदी), and Hinglish.
- **Floating UI Widget:** Pre-integrated across citizen and officer dashboards.

To activate Gemini:
1. Get a free API key from [Google AI Studio](https://aistudio.google.com/).
2. Add `GEMINI_API_KEY=your_key` to `.env`.

---

## 🧠 ML Pothole Validation (Flask + TFLite)

For `type = pothole on road`, Node validates the uploaded image with the local Flask ML service:
- If model detects a pothole, the report is accepted.
- If no pothole is detected, the user is prompted to upload a clearer image.

### Setup ML Backend:
```bash
python -m pip install -r ml-backend/requirements.txt
python ml-backend/app.py
```
Default ML endpoint configured in `.env`: `ML_VALIDATE_URL=http://127.0.0.1:5001/detect`
