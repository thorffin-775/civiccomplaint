<<<<<<< HEAD
# Pothole Tracker

Requirements: Node 18+, MongoDB running locally or URI.

1. Install
   npm install

2. Create .env (see .env.example). Example:
   PORT=5000
   MONGO_URI=mongodb://localhost:27017/pothole-tracker
   JWT_SECRET=change_this
   JWT_EXPIRES_IN=7d

3. Start
   npm run dev

4. Create admin (one-time):
   Use POST /api/auth/register with JSON { "email":"you@x.com", "password":"strongpass", "name":"Admin" }
   Example with curl:
     curl -X POST -H "Content-Type:application/json" -d '{"email":"admin@example.com","password":"pass"}' http://localhost:5000/api/auth/register

5. Visit:
   - User form: http://localhost:5000/
   - Admin login: http://localhost:5000/admin/login

## ML pothole validation (Flask + TFLite)

For `type = pothole on road`, Node validates the uploaded image with a local Flask ML API before saving:

- If model says pothole: complaint is saved and UI shows "Pothole detected".
- If model says no-pothole: complaint is rejected and UI shows "Kindly Upload photo clearly.No Pothole detected currently.".

### Setup

1. Put model file here:
   - `ml-backend/models/pothole.tflite`
2. Install Python deps:
   - `python -m pip install -r ml-backend/requirements.txt`
3. Start Flask ML server:
   - `python ml-backend/app.py`
4. Start Node server:
   - `npm run dev`

Default ML endpoint used by Node is set in `.env`:
- `ML_VALIDATE_URL=http://127.0.0.1:5001/detect`
=======
# civiccomplaint
yhi wala project edit krna hai
>>>>>>> 88f0e6b4ceea9ddffbceb33b2ab8c90bce937834
