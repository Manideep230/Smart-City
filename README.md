# 🛡️ CriminalWatch — Criminal Surveillance & Face Recognition System

A full-stack web application for police criminal surveillance with real-time face recognition, live camera monitoring, and automated alert systems.

---

## 🚀 Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React.js (Vite) |
| Backend | Python Flask |
| Face Recognition | `face_recognition` (dlib) |
| Database | MongoDB Atlas |
| Camera | OpenCV (webcam / RTSP) |
| Real-time | Socket.IO |
| Alerts | Email (SMTP) + Dashboard |
| API Docs | Swagger UI |

---

## 📁 Project Structure

```
CriminalWatch/
├── backend/
│   ├── app.py                 ← Main Flask application + Swagger
│   ├── config.py              ← Configuration (MongoDB, JWT, SMTP)
│   ├── models/                ← MongoDB model helpers
│   │   ├── user.py
│   │   ├── criminal.py
│   │   ├── sighting.py
│   │   ├── camera.py
│   │   └── status_history.py
│   ├── routes/                ← API route blueprints
│   │   ├── auth.py
│   │   ├── criminals.py
│   │   ├── sightings.py
│   │   └── cameras.py
│   ├── services/              ← Business logic
│   │   ├── face_engine.py     ← Face encoding & live recognition
│   │   └── alert_service.py   ← Email + Socket.IO alerts
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── pages/             ← All 10 pages
│   │   ├── components/        ← Reusable components
│   │   ├── services/          ← API & Socket.IO clients
│   │   └── App.jsx            ← Router & entry
│   └── package.json
└── README.md
```

---

## 🔧 Prerequisites

- **Python 3.8+**
- **Node.js 18+**
- **CMake** (required for dlib/face_recognition)
- **Visual Studio Build Tools** (Windows — C++ compiler for dlib)
- **MongoDB Atlas** account (URI provided in config)

---

## ⚡ Quick Start

### Backend

```bash
cd backend

# Create virtual environment
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # Mac/Linux

# Install dependencies
pip install -r requirements.txt

# Run server
python app.py
```

Backend runs at: **http://localhost:5000**
Swagger API Docs: **http://localhost:5000/api/docs**

### Frontend

```bash
cd frontend

# Install dependencies
npm install

# Run dev server
npm run dev
```

Frontend runs at: **http://localhost:5173**

---

## 🔑 Default Login Credentials

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@criminalwatch.com | admin123 |

> Admin can create policeman accounts from the dashboard.

---

## 📖 API Documentation

Full interactive API documentation is available via **Swagger UI**:

**http://localhost:5000/api/docs**

### Key Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /api/auth/login | Login |
| POST | /api/auth/register | Register policeman (admin) |
| GET | /api/criminals | List criminals |
| POST | /api/criminals | Register criminal |
| POST | /api/criminals/:id/capture-face | Capture face encodings |
| PUT | /api/criminals/:id/status | Update status |
| GET | /api/sightings | List sightings |
| GET | /api/cameras | List cameras |
| GET | /api/cameras/:id/feed | MJPEG camera feed |
| POST | /api/cameras/:id/start-monitor | Start face recognition |
| POST | /api/cameras/:id/stop-monitor | Stop face recognition |

---

## 📋 Pages

1. `/login` — Login page
2. `/admin` — Admin dashboard with live alerts & user management
3. `/officer` — Officer dashboard
4. `/officer/register-criminal` — Multi-step criminal registration
5. `/officer/update-status` — Search & update criminal status
6. `/officer/criminals` — Criminals list with filters
7. `/officer/criminals/:id` — Criminal full profile
8. `/officer/camera-monitor` — Live camera feed with face detection
9. `/officer/sightings` — Sightings/detections log
10. `/officer/cameras` — Camera management

---

## 🎯 Face Recognition

- **Registration**: Captures ~240 frames, extracts 128-dim face encodings (min 25 required)
- **Detection**: Euclidean distance < 0.48 = match
- **Deduplication**: One sighting per criminal per day
- **Camera**: Supports webcam (index 0) and RTSP URLs — change in DB only, no code change needed

---

## ⚙️ Configuration

All settings in `backend/config.py`:

- **MongoDB URI**: Pre-configured with Atlas
- **JWT Secret**: Change for production
- **SMTP**: Update with real credentials for email alerts
- **Face threshold**: 0.48 (adjustable)

---

## 📝 Notes

- Passwords are hashed with **bcrypt**
- JWT tokens expire in **24 hours**
- Socket.IO provides **real-time** dashboard alerts
- Email alerts use placeholder credentials (update in config.py)
- Camera feed URL is stored in MongoDB — switching from webcam to IP camera requires only a DB update
