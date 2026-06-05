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
        added_by=user_id,
        lat=float(data.get("lat", 0.0)) if data.get("lat") is not None else 0.0,
        lng=float(data.get("lng", 0.0)) if data.get("lng") is not None else 0.0,
        zone_name=data.get("zone_name", "")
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


# ─── Fast Webcam Frame Processing (Canvas overlay approach) ─────────────────
@cameras_bp.route('/process-frame', methods=['POST'])
def process_frame():
    """
    Process a single base64 webcam frame.
    Runs face detection + criminal/missing person matching.
    Returns annotated frame + match info for canvas overlay rendering.
    ---
    tags: [Cameras]
    security: [{BearerAuth: []}]
    requestBody:
      required: true
      content:
        application/json:
          schema:
            type: object
            required: [image]
            properties:
              image:
                type: string
                description: Base64 data URL (data:image/jpeg;base64,...)
    responses:
      200:
        description: Annotated frame with detection result
      400:
        description: No image or decode failure
    """
    import base64, numpy as np, cv2

    try:
        data = request.json or {}
        image_data = data.get("image", "")
        if not image_data:
            return jsonify({"error": "No image data received"}), 400

        # Decode base64
        if "," in image_data:
            _, encoded = image_data.split(",", 1)
        else:
            encoded = image_data
        img_bytes = base64.b64decode(encoded)
        nparr = np.frombuffer(img_bytes, np.uint8)
        image_np = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        if image_np is None:
            return jsonify({"error": "Failed to decode image"}), 400

        # Resize if too large for speed
        h, w = image_np.shape[:2]
        if w > 800:
            scale = 640.0 / w
            image_np = cv2.resize(image_np, (640, int(h * scale)))

        # Face detection
        from services.face_engine import detect_face, extract_face_embedding
        bbox = detect_face(image_np)

        match_found = False
        match_info = None
        bbox_list = None

        if bbox is not None:
            x, y, bw, bh = bbox
            bbox_list = [int(x), int(y), int(bw), int(bh)]
            embedding = extract_face_embedding(image_np, bbox)

            # Search via Milvus + mongo encodings
            from models.criminal import get_all_encodings
            criminal_data = get_all_encodings(db) or []
            match, sim = face_engine_instance._find_match(embedding, criminal_data)

            if match:
                from bson import ObjectId
                full_person = db.criminals.find_one({"_id": ObjectId(match["id"])}) or {}
                match_found = True
                confidence = sim * 100
                is_crim = not full_person.get("is_missing_person", False)
                match_info = {
                    "person_id": match.get("id", ""),
                    "criminal_id": match.get("id", ""),
                    "name": full_person.get("name", "Unknown"),
                    "confidence_score": confidence,
                    "is_criminal": is_crim,
                    "status": full_person.get("status", ""),
                    "age": full_person.get("age", "N/A"),
                    "gender": full_person.get("gender", "N/A"),
                    "crimes": full_person.get("crimes", []),
                    "crime_committed": ", ".join(full_person.get("crimes", [])) if full_person.get("crimes") else "N/A",
                    "wanted_status": full_person.get("status", "N/A"),
                    "main_photo": full_person.get("main_photo", ""),
                    "is_missing_person": not is_crim
                }
                box_color = (0, 0, 220) if is_crim else (0, 140, 255)
                cv2.rectangle(image_np, (x, y), (x + bw, y + bh), box_color, 2)
                cv2.rectangle(image_np, (x, y - 26), (x + bw, y), box_color, -1)
                label = f"{'WANTED: ' if is_crim else 'MISSING: '}{match.get('name', 'Unknown')} ({confidence:.1f}%)"
                cv2.putText(image_np, label, (x + 4, y - 8),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA)

                # Trigger sighting alert (rate-limited inside _handle_match)
                face_engine_instance._handle_match(match, "webcam_live", image_np, db, socketio_instance, alert_service_instance)
            else:
                # Detected but not matched — blue "searching" box
                cv2.rectangle(image_np, (x, y), (x + bw, y + bh), (220, 100, 0), 2)
                cv2.rectangle(image_np, (x, y - 26), (x + bw, y), (220, 100, 0), -1)
                cv2.putText(image_np, "SEARCHING...", (x + 4, y - 8),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA)

        # Return annotated frame as base64
        _, buf = cv2.imencode(".jpg", image_np, [cv2.IMWRITE_JPEG_QUALITY, 72])
        processed_b64 = base64.b64encode(buf).decode("utf-8")

        return jsonify({
            "face_detected": bbox is not None,
            "match_found": match_found,
            "match_info": match_info,
            "bbox": bbox_list,
            "processed_image": f"data:image/jpeg;base64,{processed_b64}"
        })

    except Exception as e:
        print(f"[process-frame] Error: {e}")
        return jsonify({"error": str(e)}), 500


# ─── RTSP / CP PLUS Background Stream ───────────────────────────────────────
import threading
import time as _time
import atexit

_rtsp_thread = None
_rtsp_running = False
_rtsp_url_active = None
_rtsp_camera_id = None


