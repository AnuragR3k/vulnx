import socket

import pytest
import requests
import urllib3.util.connection

import target_validation as tv


PUBLIC_IP = "93.184.216.34"


def _getaddrinfo_for(addresses):
    def fake_getaddrinfo(host, port, *args, **kwargs):
        return [
            (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (addresses[host], port))
        ]

    return fake_getaddrinfo


def test_dns_rebinding_cannot_change_the_connected_ip(monkeypatch):
    lookups = []

    def rebinding_getaddrinfo(host, port, *args, **kwargs):
        lookups.append(host)
        # The lookup used for validation is public; any later one is loopback.
        address = PUBLIC_IP if len(lookups) == 1 else "127.0.0.1"
        return [
            (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, port))
        ]

    connects = []

    def refusing_create_connection(address, *args, **kwargs):
        connects.append(address)
        raise ConnectionRefusedError("blocked in test")

    monkeypatch.setattr(socket, "getaddrinfo", rebinding_getaddrinfo)
    monkeypatch.setattr(urllib3.util.connection, "create_connection", refusing_create_connection)

    with pytest.raises(requests.exceptions.ConnectionError):
        tv.safe_get("http://rebind.example/", timeout=1)

    # One lookup only, and the socket went to the validated public address.
    assert lookups == ["rebind.example"]
    assert connects == [(PUBLIC_IP, 80)]


def test_each_redirect_hop_is_pinned_to_its_own_ip(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        _getaddrinfo_for(
            {"first.example": "93.184.216.34", "second.example": "93.184.216.35"}
        ),
    )

    pinned = []
    real_init = tv._PinnedAdapter.__init__

    def spying_init(self, hostname, address, **kwargs):
        pinned.append((hostname, str(address)))
        real_init(self, hostname, address, **kwargs)

    sent = []

    def fake_send(self, request, **kwargs):
        sent.append((request.url, request.headers["Host"]))
        response = requests.Response()
        response.request = request
        response.url = request.url
        if request.url == "https://first.example/":
            response.status_code = 302
            response.headers["Location"] = "https://second.example/final"
        else:
            response.status_code = 200
        return response

    monkeypatch.setattr(tv._PinnedAdapter, "__init__", spying_init)
    monkeypatch.setattr(requests.Session, "send", fake_send)

    response = tv.safe_get("https://first.example/", timeout=1)

    assert response.status_code == 200
    assert pinned == [
        ("first.example", "93.184.216.34"),
        ("second.example", "93.184.216.35"),
    ]
    assert sent == [
        ("https://first.example/", "first.example"),
        ("https://second.example/final", "second.example"),
    ]


def test_https_pool_keeps_hostname_for_sni_and_certificate_check():
    adapter = tv._PinnedAdapter("example.com", PUBLIC_IP)
    request = requests.Request("GET", "https://example.com/").prepare()

    pool = adapter.get_connection_with_tls_context(request, verify=True)

    assert (pool.host, pool.port) == (PUBLIC_IP, 443)
    assert pool.conn_kw["server_hostname"] == "example.com"  # TLS SNI
    assert pool.assert_hostname == "example.com"  # certificate name check
    assert pool.cert_reqs == "CERT_REQUIRED"


def test_verify_false_still_disables_certificate_checking():
    adapter = tv._PinnedAdapter("example.com", PUBLIC_IP)
    request = requests.Request("GET", "https://example.com/").prepare()

    pool = adapter.get_connection_with_tls_context(request, verify=False)

    assert (pool.host, pool.port) == (PUBLIC_IP, 443)
    assert pool.cert_reqs == "CERT_NONE"


@pytest.mark.parametrize(
    "url",
    [
        "http://[64:ff9b::a9fe:a9fe]/",
        "http://[64:ff9b:1::a9fe:a9fe]/",
        "http://[64:ff9b::7f00:1]/",
        "http://[2002:a9fe:a9fe::1]/",
        "http://[2002:7f00:1::1]/",
        "http://[2001:0:4136:e378:8000:63bf:80ff:fffe]/",
    ],
)
def test_transition_prefixes_embedding_private_ipv4_are_blocked(url):
    with pytest.raises(ValueError):
        tv.validate_target(url)


@pytest.mark.parametrize(
    "address",
    ["64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:80ff:fffe"],
)
def test_transition_prefixes_are_not_public(address):
    assert tv.is_public_ip(address) is False
