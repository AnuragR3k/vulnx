import os
import logging
from flask import Flask, request, jsonify
from flask_cors import CORS
import time
from scanner import WebSecurityScanner  # Your custom scanner
from siem_integration import SIEMForwarder
from security_grade import analyze_security_posture
from target_validation import validate_target


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

app = Flask(__name__)

CORS_ORIGINS = [
    "https://vulnx.vercel.app",  # Your production URL
    "http://localhost:5173",      # For local testing
]
CORS_ORIGINS += [
    origin.strip()
    for origin in os.environ.get("VULNX_CORS_ORIGINS", "").split(",")
    if origin.strip()
]

CORS(app, origins=CORS_ORIGINS)

siem_forwarder = SIEMForwarder()

@app.route('/api/scan', methods=['POST'])
def scan():
    try:
        data = request.get_json(silent=True) or {}
        target_url = data.get('url')
        # Only basic mode, no mode param needed
        if not target_url:
            return jsonify({'error': 'URL is required'}), 400

        # Add https:// if the URL has no scheme at all
        if "://" not in target_url:
            target_url = 'https://' + target_url

        try:
            validate_target(target_url)
        except ValueError as target_error:
            logger.warning("[BASIC SCAN] Rejected target %s: %s", target_url, target_error)
            return jsonify({'error': str(target_error)}), 400

        logger.info("[BASIC SCAN] Starting scan on %s", target_url)
        scanner = WebSecurityScanner(target_url, max_depth=1)
        vulnerabilities = scanner.scan()
        logger.info("[BASIC SCAN] Found %d vulnerabilities", len(vulnerabilities))

        security_grade = analyze_security_posture(target_url)
        logger.info("[SECURITY GRADE] %s scored %s (%d/100)", target_url, security_grade["grade"], security_grade["score"])

        scan_id = SIEMForwarder.generate_scan_id()
        try:
            siem_forwarder.forward_scan_results(target_url, vulnerabilities, scan_id)
        except Exception as siem_error:
            # Never fail the scan response if SIEM forwarding raises unexpectedly.
            logger.error("[SIEM] Forwarding error (scan continues): %s", siem_error)

        return jsonify({'vulnerabilities': vulnerabilities, 'security_grade': security_grade}), 200

    except Exception:
        logger.exception("[SCAN ERROR]")
        return jsonify({'error': 'Scan failed'}), 500

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    debug = os.environ.get('FLASK_DEBUG', 'false').lower() in ('1', 'true', 'yes')
    logger.info("[SERVER] Starting VulnX backend on port %s", port)
    if siem_forwarder.enabled:
        logger.info("[SERVER] SIEM integration active — endpoint=%s", siem_forwarder.endpoint)
    else:
        logger.info("[SERVER] SIEM integration inactive — set SIEM_ENDPOINT to enable")
    app.run(debug=debug, port=port, host='0.0.0.0')