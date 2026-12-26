"""External music source binding & management endpoints (/api/external-sources).

Decouples optional third-party music API providers (starting with KuGouMusicApi)
from MuseCenter core so self-hosters can bind, test, or unbind them from Settings.
"""

from urllib.parse import urlparse

from flask import Blueprint, g, request

from app.extensions import db
from app.models.external_source import ExternalSourceConfig
from app.services import kugou_client
from app.utils.auth import require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("external_sources", __name__)

SUPPORTED_PROVIDERS = {
    "kugou": {
        "name": "酷狗音乐",
        "subtitle": "在线搜歌 · 评论 · 双轨伴奏 · 元数据刮削",
        "defaultBaseUrl": kugou_client.DEFAULT_KUGOU_URL,
    }
}


def _is_admin_request() -> bool:
    u = getattr(g, "user", None)
    if isinstance(u, dict):
        return (not u.get("is_anonymous")) and str(u.get("role") or "").lower() == "admin"
    return bool(u is not None and str(getattr(u, "role", "")).lower() == "admin")


def _validate_http_url(raw: str) -> str | None:
    url = (raw or "").strip().rstrip("/")
    if not url:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return url


def _serialize_kugou_provider(*, include_admin_fields: bool, check_live: bool = True) -> dict:
    meta = SUPPORTED_PROVIDERS["kugou"]
    binding = kugou_client.get_kugou_binding(use_cache=False)
    enabled = bool(binding.get("enabled"))
    base_url = binding.get("baseUrl") or ""
    cookies_file = binding.get("cookiesFile") or ""

    online = False
    latency_ms = None
    has_cookie = False
    error = None

    if enabled and base_url and check_live:
        probe = kugou_client.test_connection(base_url, cookies_file=cookies_file, real_ip=binding.get("realIp"))
        online = bool(probe.get("online"))
        latency_ms = probe.get("latencyMs")
        has_cookie = bool(probe.get("hasSessionCookie"))
        error = probe.get("error")
    elif enabled and base_url:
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
        payload["cookiesFile"] = cookies_file
        payload["defaultBaseUrl"] = meta["defaultBaseUrl"]
    return payload


@bp.route("", methods=["GET"])
def list_external_sources():
    probe = (request.args.get("probe", "1").strip().lower() not in ("0", "false", "no"))
    is_admin = _is_admin_request()
    providers = [
        _serialize_kugou_provider(include_admin_fields=is_admin, check_live=probe)
    ]
    return api_response(data={"list": providers})


@bp.route("/<string:provider>/test", methods=["POST"])
@require_role("admin")
def test_external_source(provider: str):
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error(f"不支持的外部源: {provider}", code=BizCode.PARAM_ERROR, http_status=400)

    body = request.get_json(silent=True) or {}
    clean_url = _validate_http_url(body.get("baseUrl") or "")
    if not clean_url:
        return api_error("请输入有效的 http:// 或 https:// 服务地址", code=BizCode.PARAM_ERROR, http_status=400)

    cookies_file = (body.get("cookiesFile") or "").strip() or None
    res = kugou_client.test_connection(clean_url, cookies_file=cookies_file)
    return api_response(data=res, message="连接成功" if res.get("online") else (res.get("error") or "连接失败"))


@bp.route("/<string:provider>", methods=["PUT"])
@require_role("admin")
def save_external_source(provider: str):
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error(f"不支持的外部源: {provider}", code=BizCode.PARAM_ERROR, http_status=400)

    body = request.get_json(silent=True) or {}
    enabled = bool(body.get("enabled", True))
    raw_url = (body.get("baseUrl") or "").strip()
    clean_url = _validate_http_url(raw_url) if raw_url else ""

    if enabled and not clean_url:
        return api_error("绑定外部源时必须填写有效的 http:// 或 https:// 服务地址", code=BizCode.PARAM_ERROR, http_status=400)

    row = db.session.get(ExternalSourceConfig, key)
    if row is None:
        row = ExternalSourceConfig(provider=key)
        db.session.add(row)

    extra = row.extra_dict()
    if "cookiesFile" in body:
        cf = (body.get("cookiesFile") or "").strip()
        if cf:
            extra["cookiesFile"] = cf
        else:
            extra.pop("cookiesFile", None)
    if "realIp" in body:
        ip = (body.get("realIp") or "").strip()
        if ip:
            extra["realIp"] = ip
        else:
            extra.pop("realIp", None)

    row.enabled = enabled
    row.base_url = clean_url or ""
    row.set_extra(extra)
    db.session.commit()

    kugou_client.invalidate_kugou_config_cache()
    info = _serialize_kugou_provider(include_admin_fields=True, check_live=enabled)
    return api_response(data=info, message="外部源已绑定" if enabled else "外部源已解绑")


@bp.route("/<string:provider>", methods=["DELETE"])
@require_role("admin")
def unbind_external_source(provider: str):
    key = provider.strip().lower()
    if key not in SUPPORTED_PROVIDERS:
        return api_error(f"不支持的外部源: {provider}", code=BizCode.PARAM_ERROR, http_status=400)

    row = db.session.get(ExternalSourceConfig, key)
    if row is None:
        row = ExternalSourceConfig(provider=key, enabled=False, base_url="")
        db.session.add(row)
    else:
        row.enabled = False
        row.base_url = ""
    db.session.commit()

    kugou_client.invalidate_kugou_config_cache()
    info = _serialize_kugou_provider(include_admin_fields=True, check_live=False)
    return api_response(data=info, message="已解除外部源绑定")
