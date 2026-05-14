import io
import base64
import re
from mutagen import File
from mutagen.flac import FLAC
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4, AtomDataType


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
        if isinstance(audio, MP4) and "covr" in audio.tags:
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
        "title": filename,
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
                if filename.lower().endswith('.flac'):
                    audio = FLAC(file_obj)
                elif filename.lower().endswith('.mp3'):
                    audio = MP3(file_obj)
                elif filename.lower().endswith('.m4a'):
                    audio = MP4(file_obj)
            except:
                pass

        if audio:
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

                # 记录 codec
                if isinstance(audio, FLAC):
                    meta["codec"] = "flac"
                elif isinstance(audio, MP3):
                    meta["codec"] = "mp3"
                elif isinstance(audio, MP4):
                    meta["codec"] = "m4a"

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
