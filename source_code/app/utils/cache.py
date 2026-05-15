import os
import hashlib
import base64


COVER_EXTENSIONS = ['jpg', 'png', 'jpeg']
DEFAULT_COVER_SCOPE = ('embedded', 'songs')


def get_cache_root():
    """获取封面缓存根目录绝对路径，不存在则创建"""
    base_dir = os.path.abspath(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
    cache_dir = os.path.join(base_dir, 'cache', 'covers')
    os.makedirs(cache_dir, exist_ok=True)
    return cache_dir


def get_lyrics_cache_root():
    """获取歌词缓存根目录绝对路径，不存在则创建"""
    base_dir = os.path.abspath(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
    cache_dir = os.path.join(base_dir, 'cache', 'lyrics', 'manual')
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
    if not os.path.exists(file_path):
        with open(file_path, 'w', encoding='utf-8') as f:
            f.write(content)
    return md5_hash


def get_lyrics_path(lyrics_id: str) -> str | None:
    """根据 lyrics_id 获取歌词文件绝对路径，不存在返回 None。"""
    if not lyrics_id:
        return None
    cache_dir = get_lyrics_cache_root()
    file_path = os.path.join(cache_dir, f"{lyrics_id}.lrc")
    return file_path if os.path.exists(file_path) else None


def read_lyrics_file(lyrics_id: str) -> str | None:
    """读取歌词文件内容，不存在返回 None。"""
    path = get_lyrics_path(lyrics_id)
    if not path:
        return None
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


def get_cover_absolute_path(cover_id):
    """根据 cover_id 查找本地文件绝对路径（兼容新旧目录结构）"""
    root = get_cache_root()

    for current_root, _, files in os.walk(root):
        for ext in COVER_EXTENSIONS:
            filename = f"{cover_id}.{ext}"
            if filename in files:
                return os.path.join(current_root, filename)

    legacy_dir = root
    for ext in COVER_EXTENSIONS:
        filename = f"{cover_id}.{ext}"
        file_path = os.path.join(legacy_dir, filename)
        if os.path.exists(file_path):
            return file_path

    return None
