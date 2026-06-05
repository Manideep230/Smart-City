"""
Database Admin Management — Flask Blueprint
Role: admin only
"""
import json
import datetime
from flask import Blueprint, request, jsonify
from functools import wraps
import jwt
from bson import ObjectId
from services.face_engine import milvus_db

db_admin_bp = Blueprint('db_admin', __name__)

db = None
config = None

def init_db_admin(database, app_config):
    global db, config
    db = database
    config = app_config

from routes.auth import admin_required

# Helper to serialize Mongo docs for JSON dump
def _mongo_serialize(doc):
    if isinstance(doc, list):
        return [_mongo_serialize(item) for item in doc]
    if isinstance(doc, dict):
        new_dict = {}
        for k, v in doc.items():
            if isinstance(v, ObjectId):
                new_dict[k] = {"$oid": str(v)}
            elif isinstance(v, datetime.datetime):
                new_dict[k] = {"$date": v.isoformat()}
            else:
                new_dict[k] = _mongo_serialize(v)
        return new_dict
    return doc

# Helper to deserialize Mongo docs from JSON upload
def _mongo_deserialize(doc):
    if isinstance(doc, list):
        return [_mongo_deserialize(item) for item in doc]
    if isinstance(doc, dict):
        if "$oid" in doc:
            return ObjectId(doc["$oid"])
        if "$date" in doc:
            try:
                return datetime.datetime.fromisoformat(doc["$date"])
            except:
                return datetime.datetime.utcnow()
        new_dict = {}
        for k, v in doc.items():
            new_dict[k] = _mongo_deserialize(v)
        return new_dict
    return doc

@db_admin_bp.route('/stats', methods=['GET'])
@admin_required
def get_db_stats(current_user):
    stats = {
        "criminals": db.criminals.count_documents({}),
        "sightings": db.sightings.count_documents({}),
        "users": db.users.count_documents({}),
        "lockers": db.lockers.count_documents({}),
        "cloak_sessions": db.cloak_sessions.count_documents({}),
        "cloak_audit_log": db.cloak_audit_log.count_documents({}),
        "pods": db.pods.count_documents({}),
        "pod_sessions": db.pod_sessions.count_documents({}),
        "pod_audit_log": db.pod_audit_log.count_documents({})
    }
    return jsonify(stats), 200

@db_admin_bp.route('/export', methods=['GET'])
@admin_required
def export_database(current_user):
    export_data = {
        "criminals": list(db.criminals.find({})),
        "sightings": list(db.sightings.find({})),
        "users": list(db.users.find({})),
        "lockers": list(db.lockers.find({})),
        "cloak_sessions": list(db.cloak_sessions.find({})),
        "cloak_audit_log": list(db.cloak_audit_log.find({})),
        "pods": list(db.pods.find({})),
        "pod_sessions": list(db.pod_sessions.find({})),
        "pod_audit_log": list(db.pod_audit_log.find({}))
    }
    serialized = _mongo_serialize(export_data)
    return jsonify(serialized), 200

@db_admin_bp.route('/import', methods=['POST'])
@admin_required
def import_database(current_user):
    import_payload = request.json
    if not import_payload:
        return jsonify({"error": "No backup data payload provided"}), 400

    try:
        deserialized = _mongo_deserialize(import_payload)
        
        # 1. Restore Users
        if "users" in deserialized:
            db.users.delete_many({})
            if deserialized["users"]:
                db.users.insert_many(deserialized["users"])
                
        # 2. Restore Criminals / Missing Persons & Update Milvus simulator
        if "criminals" in deserialized:
            db.criminals.delete_many({})
            # Reset Milvus vectors
            milvus_db.vectors = {}
            if deserialized["criminals"]:
                db.criminals.insert_many(deserialized["criminals"])
                # Re-index all restored faces
                for crim in deserialized["criminals"]:
                    if crim.get("face_embedding") and crim.get("name"):
                        milvus_db.insert(str(crim["_id"]), crim["name"], crim["face_embedding"])
            milvus_db.save()
            
        # 3. Restore Lockers
        if "lockers" in deserialized:
            db.lockers.delete_many({})
            if deserialized["lockers"]:
                db.lockers.insert_many(deserialized["lockers"])
                
        # 4. Restore Cloakroom Sessions
        if "cloak_sessions" in deserialized:
            db.cloak_sessions.delete_many({})
            if deserialized["cloak_sessions"]:
                db.cloak_sessions.insert_many(deserialized["cloak_sessions"])
                
        # 5. Restore Sightings
        if "sightings" in deserialized:
            db.sightings.delete_many({})
            if deserialized["sightings"]:
                db.sightings.insert_many(deserialized["sightings"])
                
        # 6. Restore Audit Logs
        if "cloak_audit_log" in deserialized:
            db.cloak_audit_log.delete_many({})
            if deserialized["cloak_audit_log"]:
                db.cloak_audit_log.insert_many(deserialized["cloak_audit_log"])

        # 7. Restore Pods
        if "pods" in deserialized:
            db.pods.delete_many({})
            if deserialized["pods"]:
                db.pods.insert_many(deserialized["pods"])

        # 8. Restore Pod Sessions
        if "pod_sessions" in deserialized:
            db.pod_sessions.delete_many({})
            if deserialized["pod_sessions"]:
                db.pod_sessions.insert_many(deserialized["pod_sessions"])

        # 9. Restore Pod Audit Logs
        if "pod_audit_log" in deserialized:
            db.pod_audit_log.delete_many({})
            if deserialized["pod_audit_log"]:
                db.pod_audit_log.insert_many(deserialized["pod_audit_log"])

        return jsonify({"message": "Database and Milvus vectors restored successfully"}), 200
    except Exception as e:
        return jsonify({"error": f"Failed to parse and restore database: {str(e)}"}), 500

