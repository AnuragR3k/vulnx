"""SSRF guard for scan targets.

The API is public and fetches whatever URL a visitor submits, so every request
that leaves the process must go through here: only public http(s) hosts are
allowed, and redirects are followed one hop at a time with each hop validated.
"""

import ipaddress
import socket
import urllib.parse
from urllib.parse import urlparse

import requests


MAX_REDIRECTS = 5
REDIRECT_STATUSES = (301, 302, 303, 307, 308)


def _parse_ip(value):
    try:
        return ipaddress.ip_address(str(value).split("%", 1)[0])
    except ValueError:
        return None


def is_public_ip(value):
    """True only for globally routable unicast addresses."""
    address = _parse_ip(value)
    if address is None:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    # ipaddress reports multicast as global, so it is excluded explicitly.
    return address.is_global and not address.is_multicast


def _resolve(hostname, port):
    literal = _parse_ip(hostname)
    if literal is not None:
        return [literal]
    try:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError("Could not resolve the target host") from None
    addresses = [ip for ip in (_parse_ip(info[4][0]) for info in infos) if ip is not None]
    if not addresses:
        raise ValueError("Could not resolve the target host")
    return addresses


def validate_host(hostname, port):
    """Raise ValueError unless every address the host resolves to is public."""
    for address in _resolve(hostname, port):
        if not is_public_ip(address):
            raise ValueError("Target host is a private or reserved address")


def validate_target(url):
    """Return the URL unchanged if it is a public http(s) target."""
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        raise ValueError("Invalid target URL") from None

    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http and https URLs can be scanned")
    if not parsed.hostname:
        raise ValueError("URL must include a hostname")
    if parsed.username or parsed.password:
        raise ValueError("URLs with embedded credentials are not allowed")

    validate_host(parsed.hostname, port or (443 if parsed.scheme == "https" else 80))
    return url


def safe_get(url, *, params=None, timeout=5, verify=True, allow_redirects=True):
    """GET a URL with redirects handled manually so every hop is validated."""
    for _ in range(MAX_REDIRECTS + 1):
        validate_target(url)
        response = requests.get(
            url,
            params=params,
            timeout=timeout,
            verify=verify,
            allow_redirects=False,
        )
        params = None
        if not allow_redirects or response.status_code not in REDIRECT_STATUSES:
            return response
        location = response.headers.get("Location")
        if not location:
            return response
        url = urllib.parse.urljoin(url, location)
    raise ValueError("Too many redirects")
