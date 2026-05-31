"""
Sightings Routes
"""
from flask import Blueprint, request, jsonify

sightings_bp = Blueprint('sightings', __name__)

db = None


def init_sightings(database):
    global db
    db = database


@sightings_bp.route('/', methods=['GET'])
def get_sightings():
    """Get all sightings with optional filters"""
    from models.sighting import get_sightings as fetch_sightings
    
    filters = {
        "criminal_id": request.args.get("criminal_id"),
        "camera_id": request.args.get("camera_id"),
        "date_from": request.args.get("date_from"),
        "date_to": request.args.get("date_to")
    }
    filters = {k: v for k, v in filters.items() if v}
    
    limit = int(request.args.get("limit", 100))
    sightings = fetch_sightings(db, filters if filters else None, limit)
    return jsonify(sightings), 200


@sightings_bp.route('/<sighting_id>', methods=['GET'])
def get_sighting(sighting_id):
    """Get single sighting detail"""
    from models.sighting import get_sighting_by_id
    
    sighting = get_sighting_by_id(db, sighting_id)
    if not sighting:
        return jsonify({"error": "Sighting not found"}), 404
    
    return jsonify(sighting), 200


@sightings_bp.route('/stats', methods=['GET'])
def sighting_stats():
    """Get sighting statistics"""
    from models.sighting import get_sighting_stats
    return jsonify(get_sighting_stats(db)), 200


@sightings_bp.route('/recent', methods=['GET'])
def recent_sightings():
    """Get most recent sightings"""
    from models.sighting import get_recent_sightings
    limit = int(request.args.get("limit", 10))
    return jsonify(get_recent_sightings(db, limit)), 200
