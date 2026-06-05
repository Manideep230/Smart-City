"""
PodsControl — Flask Blueprint
Role: admin, cloak_maintainer
"""
from flask import Blueprint, request, jsonify
from functools import wraps
import jwt
import datetime
from bson import ObjectId

pods_bp = Blueprint('pods', __name__)

db = None
config = None
socketio = None


def init_pods(database, app_config, sio):
    global db, config, socketio
    db = database
    config = app_config
    socketio = sio
    from models.pods_control import ensure_pod_indexes
    ensure_pod_indexes(db)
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
        if current_user.get('role') not in ('admin', 'pod_maintainer'):
            return jsonify({'error': 'Pods access required'}), 403
        return f(current_user, *args, **kwargs)
    return decorated


# ═══════════════════════════════════════════════════════════════
#  ADMIN — Maintainer Management
# ═══════════════════════════════════════════════════════════════

@pods_bp.route('/maintainers', methods=['GET'])
@admin_required
def list_maintainers(current_user):
    """Admin: list all pod maintainers (using the same user pool or can be specific, they have role pod_maintainer)"""
    from models.user import get_all_users
    users = get_all_users(db, role='pod_maintainer')
    return jsonify(users), 200


@pods_bp.route('/maintainers', methods=['POST'])
@admin_required
def create_maintainer(current_user):
    """Admin: create a new pod maintainer account"""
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
        role='pod_maintainer',
        phone=data.get('phone', ''),
        created_by=str(current_user['_id'])
    )

    # Provision pods for this maintainer
    pod_count = int(data.get('locker_count', 10))  # Reusing parameter key locker_count
    _provision_pods(str(user['_id']), pod_count)

    from models.pods_control import create_audit_log
    create_audit_log(db, 'POD_MAINTAINER_CREATED', current_user['_id'],
                     current_user['name'], details={'name': data['name'], 'pod_count': pod_count})

    from models.user import serialize_user
    return jsonify({'message': 'Maintainer created', 'user': serialize_user(user)}), 201


@pods_bp.route('/maintainers/<user_id>', methods=['PUT'])
@admin_required
def update_maintainer(current_user, user_id):
    """Admin: update maintainer status or pod count"""
    data = request.get_json() or {}
    update = {}
    if 'is_active' in data:
        update['is_active'] = bool(data['is_active'])
    if update:
        db.users.update_one({'_id': ObjectId(user_id)}, {'$set': update})

    if 'locker_count' in data:
        new_count = int(data['locker_count'])
        existing = db.pods.count_documents({'maintainer_id': user_id})
        if new_count > existing:
            _provision_pods(user_id, new_count - existing, start_from=existing + 1)

    return jsonify({'message': 'Maintainer updated'}), 200


@pods_bp.route('/maintainers/<user_id>', methods=['DELETE'])
@admin_required
def delete_maintainer(current_user, user_id):
    """Admin: delete maintainer and their pods"""
    from models.pods_control import create_audit_log

    active_count = db.pod_sessions.count_documents({
        'maintainer_id': user_id,
        'status': {'$in': ['active', 'retrieval_pending']}
    })
    if active_count > 0:
        return jsonify({
            'error': f'Cannot delete: maintainer has {active_count} active pod session(s).'
        }), 409

    from models.user import find_user_by_id
    maintainer = find_user_by_id(db, user_id)
    if not maintainer:
        return jsonify({'error': 'Maintainer not found'}), 404

    # Release all pods owned by this maintainer
    db.pods.delete_many({'maintainer_id': user_id})

    # Remove face encodings
    historical = list(db.pod_sessions.find(
        {'maintainer_id': user_id}, {'_id': 1}
    ))
    for s in historical:
        db.pod_face_encodings.delete_one({'session_db_id': str(s['_id'])})

    # Delete user
    db.users.delete_one({'_id': ObjectId(user_id)})

    create_audit_log(
        db, 'POD_MAINTAINER_DELETED',
        current_user['_id'], current_user['name'],
        details={
            'deleted_name':  maintainer.get('name', ''),
            'deleted_email': maintainer.get('email', ''),
            'pods_freed': len(historical)
        }
    )

    return jsonify({'message': f"Maintainer '{maintainer.get('name')}' deleted successfully."}), 200


def _provision_pods(maintainer_id, count, start_from=1):
    from models.pods_control import create_pod
    for i in range(start_from, start_from + count):
        try:
            create_pod(db, str(maintainer_id), i)
        except Exception:
            pass


