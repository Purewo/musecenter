import os
import traceback
from flask import Flask
from config import Config
from app.extensions import db
from flask_cors import CORS


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    # [CORS Fix] 全局禁用严格斜杠检查
    app.url_map.strict_slashes = False

    # [CORS Fix] 测试阶段默认全开放，避免前端联调被预检/自定义头阻塞
    CORS(
        app,
        resources={r"/*": {"origins": "*"}},
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
        allow_headers=["*"],
        expose_headers=["*"],
        supports_credentials=False,
        send_wildcard=True,
        automatic_options=True,
        vary_header=False,
    )

    db.init_app(app)

    # 注册蓝图
    register_blueprints(app)

    with app.app_context():
        # 确保所有模型都被导入
        from app.models import user, playlist, media, storage, metadata_audit  # noqa: F401

        db.create_all()

        # [Auto-Migration]
        try:
            from sqlalchemy import text
            with db.engine.connect() as conn:
                # Patch 1: MediaFile track_number / manual_cover_id / cover_source
                res = conn.execute(text("PRAGMA table_info(media_file)")).fetchall()
                if res:
                    col_names = [r[1] for r in res]
                    if 'track_number' not in col_names:
                        conn.execute(text("ALTER TABLE media_file ADD COLUMN track_number INTEGER DEFAULT 0"))
                        conn.commit()
                    if 'manual_cover_id' not in col_names:
                        conn.execute(text("ALTER TABLE media_file ADD COLUMN manual_cover_id VARCHAR(64)"))
                        conn.commit()
                    if 'cover_source' not in col_names:
                        conn.execute(text("ALTER TABLE media_file ADD COLUMN cover_source VARCHAR(32) DEFAULT 'none'"))
                        conn.commit()

                # Patch 2: Playlist sort_order
                res_pl = conn.execute(text("PRAGMA table_info(playlist)")).fetchall()
                if res_pl:
                    pl_cols = [r[1] for r in res_pl]
                    if 'sort_order' not in pl_cols:
                        conn.execute(text("ALTER TABLE playlist ADD COLUMN sort_order INTEGER DEFAULT 0"))
                        conn.commit()

                # Patch 3: Fix Unique Constraint
                try:
                    conn.execute(text("DROP INDEX IF EXISTS ix_media_file_file_path"))
                except Exception:
                    pass

                try:
                    conn.execute(
                        text("CREATE UNIQUE INDEX IF NOT EXISTS uix_source_path ON media_file (source_id, file_path)"))
                    conn.commit()
                except Exception as e:
                    pass

        except Exception as e:
            print(f">>> [DB Patch Warning] {e}")

        # 创建默认用户
        default_user = db.session.get(user.User, 'default-user')
        if not default_user:
            default_user = user.User(id='default-user', nickname='MusicLover', vip_level=1)
            db.session.add(default_user)
            db.session.commit()

    @app.route('/api/health')
    def health_check():
        from app.utils.common import api_response
        return api_response(data={"status": "online"}, message="Backend is running")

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

        response.headers['Access-Control-Allow-Origin'] = '*'
        response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = '*'
        response.headers['Access-Control-Expose-Headers'] = '*'
        response.headers['Access-Control-Max-Age'] = '86400'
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
        "lyrics": "/api/lyrics",
        "player": "/api/player",
        "search": "/api/search",
        "playlist": "/api/playlists",
        "user": "/api/user",
        "album": "/api/albums",
        "storage": "/api/storage",
        "openapi_docs": "/api/openapi",
        "observability": "/api/ops"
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
