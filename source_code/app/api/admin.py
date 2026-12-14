from flask import Blueprint, request

from app.extensions import db
from app.models.user import User
from app.utils.auth import require_role, current_user_id
from app.utils.common import BizCode, api_response

bp = Blueprint('admin', __name__)

ALLOWED_ROLES = {'user', 'admin'}


@bp.route('/users', methods=['GET'])
@require_role('admin')
def list_users():
    page = request.args.get('page', 1, type=int)
    page_size = request.args.get('pageSize', 20, type=int)

    pagination = User.query.order_by(User.created_at.desc()).paginate(
        page=page, per_page=page_size, error_out=False
    )

    items = []
    for u in pagination.items:
        items.append({
            'id': u.id,
            'username': u.username,
            'nickname': u.nickname,
            'role': u.role or 'user',
            'isActive': u.is_active if u.is_active is not None else True,
            'createdAt': u.created_at.isoformat() if u.created_at else None,
        })

    return api_response(data={
        'items': items,
        'total': pagination.total,
        'page': page,
        'pageSize': page_size,
    })


@bp.route('/users/<user_id>/role', methods=['PUT'])
@require_role('admin')
def update_user_role(user_id):
    payload = request.get_json(silent=True) or {}
    new_role = payload.get('role', '').lower()

    if new_role not in ALLOWED_ROLES:
        return api_response(code=BizCode.PARAM_ERROR, message='invalid role', http_status=400)

    if user_id == current_user_id() and new_role != 'admin':
        return api_response(code=BizCode.PARAM_ERROR, message='cannot demote yourself', http_status=400)

    user = db.session.get(User, user_id)
    if not user:
        return api_response(code=BizCode.NOT_FOUND, message='user not found', http_status=404)

    user.role = new_role
    db.session.commit()
    return api_response(data={'id': user.id, 'role': user.role}, message='role updated')


@bp.route('/users/<user_id>/status', methods=['PUT'])
@require_role('admin')
def update_user_status(user_id):
    payload = request.get_json(silent=True) or {}
    active = payload.get('active')

    if not isinstance(active, bool):
        return api_response(code=BizCode.PARAM_ERROR, message='active must be boolean', http_status=400)

    if user_id == current_user_id() and not active:
        return api_response(code=BizCode.PARAM_ERROR, message='cannot disable yourself', http_status=400)

    user = db.session.get(User, user_id)
    if not user:
        return api_response(code=BizCode.NOT_FOUND, message='user not found', http_status=404)

    user.is_active = active
    db.session.commit()
    return api_response(data={'id': user.id, 'isActive': user.is_active}, message='status updated')
