import contextlib,json,os,socket,sys,tempfile
from unittest.mock import patch
os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG']='1'
os.environ['MUSECENTER_HEALTH_MONITOR']='0'
sys.path.insert(0,os.environ['SEARCH_BACKEND_SOURCE'])
def forbidden(*a,**k): raise AssertionError('network forbidden')
with tempfile.TemporaryDirectory() as tmp, patch.object(socket.socket,'connect',forbidden), patch.object(socket,'getaddrinfo',forbidden),contextlib.redirect_stdout(sys.stderr):
 from app import create_app
 from app.extensions import db
 from app.models.media import MediaFile
 from app.models.user import User
 from app.utils.jwt import encode_token
 from config import Config
 class Isolated(Config):
  TESTING=True
  RATELIMIT_ENABLED=False
  SECRET_KEY='synthetic-search-only'
  SQLALCHEMY_DATABASE_URI='sqlite:///'+tmp.replace('\\','/')+'/fixture.db'
  CACHE_DIR=tmp+'/cache'
 app=create_app(Isolated)
 with app.app_context():
  db.session.add_all([User(id='a',role='user'),User(id='b',role='user')])
  songs=[MediaFile(source_id='synthetic',file_path='/never-read/'+str(i),title=title,artist='狸猫歌手',duration=100) for i,title in enumerate(['小猫','夜猫','黑猫','猫'])]
  db.session.add_all(songs);db.session.commit()
  tokens={x:encode_token(x,'user') for x in ['a','b']}
  ids=[str(s.id) for s in songs]
 client=app.test_client()
 def out(x):sys.__stdout__.write(json.dumps(x)+'\n');sys.__stdout__.flush()
 out({'ready':True,'tokens':tokens,'ids':ids})
 for i,line in enumerate(sys.stdin):
  assert i<60
  x=json.loads(line)
  r=client.open(x['path'],method=x.get('method','GET'),headers=x.get('headers',{}),data=x.get('body'))
  out({'status':r.status_code,'body':r.get_data(as_text=True)});r.close()
 with app.app_context():db.session.remove();db.engine.dispose()
