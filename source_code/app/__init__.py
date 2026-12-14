import os
import re
import sys
import traceback
from flask import Flask
from config import Config
from app.extensions import db, migrate, limiter
from app.services.database_bootstrap import initialize_defaults, initialize_legacy_database
from flask_cors import CORS


_PIONEER_ORIGIN_RE = re.compile(
    r"^https?://(?:[A-Za-z0-9-]+\.)*pioneer\.fan(?::\d+)?$",
    re.IGNORECASE,
)


# Windows GBK 控制台无法编码 emoji/CJK 之外的非 GBK 字符。
# 一旦 print() 抛 UnicodeEncodeError 又被业务的 except 吞掉，会变成
# 看不见的"幽灵错误"（曾导致 /api/player/stream 返回 502）。
# 在导入时把 stdout/stderr 切到 UTF-8 + errors='replace'，从源头杜绝。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError, OSError):
        pass


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)
    cors_origins = [_PIONEER_ORIGIN_RE, *app.config.get('CORS_ORIGINS', [])]

    # [CORS Fix] 全局禁用严格斜杠检查
    app.url_map.strict_slashes = False

    # Preserve existing origins and allow explicitly configured preview origins.
    CORS(
        app,
        resources={r"/*": {"origins": cors_origins}},
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
        allow_headers=["Authorization", "Content-Type", "Range", "Accept", "X-Requested-With"],
        expose_headers=["Accept-Ranges", "Content-Length", "Content-Range", "Content-Disposition"],
        supports_credentials=False,
        send_wildcard=False,
        automatic_options=True,
        vary_header=True,
    )

    db.init_app(app)
    migrate.init_app(app, db)
    limiter.init_app(app)

    # 注册蓝图
    register_blueprints(app)

    with app.app_context():
        from app.models import user, playlist, media, storage, metadata_audit, upload_history, scan_state  # noqa: F401

        if app.config.get('AUTO_CREATE_SCHEMA', True):
            initialize_legacy_database()

    from app.services.health_scheduler import start_health_scheduler
    start_health_scheduler(app)

    @app.route('/api/health')
    def health_check():
        from app.utils.common import api_response
        return api_response(data={"status": "online"}, message="Backend is running")

    # [Auth] 解析 Authorization 头并写入 g.user，匿名兜底为 default-user
    @app.before_request
    def _auth_load_user():
        from flask import request
        if request.method == 'OPTIONS':
            return
        from app.utils.auth import load_current_user
        load_current_user()

    # [Observability + CORS Fallback] 统一补请求统计与兜底跨域头
    @app.after_request
    def _obs_after_request(response):
        try:
            from flask import request
            from app.api.observability import tick_request, record_error
            ok = response.status_code < 400
            tick_request(ok=ok)
            if not ok:
                record_error(request.path, request.method, response.status_code, response.status)
        except Exception:
            pass

        from flask import request
        origin = request.headers.get('Origin')
        if origin and (_PIONEER_ORIGIN_RE.fullmatch(origin) or origin in app.config.get('CORS_ORIGINS', [])):
            response.headers.setdefault('Access-Control-Allow-Origin', origin)
            response.headers.setdefault('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
            response.headers.setdefault(
                'Access-Control-Allow-Headers',
                'Authorization, Content-Type, Range, Accept, X-Requested-With',
            )
            response.headers.setdefault(
                'Access-Control-Expose-Headers',
                'Accept-Ranges, Content-Length, Content-Range, Content-Disposition',
            )
            response.headers.setdefault('Access-Control-Max-Age', '86400')
            response.headers.add('Vary', 'Origin')
        else:
            for header in (
                'Access-Control-Allow-Origin',
                'Access-Control-Allow-Methods',
                'Access-Control-Allow-Headers',
                'Access-Control-Expose-Headers',
                'Access-Control-Max-Age',
            ):
                response.headers.pop(header, None)
        return response

    @app.errorhandler(Exception)
    def _obs_exception_handler(e):
        from flask import request
        from werkzeug.exceptions import HTTPException
        from app.api.observability import tick_request, record_error

        if isinstance(e, HTTPException):
            # 保持原始 HTTP 状态码（如 404），由 after_request 统一计数/记录
            return e

        tick_request(ok=False)
        record_error(request.path, request.method, 500, str(e))
        raise e

    @app.errorhandler(429)
    def _rate_limit_handler(e):
        from app.utils.common import api_response, BizCode
        return api_response(code=BizCode.RATE_LIMITED, message='too many requests', http_status=429)

    @app.route('/<path:_path>', methods=['OPTIONS'])
    def _cors_preflight(_path):
        from app.utils.common import api_response
        return api_response(data=None, message='ok')

    return app


def register_blueprints(app):
    api_dir = os.path.join(os.path.dirname(__file__), 'api')

    # 定义严格的路由前缀映射
    prefix_map = {
        "home": "/api/home",
        "library": "/api/library",
        "metadata_editor": "/api/library",
        "lyrics": "/api/lyrics",
        "player": "/api/player",
        "shares": "/api/shares",
        "search": "/api/search",
        "playlist": "/api/playlists",
        "user": "/api/user",
        "album": "/api/albums",
        "storage": "/api/storage",
        "openapi_docs": "/api/openapi",
        "observability": "/api/ops",
        "auth": "/api/auth",
        "admin": "/api/admin"
    }

    print(">>> Registering Blueprints (Strict Mode):")
    for filename in os.listdir(api_dir):
        if filename.endswith('.py') and not filename.startswith('__'):
            module_name = filename[:-3]

            if module_name == 'cloud_source':
                continue

            try:
                module = __import__(f'app.api.{module_name}', fromlist=['bp'])

                # [Root Cause Fix] 强制重置 Blueprint 内部定义的 url_prefix
                # 不管 library.py 里写了什么，这里将其清空，完全由 app.register_blueprint 接管
                if hasattr(module.bp, 'url_prefix') and module.bp.url_prefix:
                    module.bp.url_prefix = None

                target_prefix = prefix_map.get(module_name)

                if target_prefix:
                    app.register_blueprint(module.bp, url_prefix=target_prefix)
                    print(f"   - [{module_name}] -> {target_prefix}")
                else:
                    app.register_blueprint(module.bp)
                    print(f"   - [{module_name}] -> / (No Prefix Defined)")

            except Exception as e:
                print(f"   ! CRITICAL: FAILED to load [{module_name}]")
                # 打印详细堆栈，方便排查 import 错误
                traceback.print_exc()
                raise RuntimeError(f'Failed to register API module: {module_name}') from e
