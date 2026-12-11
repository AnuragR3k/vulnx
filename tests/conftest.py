import os
import socket
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app as app_module  # noqa: E402

# Anything not listed resolves to a public address; tests never scan, so no
# request is made to it.
DNS = {
    "localhost": "127.0.0.1",
    "example.com": "93.184.216.34",
}
PUBLIC_IP = "93.184.216.34"


@pytest.fixture(autouse=True)
def no_network_dns(monkeypatch):
    """Keep the target validator's DNS resolution offline."""

    def fake_getaddrinfo(host, port, *args, **kwargs):
        address = DNS.get(host, PUBLIC_IP)
        family = socket.AF_INET6 if ":" in address else socket.AF_INET
        return [(family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, port))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)


@pytest.fixture
def client():
    return app_module.app.test_client()
