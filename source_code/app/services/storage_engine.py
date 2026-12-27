
import os
import io
import time
import ftplib
import socket
from datetime import datetime
from pathlib import Path
from urllib.parse import urljoin, quote, unquote
from flask import Response, stream_with_context
from app.services.media_range import reader_response
from app.services.webdav_client import WebDAVClient as LegacyWebDAVClient

# Optional Import for SFTP
try:
    import paramiko
except ImportError:
    paramiko = None

# =========================================================================
#  Base Adapter Interface
# =========================================================================

class StorageAdapter:
    def __init__(self, config):
        self.config = config
        # v3.4.1 Standard: 'path' for Local/WebDAV/SMB subpath
        self.root_path = config.get('path', '/')
    
    def connect(self):
        """Verify connection. Returns (success: bool, latency: int, message: str)"""
        raise NotImplementedError

    def list_files(self, path):
        """
        Return list of dicts. Raises exception on error.
        Must return unique 'path' identifiers (URIs) to prevent DB collisions.
        """
        raise NotImplementedError
    
    def read_bytes(self, path, start=0, length=None):
        """Read bytes for metadata parsing."""
        raise NotImplementedError

    def get_stream_response(self, path, range_header=None):
        """Return a flask Response object with generator"""
        raise NotImplementedError

    def write_file(self, path, data):
        """Write file data to the given path. Returns (success: bool, message: str)."""
        raise NotImplementedError('this adapter does not support write')

    # --- Context Manager Support ---
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass

# =========================================================================
#  1. Local Adapter (Fixed: Correct Path Resolution)
# =========================================================================
class LocalAdapter(StorageAdapter):
    def connect(self):
        t0 = time.time()
        if not self.root_path: return False, 0, "Path is required"
        exists = os.path.exists(self.root_path)
        latency = int((time.time() - t0) * 1000)
        return (True, latency, "Connected") if exists else (False, latency, "Path does not exist")

    def _resolve_path(self, path_arg):
        """
        [Fix] Robust path resolution
        Scanner passes '/' initially. os.path.join(root, '/') returns '/' (System Root), which is WRONG.
        We must treat '/' as 'self.root_path'.
        """
        # 1. Normalize
        p = path_arg.replace('\\', '/')
        root = self.root_path.replace('\\', '/')

        # 2. If requesting root
        if p == '/' or p == '' or p == '.':
            return self.root_path

        # 3. If it's already an absolute path inside our root (recursion case)
        if os.path.isabs(p) and p.startswith(root):
            return p

        # 4. If it's relative, append carefully (strip leading slash to avoid root reset)
        return os.path.join(self.root_path, p.lstrip('/'))

    def list_files(self, path_arg):
        abs_path = self._resolve_path(path_arg)
        
        if not os.path.exists(abs_path):
             print(f"[Local] Path not found: {abs_path}")
             raise FileNotFoundError(f"Path not found: {abs_path}")

        items = []
        try:
            with os.scandir(abs_path) as it:
                for entry in it:
                    try:
                        stat = entry.stat()
                        is_dir = entry.is_dir()
                        name = entry.name
                        
                        # [Critical] Return ABSOLUTE PATH. 
                        # This ensures Local files have unique IDs compared to SMB (smb://...)
                        full_abs_path = os.path.abspath(entry.path).replace('\\', '/')
                        
                        items.append({
                            "name": name,
                            "path": full_abs_path,
                            "type": "dir" if is_dir else "file",
                            "size": stat.st_size if not is_dir else None,
                            "lastModified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                            "mimeType": "application/octet-stream"
                        })
                    except Exception as e:
                        continue
        except PermissionError:
            print(f"[Local] Permission denied: {abs_path}")
            # Don't crash scan, just return empty for this folder
            return []
            
        return items

    def read_bytes(self, path, start=0, length=None):
        abs_path = self._resolve_path(path)
        try:
            with open(abs_path, 'rb') as f:
                f.seek(start)
                if length is None: return f.read() 
                return f.read(length)
        except Exception:
            return None

    def get_stream_response(self, path, range_header=None):
        try:
            f = open(self._resolve_path(path), 'rb')
        except (FileNotFoundError, IsADirectoryError, PermissionError):
            return Response(status=404)
        try:
            size = os.fstat(f.fileno()).st_size
            def read_at(offset, length):
                f.seek(offset)
                return f.read(length)
            return reader_response(size, range_header, read_at, f.close)
        except Exception:
            f.close()
            raise

    def write_file(self, path, data):
        root = Path(self.root_path).resolve()
        full_path = Path(self._resolve_path(path)).resolve()
        if full_path == root or not full_path.is_relative_to(root):
            return False, 'destination outside storage root'
        full_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with full_path.open('xb') as f:
                f.write(data)
        except FileExistsError:
            return False, 'file already exists'
        return True, 'ok'

