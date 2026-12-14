
import sys
import os
from sqlalchemy import func, distinct, text

# ==========================================
#  配置环境路径 (确保能导入 app)
# ==========================================
current_dir = os.path.dirname(os.path.abspath(__file__))
# 假设脚本在 music/t.txt，项目根目录就是当前目录
# 如果运行报错找不到 app，请尝试调整这里的路径
sys.path.append(current_dir)

try:
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
except ImportError:
    # 尝试退一级目录 (如果是在 music/ 子目录下运行)
    parent_dir = os.path.dirname(current_dir)
    sys.path.append(parent_dir)
    try:
        from app import create_app
        from app.extensions import db
        from app.models.media import MediaFile
    except ImportError as e:
        print("❌ Error: 无法导入 Flask App，请确保你在 music/ 目录下运行此脚本: python t.txt")
        raise e

app = create_app()

def generate_all_albums():
    """
    全量扫描数据库，生成符合“歌手专辑”定义的列表
    逻辑：
    1. 只要专辑名 (Album) 相同，就视为同一张专辑 (忽略 Feat 歌手差异)。
    2. 严格排除 'Unknown Album' 和 'Unknown Artist'。
    3. 专辑内必须包含 >= 2 首不同标题的歌。
    """
    with app.app_context():
        db_path = app.config.get('SQLALCHEMY_DATABASE_URI')
        print(f"\n🎹 正在连接数据库: {db_path}")
        print("🔍 开始全量扫描专辑 (Logic: GroupBy Album Only)...")
        print("-" * 100)

        # -------------------------------------------------------------------
        # 核心查询逻辑
        # -------------------------------------------------------------------
        query = db.session.query(
            MediaFile.album,
            func.min(MediaFile.artist).label('representative_artist'), # 取一个歌手名作为代表
            func.count(distinct(MediaFile.title)).label('song_count')
        ).filter(
            MediaFile.album != None,
            MediaFile.album != "",
            func.trim(MediaFile.album) != "",
            # 1. 严格过滤 Unknown Album (忽略大小写)
            func.lower(MediaFile.album) != "unknown album",
            # 2. 严格过滤 Unknown Artist (防止垃圾数据聚合)
            func.lower(MediaFile.artist) != "unknown artist"
        ).group_by(
            MediaFile.album  # <--- 关键修改：只按专辑名分组，不同歌手的同名专辑会被合并
        ).having(
            func.count(distinct(MediaFile.title)) >= 2  # 至少2首不同的歌
        ).order_by(
            func.count(distinct(MediaFile.title)).desc()
        ).all()

        if not query:
            print("⚠️ 未找到符合条件的专辑。请检查：")
            print("   1. 数据库是否有数据？(POST /api/library/scan)")
            print("   2. 是否所有歌的 Album 字段都是 'Unknown Album'？")
            return

        print(f"✅ 扫描完成！共发现 {len(query)} 张有效专辑：\n")
        
        # 格式化输出
        print(f"{'#':<4} | {'Count':<6} | {'Artist (Rep)':<30} | {'Album Name'}")
        print("-" * 100)

        for idx, (album, artist, count) in enumerate(query):
            # 截断过长的字符串以便显示整齐
            disp_album = (album[:40] + '..') if len(album) > 40 else album
            disp_artist = (artist[:28] + '..') if len(artist) > 28 else artist
            
            print(f"{idx+1:<4} | {count:<6} | {disp_artist:<30} | {disp_album}")
        
        print("-" * 100)
        print("💡 说明: 'Artist (Rep)' 是该专辑下字母排序第一的歌手，实际专辑可能包含该歌手与其他人的合作曲目。")

if __name__ == "__main__":
    generate_all_albums()
