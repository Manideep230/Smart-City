"""
CriminalWatch — Configuration
"""
import os
from dotenv import load_dotenv

# Load environment variables from .env file if it exists
load_dotenv()

class Config:
    # MongoDB Connection URI (Falls back to local MongoDB if not set in environment)
    MONGO_URI = os.environ.get("MONGO_URI", "mongodb://127.0.0.1:27017/")
    DATABASE_NAME = "criminalwatch"

    # JWT
    JWT_SECRET_KEY = os.environ.get("JWT_SECRET", "criminalwatch-super-secret-key-2024")
    JWT_ACCESS_TOKEN_EXPIRES = 86400  # 24 hours in seconds

    # SMTP Email — Gmail Configuration
    # IMPORTANT: Use a Gmail App Password (NOT your regular password)
    # Generate one at: Google Account → Security → 2-Step Verification → App passwords
    SMTP_HOST = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    SMTP_PORT = int(os.environ.get("SMTP_PORT", 587))
    SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "manideepjuvvala215@gmail.com")
    SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "gfym fqbn jvqs zkup")
    ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "manideepjuvvala215@gmail.com")
    SMARTCITY_DEVICE_BASE_URL = os.environ.get("SMARTCITY_DEVICE_BASE_URL", "https://www.smartcity.com")

    # Face Recognition
    FACE_MATCH_THRESHOLD = 0.42  # Strict: lower = stricter (face_recognition default is 0.6)
    FACE_MATCH_VOTES_REQUIRED = 0.5  # >50% of stored encodings must agree for a match
    MIN_VALID_ENCODINGS = 25
    FRAME_CAPTURE_COUNT = 240

    # Default Admin
    DEFAULT_ADMIN_EMAIL = "admin@criminalwatch.com"
    DEFAULT_ADMIN_PASSWORD = "admin123"
    DEFAULT_ADMIN_NAME = "System Admin"

    # CORS — add your Vercel URL via FRONTEND_URL env variable on Railway
    _frontend_url = os.environ.get("FRONTEND_URL", "").rstrip("/")
    CORS_ORIGINS = [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "https://criminal-watch.vercel.app",
    ] + ([_frontend_url] if _frontend_url else [])
