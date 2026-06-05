"""
IoT device provisioning helpers for locker and pod ESP32-S3 controllers.

Uniqueness guarantees
─────────────────────
• device_code (16-digit) and sim_code (13-digit) are unique across the ENTIRE
  iot_devices collection — shared namespace for both lockers and pods.
• Bulk generation: candidates are generated in one shot, conflicts are resolved
  with a single $in query per field, and only the gap is re-generated.
  This makes even 10 000-device batches fast (3–4 DB round-trips instead of 20 000).
• MongoDB unique indexes on both fields provide a final hard safety net against
  any race-condition duplicates.
"""
from datetime import datetime
import secrets
from bson import ObjectId
from pymongo import ReturnDocument


DEVICE_TYPES    = ("locker", "pod")
DEVICE_STATUSES = ("created", "active", "inactive")
SMARTCITY_LINK_BASE = "https://www.smartcity.com"


# ── Low-level code generators ──────────────────────────────────────────────

def _numeric_code(length: int) -> str:
    """Cryptographically random numeric string of exactly `length` digits."""
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def _bulk_unique_codes(db, field: str, length: int, count: int) -> list:
    """
    Return exactly `count` unique numeric codes (as strings) for `field`.

    Algorithm
    ─────────
    1. Generate (count + 25 %) candidates in one go.
    2. Deduplicate within the new batch.
    3. Query the DB with a single  {field: {$in: [...]}}  to find conflicts.
    4. Discard conflicts and any intra-batch duplicates.
    5. Repeat only for the remaining gap — typically 0 extra rounds needed.

    The approach is O(count) DB work instead of O(count × retries).
    Codes are unique across ALL device_types (lockers and pods share one namespace).
    """
    collected: list  = []
    seen_so_far: set = set()   # codes already confirmed clean

    while len(collected) < count:
        gap      = count - len(collected)
        # Over-generate by 30 % + 50 to keep extra DB round-trips near zero
        gen_size = gap + max(int(gap * 0.30), 50)

        candidates = [_numeric_code(length) for _ in range(gen_size)]

        # 1. Remove intra-batch duplicates and codes already collected
        unique_candidates = list(
            dict.fromkeys(c for c in candidates if c not in seen_so_far)
        )

        # 2. Check against every existing code in the collection (both types)
        conflicts = set(
            doc[field]
            for doc in db.iot_devices.find(
                {field: {"$in": unique_candidates}},
                {field: 1, "_id": 0},
            )
        )

        # 3. Keep only clean codes
        clean = [c for c in unique_candidates if c not in conflicts]

        # 4. Add up to `gap` of them
        take   = clean[:gap]
        collected.extend(take)
        seen_so_far.update(take)
        seen_so_far.update(conflicts)  # never try these again

    return collected


# ── Public API ─────────────────────────────────────────────────────────────

def build_device_link(device_code, sim_code, solenoid_lock, base_url=SMARTCITY_LINK_BASE):
    base = (base_url or SMARTCITY_LINK_BASE).rstrip("/")
    return f"{base}/{device_code}/{sim_code}/{int(solenoid_lock)}"


def create_devices(db, device_type, count, solenoid_lock=0, created_by=None, link_base=SMARTCITY_LINK_BASE):
    if device_type not in DEVICE_TYPES:
        raise ValueError("Invalid device type")

    count = int(count)
    if count < 1 or count > 10000:
        raise ValueError("Device count must be between 1 and 10 000")

    solenoid_lock = 1 if int(solenoid_lock) == 1 else 0
    now           = datetime.utcnow()

    # Generate all unique codes in bulk — fast even for 10 000 devices
    device_codes = _bulk_unique_codes(db, "device_code", 16, count)
    sim_codes    = _bulk_unique_codes(db, "sim_code",    13, count)

    # Ensure the two lists don't overlap with each other (extremely unlikely but
    # theoretically possible if the same random sequence appeared in both fields)
    # Both fields have different lengths (16 vs 13) so overlap is impossible by design.

    devices = [
        {
            "device_type":  device_type,
            "device_code":  dc,
            "sim_code":     sc,
            "solenoid_lock": solenoid_lock,
            "link":         build_device_link(dc, sc, solenoid_lock, link_base),
            "created_by":   str(created_by) if created_by else None,
            "created_at":   now,
            "updated_at":   now,
            "status":       "created",
        }
        for dc, sc in zip(device_codes, sim_codes)
    ]

    result = db.iot_devices.insert_many(devices, ordered=False)
    for device, inserted_id in zip(devices, result.inserted_ids):
        device["_id"] = inserted_id

    return [serialize_device(d) for d in devices]


def get_devices(db, device_type=None, limit=10000):
    query = {}
    if device_type:
        query["device_type"] = device_type
    devices = list(db.iot_devices.find(query).sort("created_at", -1).limit(int(limit)))
    return [serialize_device(d) for d in devices]


def update_device_status(db, device_id, device_type, status):
    if device_type not in DEVICE_TYPES:
        raise ValueError("Invalid device type")
    if status not in DEVICE_STATUSES:
        raise ValueError("Invalid device status")

    try:
        oid = ObjectId(device_id)
    except Exception:
        return None

    device = db.iot_devices.find_one_and_update(
        {"_id": oid, "device_type": device_type},
        {"$set": {"status": status, "updated_at": datetime.utcnow()}},
        return_document=ReturnDocument.AFTER,
    )
    return serialize_device(device)


def serialize_device(device):
    if device is None:
        return None
    return {
        "id":           str(device["_id"]),
        "device_type":  device.get("device_type", ""),
        "device_code":  device.get("device_code", ""),
        "sim_code":     device.get("sim_code", ""),
        "solenoid_lock": int(device.get("solenoid_lock", 0)),
        "link":         device.get("link", ""),
        "status":       device.get("status", "created"),
        "created_by":   device.get("created_by"),
        "created_at":   _dt(device.get("created_at")),
        "updated_at":   _dt(device.get("updated_at")),
    }


def ensure_iot_device_indexes(db):
    db.iot_devices.create_index("device_type")
    db.iot_devices.create_index("created_at")
    db.iot_devices.create_index("device_code", unique=True)   # global — covers lockers + pods
    db.iot_devices.create_index("sim_code",    unique=True)   # global — covers lockers + pods


def _dt(val):
    if isinstance(val, datetime):
        return val.isoformat() + "Z"
    return str(val) if val else None
