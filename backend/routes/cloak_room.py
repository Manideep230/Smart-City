"""
CloakRoom — Flask Blueprint
Role: admin, cloak_maintainer
"""
from flask import Blueprint, request, jsonify
from functools import wraps
import jwt
import datetime
from bson import ObjectId

cloak_bp = Blueprint('cloak', __name__)

db = None
config = None
socketio = None


def init_cloak(database, app_config, sio):
    global db, config, socketio
    db = database
    config = app_config
    socketio = sio
    from models.cloak_room import ensure_cloak_indexes
    ensure_cloak_indexes(db)
    from models.iot_device import ensure_iot_device_indexes
    ensure_iot_device_indexes(db)


# ── Auth decorators ───────────────────────────────────────────

def _decode_token():
    auth = request.headers.get('Authorization', '')
    if not auth.startswith('Bearer '):
        return None
    try:
        return jwt.decode(auth.split(' ')[1], config.JWT_SECRET_KEY, algorithms=['HS256'])
    except Exception:
        return None


def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if request.method == 'OPTIONS':
            return jsonify({}), 200
        payload = _decode_token()
        if not payload:
            return jsonify({'error': 'Token required or invalid'}), 401
        from models.user import find_user_by_id
        user = find_user_by_id(db, payload['user_id'])
        if not user or not user.get('is_active', True):
            return jsonify({'error': 'Account inactive or not found'}), 403
        return f(user, *args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    @token_required
    def decorated(current_user, *args, **kwargs):
        if current_user.get('role') != 'admin':
            return jsonify({'error': 'Admin access required'}), 403
        return f(current_user, *args, **kwargs)
    return decorated


def maintainer_or_admin(f):
    @wraps(f)
    @token_required
    def decorated(current_user, *args, **kwargs):
        if current_user.get('role') not in ('admin', 'cloak_maintainer'):
            return jsonify({'error': 'Cloak Room access required'}), 403
        return f(current_user, *args, **kwargs)
    return decorated


# ═══════════════════════════════════════════════════════════════
#  ADMIN — Maintainer Management
# ═══════════════════════════════════════════════════════════════

@cloak_bp.route('/maintainers', methods=['GET'])
@admin_required
def list_maintainers(current_user):
    """Admin: list all cloak maintainers"""
    from models.user import get_all_users
    users = get_all_users(db, role='cloak_maintainer')
    return jsonify(users), 200


@cloak_bp.route('/maintainers', methods=['POST'])
@admin_required
def create_maintainer(current_user):
    """Admin: create a new cloak maintainer account"""
    data = request.get_json() or {}
    for field in ('name', 'email', 'password'):
        if not data.get(field):
            return jsonify({'error': f'{field} is required'}), 400

    from models.user import find_user_by_email, create_user
    if find_user_by_email(db, data['email']):
        return jsonify({'error': 'Email already exists'}), 400

    user = create_user(
        db,
        name=data['name'],
        email=data['email'],
        password=data['password'],
        role='cloak_maintainer',
        phone=data.get('phone', ''),
        created_by=str(current_user['_id'])
    )

    # Provision lockers for this maintainer
    locker_count = int(data.get('locker_count', 10))
    _provision_lockers(str(user['_id']), locker_count)

    from models.cloak_room import create_audit_log
    create_audit_log(db, 'MAINTAINER_CREATED', current_user['_id'],
                     current_user['name'], details={'name': data['name'], 'locker_count': locker_count})

    from models.user import serialize_user
    return jsonify({'message': 'Maintainer created', 'user': serialize_user(user)}), 201


@cloak_bp.route('/maintainers/<user_id>', methods=['PUT'])
@admin_required
def update_maintainer(current_user, user_id):
    """Admin: update maintainer status or locker count"""
    data = request.get_json() or {}
    update = {}
    if 'is_active' in data:
        update['is_active'] = bool(data['is_active'])
    if update:
        db.users.update_one({'_id': ObjectId(user_id)}, {'$set': update})

    if 'locker_count' in data:
        new_count = int(data['locker_count'])
        existing = db.lockers.count_documents({'maintainer_id': user_id})
        if new_count > existing:
            _provision_lockers(user_id, new_count - existing, start_from=existing + 1)

    return jsonify({'message': 'Maintainer updated'}), 200


@cloak_bp.route('/maintainers/<user_id>', methods=['DELETE'])
@admin_required
def delete_maintainer(current_user, user_id):
    """Admin: permanently delete a cloak maintainer.
    Safety rule: cannot delete if the maintainer has ANY active sessions.
    All lockers are released back to 'available' before deletion.
    """
    from models.cloak_room import create_audit_log

    # Safety check — block delete if active sessions exist
    active_count = db.cloak_sessions.count_documents({
        'maintainer_id': user_id,
        'status': {'$in': ['active', 'retrieval_pending']}
    })
    if active_count > 0:
        return jsonify({
            'error': f'Cannot delete: maintainer has {active_count} active session(s). '
                     'Cancel or complete all sessions first.'
        }), 409

    # Fetch maintainer for audit
    from models.user import find_user_by_id
    maintainer = find_user_by_id(db, user_id)
    if not maintainer:
        return jsonify({'error': 'Maintainer not found'}), 404

    if maintainer.get('role') != 'cloak_maintainer':
        return jsonify({'error': 'User is not a cloak maintainer'}), 400

    # Release all lockers owned by this maintainer
    db.lockers.delete_many({'maintainer_id': user_id})

    # Remove face encodings for any historical sessions
    historical = list(db.cloak_sessions.find(
        {'maintainer_id': user_id}, {'_id': 1}
    ))
    for s in historical:
        db.cloak_face_encodings.delete_one({'session_db_id': str(s['_id'])})

    # Delete the user account
    db.users.delete_one({'_id': ObjectId(user_id)})

    create_audit_log(
        db, 'MAINTAINER_DELETED',
        current_user['_id'], current_user['name'],
        details={
            'deleted_name':  maintainer.get('name', ''),
            'deleted_email': maintainer.get('email', ''),
            'lockers_freed': len(historical)
        }
    )

    return jsonify({'message': f"Maintainer '{maintainer.get('name')}' deleted successfully."}), 200



def _provision_lockers(maintainer_id, count, start_from=1):
    """Create locker documents for a new maintainer"""
    from models.cloak_room import create_locker
    for i in range(start_from, start_from + count):
        try:
            create_locker(db, str(maintainer_id), i)
        except Exception:
            pass  # duplicate key — already exists


# ═══════════════════════════════════════════════════════════════
#  LOCKERS
# ═══════════════════════════════════════════════════════════════

@cloak_bp.route('/lockers', methods=['GET'])
@maintainer_or_admin
def get_lockers(current_user):
    """Get lockers for current maintainer (or all if admin)"""
    from models.cloak_room import get_lockers_by_maintainer, get_all_lockers
    if current_user.get('role') == 'admin':
        return jsonify(get_all_lockers(db)), 200
    return jsonify(get_lockers_by_maintainer(db, str(current_user['_id']))), 200


@cloak_bp.route('/lockers/<locker_id>/status', methods=['PUT'])
@maintainer_or_admin
def set_locker_status(current_user, locker_id):
    """Override locker status (admin/maintainer)"""
    data = request.get_json() or {}
    status = data.get('status')
    from models.cloak_room import LOCKER_STATES, update_locker_status, create_audit_log
    if status not in LOCKER_STATES:
        return jsonify({'error': f'Invalid status. Choose from {LOCKER_STATES}'}), 400
    update_locker_status(db, locker_id, status)
    create_audit_log(db, 'LOCKER_STATUS_OVERRIDE', current_user['_id'],
                     current_user['name'], locker_id=locker_id,
                     details={'status': status, 'reason': data.get('reason', '')})
    if socketio:
        socketio.emit('locker_update', {'locker_id': locker_id, 'status': status})
    return jsonify({'message': 'Locker status updated'}), 200


@cloak_bp.route('/devices', methods=['GET', 'OPTIONS'])
@admin_required
def list_locker_devices(current_user):
    """Admin: list provisioned ESP32-S3 locker devices."""
    from models.iot_device import get_devices
    return jsonify(get_devices(db, device_type='locker')), 200


@cloak_bp.route('/devices', methods=['POST', 'OPTIONS'])
@admin_required
def create_locker_devices(current_user):
    """Admin: create locker IoT device credentials in bulk."""
    data = request.get_json() or {}
    try:
        count = int(data.get('count', 0))
        solenoid_lock = int(data.get('solenoid_lock', 0))
    except Exception:
        return jsonify({'error': 'count and solenoid_lock must be numeric'}), 400

    try:
        from models.iot_device import create_devices
        from models.cloak_room import create_audit_log
        devices = create_devices(
            db,
            'locker',
            count,
            solenoid_lock=solenoid_lock,
            created_by=current_user['_id'],
            link_base=getattr(config, 'SMARTCITY_DEVICE_BASE_URL', None)
        )
        create_audit_log(
            db,
            'LOCKER_DEVICES_CREATED',
            current_user['_id'],
            current_user['name'],
            details={'count': len(devices), 'solenoid_lock': solenoid_lock}
        )
        return jsonify({'message': f'{len(devices)} locker device(s) created', 'devices': devices}), 201
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400


@cloak_bp.route('/devices/<device_id>/status', methods=['PUT', 'OPTIONS'])
@admin_required
def update_locker_device_status(current_user, device_id):
    """Admin: activate or inactivate a locker IoT device."""
    data = request.get_json() or {}
    status = data.get('status')
    try:
        from models.iot_device import update_device_status
        from models.cloak_room import create_audit_log
        device = update_device_status(db, device_id, 'locker', status)
        if not device:
            return jsonify({'error': 'Device not found'}), 404
        create_audit_log(
            db,
            'LOCKER_DEVICE_STATUS_UPDATED',
            current_user['_id'],
            current_user['name'],
            details={'device_id': device_id, 'status': status}
        )
        return jsonify({'message': f'Locker device {status}', 'device': device}), 200
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400


@cloak_bp.route('/stats', methods=['GET'])
@maintainer_or_admin
def get_stats(current_user):
    """Dashboard statistics"""
    from models.cloak_room import get_locker_stats, get_session_stats, get_recent_activity
    mid = None if current_user.get('role') == 'admin' else str(current_user['_id'])
    return jsonify({
        'lockers': get_locker_stats(db, mid),
        'sessions': get_session_stats(db, mid),
        'recent_activity': get_recent_activity(db, limit=15)
    }), 200


# ═══════════════════════════════════════════════════════════════
#  CUSTOMER DEPOSIT WORKFLOW
# ═══════════════════════════════════════════════════════════════

@cloak_bp.route('/sessions', methods=['POST'])
@maintainer_or_admin
def create_session(current_user):
    """Step 1 — Register customer & auto-assign locker"""
    data = request.get_json() or {}
    for field in ('customer_name', 'mobile', 'item_description'):
        if not data.get(field):
            return jsonify({'error': f'{field} is required'}), 400

    from models.cloak_room import (
        find_available_locker, update_locker_status,
        create_customer_session, create_audit_log
    )

    locker = find_available_locker(db, str(current_user['_id']))
    if not locker:
        return jsonify({'error': 'No available lockers. All lockers are currently occupied.'}), 409

    # Reserve the locker atomically
    update_locker_status(db, str(locker['_id']), 'reserved')

    session = create_customer_session(
        db,
        customer_name=data['customer_name'],
        mobile=data['mobile'],
        item_description=data['item_description'],
        locker_id=locker['_id'],
        locker_number=locker['locker_number'],
        maintainer_id=current_user['_id'],
        identity_proof=data.get('identity_proof', '')
    )

    # Link locker to session
    update_locker_status(db, str(locker['_id']), 'reserved', session_id=str(session['_id']))

    create_audit_log(db, 'SESSION_CREATED', current_user['_id'], current_user['name'],
                     session_id=str(session['_id']),
                     locker_id=str(locker['_id']),
                     locker_number=locker['locker_number'],
                     details={'customer': data['customer_name']})

    if socketio:
        socketio.emit('locker_update', {
            'locker_id': str(locker['_id']),
            'status': 'reserved',
            'session_id': str(session['_id'])
        })

    from models.cloak_room import serialize_session
    return jsonify({
        'message': 'Session created. Proceed to face enrollment.',
        'session': serialize_session(session),
        'locker_number': locker['locker_number']
    }), 201


@cloak_bp.route('/sessions/<session_id>/enroll-face', methods=['POST'])
@maintainer_or_admin
def enroll_face(current_user, session_id):
    """Step 2 — Enroll customer face biometrics"""
    data = request.get_json() or {}
    frames = data.get('frames', [])

    if not frames:
        return jsonify({'error': 'No frames received'}), 400

    from models.cloak_room import (
        get_session_by_id, update_locker_status,
        update_session_face_enrolled, store_face_encodings, create_audit_log
    )

    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404
    if session.get('status') not in ('active',):
        return jsonify({'error': 'Session is not in active state'}), 400

    from services.cloak_face_service import cloak_face_service
    encodings, message, success = cloak_face_service.enroll_from_frames(frames)

    if not success:
        return jsonify({'error': message, 'encoding_count': len(encodings)}), 422

    store_face_encodings(db, session_id, encodings)
    update_session_face_enrolled(db, session_id, len(encodings))
    update_locker_status(db, session['locker_id'], 'occupied', session_id=session_id)

    # Sync to Milvus
    if encodings:
        try:
            from services.face_engine import milvus_db
            milvus_db.insert(session_id, session.get('customer_name', 'Customer'), encodings[0])
        except Exception as e:
            print("Error syncing cloak session face to milvus:", e)

    # Check for wanted persons
    try:
        from models.criminal import get_all_encodings
        from services.face_engine import face_engine
        
        wanted_persons = get_all_encodings(db)
        if wanted_persons:
            # We need to extract the arcface embedding for this frame
            w_encodings, _, _ = face_engine.process_base64_frames(frames, min_encodings=1)
            if w_encodings:
                match, sim_score = face_engine._find_match(w_encodings[0], wanted_persons)
                if match:
                    # decode the first frame
                    import base64
                    import numpy as np
                    import cv2
                    
                    b64 = frames[0]
                    if ',' in b64:
                        b64 = b64.split(',')[1]
                    img_data = base64.b64decode(b64)
                    np_arr = np.frombuffer(img_data, np.uint8)
                    frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                    
                    # Log sighting
                    if socketio:
                        from services.alert_service import alert_service
                        face_engine._handle_match(match, "CLOAK_ROOM", frame, db, socketio, alert_service)
    except Exception as e:
        print(f"Error checking wanted person in cloak room: {e}")

    create_audit_log(db, 'FACE_ENROLLED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     locker_id=session.get('locker_id'),
                     locker_number=session.get('locker_number'),
                     details={'encoding_count': len(encodings),
                               'simulation': cloak_face_service.is_simulation_mode})

    if socketio:
        socketio.emit('locker_update', {
            'locker_id': session['locker_id'], 'status': 'occupied'
        })

    return jsonify({
        'message': message,
        'encoding_count': len(encodings),
        'simulation_mode': cloak_face_service.is_simulation_mode,
        'locker_number': session.get('locker_number')
    }), 200


@cloak_bp.route('/sessions', methods=['GET'])
@maintainer_or_admin
def list_sessions(current_user):
    """List sessions for current maintainer"""
    from models.cloak_room import get_sessions_by_maintainer, get_all_sessions
    status = request.args.get('status')
    if current_user.get('role') == 'admin':
        return jsonify(get_all_sessions(db, status=status)), 200
    return jsonify(get_sessions_by_maintainer(db, str(current_user['_id']), status=status)), 200


# ═══════════════════════════════════════════════════════════════
#  CUSTOMER RETRIEVAL WORKFLOW
# ═══════════════════════════════════════════════════════════════

@cloak_bp.route('/sessions/<session_id>/verify-face', methods=['POST'])
@maintainer_or_admin
def verify_face(current_user, session_id):
    """Step 3 — Verify customer identity for retrieval"""
    data = request.get_json() or {}
    frames = data.get('frames', [])

    if not frames:
        return jsonify({'error': 'No frames provided'}), 400

    from models.cloak_room import (
        get_session_by_id, get_face_encodings,
        update_session_verification, update_locker_status, create_audit_log
    )

    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404
    if session.get('status') == 'completed':
        return jsonify({'error': 'Session already completed'}), 400

    # Retry lockout
    if session.get('verification_attempts', 0) >= 5:
        return jsonify({
            'error': 'Maximum verification attempts reached. Contact maintainer.',
            'locked_out': True
        }), 429

    stored = get_face_encodings(db, session_id)
    from services.cloak_face_service import cloak_face_service
    matched, confidence, message = cloak_face_service.verify_face(frames, stored, session_id=session_id)

    # Check for wanted persons
    try:
        from models.criminal import get_all_encodings
        from services.face_engine import face_engine
        
        wanted_persons = get_all_encodings(db)
        if wanted_persons:
            # We need to extract the arcface embedding for this frame
            w_encodings, _, _ = face_engine.process_base64_frames(frames, min_encodings=1)
            if w_encodings:
                w_match, sim_score = face_engine._find_match(w_encodings[0], wanted_persons)
                if w_match:
                    # decode the first frame
                    import base64
                    import numpy as np
                    import cv2
                    
                    b64 = frames[0]
                    if ',' in b64:
                        b64 = b64.split(',')[1]
                    img_data = base64.b64decode(b64)
                    np_arr = np.frombuffer(img_data, np.uint8)
                    frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                    
                    # Log sighting
                    if socketio:
                        from services.alert_service import alert_service
                        face_engine._handle_match(w_match, "CLOAK_ROOM", frame, db, socketio, alert_service)
    except Exception as e:
        print(f"Error checking wanted person in cloak room verify: {e}")

    create_audit_log(db, 'FACE_VERIFIED' if matched else 'FACE_MISMATCH',
                     current_user['_id'], current_user['name'],
                     session_id=session_id,
                     locker_id=session.get('locker_id'),
                     locker_number=session.get('locker_number'),
                     details={'matched': matched, 'confidence': confidence,
                               'simulation': cloak_face_service.is_simulation_mode})

    if matched:
        update_session_verification(db, session_id, confidence)
        update_locker_status(db, session['locker_id'], 'verification_pending')
        if socketio:
            socketio.emit('locker_update', {
                'locker_id': session['locker_id'], 'status': 'verification_pending'
            })

    return jsonify({
        'matched': matched,
        'confidence': confidence,
        'message': message,
        'simulation_mode': cloak_face_service.is_simulation_mode,
        'attempts_used': session.get('verification_attempts', 0) + 1,
        'locker_number': session.get('locker_number')
    }), 200


@cloak_bp.route('/sessions/<session_id>/open-locker', methods=['POST'])
@maintainer_or_admin
def open_locker(current_user, session_id):
    """Step 4 — Maintainer approves & triggers virtual locker open"""
    data = request.get_json() or {}
    from models.cloak_room import (
        get_session_by_id, update_locker_status, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    update_locker_status(db, session['locker_id'], 'opening')
    create_audit_log(db, 'LOCKER_OPENED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     locker_id=session['locker_id'],
                     locker_number=session.get('locker_number'),
                     details={'approved_by': current_user['name']})

    if socketio:
        socketio.emit('locker_opening', {
            'locker_id': session['locker_id'],
            'locker_number': session.get('locker_number'),
            'session_id': session_id,
            'customer_name': session.get('customer_name')
        })
        socketio.emit('locker_update', {
            'locker_id': session['locker_id'], 'status': 'opening'
        })

    return jsonify({
        'message': 'Locker opening triggered',
        'locker_number': session.get('locker_number')
    }), 200


@cloak_bp.route('/sessions/<session_id>/complete', methods=['POST'])
@maintainer_or_admin
def complete_retrieval(current_user, session_id):
    """Step 5 — Customer collected items, release locker"""
    data = request.get_json() or {}
    from models.cloak_room import (
        get_session_by_id, update_locker_status,
        complete_session, delete_face_encodings, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    complete_session(db, session_id, approved_by=current_user['name'], notes=data.get('notes', ''))
    update_locker_status(db, session['locker_id'], 'available', session_id=None)
    delete_face_encodings(db, session_id)   # biometric data minimisation
    try:
        from services.face_engine import milvus_db
        milvus_db.delete(session_id)
    except Exception as e:
        print("Error deleting cloak session face from milvus:", e)

    create_audit_log(db, 'SESSION_COMPLETED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     locker_id=session['locker_id'],
                     locker_number=session.get('locker_number'),
                     details={'customer': session.get('customer_name')})

    if socketio:
        socketio.emit('locker_update', {
            'locker_id': session['locker_id'], 'status': 'available'
        })
        socketio.emit('session_completed', {
            'session_id': session_id,
            'locker_number': session.get('locker_number')
        })

    return jsonify({'message': 'Session completed. Locker released.'}), 200


@cloak_bp.route('/sessions/<session_id>/cancel', methods=['POST'])
@admin_required
def cancel_session_route(current_user, session_id):
    """Admin: force-cancel a session"""
    data = request.get_json() or {}
    from models.cloak_room import (
        get_session_by_id, cancel_session, update_locker_status,
        delete_face_encodings, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404
    cancel_session(db, session_id, reason=data.get('reason', 'Admin override'))
    update_locker_status(db, session['locker_id'], 'available', session_id=None)
    delete_face_encodings(db, session_id)
    try:
        from services.face_engine import milvus_db
        milvus_db.delete(session_id)
    except Exception as e:
        print("Error deleting cloak session face from milvus on cancel:", e)
    create_audit_log(db, 'SESSION_CANCELLED', current_user['_id'], current_user['name'],
                     session_id=session_id, locker_id=session['locker_id'],
                     details={'reason': data.get('reason', '')})
    if socketio:
        socketio.emit('locker_update', {'locker_id': session['locker_id'], 'status': 'available'})
    return jsonify({'message': 'Session cancelled'}), 200


@cloak_bp.route('/audit-log', methods=['GET'])
@maintainer_or_admin
def get_audit_log(current_user):
    """Fetch audit log entries"""
    from models.cloak_room import get_audit_log, get_recent_activity
    session_id = request.args.get('session_id')
    locker_id = request.args.get('locker_id')
    limit = int(request.args.get('limit', 100))
    from models.cloak_room import get_audit_log as _get
    return jsonify(_get(db, session_id=session_id, locker_id=locker_id, limit=limit)), 200


@cloak_bp.route('/sessions/<session_id>', methods=['GET'])
@maintainer_or_admin
def get_session(current_user, session_id):
    from models.cloak_room import get_session_by_id, serialize_session
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Not found'}), 404
    return jsonify(serialize_session(session)), 200
