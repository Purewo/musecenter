"""Atomic metadata editor API: upload bytes travel with Save, never with draft."""
import json

from flask import Blueprint, request, current_app
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge

from app.extensions import db
from app.models.media import MediaFile
from app.services.library_metadata import editor_data, save_editor_changes, MetadataVersionConflict
from app.utils.auth import require_role, current_user_id
from app.utils.common import api_response, api_error, BizCode

bp = Blueprint('metadata_editor', __name__, url_prefix='/api/library')


@bp.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'private, no-store'
    response.vary.add('Authorization')
    return response


@bp.route('/songs/<int:id>/metadata-editor', methods=['GET'])
@require_role('admin')
def get_editor(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)
    return api_response(data=editor_data(media))


@bp.route('/songs/<int:id>/metadata-editor', methods=['PUT'])
@require_role('admin')
def save_editor(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)
    try:
        if request.mimetype == 'multipart/form-data':
            if set(request.form) != {'payload'} or len(request.form.getlist('payload')) != 1:
                raise ValueError('Exactly one payload JSON field required')
            data = json.loads(request.form['payload'])
        elif request.is_json:
            data = request.get_json()
        else:
            raise ValueError('JSON or multipart/form-data required')
        result = save_editor_changes(media, data, request.files, current_user_id())
        return api_response(data=result, message='Metadata updated')
    except MetadataVersionConflict as exc:
        return api_error(str(exc), 40901, 409)
    except RequestEntityTooLarge:
        db.session.rollback()
        return api_error('Cover exceeds image byte limit', BizCode.PARAM_ERROR, 413)
    except (ValueError, BadRequest) as exc:
        db.session.rollback()
        return api_error(str(exc), BizCode.PARAM_ERROR, 400)
    except (StaleDataError, IntegrityError):
        db.session.rollback()
        return api_error('Song changed; reload before saving', 40901, 409)
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Atomic metadata save failed')
        return api_error('Metadata save failed', BizCode.SERVER_ERROR, 500)
