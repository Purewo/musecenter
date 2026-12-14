"""One single-range response implementation for seekable storage readers."""
import re
from flask import Response
from werkzeug.http import parse_range_header


def byte_range(size, header):
    """Return [start,end) or None for an unsatisfiable single byte range.

    Malformed, unknown-unit and multipart requests are ignored (full 200), as
    allowed by HTTP. This endpoint does not implement multipart/byteranges.
    """
    parsed = parse_range_header(header) if header else None
    if parsed is None or parsed.units != 'bytes' or len(parsed.ranges) != 1:
        return 0, size, False
    start, end = parsed.ranges[0]
    # Werkzeug's range_for_length rejects an oversized suffix and loses the
    # distinction between -0 and 0-. HTTP suffix ranges need both cases here.
    if size <= 0 or re.fullmatch(r'bytes=\s*-0+\s*', header):
        return None
    if start < 0:
        return max(0, size + start), size, True
    if start >= size:
        return None
    return start, min(size, end) if end is not None else size, True


def reader_response(size, range_header, read_at, close):
    """read_at(offset,length) must read only that slice; close is idempotent."""
    bounds = byte_range(size, range_header)
    if bounds is None:
        close()
        return Response(status=416, headers={
            'Content-Range': f'bytes */{size}', 'Accept-Ranges': 'bytes',
            'Content-Length': '0',
        })
    start, end, partial = bounds

    def generate():
        offset = start
        try:
            while offset < end:
                length = min(65536, end - offset)
                chunk = read_at(offset, length)
                if not chunk:
                    raise OSError('Media read ended early')
                chunk = chunk[:length]
                offset += len(chunk)
                yield chunk
        finally:
            close()

    headers = {'Content-Length': str(end - start), 'Accept-Ranges': 'bytes'}
    if partial:
        headers['Content-Range'] = f'bytes {start}-{end - 1}/{size}'
    response = Response(generate(), status=206 if partial else 200,
                        headers=headers, mimetype='application/octet-stream')
    # HEAD/early disconnect can close the response before generate() starts.
    response.call_on_close(close)
    return response
