# VulnX

> Automated web vulnerability scanning and reconnaissance toolkit for security testing.

VulnX is a cybersecurity tool built to automate common web reconnaissance and vulnerability discovery workflows. It combines security checks, reconnaissance, and scan results into a single workflow.

![VulnX: the scanner, the check board and the report](docs/screenshot.jpg)

## Features

- 🔎 Web reconnaissance
- 🛡️ Automated vulnerability checks
- ⚡ XSS testing
- 🔐 SSL/TLS certificate analysis
- 📊 Scan result visualization
- 🤖 Automated security testing workflow

## Tech Stack

- **Frontend:** React, Vite
- **Backend:** Python, Flask
- **Security:** Web reconnaissance, XSS testing, SSL/TLS analysis
- **Environment:** Linux

## Installation

```bash
git clone https://github.com/AnuragR3k/vulnx.git
cd vulnx
```

**Backend** (Flask API on port 5000):

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

**Frontend** (Vite on port 5173, proxies `/api` to the backend), in a second terminal:

```bash
npm install
npm run dev
```

SIEM forwarding (Elasticsearch / Wazuh) is optional: see [README_SIEM.md](README_SIEM.md).

## Deployment

One Vercel project serves both halves: Vercel builds the Vite frontend, and
`api/scan.py` runs the Flask app as a Vercel Function at `/api/scan`. Import the
repo in Vercel and deploy; no extra settings are needed. Optional environment
variables (`VULNX_CORS_ORIGINS`, `SIEM_*`) go in the Vercel project settings.

## Use Cases

- Web application security testing
- Bug bounty reconnaissance
- Vulnerability assessment
- Security research
- Learning web application security
- Automating repetitive security workflows

## Roadmap

- [ ] More vulnerability detection modules
- [ ] Improved reconnaissance
- [ ] Automated security reports
- [ ] Better scan visualization
- [ ] Parallel scanning
- [ ] Docker support

## Security

- Scan targets must be public `http`/`https` URLs: private, loopback, link-local,
  multicast, reserved and cloud-metadata addresses are refused, and redirects are
  validated hop by hop.
- CORS allows `https://vulnx.vercel.app` and `http://localhost:5173`. Add more
  origins with `VULNX_CORS_ORIGINS` (comma-separated).

## Disclaimer

VulnX is intended for authorized security testing, research, and educational purposes only.
Only scan systems that you own or have explicit permission to test.

## Author

Anurag
