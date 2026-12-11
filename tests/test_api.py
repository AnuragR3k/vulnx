import pytest


def test_scan_requires_url(client):
    response = client.post("/api/scan", json={})

    assert response.status_code == 400
    assert response.get_json() == {"error": "URL is required"}


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1",
        "http://localhost",
        "http://169.254.169.254",
        "http://10.0.0.1",
        "http://[::1]",
        "http://[::ffff:127.0.0.1]",
        "http://0.0.0.0",
        "ftp://example.com",
        "http://user:pass@example.com",
    ],
)
def test_scan_rejects_non_public_targets(client, url):
    response = client.post("/api/scan", json={"url": url})

    assert response.status_code == 400
    assert response.get_json()["error"]


@pytest.mark.parametrize(
    "method,path",
    [
        ("post", "/api/register"),
        ("post", "/api/login"),
        ("post", "/api/logout"),
        ("get", "/api/whoami"),
    ],
)
def test_removed_auth_routes_are_gone(client, method, path):
    response = getattr(client, method)(path)

    assert response.status_code == 404


def test_allowed_origin_gets_cors_header(client):
    response = client.post(
        "/api/scan",
        json={},
        headers={"Origin": "https://vulnx.vercel.app"},
    )

    assert response.headers.get("Access-Control-Allow-Origin") == "https://vulnx.vercel.app"


def test_unknown_origin_gets_no_cors_header(client):
    response = client.post(
        "/api/scan",
        json={},
        headers={"Origin": "https://evil.example"},
    )

    assert "Access-Control-Allow-Origin" not in response.headers
