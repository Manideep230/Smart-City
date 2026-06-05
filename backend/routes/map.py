from flask import Blueprint, jsonify, request
from functools import wraps
import jwt
from bson import ObjectId
from datetime import datetime, timedelta

map_bp = Blueprint('map', __name__)
db = None
config = None

def init_map(database, app_config):
    global db, config
    db = database
    config = app_config

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if request.method == 'OPTIONS':
            from flask import make_response
            resp = make_response()
            return resp, 200
            
        token = request.headers.get('Authorization')
        if not token or not token.startswith('Bearer '):
            return jsonify({'error': 'Token is missing'}), 401
        try:
            data = jwt.decode(token.split(' ')[1], config.JWT_SECRET_KEY, algorithms=["HS256"])
            user = db.users.find_one({"_id": ObjectId(data["user_id"])})
            if not user or user.get('role') != 'admin':
                return jsonify({'error': 'Admin access required'}), 403
            return f(user, *args, **kwargs)
        except:
            return jsonify({'error': 'Token is invalid'}), 401
    return decorated

@map_bp.route('/live-state', methods=['GET', 'OPTIONS'])
@admin_required
def get_live_state(current_user):
    """Get aggregated map data for Admin Dashboard"""
    # 1. Cameras (Fixed and Mobile)
    from models.camera import get_all_cameras
    cameras = get_all_cameras(db)
    
    # 3. Active Sightings (last 24 hours, unresolved)
    # We will assume a sighting without an 'arrived_by' field is active.
    last_24h = datetime.utcnow() - timedelta(hours=24)
    from models.sighting import get_sightings
    # Note: get_sightings takes filters. Let's get raw from db for active ones.
    
    sightings_cursor = db.sightings.aggregate([
        {"$match": {
            "timestamp": {"$gte": last_24h},
            "resolved": {"$ne": True}
        }},
        {"$lookup": {
            "from": "criminals",
            "localField": "criminal_id",
            "foreignField": "_id",
            "as": "criminal"
        }},
        {"$unwind": {"path": "$criminal", "preserveNullAndEmptyArrays": True}},
        {"$lookup": {
            "from": "cameras",
            "let": {"cam_id": "$camera_id"},
            "pipeline": [
                {"$match": {"$expr": {"$eq": [{"$toString": "$_id"}, "$$cam_id"]}}},
                {"$project": {"name": 1, "lat": 1, "lng": 1}}
            ],
            "as": "camera"
        }},
        {"$unwind": {"path": "$camera", "preserveNullAndEmptyArrays": True}},
        {"$project": {
            "criminal_id": 1,
            "camera_id": 1,
            "timestamp": 1,
            "lat": 1,
            "lng": 1,
            "snapshot_image": 1,
            "criminal.name": 1,
            "camera.name": 1,
            "camera.lat": 1,
            "camera.lng": 1
        }}
    ])
    
    sightings = []
    for s in sightings_cursor:
        sightings.append({
            "id": str(s["_id"]),
            "criminal_name": s.get("criminal", {}).get("name", "Unknown"),
            "criminal_id": str(s["criminal_id"]),
            "camera_name": s.get("camera", {}).get("name", "Unknown Camera"),
            "camera_id": s.get("camera_id"),
            "timestamp": s.get("timestamp").isoformat() + "Z" if s.get("timestamp") else None,
            "lat": s.get("lat", s.get("camera", {}).get("lat", 0.0)),
            "lng": s.get("lng", s.get("camera", {}).get("lng", 0.0)),
            "confidence": s.get("confidence", 0.95), # stub
            "snapshot_image": s.get("snapshot_image", ""),
        })

    return jsonify({
        "cameras": cameras,
        "active_sightings": sightings
    }), 200
