import io
import base64
import re
from mutagen import File
from mutagen.flac import FLAC
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4, AtomDataType
from mutagen.wave import WAVE


# codec is a legacy format field: in particular, m4a describes a container,
# not a claim that the audio stream is AAC (it may contain ALAC).
_FORMAT_LABELS = {
    'flac': 'FLAC', 'mp3': 'MP3', 'm4a': 'M4A', 'wav': 'WAV',
    'aac': 'AAC', 'alac': 'ALAC', 'ogg': 'OGG', 'opus': 'OPUS',
    'aiff': 'AIFF', 'wma': 'WMA',
}
_FORMAT_ALIASES = {'wave': 'wav', 'mp4': 'm4a', 'aif': 'aiff'}
# Only extensions accepted by the current scan/upload entry points can be
# used as historical filename declarations. Never derive from a stream URL.
_FILENAME_FORMATS = {'flac', 'mp3', 'm4a', 'wav'}


def filename_title_fallback(filename):
    """Remove one supported trailing audio suffix only from a fallback title."""
    stem, separator, suffix = filename.rpartition('.')
    if separator and stem and suffix.lower() in _FILENAME_FORMATS:
        return stem
    return filename


def normalize_audio_codec(value):
    if not isinstance(value, str):
        return None
    value = value.strip().lower()
    value = _FORMAT_ALIASES.get(value, value)
    return value if value in _FORMAT_LABELS else None


def merge_audio_codec(current, detected):
    """An unrecognized/failed parse must not erase existing format data."""
    return normalize_audio_codec(detected) or current


def audio_format_info(codec, filename):
    """Resolve a display label without I/O; filename fallback is not verified."""
    normalized = normalize_audio_codec(codec)
    if normalized:
        return _FORMAT_LABELS[normalized], 'codec'
    if isinstance(filename, str):
        # file_name must be a basename, not a path, URL or query string.
        if not any(c in filename for c in '/\\:?#\r\n'):
            suffix = filename.rsplit('.', 1)[-1].lower() if '.' in filename else ''
            if suffix in _FILENAME_FORMATS:
                return _FORMAT_LABELS[suffix], 'filename'
    return None, 'unknown'


def extract_cover(audio):
    """
    [核心代码] 自动提取封面 BASE64
    支持 FLAC / MP3 / M4A (由用户提供的高效逻辑)
    """
    try:
        # --- FLAC 封面 ---
        if isinstance(audio, FLAC) and audio.pictures:
            pic = audio.pictures[0]
            return f"data:{pic.mime};base64," + base64.b64encode(pic.data).decode()

        # --- MP3 ID3 封面 ---
        # 遍历 tags 寻找 APIC 帧，兼容性最强
        if hasattr(audio, "tags") and audio.tags:
            for frame in audio.tags.values():
                if hasattr(frame, "FrameID") and frame.FrameID.startswith("APIC"):
                    return f"data:{frame.mime};base64," + base64.b64encode(frame.data).decode()

        # --- MP4/M4A 封面 ---
        if isinstance(audio, MP4) and audio.tags and "covr" in audio.tags:
            covers = audio.tags["covr"]
            if covers:
                cover = covers[0]
                mime = "image/jpeg" if cover.imageformat == AtomDataType.JPG else "image/png"
                return f"data:{mime};base64," + base64.b64encode(bytes(cover)).decode()

    except Exception as e:
        print(f"[Cover Extract Error] {e}")

    return None


def parse_audio_metadata(file_bytes, filename):
    """
    解析音频元数据 (完整旗舰版)
    包含: 基础信息 + 发烧参数(位深度/声道) + 封面
    """
    if not file_bytes:
        return {}

    file_obj = io.BytesIO(file_bytes)

    # 初始化字段
    meta = {
        "title": filename_title_fallback(filename),
        "artist": "Unknown Artist",
        "album": "Unknown Album",
        "year": "",
        "genre": "",
        "trackNumber": 0,
        "duration": 0,
        "bitrate": 0,
        "sampleRate": 0,
        "bitsPerSample": 0,  # 24bit / 16bit
        "channels": 0,  # 2 (Stereo)
        "codec": "unknown",
        "coverBase64": None
    }

    try:
        # 1. 自动加载音频对象
        # mutagen.File 能够智能识别文件头，返回对应的 FLAC/MP3/MP4 对象
        audio = File(file_obj)

        # 如果自动识别失败，尝试强制指定格式（处理文件头不标准的情况）
        if audio is None:
            try:
                file_obj.seek(0)
                if filename.lower().endswith('.flac'):
                    audio = FLAC(file_obj)
                elif filename.lower().endswith('.mp3'):
                    audio = MP3(file_obj)
                elif filename.lower().endswith('.m4a'):
                    audio = MP4(file_obj)
                elif filename.lower().endswith('.wav'):
                    audio = WAVE(file_obj)
            except:
                pass

        if audio is not None:
            # Mutagen audio objects without tags can be false-y despite having
            # valid stream information. Identify format independently of tags.
            for audio_type, codec in ((FLAC, 'flac'), (MP3, 'mp3'),
                                      (MP4, 'm4a'), (WAVE, 'wav')):
                if isinstance(audio, audio_type):
                    meta['codec'] = codec
                    break
            # --- A. 提取技术参数 ---
            if hasattr(audio, 'info'):
                meta["duration"] = int(audio.info.length) if audio.info.length else 0
                meta["bitrate"] = int(audio.info.bitrate / 1000) if hasattr(audio.info, 'bitrate') else 0

                if hasattr(audio.info, 'sample_rate'):
                    meta["sampleRate"] = audio.info.sample_rate

                if hasattr(audio.info, 'channels'):
                    meta["channels"] = audio.info.channels

                if hasattr(audio.info, 'bits_per_sample'):
                    meta["bitsPerSample"] = audio.info.bits_per_sample

            # --- B. 提取封面 (调用您的代码) ---
            meta["coverBase64"] = extract_cover(audio)

            # --- C. 提取文本标签 (兼容性处理) ---
            tags = audio.tags or {}

            def get_val(keys):
                for k in keys:
                    v = tags.get(k)
                    if v:
                        return str(v[0]) if isinstance(v, list) else str(v)
                return None

            # 标题
            t = get_val(['TIT2', 'title', '©nam'])
            if t: meta["title"] = t

            # 歌手
            a = get_val(['TPE1', 'artist', '©ART'])
            if a: meta["artist"] = a

            # 专辑
            al = get_val(['TALB', 'album', '©alb'])
            if al: meta["album"] = al

            # 年份
            y = get_val(['TDRC', 'TYER', 'date', 'year', '©day'])
            if y: meta["year"] = y

            # 流派
            g = get_val(['TCON', 'genre', '©gen'])
            if g: meta["genre"] = g

            # 音轨号
            tr = get_val(['TRCK', 'tracknumber', '©trk', 'trkn'])
            if tr:
                try:
                    # 处理 "4/12" 这种格式，只取前面的 4
                    val_str = str(tr).split('/')[0]
                    # 提取纯数字
                    digit = re.search(r'\d+', val_str)
                    if digit:
                        meta["trackNumber"] = int(digit.group())
                except:
                    pass

    except Exception as e:
        print(f"[Metadata Error] Critical parsing error: {e}")

    return meta
