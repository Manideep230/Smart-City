"""
Criminal Routes
"""
from flask import Blueprint, request, jsonify
from bson import ObjectId
import json

criminals_bp = Blueprint('criminals', __name__)

db = None
face_engine_instance = None


def init_criminals(database, face_eng):
    global db, face_engine_instance
    db = database
    face_engine_instance = face_eng


@criminals_bp.route('/', methods=['GET'])
def get_criminals():
    """Get all criminals with optional filters"""
    from routes.auth import token_required
    
    # Manual token check
    token = None
    if 'Authorization' in request.headers:
        auth_header = request.headers['Authorization']
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
    
    if not token:
        return jsonify({"error": "Token required"}), 401
    
    import jwt as pyjwt
    from config import Config
    try:
        data = pyjwt.decode(token, Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
    
    from models.criminal import get_all_criminals
    
    skip = int(request.args.get("skip", 0))
    limit = int(request.args.get("limit", 20))
    
    filters = {
        "status": request.args.get("status"),
        "crime": request.args.get("crime"),
        "date_from": request.args.get("date_from"),
        "date_to": request.args.get("date_to"),
        "search": request.args.get("search"),
        "is_missing_person": request.args.get("is_missing_person")
    }
    filters = {k: v for k, v in filters.items() if v is not None and v != ''}
    
    if "is_missing_person" in filters:
        filters["is_missing_person"] = filters["is_missing_person"].lower() == "true"
    
    criminals = get_all_criminals(db, filters if filters else None, skip=skip, limit=limit)
    return jsonify(criminals), 200


@criminals_bp.route('/<criminal_id>', methods=['GET', 'POST'])
def get_criminal(criminal_id):
    """GET: return profile. POST with X-Action: delete = delete the criminal."""
    if request.method == 'POST':
        token = request.headers.get('Authorization', '')
        if not token.startswith('Bearer '):
            return jsonify({'error': 'Token required'}), 401
        import jwt as pyjwt
        from config import Config
        try:
            pyjwt.decode(token.split(' ')[1], Config.JWT_SECRET_KEY, algorithms=['HS256'])
        except Exception:
            return jsonify({'error': 'Invalid token'}), 401
        from models.criminal import delete_criminal
        delete_criminal(db, criminal_id)
        return jsonify({'message': 'Criminal deleted'}), 200

    from models.criminal import get_criminal_by_id, serialize_criminal, get_status_history
    from models.sighting import get_sightings
    criminal = get_criminal_by_id(db, criminal_id)
    if not criminal:
        return jsonify({'error': 'Criminal not found'}), 404
    data = serialize_criminal(criminal, summary=False)
    data['status_history'] = get_status_history(db, criminal_id)
    data['sightings'] = get_sightings(db, {'criminal_id': criminal_id}, limit=20)
    return jsonify(data), 200


@criminals_bp.route('/remove/<criminal_id>', methods=['POST'])
def delete_criminal_endpoint(criminal_id):
    """Permanently delete a criminal record"""
    token = request.headers.get('Authorization')
    if not token or not token.startswith('Bearer '):
        return jsonify({"error": "Token required"}), 401
    
    import jwt as pyjwt
    from config import Config
    try:
        pyjwt.decode(token.split(' ')[1], Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
        
    from models.criminal import delete_criminal
    delete_criminal(db, criminal_id)
    return jsonify({"message": "Criminal deleted"}), 200


@criminals_bp.route('/', methods=['POST'])
def create_criminal():
    """Register a new criminal"""
    token = None
    if 'Authorization' in request.headers:
        auth_header = request.headers['Authorization']
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
    
    if not token:
        return jsonify({"error": "Token required"}), 401
    
    import jwt as pyjwt
    from config import Config
    try:
        token_data = pyjwt.decode(token, Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
    
    data = request.get_json()
    if not data or not data.get("name"):
        return jsonify({"error": "Name is required"}), 400
        
    main_photo = data.get("main_photo", "")
    if main_photo:
        try:
            import base64
            import numpy as np
            import cv2
            from services.face_engine import detect_face, extract_face_embedding
            
            b64_data = main_photo
            if ',' in b64_data:
                b64_data = b64_data.split(',')[1]
            img_data = base64.b64decode(b64_data)
            np_arr = np.frombuffer(img_data, np.uint8)
            frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
            
            if frame is not None:
                bbox = detect_face(frame)
                enc = extract_face_embedding(frame, bbox)
                if enc:
                    data["face_encodings"] = [enc]
                    
                    if bbox is not None:
                        x, y, w, h = bbox
                        cv2.rectangle(frame, (x, y), (x+w, y+h), (0, 255, 0), 2)
                    _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                    data["captured_face_images"] = [base64.b64encode(buffer).decode('utf-8')]
        except Exception as e:
            print("Error processing main_photo face encoding:", e)
    
    from models.criminal import create_criminal as db_create
    
    criminal = db_create(db, data, token_data['user_id'])
    
    return jsonify({
        "message": "Criminal registered",
        "id": str(criminal["_id"])
    }), 201


@criminals_bp.route('/<criminal_id>/capture-face', methods=['POST'])
def capture_face(criminal_id):
    """Start face capture for a criminal"""
    from models.criminal import get_criminal_by_id, update_criminal_face_data
    
    criminal = get_criminal_by_id(db, criminal_id)
    if not criminal:
        return jsonify({"error": "Criminal not found"}), 404
    
    data = request.get_json() or {}
    feed_url = data.get("feed_url", "0")
    
    from config import Config
    
    encodings, images, message = face_engine_instance.capture_face_encodings(
        feed_url=feed_url,
        frame_count=Config.FRAME_CAPTURE_COUNT,
        min_encodings=1
    )
    
    if len(encodings) >= 1:
        update_criminal_face_data(db, criminal_id, encodings, images)
        return jsonify({
            "success": True,
            "message": message,
            "encoding_count": len(encodings),
            "image_count": len(images)
        }), 200
    else:
        return jsonify({
            "success": False,
            "message": message,
            "encoding_count": len(encodings)
        }), 400


@criminals_bp.route('/<criminal_id>/status', methods=['PUT'])
def update_status(criminal_id):
    """Update criminal status"""
    token = None
    if 'Authorization' in request.headers:
        auth_header = request.headers['Authorization']
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
    
    if not token:
        return jsonify({"error": "Token required"}), 401
    
    import jwt as pyjwt
    from config import Config
    try:
        token_data = pyjwt.decode(token, Config.JWT_SECRET_KEY, algorithms=["HS256"])
    except:
        return jsonify({"error": "Invalid token"}), 401
    
    data = request.get_json()
    if not data or not data.get("status"):
        return jsonify({"error": "Status is required"}), 400
    
    valid_statuses = ["in_jail", "released", "bail", "escaped"]
    if data["status"] not in valid_statuses:
        return jsonify({"error": f"Invalid status. Must be one of: {valid_statuses}"}), 400
    
    from models.criminal import update_criminal_status
    
    history = update_criminal_status(
        db, criminal_id,
        status=data["status"],
        date=data.get("date", ""),
        notes=data.get("notes", ""),
        updated_by=token_data['user_id']
    )
    
    return jsonify({"message": "Status updated", "history_id": str(history["_id"])}), 200


@criminals_bp.route('/search', methods=['GET'])
def search():
    """Search criminals by name or ID"""
    q = request.args.get("q", "")
    if not q:
        return jsonify([]), 200
    
    from models.criminal import search_criminals
    results = search_criminals(db, q)
    return jsonify(results), 200


@criminals_bp.route('/stats', methods=['GET'])
def stats():
    """Get criminal statistics"""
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
    
    from models.criminal import get_criminal_stats
    return jsonify(get_criminal_stats(db, user_id)), 200



@criminals_bp.route('/<criminal_id>/process-frames', methods=['POST'])
def process_frames(criminal_id):
    """Process an array of base64 frames to extract face encodings"""
    from models.criminal import get_criminal_by_id, update_criminal_face_data
    from config import Config
    
    criminal = get_criminal_by_id(db, criminal_id)
    if not criminal:
        return jsonify({"error": "Criminal not found"}), 404
        
    data = request.get_json() or {}
    frames = data.get("frames", [])
    if not frames:
        return jsonify({"error": "No frames provided"}), 400
        
    encodings, images, message = face_engine_instance.process_base64_frames(
        frames=frames,
        min_encodings=1
    )
    
    # None means AI library is not installed — return a friendly 200 so user can skip
    if encodings is None:
        return jsonify({
            "success": False,
            "ai_unavailable": True,
            "message": message,
            "encoding_count": 0
        }), 200
    
    if len(encodings) >= 1:
        update_criminal_face_data(db, criminal_id, encodings, images)
        return jsonify({
            "success": True,
            "message": message,
            "encoding_count": len(encodings),
            "image_count": len(images)
        }), 200
    else:
        return jsonify({
            "success": False,
            "message": message,
            "encoding_count": len(encodings)
        }), 200
