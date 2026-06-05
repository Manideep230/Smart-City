"""
PodsControl — MongoDB Data Models
Pod, Customer Session, Face Verification, Audit Log
"""
from datetime import datetime
from bson import ObjectId

POD_STATES = [
    "available",
    "reserved",
    "occupied",
    "verification_pending",
    "opening",
    "released",
    "maintenance"
]

SESSION_STATES = [
    "active",
    "retrieval_pending",
    "completed",
    "expired",
    "cancelled"
]


# ═══════════════════════════════════════════════════════════════
#  POD HELPERS
# ═══════════════════════════════════════════════════════════════

def create_pod(db, maintainer_id, pod_number, zone="A"):
    """Create a new pod entry"""
    pod = {
        "maintainer_id": maintainer_id,
        "pod_number": pod_number,
        "zone": zone,
        "status": "available",
        "current_session_id": None,
        "created_at": datetime.utcnow(),
        "updated_at": datetime.utcnow(),
        "metadata": {
            "size": "medium",
            "floor": 1,
            "hardware_id": None,
            "is_smart_lock": False
        }
    }
    result = db.pods.insert_one(pod)
    pod["_id"] = result.inserted_id
    return pod


def get_pods_by_maintainer(db, maintainer_id):
    """Fetch all pods for a maintainer"""
    pods = list(db.pods.find({"maintainer_id": str(maintainer_id)}))
    return [serialize_pod(p) for p in pods]


def get_all_pods(db):
    """Fetch every pod in the system"""
    pods = list(db.pods.find({}))
    return [serialize_pod(p) for p in pods]


def get_pod_by_id(db, pod_id):
    """Fetch a single pod by ID"""
    try:
        return db.pods.find_one({"_id": ObjectId(pod_id)})
    except Exception:
        return None


def update_pod_status(db, pod_id, status, session_id=None):
    """Update pod status atomically"""
    update = {
        "status": status,
        "updated_at": datetime.utcnow()
    }
    if session_id is not None:
        update["current_session_id"] = session_id
    db.pods.update_one({"_id": ObjectId(pod_id)}, {"$set": update})


def find_available_pod(db, maintainer_id):
    """Find the first available pod for this maintainer"""
    pod = db.pods.find_one({
        "maintainer_id": str(maintainer_id),
        "status": "available"
    }, sort=[("pod_number", 1)])
    return pod


def get_pod_stats(db, maintainer_id=None):
    """Get aggregated pod statistics"""
    query = {}
    if maintainer_id:
        query["maintainer_id"] = str(maintainer_id)

    pipeline = [
        {"$match": query},
        {"$group": {
            "_id": "$status",
            "count": {"$sum": 1}
        }}
    ]
    results = list(db.pods.aggregate(pipeline))
    stats = {r["_id"]: r["count"] for r in results}
    total = sum(stats.values())
    return {
        "total": total,
        "available": stats.get("available", 0),
        "occupied": stats.get("occupied", 0),
        "reserved": stats.get("reserved", 0),
        "verification_pending": stats.get("verification_pending", 0),
        "maintenance": stats.get("maintenance", 0),
        "opening": stats.get("opening", 0),
        "released": stats.get("released", 0),
    }


def serialize_pod(pod):
    """Serialize pod for JSON response"""
    if pod is None:
        return None
    return {
        "id": str(pod["_id"]),
        "maintainer_id": pod.get("maintainer_id", ""),
        "locker_number": pod.get("pod_number"),  # Mapped to locker_number for frontend compatibility
        "zone": pod.get("zone", "A"),
        "status": pod.get("status", "available"),
        "current_session_id": pod.get("current_session_id"),
        "metadata": pod.get("metadata", {}),
        "created_at": _dt(pod.get("created_at")),
        "updated_at": _dt(pod.get("updated_at")),
    }


# ═══════════════════════════════════════════════════════════════
#  CUSTOMER SESSION HELPERS
# ═══════════════════════════════════════════════════════════════

def create_customer_session(db, customer_name, mobile, item_description,
                             pod_id, pod_number, maintainer_id,
                             identity_proof=None):
    """Create a new customer pod session"""
    session_id = _generate_session_id()
    session = {
        "session_id": session_id,
        "customer_name": customer_name,
        "mobile": mobile,
        "identity_proof": identity_proof or "",
        "item_description": item_description,
        "pod_id": str(pod_id),
        "pod_number": pod_number,
        "maintainer_id": str(maintainer_id),
        "status": "active",
        "face_enrolled": False,
        "face_encoding_count": 0,
        "check_in_at": datetime.utcnow(),
        "check_out_at": None,
        "expires_at": None,
        "created_at": datetime.utcnow(),
        "updated_at": datetime.utcnow(),
        "verification_attempts": 0,
        "last_verification_at": None,
        "last_verification_confidence": None,
        "retrieval_approved_by": None,
        "retrieval_notes": "",
    }
    result = db.pod_sessions.insert_one(session)
    session["_id"] = result.inserted_id
    return session