# =========================================================================
#  2. WebDAV Adapter (URI Prefix)
# =========================================================================
class WebDAVAdapter(StorageAdapter):
    def __init__(self, config):
        super().__init__(config)
        host = config.get('host')
        port = config.get('port', 443)
        secure = config.get('secure', True)
        username = config.get('username')
        password = config.get('password')
        skip_cert_verify = bool(config.get('skipCertVerify', False))
        root = config.get('root', '/')
        if not root.startswith('/'): root = '/' + root
        self.service_root = root if root.endswith('/') else root + '/'
        
        scheme = 'https' if secure else 'http'
        base_url = f"{scheme}://{host}:{port}{root}"
        self.client = LegacyWebDAVClient({
            'baseUrl': base_url,
            'username': username,
            'password': password,
            'skipCertVerify': skip_cert_verify,
        })
        
        # URI Prefix for Uniqueness
        self.uri_prefix = f"webdav://{host}"
        
        # [Fix] Sanitize root_path
        self._sanitize_root_path()

    def _sanitize_root_path(self):
        self.root_path = self.root_path.replace('\\', '/')
        if self.root_path.startswith(self.uri_prefix):
             self.root_path = self.root_path[len(self.uri_prefix):]
        if not self.root_path.startswith('/'):
            self.root_path = '/' + self.root_path

    def _wrap_path(self, raw_path):
        if not raw_path.startswith('webdav://'):
            # clean double slash if raw_path starts with /
            return f"{self.uri_prefix}/{raw_path.lstrip('/')}"
        return raw_path

    def _unwrap_path(self, uri_path):
        if uri_path.startswith(self.uri_prefix):
             # webdav://host/path/to/file -> /path/to/file
             p = uri_path[len(self.uri_prefix):]
             if not p.startswith('/'): p = '/' + p
             return p
        return uri_path

    def canonical_path(self, path):
        """Return the stable source-qualified path used by MediaFile records."""
        if path.startswith(self.uri_prefix):
            return path
        return self._wrap_path(self.root_path.rstrip('/') + '/' + path.lstrip('/'))

    def connect(self):
        t0 = time.time()
        try:
            self.client.list_files('/') 
            return True, int((time.time() - t0) * 1000), "Connected"
        except Exception as e:
            return False, 0, str(e)

    def check_health(self):
        """Use the bounded, fresh-connection probe reserved for health checks."""
        return self.client.check_health()

    def list_files(self, path):
        target = self._unwrap_path(path)
        
        if target == '/' or not target: target = self.root_path
        if not target.startswith('/'): target = '/' + target
        
        if self.service_root != '/' and target.startswith(self.service_root):
            target = target[len(self.service_root):]
        if not target: target = '/'

        raw_items = self.client.list_files(target)
        
        # Wrap paths in result
        for item in raw_items:
            item['path'] = self._wrap_path(item['path'])
            
        return raw_items

    def read_bytes(self, path, start=0, length=None):
        target = self._unwrap_path(path)
        if not target.startswith('/'): target = '/' + target
        if self.service_root != '/' and target.startswith(self.service_root):
            target = target[len(self.service_root):]
        return self.client.get_file_bytes(target, start, length + start if length else None)

    def get_stream_response(self, path, range_header=None):
        target = self._unwrap_path(path)
        if not target.startswith('/'): target = '/' + target
        if self.service_root != '/' and target.startswith(self.service_root):
            target = target[len(self.service_root):]
        return self.client.get_file_stream(target, range_header)

    def write_file(self, path, data):
        target = self.root_path.rstrip('/') + '/' + path.lstrip('/')
        return self.client.put_file(target, data)

