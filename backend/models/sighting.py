"""
Sighting model helpers for MongoDB
"""
from datetime import datetime, timedelta
from bson import ObjectId


def create_sighting(db, criminal_id, camera_id, snapshot_image, location, lat=0.0, lng=0.0):
    """Create a new sighting record"""
    sighting = {
        "criminal_id": ObjectId(criminal_id),
        "camera_id": camera_id,
        "timestamp": datetime.utcnow(),
        "snapshot_image": snapshot_image,
        "location": location,
        "lat": lat,
        "lng": lng,
        "alert_sent": {
            "dashboard": True,
            "email": False
        }
    }
    result = db.sightings.insert_one(sighting)
    sighting["_id"] = result.inserted_id
    return sighting


def is_already_sighted_today(db, criminal_id):
    """Check if criminal was sighted in the last 30 seconds (prevents duplicate spam)"""
    thirty_sec_ago = datetime.utcnow() - timedelta(seconds=30)
    count = db.sightings.count_documents({
        "criminal_id": ObjectId(criminal_id),
        "timestamp": {"$gte": thirty_sec_ago}
    })
    return count > 0


def get_sightings(db, filters=None, limit=100):
    """Get all sightings with optional filters"""
    query = {}
    if filters:
        if filters.get("criminal_id"):
            query["criminal_id"] = ObjectId(filters["criminal_id"])
        if filters.get("camera_id"):
            query["camera_id"] = filters["camera_id"]
        if filters.get("date_from") or filters.get("date_to"):
            date_q = {}
            if filters.get("date_from"):
                date_q["$gte"] = datetime.strptime(filters["date_from"], "%Y-%m-%d")
            if filters.get("date_to"):
                date_q["$lte"] = datetime.strptime(filters["date_to"], "%Y-%m-%d") + timedelta(days=1)
            query["timestamp"] = date_q

    pipeline = [
        {"$match": query},
        {"$sort": {"timestamp": -1}},
        {"$limit": limit},
        {"$lookup": {
            "from": "criminals",
            "localField": "criminal_id",
            "foreignField": "_id",
            "as": "criminal"
        }},
        {"$unwind": {"path": "$criminal", "preserveNullAndEmptyArrays": True}},
        {"$lookup": {
            "from": "cameras",
            "let": {"cam_id": "$camera_id"},
            "pipeline": [
                {"$match": {"$expr": {"$eq": [{"$toString": "$_id"}, "$$cam_id"]}}}
            ],
            "as": "camera"
        }},
        {"$unwind": {"path": "$camera", "preserveNullAndEmptyArrays": True}}
    ]
    
    sightings = list(db.sightings.aggregate(pipeline))
    return [serialize_sighting(s, summary=True) for s in sightings]


def get_sighting_by_id(db, sighting_id):
    """Get a single sighting by ID"""
    pipeline = [
        {"$match": {"_id": ObjectId(sighting_id)}},
        {"$lookup": {
            "from": "criminals",
            "localField": "criminal_id",
            "foreignField": "_id",
            "as": "criminal"
        }},
        {"$unwind": {"path": "$criminal", "preserveNullAndEmptyArrays": True}},
        {"$lookup": {
            "from": "cameras",
            "let": {"cam_id": "$camera_id"},
            "pipeline": [
                {"$match": {"$expr": {"$eq": [{"$toString": "$_id"}, "$$cam_id"]}}}
            ],
            "as": "camera"
        }},
        {"$unwind": {"path": "$camera", "preserveNullAndEmptyArrays": True}}
    ]
    results = list(db.sightings.aggregate(pipeline))
    if results:
        return serialize_sighting(results[0], summary=False)
    return None


def get_sighting_stats(db):
    """Get sighting statistics efficiently using aggregation"""
    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)
    
    pipeline = [
        {
            "$facet": {
                "total": [{"$count": "count"}],
                "today": [
                    {"$match": {"timestamp": {"$gte": today_start}}},
                    {"$count": "count"}
                ],
                "this_week": [
                    {"$match": {"timestamp": {"$gte": week_start}}},
                    {"$count": "count"}
                ]
            }
        }
    ]
    
    try:
        results = list(db.sightings.aggregate(pipeline))
        if not results:
            return {"total": 0, "today": 0, "this_week": 0}
            
        res = results[0]
        return {
            "total": res["total"][0]["count"] if res["total"] else 0,
            "today": res["today"][0]["count"] if res["today"] else 0,
            "this_week": res["this_week"][0]["count"] if res["this_week"] else 0
        }
    except Exception as e:
        print(f"[ERROR] Failed to get sighting stats: {e}")
        return {
            "total": db.sightings.count_documents({}),
            "today": db.sightings.count_documents({"timestamp": {"$gte": today_start}}),
            "this_week": db.sightings.count_documents({"timestamp": {"$gte": week_start}})
        }


def get_recent_sightings(db, limit=10):
    """Get most recent sightings"""
    return get_sightings(db, limit=limit)


def serialize_sighting(s, summary=True):
    """Serialize sighting for JSON response"""
    data = {
        "id": str(s["_id"]),
        "criminal_id": str(s["criminal_id"]),
        "camera_id": str(s.get("camera_id", "")),
        "timestamp": (s["timestamp"].isoformat() + "Z") if isinstance(s.get("timestamp"), datetime) else str(s.get("timestamp", "")),
        "location": s.get("location", ""),
        "lat": s.get("lat", 0.0),
        "lng": s.get("lng", 0.0),
        "alert_sent": s.get("alert_sent", {}),
    }
    # snapshot_image only if not summary
    if not summary:
        data["snapshot_image"] = s.get("snapshot_image", "")
    # Include joined criminal data
    if "criminal" in s and s["criminal"]:
        c = s["criminal"]
        data["criminal_name"] = c.get("name", "Unknown")
        data["criminal_crimes"] = c.get("crimes", [])
        data["criminal_status"] = c.get("status", "")
        if not summary:
            data["criminal_photo"] = c.get("main_photo", "")
    else:
        data["criminal_name"] = "Unknown"
        data["criminal_crimes"] = []
        data["criminal_status"] = ""
        data["criminal_photo"] = ""
    # Include camera data
    if "camera" in s and s["camera"]:
        data["camera_name"] = s["camera"].get("name", "")
        data["camera_location"] = s["camera"].get("location", "")
    else:
        data["camera_name"] = ""
        data["camera_location"] = data.get("location", "")
    return data
