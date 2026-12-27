"""External music source binding & management endpoints (/api/external-sources).

Decouples optional third-party music API providers (starting with KuGouMusicApi)
from MuseCenter core so self-hosters can bind, test, or unbind them from Settings.
"""

from flask import Blueprint, request

from app.extensions import db
from app.models.external_source import ExternalSourceConfig
from app.services import kugou_client
from app.services.kugou_access import owner_id
from app.utils.auth import require_auth, require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("external_sources", __name__)

SUPPORTED_PROVIDERS = {
    "kugou": {
        "name": "酷狗音乐",
        "subtitle": "在线搜歌 · 评论 · 双轨伴奏 · 元数据刮削",
        "defaultBaseUrl": kugou_client.DEFAULT_KUGOU_URL,
    }
}


@bp.after_request
def _private_response(response):
    response.headers["Cache-Control"] = "no-store"
    response.vary.add("Authorization")
    return response


def _serialize_kugou_provider(*, include_admin_fields: bool, check_live: bool = True) -> dict:
    meta = SUPPORTED_PROVIDERS["kugou"]
    binding = kugou_client.get_kugou_binding()
    enabled = bool(binding.get("enabled"))
    base_url = binding.get("baseUrl") or ""
    cookies_file = binding.get("cookiesFile") or ""

    online = False
    latency_ms = None
    has_cookie = False
    error = None

    if enabled and base_url and check_live:
        probe = kugou_client.test_connection(base_url)
        online = bool(probe.get("online"))
        latency_ms = probe.get("latencyMs")
        has_cookie = bool(probe.get("hasSessionCookie"))
        error = probe.get("error")
    elif enabled and base_url and include_admin_fields:
        has_cookie = bool(kugou_client.load_cookie_header(cookies_file))

    payload = {
        "provider": "kugou",
        "name": meta["name"],
        "subtitle": meta["subtitle"],
        "bound": enabled,
        "enabled": enabled,
        "online": online,
        "latencyMs": latency_ms,
        "hasSessionCookie": has_cookie,
        "error": error,
    }
    if include_admin_fields:
        payload["baseUrl"] = base_url
        payload["defaultBaseUrl"] = kugou_client.configured_provider_url() or meta["defaultBaseUrl"]
    return payload


def _should_probe():
    return request.args.get("probe", "1").strip().lower() not in ("0", "false", "no")


@bp.route("", methods=["GET"])
@require_auth
def list_external_sources():
    if not owner_id():
        return api_response(data={"list": []})
    is_admin = bool(owner_id(admin=True))
    providers = [
        _serialize_kugou_provider(include_admin_fields=is_admin, check_live=is_admin and _should_probe())
    ]
    return api_response(data={"list": providers})


@bp.route("/<string:provider>/test", methods=["POST"])
@require_role("admin")
def test_external_source(provider: str):
    if not owner_id(admin=True):
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error("不支持的外部源", code=BizCode.PARAM_ERROR, http_status=400)

    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict):
        return api_error("a JSON object is required", code=BizCode.PARAM_ERROR, http_status=400)
    clean_url = kugou_client.approved_provider_url(body.get("baseUrl") or "")
    if not clean_url:
        return api_error("地址须匹配服务端配置的本机酷狗服务", code=BizCode.PARAM_ERROR, http_status=400)

    res = kugou_client.test_connection(clean_url)
    return api_response(data=res, message="连接成功" if res.get("online") else (res.get("error") or "连接失败"))


@bp.route("/<string:provider>", methods=["PUT"])
@require_role("admin")
def save_external_source(provider: str):
    if not owner_id(admin=True):
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error("不支持的外部源", code=BizCode.PARAM_ERROR, http_status=400)

    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict) or not isinstance(body.get("enabled", True), bool):
        return api_error("enabled must be a JSON boolean", code=BizCode.PARAM_ERROR, http_status=400)
    enabled = body.get("enabled", True)
    clean_url = kugou_client.approved_provider_url(body.get("baseUrl"))

    if enabled and not clean_url:
        return api_error("地址须匹配服务端配置的本机酷狗服务", code=BizCode.PARAM_ERROR, http_status=400)

    row = db.session.get(ExternalSourceConfig, key)
    if row is None:
        row = ExternalSourceConfig(provider=key)
        db.session.add(row)

    row.enabled = enabled
    row.base_url = clean_url if enabled else ""
    db.session.commit()

    info = _serialize_kugou_provider(include_admin_fields=True, check_live=enabled and _should_probe())
    return api_response(data=info, message="外部源已绑定" if enabled else "外部源已解绑")


@bp.route("/<string:provider>", methods=["DELETE"])
@require_role("admin")
def unbind_external_source(provider: str):
    if not owner_id(admin=True):
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error("不支持的外部源", code=BizCode.PARAM_ERROR, http_status=400)

    row = db.session.get(ExternalSourceConfig, key)
    if row is None:
        row = ExternalSourceConfig(provider=key, enabled=False, base_url="")
        db.session.add(row)
    else:
        row.enabled = False
        row.base_url = ""
    db.session.commit()

    info = _serialize_kugou_provider(include_admin_fields=True, check_live=False)
    return api_response(data=info, message="已解除外部源绑定")