def get_session_by_id(db, session_db_id):
    """Find session by MongoDB _id"""
    try:
        return db.pod_sessions.find_one({"_id": ObjectId(session_db_id)})
    except Exception:
        return None


def get_session_by_session_id(db, session_id):
    """Find session by human-readable session_id"""
    return db.pod_sessions.find_one({"session_id": session_id})


def get_active_session_for_pod(db, pod_id):
    """Get the active session currently holding this pod"""
    return db.pod_sessions.find_one({
        "pod_id": str(pod_id),
        "status": "active"
    })


def get_sessions_by_maintainer(db, maintainer_id, status=None, limit=50):
    """Get sessions managed by this maintainer"""
    query = {"maintainer_id": str(maintainer_id)}
    if status:
        query["status"] = status
    sessions = list(db.pod_sessions.find(query).sort("created_at", -1).limit(limit))
    return [serialize_session(s) for s in sessions]


def get_all_sessions(db, status=None, limit=100):
    """Admin: get all sessions"""
    query = {}
    if status:
        query["status"] = status
    sessions = list(db.pod_sessions.find(query).sort("created_at", -1).limit(limit))
    return [serialize_session(s) for s in sessions]


def update_session_face_enrolled(db, session_db_id, encoding_count):
    """Mark session as face-enrolled"""
    db.pod_sessions.update_one(
        {"_id": ObjectId(session_db_id)},
        {"$set": {
            "face_enrolled": True,
            "face_encoding_count": encoding_count,
            "updated_at": datetime.utcnow()
        }}
    )


def update_session_verification(db, session_db_id, confidence):
    """Record a verification attempt"""
    db.pod_sessions.update_one(
        {"_id": ObjectId(session_db_id)},
        {
            "$set": {
                "status": "retrieval_pending",
                "last_verification_at": datetime.utcnow(),
                "last_verification_confidence": confidence,
                "updated_at": datetime.utcnow()
            },
            "$inc": {"verification_attempts": 1}
        }
    )


def complete_session(db, session_db_id, approved_by=None, notes=""):
    """Complete a session"""
    db.pod_sessions.update_one(
        {"_id": ObjectId(session_db_id)},
        {"$set": {
            "status": "completed",
            "check_out_at": datetime.utcnow(),
            "retrieval_approved_by": approved_by,
            "retrieval_notes": notes,
            "updated_at": datetime.utcnow()
        }}
    )


def cancel_session(db, session_db_id, reason=""):
    """Cancel a session"""
    db.pod_sessions.update_one(
        {"_id": ObjectId(session_db_id)},
        {"$set": {
            "status": "cancelled",
            "check_out_at": datetime.utcnow(),
            "retrieval_notes": reason,
            "updated_at": datetime.utcnow()
        }}
    )


def get_session_stats(db, maintainer_id=None):
    """Aggregated stats for dashboard"""
    query = {}
    if maintainer_id:
        query["maintainer_id"] = str(maintainer_id)

    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)

    total = db.pod_sessions.count_documents(query)
    active = db.pod_sessions.count_documents({**query, "status": "active"})
    retrieval_pending = db.pod_sessions.count_documents({**query, "status": "retrieval_pending"})
    completed_today = db.pod_sessions.count_documents({
        **query,
        "status": "completed",
        "check_out_at": {"$gte": today_start}
    })
    check_ins_today = db.pod_sessions.count_documents({
        **query,
        "check_in_at": {"$gte": today_start}
    })

    return {
        "total": total,
        "active": active,
        "retrieval_pending": retrieval_pending,
        "completed_today": completed_today,
        "check_ins_today": check_ins_today
    }


def serialize_session(session):
    """Serialize session for JSON response"""
    if session is None:
        return None
    return {
        "id": str(session["_id"]),
        "session_id": session.get("session_id", ""),
        "customer_name": session.get("customer_name", ""),
        "mobile": session.get("mobile", ""),
        "identity_proof": session.get("identity_proof", ""),
        "item_description": session.get("item_description", ""),
        "locker_id": session.get("pod_id", ""),  # Mapped to locker_id for frontend
        "locker_number": session.get("pod_number"),  # Mapped to locker_number for frontend
        "maintainer_id": session.get("maintainer_id", ""),
        "status": session.get("status", ""),
        "face_enrolled": session.get("face_enrolled", False),
        "face_encoding_count": session.get("face_encoding_count", 0),
        "check_in_at": _dt(session.get("check_in_at")),
        "check_out_at": _dt(session.get("check_out_at")),
        "created_at": _dt(session.get("created_at")),
        "verification_attempts": session.get("verification_attempts", 0),
        "last_verification_at": _dt(session.get("last_verification_at")),
        "last_verification_confidence": session.get("last_verification_confidence"),
        "retrieval_approved_by": session.get("retrieval_approved_by"),
        "retrieval_notes": session.get("retrieval_notes", ""),
    }


