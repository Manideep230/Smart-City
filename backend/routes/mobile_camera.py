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
            # Admin and police officers can stream; or users with can_stream_mobile flag
            if not user or (
                user.get('role') not in ('admin', 'policeman') and
                not user.get('can_stream_mobile')
            ):
                return jsonify({'error': 'Mobile Operator access required'}), 403
            return f(user, *args, **kwargs)
        except Exception as e:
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
        
    from models.camera import create_camera, update_camera
    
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
        
    return jsonify({
        "message": "Session started",
        "camera_id": camera_id,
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


@mobile_camera_bp.route('/process-frame', methods=['POST'])
@mobile_operator_required
def process_frame(current_user):
    """
    Accept a single base64 frame from the mobile live stream,
    run face detection and criminal/missing person matching,
    and emit alerts via socket on match.
    """
    data = request.json or {}
    frame_b64 = data.get('frame')
    camera_id = data.get('camera_id', 'mobile_live')
    location_label = data.get('location', 'Mobile Stream')

    if not frame_b64:
        return jsonify({'error': 'No frame provided'}), 400

    matches_found = []

    try:
        from services.face_engine import face_engine
        from models.criminal import get_all_encodings
        from services.alert_service import alert_service
        import base64
        import numpy as np

        try:
            import cv2
            b64 = frame_b64.split(',')[1] if ',' in frame_b64 else frame_b64
            img_bytes = base64.b64decode(b64)
            np_arr = np.frombuffer(img_bytes, np.uint8)
            frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        except Exception as e:
            return jsonify({'matches': [], 'error': f'Frame decode failed: {e}'}), 200

        if frame is None:
            return jsonify({'matches': [], 'error': 'Could not decode image'}), 200

        # Try to detect and match faces using face_engine
        try:
            encodings, _, _ = face_engine.process_base64_frames([frame_b64], min_encodings=1)
        except Exception:
            encodings = []

        if encodings:
            criminal_data = get_all_encodings(db) or []
            for enc in encodings:
                match, sim = face_engine._find_match(enc, criminal_data)
                if match:
                    matches_found.append({
                        'name': match.get('name'),
                        'criminal_id': str(match.get('_id', '')),
                        'similarity': sim,
                        'location': location_label,
                    })
                    if socketio:
                        face_engine._handle_match(match, location_label, frame, db, socketio, alert_service)

    except Exception as e:
        print(f"[MobileLive] Frame processing error: {e}")
        return jsonify({'matches': matches_found, 'error': str(e)}), 200

    return jsonify({'matches': matches_found}), 200
