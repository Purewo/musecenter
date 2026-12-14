
import os
import base64
from cryptography.fernet import Fernet
from flask import current_app
from itsdangerous import URLSafeTimedSerializer, SignatureExpired, BadSignature

# 注意：生产环境中，SECRET_KEY 应从环境变量获取且足够复杂
# 这里为了演示，如果配置中没有定义专门的 SALT，则使用 SECRET_KEY 派生
# 更好的做法是使用 cryptography 的 Fernet

def _get_cipher_suite():
    secret_key = (
        current_app.config.get('STORAGE_ENCRYPT_KEY')
        or current_app.config.get('SECRET_KEY')
    )
    if not secret_key:
        raise ValueError("STORAGE_ENCRYPT_KEY / SECRET_KEY is missing in app config")

    key = base64.urlsafe_b64encode(secret_key.ljust(32)[:32].encode())
    return Fernet(key)

def encrypt_password(plaintext):
    """加密密码"""
    if not plaintext:
        return None
    cipher_suite = _get_cipher_suite()
    encrypted_bytes = cipher_suite.encrypt(plaintext.encode('utf-8'))
    return encrypted_bytes.decode('utf-8')

def decrypt_password(encrypted_text):
    """解密密码"""
    if not encrypted_text:
        return None
    cipher_suite = _get_cipher_suite()
    try:
        decrypted_bytes = cipher_suite.decrypt(encrypted_text.encode('utf-8'))
        return decrypted_bytes.decode('utf-8')
    except Exception as e:
        print(f"[Crypto] Decryption failed: {e}")
        return None

def mask_password(text):
    """脱敏显示"""
    if not text:
        return None
    return "******"

# =========================================================================
#  Preview Token Logic (v3.5.7)
# =========================================================================

def generate_preview_token(data, expiration=600):
    """
    生成带有有效期的预览 Token
    Args:
        data (dict): 包含 type, config, path 的字典
        expiration (int): 有效期秒数，默认 10 分钟
    """
    secret_key = current_app.config.get('SECRET_KEY')
    s = URLSafeTimedSerializer(secret_key)
    # 序列化并签名
    return s.dumps(data, salt='preview-token-salt')

def verify_preview_token(token, max_age=600):
    """
    验证预览 Token
    Args:
        token (str): 签名后的 Token
        max_age (int): 最大有效期秒数
    Returns:
        dict: 解码后的 data，如果无效或过期返回 None
    """
    secret_key = current_app.config.get('SECRET_KEY')
    s = URLSafeTimedSerializer(secret_key)
    try:
        data = s.loads(token, salt='preview-token-salt', max_age=max_age)
        return data
    except (SignatureExpired, BadSignature):
        return None
