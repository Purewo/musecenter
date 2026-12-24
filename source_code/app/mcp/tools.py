"""Scoped business tools; no internal HTTP proxy or arbitrary route dispatch."""
import base64
import io
import json
import re
import uuid
from datetime import datetime
from flask import current_app
from sqlalchemy import func, or_
from werkzeug.datastructures import FileStorage
from app.extensions import db
from app.models.media import MediaFile
from app.models.playlist import Playlist, PlaylistTrack
from app.models.user import Favorite
from app.models.agent import AgentUploadSession
from app.mcp.security import fail, path

REGISTRY = {}


def register_tool(name, permission, properties, required, handler):
    if name in REGISTRY:
        raise ValueError('duplicate MCP tool')
    REGISTRY[name] = {'permission': permission, 'handler': handler, 'schema': {
        'type': 'object', 'properties': properties, 'required': required, 'additionalProperties': False}}


def register_upload_tool(app, name, properties, required, handler):
    """Call at app setup. handler(ctx,args) must recheck destination before I/O.

    All upload tools require source_id + target_path and music.upload. Sessions
    must be resolved through upload_session(), never by unscoped primary key.
    Adapter owns bounded transfer, MIME checks, symlinks, quotas and cleanup.
    """
    if not name.startswith('music_upload_') or name in REGISTRY:
        raise ValueError('invalid upload tool name')
    tools = app.extensions.setdefault('mcp_upload_tools', {})
    if name in tools:
        raise ValueError('duplicate upload tool')
    tools[name] = {'permission': 'music.upload', 'handler': handler, 'schema': {
        'type': 'object', 'properties': dict(properties, source_id={'type': 'string'},
                                            target_path={'type': 'string'}),
        'required': list(dict.fromkeys([*required, 'source_id', 'target_path'])),
        'additionalProperties': False}}


def upload_session(ctx, session_id):
    ctx.require('music.upload')
    session = AgentUploadSession.query.filter_by(id=session_id, token_id=ctx.token.id,
                                                user_id=ctx.user.id).first()
    if not session or session.expires_at <= datetime.utcnow():
        fail('session_not_found', 404)
    ctx.destination(session.source_id, session.target_path)
    return session


def registry():
    return REGISTRY | current_app.extensions.get('mcp_upload_tools', {})


def validate(args, schema):
    if not isinstance(args, dict) or set(args) - set(schema['properties']) or set(schema['required']) - set(args):
        fail('invalid_arguments')
    for key, value in args.items():
        spec = schema['properties'][key]
        typ = spec.get('type')
        valid = {'string': isinstance(value, str), 'integer': type(value) is int,
                 'array': isinstance(value, list), 'object': isinstance(value, dict),
                 'boolean': type(value) is bool}.get(typ, True)
        if not valid or ('enum' in spec and value not in spec['enum']):
            fail('invalid_arguments')
        if isinstance(value, str) and len(value) > spec.get('maxLength', 1024):
            fail('invalid_arguments')
        if isinstance(value, list) and len(value) > spec.get('maxItems', 200):
            fail('invalid_arguments')


def execute(ctx, name, args):
    tool = registry().get(name)
    if not tool:
        fail('unknown_tool', 404)
    ctx.require(tool['permission'])
    validate(args, tool['schema'])
    if tool['permission'] == 'music.upload':
        args = dict(args, target_path=ctx.destination(args['source_id'], args['target_path']))
    return tool['handler'](ctx, args)


def page(query, args):
    limit, offset = args.get('limit', 50), args.get('offset', 0)
    if not 1 <= limit <= 100 or not 0 <= offset <= 2**63 - 1:
        fail('invalid_pagination')
    rows = query.offset(offset).limit(limit + 1).all()
    has_more = len(rows) > limit
    return rows[:limit], {'offset': offset, 'limit': limit, 'has_more': has_more,
                          'next_offset': offset + limit if has_more else None}


def listing(ctx, args):
    query = ctx.query()
    if args.get('query'):
        term = args['query'].replace('!', '!!').replace('%', '!%').replace('_', '!_')
        query = query.filter(or_(*(c.ilike('%' + term + '%', escape='!') for c in
                                  (MediaFile.title, MediaFile.artist, MediaFile.album, MediaFile.file_name))))
    for field in ('artist', 'album', 'source_id'):
        if field in args:
            query = query.filter(getattr(MediaFile, field) == args[field])
    if 'folder' in args:
        prefix = path(args['folder']).rstrip('/') + '/'
        query = query.filter(func.substr(ctx.logical_path, 1, len(prefix)) == prefix)
    if 'format' in args:
        fmt = args['format'].lower()
        if not re.fullmatch('[a-z0-9]{1,12}', fmt):
            fail('invalid_format')
        query = query.filter(MediaFile.file_name.ilike('%.' + fmt))
    rows, pagination = page(query.order_by(MediaFile.id), args)
    return {'items': [song.to_dict() for song in rows], **pagination}