# ═══════════════════════════════════════════════════════════════
#  PODS
# ═══════════════════════════════════════════════════════════════

@pods_bp.route('/lockers', methods=['GET'])
@maintainer_or_admin
def get_pods(current_user):
    """Get pods for current maintainer (or all if admin) - mapped to /lockers for API path mapping match"""
    from models.pods_control import get_pods_by_maintainer, get_all_pods
    if current_user.get('role') == 'admin':
        return jsonify(get_all_pods(db)), 200
    return jsonify(get_pods_by_maintainer(db, str(current_user['_id']))), 200


@pods_bp.route('/lockers/<pod_id>/status', methods=['PUT'])
@maintainer_or_admin
def set_pod_status(current_user, pod_id):
    """Override pod status"""
    data = request.get_json() or {}
    status = data.get('status')
    from models.pods_control import POD_STATES, update_pod_status, create_audit_log
    if status not in POD_STATES:
        return jsonify({'error': f'Invalid status. Choose from {POD_STATES}'}), 400
    update_pod_status(db, pod_id, status)
    create_audit_log(db, 'POD_STATUS_OVERRIDE', current_user['_id'],
                     current_user['name'], pod_id=pod_id,
                     details={'status': status, 'reason': data.get('reason', '')})
    if socketio:
        socketio.emit('pod_update', {'pod_id': pod_id, 'status': status})
    return jsonify({'message': 'Pod status updated'}), 200


@pods_bp.route('/devices', methods=['GET', 'OPTIONS'])
@admin_required
def list_pod_devices(current_user):
    """Admin: list provisioned ESP32-S3 pod devices."""
    from models.iot_device import get_devices
    return jsonify(get_devices(db, device_type='pod')), 200


@pods_bp.route('/devices', methods=['POST', 'OPTIONS'])
@admin_required
def create_pod_devices(current_user):
    """Admin: create pod IoT device credentials in bulk."""
    data = request.get_json() or {}
    try:
        count = int(data.get('count', 0))
        solenoid_lock = int(data.get('solenoid_lock', 0))
    except Exception:
        return jsonify({'error': 'count and solenoid_lock must be numeric'}), 400

    try:
        from models.iot_device import create_devices
        from models.pods_control import create_audit_log
        devices = create_devices(
            db,
            'pod',
            count,
            solenoid_lock=solenoid_lock,
            created_by=current_user['_id'],
            link_base=getattr(config, 'SMARTCITY_DEVICE_BASE_URL', None)
        )
        create_audit_log(
            db,
            'POD_DEVICES_CREATED',
            current_user['_id'],
            current_user['name'],
            details={'count': len(devices), 'solenoid_lock': solenoid_lock}
        )
        return jsonify({'message': f'{len(devices)} pod device(s) created', 'devices': devices}), 201
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400


@pods_bp.route('/devices/<device_id>/status', methods=['PUT', 'OPTIONS'])
@admin_required
def update_pod_device_status(current_user, device_id):
    """Admin: activate or inactivate a pod IoT device."""
    data = request.get_json() or {}
    status = data.get('status')
    try:
        from models.iot_device import update_device_status
        from models.pods_control import create_audit_log
        device = update_device_status(db, device_id, 'pod', status)
        if not device:
            return jsonify({'error': 'Device not found'}), 404
        create_audit_log(
            db,
            'POD_DEVICE_STATUS_UPDATED',
            current_user['_id'],
            current_user['name'],
            details={'device_id': device_id, 'status': status}
        )
        return jsonify({'message': f'Pod device {status}', 'device': device}), 200
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400


@pods_bp.route('/stats', methods=['GET'])
@maintainer_or_admin
def get_stats(current_user):
    """Dashboard statistics"""
    from models.pods_control import get_pod_stats, get_session_stats, get_recent_activity
    mid = None if current_user.get('role') == 'admin' else str(current_user['_id'])
    return jsonify({
        'lockers': get_pod_stats(db, mid),  # Mapped to 'lockers' key for frontend compatibility
        'sessions': get_session_stats(db, mid),
        'recent_activity': get_recent_activity(db, limit=15)
    }), 200


# ═══════════════════════════════════════════════════════════════
#  CUSTOMER DEPOSIT WORKFLOW
# ═══════════════════════════════════════════════════════════════

