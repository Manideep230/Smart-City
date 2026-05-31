from flask import Blueprint, jsonify, request
from functools import wraps
import jwt
from bson import ObjectId

mobile_camera_bp = Blueprint('mobile_camera', __name__)
db = None
config = None
socketio = None

def init_mobile_camera(database, app_config, socket):
    global db, config, socketio
    db = database
    config = app_config
    socketio = socket

def mobile_operator_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get('Authorization')
        if not token or not token.startswith('Bearer '):
            return jsonify({'error': 'Token is missing'}), 401
        try:
            data = jwt.decode(token.split(' ')[1], config.JWT_SECRET_KEY, algorithms=["HS256"])
            user = db.users.find_one({"_id": ObjectId(data["user_id"])})
            if not user or (not user.get('can_stream_mobile') and user.get('role') != 'admin'):
                return jsonify({'error': 'Mobile Operator access required'}), 403
            return f(user, *args, **kwargs)
        except:
            return jsonify({'error': 'Token is invalid'}), 401
    return decorated

@mobile_camera_bp.route('/session', methods=['POST'])
@mobile_operator_required
def start_session(current_user):
    data = request.json
    camera_name = data.get('camera_name')
    lat = data.get('lat', 0.0)
    lng = data.get('lng', 0.0)
    
    if not camera_name:
        return jsonify({"error": "camera_name required"}), 400
        
    from models.camera import get_all_cameras, create_camera, update_camera
    
    # Check if a mobile camera with this name already exists
    existing = db.cameras.find_one({"name": camera_name, "is_mobile": True})
    
    if existing:
        update_camera(db, str(existing["_id"]), {
            "lat": float(lat),
            "lng": float(lng),
            "online_status": "online",
            "is_active": True
        })
        camera_id = str(existing["_id"])
    else:
        new_cam = create_camera(
            db, 
            name=camera_name, 
            location="Mobile Feed", 
            feed_url="mobile", 
            added_by=str(current_user["_id"]),
            lat=float(lat),
            lng=float(lng),
            zone_name="Mobile Zone",
            is_mobile=True
        )
        camera_id = str(new_cam["_id"])
        
    if socketio:
        socketio.emit('camera_status_changed', {"camera_id": camera_id, "status": "online"})
        
    # Return a token or connection details for WebRTC here if we had a livekit/mediasoup server setup.
    # For now, just return the camera_id and success.
    return jsonify({
        "message": "Session started",
        "camera_id": camera_id,
        "webrtc_token": "dummy_token_for_future_implementation"
    }), 200

@mobile_camera_bp.route('/stop', methods=['POST'])
@mobile_operator_required
def stop_session(current_user):
    data = request.json
    camera_id = data.get('camera_id')
    
    if not camera_id:
        return jsonify({"error": "camera_id required"}), 400
        
    from models.camera import update_camera
    update_camera(db, camera_id, {
        "online_status": "offline"
    })
    
    if socketio:
        socketio.emit('camera_status_changed', {"camera_id": camera_id, "status": "offline"})
        
    return jsonify({"message": "Session stopped"}), 200
