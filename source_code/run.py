
from app import create_app

app = create_app()

if __name__ == '__main__':
    # 开启 debug 模式方便开发调试
    if 'WEBDAV_CONFIG' in app.config:
        print(f"Starting server... WebDAV Target: {app.config['WEBDAV_CONFIG']['baseUrl']}")
    else:
        print("Starting server... (WebDAV config not found)")

    # 允许 host='0.0.0.0' 以便局域网访问
    app.run(debug=True, host='0.0.0.0', port=5003)
