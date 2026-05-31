from flask import Blueprint, jsonify, request
from functools import wraps
import jwt
from bson import ObjectId

settings_bp = Blueprint('settings', __name__)
db = None
config = None

def init_settings(database, app_config):
    global db, config
    db = database
    config = app_config

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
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

@settings_bp.route('/', methods=['GET'])
@admin_required
def get_current_settings(current_user):
    from models.settings import get_settings
    settings = get_settings(db)
    return jsonify(settings), 200

@settings_bp.route('/config', methods=['PUT'])
@admin_required
def update_config(current_user):
    data = request.json
    from models.settings import update_settings
    settings = update_settings(db, data)
    return jsonify(settings), 200
