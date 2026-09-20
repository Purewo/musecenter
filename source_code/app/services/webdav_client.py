
import requests
import xml.etree.ElementTree as ET
from urllib.parse import urljoin, quote, unquote, urlparse
from flask import current_app
import logging
import email.utils
import socket
import threading
import time
from datetime import datetime
from socket import timeout as SocketTimeout

from urllib3.connection import HTTPConnection, HTTPSConnection
from urllib3.connectionpool import HTTPConnectionPool, HTTPSConnectionPool
from urllib3.poolmanager import PoolManager
from urllib3.exceptions import (
    NameResolutionError,
    ConnectTimeoutError,
    NewConnectionError,
)
from requests.adapters import HTTPAdapter

# 设置日志以便调试
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


# ============================================================================
# Happy Eyeballs (RFC 8305): 同时尝试 IPv4 与 IPv6，先连上者胜出。
# 解决域名同时配置 A/AAAA 但仅 IPv4 实际可达时，requests 默认走 IPv6 卡 ~15s
# 才回退 IPv4 的问题。
# ============================================================================

_DNS_CACHE: dict = {}
_DNS_CACHE_LOCK = threading.Lock()
_DNS_CACHE_TTL = 300  # 解析结果缓存 5 分钟
_HAPPY_EYEBALLS_DELAY = 0.25  # 启动下一族尝试前的等待 (秒)


def _resolve_interleaved(host: str, port: int):
    """getaddrinfo 后按 v6/v4 交错排列，IPv6 先发起。"""
    key = (host, port)
    now = time.time()
    with _DNS_CACHE_LOCK:
        cached = _DNS_CACHE.get(key)
        if cached and cached[1] > now:
            return cached[0]
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    v6 = [i for i in infos if i[0] == socket.AF_INET6]
    v4 = [i for i in infos if i[0] == socket.AF_INET]
    interleaved = []
    while v6 or v4:
        if v6:
            interleaved.append(v6.pop(0))
        if v4:
            interleaved.append(v4.pop(0))
    with _DNS_CACHE_LOCK:
        _DNS_CACHE[key] = (interleaved, now + _DNS_CACHE_TTL)
    return interleaved


def happy_eyeballs_connect(address, timeout=None, source_address=None, socket_options=None):
    host, port = address
    if isinstance(host, str) and host.startswith('[') and host.endswith(']'):
        host = host[1:-1]

    # IP 字面量直接走标准 socket，无需赛跑
    for af in (socket.AF_INET, socket.AF_INET6):
        try:
            socket.inet_pton(af, host)
            return socket.create_connection((host, port), timeout, source_address or ('', 0))
        except (OSError, ValueError):
            continue

    addr_infos = _resolve_interleaved(host, port)
    if not addr_infos:
        raise socket.gaierror(f'getaddrinfo returned empty for {host}')

    if len(addr_infos) == 1:
        family, socktype, proto, _, sa = addr_infos[0]
        s = socket.socket(family, socktype, proto)
        try:
            if socket_options:
                for opt in socket_options:
                    s.setsockopt(*opt)
            if source_address:
                s.bind(source_address)
            if timeout is not None:
                s.settimeout(timeout)
            s.connect(sa)
            return s
        except Exception:
            s.close()
            raise

    winner = {'sock': None}
    errors = []
    state_lock = threading.Lock()
    success_event = threading.Event()
    spawned_sockets = []

    def attempt(info):
        family, socktype, proto, _, sa = info
        s = None
        try:
            s = socket.socket(family, socktype, proto)
            with state_lock:
                spawned_sockets.append(s)
            if socket_options:
                for opt in socket_options:
                    s.setsockopt(*opt)
            if source_address:
                s.bind(source_address)
            if timeout is not None:
                s.settimeout(timeout)
            s.connect(sa)
            with state_lock:
                if winner['sock'] is None:
                    winner['sock'] = s
                    success_event.set()
                    return
            try:
                s.close()
            except OSError:
                pass
        except Exception as e:
            with state_lock:
                errors.append(e)
            if s is not None:
                try:
                    s.close()
                except OSError:
                    pass

    deadline = (time.time() + timeout) if timeout else None
    threads = []
    for idx, info in enumerate(addr_infos):
        if success_event.is_set():
            break
        if idx > 0:
            success_event.wait(_HAPPY_EYEBALLS_DELAY)
            if success_event.is_set():
                break
        t = threading.Thread(target=attempt, args=(info,), daemon=True)
        t.start()
        threads.append(t)

    remaining = None
    if deadline:
        remaining = max(0.05, deadline - time.time())
    success_event.wait(remaining)

    sock = winner['sock']
    if sock is None:
        with state_lock:
            for s in spawned_sockets:
                try:
                    s.close()
                except OSError:
                    pass
        if errors:
            raise errors[-1]
        raise SocketTimeout('Happy Eyeballs: all attempts timed out')

    if timeout is not None:
        sock.settimeout(timeout)
    return sock


