"""
Camera Routes
"""
from flask import Blueprint, request, jsonify, Response

cameras_bp = Blueprint('cameras', __name__)

db = None
face_engine_instance = None
socketio_instance = None
alert_service_instance = None


def init_cameras(database, face_eng, socketio, alert_svc):
    global db, face_engine_instance, socketio_instance, alert_service_instance
    db = database
    face_engine_instance = face_eng
    face_engine_instance.db = database
    socketio_instance = socketio
    alert_service_instance = alert_svc


@cameras_bp.route('/', methods=['GET'])
def get_cameras():
    """Get all cameras"""
    from models.camera import get_all_cameras
    return jsonify(get_all_cameras(db)), 200


@cameras_bp.route('/', methods=['POST'])
def add_camera():
    """Add a new camera"""
    token = None
    if 'Authorization' in request.headers:
        auth_header = request.headers['Authorization']
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
    
    user_id = None
    if token:
        import jwt as pyjwt
        from config import Config
        try:
            token_data = pyjwt.decode(token, Config.JWT_SECRET_KEY, algorithms=["HS256"])
            user_id = token_data.get('user_id')
        except:
            pass
    
    data = request.get_json()
    if not data or not data.get("name"):
        return jsonify({"error": "Camera name is required"}), 400
    
    from models.camera import create_camera, serialize_camera
    
    camera = create_camera(
        db,
        name=data["name"],
        location=data.get("location", ""),
        feed_url=data.get("feed_url", "0"),
        added_by=user_id
    )
    
    return jsonify({"message": "Camera added", "camera": serialize_camera(camera)}), 201


@cameras_bp.route('/<camera_id>', methods=['PUT'])
def update_camera_route(camera_id):
    """Update camera details"""
    data = request.get_json()
    
    from models.camera import update_camera, get_camera_by_id, serialize_camera
    
    update_camera(db, camera_id, data)
    camera = get_camera_by_id(db, camera_id)
    
    return jsonify(serialize_camera(camera)), 200


@cameras_bp.route('/<camera_id>', methods=['DELETE'])
def delete_camera_route(camera_id):
    """Delete a camera"""
    from models.camera import delete_camera
    delete_camera(db, camera_id)
    return jsonify({"message": "Camera deleted"}), 200


@cameras_bp.route('/<camera_id>/feed', methods=['GET'])
def camera_feed(camera_id):
    """Stream MJPEG feed from camera"""
    from models.camera import get_camera_by_id, get_feed_url
    
    camera = get_camera_by_id(db, camera_id)
    if not camera:
        return jsonify({"error": "Camera not found"}), 404
    
    feed_url = get_feed_url(camera)
    
    # Check if monitoring is active (use monitored feed)
    if face_engine_instance.monitoring.get(camera_id, False):
        return Response(
            face_engine_instance.generate_monitor_feed(camera_id),
            mimetype='multipart/x-mixed-replace; boundary=frame'
        )
    
    return Response(
        face_engine_instance.generate_feed(camera_id, feed_url),
        mimetype='multipart/x-mixed-replace; boundary=frame'
    )


@cameras_bp.route('/<camera_id>/start-monitor', methods=['POST'])
def start_monitor(camera_id):
    """Start face recognition monitoring on camera"""
    import time
    from models.camera import get_camera_by_id, get_feed_url
    from models.criminal import get_all_encodings
    
    camera = get_camera_by_id(db, camera_id)
    if not camera:
        return jsonify({"error": "Camera not found"}), 404
    
    # Force-stop any existing session so restarting always works
    if face_engine_instance.monitoring.get(camera_id, False):
        face_engine_instance.stop_monitoring(camera_id)
        time.sleep(1.2)  # Let the old thread release the camera device fully
    
    feed_url = get_feed_url(camera)
    criminal_data = get_all_encodings(db) or []
    
    success, message = face_engine_instance.start_monitoring(
        camera_id, feed_url, criminal_data, db, socketio_instance, alert_service_instance
    )
    
    # Always return 200 — monitoring runs in a background thread.
    # If the camera device can't open, the thread exits silently.
    return jsonify({"success": True, "message": "Monitoring started"}), 200


@cameras_bp.route('/<camera_id>/stop-monitor', methods=['POST'])
def stop_monitor(camera_id):
    """Stop face recognition monitoring"""
    success, message = face_engine_instance.stop_monitoring(camera_id)
    return jsonify({"success": success, "message": message}), 200
