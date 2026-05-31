"""
Criminal model helpers for MongoDB
"""
from datetime import datetime
from bson import ObjectId
import numpy as np


def create_criminal(db, data, registered_by):
    """Create a new criminal record"""
    criminal = {
        "name": data.get("name", ""),
        "crimes": data.get("crimes", []),
        "contact_details": data.get("contact_details", {}),
        "date_of_entry": data.get("date_of_entry", datetime.utcnow().strftime("%Y-%m-%d")),
        "date_of_exit": data.get("date_of_exit", "Unknown"),
        "status": data.get("status", "in_jail"),
        "main_photo": data.get("main_photo", ""),
        "face_encodings": [],
        "captured_face_images": [],
        "additional_details": data.get("additional_details", {}),
        "registered_by": registered_by,
        "created_at": datetime.utcnow()
    }
    result = db.criminals.insert_one(criminal)
    criminal["_id"] = result.inserted_id
    return criminal


def get_criminal_by_id(db, criminal_id):
    """Get criminal by ID"""
    return db.criminals.find_one({"_id": ObjectId(criminal_id)})

def delete_criminal(db, criminal_id):
    """Permanently delete a criminal and associated records"""
    c_id = ObjectId(criminal_id)
    db.criminals.delete_one({"_id": c_id})
    db.status_history.delete_many({"criminal_id": c_id})
    db.sightings.delete_many({"criminal_id": c_id})
    return True

def get_all_criminals(db, filters=None, skip=0, limit=20):
    """Get all criminals with optional filters and pagination"""
    query = {}
    if filters:
        if filters.get("status"):
            query["status"] = filters["status"]
        if filters.get("crime"):
            query["crimes"] = {"$in": [filters["crime"]]}
        if filters.get("date_from") or filters.get("date_to"):
            date_q = {}
            if filters.get("date_from"):
                date_q["$gte"] = filters["date_from"]
            if filters.get("date_to"):
                date_q["$lte"] = filters["date_to"]
            query["date_of_entry"] = date_q
        if filters.get("search"):
            query["name"] = {"$regex": filters["search"], "$options": "i"}
    
    criminals = list(db.criminals.find(query).sort("created_at", -1).skip(skip).limit(limit))
    return [serialize_criminal(c, summary=True) for c in criminals]


def search_criminals(db, search_term):
    """Search criminals by name or ID"""
    results = []
    # Try by ID
    try:
        c = db.criminals.find_one({"_id": ObjectId(search_term)})
        if c:
            results.append(serialize_criminal(c, summary=True))
            return results
    except Exception:
        pass
    # Search by name
    criminals = list(db.criminals.find(
        {"name": {"$regex": search_term, "$options": "i"}}
    ).limit(20))
    return [serialize_criminal(c, summary=True) for c in criminals]


def update_criminal_face_data(db, criminal_id, encodings, images):
    """Update criminal's face encodings and captured images"""
    encoding_lists = [enc.tolist() if isinstance(enc, np.ndarray) else enc for enc in encodings]
    db.criminals.update_one(
        {"_id": ObjectId(criminal_id)},
        {"$set": {
            "face_encodings": encoding_lists,
            "captured_face_images": images
        }}
    )


def update_criminal_status(db, criminal_id, status, date, notes, updated_by):
    """Update criminal status and log to history"""
    db.criminals.update_one(
        {"_id": ObjectId(criminal_id)},
        {"$set": {"status": status}}
    )
    # Log to status_history
    history = {
        "criminal_id": ObjectId(criminal_id),
        "status": status,
        "date": date,
        "notes": notes,
        "updated_by": updated_by,
        "updated_at": datetime.utcnow()
    }
    db.status_history.insert_one(history)
    return history


def get_status_history(db, criminal_id):
    """Get status history for a criminal"""
    history = list(db.status_history.find(
        {"criminal_id": ObjectId(criminal_id)}
    ).sort("updated_at", -1))
    return [serialize_status_history(h) for h in history]