def _new_conn_via_happy_eyeballs(self):
    try:
        return happy_eyeballs_connect(
            (self._dns_host, self.port),
            self.timeout,
            source_address=self.source_address,
            socket_options=self.socket_options,
        )
    except socket.gaierror as e:
        raise NameResolutionError(self.host, self, e) from e
    except SocketTimeout as e:
        raise ConnectTimeoutError(
            self,
            f'Connection to {self.host} timed out (connect timeout={self.timeout})',
        ) from e
    except OSError as e:
        raise NewConnectionError(
            self, f'Failed to establish a new connection: {e}'
        ) from e


class _HEHTTPConnection(HTTPConnection):
    _new_conn = _new_conn_via_happy_eyeballs


class _HEHTTPSConnection(HTTPSConnection):
    _new_conn = _new_conn_via_happy_eyeballs


class _HEHTTPConnectionPool(HTTPConnectionPool):
    ConnectionCls = _HEHTTPConnection


class _HEHTTPSConnectionPool(HTTPSConnectionPool):
    ConnectionCls = _HEHTTPSConnection


class HappyEyeballsPoolManager(PoolManager):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.pool_classes_by_scheme = {
            'http': _HEHTTPConnectionPool,
            'https': _HEHTTPSConnectionPool,
        }


class HappyEyeballsAdapter(HTTPAdapter):
    def init_poolmanager(self, connections, maxsize, block=False, **pool_kwargs):
        self.poolmanager = HappyEyeballsPoolManager(
            num_pools=connections,
            maxsize=maxsize,
            block=block,
            **pool_kwargs,
        )


_SESSION_LOCK = threading.Lock()
_HE_SESSION = None


def _get_session() -> requests.Session:
    global _HE_SESSION
    if _HE_SESSION is None:
        with _SESSION_LOCK:
            if _HE_SESSION is None:
                s = requests.Session()
                adapter = HappyEyeballsAdapter()
                s.mount('http://', adapter)
                s.mount('https://', adapter)
                _HE_SESSION = s
    return _HE_SESSION