# ═══════════════════════════════════════════════════════════════
#  AUDIT LOG HELPERS
# ═══════════════════════════════════════════════════════════════

def create_audit_log(db, action, actor_id, actor_name, session_id=None,
                      pod_id=None, pod_number=None, details=None):
    """Append audit log entry"""
    entry = {
        "action": action,
        "actor_id": str(actor_id) if actor_id else None,
        "actor_name": actor_name,
        "session_id": session_id,
        "pod_id": str(pod_id) if pod_id else None,
        "pod_number": pod_number,
        "details": details or {},
        "timestamp": datetime.utcnow()
    }
    db.pod_audit_log.insert_one(entry)


def get_audit_log(db, session_id=None, pod_id=None, limit=200):
    """Fetch audit log entries"""
    query = {}
    if session_id:
        query["session_id"] = session_id
    if pod_id:
        query["pod_id"] = str(pod_id)
    entries = list(db.pod_audit_log.find(query).sort("timestamp", -1).limit(limit))
    return [_serialize_audit(e) for e in entries]


def get_recent_activity(db, limit=20):
    """Get latest audit entries for the activity feed"""
    entries = list(db.pod_audit_log.find({}).sort("timestamp", -1).limit(limit))
    return [_serialize_audit(e) for e in entries]


def _serialize_audit(entry):
    if entry is None:
        return None
    return {
        "id": str(entry["_id"]),
        "action": entry.get("action", ""),
        "actor_id": entry.get("actor_id"),
        "actor_name": entry.get("actor_name", ""),
        "session_id": entry.get("session_id"),
        "locker_id": entry.get("pod_id"),  # Mapped for frontend compatibility
        "locker_number": entry.get("pod_number"),  # Mapped for frontend compatibility
        "details": entry.get("details", {}),
        "timestamp": _dt(entry.get("timestamp")),
    }


# ═══════════════════════════════════════════════════════════════
#  FACE BIOMETRIC STORE
# ═══════════════════════════════════════════════════════════════

def store_face_encodings(db, session_db_id, encodings_list):
    """Store serialized face encodings for a session"""
    serializable = [
        enc.tolist() if hasattr(enc, 'tolist') else enc
        for enc in encodings_list
    ]
    db.pod_face_encodings.update_one(
        {"session_db_id": str(session_db_id)},
        {"$set": {
            "session_db_id": str(session_db_id),
            "encodings": serializable,
            "count": len(serializable),
            "created_at": datetime.utcnow()
        }},
        upsert=True
    )


def get_face_encodings(db, session_db_id):
    """Retrieve face encodings for a session"""
    import numpy as np
    doc = db.pod_face_encodings.find_one({"session_db_id": str(session_db_id)})
    if not doc:
        return []
    return [np.array(enc) for enc in doc.get("encodings", [])]


def delete_face_encodings(db, session_db_id):
    """Remove face encodings after session completion"""
    db.pod_face_encodings.delete_one({"session_db_id": str(session_db_id)})


# ═══════════════════════════════════════════════════════════════
#  UTILITIES
# ═══════════════════════════════════════════════════════════════

def _dt(val):
    if isinstance(val, datetime):
        return val.isoformat() + "Z"
    return str(val) if val else None


def _generate_session_id():
    import random, string
    prefix = "POD"
    suffix = ''.join(random.choices(string.ascii_uppercase + string.digits, k=6))
    ts = datetime.utcnow().strftime("%m%d")
    return f"{prefix}-{ts}-{suffix}"


def ensure_pod_indexes(db):
    """Create MongoDB indexes for pods collections"""
    db.pods.create_index("maintainer_id")
    db.pods.create_index("status")
    db.pods.create_index([("maintainer_id", 1), ("pod_number", 1)], unique=True)
    db.pod_sessions.create_index("session_id", unique=True)
    db.pod_sessions.create_index("pod_id")
    db.pod_sessions.create_index("maintainer_id")
    db.pod_sessions.create_index("status")
    db.pod_sessions.create_index("check_in_at")
    db.pod_face_encodings.create_index("session_db_id", unique=True)
    db.pod_audit_log.create_index("timestamp")
    db.pod_audit_log.create_index("session_id")
    print("[OK] Pods Control indexes verified")
