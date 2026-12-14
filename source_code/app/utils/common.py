
from flask import jsonify

class BizCode:
    SUCCESS = 20000
    PARAM_ERROR = 40001
    NOT_FOUND = 40002
    AUTH_EXPIRED = 41001
    NO_PERMISSION = 41003
    SOURCE_OFFLINE = 50001
    AUTH_FAILED = 50002
    FILE_MISSING = 50003
    SCAN_BUSY = 51001
    RATE_LIMITED = 42900
    SERVER_ERROR = 50000

def api_response(data=None, message="success", code=BizCode.SUCCESS, http_status=200):
    """
    通用API响应生成器 (Updated for v3.5.0 Standard)
    遵循 { "code": 20000, "message": "success", "data": ... } 结构。
    """
    response = {
        "code": code,
        "message": message,
        "data": data,
    }
    return jsonify(response), http_status

def api_error(message="Error", code=BizCode.SERVER_ERROR, http_status=400):
    """
    通用API错误响应生成器。
    """
    return api_response(data=None, message=message, code=code, http_status=http_status)
