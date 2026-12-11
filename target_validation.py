"""SSRF guard for scan targets.

The API is public and fetches whatever URL a visitor submits, so every request
that leaves the process must go through here: only public http(s) hosts are
allowed, and redirects are followed one hop at a time with each hop validated
and pinned to the address that passed validation.
"""

import ipaddress
import socket
import urllib.parse
from urllib.parse import urlparse

import requests
from requests.adapters import HTTPAdapter
from urllib3.connectionpool import HTTPConnectionPool, HTTPSConnectionPool


MAX_REDIRECTS = 5
REDIRECT_STATUSES = (301, 302, 303, 307, 308)

# IPv6 prefixes whose low 32 bits carry an IPv4 address (NAT64).
NAT64_NETWORKS = (
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
)


def _parse_ip(value):
    try:
        return ipaddress.ip_address(str(value).split("%", 1)[0])
    except ValueError:
        return None


def _embedded_ipv4(address):
    """Return the IPv4 address an IPv6 address carries, if any."""
    if not isinstance(address, ipaddress.IPv6Address):
        return None
    if address.ipv4_mapped:
        return address.ipv4_mapped
    if address.sixtofour:
        return address.sixtofour
    teredo = address.teredo
    if teredo:
        # Newer Python returns (server, client); older a namedtuple.
        return getattr(teredo, "client", teredo[1])
    for network in NAT64_NETWORKS:
        if address in network:
            return ipaddress.IPv4Address(int(address) & 0xFFFFFFFF)
    return None


def is_public_ip(value):
    """True only for globally routable unicast addresses."""
    address = _parse_ip(value)
    if address is None:
        return False
    embedded = _embedded_ipv4(address)
    if embedded is not None:
        address = embedded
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


def _resolve_target(url):
    """Validate a URL; return its parsed form and the public addresses."""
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

    addresses = _resolve(parsed.hostname, port or (443 if parsed.scheme == "https" else 80))
    for address in addresses:
        if not is_public_ip(address):
            raise ValueError("Target host is a private or reserved address")
    return parsed, addresses


def validate_target(url):
    """Return the URL unchanged if it is a public http(s) target."""
    _resolve_target(url)
    return url


def _default_port(scheme):
    return 443 if scheme == "https" else 80


def _host_header(hostname, port, scheme):
    host = f"[{hostname}]" if ":" in hostname else hostname
    return host if port == _default_port(scheme) else f"{host}:{port}"


class _PinnedAdapter(HTTPAdapter):
    """Connect to a validated address while keeping the URL's hostname.

    The connection pool is keyed by the pinned address, so the socket never
    reaches a second DNS lookup. The hostname is kept for the Host header, TLS
    SNI and certificate hostname verification.
    """

    def __init__(self, hostname, address, **kwargs):
        self._hostname = hostname
        self._address = str(address)
        super().__init__(**kwargs)

    def get_connection_with_tls_context(self, request, verify, proxies=None, cert=None):
        _, pool_kwargs = self.build_connection_pool_key_attributes(request, verify, cert)
        parsed = urlparse(request.url)
        scheme = parsed.scheme.lower()
        port = parsed.port or _default_port(scheme)
        if scheme == "https":
            pool_kwargs["server_hostname"] = self._hostname
            pool_kwargs["assert_hostname"] = self._hostname
            pool_class = HTTPSConnectionPool
        else:
            # TLS pool options are rejected by plain HTTP connection pools.
            pool_kwargs = {}
            pool_class = HTTPConnectionPool
        return pool_class(self._address, port, **pool_kwargs)


def _pinned_get(parsed, addresses, *, params, timeout, verify):
    scheme = parsed.scheme.lower()
    port = parsed.port or _default_port(scheme)
    headers = {"Host": _host_header(parsed.hostname, port, scheme)}
    last_error = None
    for address in addresses:
        session = requests.Session()
        try:
            adapter = _PinnedAdapter(parsed.hostname, address)
            session.mount("https://", adapter)
            session.mount("http://", adapter)
            return session.get(
                parsed.geturl(),
                params=params,
                timeout=timeout,
                verify=verify,
                allow_redirects=False,
                headers=headers,
            )
        except requests.exceptions.ConnectionError as exc:
            last_error = exc
        finally:
            session.close()
    raise last_error


def safe_get(url, *, params=None, timeout=5, verify=True, allow_redirects=True):
    """GET a URL with redirects handled manually so every hop is validated."""
    for _ in range(MAX_REDIRECTS + 1):
        parsed, addresses = _resolve_target(url)
        response = _pinned_get(
            parsed,
            addresses,
            params=params,
            timeout=timeout,
            verify=verify,
        )
        params = None
        if not allow_redirects or response.status_code not in REDIRECT_STATUSES:
            return response
        location = response.headers.get("Location")
        if not location:
            return response
        url = urllib.parse.urljoin(url, location)
    raise ValueError("Too many redirects")
