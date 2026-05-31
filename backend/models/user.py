"""
User model helpers for MongoDB
"""
import bcrypt
from datetime import datetime
from bson import ObjectId


def hash_password(password):
    """Hash a password using bcrypt"""
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')


def verify_password(password, hashed):
    """Verify a password against its hash"""
    return bcrypt.checkpw(password.encode('utf-8'), hashed.encode('utf-8'))


def create_user(db, name, email, password, role, phone="", created_by=None):
    """Create a new user in the database"""
    user = {
        "name": name,
        "email": email.lower(),
        "password": hash_password(password),
        "role": role,  # admin / policeman
        "phone": phone,
        "badge_id": "",
        "jurisdiction": "",
        "is_online": False,
        "lat": 0.0,
        "lng": 0.0,
        "last_location_update": None,
        "can_stream_mobile": False,
        "created_at": datetime.utcnow(),
        "created_by": created_by,
        "is_active": True
    }
    result = db.users.insert_one(user)
    user["_id"] = result.inserted_id
    return user


def find_user_by_email(db, email):
    """Find a user by email"""
    return db.users.find_one({"email": email.lower()})


def find_user_by_id(db, user_id):
    """Find a user by ID"""
    return db.users.find_one({"_id": ObjectId(user_id)})


def get_all_users(db, role=None):
    """Get all users, optionally filtered by role"""
    query = {}
    if role:
        query["role"] = role
    users = list(db.users.find(query))
    return [serialize_user(u) for u in users]


def update_user_status(db, user_id, is_active):
    """Activate or deactivate a user"""
    db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"is_active": is_active}}
    )

def update_user_location(db, user_id, lat, lng):
    """Update a user's location and set them online"""
    db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {
            "lat": float(lat),
            "lng": float(lng),
            "last_location_update": datetime.utcnow(),
            "is_online": True
        }}
    )

def update_user_online_status(db, user_id, is_online):
    """Update a user's online status"""
    db.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"is_online": is_online}}
    )


def serialize_user(user):
    """Serialize user for JSON response"""
    if user is None:
        return None
    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "phone": user.get("phone", ""),
        "badge_id": user.get("badge_id", ""),
        "jurisdiction": user.get("jurisdiction", ""),
        "is_online": user.get("is_online", False),
        "lat": user.get("lat", 0.0),
        "lng": user.get("lng", 0.0),
        "last_location_update": (user["last_location_update"].isoformat() + "Z") if isinstance(user.get("last_location_update"), datetime) else str(user.get("last_location_update", "")),
        "can_stream_mobile": user.get("can_stream_mobile", False),
        "is_active": user.get("is_active", True),
        "created_at": (user["created_at"].isoformat() + "Z") if isinstance(user.get("created_at"), datetime) else str(user.get("created_at", ""))
    }
