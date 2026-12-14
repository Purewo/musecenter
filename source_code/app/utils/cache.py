import os
import tempfile
import hashlib
import base64
from collections import OrderedDict
from threading import RLock
from flask import current_app, has_app_context


def _cache_base():
    if has_app_context() and current_app.config.get('CACHE_DIR'):
        return os.path.abspath(current_app.config['CACHE_DIR'])
    return os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'cache')


COVER_EXTENSIONS = ['jpg', 'png', 'jpeg']
DEFAULT_COVER_SCOPE = ('embedded', 'songs')


def get_cache_root():
    """获取封面缓存根目录绝对路径，不存在则创建"""
    cache_dir = os.path.join(_cache_base(), 'covers')
    os.makedirs(cache_dir, exist_ok=True)
    return cache_dir


def get_lyrics_cache_root():
    """获取歌词缓存根目录绝对路径，不存在则创建"""
    cache_dir = os.path.join(_cache_base(), 'lyrics', 'manual')
    os.makedirs(cache_dir, exist_ok=True)
    return cache_dir


def save_lyrics_file(content: str) -> str | None:
    """保存歌词文本到缓存，返回 MD5 ID。"""
    if not content or not content.strip():
        return None
    data = content.encode('utf-8')
    md5_hash = hashlib.md5(data).hexdigest()
    cache_dir = get_lyrics_cache_root()
    file_path = os.path.join(cache_dir, f"{md5_hash}.lrc")
    # Publish complete bytes atomically; never expose a truncated manual lyric.
    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(dir=cache_dir, delete=False) as f:
            temporary_path = f.name
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temporary_path, file_path)
    finally:
        if temporary_path and os.path.exists(temporary_path):
            os.unlink(temporary_path)
    return md5_hash


def get_lyrics_path(lyrics_id: str) -> str | None:
    """根据 lyrics_id 获取歌词文件绝对路径，不存在返回 None。"""
    if not lyrics_id:
        return None
    cache_dir = get_lyrics_cache_root()
    file_path = os.path.join(cache_dir, f"{lyrics_id}.lrc")
    return file_path if os.path.exists(file_path) else None


def read_lyrics_file(lyrics_id: str, max_bytes: int | None = None) -> str | None:
    """读取歌词文件内容，不存在返回 None。"""
    path = get_lyrics_path(lyrics_id)
    if not path:
        return None
    if max_bytes is not None:
        with open(path, 'rb') as f:
            content = f.read(max_bytes + 1)
        if len(content) > max_bytes:
            raise ValueError('Lyric content too large')
        # Match text-mode universal newlines on every platform.
        return content.decode('utf-8').replace('\r\n', '\n').replace('\r', '\n')
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()


def get_cache_path(source='embedded', entity='songs'):
    """获取分层缓存目录绝对路径，不存在则创建"""
    cache_dir = os.path.join(get_cache_root(), source, entity)
    os.makedirs(cache_dir, exist_ok=True)
    return cache_dir


def _save_cover_bytes(file_data, ext='jpg', source='embedded', entity='songs'):
    md5_hash = hashlib.md5(file_data).hexdigest()
    filename = f"{md5_hash}.{ext}"
    cache_dir = get_cache_path(source, entity)
    file_path = os.path.join(cache_dir, filename)

    if not os.path.exists(file_path):
        with open(file_path, 'wb') as f:
            f.write(file_data)

    return md5_hash


def save_cover_to_cache(base64_data, source='embedded', entity='songs'):
    """
    将 Base64 图片保存到本地缓存
    Args:
        base64_data: 形如 "data:image/jpeg;base64,/9j/4AAQ..." 的字符串
    Returns:
        cover_id (str): 文件的唯一标识 (MD5 hash)，如果保存失败返回 None
    """
    if not base64_data or ',' not in base64_data:
        return None

    try:
        header, encoded = base64_data.split(',', 1)
        ext = 'jpg'
        if 'image/png' in header:
            ext = 'png'
        elif 'image/jpeg' in header:
            ext = 'jpg'

        file_data = base64.b64decode(encoded)
        return _save_cover_bytes(file_data, ext=ext, source=source, entity=entity)
    except Exception as e:
        print(f"[Cache Error] Failed to save cover: {e}")
        return None


def save_cover_file(file_storage, source='manual', entity='songs'):
    """将上传文件保存到本地缓存，返回 cover_id"""
    if not file_storage:
        return None

    content_type = (file_storage.content_type or '').lower()
    ext = 'jpg'
    if 'png' in content_type:
        ext = 'png'
    elif 'jpeg' in content_type or 'jpg' in content_type:
        ext = 'jpg'
    else:
        filename = (file_storage.filename or '').lower()
        if filename.endswith('.png'):
            ext = 'png'
        elif filename.endswith('.jpeg') or filename.endswith('.jpg'):
            ext = 'jpg'

    file_data = file_storage.read()
    if not file_data:
        return None
    return _save_cover_bytes(file_data, ext=ext, source=source, entity=entity)


_cover_paths = OrderedDict()
_cover_paths_lock = RLock()


def clear_cover_path_cache():
    with _cover_paths_lock:
        _cover_paths.clear()


def get_cover_absolute_path(cover_id):
    """根据 cover_id 查找本地文件绝对路径（兼容新旧目录结构）"""
    root = get_cache_root()
    key = (root, cover_id)
    with _cover_paths_lock:
        cached = _cover_paths.pop(key, None)
        if cached and os.path.isfile(cached):
            _cover_paths[key] = cached
            return cached

    def remember(path):
        with _cover_paths_lock:
            _cover_paths[key] = path
            while len(_cover_paths) > 512:
                _cover_paths.popitem(last=False)
        return path

    # Probe existing write scopes directly; preserve recursive compatibility for
    # older layouts. Cache positive locations only: newly appearing images must
    # become available immediately, without a negative-cache timeout.
    for directory in [('embedded', 'songs'), ('manual', 'songs'), ('remote', 'songs'), ('folder', 'songs'), ()]:
        for ext in COVER_EXTENSIONS:
            path = os.path.join(root, *directory, f'{cover_id}.{ext}')
            if os.path.isfile(path):
                return remember(path)

    for current_root, _, files in os.walk(root):
        for ext in COVER_EXTENSIONS:
            filename = f"{cover_id}.{ext}"
            if filename in files:
                return remember(os.path.join(current_root, filename))

    legacy_dir = root
    for ext in COVER_EXTENSIONS:
        filename = f"{cover_id}.{ext}"
        file_path = os.path.join(legacy_dir, filename)
        if os.path.exists(file_path):
            return file_path

    return None
