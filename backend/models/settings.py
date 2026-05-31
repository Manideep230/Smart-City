"""
Settings model helpers for MongoDB
"""
from datetime import datetime

def get_settings(db):
    """Get system settings or return default"""
    settings = db.settings.find_one({})
    if not settings:
        settings = {
            "alert_radius_km": 5.0,
            "map_refresh_interval_sec": 15,
            "mobile_frame_rate_fps": 1,
            "created_at": datetime.utcnow(),
            "updated_at": datetime.utcnow()
        }
        db.settings.insert_one(settings)
        # Re-fetch to get the string id correctly if needed, but not required
        settings = db.settings.find_one({})
        
    settings["id"] = str(settings.pop("_id", ""))
    return settings

def update_settings(db, data):
    """Update system settings"""
    settings = get_settings(db) # Ensure it exists
    update = {"updated_at": datetime.utcnow()}
    
    for field in ["alert_radius_km", "map_refresh_interval_sec", "mobile_frame_rate_fps"]:
        if field in data:
            update[field] = float(data[field]) if "radius" in field else int(data[field])
            
    db.settings.update_one(
        {"_id": db.settings.find_one({})["_id"]},
        {"$set": update}
    )
    return get_settings(db)
