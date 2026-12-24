"""Stateless Streamable HTTP JSON response mode, usable through WSGI or ASGI."""
import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps
from urllib.parse import urlsplit
from flask import Blueprint, current_app, jsonify, request
from sqlalchemy.orm.exc import StaleDataError
from werkzeug.exceptions import HTTPException
from sqlalchemy import or_
from app.extensions import db, limiter
from app.models.agent import ACCOUNT_LIBRARY, AgentToken, AgentAudit
from app.models.storage import StorageSource
from app.mcp.security import (AgentError, fail, account, account_permissions, authenticate,
                              normalize_scopes, READ, PERMISSIONS)
from app.mcp.tools import registry, execute, register_upload_tool
from app.mcp.token_secrets import encrypt, decrypt
from app.models.agent import identifier
from app.api.auth import _verify_password

bp = Blueprint('mcp', __name__)
VERSION = '2025-06-18'
MAX_BODY = 9 * 1024 * 1024


@bp.before_request
def boundary():
    request.max_content_length = MAX_BODY
    origin = request.headers.get('Origin')
    if origin:
        parsed = urlsplit(origin)
        own = urlsplit(request.host_url)
        if (parsed.scheme, parsed.netloc) != (own.scheme, own.netloc) or parsed.path not in ('', '/'):
            fail('origin_forbidden', 403)


@bp.after_request
def no_store(response):
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    if response.status_code == 401:
        response.headers['WWW-Authenticate'] = 'Bearer realm="MuseCenter MCP"'
    return response


@bp.errorhandler(AgentError)
def error(exc):
    db.session.rollback()
    return jsonify({'code': exc.code, 'message': exc.code, 'data': None}), exc.status


def managed(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        return jsonify({'code': 0, 'message': 'ok', 'data': handler(account(), *args, **kwargs)})
    return wrapped


@bp.route('/api/mcp/capabilities')
@managed
def capabilities(user):
    return {'endpoint': '/mcp', 'transport': 'streamable-http', 'protocol_version': VERSION,
            'permissions': sorted(account_permissions(user)), 'default_permissions': sorted(READ),
            'sources': [{'source_id': s.id, 'name': s.name} for s in StorageSource.query.all()],
            'scope_format': {'source_id': 'node-id', 'path': '/directory'},
            'scope_default': [], 'scope_default_mode': ACCOUNT_LIBRARY,
            'tools': [{k: v for k,v in t.items() if k != 'handler'} |
                                         {'name': n} for n,t in registry().items()]}


@bp.route('/api/mcp/tokens', methods=['GET', 'POST'])
@limiter.limit('30 per minute')
@managed
def tokens(user):
    if request.method == 'GET':
        return {'items': [t.public() for t in AgentToken.query.filter_by(user_id=user.id)
                         .order_by(AgentToken.created_at.desc()).all()]}
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) - {'name', 'expires_at', 'permissions', 'scopes'}:
        fail('invalid_arguments')
    name = payload.get('name')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        fail('invalid_name')
    permissions = payload.get('permissions', sorted(READ))
    if (not isinstance(permissions, list) or any(not isinstance(p, str) for p in permissions)
            or not set(permissions) <= PERMISSIONS):
        fail('invalid_permissions')
    if not set(permissions) <= account_permissions(user):
        fail('permission_denied', 403)
    # Omission is never interpreted as permission for an unlimited lifetime.
    if 'expires_at' not in payload:
        fail('invalid_expiry')
    value = payload['expires_at']
    expiry = None
    if value is not None:
        try:
            if not isinstance(value, str):
                fail('invalid_expiry')
            expiry = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if not expiry.tzinfo:
                fail('invalid_expiry')
            expiry = expiry.astimezone(timezone.utc).replace(tzinfo=None)
        except (ValueError, OverflowError):
            fail('invalid_expiry')
        now = datetime.utcnow()
        if not now < expiry <= now + timedelta(days=366):
            fail('invalid_expiry')
    scopes = normalize_scopes(payload.get('scopes', []))
    if AgentToken.query.filter_by(user_id=user.id, revoked_at=None).filter(
            or_(AgentToken.expires_at.is_(None), AgentToken.expires_at > datetime.utcnow())).count() >= 100:
        fail('token_limit', 409)
    raw = 'mcpa_' + secrets.token_urlsafe(32)
    token = AgentToken(id=identifier(), user_id=user.id, name=name.strip(), expires_at=expiry,
                       permissions=sorted(set(permissions)), scopes=scopes,
                       library_scope_mode=None if scopes else ACCOUNT_LIBRARY,
                       digest=hashlib.sha256(raw.encode()).hexdigest())
    token.secret_ciphertext = encrypt(token, raw)
    db.session.add(token)
    db.session.commit()
    return {'token': token.public(), 'secret': raw}


