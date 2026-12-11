import importlib.util
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_vercel_function_exposes_the_flask_app():
    spec = importlib.util.spec_from_file_location("vercel_scan", os.path.join(ROOT, "api", "scan.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    routes = {rule.rule for rule in module.app.url_map.iter_rules()}
    assert "/api/scan" in routes


def test_spa_rewrite_leaves_api_routes_alone():
    import re

    with open(os.path.join(ROOT, "vercel.json")) as f:
        config = json.load(f)
    (rewrite,) = config["rewrites"]
    pattern = re.compile("^" + rewrite["source"] + "$")
    assert pattern.match("/") and pattern.match("/some/page")
    assert not pattern.match("/api/scan")