def get_criminal_stats(db, user_id=None):
    """Get criminal statistics efficiently using aggregation"""
    pipeline = [
        {
            "$facet": {
                "countsByStatus": [
                    {"$group": {"_id": "$status", "count": {"$sum": 1}}}
                ],
                "total": [
                    {"$count": "count"}
                ],
                "registered_by_me": [
                    {"$match": {"registered_by": user_id}},
                    {"$count": "count"}
                ] if user_id else []
            }
        }
    ]
    
    try:
        results = list(db.criminals.aggregate(pipeline))
        if not results:
            return {"total": 0, "in_jail": 0, "released": 0, "bail": 0, "escaped": 0}
            
        res = results[0]
        status_counts = {item["_id"]: item["count"] for item in res["countsByStatus"]}
        
        stats = {
            "total": res["total"][0]["count"] if res["total"] else 0,
            "in_jail": status_counts.get("in_jail", 0),
            "released": status_counts.get("released", 0),
            "bail": status_counts.get("bail", 0),
            "escaped": status_counts.get("escaped", 0)
        }
        
        if user_id:
            stats["registered_by_me"] = res["registered_by_me"][0]["count"] if res["registered_by_me"] else 0
            
        return stats
    except Exception as e:
        print(f"[ERROR] Failed to get criminal stats: {e}")
        # Fallback to simple counts if aggregation fails
        return {
            "total": db.criminals.count_documents({}),
            "in_jail": db.criminals.count_documents({"status": "in_jail"}),
            "released": db.criminals.count_documents({"status": "released"}),
            "bail": db.criminals.count_documents({"status": "bail"}),
            "escaped": db.criminals.count_documents({"status": "escaped"})
        }


def get_all_encodings(db):
    """Get all face encodings for matching"""
    criminals = db.criminals.find(
        {"face_encodings": {"$exists": True, "$ne": []}},
        {"name": 1, "crimes": 1, "status": 1, "main_photo": 1, "face_encodings": 1}
    )
    result = []
    for c in criminals:
        encodings = [np.array(e) for e in c.get("face_encodings", [])]
        if encodings:
            result.append({
                "id": str(c["_id"]),
                "name": c["name"],
                "crimes": c.get("crimes", []),
                "status": c.get("status", ""),
                "main_photo": c.get("main_photo", ""),
                "encodings": encodings
            })
    return result


def serialize_criminal(criminal, summary=False):
    """Serialize criminal for JSON response"""
    if criminal is None:
        return None
    data = {
        "id": str(criminal["_id"]),
        "name": criminal.get("name", ""),
        "crimes": criminal.get("crimes", []),
        "status": criminal.get("status", ""),
        "date_of_entry": criminal.get("date_of_entry", ""),
        "date_of_exit": criminal.get("date_of_exit", "Unknown"),
        "registered_by": str(criminal.get("registered_by", "")),
        "created_at": (criminal["created_at"].isoformat() + "Z") if isinstance(criminal.get("created_at"), datetime) else str(criminal.get("created_at", ""))
    }
    if not summary:
        data["main_photo"] = criminal.get("main_photo", "")
        data["contact_details"] = criminal.get("contact_details", {})
        data["additional_details"] = criminal.get("additional_details", {})
        data["captured_face_images"] = criminal.get("captured_face_images", [])
        data["encoding_count"] = len(criminal.get("face_encodings", []))
    return data


def serialize_status_history(h):
    """Serialize status history entry"""
    return {
        "id": str(h["_id"]),
        "criminal_id": str(h["criminal_id"]),
        "status": h.get("status", ""),
        "date": h.get("date", ""),
        "notes": h.get("notes", ""),
        "updated_by": str(h.get("updated_by", "")),
        "updated_at": (h["updated_at"].isoformat() + "Z") if isinstance(h.get("updated_at"), datetime) else str(h.get("updated_at", ""))
    }