# =========================================================================
#  3. SMB Adapter (URI Prefix + Sanitization)
# =========================================================================
class SMBAdapter(StorageAdapter):
    def __init__(self, config):
        super().__init__(config)
        self.server_name = config.get('host') 
        self.share_name = config.get('share')
        self.username = config.get('username')
        self.password = config.get('password')
        self.port = int(config.get('port', 445))
        self.domain = config.get('workgroup', '') or config.get('domain', '')
        
        self.uri_prefix = f"smb://{self.server_name}/{self.share_name}"
        
        # [Fix] Sanitize root_path (User might paste full URL or UNC)
        self._sanitize_root_path()

    def _sanitize_root_path(self):
        # 1. Normalize slashes
        self.root_path = self.root_path.replace('\\', '/')
        
        # 2. Strip Protocol Prefix (smb://host/share)
        if self.uri_prefix and self.root_path.startswith(self.uri_prefix):
             self.root_path = self.root_path[len(self.uri_prefix):]
             
        # 3. Strip UNC-style Prefix converted to forward slashes (//host/share)
        # e.g. //192.168.1.1/Share/music
        unc_prefix = f"//{self.server_name}/{self.share_name}"
        if self.root_path.startswith(unc_prefix):
             self.root_path = self.root_path[len(unc_prefix):]

        # 4. Ensure leading slash
        if not self.root_path.startswith('/'):
            self.root_path = '/' + self.root_path

    def _unwrap_path(self, uri_path):
        if uri_path.startswith(self.uri_prefix):
             p = uri_path[len(self.uri_prefix):]
             return p
        return uri_path

    def _get_conn(self):
        try:
            from smb.SMBConnection import SMBConnection
            client_name = socket.gethostname()
            if not self.server_name: return None
            conn = SMBConnection(self.username, self.password, client_name, self.server_name, domain=self.domain, use_ntlm_v2=True, is_direct_tcp=(self.port != 139))
            if conn.connect(self.server_name, self.port, timeout=5): return conn
            return None
        except Exception as e:
            print(f"[SMB] Connect Error: {e}")
            return None

    def connect(self):
        t0 = time.time()
        conn = self._get_conn()
        latency = int((time.time() - t0) * 1000)
        if conn:
            conn.close()
            return True, latency, "Connected"
        return False, latency, "Connection Failed"

    def list_files(self, path):
        conn = self._get_conn()
        if not conn: raise Exception("Could not connect to SMB")

        rel_path = self._unwrap_path(path)

        try:
            if not self.share_name:
                shares = conn.listShares(timeout=5)
                items = [{"name": s.name, "path": f"/{s.name}", "type": "share", "mimeType": "directory"} 
                        for s in shares if not s.name.endswith('$') and s.type == 0]
                return items
            
            # [Refined Logic] Join root_path and rel_path cleanly
            # root_path is now sanitized to /path/to/music
            # rel_path is /sub/folder or /
            target = os.path.join(self.root_path, rel_path.lstrip('/')).replace('\\', '/')
            if not target.startswith('/'): target = '/' + target
            
            # Normalize for pysmb (it usually handles / fine, but let's be sure)
            full_path = os.path.normpath(target).replace('\\', '/')

            files = conn.listPath(self.share_name, full_path, timeout=5)
            items = []
            for f in files:
                if f.filename in ['.', '..']: continue
                
                # Create Unique URI Path
                file_rel_path = os.path.join(rel_path, f.filename).replace('\\', '/')
                uri_path = f"{self.uri_prefix}/{file_rel_path.lstrip('/')}"
                
                items.append({
                    "name": f.filename,
                    "path": uri_path,
                    "type": "dir" if f.isDirectory else "file",
                    "size": f.file_size if not f.isDirectory else None,
                    "lastModified": datetime.fromtimestamp(f.last_write_time).isoformat(),
                    "mimeType": "application/octet-stream"
                })
            return items
        finally:
            conn.close()

    def read_bytes(self, path, start=0, length=None):
        conn = self._get_conn()
        if not conn: return None
        
        rel_path = self._unwrap_path(path)
        full_path = os.path.normpath(os.path.join(self.root_path, rel_path.lstrip('/'))).replace('\\', '/')
        if not full_path.startswith('/'): full_path = '/' + full_path
        
        bio = io.BytesIO()
        try:
            l = length if length is not None else -1
            try:
                conn.retrieveFileFromOffset(self.share_name, full_path, bio, offset=start, max_length=l, timeout=30)
            except:
                if start == 0:
                    bio.seek(0); bio.truncate(0)
                    conn.retrieveFile(self.share_name, full_path, bio, timeout=30)
                    if length: return bio.getvalue()[:length]
            return bio.getvalue()
        except: return None
        finally: conn.close()

    def get_stream_response(self, path, range_header=None):
        rel_path = self._unwrap_path(path)
        full_path = os.path.normpath(os.path.join(self.root_path, rel_path.lstrip('/'))).replace('\\', '/')
        if not full_path.startswith('/'):
            full_path = '/' + full_path
        conn = self._get_conn()
        if conn is None:
            return Response(status=503)
        closed = False
        def close():
            nonlocal closed
            if not closed:
                closed = True
                conn.close()
        try:
            attributes = conn.getAttributes(self.share_name, full_path, timeout=15)
            if attributes.isDirectory:
                close()
                return Response(status=404)
            def read_at(offset, length):
                bio = io.BytesIO()
                conn.retrieveFileFromOffset(self.share_name, full_path, bio,
                                            offset=offset, max_length=length, timeout=15)
                return bio.getvalue()
            return reader_response(attributes.file_size, range_header, read_at, close)
        except Exception:
            close()
            raise

