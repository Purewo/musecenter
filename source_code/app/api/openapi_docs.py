from pathlib import Path
import re
from flask import Blueprint, send_file
from app.utils.common import api_response, api_error, BizCode

bp = Blueprint('openapi_docs', __name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]  # 音乐开发/
OPENAPI_ROOT = PROJECT_ROOT / 'openapi'


def _parse_version(name: str):
    m = re.match(r'^openapi-v(\d+)\.(\d+)\.(\d+)$', name)
    if not m:
        return None
    return tuple(int(x) for x in m.groups())


def _list_versions():
    if not OPENAPI_ROOT.exists():
        return []
    versions = []
    for d in OPENAPI_ROOT.iterdir():
        if d.is_dir():
            vt = _parse_version(d.name)
            if vt is not None:
                versions.append((vt, d))
    versions.sort(key=lambda x: x[0], reverse=True)
    return versions


def _resolve_version_dir(version_id: str):
    if version_id == 'latest':
        versions = _list_versions()
        return versions[0][1] if versions else None

    if version_id.startswith('v'):
        version_id = version_id[1:]

    target = OPENAPI_ROOT / f'openapi-v{version_id}'
    if target.exists() and target.is_dir():
        return target
    return None


@bp.route('/json/latest', methods=['GET'])
def get_latest_openapi_json():
    return get_openapi_json_by_id('latest')


@bp.route('/json/web-upgrade', methods=['GET'])
def get_web_upgrade_openapi_json():
    return send_file(OPENAPI_ROOT / 'web-upgrade.openapi.json', mimetype='application/json')


@bp.route('/json/<version_id>', methods=['GET'])
def get_openapi_json_by_id(version_id):
    version_dir = _resolve_version_dir(version_id)
    if not version_dir:
        return api_error('OpenAPI version not found', BizCode.NOT_FOUND, 404)

    json_file = version_dir / f'{version_dir.name}.json'
    if not json_file.exists():
        return api_error('OpenAPI json file missing', BizCode.NOT_FOUND, 404)

    return send_file(json_file, mimetype='application/json')


@bp.route('/doc/latest', methods=['GET'])
def get_latest_frontend_doc():
    return get_frontend_doc_by_id('latest')


@bp.route('/doc/<version_id>', methods=['GET'])
def get_frontend_doc_by_id(version_id):
    version_dir = _resolve_version_dir(version_id)
    if not version_dir:
        return api_error('OpenAPI version not found', BizCode.NOT_FOUND, 404)

    doc_file = version_dir / 'FRONTEND_GUIDE.md'
    if not doc_file.exists():
        return api_error('Frontend guide missing for this version', BizCode.NOT_FOUND, 404)

    return send_file(doc_file, mimetype='text/markdown; charset=utf-8')


@bp.route('/project/latest', methods=['GET'])
def get_latest_project_doc():
    return get_project_doc_by_id('latest')


@bp.route('/project/<version_id>', methods=['GET'])
def get_project_doc_by_id(version_id):
    version_dir = _resolve_version_dir(version_id)
    if not version_dir:
        return api_error('OpenAPI version not found', BizCode.NOT_FOUND, 404)

    doc_file = version_dir / 'PROJECT_BRIEF.md'
    if not doc_file.exists():
        return api_error('Project brief missing for this version', BizCode.NOT_FOUND, 404)

    return send_file(doc_file, mimetype='text/markdown; charset=utf-8')


@bp.route('/versions', methods=['GET'])
def list_openapi_versions():
    versions = []
    for vt, d in _list_versions():
        versions.append({
            'id': f'v{vt[0]}.{vt[1]}.{vt[2]}',
            'dir': d.name,
            'hasGuide': (d / 'FRONTEND_GUIDE.md').exists(),
            'hasProjectBrief': (d / 'PROJECT_BRIEF.md').exists(),
            'hasJson': (d / f'{d.name}.json').exists()
        })

    return api_response(data=versions)