def browse(ctx, args):
    kind = args['kind']
    if kind in ('artists', 'albums'):
        column = MediaFile.artist if kind == 'artists' else MediaFile.album
        values = ctx.query().with_entities(column).filter(column.isnot(None)).distinct().order_by(column)
        rows, pagination = page(values, args)
        return {'items': [r[0] for r in rows], **pagination}
    query = ctx.query().with_entities(MediaFile.source_id, ctx.logical_path).order_by(MediaFile.id)
    rows, pagination = page(query, args)
    folders = {(source, path(location).rsplit('/', 1)[0] or '/') for source, location in rows}
    return {'items': [{'source_id': source, 'path': folder} for source,folder in sorted(folders)],
            **pagination, 'pagination_unit': 'songs'}


def lyrics(song):
    from app.utils.cache import read_lyrics_file
    key = song.manual_lyrics_id
    if key and not re.fullmatch('[a-f0-9]{32}|[a-f0-9]{64}', key):
        fail('invalid_lyrics_reference', 409)
    return read_lyrics_file(key, max_bytes=500*1024) if key else None


def asset_read(ctx, args, kind):
    song = ctx.song(args['song_id'])
    if kind == 'lyrics':
        text = lyrics(song)
        return {'song_id': str(song.id), 'missing': not bool(text), 'text': text,
                'version': song.cover_version, 'scope': 'persisted_manual'}
    from app.services.song_cover_service import _cached_image
    image = _cached_image(song.effective_cover_id)
    return {'song_id': str(song.id), 'missing': not bool(image), 'version': song.cover_version,
            'mime_type': image[1] if image else None,
            'base64': base64.b64encode(image[0]).decode() if image else None}


def asset_write(ctx, args, kind, mode):
    song = ctx.song(args['song_id'], write=True)
    # All asset writes use the MediaFile optimistic version; concurrent fill
    # cannot turn into an overwrite. Existing versioned ORM flush enforces CAS.
    if args['expected_version'] != song.cover_version:
        fail('version_conflict', 409)
    if kind == 'lyrics':
        present = bool(lyrics(song)) or song.lyrics_source not in (None, '', 'none')
    else:
        present = bool(song.effective_cover_id)
    if mode == 'fill' and present:
        fail('already_present', 409)
    if kind == 'lyrics':
        text = args.get('text')
        if 'file_base64' in args:
            if text is not None or not args.get('filename', '').lower().endswith(('.lrc', '.txt')):
                fail('invalid_lyrics')
            try:
                text = base64.b64decode(args['file_base64'], validate=True).decode('utf-8-sig')
            except (ValueError, UnicodeError):
                fail('invalid_lyrics')
        if not isinstance(text, str) or not text.strip() or '\x00' in text or len(text.encode('utf-8')) > 500*1024:
            fail('invalid_lyrics')
        from app.utils.cache import save_lyrics_file
        song.manual_lyrics_id = save_lyrics_file(text)
        if not song.manual_lyrics_id:
            fail('lyrics_write_failed', 500)
        song.lyrics_source = 'manual'
    else:
        from app.services.song_cover_service import apply_cover
        try:
            raw = base64.b64decode(args['base64'], validate=True)
        except ValueError:
            fail('invalid_cover')
        apply_cover(song, 'upload', FileStorage(io.BytesIO(raw), filename='cover.png'))
    song.cover_version += 1
    db.session.flush()
    return {'song_id': str(song.id), 'version': song.cover_version}


def metadata(ctx, args):
    song = ctx.song(args['song_id'], write=True)
    if args['expected_version'] != song.cover_version:
        fail('version_conflict', 409)
    from app.services.library_metadata import _validate_metadata_patch, _apply_metadata_patch, _create_metadata_audit
    patch = args['patch']
    _validate_metadata_patch(patch, 'admin')  # Exact metadata allowlist excludes assets.
    changes = _apply_metadata_patch(song, patch)
    _create_metadata_audit(song.id, 'db_only', ctx.user.id, changes)
    song.cover_version += 1
    db.session.flush()
    return {'song': song.to_dict(), 'changed': changes}