class WebDAVClient:
    def __init__(self, config):
        self.base_url = config.get('baseUrl')
        self.username = config.get('username')
        self.password = config.get('password')
        # Certificate verification remains enabled unless the source
        # explicitly opts into ignoring HTTPS certificate errors.
        self.skip_cert_verify = bool(config.get('skipCertVerify', False))
        self.verify_ssl = not self.skip_cert_verify

        # 确保 base_url 以 / 结尾
        if not self.base_url.endswith('/'):
            self.base_url += '/'

    def put_file(self, remote_path, data):
        """Upload file bytes to WebDAV via PUT."""
        decoded_path = unquote(remote_path)
        encoded_path = quote(decoded_path, safe='/')
        safe_path = encoded_path.lstrip('/')
        full_url = self.base_url + safe_path

        try:
            resp = _get_session().put(
                full_url,
                data=data,
                auth=(self.username, self.password),
                headers={'Content-Type': 'application/octet-stream'},
                timeout=(30, None),
                verify=self.verify_ssl,
            )
            if resp.status_code in (200, 201, 204):
                return True, 'ok'
            if resp.status_code == 405:
                return False, 'PUT rejected with 405 Method Not Allowed; the WebDAV source may be read-only or may not allow uploads at this path'
            return False, f'PUT failed: {resp.status_code} {resp.reason}'
        except Exception as e:
            return False, str(e)

    def list_files(self, remote_path='/'):
        """
        发送 WebDAV PROPFIND 请求获取文件列表
        """
        if remote_path == '/' or not remote_path:
            full_url = self.base_url
        else:
            # [Fix] 防止双重编码：先解码，再统一编码
            decoded_path = unquote(remote_path)
            encoded_path = quote(decoded_path, safe='/')
            safe_path = encoded_path.lstrip('/')
            full_url = self.base_url + safe_path

        logger.info(f"Connecting to WebDAV: {full_url}")

        headers = {
            "Depth": "1",
            "Accept": "*/*"
        }

        try:
            response = _get_session().request(
                'PROPFIND',
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                timeout=60,
                verify=self.verify_ssl,
            )

            if response.status_code >= 400:
                logger.error(f"WebDAV Error: {response.status_code} - {response.text}")
                # [Fix] Raise exception to propagate specific HTTP error code to UI
                raise Exception(f"WebDAV Error {response.status_code}: {response.reason}")

            return self._parse_xml_response(response.content, remote_path)

        except Exception as e:
            # Re-raise explicit exceptions, otherwise log connection failures
            if "WebDAV Error" in str(e):
                raise e
            logger.error(f"WebDAV Connection Failed: {str(e)}")
            raise Exception(f"Connection failed: {str(e)}")

    def get_file_stream(self, remote_path, range_header=None):
        """
        获取文件流，支持 HTTP Range 和 302 直链优化
        """
        decoded_path = unquote(remote_path)
        encoded_path = quote(decoded_path, safe='/')
        safe_path = encoded_path.lstrip('/')
        full_url = self.base_url + safe_path

        headers = {}
        if range_header:
            headers['Range'] = range_header

        # 使用 print 确保控制台可见
        print(f">>> [WebDAV] Requesting Stream: {full_url}")
        if range_header:
            print(f">>> [WebDAV] Range: {range_header}")

        try:
            # [Optimization] allow_redirects=False
            # 允许捕获 Alist/OpenList 等返回的 302 跳转链接
            response = _get_session().get(
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                stream=True,
                allow_redirects=False,
                timeout=20,
                verify=self.verify_ssl,
            )
            
            # [Debug] 显式打印上游返回的状态码
            print(f">>> [WebDAV] Upstream Response Code: {response.status_code}")

            if response.status_code in [301, 302, 303, 307, 308]:
                target = response.headers.get('Location')
                print(f">>> [WebDAV] 302 Redirect Captured! Target: {target}")
            elif response.status_code == 200:
                print(f">>> [WebDAV] Upstream returned 200 (Proxying data...)")

            if response.status_code >= 400:
                logger.error(f"Upstream returned error: {response.status_code}")

            return response
        except Exception as e:
            logger.error(f"Stream Error: {str(e)}")
            return None

    def get_file_bytes(self, remote_path, start_byte=0, end_byte=None):
        """
        获取文件的特定字节范围
        """
        decoded_path = unquote(remote_path)
        encoded_path = quote(decoded_path, safe='/')
        safe_path = encoded_path.lstrip('/')
        full_url = self.base_url + safe_path

        if end_byte is None:
            end_byte = 512 * 1024

        headers = {
            "Range": f"bytes={start_byte}-{end_byte}"
        }

        try:
            # 读取元数据时必须允许重定向，否则读不到数据
            response = _get_session().get(
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                allow_redirects=True,
                timeout=10,
                verify=self.verify_ssl,
            )
            if response.status_code in [200, 206]:
                return response.content
            return None
        except Exception as e:
            logger.error(f"Byte Fetch Error: {str(e)}")
            return None

    def _parse_xml_response(self, xml_content, remote_path='/'):
        """
        解析 WebDAV 返回的 XML，提取文件信息 (Rich Metadata)
        注意：部分 WebDAV 服务端返回的 href 不是相对当前目录的稳定路径，
        因此这里优先使用“当前请求目录 + displayname/name”重建逻辑路径。
        """
        try:
            root = ET.fromstring(xml_content)
            namespace = ''
            if root.tag.startswith('{'):
                namespace = root.tag.split('}')[0] + '}'

            items = []

            normalized_remote_path = unquote(remote_path or '/')
            if not normalized_remote_path.startswith('/'):
                normalized_remote_path = '/' + normalized_remote_path
            if normalized_remote_path != '/' and normalized_remote_path.endswith('/'):
                normalized_remote_path = normalized_remote_path.rstrip('/')

            for response in root.findall(f'{namespace}response'):
                href = response.find(f'{namespace}href').text

                # [Fix v3.5.8] Robust Path Handling
                if href.lower().startswith('http'):
                    parsed = urlparse(href)
                    href = parsed.path

                propstat = response.find(f'{namespace}propstat')
                if propstat:
                    prop = propstat.find(f'{namespace}prop')

                    displayname = prop.find(f'{namespace}displayname')
                    contentlength = prop.find(f'{namespace}getcontentlength')
                    contenttype = prop.find(f'{namespace}getcontenttype')
                    resourcetype = prop.find(f'{namespace}resourcetype')
                    lastmodified = prop.find(f'{namespace}getlastmodified')

                    is_collection = False
                    if resourcetype is not None and resourcetype.find(f'{namespace}collection') is not None:
                        is_collection = True

                    name_from_href = unquote(href.rstrip('/').split('/')[-1])
                    name = displayname.text if displayname is not None and displayname.text else name_from_href
                    if not name:
                        name = name_from_href

                    size = int(contentlength.text) if contentlength is not None and contentlength.text else 0
                    mime_type = contenttype.text if contenttype is not None else (
                        'directory' if is_collection else 'application/octet-stream')

                    last_mod_iso = None
                    if lastmodified is not None and lastmodified.text:
                        try:
                            dt = email.utils.parsedate_to_datetime(lastmodified.text)
                            last_mod_iso = dt.isoformat()
                        except:
                            pass

                    logical_path = f"{normalized_remote_path}/{name}" if normalized_remote_path != '/' else f"/{name}"
                    if is_collection and not logical_path.endswith('/'):
                        logical_path += '/'

                    items.append({
                        "name": name,
                        "path": logical_path,
                        "type": "dir" if is_collection else "file",
                        "size": size if not is_collection else None,
                        "mimeType": mime_type,
                        "lastModified": last_mod_iso,
                        "extension": name.split('.')[-1].lower() if '.' in name and not is_collection else None
                    })

            if len(items) > 0:
                return items[1:]

            return items

        except Exception as e:
            logger.error(f"XML Parsing Error: {str(e)}")
            return []
