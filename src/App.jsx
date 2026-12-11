import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/inter-tight";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const REPO = "https://github.com/AnuragR3k/vulnx";

const STATS = [
  { value: "6", label: "security headers graded" },
  { value: "4", label: "checks in every scan" },
  { value: "<60s", label: "for a typical scan" },
  { value: "0", label: "scan results stored" },
];

const STATUS_LABEL = { pass: "Pass", warn: "Weak", fail: "Missing" };

function gradeTone(grade) {
  if (!grade) return "f";
  return grade.startsWith("A") ? "a" : grade.toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function buildReport(target, grade, findings, scannedAt) {
  const rows = (grade?.headers ?? [])
    .map((h) => `<tr><td>${escapeHtml(STATUS_LABEL[h.status] ?? h.status)}</td><td>${escapeHtml(h.name)}</td><td>${h.points}/${h.max_points}</td><td>${escapeHtml(h.detail ?? "")}</td></tr>`)
    .join("");
  const found = findings.length
    ? findings.map((f) => `<li><b>${escapeHtml(f.type)}</b> at ${escapeHtml(f.url)}</li>`).join("")
    : "<li>No XSS or SQL error leaks found on the pages tested.</li>";
  return `<!doctype html><html><head><meta charset="utf-8"><title>VulnX report: ${escapeHtml(target)}</title>
<style>body{font:15px/1.55 system-ui,sans-serif;color:#0c1424;max-width:760px;margin:40px auto;padding:0 20px}
h1{font-size:28px;margin:0 0 4px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #d5dbe5;padding:8px 6px;vertical-align:top}
.g{font-size:64px;font-weight:700;line-height:1}</style></head><body>
<h1>VulnX report</h1><p>${escapeHtml(target)}<br>Scanned ${escapeHtml(scannedAt)}</p>
${grade ? `<p class="g">${escapeHtml(grade.grade)}</p><p>${grade.score}/100. ${escapeHtml(grade.summary)}</p>` : ""}
<h2>Findings</h2><ul>${found}</ul>
${rows ? `<h2>Security headers</h2><table>${rows}</table>` : ""}
</body></html>`;
}

function Pill({ children }) {
  return (
    <p className="pill">
      <span className="pill-dot" aria-hidden="true" />
      <span className="pill-text">{children}</span>
      <span className="pill-dot" aria-hidden="true" />
    </p>
  );
}

/* Problem card visuals: small slices of what a report shows. */

function HeaderVisual() {
  return (
    <div className="mock" aria-hidden="true">
      <div className="mock-bar">
        <span>Response headers</span>
        <span className="mock-chip">200 OK</span>
      </div>
      <div className="mock-rows">
        <p><code>x-frame-options</code><span className="ok">DENY</span></p>
        <p><code>x-content-type-options</code><span className="ok">nosniff</span></p>
        <p><code>content-security-policy</code><span className="bad">missing</span></p>
        <p><code>permissions-policy</code><span className="bad">missing</span></p>
      </div>
    </div>
  );
}

function CertVisual() {
  return (
    <div className="mock" aria-hidden="true">
      <div className="mock-bar">
        <span>TLS certificate</span>
        <span className="mock-chip">TLSv1.3</span>
      </div>
      <div className="cert">
        <p className="cert-days">9<span> days left</span></p>
        <div className="cert-meter"><span /></div>
        <p className="cert-meta">Issued by Let's Encrypt</p>
      </div>
    </div>
  );
}

function XssVisual() {
  return (
    <div className="mock" aria-hidden="true">
      <div className="mock-bar">
        <span>/search?input=</span>
        <span className="mock-chip mock-chip-bad">reflected</span>
      </div>
      <pre className="mock-code">
        {"<p>Results for "}
        <mark>{"<script>alert('XSS')</script>"}</mark>
        {"</p>"}
      </pre>
    </div>
  );
}

const PROBLEMS = [
  {
    kicker: "Headers",
    title: "Your site loads fine. Its security headers don't.",
    body: "A missing Content-Security-Policy or a short HSTS lifetime never shows up in a browser. VulnX reads the response headers, grades six of them and shows the value it found.",
    Visual: HeaderVisual,
  },
  {
    kicker: "TLS",
    title: "The certificate expires on a Saturday night.",
    body: "VulnX opens a real TLS connection, reports the protocol and issuer, and counts the days left so a renewal never surprises you.",
    Visual: CertVisual,
  },
  {
    kicker: "Injection",
    title: "A search box that echoes back script.",
    body: "VulnX follows same-site links and sends a script payload and quote-based SQL probes to each page, then flags responses that reflect the payload or leak database errors.",
    Visual: XssVisual,
  },
];

function Report({ report, onDownload }) {
  const { grade, findings, target, scannedAt } = report;
  const ssl = grade?.ssl;
  const cert = ssl?.certificate;
  return (
    <article className="report" aria-labelledby="report-title" tabIndex={-1}>
      <header className="report-head">
        {grade && (
          <div className={`grade tone-${gradeTone(grade.grade)}`} role="img" aria-label={`Grade ${grade.grade}, ${grade.score} out of 100`}>
            <span className="grade-letter">{grade.grade}</span>
            <span className="grade-score">{grade.score} / 100</span>
          </div>
        )}
        <div className="report-summary">
          <h2 id="report-title">{grade ? grade.summary : "Scan finished"}</h2>
          <p className="report-target">{grade?.target ?? target}</p>
          <p className="muted small">Scanned {scannedAt}</p>
          {grade?.fetch_error && <p className="note">{grade.fetch_error}</p>}
          <button type="button" className="btn btn-ghost" onClick={onDownload}>
            Download report
          </button>
        </div>
      </header>

      <section className="report-section" aria-labelledby="findings-title">
        <h3 id="findings-title">
          Findings <span className="count">{findings.length}</span>
        </h3>
        {findings.length ? (
          <ul className="findings">
            {findings.map((f, i) => (
              <li key={`${f.type}-${i}`}>
                <span className="finding-type">{f.type}</span>
                <code>{f.url}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            No reflected XSS or SQL error leaks on the pages tested. That covers one level of links
            from the address you entered, not the whole site.
          </p>
        )}
      </section>

      {grade?.headers?.length > 0 && (
        <section className="report-section" aria-labelledby="headers-title">
          <h3 id="headers-title">Security headers</h3>
          <ul className="checklist">
            {grade.headers.map((h) => (
              <li key={h.name}>
                <span className={`status status-${h.status}`}>{STATUS_LABEL[h.status] ?? h.status}</span>
                <div className="check-body">
                  <code className="check-name">{h.name}</code>
                  <p className="muted small">{h.description}</p>
                  {h.detail && h.detail !== "Missing" && <code className="check-value">{h.detail}</code>}
                </div>
                <span className="check-points">
                  {h.points}/{h.max_points}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ssl && (
        <section className="report-section" aria-labelledby="tls-title">
          <h3 id="tls-title">TLS certificate</h3>
          <dl className="facts">
            <div>
              <dt>HTTPS</dt>
              <dd className={ssl.enabled ? "ok" : "bad"}>{ssl.enabled ? "Enabled" : "Not available"}</dd>
            </div>
            {ssl.protocol && (
              <div>
                <dt>Protocol</dt>
                <dd>{ssl.protocol}</dd>
              </div>
            )}
            {cert && (
              <>
                <div>
                  <dt>Issued by</dt>
                  <dd>{cert.issuer}</dd>
                </div>
                <div>
                  <dt>Expires</dt>
                  <dd className={cert.days_remaining > 30 ? "" : cert.days_remaining > 0 ? "warn" : "bad"}>
                    {cert.days_remaining} days left
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt>Points</dt>
              <dd>
                {ssl.points}/{ssl.max_points}
              </dd>
            </div>
          </dl>
          {ssl.issues?.length > 0 && (
            <ul className="issues">
              {ssl.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  );
}

function useElapsed(running) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    setSeconds(0);
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [running]);
  return seconds;
}

export default function App() {
  const [url, setUrl] = useState("");
  const [permission, setPermission] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const reportRef = useRef(null);
  const inputRef = useRef(null);
  const elapsed = useElapsed(loading);

  useEffect(() => {
    if (report) {
      const el = reportRef.current?.querySelector(".report");
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [report]);

  function focusScanner() {
    window.scrollTo({ top: 0, behavior: "smooth" });
    inputRef.current?.focus({ preventScroll: true });
  }

  async function handleScan(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setReport(null);
    const target = url.trim();
    try {
      const response = await fetch(`${API_BASE}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) {
        throw new Error(data.error || `The scanner returned an error (${response.status}). Try again in a minute.`);
      }
      setReport({
        target,
        grade: data.security_grade ?? null,
        findings: data.vulnerabilities ?? [],
        scannedAt: new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
      });
    } catch (err) {
      setError(err instanceof TypeError ? "Couldn't reach the scanner. Check your connection and try again." : err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleDownload() {
    const html = buildReport(report.grade?.target ?? report.target, report.grade, report.findings, report.scannedAt);
    const href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = `vulnx-${report.target.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "report"}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <>
      <a className="skip" href="#target">
        Skip to the scanner
      </a>

      <header className="nav">
        <a className="brand" href="#top">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          VulnX
        </a>
        <nav className="nav-links" aria-label="Site">
          <a href="#problems">What it finds</a>
          <a href="#how">How it works</a>
          <a href={REPO}>Source</a>
        </nav>
        <button type="button" className="btn btn-light btn-small" onClick={focusScanner}>
          Scan a site
        </button>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-glow" aria-hidden="true">
            <span className="glow-core" />
            <span className="glow-shade glow-shade-top" />
            <span className="glow-shade glow-shade-bottom" />
          </div>

          <div className="hero-inner">
            <Pill>Open-source web scanner</Pill>
            <h1 id="hero-title">
              Scan your site.
              <span className="hero-accent">See the gaps.</span>
            </h1>
            <p className="hero-lede">
              VulnX grades your security headers and TLS certificate, then probes your pages for
              reflected XSS and SQL error leaks. One address, one report, in under a minute.
            </p>

            <form className="scan" onSubmit={handleScan}>
              <label htmlFor="target" className="visually-hidden">
                Website address
              </label>
              <div className="scan-field">
                <input
                  ref={inputRef}
                  id="target"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck="false"
                  placeholder="example.com"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-light" disabled={loading || !permission}>
                  {loading ? "Scanning…" : "Scan site"}
                </button>
              </div>
              <label className="consent">
                <input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} />
                <span>I own this site or have written permission to test it</span>
              </label>
              <div className="scan-status" aria-live="polite">
                {loading && <p>Scanning {url.trim()}… {elapsed}s. Most scans take 10 to 40 seconds.</p>}
                {error && <p className="scan-error">{error}</p>}
              </div>
            </form>
          </div>

          <p className="hero-tags">Security headers&ensp;•&ensp;TLS certificate&ensp;•&ensp;Reflected XSS&ensp;•&ensp;SQL errors</p>
        </section>

        <div className="hero-foot">
          <p>From one address to a clear security report.</p>
          <nav aria-label="Checks">
            <a href="#problems">Headers</a>
            <a href="#problems">TLS</a>
            <a href="#problems">Injection</a>
          </nav>
        </div>

        <div className="wrap" ref={reportRef}>
          {report && <Report report={report} onDownload={handleDownload} />}
        </div>

        <section className="stats wrap" aria-label="VulnX in numbers">
          {STATS.map((s) => (
            <div key={s.label} className="stat">
              <p className="stat-value">{s.value}</p>
              <p className="stat-label">{s.label}</p>
            </div>
          ))}
        </section>

        <section className="problems wrap" id="problems" aria-labelledby="problems-title">
          <div className="section-head">
            <Pill>Sound familiar?</Pill>
            <h2 id="problems-title">
              Problems you only see
              <br />
              from the outside.
            </h2>
            <p>
              Your site looks fine in a browser. These are the gaps an attacker's tools spot first,
              and the ones VulnX checks for.
            </p>
          </div>

          <div className="problem-list">
            {PROBLEMS.map(({ kicker, title, body, Visual }) => (
              <article key={kicker} className="problem">
                <div className="problem-visual">
                  <Visual />
                </div>
                <div className="problem-text">
                  <p className="problem-kicker">{kicker}</p>
                  <h3>{title}</h3>
                  <p>{body}</p>
                  <button type="button" className="btn btn-light btn-small" onClick={focusScanner}>
                    Check my site
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="how wrap" id="how" aria-labelledby="how-title">
          <div className="section-head">
            <Pill>How it works</Pill>
            <h2 id="how-title">Three steps, no account.</h2>
          </div>
          <ol className="steps">
            <li>
              <h3>Enter an address</h3>
              <p>Type a domain you own or have permission to test. Private and internal addresses are refused.</p>
            </li>
            <li>
              <h3>VulnX scans it</h3>
              <p>It grades the response headers and certificate, follows same-site links one level deep and sends safe test payloads.</p>
            </li>
            <li>
              <h3>Read the report</h3>
              <p>A letter grade, every finding with its URL, and the exact header values. Download it as an HTML file.</p>
            </li>
          </ol>
        </section>
      </main>

      <footer className="footer wrap">
        <p>
          Built by <a href="https://anuragr3k.vercel.app/">Anurag Raghatwan</a>. Open source on <a href={REPO}>GitHub</a>.
        </p>
        <p className="muted">Scan only sites you own or have permission to test.</p>
      </footer>
    </>
  );
}