def playlist(ctx, args):
    action = args['action']
    if action == 'list':
        return {'items': [p.to_dict() for p in Playlist.query.filter_by(user_id=ctx.user.id)
                         .order_by(Playlist.id).limit(100).all()]}
    ctx.require('playlists.write' if action != 'get' else 'playlists.read')
    if action == 'create':
        name = args.get('name', '').strip()
        if not name or len(name) > 100:
            fail('invalid_name')
        item = Playlist(id=str(uuid.uuid4()), user_id=ctx.user.id, name=name)
        db.session.add(item)
    else:
        item = Playlist.query.filter_by(id=args.get('playlist_id'), user_id=ctx.user.id).first()
        if not item:
            fail('playlist_not_found', 404)
    if action == 'delete':
        db.session.delete(item)
        return {'deleted': True}
    if action == 'update':
        if 'name' in args:
            name = args['name'].strip()
            if not name or len(name) > 100:
                fail('invalid_name')
            item.name = name
        if 'description' in args:
            item.description = args['description']
    if action in ('add', 'remove', 'reorder'):
        ids = args.get('song_ids')
        if not ids or any(not str(i).isdigit() for i in ids) or len(set(map(str, ids))) != len(ids):
            fail('invalid_song_ids')
        songs = [ctx.song(i, write=True) for i in ids]
        by_song = {t.song_id: t for t in item.tracks}
        if action == 'reorder' and set(by_song) != {s.id for s in songs}:
            fail('reorder_requires_all_tracks')
        for index, song in enumerate(songs):
            track = by_song.get(song.id)
            if action == 'add' and not track:
                db.session.add(PlaylistTrack(playlist=item, song_id=song.id,
                                            sort_order=max([t.sort_order or 0 for t in item.tracks] or [-1])+1))
            elif action == 'remove' and track:
                db.session.delete(track)
            elif action == 'reorder':
                track.sort_order = index
    db.session.flush()
    if action in ('add', 'remove', 'reorder'):
        db.session.expire(item, ['tracks'])
    result = item.to_dict()
    result['songs'] = [t.song.to_dict() for t in sorted(item.tracks, key=lambda t: t.sort_order or 0)
                       if t.song and ctx.query().filter(MediaFile.id == t.song_id).first()]
    return result


def favorites(ctx, args):
    if args['action'] == 'list':
        limit, offset = args.get('limit', 50), args.get('offset', 0)
        if not 1 <= limit <= 100 or offset < 0:
            fail('invalid_pagination')
        rows = ctx.query().join(Favorite, Favorite.song_id == MediaFile.id).filter(
            Favorite.user_id == ctx.user.id).order_by(MediaFile.id).offset(offset).limit(limit).all()
        return {'items': [s.to_dict() for s in rows]}
    ctx.require('favorites.write')
    ids = args.get('song_ids')
    if not ids:
        fail('invalid_song_ids')
    songs = [ctx.song(i, write=True) for i in ids]
    for song in songs:
        rows = Favorite.query.filter_by(user_id=ctx.user.id, song_id=song.id)
        if args['action'] == 'add' and not rows.first():
            db.session.add(Favorite(user_id=ctx.user.id, song_id=song.id))
        elif args['action'] == 'remove':
            rows.delete(synchronize_session=False)
    return {'count': len(songs)}


S = {'type': 'string'}
I = {'type': 'integer'}
IDS = {'type': 'array', 'items': S, 'maxItems': 200}
register_tool('library_search', 'library.read', {**{k: S for k in
    ('query', 'artist', 'album', 'source_id', 'folder', 'format')}, 'limit': I, 'offset': I}, [], listing)
register_tool('song_get', 'library.read', {'song_id': S}, ['song_id'], lambda c,a: c.song(a['song_id']).to_dict())
register_tool('library_browse', 'library.read', {'kind': {'type': 'string', 'enum': ['artists', 'albums', 'folders']},
    'limit': I, 'offset': I}, ['kind'], browse)
for kind in ('lyrics', 'cover'):
    register_tool(kind + '_read', kind + '.read', {'song_id': S}, ['song_id'],
                  lambda c,a,k=kind: asset_read(c,a,k))
    for mode in ('fill', 'replace'):
        props = {'song_id': S, 'expected_version': I}
        props.update({'text': {'type': 'string', 'maxLength': 512000},
                      'file_base64': {'type': 'string', 'maxLength': 700000}, 'filename': S} if kind == 'lyrics'
                     else {'base64': {'type': 'string', 'maxLength': 8*1024*1024}})
        register_tool(kind + '_' + mode, kind + '.' + mode, props,
                      ['song_id', 'expected_version'] + (['base64'] if kind == 'cover' else []),
                      lambda c,a,k=kind,m=mode: asset_write(c,a,k,m))
register_tool('metadata_edit', 'metadata.write', {'song_id': S, 'expected_version': I,
    'patch': {'type': 'object'}}, ['song_id', 'expected_version', 'patch'], metadata)
register_tool('playlists', 'playlists.read', {'action': {'type': 'string', 'enum':
    ['list', 'get', 'create', 'update', 'delete', 'add', 'remove', 'reorder']},
    'playlist_id': S, 'name': S, 'description': {'type': 'string', 'maxLength': 255},
    'song_ids': IDS}, ['action'], playlist)
register_tool('favorites', 'favorites.read', {'action': {'type': 'string', 'enum': ['list', 'add', 'remove']},
    'song_ids': IDS, 'limit': I, 'offset': I}, ['action'], favorites)
