"""
CriminalWatch — Main Flask Application
Full-stack criminal surveillance & face recognition system
"""
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_compress import Compress
from flask_socketio import SocketIO
from flask_swagger_ui import get_swaggerui_blueprint
from pymongo import MongoClient
import json

from config import Config

# ─── App Setup ───────────────────────────────────────────────
app = Flask(__name__)
Compress(app)
app.config['SECRET_KEY'] = Config.JWT_SECRET_KEY

# CORS
CORS(app, origins=Config.CORS_ORIGINS, supports_credentials=True)


@app.before_request
def handle_options_preflight():
    if request.method == 'OPTIONS':
        return jsonify({}), 200

# Socket.IO
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

# ─── MongoDB Connection ─────────────────────────────────────
# Initialize client with a 3-second connection selection timeout to prevent long hangs during import
client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=3000)
db = client[Config.DATABASE_NAME]

def ensure_indexes():
    """Create MongoDB indexes on frequently queried fields."""
    db.users.create_index("email", unique=True)
    db.criminals.create_index("name")
    db.criminals.create_index("status")
    db.sightings.create_index([("timestamp", -1)])
    db.sightings.create_index("criminal_id")
    db.sightings.create_index("camera_id")
    db.cameras.create_index("online_status")
    print("[OK] Database indexes verified")

# ─── Swagger UI Setup ───────────────────────────────────────
SWAGGER_URL = '/api/docs'
API_URL = '/api/swagger.json'

swaggerui_blueprint = get_swaggerui_blueprint(
    SWAGGER_URL,
    API_URL,
    config={'app_name': "Smart City API"}
)
app.register_blueprint(swaggerui_blueprint, url_prefix=SWAGGER_URL)