@pods_bp.route('/sessions', methods=['POST'])
@maintainer_or_admin
def create_session(current_user):
    data = request.get_json() or {}
    for field in ('customer_name', 'mobile', 'item_description'):
        if not data.get(field):
            return jsonify({'error': f'{field} is required'}), 400

    from models.pods_control import (
        find_available_pod, update_pod_status,
        create_customer_session, create_audit_log
    )

    pod = find_available_pod(db, str(current_user['_id']))
    if not pod:
        return jsonify({'error': 'No available pods. All pods are currently occupied.'}), 409

    update_pod_status(db, str(pod['_id']), 'reserved')

    session = create_customer_session(
        db,
        customer_name=data['customer_name'],
        mobile=data['mobile'],
        item_description=data['item_description'],
        pod_id=pod['_id'],
        pod_number=pod['pod_number'],
        maintainer_id=current_user['_id'],
        identity_proof=data.get('identity_proof', '')
    )

    update_pod_status(db, str(pod['_id']), 'reserved', session_id=str(session['_id']))

    create_audit_log(db, 'POD_SESSION_CREATED', current_user['_id'], current_user['name'],
                     session_id=str(session['_id']),
                     pod_id=str(pod['_id']),
                     pod_number=pod['pod_number'],
                     details={'customer': data['customer_name']})

    if socketio:
        socketio.emit('pod_update', {
            'pod_id': str(pod['_id']),
            'status': 'reserved',
            'session_id': str(session['_id'])
        })

    from models.pods_control import serialize_session
    return jsonify({
        'message': 'Session created. Proceed to face enrollment.',
        'session': serialize_session(session),
        'locker_number': pod['pod_number']  # Mapped for frontend compatibility
    }), 201


@pods_bp.route('/sessions/<session_id>/enroll-face', methods=['POST'])
@maintainer_or_admin
def enroll_face(current_user, session_id):
    data = request.get_json() or {}
    frames = data.get('frames', [])

    if not frames:
        return jsonify({'error': 'No frames received'}), 400

    from models.pods_control import (
        get_session_by_id, update_pod_status,
        update_session_face_enrolled, store_face_encodings, create_audit_log
    )

    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    from services.cloak_face_service import cloak_face_service
    encodings, message, success = cloak_face_service.enroll_from_frames(frames)

    if not success:
        return jsonify({'error': message, 'encoding_count': len(encodings)}), 422

    store_face_encodings(db, session_id, encodings)
    update_session_face_enrolled(db, session_id, len(encodings))
    update_pod_status(db, session['pod_id'], 'occupied', session_id=session_id)

    # Sync to Milvus
    if encodings:
        try:
            from services.face_engine import milvus_db
            milvus_db.insert(session_id, session.get('customer_name', 'Customer'), encodings[0])
        except Exception as e:
            print("Error syncing pod session face to milvus:", e)

    create_audit_log(db, 'POD_FACE_ENROLLED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     pod_id=session.get('pod_id'),
                     pod_number=session.get('pod_number'),
                     details={'encoding_count': len(encodings)})

    if socketio:
        socketio.emit('pod_update', {
            'pod_id': session['pod_id'], 'status': 'occupied'
        })

    return jsonify({
        'message': message,
        'encoding_count': len(encodings),
        'locker_number': session.get('pod_number')
    }), 200


@pods_bp.route('/sessions', methods=['GET'])
@maintainer_or_admin
def list_sessions(current_user):
    from models.pods_control import get_sessions_by_maintainer, get_all_sessions
    status = request.args.get('status')
    if current_user.get('role') == 'admin':
        return jsonify(get_all_sessions(db, status=status)), 200
    return jsonify(get_sessions_by_maintainer(db, str(current_user['_id']), status=status)), 200


# ═══════════════════════════════════════════════════════════════
#  CUSTOMER RETRIEVAL WORKFLOW
# ═══════════════════════════════════════════════════════════════

@pods_bp.route('/sessions/<session_id>/verify-face', methods=['POST'])
@maintainer_or_admin
def verify_face(current_user, session_id):
    data = request.get_json() or {}
    frames = data.get('frames', [])

    if not frames:
        return jsonify({'error': 'No frames provided'}), 400

    from models.pods_control import (
        get_session_by_id, get_face_encodings,
        update_session_verification, update_pod_status, create_audit_log
    )

    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404
    if session.get('status') == 'completed':
        return jsonify({'error': 'Session already completed'}), 400

    if session.get('verification_attempts', 0) >= 5:
        return jsonify({'error': 'Maximum verification attempts reached. Contact admin.', 'locked_out': True}), 429

    stored = get_face_encodings(db, session_id)
    from services.cloak_face_service import cloak_face_service
    matched, confidence, message = cloak_face_service.verify_face(frames, stored, session_id=session_id)

    create_audit_log(db, 'POD_FACE_VERIFIED' if matched else 'POD_FACE_MISMATCH',
                     current_user['_id'], current_user['name'],
                     session_id=session_id,
                     pod_id=session.get('pod_id'),
                     pod_number=session.get('pod_number'),
                     details={'matched': matched, 'confidence': confidence})

    if matched:
        update_session_verification(db, session_id, confidence)
        update_pod_status(db, session['pod_id'], 'verification_pending')
        if socketio:
            socketio.emit('pod_update', {
                'pod_id': session['pod_id'], 'status': 'verification_pending'
            })

    return jsonify({
        'matched': matched,
        'confidence': confidence,
        'message': message,
        'attempts_used': session.get('verification_attempts', 0) + 1,
        'locker_number': session.get('pod_number')
    }), 200


