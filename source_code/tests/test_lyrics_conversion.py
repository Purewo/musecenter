import syncedlyrics
from opencc import OpenCC

# 初始化转换器：'t2s' 表示 Traditional to Simplified (繁体 -> 简体)
cc = OpenCC('t2s')

import re


def clean_lrc(lrc_text):
    if not lrc_text: return ""
    lines = lrc_text.split('\n')
    cleaned_lines = []

    # 常见的垃圾关键词
    blacklist = ["更多歌词", "搜索公众号", "制作：", "QQ：", "www."]

    for line in lines:
        # 必须包含时间轴 [xx:xx
        if not re.search(r'\[\d{2}:\d{2}', line):
            continue

        # 过滤包含垃圾关键词的行
        if any(keyword in line for keyword in blacklist):
            continue

        cleaned_lines.append(line)

    return '\n'.join(cleaned_lines)

def get_lyrics_simplified(track_name, artist_name):
    # 1. 获取原始歌词 (可能含有繁体)
    lrc_content = syncedlyrics.search(f"{track_name} {artist_name}", providers=["NetEase", "Musixmatch", "LRCLIB"])
    print(lrc_content)
    if lrc_content:
        # 2. 核心步骤：直接转换整个字符串
        # OpenCC 会自动跳过时间轴 [00:12.34] 和英文，只处理中文字符
        simplified_lrc = cc.convert(lrc_content)
        return simplified_lrc
    return None


# 测试
# 假设搜到了繁体的《海闊天空》
lrc = get_lyrics_simplified("学猫叫", "")
print(lrc)