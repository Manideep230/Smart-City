"""
Status history model helpers for MongoDB
"""
from datetime import datetime
from bson import ObjectId


def get_history_for_criminal(db, criminal_id):
    """Get all status history entries for a criminal"""
    entries = list(db.status_history.find(
        {"criminal_id": ObjectId(criminal_id)}
    ).sort("updated_at", -1))
    return [serialize_entry(e) for e in entries]


def serialize_entry(entry):
    """Serialize status history entry"""
    return {
        "id": str(entry["_id"]),
        "criminal_id": str(entry["criminal_id"]),
        "status": entry.get("status", ""),
        "date": entry.get("date", ""),
        "notes": entry.get("notes", ""),
        "updated_by": str(entry.get("updated_by", "")),
        "updated_at": (entry["updated_at"].isoformat() + "Z") if isinstance(entry.get("updated_at"), datetime) else str(entry.get("updated_at", ""))
    }
