
from app.extensions import db
import json
from datetime import datetime
from app.utils.crypto import encrypt_password, decrypt_password, mask_password

class StorageSource(db.Model):
    """
    存储源表：记录 WebDAV, SMB, FTP, Local 等挂载信息
    """
    __tablename__ = 'storage_source'

    id = db.Column(db.String(36), primary_key=True)  # UUID
    name = db.Column(db.String(50), nullable=False)
    type = db.Column(db.String(20), nullable=False)  # webdav, smb, ftp, local
    status = db.Column(db.String(20), default='offline') # connected, offline, error
    
    # 存储加密后的 JSON 配置字符串
    config_json = db.Column(db.Text, nullable=False)
    
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    last_check_at = db.Column(db.DateTime, nullable=True)
    last_error = db.Column(db.String(512), nullable=True)

    @property
    def config(self):
        """获取解密后的配置对象 (Internal use)"""
        try:
            data = json.loads(self.config_json)
            if 'password' in data and data['password']:
                # 在内存中解密密码供连接使用
                data['password'] = decrypt_password(data['password'])
            return data
        except Exception:
            return {}

    @config.setter
    def config(self, value):
        """设置配置对象 (自动加密密码)"""
        if isinstance(value, dict):
            # 深拷贝以防修改原引用
            data = value.copy()
            if 'password' in data and data['password']:
                # 加密入库
                data['password'] = encrypt_password(data['password'])
            self.config_json = json.dumps(data)
        else:
            self.config_json = "{}"

    def to_dict(self, safe=True):
        """
        Safe serialization
        safe=True: Mask password (Set to None per v3.4.1 spec)
        """
        try:
            cfg = json.loads(self.config_json)
            if safe and 'password' in cfg:
                # v3.4.1 Requirement: "password 必须设为 null"
                cfg['password'] = None
            elif not safe and 'password' in cfg:
                cfg['password'] = decrypt_password(cfg['password'])
        except:
            cfg = {}

        return {
            "id": self.id,
            "name": self.name,
            "type": self.type,
            "status": self.status,
            "config": cfg,
            "lastCheckAt": self.last_check_at.isoformat() if self.last_check_at else None,
            "lastError": self.last_error,
        }
