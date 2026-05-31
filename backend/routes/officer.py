from flask import Blueprint, jsonify, request
from functools import wraps
import jwt
from bson import ObjectId
from datetime import datetime

officer_bp = Blueprint('officer', __name__)
db = None
config = None
socketio = None

def init_officer(database, app_config, socket):
    global db, config, socketio
    db = database
    config = app_config
    socketio = socket

def officer_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get('Authorization')
        if not token or not token.startswith('Bearer '):
            return jsonify({'error': 'Token is missing'}), 401
        try:
            data = jwt.decode(token.split(' ')[1], config.JWT_SECRET_KEY, algorithms=["HS256"])
            user = db.users.find_one({"_id": ObjectId(data["user_id"])})
            if not user or user.get('role') != 'policeman':
                return jsonify({'error': 'Officer access required'}), 403
            return f(user, *args, **kwargs)
        except:
            return jsonify({'error': 'Token is invalid'}), 401
    return decorated

@officer_bp.route('/location', methods=['POST'])
@officer_required
def update_location(current_user):
    data = request.json
    lat = data.get('lat')
    lng = data.get('lng')
    
    if lat is None or lng is None:
        return jsonify({"error": "Latitude and longitude required"}), 400
        
    from models.user import update_user_location
    update_user_location(db, current_user["_id"], lat, lng)
    
    return jsonify({"message": "Location updated successfully"}), 200

@officer_bp.route('/arrived', methods=['POST'])
@officer_required
def officer_arrived(current_user):
    data = request.json
    sighting_id = data.get('sighting_id')
    
    if not sighting_id:
        return jsonify({"error": "Sighting ID required"}), 400
        
    # Mark sighting as resolved
    result = db.sightings.update_one(
        {"_id": ObjectId(sighting_id)},
        {"$set": {
            "resolved": True,
            "resolved_by": str(current_user["_id"]),
            "resolved_at": datetime.utcnow()
        }}
    )
    
    if result.modified_count:
        # Notify admin dashboard
        if socketio:
            socketio.emit('sighting_resolved', {
                "sighting_id": sighting_id,
                "officer_name": current_user.get("name")
            })
        return jsonify({"message": "Marked as arrived and resolved"}), 200
        
    return jsonify({"error": "Sighting not found"}), 404

@officer_bp.route('/navigation/<token>', methods=['GET'])
def get_navigation(token):
    try:
        # Decode token without strictly enforcing expiration just for routing, or enforce it
        data = jwt.decode(token, config.JWT_SECRET_KEY, algorithms=["HS256"])
        sighting_id = data.get("sighting_id")
        officer_id = data.get("officer_id")
        
        from models.sighting import get_sighting_by_id
        sighting = get_sighting_by_id(db, sighting_id)
        
        if not sighting:
            return jsonify({"error": "Sighting not found"}), 404
            
        return jsonify({"sighting": sighting}), 200
    except Exception as e:
        return jsonify({"error": "Invalid or expired token", "details": str(e)}), 401