# =========================================================================
#  4. FTP Adapter (URI Prefix)
# =========================================================================
class FTPAdapter(StorageAdapter):
    def __init__(self, config):
        super().__init__(config)
        self.host = config.get('host')
        self.port = config.get('port', 21)
        self.username = config.get('username')
        self.password = config.get('password')
        self.uri_prefix = f"ftp://{self.host}:{self.port}"
        self._sanitize_root_path()
        
    def _sanitize_root_path(self):
        self.root_path = self.root_path.replace('\\', '/')
        if self.root_path.startswith(self.uri_prefix):
             self.root_path = self.root_path[len(self.uri_prefix):]
        if not self.root_path.startswith('/'):
            self.root_path = '/' + self.root_path

    def _unwrap_path(self, uri_path):
        if uri_path.startswith(self.uri_prefix):
             return uri_path[len(self.uri_prefix):]
        return uri_path

    def _get_ftp(self):
        ftp = ftplib.FTP()
        ftp.connect(self.host, self.port, timeout=5)
        ftp.login(self.username, self.password)
        try: ftp.encoding = "utf-8"
        except: pass
        return ftp

    def connect(self):
        t0 = time.time()
        try:
            ftp = self._get_ftp(); ftp.quit()
            return True, int((time.time() - t0) * 1000), "Connected"
        except Exception as e: return False, 0, str(e)

    def list_files(self, path):
        ftp = None
        items = []
        rel_path = self._unwrap_path(path)
        
        try:
            ftp = self._get_ftp()
            target_path = os.path.join(self.root_path, rel_path.lstrip('/')).replace('\\', '/')
            try:
                for name, facts in ftp.mlsd(target_path):
                    if name in ['.', '..']: continue
                    is_dir = facts.get('type') == 'dir'
                    
                    file_rel = os.path.join(rel_path, name).replace('\\', '/')
                    uri_path = f"{self.uri_prefix}/{file_rel.lstrip('/')}"
                    
                    items.append({
                        "name": name,
                        "path": uri_path,
                        "type": "dir" if is_dir else "file",
                        "size": int(facts.get('size', 0)) if not is_dir else None,
                        "mimeType": "application/octet-stream"
                    })
            except ftplib.error_perm:
                for f in ftp.nlst(target_path):
                    name = os.path.basename(f)
                    file_rel = os.path.join(rel_path, name).replace('\\', '/')
                    uri_path = f"{self.uri_prefix}/{file_rel.lstrip('/')}"
                    items.append({"name": name, "path": uri_path, "type": "file", "size": 0, "mimeType": "application/octet-stream"})
        except Exception as e:
            raise e
        finally:
            if ftp: 
                try: ftp.quit()
                except: ftp.close()
        return items
    
    def read_bytes(self, path, start=0, length=None):
        return None 

    def get_stream_response(self, path, range_header=None):
         return Response("FTP Stream Not Implemented", 501)

