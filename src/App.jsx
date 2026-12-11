import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "@fontsource-variable/public-sans";
import "./index.css";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

const CHECKS = [
  {
    title: "Security headers",
    body: "Reads the response headers and scores Strict-Transport-Security, Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, Referrer-Policy and Permissions-Policy.",
  },
  {
    title: "TLS certificate",
    body: "Opens a TLS connection and checks the protocol version, the issuer, and how many days the certificate has left.",
  },
  {
    title: "Reflected XSS",
    body: "Crawls one level of same-site links and sends a script payload to each page to see whether it comes back unescaped.",
  },
  {
    title: "SQL error leaks",
    body: "Sends quote-based payloads in a query parameter and looks for database error text in the response.",
  },
];

const STATUS_LABEL = { pass: "Pass", warn: "Weak", fail: "Missing" };

function gradeTone(grade) {
  if (!grade) return "fail";
  if (grade.startsWith("A")) return "a";
  return grade.toLowerCase();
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
<style>body{font:15px/1.55 system-ui,sans-serif;color:#14233a;max-width:760px;margin:40px auto;padding:0 20px}
h1{font-size:28px;margin:0 0 4px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #c9d2dc;padding:8px 6px;vertical-align:top}
.g{font-size:64px;font-weight:800;line-height:1}</style></head><body>
<h1>VulnX report</h1><p>${escapeHtml(target)}<br>Scanned ${escapeHtml(scannedAt)}</p>
${grade ? `<p class="g">${escapeHtml(grade.grade)}</p><p>${grade.score}/100. ${escapeHtml(grade.summary)}</p>` : ""}
<h2>Findings</h2><ul>${found}</ul>
${rows ? `<h2>Security headers</h2><table>${rows}</table>` : ""}
</body></html>`;
}

function Placard({ grade }) {
  return (
    <div className={`placard tone-${gradeTone(grade.grade)}`} role="img" aria-label={`Grade ${grade.grade}, ${grade.score} out of 100`}>
      <span className="placard-letter">{grade.grade}</span>
      <span className="placard-score">{grade.score} of 100</span>
    </div>
  );
}

function Findings({ findings }) {
  if (!findings.length) {
    return (
      <p className="quiet">
        No reflected XSS or SQL error leaks on the pages VulnX tested. That covers one level of
        links from the address you entered, not the whole site.
      </p>
    );
  }
  return (
    <ul className="findings">
      {findings.map((f, i) => (
        <li key={`${f.type}-${i}`} className="finding">
          <span className="finding-type">{f.type}</span>
          <code className="finding-url">{f.url}</code>
        </li>
      ))}
    </ul>
  );
}

function HeaderChecklist({ headers }) {
  return (
    <table className="checklist">
      <thead>
        <tr>
          <th scope="col">Result</th>
          <th scope="col">Header</th>
          <th scope="col" className="num">Points</th>
        </tr>
      </thead>
      <tbody>
        {headers.map((h) => (
          <tr key={h.name}>
            <td>
              <span className={`status status-${h.status}`}>{STATUS_LABEL[h.status] ?? h.status}</span>
            </td>
            <td>
              <code className="header-name">{h.name}</code>
              <p className="header-desc">{h.description}</p>
              {h.detail && h.detail !== "Missing" && <code className="header-value">{h.detail}</code>}
            </td>
            <td className="num">
              {h.points}/{h.max_points}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Certificate({ ssl }) {
  const cert = ssl.certificate;
  const days = cert?.days_remaining;
  const daysTone = days == null ? "" : days > 30 ? "ok" : days > 0 ? "caution" : "bad";
  return (
    <>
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
              <dd className={daysTone}>
                {new Date(cert.valid_until).toLocaleDateString(undefined, { dateStyle: "medium" })}
                <span className="quiet"> · {days} days left</span>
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
    </>
  );
}

function Report({ report, onDownload }) {
  const { grade, findings, target, scannedAt } = report;
  return (
    <article className="report" aria-labelledby="report-title" tabIndex={-1}>
      <header className="report-head">
        {grade && <Placard grade={grade} />}
        <div className="report-summary">
          <h2 id="report-title">{grade ? grade.summary : "Scan finished"}</h2>
          <p className="target">{grade?.target ?? target}</p>
          <p className="quiet">Scanned {scannedAt}</p>
          {grade?.fetch_error && <p className="note">{grade.fetch_error}</p>}
          <button type="button" className="button-secondary" onClick={onDownload}>
            Download report
          </button>
        </div>
      </header>

      <section className="report-section" aria-labelledby="findings-title">
        <h3 id="findings-title">
          Findings <span className="count">{findings.length}</span>
        </h3>
        <Findings findings={findings} />
      </section>

      {grade?.headers?.length > 0 && (
        <section className="report-section" aria-labelledby="headers-title">
          <h3 id="headers-title">Security headers</h3>
          <HeaderChecklist headers={grade.headers} />
        </section>
      )}

      {grade?.ssl && (
        <section className="report-section" aria-labelledby="tls-title">
          <h3 id="tls-title">TLS certificate</h3>
          <Certificate ssl={grade.ssl} />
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
  const elapsed = useElapsed(loading);

  useEffect(() => {
    if (report) reportRef.current?.querySelector(".report")?.focus();
  }, [report]);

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
      setError(
        err instanceof TypeError
          ? "Couldn't reach the scanner. Check your connection and try again."
          : err.message,
      );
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
      <a className="skip" href="#scan">
        Skip to the scanner
      </a>
      <header className="site-head">
        <span className="wordmark">VulnX</span>
        <nav aria-label="Site">
          <a href="#checks">What it checks</a>
          <a href="https://github.com/AnuragR3k/vulnx">Source</a>
        </nav>
      </header>

      <main>
        <section className="hero" id="scan" aria-labelledby="hero-title">
          <div className="placard placard-empty" aria-hidden="true">
            <span className="placard-letter">?</span>
            <span className="placard-score">Your grade</span>
          </div>
          <h1 id="hero-title">How exposed is your website?</h1>
          <p className="lede">
            VulnX grades a site's security headers and TLS certificate, then probes its pages for
            reflected XSS and SQL error leaks. Results in under a minute.
          </p>

          <form className="scan-form" onSubmit={handleScan}>
            <label htmlFor="target" className="visually-hidden">
              Website address
            </label>
            <div className="scan-row">
              <input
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
              <button type="submit" disabled={loading || !permission}>
                {loading ? "Scanning…" : "Scan site"}
              </button>
            </div>
            <label className="consent">
              <input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} />
              <span>I own this site or have written permission to test it.</span>
            </label>
          </form>

          <div className="status-line" aria-live="polite">
            {loading && (
              <p>
                Scanning {url.trim()}… {elapsed}s. Most scans take 10 to 40 seconds.
              </p>
            )}
            {error && <p className="error">{error}</p>}
          </div>
        </section>

        <div ref={reportRef}>{report && <Report report={report} onDownload={handleDownload} />}</div>

        <section className="checks" id="checks" aria-labelledby="checks-title">
          <h2 id="checks-title">What VulnX checks</h2>
          <dl className="check-list">
            {CHECKS.map((c) => (
              <div key={c.title}>
                <dt>{c.title}</dt>
                <dd>{c.body}</dd>
              </div>
            ))}
          </dl>
          <p className="fine">
            Scans run from VulnX's server. Private and internal addresses are refused. Only scan
            sites you own or have permission to test: probing other people's sites can break the
            law where you live.
          </p>
        </section>
      </main>

      <footer className="site-foot">
        <p>
          Built by <a href="https://anuragr3k.vercel.app/">Anurag Raghatwan</a>. Open source on{" "}
          <a href="https://github.com/AnuragR3k/vulnx">GitHub</a>.
        </p>
      </footer>
    </>
  );
}