@pods_bp.route('/sessions/<session_id>/open-locker', methods=['POST'])
@maintainer_or_admin
def open_pod(current_user, session_id):
    from models.pods_control import (
        get_session_by_id, update_pod_status, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    update_pod_status(db, session['pod_id'], 'opening')
    create_audit_log(db, 'POD_OPENED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     pod_id=session['pod_id'],
                     pod_number=session.get('pod_number'))

    if socketio:
        socketio.emit('pod_opening', {
            'pod_id': session['pod_id'],
            'pod_number': session.get('pod_number'),
            'session_id': session_id
        })
        socketio.emit('pod_update', {
            'pod_id': session['pod_id'], 'status': 'opening'
        })

    return jsonify({
        'message': 'Pod opening triggered',
        'locker_number': session.get('pod_number')
    }), 200


@pods_bp.route('/sessions/<session_id>/complete', methods=['POST'])
@maintainer_or_admin
def complete_retrieval(current_user, session_id):
    data = request.get_json() or {}
    from models.pods_control import (
        get_session_by_id, update_pod_status,
        complete_session, delete_face_encodings, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    complete_session(db, session_id, approved_by=current_user['name'], notes=data.get('notes', ''))
    update_pod_status(db, session['pod_id'], 'available', session_id=None)
    delete_face_encodings(db, session_id)
    try:
        from services.face_engine import milvus_db
        milvus_db.delete(session_id)
    except Exception as e:
        print("Error deleting pod session face from milvus:", e)

    create_audit_log(db, 'POD_SESSION_COMPLETED', current_user['_id'], current_user['name'],
                     session_id=session_id,
                     pod_id=session['pod_id'],
                     pod_number=session.get('pod_number'))

    if socketio:
        socketio.emit('pod_update', {
            'pod_id': session['pod_id'], 'status': 'available'
        })

    return jsonify({'message': 'Session completed. Pod released.'}), 200


@pods_bp.route('/sessions/<session_id>/cancel', methods=['POST'])
@admin_required
def cancel_session_route(current_user, session_id):
    data = request.get_json() or {}
    from models.pods_control import (
        get_session_by_id, cancel_session, update_pod_status,
        delete_face_encodings, create_audit_log
    )
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Session not found'}), 404

    cancel_session(db, session_id, reason=data.get('reason', 'Admin override'))
    update_pod_status(db, session['pod_id'], 'available', session_id=None)
    delete_face_encodings(db, session_id)
    try:
        from services.face_engine import milvus_db
        milvus_db.delete(session_id)
    except Exception as e:
        print("Error deleting pod session face from milvus on cancel:", e)

    create_audit_log(db, 'POD_SESSION_CANCELLED', current_user['_id'], current_user['name'],
                     session_id=session_id, pod_id=session['pod_id'])

    if socketio:
        socketio.emit('pod_update', {'pod_id': session['pod_id'], 'status': 'available'})

    return jsonify({'message': 'Session cancelled'}), 200


@pods_bp.route('/audit-log', methods=['GET'])
@maintainer_or_admin
def get_audit_log(current_user):
    from models.pods_control import get_audit_log
    session_id = request.args.get('session_id')
    pod_id = request.args.get('pod_id')
    limit = int(request.args.get('limit', 100))
    return jsonify(get_audit_log(db, session_id=session_id, pod_id=pod_id, limit=limit)), 200


@pods_bp.route('/sessions/<session_id>', methods=['GET'])
@maintainer_or_admin
def get_session(current_user, session_id):
    from models.pods_control import get_session_by_id, serialize_session
    session = get_session_by_id(db, session_id)
    if not session:
        return jsonify({'error': 'Not found'}), 404
    return jsonify(serialize_session(session)), 200