@app.route('/api/swagger.json')
def swagger_spec():
    """Serve Swagger/OpenAPI specification"""
    spec = {
        "openapi": "3.0.0",
        "info": {
            "title": "Smart City API",
            "description": "Smart City Surveillance & Face Recognition System API",
            "version": "1.0.0",
            "contact": {"name": "Smart City Team"}
        },
        "servers": [
            {"url": request.host_url.rstrip('/'), "description": "Current Server Environment"},
            {"url": "http://localhost:5000", "description": "Local Development"}
        ],
        "components": {
            "securitySchemes": {
                "BearerAuth": {
                    "type": "http",
                    "scheme": "bearer",
                    "bearerFormat": "JWT"
                }
            },
            "schemas": {
                "LoginRequest": {
                    "type": "object",
                    "required": ["email", "password"],
                    "properties": {
                        "email": {"type": "string", "example": "admin@criminalwatch.com"},
                        "password": {"type": "string", "example": "admin123"}
                    }
                },
                "LoginResponse": {
                    "type": "object",
                    "properties": {
                        "token": {"type": "string"},
                        "user": {"$ref": "#/components/schemas/User"}
                    }
                },
                "User": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "name": {"type": "string"},
                        "email": {"type": "string"},
                        "role": {"type": "string", "enum": ["admin", "policeman"]},
                        "phone": {"type": "string"},
                        "is_active": {"type": "boolean"},
                        "created_at": {"type": "string", "format": "date-time"}
                    }
                },
                "RegisterUserRequest": {
                    "type": "object",
                    "required": ["name", "email", "password"],
                    "properties": {
                        "name": {"type": "string", "example": "Officer Smith"},
                        "email": {"type": "string", "example": "smith@police.com"},
                        "password": {"type": "string", "example": "password123"},
                        "role": {"type": "string", "enum": ["admin", "policeman"], "default": "policeman"},
                        "phone": {"type": "string", "example": "9876543210"}
                    }
                },
                "Criminal": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "name": {"type": "string"},
                        "crimes": {"type": "array", "items": {"type": "string"}},
                        "contact_details": {"type": "object"},
                        "date_of_entry": {"type": "string"},
                        "date_of_exit": {"type": "string"},
                        "status": {"type": "string", "enum": ["in_jail", "released", "bail", "escaped"]},
                        "main_photo": {"type": "string", "description": "Base64 encoded image"},
                        "encoding_count": {"type": "integer"},
                        "registered_by": {"type": "string"},
                        "created_at": {"type": "string", "format": "date-time"}
                    }
                },
                "RegisterCriminalRequest": {
                    "type": "object",
                    "required": ["name"],
                    "properties": {
                        "name": {"type": "string", "example": "John Doe"},
                        "crimes": {"type": "array", "items": {"type": "string"}, "example": ["Robbery", "Assault"]},
                        "contact_details": {"type": "object", "example": {"phone": "1234567890", "address": "123 Street"}},
                        "date_of_entry": {"type": "string", "example": "2024-01-15"},
                        "date_of_exit": {"type": "string", "example": "Unknown"},
                        "status": {"type": "string", "enum": ["in_jail", "released", "bail", "escaped"], "default": "in_jail"},
                        "main_photo": {"type": "string", "description": "Base64 encoded image"},
                        "additional_details": {"type": "object"}
                    }
                },
                "UpdateStatusRequest": {
                    "type": "object",
                    "required": ["status"],
                    "properties": {
                        "status": {"type": "string", "enum": ["in_jail", "released", "bail", "escaped"]},
                        "date": {"type": "string", "example": "2024-06-15"},
                        "notes": {"type": "string", "example": "Released on parole"}
                    }
                },
                "Sighting": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "criminal_id": {"type": "string"},
                        "criminal_name": {"type": "string"},
                        "criminal_crimes": {"type": "array", "items": {"type": "string"}},
                        "criminal_status": {"type": "string"},
                        "camera_id": {"type": "string"},
                        "camera_name": {"type": "string"},
                        "camera_location": {"type": "string"},
                        "location": {"type": "string"},
                        "timestamp": {"type": "string", "format": "date-time"},
                        "snapshot_image": {"type": "string"},
                        "alert_sent": {"type": "object"}
                    }
                },
                "Camera": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "name": {"type": "string"},
                        "location": {"type": "string"},
                        "feed_url": {"type": "string"},
                        "is_active": {"type": "boolean"},
                        "added_by": {"type": "string"},
                        "created_at": {"type": "string", "format": "date-time"}
                    }
                },
                "AddCameraRequest": {
                    "type": "object",
                    "required": ["name"],
                    "properties": {
                        "name": {"type": "string", "example": "Main Entrance Camera"},
                        "location": {"type": "string", "example": "Building A, Gate 1"},
                        "feed_url": {"type": "string", "example": "0", "description": "0 for webcam, RTSP URL for IP camera"}
                    }
                }
            }
        },
        "paths": {
            "/api/auth/login": {
                "post": {
                    "tags": ["Authentication"],
                    "summary": "Login with email and password",
                    "description": "**Role Required: Guest / Public**\nAuthenticates user credentials and returns a JWT access token and user profile details.",
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/LoginRequest"}}}
                    },
                    "responses": {
                        "200": {"description": "Login successful", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/LoginResponse"}}}},
                        "401": {"description": "Invalid credentials"}
                    }
                }
            },
            "/api/auth/me": {
                "get": {
                    "tags": ["Authentication"],
                    "summary": "Get current user profile",
                    "description": "**Role Required: Admin, Policeman, Cloak Maintainer**\nRetrieves profile and permission metadata for the currently active authenticated session.",
                    "security": [{"BearerAuth": []}],
                    "responses": {
                        "200": {"description": "User profile", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/User"}}}}
                    }
                }
            },
            "/api/auth/register": {
                "post": {
                    "tags": ["Authentication"],
                    "summary": "Register new policeman (Admin only)",
                    "description": "**Role Required: Admin**\nCreates and registers a new Policeman or Cloak Room Maintainer account in the system.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/RegisterUserRequest"}}}
                    },
                    "responses": {
                        "201": {"description": "User created"},
                        "403": {"description": "Admin access required"}
                    }
                }
            },
            "/api/auth/users": {
                "get": {
                    "tags": ["Authentication"],
                    "summary": "Get all users (Admin only)",
                    "description": "**Role Required: Admin**\nRetrieves list of all registered policemen and cloak maintainers.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [
                        {"name": "role", "in": "query", "schema": {"type": "string", "enum": ["admin", "policeman", "cloak_maintainer"]}}
                    ],
                    "responses": {
                        "200": {"description": "List of users", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/User"}}}}}
                    }
                }
            },
            "/api/auth/users/{user_id}": {
                "put": {
                    "tags": ["Authentication"],
                    "summary": "Update user (Admin only)",
                    "description": "**Role Required: Admin**\nAllows deactivating or activating a user account.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "content": {"application/json": {"schema": {"type": "object", "properties": {"is_active": {"type": "boolean"}}}}}
                    },
                    "responses": {"200": {"description": "User updated"}}
                }
            },
            "/api/criminals": {
                "get": {
                    "tags": ["Criminals"],
                    "summary": "Get all criminals with filters",
                    "description": "**Role Required: Admin, Policeman**\nRetrieves details of all registered criminal records in the system.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [
                        {"name": "status", "in": "query", "schema": {"type": "string", "enum": ["in_jail", "released", "bail", "escaped"]}},
                        {"name": "crime", "in": "query", "schema": {"type": "string"}},
                        {"name": "search", "in": "query", "schema": {"type": "string"}},
                        {"name": "date_from", "in": "query", "schema": {"type": "string", "format": "date"}},
                        {"name": "date_to", "in": "query", "schema": {"type": "string", "format": "date"}}
                    ],
                    "responses": {
                        "200": {"description": "List of criminals", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/Criminal"}}}}}
                    }
                },
                "post": {
                    "tags": ["Criminals"],
                    "summary": "Register a new criminal",
                    "description": "**Role Required: Admin, Policeman**\nRegisters a new criminal profile with crimes, contact details, and status.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/RegisterCriminalRequest"}}}
                    },
                    "responses": {
                        "201": {"description": "Criminal registered"}
                    }
                }
            },
            "/api/criminals/{criminal_id}": {
                "get": {
                    "tags": ["Criminals"],
                    "summary": "Get criminal full profile",
                    "description": "**Role Required: Admin, Policeman**\nRetrieves full profile specifications, contact information, and registration details of a criminal.",
                    "parameters": [{"name": "criminal_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {
                        "200": {"description": "Criminal profile", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Criminal"}}}}
                    }
                }
            },
            "/api/criminals/{criminal_id}/status": {
                "put": {
                    "tags": ["Criminals"],
                    "summary": "Update criminal status",
                    "description": "**Role Required: Admin, Policeman**\nUpdates custody/online status of a criminal (e.g. Escaped, Released, In Jail).",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "criminal_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/UpdateStatusRequest"}}}
                    },
                    "responses": {"200": {"description": "Status updated"}}
                }
            },
            "/api/criminals/{criminal_id}/capture-face": {
                "post": {
                    "tags": ["Criminals"],
                    "summary": "Start face capture for criminal registration",
                    "description": "**Role Required: Admin, Policeman**\nInitiates camera stream reading to register face biometric templates.",
                    "parameters": [{"name": "criminal_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "content": {"application/json": {"schema": {"type": "object", "properties": {"feed_url": {"type": "string", "default": "0"}}}}}
                    },
                    "responses": {
                        "200": {"description": "Face capture successful"},
                        "400": {"description": "Insufficient face encodings captured"}
                    }
                }
            },
            "/api/criminals/remove/{criminal_id}": {
                "post": {
                    "tags": ["Criminals"],
                    "summary": "Delete criminal profile",
                    "description": "**Role Required: Admin, Policeman**\nDeletes the criminal record, history, and face biometric records from database.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "criminal_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {
                        "200": {"description": "Criminal deleted successfully"}
                    }
                }
            },
            "/api/criminals/search": {
                "get": {
                    "tags": ["Criminals"],
                    "summary": "Search criminals by name or ID",
                    "description": "**Role Required: Admin, Policeman**\nQuick search helper to lookup criminal files by query parameter.",
                    "parameters": [{"name": "q", "in": "query", "required": True, "schema": {"type": "string"}}],
                    "responses": {
                        "200": {"description": "Search results", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/Criminal"}}}}}
                    }
                }
            },
            "/api/criminals/stats": {
                "get": {
                    "tags": ["Criminals"],
                    "summary": "Get criminal statistics",
                    "description": "**Role Required: Admin, Policeman**\nAggregated stats showing count by custody state.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "Statistics"}}
                }
            },
            "/api/sightings": {
                "get": {
                    "tags": ["Sightings"],
                    "summary": "Get all sightings with filters",
                    "description": "**Role Required: Admin, Policeman**\nRetrieves log of active alerts and target spot history.",
                    "parameters": [
                        {"name": "criminal_id", "in": "query", "schema": {"type": "string"}},
                        {"name": "camera_id", "in": "query", "schema": {"type": "string"}},
                        {"name": "date_from", "in": "query", "schema": {"type": "string", "format": "date"}},
                        {"name": "date_to", "in": "query", "schema": {"type": "string", "format": "date"}},
                        {"name": "limit", "in": "query", "schema": {"type": "integer", "default": 100}}
                    ],
                    "responses": {
                        "200": {"description": "List of sightings", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/Sighting"}}}}}
                    }
                }
            },
            "/api/sightings/{sighting_id}": {
                "get": {
                    "tags": ["Sightings"],
                    "summary": "Get single sighting detail",
                    "description": "**Role Required: Admin, Policeman**\nRetrieves detailed camera location, time, and snapshot of a detection event.",
                    "parameters": [{"name": "sighting_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Sighting detail"}}
                }
            },
            "/api/sightings/stats": {
                "get": {
                    "tags": ["Sightings"],
                    "summary": "Get sighting statistics",
                    "description": "**Role Required: Admin, Policeman**\nSightings trend calculations (daily/weekly counts).",
                    "responses": {"200": {"description": "Sighting stats"}}
                }
            },
            "/api/sightings/recent": {
                "get": {
                    "tags": ["Sightings"],
                    "summary": "Get most recent sightings",
                    "description": "**Role Required: Admin, Policeman**\nReal-time notifications feed for active dashboards.",
                    "parameters": [{"name": "limit", "in": "query", "schema": {"type": "integer", "default": 10}}],
                    "responses": {"200": {"description": "Recent sightings"}}
                }
            },
            "/api/cameras": {
                "get": {
                    "tags": ["Cameras"],
                    "summary": "Get all cameras",
                    "description": "**Role Required: Admin, Policeman**\nLists active surveillance camera nodes.",
                    "responses": {
                        "200": {"description": "List of cameras", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/Camera"}}}}}
                    }
                },
                "post": {
                    "tags": ["Cameras"],
                    "summary": "Add a new camera",
                    "description": "**Role Required: Admin**\nProvisions a new camera device in the network.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/AddCameraRequest"}}}
                    },
                    "responses": {"201": {"description": "Camera added"}}
                }
            },
            "/api/cameras/{camera_id}": {
                "put": {
                    "tags": ["Cameras"],
                    "summary": "Update camera",
                    "description": "**Role Required: Admin**\nUpdates camera coordinates, location name, or stream source url.",
                    "parameters": [{"name": "camera_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/AddCameraRequest"}}}
                    },
                    "responses": {"200": {"description": "Camera updated"}}
                },
                "delete": {
                    "tags": ["Cameras"],
                    "summary": "Delete camera",
                    "description": "**Role Required: Admin**\nRemoves surveillance camera registration.",
                    "parameters": [{"name": "camera_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Camera deleted"}}
                }
            },
            "/api/cameras/{camera_id}/feed": {
                "get": {
                    "tags": ["Cameras"],
                    "summary": "Stream MJPEG feed from camera",
                    "description": "**Role Required: Admin, Policeman**\nStreams live/simulated camera frames directly in the browser.",
                    "parameters": [{"name": "camera_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "MJPEG video stream", "content": {"multipart/x-mixed-replace": {}}}}
                }
            },
            "/api/cameras/{camera_id}/start-monitor": {
                "post": {
                    "tags": ["Cameras"],
                    "summary": "Start face recognition monitoring",
                    "description": "**Role Required: Admin, Policeman**\nDeploys active OpenCV monitoring thread for face matching pipeline.",
                    "parameters": [{"name": "camera_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Monitoring started"}}
                }
            },
            "/api/cameras/{camera_id}/stop-monitor": {
                "post": {
                    "tags": ["Cameras"],
                    "summary": "Stop face recognition monitoring",
                    "description": "**Role Required: Admin, Policeman**\nTerminates background OpenCV thread for face recognition.",
                    "parameters": [{"name": "camera_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Monitoring stopped"}}
                }
            },
            "/api/admin/dashboard": {
                "get": {
                    "tags": ["Admin Dashboard"],
                    "summary": "Get comprehensive admin overview metrics",
                    "description": "**Role Required: Admin**\nUnified endpoint returning user, sighting, and criminal statistics.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "Dashboard data retrieved successfully"}}
                }
            },
            "/api/cloak/stats": {
                "get": {
                    "tags": ["Cloak Room"],
                    "summary": "Get locker occupancy stats",
                    "description": "**Role Required: Admin, Cloak Maintainer**\nReturns counts of occupied vs available lockers.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "Locker stats"}}
                }
            },
            "/api/cloak/sessions": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Create locker deposit session",
                    "description": "**Role Required: Cloak Maintainer**\nStarts a deposit transaction for client belongings.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"201": {"description": "Session created"}}
                },
                "get": {
                    "tags": ["Cloak Room"],
                    "summary": "List active locker sessions",
                    "description": "**Role Required: Admin, Cloak Maintainer**\nLists active deposit sessions.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "Active locker sessions"}}
                }
            },
            "/api/cloak/sessions/{session_id}/enroll-face": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Enroll client face for locker key",
                    "description": "**Role Required: Cloak Maintainer**\nCaptures biometric key of depositor using facial recognition camera.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Face enrolled"}}
                }
            },
            "/api/cloak/sessions/{session_id}/verify-face": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Verify client face for retrieval",
                    "description": "**Role Required: Cloak Maintainer**\nVerifies live face capture against locker owner templates.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Verification results"}}
                }
            },
            "/api/cloak/audit-log": {
                "get": {
                    "tags": ["Cloak Room"],
                    "summary": "Locker room audit trail logs",
                    "description": "**Role Required: Admin**\nAuditable logs for tracking deposits, locker open events, and retrievals.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [
                        {"name": "session_id", "in": "query", "schema": {"type": "string"}},
                        {"name": "locker_id", "in": "query", "schema": {"type": "string"}},
                        {"name": "limit", "in": "query", "schema": {"type": "integer", "default": 100}}
                    ],
                    "responses": {"200": {"description": "Audit logs"}}
                }
            },
            "/api/cloak/sessions/{session_id}/open-locker": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Trigger locker open (maintainer approved)",
                    "description": "**Role Required: Cloak Maintainer, Admin**\nApproves and triggers a virtual locker open command after identity is verified.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "Locker open triggered"}}
                }
            },
            "/api/cloak/sessions/{session_id}/complete": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Complete session and release locker",
                    "description": "**Role Required: Cloak Maintainer, Admin**\nMarks session as completed, releases locker, and deletes biometric data (GDPR minimisation).",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "content": {"application/json": {"schema": {"type": "object", "properties": {"notes": {"type": "string"}}}}}
                    },
                    "responses": {"200": {"description": "Session completed, locker released"}}
                }
            },
            "/api/cloak/sessions/{session_id}/cancel": {
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Admin: force-cancel a session",
                    "description": "**Role Required: Admin**\nForce-cancels an active session and releases the locker.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "content": {"application/json": {"schema": {"type": "object", "properties": {"reason": {"type": "string"}}}}}
                    },
                    "responses": {"200": {"description": "Session cancelled"}}
                }
            },
            "/api/cloak/lockers": {
                "get": {
                    "tags": ["Cloak Room"],
                    "summary": "Get all lockers with occupancy status",
                    "description": "**Role Required: Admin, Cloak Maintainer**\nReturns all registered lockers and their current status (available/reserved/occupied).",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "List of lockers"}}
                }
            },
            "/api/cloak/maintainers": {
                "get": {
                    "tags": ["Cloak Room"],
                    "summary": "Get all cloak room maintainers",
                    "description": "**Role Required: Admin**\nReturns all registered cloak room maintainer accounts.",
                    "security": [{"BearerAuth": []}],
                    "responses": {"200": {"description": "List of maintainers"}}
                },
                "post": {
                    "tags": ["Cloak Room"],
                    "summary": "Create a new cloak room maintainer",
                    "description": "**Role Required: Admin**\nCreates a cloak maintainer account with locker access privileges.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/RegisterUserRequest"}}}
                    },
                    "responses": {"201": {"description": "Maintainer created"}}
                }
            },
            "/api/criminals/": {
                "get": {
                    "tags": ["Missing Persons"],
                    "summary": "Get all missing persons",
                    "description": "**Role Required: Admin, Policeman**\nFilter `is_missing_person=true` to list only missing persons. Returns all registration details and face encoding status.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [
                        {"name": "is_missing_person", "in": "query", "required": True, "schema": {"type": "boolean", "example": True}},
                        {"name": "status", "in": "query", "schema": {"type": "string", "enum": ["missing", "found", "deceased"]}},
                        {"name": "search", "in": "query", "schema": {"type": "string"}},
                        {"name": "skip", "in": "query", "schema": {"type": "integer", "default": 0}},
                        {"name": "limit", "in": "query", "schema": {"type": "integer", "default": 20}}
                    ],
                    "responses": {
                        "200": {"description": "List of missing persons", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/MissingPerson"}}}}}
                    }
                },
                "post": {
                    "tags": ["Missing Persons"],
                    "summary": "Register a missing person",
                    "description": "**Role Required: Admin, Policeman**\nRegisters a new missing person report with photo and contact information.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/RegisterMissingPersonRequest"}}}
                    },
                    "responses": {"201": {"description": "Missing person registered"}}
                }
            },
            "/api/criminals/{person_id}/process-frames": {
                "post": {
                    "tags": ["Missing Persons", "Criminals"],
                    "summary": "Upload face images for a person (criminal or missing)",
                    "description": "**Role Required: Admin, Policeman**\nAccepts base64-encoded webcam frames, extracts ArcFace embeddings, and stores them for surveillance matching.",
                    "security": [{"BearerAuth": []}],
                    "parameters": [{"name": "person_id", "in": "path", "required": True, "schema": {"type": "string"}}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {
                            "type": "object",
                            "properties": {
                                "frames": {"type": "array", "items": {"type": "string"}, "description": "Array of base64 JPEG frames"},
                                "photo_b64": {"type": "string", "description": "Optional single photo as base64 to use as main_photo"}
                            }
                        }}}
                    },
                    "responses": {
                        "200": {"description": "Face encodings processed successfully"},
                        "422": {"description": "Insufficient face data in provided frames"}
                    }
                }
            },
            "/api/mobile-camera/session": {
                "post": {
                    "tags": ["Mobile Live Stream"],
                    "summary": "Register mobile camera session",
                    "description": "**Role Required: Admin, Policeman**\nRegisters the mobile device as a live surveillance node. Creates or updates a camera entry in the database with live GPS coordinates.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {
                            "type": "object",
                            "required": ["camera_name"],
                            "properties": {
                                "camera_name": {"type": "string", "example": "North Gate Mobile"},
                                "lat": {"type": "number", "example": 17.3850},
                                "lng": {"type": "number", "example": 78.4867}
                            }
                        }}}
                    },
                    "responses": {
                        "200": {"description": "Session started", "content": {"application/json": {"schema": {
                            "type": "object",
                            "properties": {
                                "message": {"type": "string"},
                                "camera_id": {"type": "string"}
                            }
                        }}}},
                        "400": {"description": "camera_name required"},
                        "403": {"description": "Insufficient role"}
                    }
                }
            },
            "/api/mobile-camera/stop": {
                "post": {
                    "tags": ["Mobile Live Stream"],
                    "summary": "Stop mobile camera session",
                    "description": "**Role Required: Admin, Policeman**\nMarks the mobile camera node as offline and stops location broadcasting.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {
                            "type": "object",
                            "required": ["camera_id"],
                            "properties": {
                                "camera_id": {"type": "string", "example": "64a1b2c3d4e5f6a7b8c9d0e1"}
                            }
                        }}}
                    },
                    "responses": {
                        "200": {"description": "Session stopped"},
                        "400": {"description": "camera_id required"}
                    }
                }
            },
            "/api/mobile-camera/process-frame": {
                "post": {
                    "tags": ["Mobile Live Stream"],
                    "summary": "Submit a live frame for face recognition",
                    "description": "**Role Required: Admin, Policeman**\nAccepts a single base64-encoded JPEG frame from the mobile browser stream, runs ArcFace embedding extraction, searches for criminal/missing person matches via Milvus, and emits Socket.IO alerts on detection.",
                    "security": [{"BearerAuth": []}],
                    "requestBody": {
                        "required": True,
                        "content": {"application/json": {"schema": {
                            "type": "object",
                            "required": ["frame"],
                            "properties": {
                                "frame": {"type": "string", "description": "Base64-encoded JPEG frame (data URI or raw base64)"},
                                "camera_id": {"type": "string", "description": "Camera session ID from /session endpoint"},
                                "location": {"type": "string", "example": "North Gate Mobile"}
                            }
                        }}}
                    },
                    "responses": {
                        "200": {"description": "Recognition result", "content": {"application/json": {"schema": {
                            "type": "object",
                            "properties": {
                                "matches": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "name": {"type": "string"},
                                            "criminal_id": {"type": "string"},
                                            "similarity": {"type": "number", "description": "0.0-1.0 similarity score"},
                                            "location": {"type": "string"}
                                        }
                                    }
                                },
                                "error": {"type": "string", "description": "Non-fatal error description if frame decode fails"}
                            }
                        }}}},
                        "400": {"description": "No frame provided"}
                    }
                }
            }
        }
    }
    # Append MissingPerson schema
    spec["components"]["schemas"]["MissingPerson"] = {
        "type": "object",
        "properties": {
            "id": {"type": "string"},
            "name": {"type": "string"},
            "age": {"type": "integer"},
            "gender": {"type": "string"},
            "last_seen_location": {"type": "string"},
            "last_seen_date": {"type": "string", "format": "date"},
            "contact_name": {"type": "string"},
            "contact_phone": {"type": "string"},
            "description": {"type": "string"},
            "status": {"type": "string", "enum": ["missing", "found", "deceased"]},
            "main_photo": {"type": "string", "description": "Base64 encoded image"},
            "encoding_count": {"type": "integer"},
            "is_missing_person": {"type": "boolean", "example": True},
            "registered_by": {"type": "string"},
            "created_at": {"type": "string", "format": "date-time"}
        }
    }
    spec["components"]["schemas"]["RegisterMissingPersonRequest"] = {
        "type": "object",
        "required": ["name"],
        "properties": {
            "name": {"type": "string", "example": "Ravi Kumar"},
            "age": {"type": "integer", "example": 25},
            "gender": {"type": "string", "example": "Male"},
            "last_seen_location": {"type": "string", "example": "Hyderabad, Near Tank Bund"},
            "last_seen_date": {"type": "string", "example": "2024-05-20"},
            "contact_name": {"type": "string", "example": "Sunita Kumar"},
            "contact_phone": {"type": "string", "example": "9876543210"},
            "description": {"type": "string", "example": "Height 5'9\", wearing blue jeans"},
            "main_photo": {"type": "string", "description": "Base64 encoded photo"},
            "is_missing_person": {"type": "boolean", "default": True}
        }
    }

    # ─── New Schemas ───
    spec["components"]["schemas"]["IoTDevice"] = {
        "type": "object",
        "properties": {
            "id": {"type": "string"},
            "device_type": {"type": "string", "enum": ["locker", "pod"]},
            "device_code": {"type": "string", "example": "4148282931734900"},
            "sim_code": {"type": "string", "example": "0594224729970"},
            "solenoid_lock": {"type": "integer", "enum": [0, 1]},
            "status": {"type": "string", "enum": ["active", "inactive"]},
            "created_by": {"type": "string"},
            "created_at": {"type": "string", "format": "date-time"},
            "device_url": {"type": "string", "example": "https://www.smartcity.com/device/4148282931734900/0594224729970"}
        }
    }
    spec["components"]["schemas"]["CreateDevicesRequest"] = {
        "type": "object",
        "required": ["count", "solenoid_lock"],
        "properties": {
            "count": {"type": "integer", "example": 10},
            "solenoid_lock": {"type": "integer", "enum": [0, 1], "example": 0}
        }
    }
    spec["components"]["schemas"]["DatabaseStats"] = {
        "type": "object",
        "properties": {
            "criminals": {"type": "integer"},
            "sightings": {"type": "integer"},
            "users": {"type": "integer"},
            "lockers": {"type": "integer"},
            "cloak_sessions": {"type": "integer"},
            "cloak_audit_log": {"type": "integer"},
            "pods": {"type": "integer"},
            "pod_sessions": {"type": "integer"},
            "pod_audit_log": {"type": "integer"}
        }
    }

    # ─── DB Admin Endpoints ───
    spec["paths"]["/api/db-admin/stats"] = {
        "get": {
            "tags": ["Database Admin"],
            "summary": "Retrieve database statistics",
            "description": "**Role Required: Admin**\nReturns counts of all collections including criminals, sightings, users, lockers, and pods.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Stats object", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/DatabaseStats"}}}}
            }
        }
    }
    spec["paths"]["/api/db-admin/export"] = {
        "get": {
            "tags": ["Database Admin"],
            "summary": "Export full database dump",
            "description": "**Role Required: Admin**\nGenerates and downloads a complete serialized JSON backup of all collections.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "JSON database export"}
            }
        }
    }
    spec["paths"]["/api/db-admin/import"] = {
        "post": {
            "tags": ["Database Admin"],
            "summary": "Restore database from backup dump",
            "description": "**Role Required: Admin**\nImports a JSON backup payload, overwriting existing collections and re-indexing faces in Milvus.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object"}}}
            },
            "responses": {
                "200": {"description": "Restore successful"},
                "500": {"description": "Failed to parse and restore"}
            }
        }
    }
    spec["paths"]["/api/db-admin/clear-sightings"] = {
        "post": {
            "tags": ["Database Admin"],
            "summary": "Clear sightings log history",
            "description": "**Role Required: Admin**\nWipes all biometric match history records from the sightings collection.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Sightings cleared"}
            }
        }
    }
    spec["paths"]["/api/db-admin/clear-cloakroom"] = {
        "post": {
            "tags": ["Database Admin"],
            "summary": "Wipe all cloakroom and pod sessions",
            "description": "**Role Required: Admin**\nDestructively purges all locker and pod storage sessions, audit logs, and resets locker/pod cabin availability status.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Wipe completed"}
            }
        }
    }
    spec["paths"]["/api/db-admin/reindex-milvus"] = {
        "post": {
            "tags": ["Database Admin"],
            "summary": "Rebuild Milvus biometric vector index",
            "description": "**Role Required: Admin**\nClears and re-inserts all registered face embeddings from MongoDB into the Milvus simulator.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Reindexing completed"}
            }
        }
    }
    spec["paths"]["/api/db-admin/users"] = {
        "get": {
            "tags": ["Database Admin"],
            "summary": "List all system users",
            "description": "**Role Required: Admin**\nRetrieves non-sensitive details of registered users with support for role, activity status, and search filters.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "role", "in": "query", "schema": {"type": "string"}, "description": "Filter by user role (admin, policeman, cloak_maintainer)"},
                {"name": "status", "in": "query", "schema": {"type": "string"}, "description": "Filter by activity status (active, inactive)"},
                {"name": "search", "in": "query", "schema": {"type": "string"}, "description": "Search by name or email (regex match)"}
            ],
            "responses": {
                "200": {
                    "description": "Array of serialized users",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "id": {"type": "string"},
                                        "name": {"type": "string"},
                                        "email": {"type": "string"},
                                        "role": {"type": "string"},
                                        "is_active": {"type": "boolean"},
                                        "phone": {"type": "string"},
                                        "password_hash": {"type": "string", "description": "Bcrypt password hash string"}
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    spec["paths"]["/api/db-admin/users/{user_id}/reset-password"] = {
        "post": {
            "tags": ["Database Admin"],
            "summary": "Administrative user password reset",
            "description": "**Role Required: Admin**\nAllows an administrator to securely set a new password for any user. The password is encrypted immediately using bcrypt.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}, "description": "Unique identifier of the user"}
            ],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": ["new_password"],
                            "properties": {
                                "new_password": {"type": "string", "minLength": 6, "example": "newsecurepass123"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {"description": "Password reset successfully"},
                "400": {"description": "Password too short or missing"},
                "404": {"description": "User not found"}
            }
        }
    }

    # ─── Device Provisioning Endpoints ───
    spec["paths"]["/api/cloak/devices"] = {
        "get": {
            "tags": ["Cloak Room Devices"],
            "summary": "List provisioned locker IoT devices",
            "description": "**Role Required: Admin**\nRetrieves credentials and activation status for all ESP32-S3 locker devices.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "List of devices", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/IoTDevice"}}}}}
            }
        },
        "post": {
            "tags": ["Cloak Room Devices"],
            "summary": "Bulk create locker IoT device credentials",
            "description": "**Role Required: Admin**\nGenerates up to 10,000 unique unique device codes, SIM codes, QR URLs, and inserts them into the shared namespace database.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"$ref": "#/components/schemas/CreateDevicesRequest"}}}
            },
            "responses": {
                "201": {"description": "Devices created", "content": {"application/json": {"schema": {"type": "object", "properties": {"message": {"type": "string"}, "devices": {"type": "array", "items": {"$ref": "#/components/schemas/IoTDevice"}}}}}}}
            }
        }
    }
    spec["paths"]["/api/cloak/devices/{device_id}/status"] = {
        "put": {
            "tags": ["Cloak Room Devices"],
            "summary": "Update locker IoT device status",
            "description": "**Role Required: Admin**\nActivates or inactivates a specific locker IoT device.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "device_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "properties": {"status": {"type": "string", "enum": ["active", "inactive"]}}}}}
            },
            "responses": {
                "200": {"description": "Status updated"}
            }
        }
    }
    
    spec["paths"]["/api/pods/devices"] = {
        "get": {
            "tags": ["Pod Devices"],
            "summary": "List provisioned pod IoT devices",
            "description": "**Role Required: Admin**\nRetrieves credentials and activation status for all ESP32-S3 pod devices.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "List of devices", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/IoTDevice"}}}}}
            }
        },
        "post": {
            "tags": ["Pod Devices"],
            "summary": "Bulk create pod IoT device credentials",
            "description": "**Role Required: Admin**\nGenerates up to 10,000 unique unique device codes, SIM codes, QR URLs, and inserts them into the shared namespace database.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"$ref": "#/components/schemas/CreateDevicesRequest"}}}
            },
            "responses": {
                "201": {"description": "Devices created", "content": {"application/json": {"schema": {"type": "object", "properties": {"message": {"type": "string"}, "devices": {"type": "array", "items": {"$ref": "#/components/schemas/IoTDevice"}}}}}}}
            }
        }
    }
    spec["paths"]["/api/pods/devices/{device_id}/status"] = {
        "put": {
            "tags": ["Pod Devices"],
            "summary": "Update pod IoT device status",
            "description": "**Role Required: Admin**\nActivates or inactivates a specific pod IoT device.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "device_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "properties": {"status": {"type": "string", "enum": ["active", "inactive"]}}}}}
            },
            "responses": {
                "200": {"description": "Status updated"}
            }
        }
    }

    # ─── Pods Management Endpoints ───
    spec["paths"]["/api/pods/maintainers"] = {
        "get": {
            "tags": ["Pod Room"],
            "summary": "List all pod maintainers",
            "description": "**Role Required: Admin**\nReturns list of registered cloak_maintainer accounts with pod management privileges.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "List of maintainers", "content": {"application/json": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/User"}}}}}
            }
        },
        "post": {
            "tags": ["Pod Room"],
            "summary": "Register a new pod maintainer",
            "description": "**Role Required: Admin**\nCreates a maintainer user and provisions their associated secure pod cabins.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"$ref": "#/components/schemas/RegisterUserRequest"}}}
            },
            "responses": {
                "201": {"description": "Maintainer registered"}
            }
        }
    }
    spec["paths"]["/api/pods/maintainers/{user_id}"] = {
        "put": {
            "tags": ["Pod Room"],
            "summary": "Update pod maintainer configuration",
            "description": "**Role Required: Admin**\nUpdates is_active status or locker count (which triggers automatic pod provisioning).",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "properties": {"is_active": {"type": "boolean"}, "locker_count": {"type": "integer"}}}}}
            },
            "responses": {
                "200": {"description": "Maintainer updated"}
            }
        },
        "delete": {
            "tags": ["Pod Room"],
            "summary": "Delete a pod maintainer",
            "description": "**Role Required: Admin**\nRemoves maintainer user and deletes their assigned pods (only if there are no active sessions).",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "responses": {
                "200": {"description": "Maintainer deleted"},
                "409": {"description": "Cannot delete maintainer with active sessions"}
            }
        }
    }
    spec["paths"]["/api/pods/lockers"] = {
        "get": {
            "tags": ["Pod Room"],
            "summary": "Get all pods with occupancy status",
            "description": "**Role Required: Admin, Cloak Maintainer**\nReturns all registered pods and their current status (available/reserved/occupied).",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "List of pods"}
            }
        }
    }
    spec["paths"]["/api/pods/lockers/{pod_id}/status"] = {
        "put": {
            "tags": ["Pod Room"],
            "summary": "Override pod cabin status manually",
            "description": "**Role Required: Admin, Cloak Maintainer**\nManually sets pod status to available, reserved, occupied, or out_of_service.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "pod_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "properties": {"status": {"type": "string"}, "reason": {"type": "string"}}}}}
            },
            "responses": {
                "200": {"description": "Pod status updated"}
            }
        }
    }
    spec["paths"]["/api/pods/stats"] = {
        "get": {
            "tags": ["Pod Room"],
            "summary": "Get pod dashboard statistics",
            "description": "**Role Required: Admin, Cloak Maintainer**\nReturns cabin counts, active session details, and audit stats.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Stats retrieved successfully"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Create pod deposit session",
            "description": "**Role Required: Cloak Maintainer, Admin**\nStarts a deposit transaction for client belongings, reserving an available pod.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "required": ["customer_name", "mobile", "item_description"], "properties": {"customer_name": {"type": "string"}, "mobile": {"type": "string"}, "item_description": {"type": "string"}, "identity_proof": {"type": "string"}}}}}
            },
            "responses": {
                "201": {"description": "Session created"}
            }
        },
        "get": {
            "tags": ["Pod Room Sessions"],
            "summary": "List pod sessions with filters",
            "description": "**Role Required: Admin, Cloak Maintainer**\nRetrieves active or completed pod deposit sessions.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "status", "in": "query", "schema": {"type": "string", "enum": ["active", "completed", "cancelled"]}}],
            "responses": {
                "200": {"description": "List of sessions"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}"] = {
        "get": {
            "tags": ["Pod Room Sessions"],
            "summary": "Get pod session details",
            "description": "**Role Required: Admin, Cloak Maintainer**\nRetrieves individual session history and customer details.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "responses": {
                "200": {"description": "Session object"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}/enroll-face"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Enroll client face for pod key",
            "description": "**Role Required: Cloak Maintainer, Admin**\nProcesses frame uploads via ArcFace and locks the reserved pod.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "required": ["frames"], "properties": {"frames": {"type": "array", "items": {"type": "string"}}}}}}
            },
            "responses": {
                "200": {"description": "Face enrolled successfully"},
                "422": {"description": "Insufficient face encodings"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}/verify-face"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Verify face for pod retrieval",
            "description": "**Role Required: Cloak Maintainer, Admin**\nCompares webcam frames against registered face embeddings for retrieval authorization.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object", "required": ["frames"], "properties": {"frames": {"type": "array", "items": {"type": "string"}}}}}}
            },
            "responses": {
                "200": {"description": "Verification result"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}/open-locker"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Trigger pod open command",
            "description": "**Role Required: Cloak Maintainer, Admin**\nSends open signal event to ESP32-S3 IoT device.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "responses": {
                "200": {"description": "Pod opening signal sent"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}/complete"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Complete pod session and release cabin",
            "description": "**Role Required: Cloak Maintainer, Admin**\nReleases pod, removes biometric template records, and logs completion.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "content": {"application/json": {"schema": {"type": "object", "properties": {"notes": {"type": "string"}}}}}
            },
            "responses": {
                "200": {"description": "Session completed"}
            }
        }
    }
    spec["paths"]["/api/pods/sessions/{session_id}/cancel"] = {
        "post": {
            "tags": ["Pod Room Sessions"],
            "summary": "Force cancel pod session",
            "description": "**Role Required: Admin**\nForce-cancels active session, clears face templates, and frees pod cabin.",
            "security": [{"BearerAuth": []}],
            "parameters": [{"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}],
            "requestBody": {
                "content": {"application/json": {"schema": {"type": "object", "properties": {"reason": {"type": "string"}}}}}
            },
            "responses": {
                "200": {"description": "Session cancelled"}
            }
        }
    }
    spec["paths"]["/api/pods/audit-log"] = {
        "get": {
            "tags": ["Pod Room"],
            "summary": "Retrieve pod audit trails",
            "description": "**Role Required: Admin, Cloak Maintainer**\nReturns logged administrative and customer events for pods.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "session_id", "in": "query", "schema": {"type": "string"}},
                {"name": "pod_id", "in": "query", "schema": {"type": "string"}},
                {"name": "limit", "in": "query", "schema": {"type": "integer", "default": 100}}
            ],
            "responses": {
                "200": {"description": "Audit trail log array"}
            }
        }
    }

    # ─── Settings Blueprint Endpoints ───
    spec["paths"]["/api/settings/"] = {
        "get": {
            "tags": ["System Settings"],
            "summary": "Get system configuration settings",
            "description": "**Role Required: Admin**\nRetrieves current global system settings from the database.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "Current system settings object"}
            }
        }
    }
    spec["paths"]["/api/settings/config"] = {
        "put": {
            "tags": ["System Settings"],
            "summary": "Update system configuration settings",
            "description": "**Role Required: Admin**\nUpdates global system settings (e.g. thresholds, camera streaming, alert options).",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": {"type": "object"}}}
            },
            "responses": {
                "200": {"description": "Updated system settings object"}
            }
        }
    }

    # ─── Map Blueprint Endpoints ───
    spec["paths"]["/api/map/live-state"] = {
        "get": {
            "tags": ["Map Tracking"],
            "summary": "Get aggregated map data for Admin Dashboard",
            "description": "**Role Required: Admin**\nReturns live surveillance camera nodes (fixed and mobile) and unresolved active sightings from the last 24 hours.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {
                    "description": "Live state tracking data",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {
                                    "cameras": {"type": "array", "items": {"$ref": "#/components/schemas/Camera"}},
                                    "active_sightings": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": {"type": "string"},
                                                "criminal_name": {"type": "string"},
                                                "criminal_id": {"type": "string"},
                                                "camera_name": {"type": "string"},
                                                "camera_id": {"type": "string"},
                                                "timestamp": {"type": "string", "format": "date-time"},
                                                "lat": {"type": "number"},
                                                "lng": {"type": "number"},
                                                "confidence": {"type": "number"},
                                                "snapshot_image": {"type": "string"}
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    # ─── Officer Blueprint Endpoints ───
    spec["paths"]["/api/officer/location"] = {
        "post": {
            "tags": ["Officer Patrol"],
            "summary": "Update officer GPS location",
            "description": "**Role Required: Policeman**\nUpdates latitude and longitude coordinates of an active patrolling officer.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": ["lat", "lng"],
                            "properties": {
                                "lat": {"type": "number", "example": 17.3850},
                                "lng": {"type": "number", "example": 78.4867}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {"description": "Location updated successfully"},
                "400": {"description": "Latitude and longitude required"}
            }
        }
    }
    spec["paths"]["/api/officer/arrived"] = {
        "post": {
            "tags": ["Officer Patrol"],
            "summary": "Mark officer arrival at sighting",
            "description": "**Role Required: Policeman**\nResolves a target sighting and logs the arriving officer.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": ["sighting_id"],
                            "properties": {
                                "sighting_id": {"type": "string", "example": "64a1b2c3d4e5f6a7b8c9d0e1"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {"description": "Marked as arrived and resolved successfully"},
                "400": {"description": "Sighting ID required"},
                "404": {"description": "Sighting not found"}
            }
        }
    }
    spec["paths"]["/api/officer/navigation/{token}"] = {
        "get": {
            "tags": ["Officer Patrol"],
            "summary": "Get navigation route details by token",
            "description": "**Role Required: Guest / Public**\nDecodes the navigation JWT and returns targeted sighting and suspect coordinates.",
            "parameters": [
                {"name": "token", "in": "path", "required": True, "schema": {"type": "string"}, "description": "JWT path token containing navigation details"}
            ],
            "responses": {
                "200": {
                    "description": "Navigation details retrieved successfully",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {
                                    "sighting": {"$ref": "#/components/schemas/Sighting"}
                                }
                            }
                        }
                    }
                },
                "401": {"description": "Invalid or expired token"},
                "404": {"description": "Sighting not found"}
            }
        }
    }

    # ─── Cameras Blueprint RTSP & Web Snapshot Endpoints ───
    spec["paths"]["/api/cameras/process-frame"] = {
        "post": {
            "tags": ["Cameras"],
            "summary": "Analyze single canvas snapshot frame",
            "description": "**Role Required: Admin, Policeman**\nProcesses a base64 webcam frame for face recognition, overlays bounding boxes, and returns match details.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": ["image"],
                            "properties": {
                                "image": {"type": "string", "description": "Base64 data URL (data:image/jpeg;base64,...)"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {
                    "description": "Annotated frame with detection result",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {
                                    "face_detected": {"type": "boolean"},
                                    "match_found": {"type": "boolean"},
                                    "match_info": {"type": "object"},
                                    "bbox": {"type": "array", "items": {"type": "integer"}},
                                    "processed_image": {"type": "string", "description": "Base64 data URL of processed image"}
                                }
                            }
                        }
                    }
                },
                "400": {"description": "No image or decode failure"},
                "500": {"description": "Internal server processing error"}
            }
        }
    }
    spec["paths"]["/api/cameras/rtsp/start"] = {
        "post": {
            "tags": ["Cameras"],
            "summary": "Start IP camera background RTSP pipeline",
            "description": "**Role Required: Admin**\nLaunches a background processing worker thread decoding RTSP video frames at 5 FPS.",
            "security": [{"BearerAuth": []}],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": ["rtsp_url"],
                            "properties": {
                                "rtsp_url": {"type": "string", "example": "rtsp://admin:password@192.168.1.108:554/cam/realmonitor?channel=1&subtype=0"},
                                "camera_id": {"type": "string", "example": "rtsp_cam"},
                                "camera_name": {"type": "string", "example": "IP Camera Gate"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {
                    "description": "RTSP stream started successfully",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {
                                    "message": {"type": "string"},
                                    "camera_id": {"type": "string"}
                                }
                            }
                        }
                    }
                },
                "400": {"description": "rtsp_url is required"}
            }
        }
    }
    spec["paths"]["/api/cameras/rtsp/stop"] = {
        "post": {
            "tags": ["Cameras"],
            "summary": "Stop IP camera background RTSP pipeline",
            "description": "**Role Required: Admin**\nTerminates background worker thread decoding RTSP video frames.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {"description": "RTSP stream stopped successfully"}
            }
        }
    }
    spec["paths"]["/api/cameras/rtsp/status"] = {
        "get": {
            "tags": ["Cameras"],
            "summary": "Retrieve RTSP background monitoring status",
            "description": "**Role Required: Admin**\nChecks active, URL, and ID parameters of the current RTSP background thread.",
            "security": [{"BearerAuth": []}],
            "responses": {
                "200": {
                    "description": "RTSP status returned",
                    "content": {
                        "application/json": {
                            "schema": {
                                "type": "object",
                                "properties": {
                                    "active": {"type": "boolean"},
                                    "url": {"type": "string"},
                                    "camera_id": {"type": "string"}
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    # ─── Missing Cloak Room Blueprint Endpoints ───
    spec["paths"]["/api/cloak/maintainers/{user_id}"] = {
        "put": {
            "tags": ["Cloak Room"],
            "summary": "Update cloak maintainer configurations",
            "description": "**Role Required: Admin**\nModifies activity status or provisions/de-provisions lockers for a maintainer user.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}}
            ],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "properties": {
                                "is_active": {"type": "boolean"},
                                "locker_count": {"type": "integer"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {"description": "Maintainer updated successfully"}
            }
        },
        "delete": {
            "tags": ["Cloak Room"],
            "summary": "Delete a cloak maintainer user",
            "description": "**Role Required: Admin**\nRemoves maintainer and releases their assigned lockers, provided there are no active sessions.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "user_id", "in": "path", "required": True, "schema": {"type": "string"}}
            ],
            "responses": {
                "200": {"description": "Maintainer deleted successfully"},
                "409": {"description": "Cannot delete maintainer with active sessions"}
            }
        }
    }
    spec["paths"]["/api/cloak/lockers/{locker_id}/status"] = {
        "put": {
            "tags": ["Cloak Room"],
            "summary": "Override cloak locker status manually",
            "description": "**Role Required: Admin, Cloak Maintainer**\nAllows manually updating status of a locker to available, reserved, occupied, or out_of_service.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "locker_id", "in": "path", "required": True, "schema": {"type": "string"}}
            ],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "properties": {
                                "status": {"type": "string"},
                                "reason": {"type": "string"}
                            }
                        }
                    }
                }
            },
            "responses": {
                "200": {"description": "Locker status updated successfully"},
                "400": {"description": "Invalid status"}
            }
        }
    }
    spec["paths"]["/api/cloak/sessions/{session_id}"] = {
        "get": {
            "tags": ["Cloak Room"],
            "summary": "Get cloak session details",
            "description": "**Role Required: Admin, Cloak Maintainer**\nRetrieves history, status, and details of a specific cloak session.",
            "security": [{"BearerAuth": []}],
            "parameters": [
                {"name": "session_id", "in": "path", "required": True, "schema": {"type": "string"}}
            ],
            "responses": {
                "200": {"description": "Session details object"},
                "404": {"description": "Session not found"}
            }
        }
    }

    return jsonify(spec)


# ─── Initialize Services ────────────────────────────────────
from services.face_engine import face_engine
from services.alert_service import alert_service

# ─── Register Route Blueprints ──────────────────────────────
from routes.auth import auth_bp, init_auth
from routes.criminals import criminals_bp, init_criminals
from routes.sightings import sightings_bp, init_sightings
from routes.cameras import cameras_bp, init_cameras
from routes.map import map_bp, init_map
from routes.officer import officer_bp, init_officer
from routes.settings import settings_bp, init_settings
from routes.mobile_camera import mobile_camera_bp, init_mobile_camera
from routes.cloak_room import cloak_bp, init_cloak
from routes.pods_control import pods_bp, init_pods

init_auth(db, Config)
init_criminals(db, face_engine)
init_sightings(db)
init_cameras(db, face_engine, socketio, alert_service)
init_map(db, Config)
init_officer(db, Config, socketio)
init_settings(db, Config)
init_mobile_camera(db, Config, socketio)
init_cloak(db, Config, socketio)
init_pods(db, Config, socketio)

app.register_blueprint(auth_bp, url_prefix='/api/auth')

# Register delete BEFORE criminals blueprint so /remove/<id> wins over /<criminal_id>
from flask import Blueprint as _BP, request as _req, jsonify as _json
_delete_bp = _BP('criminal_delete', __name__)

@_delete_bp.route('/remove/<criminal_id>', methods=['POST', 'OPTIONS'])
def _delete_criminal(criminal_id):
    if _req.method == 'OPTIONS':
        return _json({}), 200
    token = _req.headers.get('Authorization', '')
    if not token.startswith('Bearer '):
        return _json({'error': 'Token required'}), 401
    import jwt as _jwt
    try:
        _jwt.decode(token.split(' ')[1], Config.JWT_SECRET_KEY, algorithms=['HS256'])
    except:
        return _json({'error': 'Invalid token'}), 401
    from models.criminal import delete_criminal
    delete_criminal(db, criminal_id)
    return _json({'message': 'Criminal deleted'}), 200

app.register_blueprint(_delete_bp, url_prefix='/api/criminals')
app.register_blueprint(criminals_bp, url_prefix='/api/criminals')
app.register_blueprint(sightings_bp, url_prefix='/api/sightings')
app.register_blueprint(cameras_bp, url_prefix='/api/cameras')
app.register_blueprint(map_bp, url_prefix='/api/map')
app.register_blueprint(officer_bp, url_prefix='/api/officer')
app.register_blueprint(settings_bp, url_prefix='/api/settings')
app.register_blueprint(mobile_camera_bp, url_prefix='/api/mobile-camera')
app.register_blueprint(cloak_bp, url_prefix='/api/cloak')
app.register_blueprint(pods_bp, url_prefix='/api/pods')

from routes.db_admin import db_admin_bp, init_db_admin
init_db_admin(db, Config)
app.register_blueprint(db_admin_bp, url_prefix='/api/db-admin')

# ─── Unified Admin Dashboard Endpoint (Performance) ─────────
@app.route('/api/admin/dashboard', methods=['GET'])
def admin_dashboard_data():
    from flask import request, jsonify
    
    token = request.headers.get('Authorization')
    if not token or not token.startswith('Bearer '):
        return jsonify({"error": "Token required"}), 401
    
    import jwt as pyjwt
    try:
        token_data = pyjwt.decode(token.split(' ')[1], Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
    
    user_id = token_data.get('user_id')
    
    from models.criminal import get_criminal_stats
    from models.sighting import get_sighting_stats, get_recent_sightings
    from models.user import get_all_users
    from models.settings import get_settings
    
    # Fetch all data (optimized individually)
    data = {
        "criminal_stats": get_criminal_stats(db, user_id),
        "sighting_stats": get_sighting_stats(db),
        "users": get_all_users(db),
        "sightings": get_recent_sightings(db, limit=30),
        "settings": get_settings(db)
    }
    
    return jsonify(data), 200

def seed_milvus_db(db):
    """Seed Milvus simulator with criminals and active cloak room sessions"""
    try:
        from services.face_engine import milvus_db
        # 1. Seed criminals/missing persons
        criminals = list(db.criminals.find({"face_encodings": {"$exists": True, "$ne": []}}))
        c_count = 0
        for c in criminals:
            c_id = str(c["_id"])
            if c_id not in milvus_db.vectors:
                enc = c["face_encodings"][0]
                milvus_db.insert(c_id, c.get("name", "Unknown"), enc)
                c_count += 1
        
        # 2. Seed active cloak room sessions
        sessions = list(db.cloak_sessions.find({"status": "active", "face_enrolled": True}))
        s_count = 0
        for s in sessions:
            s_db_id = str(s["_id"])
            if s_db_id not in milvus_db.vectors:
                from models.cloak_room import get_face_encodings
                encs = get_face_encodings(db, s_db_id)
                if encs:
                    enc = encs[0].tolist() if hasattr(encs[0], 'tolist') else encs[0]
                    milvus_db.insert(s_db_id, s.get("customer_name", "Customer"), enc)
                    s_count += 1
        
        print(f"[OK] Seeded Milvus: {c_count} criminals/missing persons, {s_count} active cloak room sessions")
    except Exception as e:
        print(f"[WARN] Failed to seed Milvus: {e}")


# ─── Seed Default Admin ─────────────────────────────────────
def seed_admin():
    """Create default admin if none exists"""
    from models.user import find_user_by_email, create_user
    admin = find_user_by_email(db, Config.DEFAULT_ADMIN_EMAIL)
    if not admin:
        create_user(db, Config.DEFAULT_ADMIN_NAME, Config.DEFAULT_ADMIN_EMAIL,
                     Config.DEFAULT_ADMIN_PASSWORD, "admin")
        print(f"[OK] Default admin created: {Config.DEFAULT_ADMIN_EMAIL}")
    else:
        print(f"[INFO] Admin already exists: {Config.DEFAULT_ADMIN_EMAIL}")

def seed_mobile_operator():
    """Create default mobile operator if none exists"""
    from models.user import find_user_by_email, create_user
    email = "mobile@gmail.com"
    user = find_user_by_email(db, email)
    if not user:
        create_user(db, "Mobile Operator", email, "mobile", "policeman")
        # Update with can_stream_mobile flag
        db.users.update_one({"email": email}, {"$set": {"can_stream_mobile": True}})
        print(f"[OK] Mobile operator created: {email}")
    else:
        # Ensure flag is set even if user existed
        db.users.update_one({"email": email}, {"$set": {"can_stream_mobile": True}})
        print(f"[INFO] Mobile operator already exists: {email}")

# ─── Seed Default Camera ────────────────────────────────────
def seed_camera():
    """Create default webcam camera if none exists"""
    from models.camera import ensure_default_camera
    ensure_default_camera(db)
    print("[OK] Default camera ensured")

# ─── Socket.IO Events ───────────────────────────────────────
@socketio.on('connect')
def handle_connect():
    print("[SOCKET] Client connected via Socket.IO")

@socketio.on('disconnect')
def handle_disconnect():
    print("[SOCKET] Client disconnected")

# ─── Health Check ────────────────────────────────────────────
@app.route('/api/health', methods=['GET'])
def health():
    status = "ok"
    db_status = "connected"
    try:
        # Check connection status using a quick ping command
        client.admin.command('ping', serverSelectionTimeoutMS=1000)
    except Exception:
        db_status = "disconnected"
        status = "degraded"
    
    return jsonify({
        "status": status,
        "database": db_status,
        "app": "CriminalWatch",
        "version": "1.0.0"
    }), 200 if status == "ok" else 503


# ─── Criminal Delete (direct app route — bypasses blueprint routing conflicts) ──
@app.route('/api/criminals/remove/<criminal_id>', methods=['POST', 'OPTIONS'])
def delete_criminal_direct(criminal_id):
    if request.method == 'OPTIONS':
        from flask import make_response
        resp = make_response()
        resp.headers['Access-Control-Allow-Origin'] = '*'
        resp.headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        resp.headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
        return resp, 200
    token = request.headers.get('Authorization')
    if not token or not token.startswith('Bearer '):
        return jsonify({"error": "Token required"}), 401
    import jwt as pyjwt
    try:
        pyjwt.decode(token.split(' ')[1], Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
    from models.criminal import delete_criminal
    delete_criminal(db, criminal_id)
    return jsonify({"message": "Criminal deleted"}), 200

# ─── Image Endpoints (Performance) ──────────────────────────
@app.route('/api/sightings/<sighting_id>/image', methods=['GET'])
def get_sighting_image(sighting_id):
    from bson import ObjectId
    sighting = db.sightings.find_one({"_id": ObjectId(sighting_id)}, {"snapshot_image": 1})
    if not sighting or not sighting.get('snapshot_image'):
        return "", 404
    import base64
    from flask import Response
    try:
        img_data = base64.b64decode(sighting['snapshot_image'])
        return Response(img_data, mimetype='image/jpeg')
    except:
        return "", 404

@app.route('/api/criminals/<criminal_id>/image', methods=['GET'])
def get_criminal_image(criminal_id):
    from bson import ObjectId
    criminal = db.criminals.find_one({"_id": ObjectId(criminal_id)}, {"main_photo": 1})
    if not criminal or not criminal.get('main_photo'):
        return "", 404
    import base64
    from flask import Response
    try:
        img_data = base64.b64decode(criminal['main_photo'])
        return Response(img_data, mimetype='image/jpeg')
    except:
        return "", 404

# ─── Database Verification and Seeding ──────────────────────
db_connected = False
try:
    # Verify connection
    client.admin.command('ping')
    db_connected = True
    print(f"[OK] Connected to MongoDB: {Config.DATABASE_NAME}")
    
    # Run migrations and setup indexes
    ensure_indexes()
    
    # Cloak Room indexes
    try:
        from models.cloak_room import ensure_cloak_indexes
        ensure_cloak_indexes(db)
    except Exception as _e:
        print(f"[WARN] Cloak Room index setup: {_e}")
        
    # Seed initial values
    try:
        seed_admin()
        seed_mobile_operator()
        seed_camera()
        seed_milvus_db(db)
        print("[OK] Seeding verification complete")
    except Exception as _e:
        print(f"[WARN] Database seeding failed: {_e}")
except Exception as e:
    print("=" * 70)
    print(f"[ERROR] Could not connect to MongoDB at startup!")
    print(f"URI: {Config.MONGO_URI.split('@')[-1] if '@' in Config.MONGO_URI else Config.MONGO_URI}")
    print(f"Details: {e}")
    print("=" * 70)
    print("[WARN] Application will boot, but database operations will fail.")

# ─── Entry Point ─────────────────────────────────────────────
if __name__ == '__main__':
    print("[START] CriminalWatch Backend starting on http://localhost:5000")
    print("[DOCS] Swagger API Docs: http://localhost:5000/api/docs")
    socketio.run(app, host='0.0.0.0', port=5000, debug=True, allow_unsafe_werkzeug=True, use_reloader=False)
