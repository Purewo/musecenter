
import requests
import xml.etree.ElementTree as ET
from urllib.parse import urljoin, quote, unquote, urlparse
from flask import current_app
import logging
import email.utils
from datetime import datetime

# 设置日志以便调试
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class WebDAVClient:
    def __init__(self, config):
        self.base_url = config.get('baseUrl')
        self.username = config.get('username')
        self.password = config.get('password')

        # 确保 base_url 以 / 结尾
        if not self.base_url.endswith('/'):
            self.base_url += '/'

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
            response = requests.request(
                'PROPFIND',
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                timeout=10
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
            response = requests.get(
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                stream=True,
                allow_redirects=False, 
                timeout=20
            )
            
            # [Debug] 显式打印上游返回的状态码
            print(f">>> [WebDAV] Upstream Response Code: {response.status_code}")

            if response.status_code in [301, 302, 303, 307, 308]:
                target = response.headers.get('Location')
                print(f">>> [WebDAV] 🚀 302 Redirect Captured! Target: {target}")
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
            response = requests.get(
                full_url,
                auth=(self.username, self.password),
                headers=headers,
                allow_redirects=True, 
                timeout=10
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