# =========================================================================
#  5. SFTP Adapter (URI Prefix + Exceptions)
# =========================================================================
class SFTPAdapter(StorageAdapter):
    def __init__(self, config):
        super().__init__(config)
        self.host = config.get('host')
        self.port = int(config.get('port', 22))
        self.username = config.get('username')
        self.password = config.get('password')
        if not paramiko: raise ImportError("Paramiko not installed")
        
        self.uri_prefix = f"sftp://{self.host}:{self.port}"
        self._sanitize_root_path()
        
        self._session_transport = None
        self._session_sftp = None
        self._is_session_active = False
        
    def _sanitize_root_path(self):
        self.root_path = self.root_path.replace('\\', '/')
        if self.root_path.startswith(self.uri_prefix):
             self.root_path = self.root_path[len(self.uri_prefix):]
        if not self.root_path.startswith('/'):
            self.root_path = '/' + self.root_path

    def _unwrap_path(self, uri_path):
        if uri_path.startswith(self.uri_prefix):
             return uri_path[len(self.uri_prefix):]
        return uri_path

    def __enter__(self):
        try:
            self._session_transport, self._session_sftp = self._create_connection()
            self._is_session_active = True
        except Exception as e:
            print(f"[SFTP] Session Init Failed: {e}")
            self._is_session_active = False
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self._close_session()

    def _create_connection(self):
        transport = paramiko.Transport((self.host, self.port))
        transport.connect(username=self.username, password=self.password)
        sftp = paramiko.SFTPClient.from_transport(transport)
        return transport, sftp

    def _get_active_sftp(self):
        if self._is_session_active and self._session_sftp:
            return self._session_transport, self._session_sftp, False
        t, s = self._create_connection()
        return t, s, True

    def _close_session(self):
        if self._session_sftp: 
            try: self._session_sftp.close()
            except: pass
        if self._session_transport: 
            try: self._session_transport.close()
            except: pass
        self._is_session_active = False

    def connect(self):
        t0 = time.time()
        try:
            t, s = self._create_connection()
            s.close(); t.close()
            return True, int((time.time() - t0) * 1000), "Connected"
        except Exception as e:
            return False, 0, str(e)

    def list_files(self, path):
        transport, sftp = None, None
        should_close = True
        items = []
        
        rel_path = self._unwrap_path(path)
        
        try:
            transport, sftp, should_close = self._get_active_sftp()
            target_path = os.path.join(self.root_path, rel_path.lstrip('/')).replace('\\', '/')
            if not target_path: target_path = '/'

            for attr in sftp.listdir_attr(target_path):
                name = attr.filename
                if name in ['.', '..']: continue
                import stat
                is_dir = stat.S_ISDIR(attr.st_mode)
                
                file_rel = os.path.join(rel_path, name).replace('\\', '/')
                uri_path = f"{self.uri_prefix}/{file_rel.lstrip('/')}"
                
                items.append({
                    "name": name,
                    "path": uri_path,
                    "type": "dir" if is_dir else "file",
                    "size": attr.st_size if not is_dir else None,
                    "lastModified": datetime.fromtimestamp(attr.st_mtime).isoformat(),
                    "mimeType": "application/octet-stream"
                })
        except Exception as e:
            print(f"[SFTP] List Error on '{rel_path}': {e}")
            raise e 
        finally:
            if should_close:
                if sftp: sftp.close()
                if transport: transport.close()
        return items

    def read_bytes(self, path, start=0, length=None):
        transport, sftp, should_close = None, None, True
        rel_path = self._unwrap_path(path)
        try:
            transport, sftp, should_close = self._get_active_sftp()
            full_path = os.path.join(self.root_path, rel_path.lstrip('/')).replace('\\', '/')
            
            with sftp.open(full_path, 'rb') as f:
                f.seek(start)
                if length is None: return f.read()
                return f.read(length)
        except Exception as e:
            print(f"[SFTP] Read Error on '{path}': {e}")
            return None
        finally:
            if should_close and sftp: sftp.close(); transport.close()

    def get_stream_response(self, path, range_header=None):
        rel_path = self._unwrap_path(path)
        full_path = os.path.join(self.root_path, rel_path.lstrip('/')).replace('\\', '/')
        t, s, f = None, None, None
        closed = False
        def close():
            nonlocal closed
            if closed:
                return
            closed = True
            try:
                if f is not None:
                    f.close()
            finally:
                try:
                    if s is not None:
                        s.close()
                finally:
                    if t is not None:
                        t.close()
        try:
            # Bound connect/auth/read; the general metadata/session path is unchanged.
            t, s = self._create_stream_connection()
            f = s.open(full_path, 'rb')
            f.settimeout(15)
            size = f.stat().st_size
            def read_at(offset, length):
                f.seek(offset)
                return f.read(length)
            return reader_response(size, range_header, read_at, close)
        except Exception:
            close()
            raise

    def _create_stream_connection(self):
        sock = socket.create_connection((self.host, self.port), timeout=5)
        transport = None
        try:
            transport = paramiko.Transport(sock)
            transport.banner_timeout = 15
            transport.handshake_timeout = 15
            transport.auth_timeout = 15
            transport.channel_timeout = 15
            transport.connect(username=self.username, password=self.password)
            sftp = paramiko.SFTPClient.from_transport(transport)
            sftp.get_channel().settimeout(15)
            return transport, sftp
        except Exception:
            if transport is not None:
                transport.close()
            sock.close()
            raise

# =========================================================================
#  Factory
# =========================================================================
class StorageEngine:
    @staticmethod
    def get_adapter(source_type, config):
        s_type = str(source_type).lower().strip()
        if s_type == 'webdav': return WebDAVAdapter(config)
        elif s_type == 'local': return LocalAdapter(config)
        elif s_type == 'smb': return SMBAdapter(config)
        elif s_type == 'ftp': return FTPAdapter(config)
        elif s_type == 'sftp': return SFTPAdapter(config)
        else: raise ValueError(f"Unsupported storage type: {source_type}")