def secret_audit(token, operation, outcome):
    db.session.add(AgentAudit(token_id=token.id, user_id=token.user_id,
                             operation=operation, outcome=outcome))
    db.session.commit()


@bp.route('/api/mcp/tokens/<token_id>/reveal', methods=['POST'])
@bp.route('/api/mcp/tokens/<token_id>/backfill', methods=['POST'])
@limiter.shared_limit('5 per minute;30 per hour', scope='agent-secret', key_func=lambda: account().id)
@managed
def token_secret(user, token_id):
    operation = 'token_reveal' if request.path.endswith('/reveal') else 'token_backfill'
    token = AgentToken.query.filter_by(id=token_id, user_id=user.id).first()
    if token is None:
        fail('token_not_found', 404)
    try:
        payload = request.get_json(silent=True)
        fields = {'password'} if operation == 'token_reveal' else {'password', 'secret'}
        if not isinstance(payload, dict) or set(payload) != fields:
            fail('invalid_arguments')
        password = payload.get('password')
        if not isinstance(password, str) or len(password) > 128 or not _verify_password(password, user.password_hash):
            fail('password_verification_failed', 403)
        if token.revoked_at or token.is_expired():
            fail('token_inactive', 409)
        if operation == 'token_reveal':
            if token.secret_ciphertext is None:
                fail('token_secret_not_stored', 409)
            raw = decrypt(token)
            secret_audit(token, operation, 'success')
            return {'secret': raw}
        if token.secret_ciphertext is not None:
            fail('token_secret_already_stored', 409)
        raw = payload.get('secret')
        if (not isinstance(raw, str) or len(raw) > 128 or not re.fullmatch(r'mcpa_[A-Za-z0-9_-]+', raw)
                or not hmac.compare_digest(hashlib.sha256(raw.encode()).hexdigest(), token.digest)):
            fail('token_secret_mismatch', 400)
        encrypted = encrypt(token, raw)
        # An overlapping backfill may not overwrite an already saved secret.
        changed = AgentToken.query.filter_by(id=token.id, user_id=user.id, secret_ciphertext=None).update(
            {'secret_ciphertext': encrypted}, synchronize_session=False)
        if changed != 1:
            fail('token_secret_already_stored', 409)
        secret_audit(token, operation, 'success')
        db.session.expire(token)
        return token.public()
    except AgentError as exc:
        db.session.rollback()
        secret_audit(token, operation, exc.code)
        raise


@bp.route('/api/mcp/tokens/<token_id>', methods=['DELETE'])
@managed
def revoke(user, token_id):
    token = AgentToken.query.filter_by(id=token_id, user_id=user.id).first()
    if not token:
        fail('token_not_found', 404)
    token.revoked_at = token.revoked_at or datetime.utcnow()
    db.session.commit()
    return token.public()


@bp.route('/api/mcp/audits')
@managed
def audits(user):
    try:
        limit = int(request.args.get('limit', 50))
        before = int(request.args.get('before', 2**63-1))
    except ValueError:
        fail('invalid_pagination')
    if not 1 <= limit <= 100 or before < 1:
        fail('invalid_pagination')
    rows = AgentAudit.query.filter(AgentAudit.user_id == user.id, AgentAudit.id < before)
    if 'token_id' in request.args:
        rows = rows.filter_by(token_id=request.args['token_id'])
    rows = rows.order_by(AgentAudit.id.desc()).limit(limit).all()
    return {'items': [{'id': a.id, 'token_id': a.token_id, 'operation': a.operation,
                       'outcome': a.outcome, 'created_at': a.created_at.isoformat()+'Z'} for a in rows],
            'next_before': rows[-1].id if len(rows) == limit else None}


