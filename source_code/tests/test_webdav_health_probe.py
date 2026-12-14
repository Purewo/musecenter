"""Bounded, redacted health checks; all HTTP sessions are scripted."""
import http.client
import logging
import socket
from types import SimpleNamespace

import pytest
import requests

from app.services import webdav_client
from app.services.webdav_client import WebDAVClient


class _Socket:
    family = socket.AF_INET6

    def getpeername(self):
        return ('2001:db8::8', 443, 0, 0)


class _Response:
    def __init__(self, status=207, content=b'<multistatus />'):
        self.status_code = status
        self.raw = SimpleNamespace(_connection=SimpleNamespace(sock=_Socket()))
        self.content = content
        self.closed = False

    def close(self):
        self.closed = True


class _Session:
    def __init__(self, outcome):
        self.outcome = outcome
        self.mounts = []
        self.calls = []
        self.closed = False

    def mount(self, scheme, adapter):
        self.mounts.append(scheme)

    def request(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome

    def close(self):
        self.closed = True


def _remote_disconnect_with_sensitive_text():
    error = requests.exceptions.ConnectionError(
        'https://user:password@dav.example/private?signature=token'
    )
    error.__cause__ = http.client.RemoteDisconnected('server closed secret connection')
    return error


def test_transient_failure_retries_once_with_fresh_session_and_redacted_peer_logs(monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger='app.services.webdav_client')
    first = _Session(_remote_disconnect_with_sensitive_text())
    second_response = _Response()
    second = _Session(second_response)
    sessions = iter((first, second))
    monkeypatch.setattr(webdav_client.requests, 'Session', lambda: next(sessions))
    client = WebDAVClient({
        'baseUrl': 'https://dav.example:8443/private/root?signature=secret-token',
        'username': 'secret-user', 'password': 'secret-password',
    })
    monkeypatch.setattr(client, '_parse_xml_response', lambda *_, **__: [])

    success, _latency, message, details = client.check_health()

    assert success is True and message == 'Connected'
    assert details['attempts'] == 2
    assert details['address_family'] == 'ipv6'
    assert details['peer'] == '2001:db8::8'
    assert first.closed and second.closed and second_response.closed
    assert len(first.calls) == len(second.calls) == 1
    method, url = second.calls[0][0]
    kwargs = second.calls[0][1]
    assert method == 'PROPFIND' and url == client.base_url
    assert kwargs['auth'] == ('secret-user', 'secret-password')
    assert kwargs['verify'] is True and kwargs['stream'] is True and kwargs['timeout'] == 15
    assert 'secret-password' not in caplog.text
    assert 'secret-user' not in caplog.text
    assert 'signature=secret-token' not in caplog.text
    assert '/private/root' not in caplog.text
    assert 'address_family=ipv6 peer=2001:db8::8' in caplog.text


def test_two_transient_failures_are_bounded_and_report_unknown_peer(monkeypatch, caplog):
    first_error = _remote_disconnect_with_sensitive_text()
    second_error = _remote_disconnect_with_sensitive_text()
    first, second = _Session(first_error), _Session(second_error)
    sessions = iter((first, second))
    monkeypatch.setattr(webdav_client.requests, 'Session', lambda: next(sessions))
    client = WebDAVClient({'baseUrl': 'https://dav.example/dav?token=never-log', 'username': 'u', 'password': 'p'})

    success, _latency, message, details = client.check_health()

    assert success is False
    assert message == 'RemoteDisconnected'
    assert details['attempts'] == 2 and details['retryable'] is True
    assert details['address_family'] == 'unknown' and details['peer'] == 'unknown'
    assert first.closed and second.closed
    assert len(first.calls) == len(second.calls) == 1
    assert 'never-log' not in caplog.text and 'secret-password' not in caplog.text
    assert caplog.text.count('stage=request') == 2
    assert 'address_family=unknown peer=unknown' in caplog.text


def test_authentication_failure_is_not_retried(monkeypatch):
    response = _Response(status=401)
    session = _Session(response)
    monkeypatch.setattr(webdav_client.requests, 'Session', lambda: session)
    client = WebDAVClient({'baseUrl': 'https://dav.example/dav', 'username': 'u', 'password': 'p'})

    success, _latency, message, details = client.check_health()

    assert success is False and message == 'HTTP_401'
    assert details['attempts'] == 1 and details['retryable'] is False
    assert len(session.calls) == 1
    assert response.closed and session.closed


@pytest.mark.parametrize('body', [
    b'<multistatus><response>PRIVATE_MALFORMED_RESPONSE',
    b'<html>HTML_RESPONSE_SENTINEL</html>',
    b'<multistatus><response><href>/</href><propstat><prop>'
    b'<getcontentlength>SYNTHETIC_SENSITIVE_BODY</getcontentlength>'
    b'</prop></propstat></response></multistatus>',
])
def test_invalid_propfind_body_fails_once_without_response_details_in_logs(monkeypatch, caplog, body):
    caplog.set_level(logging.INFO, logger='app.services.webdav_client')
    response = _Response(content=body)
    session = _Session(response)
    session_count = 0

    def new_session():
        nonlocal session_count
        session_count += 1
        return session

    monkeypatch.setattr(webdav_client.requests, 'Session', new_session)
    client = WebDAVClient({
        'baseUrl': 'https://dav.example/private?signature=never-log',
        'username': 'secret-user', 'password': 'secret-password',
    })

    success, _latency, message, details = client.check_health()

    assert success is False
    assert message == '_InvalidWebDAVResponse'
    assert details['error_kind'] == '_InvalidWebDAVResponse'
    assert details['attempts'] == 1 and details['retryable'] is False
    assert details['stage'] == 'response_body'
    assert session_count == 1 and len(session.calls) == 1
    assert response.closed and session.closed
    for secret in ('PRIVATE_MALFORMED_RESPONSE', 'HTML_RESPONSE_SENTINEL', 'SYNTHETIC_SENSITIVE_BODY',
                   'secret-user', 'secret-password', 'signature=never-log',
                   '/private', 'invalid literal for int()'):
        assert secret not in caplog.text


def test_empty_multistatus_health_response_is_valid(monkeypatch):
    response = _Response(content=b'<multistatus />')
    session = _Session(response)
    monkeypatch.setattr(webdav_client.requests, 'Session', lambda: session)
    client = WebDAVClient({'baseUrl': 'https://dav.example/dav'})

    success, _latency, message, details = client.check_health()

    assert success is True and message == 'Connected'
    assert details['attempts'] == 1 and details['retryable'] is False
    assert response.closed and session.closed