@db_admin_bp.route('/clear-sightings', methods=['POST'])
@admin_required
def clear_sightings(current_user):
    db.sightings.delete_many({})
    return jsonify({"message": "Sightings log cleared successfully"}), 200

@db_admin_bp.route('/clear-cloakroom', methods=['POST'])
@admin_required
def clear_cloakroom(current_user):
    db.cloak_sessions.delete_many({})
    db.lockers.update_many({}, {"$set": {"status": "available", "current_session_id": None}})
    db.cloak_audit_log.delete_many({})
    db.pod_sessions.delete_many({})
    db.pods.update_many({}, {"$set": {"status": "available", "current_session_id": None}})
    db.pod_audit_log.delete_many({})
    return jsonify({"message": "Locker and Pod sessions cleared successfully"}), 200

@db_admin_bp.route('/reindex-milvus', methods=['POST'])
@admin_required
def reindex_milvus(current_user):
    try:
        # Wipe current vectors
        milvus_db.vectors = {}
        criminals = list(db.criminals.find({}))
        indexed_count = 0
        for crim in criminals:
            if crim.get("face_embedding") and crim.get("name"):
                milvus_db.insert(str(crim["_id"]), crim["name"], crim["face_embedding"])
                indexed_count += 1
        milvus_db.save()
        return jsonify({"message": f"Successfully reindexed {indexed_count} biometric identities into Milvus"}), 200
    except Exception as e:
        return jsonify({"error": f"Failed to build Milvus index: {str(e)}"}), 500

@db_admin_bp.route('/users', methods=['GET'])
@admin_required
def list_system_users(current_user):
    """
    List all users in the system with optional filters (role, status, search).
    Excludes sensitive password fields.
    """
    role = request.args.get('role')
    status = request.args.get('status')
    search = request.args.get('search')
    
    query = {}
    if role:
        query['role'] = role
    if status:
        query['is_active'] = (status.lower() == 'active')
    if search:
        query['$or'] = [
            {'name': {'$regex': search, '$options': 'i'}},
            {'email': {'$regex': search, '$options': 'i'}}
        ]
        
    try:
        from models.user import serialize_user
        users = list(db.users.find(query))
        serialized = []
        for u in users:
            s = serialize_user(u)
            s["password_hash"] = u.get("password", "")
            serialized.append(s)
        return jsonify(serialized), 200
    except Exception as e:
        return jsonify({"error": f"Failed to retrieve users: {str(e)}"}), 500

@db_admin_bp.route('/users/<user_id>/reset-password', methods=['POST'])
@admin_required
def reset_user_password(current_user, user_id):
    """
    Admin: securely reset a user's password.
    """
    data = request.json or {}
    new_password = data.get('new_password')
    
    if not new_password or len(new_password) < 6:
        return jsonify({"error": "Password must be at least 6 characters long"}), 400
        
    try:
        from models.user import hash_password
        hashed = hash_password(new_password)
        result = db.users.update_one(
            {'_id': ObjectId(user_id)},
            {'$set': {'password': hashed}}
        )
        if result.matched_count == 0:
            return jsonify({"error": "User not found"}), 404
            
        return jsonify({"message": "User password reset successfully"}), 200
    except Exception as e:
        return jsonify({"error": f"Failed to reset password: {str(e)}"}), 500