@bp.route('/api/mcp/examples')
@managed
def examples(user):
    return {'endpoint': '/mcp', 'authorization': 'Bearer <agent secret>',
            'headers': {'Content-Type': 'application/json',
                        'Accept': 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSION},
            'initialize': {'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
                'protocolVersion': VERSION, 'capabilities': {},
                'clientInfo': {'name': 'example', 'version': '1.0'}}},
            'call': {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call', 'params': {
                'name': 'library_search', 'arguments': {'query': 'music', 'limit': 20}}}}


def record(ctx, operation, outcome):
    # Only server-owned enum/name values; no request IDs, payloads, exceptions,
    # credentials, paths, filenames or source configuration enter audit rows.
    db.session.add(AgentAudit(token_id=ctx.token.id, user_id=ctx.user.id,
                             operation=operation, outcome=outcome))


def rpc_error(code, message, request_id=None, status=200):
    return jsonify({'jsonrpc': '2.0', 'id': request_id,
                    'error': {'code': code, 'message': message}}), status


@bp.route('/mcp', methods=['POST', 'GET', 'DELETE'])
@limiter.limit('120 per minute')
def transport():
    ctx = authenticate()
    if request.method != 'POST':
        return '', 405, {'Allow': 'POST'}
    if request.headers.get('MCP-Protocol-Version', VERSION) not in (VERSION, '2025-03-26'):
        return rpc_error(-32600, 'unsupported_protocol_version', status=400)
    if not request.is_json:
        return rpc_error(-32600, 'application_json_required', status=415)
    accept = request.headers.get('Accept', '')
    if 'application/json' not in accept or 'text/event-stream' not in accept:
        return rpc_error(-32600, 'accept_json_and_event_stream_required', status=406)
    message = request.get_json(silent=True)
    if message is None:
        return rpc_error(-32700, 'parse_error', status=400)
    if (not isinstance(message, dict) or message.get('jsonrpc') != '2.0'
            or not isinstance(message.get('method'), str)
            or ('id' in message and type(message['id']) not in (str, int))):
        return rpc_error(-32600, 'invalid_request', status=400)
    method, request_id = message['method'], message.get('id')
    params = message.get('params', {})
    if not isinstance(params, dict):
        return rpc_error(-32602, 'invalid_params', request_id)
    if 'id' not in message:
        if method in ('notifications/initialized', 'notifications/cancelled'):
            return '', 202
        return rpc_error(-32600, 'request_id_required', status=400)
    if method == 'initialize':
        if not all(k in params for k in ('protocolVersion', 'capabilities', 'clientInfo')):
            return rpc_error(-32602, 'invalid_initialize', request_id)
        result = {'protocolVersion': VERSION, 'capabilities': {'tools': {'listChanged': False}},
                  'serverInfo': {'name': 'MuseCenter', 'version': '1.0'}}
    elif method == 'ping':
        result = {}
    elif method == 'tools/list':
        result = {'tools': [{'name': name, 'description': name.replace('_', ' '),
                             'inputSchema': item['schema']} for name,item in registry().items()
                            if item['permission'] in ctx.permissions]}
    elif method == 'tools/call':
        name = params.get('name')
        if not isinstance(name, str) or name not in registry():
            return rpc_error(-32602, 'unknown_tool', request_id)
        try:
            output = execute(ctx, name, params.get('arguments', {}))
            record(ctx, name, 'success')
            db.session.commit()
            result = {'content': [{'type': 'text', 'text': json.dumps(output, ensure_ascii=False)}], 'isError': False}
        except Exception as exc:
            db.session.rollback()
            if isinstance(exc, AgentError):
                outcome = exc.code
            elif isinstance(exc, StaleDataError):
                outcome = 'version_conflict'
            elif isinstance(exc, (ValueError, TypeError, HTTPException)):
                outcome = 'invalid_arguments'
            else:
                outcome = 'internal_error'
            record(ctx, name, outcome)
            db.session.commit()
            result = {'content': [{'type': 'text', 'text': outcome}], 'isError': True}
    else:
        return rpc_error(-32601, 'method_not_found', request_id)
    return jsonify({'jsonrpc': '2.0', 'id': request_id, 'result': result})


def init_app(app):
    app.register_blueprint(bp)
    from app.mcp.scope_cli import legacy_library_scope
    app.cli.add_command(legacy_library_scope)
    from app.mcp_upload import init_app as init_upload
    init_upload(app)
