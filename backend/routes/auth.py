"""
Authentication Routes
"""
from flask import Blueprint, request, jsonify
from functools import wraps
import jwt
import datetime
from bson import ObjectId

auth_bp = Blueprint('auth', __name__)

# Will be set in app.py
db = None
config = None


def init_auth(database, app_config):
    global db, config
    db = database
    config = app_config


def token_required(f):
    """JWT token required decorator"""
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ')[1]
        
        if not token:
            return jsonify({"error": "Token is missing"}), 401
        
        try:
            data = jwt.decode(token, config.JWT_SECRET_KEY, algorithms=["HS256"])
            from models.user import find_user_by_id
            current_user = find_user_by_id(db, data['user_id'])
            if not current_user:
                return jsonify({"error": "User not found"}), 401
            if not current_user.get("is_active", True):
                return jsonify({"error": "Account is deactivated"}), 403
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Token has expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"error": "Invalid token"}), 401
        
        return f(current_user, *args, **kwargs)
    return decorated


def admin_required(f):
    """Admin role required decorator"""
    @wraps(f)
    @token_required
    def decorated(current_user, *args, **kwargs):
        if current_user.get("role") != "admin":
            return jsonify({"error": "Admin access required"}), 403
        return f(current_user, *args, **kwargs)
    return decorated


def generate_token(user_id, role):
    """Generate JWT token"""
    payload = {
        'user_id': str(user_id),
        'role': role,
        'exp': datetime.datetime.utcnow() + datetime.timedelta(seconds=config.JWT_ACCESS_TOKEN_EXPIRES)
    }
    return jwt.encode(payload, config.JWT_SECRET_KEY, algorithm="HS256")


@auth_bp.route('/login', methods=['POST'])
def login():
    """Login with email and password"""
    data = request.get_json()
    if not data or not data.get('email') or not data.get('password'):
        return jsonify({"error": "Email and password are required"}), 400
    
    from models.user import find_user_by_email, verify_password, serialize_user
    
    user = find_user_by_email(db, data['email'])
    if not user:
        return jsonify({"error": "Invalid email or password"}), 401
    
    if not verify_password(data['password'], user['password']):
        return jsonify({"error": "Invalid email or password"}), 401
    
    if not user.get("is_active", True):
        return jsonify({"error": "Account is deactivated"}), 403
    
    token = generate_token(user['_id'], user['role'])
    
    return jsonify({
        "token": token,
        "user": serialize_user(user)
    }), 200


@auth_bp.route('/me', methods=['GET'])
@token_required
def get_me(current_user):
    """Get current user info"""
    from models.user import serialize_user
    return jsonify(serialize_user(current_user)), 200


@auth_bp.route('/register', methods=['POST'])
@admin_required
def register_user(current_user):
    """Admin: Register a new policeman"""
    data = request.get_json()
    
    required = ['name', 'email', 'password']
    for field in required:
        if not data.get(field):
            return jsonify({"error": f"{field} is required"}), 400
    
    from models.user import find_user_by_email, create_user, serialize_user
    
    if find_user_by_email(db, data['email']):
        return jsonify({"error": "Email already exists"}), 400
    
    role = data.get('role', 'policeman')
    if role not in ['admin', 'policeman', 'cloak_maintainer', 'pod_maintainer']:
        return jsonify({"error": "Invalid role"}), 400
    
    user = create_user(
        db,
        name=data['name'],
        email=data['email'],
        password=data['password'],
        role=role,
        phone=data.get('phone', ''),
        created_by=str(current_user['_id'])
    )
    
    return jsonify({"message": "User created", "user": serialize_user(user)}), 201


@auth_bp.route('/users', methods=['GET'])
@admin_required
def get_users(current_user):
    """Admin: Get all users"""
    from models.user import get_all_users
    role = request.args.get('role')
    users = get_all_users(db, role=role)
    return jsonify(users), 200


@auth_bp.route('/users/<user_id>', methods=['PUT'])
@admin_required
def update_user(current_user, user_id):
    """Admin: Update user (activate/deactivate)"""
    data = request.get_json()
    
    from models.user import update_user_status, find_user_by_id, serialize_user
    
    if 'is_active' in data:
        update_user_status(db, user_id, data['is_active'])
    
    user = find_user_by_id(db, user_id)
    return jsonify(serialize_user(user)), 200
