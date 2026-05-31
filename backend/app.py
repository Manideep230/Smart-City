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
    config={'app_name': "CriminalWatch API"}
)
app.register_blueprint(swaggerui_blueprint, url_prefix=SWAGGER_URL)


@app.route('/api/swagger.json')
def swagger_spec():
    """Serve Swagger/OpenAPI specification"""
    spec = {
        "openapi": "3.0.0",
        "info": {
            "title": "CriminalWatch API",
            "description": "Criminal Surveillance & Face Recognition System API",
            "version": "1.0.0",
            "contact": {"name": "CriminalWatch Team"}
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
                    "responses": {"200": {"description": "Audit logs"}}
                }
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

init_auth(db, Config)
init_criminals(db, face_engine)
init_sightings(db)
init_cameras(db, face_engine, socketio, alert_service)
init_map(db, Config)
init_officer(db, Config, socketio)
init_settings(db, Config)
init_mobile_camera(db, Config, socketio)
init_cloak(db, Config, socketio)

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

# ─── Unified Admin Dashboard Endpoint (Performance) ─────────
@app.route('/api/admin/dashboard', methods=['GET', 'OPTIONS'])
def admin_dashboard_data():
    from flask import request, jsonify, make_response
    if request.method == 'OPTIONS':
        resp = make_response()
        resp.headers['Access-Control-Allow-Origin'] = '*'
        resp.headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        resp.headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        return resp, 200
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
