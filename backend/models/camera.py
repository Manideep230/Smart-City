"""
Camera model helpers for MongoDB
"""
from datetime import datetime
from bson import ObjectId


def create_camera(db, name, location, feed_url="0", added_by=None, lat=0.0, lng=0.0, zone_name="", is_mobile=False):
    """Create a new camera record"""
    camera = {
        "name": name,
        "location": location,
        "feed_url": feed_url,
        "added_by": added_by,
        "lat": lat,
        "lng": lng,
        "zone_name": zone_name,
        "is_mobile": is_mobile,
        "online_status": "offline" if is_mobile else "online",
        "is_active": True,
        "created_at": datetime.utcnow()
    }
    result = db.cameras.insert_one(camera)
    camera["_id"] = result.inserted_id
    return camera


def get_all_cameras(db):
    """Get all cameras"""
    cameras = list(db.cameras.find().sort("created_at", -1))
    return [serialize_camera(c) for c in cameras]


def get_camera_by_id(db, camera_id):
    """Get camera by ID"""
    return db.cameras.find_one({"_id": ObjectId(camera_id)})


def update_camera(db, camera_id, data):
    """Update camera details"""
    update = {}
    for field in ["name", "location", "feed_url", "is_active", "lat", "lng", "zone_name", "online_status"]:
        if field in data:
            update[field] = data[field]
    if update:
        db.cameras.update_one(
            {"_id": ObjectId(camera_id)},
            {"$set": update}
        )


def delete_camera(db, camera_id):
    """Delete a camera"""
    db.cameras.delete_one({"_id": ObjectId(camera_id)})


def get_feed_url(camera):
    """Get feed URL - returns int for webcam index, string for RTSP"""
    if camera is None:
        return 0
    feed_url = camera.get("feed_url", "0")
    try:
        return int(feed_url)
    except (ValueError, TypeError):
        return str(feed_url)


def ensure_default_camera(db):
    """Ensure a default webcam camera exists"""
    existing = db.cameras.find_one({"feed_url": "0"})
    if not existing:
        create_camera(db, "Default Webcam", "Local Machine", "0", None)


def serialize_camera(camera):
    """Serialize camera for JSON response"""
    if camera is None:
        return None
    return {
        "id": str(camera["_id"]),
        "name": camera.get("name", ""),
        "location": camera.get("location", ""),
        "feed_url": str(camera.get("feed_url", "0")),
        "lat": camera.get("lat", 0.0),
        "lng": camera.get("lng", 0.0),
        "zone_name": camera.get("zone_name", ""),
        "is_mobile": camera.get("is_mobile", False),
        "online_status": camera.get("online_status", "online"),
        "is_active": camera.get("is_active", True),
        "added_by": str(camera.get("added_by", "")),
        "created_at": (camera["created_at"].isoformat() + "Z") if isinstance(camera.get("created_at"), datetime) else str(camera.get("created_at", ""))
    }