def _rtsp_worker(rtsp_url, camera_id, camera_name):
    global _rtsp_running
    import base64, numpy as np, cv2

    print(f"[RTSP] Background thread started: {rtsp_url}")
    cap = cv2.VideoCapture(rtsp_url)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

    from services.face_engine import detect_face, extract_face_embedding
    from models.criminal import get_all_encodings

    last_process = 0
    process_interval = 0.2   # 5 FPS processing

    while _rtsp_running:
        ret, frame = cap.read()
        if not ret:
            print("[RTSP] Frame read failed — reconnecting in 2s...")
            cap.release()
            _time.sleep(2)
            cap = cv2.VideoCapture(rtsp_url)
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            continue

        now = _time.time()
        if now - last_process < process_interval:
            _time.sleep(0.005)
            continue
        last_process = now

        try:
            h, w = frame.shape[:2]
            if w > 800:
                frame = cv2.resize(frame, (640, int(h * 640 / w)))

            bbox = detect_face(frame)
            match_found = False
            match_info = None

            if bbox is not None:
                x, y, bw, bh = bbox
                embedding = extract_face_embedding(frame, bbox)
                criminal_data = get_all_encodings(db) or []
                match, sim = face_engine_instance._find_match(embedding, criminal_data)

                if match:
                    from bson import ObjectId
                    full_person = db.criminals.find_one({"_id": ObjectId(match["id"])}) or {}
                    match_found = True
                    conf = sim * 100
                    is_crim = not full_person.get("is_missing_person", False)
                    match_info = {
                        "person_id": match.get("id", ""),
                        "criminal_id": match.get("id", ""),
                        "name": full_person.get("name", "Unknown"),
                        "confidence_score": conf,
                        "is_criminal": is_crim,
                        "status": full_person.get("status", ""),
                        "age": full_person.get("age", "N/A"),
                        "gender": full_person.get("gender", "N/A"),
                        "crimes": full_person.get("crimes", []),
                        "crime_committed": ", ".join(full_person.get("crimes", [])) if full_person.get("crimes") else "N/A",
                        "wanted_status": full_person.get("status", "N/A"),
                        "main_photo": full_person.get("main_photo", ""),
                        "is_missing_person": not is_crim
                    }
                    box_color = (0, 0, 220) if is_crim else (0, 140, 255)
                    cv2.rectangle(frame, (x, y), (x + bw, y + bh), box_color, 2)
                    cv2.rectangle(frame, (x, y - 26), (x + bw, y), box_color, -1)
                    label = f"{'WANTED: ' if is_crim else 'MISSING: '}{match.get('name','Unknown')} ({conf:.1f}%)"
                    cv2.putText(frame, label, (x + 4, y - 8),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA)
                    face_engine_instance._handle_match(match, camera_id, frame, db, socketio_instance, alert_service_instance)
                else:
                    cv2.rectangle(frame, (x, y), (x + bw, y + bh), (220, 100, 0), 2)
                    cv2.rectangle(frame, (x, y - 26), (x + bw, y), (220, 100, 0), -1)
                    cv2.putText(frame, "SEARCHING...", (x + 4, y - 8),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA)

            _, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 72])
            b64 = base64.b64encode(buf).decode("utf-8")

            if socketio_instance:
                socketio_instance.emit("rtsp_frame", {
                    "camera_id": camera_id,
                    "image": f"data:image/jpeg;base64,{b64}",
                    "face_detected": bbox is not None,
                    "match_found": match_found,
                    "match_info": match_info,
                })
        except Exception as e:
            print(f"[RTSP] Frame error: {e}")

        _time.sleep(0.005)

    cap.release()
    print("[RTSP] Background thread stopped.")


def _stop_rtsp_internal():
    global _rtsp_running, _rtsp_thread
    _rtsp_running = False
    if _rtsp_thread:
        _rtsp_thread.join(timeout=3)
        _rtsp_thread = None

atexit.register(_stop_rtsp_internal)


@cameras_bp.route('/rtsp/start', methods=['POST'])
def rtsp_start():
    """Start RTSP/CP PLUS background stream with face recognition"""
    global _rtsp_thread, _rtsp_running, _rtsp_url_active, _rtsp_camera_id
    data = request.json or {}
    rtsp_url = data.get("rtsp_url", "")
    camera_id = data.get("camera_id", "rtsp_cam")
    camera_name = data.get("camera_name", "IP Camera")

    if not rtsp_url:
        return jsonify({"error": "rtsp_url is required"}), 400

    # Stop any existing stream first
    _stop_rtsp_internal()

    _rtsp_running = True
    _rtsp_url_active = rtsp_url
    _rtsp_camera_id = camera_id
    _rtsp_thread = threading.Thread(
        target=_rtsp_worker,
        args=(rtsp_url, camera_id, camera_name),
        daemon=True
    )
    _rtsp_thread.start()
    return jsonify({"message": "RTSP stream started", "camera_id": camera_id}), 200


@cameras_bp.route('/rtsp/stop', methods=['POST'])
def rtsp_stop():
    """Stop RTSP background stream"""
    _stop_rtsp_internal()
    global _rtsp_running
    _rtsp_running = False
    return jsonify({"message": "RTSP stream stopped"}), 200


@cameras_bp.route('/rtsp/status', methods=['GET'])
def rtsp_status():
    """Get RTSP stream status"""
    return jsonify({
        "active": _rtsp_running,
        "url": _rtsp_url_active,
        "camera_id": _rtsp_camera_id,
    }), 200
