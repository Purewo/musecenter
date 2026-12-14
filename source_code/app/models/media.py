
from app.extensions import db
from datetime import datetime
from sqlalchemy import case, func
from sqlalchemy.ext.hybrid import hybrid_property
from app.utils.metadata import audio_format_info


class MediaFile(db.Model):
    """
    本地媒体库表：存储从 WebDAV 扫描下来的文件及其元数据
    """
    __tablename__ = 'media_file'
    # [v3.5.0] Fix Data Pollution: Path is not unique globally, only unique per source.
    __table_args__ = (
        db.UniqueConstraint('source_id', 'file_path', name='uix_source_path'),
    )

    id = db.Column(db.Integer, primary_key=True)

    # 核心定位信息
    source_id = db.Column(db.String(64), nullable=False, default='default-id')
    # [v3.5.0] Removed unique=True to allow same path in different sources
    file_path = db.Column(db.String(1024), nullable=False, index=True)
    file_name = db.Column(db.String(256))
    file_size = db.Column(db.Integer)
    mime_type = db.Column(db.String(64))

    # ID3/FLAC 元数据
    title = db.Column(db.String(256), index=True)
    artist = db.Column(db.String(256), index=True)
    album = db.Column(db.String(256), index=True)
    year = db.Column(db.String(32))
    genre = db.Column(db.String(64))

    # 新增音轨号，用于专辑排序
    track_number = db.Column(db.Integer, default=0)

    # 技术参数
    duration = db.Column(db.Integer, default=0)
    bitrate = db.Column(db.Integer, default=0)
    sample_rate = db.Column(db.Integer, default=0)
    bits_per_sample = db.Column(db.Integer, default=0)
    channels = db.Column(db.Integer, default=0)
    codec = db.Column(db.String(32))

    # 封面 ID (自动来源缓存文件的 Hash)
    cover_id = db.Column(db.String(64), index=True)
    # 手动上传封面 ID（优先级高于自动来源）
    manual_cover_id = db.Column(db.String(64), index=True)
    # 封面来源：manual / embedded / folder / remote / none
    cover_source = db.Column(db.String(32), default='none', index=True)

    # Immutable restore references; assets live in the DB, outside the cover cache.
    original_cover_asset_id = db.Column(db.String(64))
    first_upload_cover_asset_id = db.Column(db.String(64))
    # A pre-upgrade manual override proves past uploads, not which was first.
    first_upload_baseline_unknown = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    cover_mode = db.Column(db.String(16), nullable=False, default='legacy', server_default='legacy')
    cover_version = db.Column(db.Integer, nullable=False, default=1, server_default='1')
    __mapper_args__ = {'version_id_col': cover_version}

    # 歌词
    manual_lyrics_id = db.Column(db.String(64), nullable=True)
    lyrics_source = db.Column(db.String(32), default='none')

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self, source_meta_map=None):
        """
        转为 JSON 友好的字典 (v3.5.2 Enhanced Schema)
        Args:
            source_meta_map (dict): {source_id: {'status':..., 'type':...}} 映射表
        """
        # [v3.4.2] Dynamic Availability & Source Type Calculation
        is_available = True
        source_type = 'local' # Default to local if unknown

        if source_meta_map:
            meta = source_meta_map.get(self.source_id)
            if meta:
                # 兼容旧代码传入纯 status 字符串的情况
                if isinstance(meta, dict):
                    status = meta.get('status', 'offline')
                    source_type = meta.get('type', 'local')
                else:
                    status = meta
                
                is_available = (status == 'connected')
            else:
                # Source ID 不在 map 中，说明已被删除或离线
                is_available = False

        effective_cover_id = self.effective_cover_id
        effective_cover_source = self.effective_cover_source
        audio_format, audio_format_source = audio_format_info(self.codec, self.file_name)

        return {
            "id": str(self.id),  # [Strict] 必须转为 String
            "title": self.title or self.file_name,
            "artist": self.artist or "Unknown Artist",
            "album": self.album or "Unknown Album",
            "genre": self.genre,
            "year": self.year,
            "trackNumber": self.track_number,
            "duration": self.duration,
            "coverUrl": f"/api/library/covers/{effective_cover_id}" if effective_cover_id else None,
            "coverSource": effective_cover_source,
            "coverVersion": self.cover_version,
            "coverState": self.cover_mode,
            "sourceId": self.source_id, 
            "sourceType": source_type, # [v3.5.2] UI Icon: local/webdav/smb
            "isAvailable": is_available, 
            "codec": self.codec,
            "audioFormat": audio_format,
            "audioFormatSource": audio_format_source,
            "bitrate": self.bitrate,
            "sampleRate": self.sample_rate,
            "size": self.file_size
        }

    @hybrid_property
    def effective_cover_id(self):
        if self.cover_mode == 'cleared':
            return None
        return self.manual_cover_id or self.cover_id or self.original_cover_asset_id

    @effective_cover_id.expression
    def effective_cover_id(cls):
        return case((cls.cover_mode == 'cleared', None), else_=func.coalesce(
            func.nullif(cls.manual_cover_id, ''), func.nullif(cls.cover_id, ''), cls.original_cover_asset_id))

    @property
    def effective_cover_source(self):
        if not self.effective_cover_id:
            return 'none'
        if self.cover_mode == 'original':
            return 'embedded'
        if self.manual_cover_id:
            return 'manual'
        return (self.cover_source or 'embedded') if self.cover_id else 'embedded'
