"""Vercel Function for POST /api/scan.

Vercel serves this file at /api/scan and loads the WSGI `app` it exposes, so
the same Flask app runs locally (`python app.py`) and on Vercel.
"""

import os
import sys

# The function runs from the project root, but make the root importable
# explicitly so `app`, `scanner` and friends resolve however it is loaded.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import app  # noqa: E402,F401
