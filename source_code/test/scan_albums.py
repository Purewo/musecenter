
import sys
import os
import re
from collections import defaultdict
from sqlalchemy import func

# ==========================================
#  Configuration
# ==========================================
current_dir = os.path.dirname(os.path.abspath(__file__))
project_root = os.path.dirname(os.path.dirname(current_dir))
music_pkg_path = os.path.join(project_root, 'music')

if music_pkg_path not in sys.path:
    sys.path.append(music_pkg_path)

try:
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
except ImportError as e:
    print("Error: Could not import flask app.")
    raise e

app = create_app()

def split_artists(artist_str):
    """(Same logic as API) Split artist string"""
    if not artist_str: return []
    pattern = r'[;,/&]|(?:\s+feat\.?\s+)|(?:\s+ft\.?\s+)|(?:\s+with\s+)'
    parts = re.split(pattern, artist_str, flags=re.IGNORECASE)
    results = set()
    for p in parts:
        clean = p.strip()
        if clean and clean.lower() != 'unknown artist':
            results.add(clean)
    return list(results)

def scan_database_by_artist():
    """扫描并按单独歌手聚合"""
    with app.app_context():
        db_path = app.config.get('SQLALCHEMY_DATABASE_URI')
        print(f"\n🎵 Connected to Database: {db_path}")
        print("🔍 Scanning in [ARTIST COLLECTION MODE]:")
        print("   Logic: Splitting 'Artist' field (e.g. 'A, B' -> A & B)")
        print("-" * 80)

        # 1. 获取所有数据
        all_data = db.session.query(MediaFile.artist, MediaFile.title).filter(
            MediaFile.artist != None,
            MediaFile.artist != ""
        ).all()

        # 2. 聚合
        stats = defaultdict(list)
        for art_str, title in all_data:
            individuals = split_artists(art_str)
            for ind in individuals:
                stats[ind].append(title)

        # 3. 排序 (按歌曲数量)
        sorted_artists = sorted(stats.items(), key=lambda x: len(x[1]), reverse=True)
        
        # 4. 打印
        print(f"{'#':<4} | {'Count':<6} | {'Artist Name'}")
        print("-" * 80)
        
        count_valid = 0
        for idx, (artist, songs) in enumerate(sorted_artists):
            if len(songs) < 2: continue # 过滤掉只有1首歌的
            
            print(f"{idx+1:<4} | {len(songs):<6} | {artist}")
            count_valid += 1
            
            # 打印前几首歌名示意
            # for s in songs[:2]:
            #    print(f"       - {s}")

        print("-" * 80)
        print(f"✅ Found {count_valid} artist collections (>= 2 songs).")

if __name__ == "__main__":
    scan_database_by_artist()
