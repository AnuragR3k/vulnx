import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import "./page.css";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

// What the windows show before the first scan: a report for example.com in the shape the API returns.
const FIRST_REPORT = {
  target: "https://example.com/",
  scannedAt: null,
  findings: [],
  grade: {
    grade: "D",
    score: 41,
    summary: "No Content-Security-Policy, HSTS or Permissions-Policy.",
    target: "https://example.com/",
    headers: [
      { name: "Strict-Transport-Security", status: "fail", points: 0, max_points: 15, description: "Tells browsers to use HTTPS for every later visit.", detail: "Missing" },
      { name: "Content-Security-Policy", status: "fail", points: 0, max_points: 20, description: "Limits where scripts, styles and frames may load from.", detail: "Missing" },
      { name: "X-Frame-Options", status: "pass", points: 10, max_points: 10, description: "Stops other sites from framing the page.", detail: "SAMEORIGIN" },
      { name: "X-Content-Type-Options", status: "pass", points: 5, max_points: 5, description: "Stops browsers from guessing a file's type.", detail: "nosniff" },
      { name: "Referrer-Policy", status: "warn", points: 2, max_points: 5, description: "Controls how much of the address is sent to other sites.", detail: "unsafe-url" },
      { name: "Permissions-Policy", status: "fail", points: 0, max_points: 5, description: "Turns off browser features the site does not use.", detail: "Missing" },
    ],
    ssl: {
      enabled: true, protocol: "TLSv1.3", points: 24, max_points: 40, issues: [],
      certificate: { issuer: "DigiCert", valid_until: "2027-03-01T00:00:00Z", days_remaining: 80 },
    },
  },
};

const STATUS = { pass: "Pass", warn: "Weak", fail: "Missing" };

function tone(grade) {
  if (!grade) return "f";
  return grade.startsWith("A") ? "a" : grade[0].toLowerCase();
}

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/* Every row of the report window: six headers, the certificate, then the two injection tests. */
function checks(report) {
  const g = report.grade;
  const rows = (g?.headers ?? []).map((h) => ({
    id: h.name,
    name: h.name,
    sub: h.detail && h.detail !== "Missing" ? h.detail : "Not sent",
    status: h.status,
    points: `${h.points}/${h.max_points}`,
    body: h.description,
    value: h.detail && h.detail !== "Missing" ? `${h.name.toLowerCase()}: ${h.detail}` : null,
  }));
  if (g?.ssl) {
    const c = g.ssl.certificate;
    rows.push({
      id: "tls",
      name: "TLS certificate",
      sub: c ? `${g.ssl.protocol ?? "TLS"}, ${c.days_remaining} days left` : g.ssl.enabled ? g.ssl.protocol : "No HTTPS",
      status: !g.ssl.enabled ? "fail" : g.ssl.issues?.length ? "warn" : "pass",
      points: `${g.ssl.points}/${g.ssl.max_points}`,
      body: c ? `Issued by ${c.issuer}. Expires ${new Date(c.valid_until).toLocaleDateString(undefined, { dateStyle: "medium" })}.` : "The site did not answer over HTTPS.",
      value: g.ssl.issues?.length ? g.ssl.issues.join("\n") : null,
    });
  }
  for (const [type, label] of [["XSS", "Reflected XSS"], ["SQL Injection", "SQL error leaks"]]) {
    const hits = report.findings.filter((f) => f.type === type);
    rows.push({
      id: type,
      name: label,
      sub: hits.length ? `${hits.length} ${hits.length === 1 ? "page" : "pages"} failed` : "No page failed",
      status: hits.length ? "fail" : "pass",
      points: hits.length ? String(hits.length) : "0",
      body: type === "XSS"
        ? "A script tag sent in a query parameter, then read back from each linked page."
        : "Quote probes sent in a query parameter, then each response searched for database errors.",
      value: hits.length ? hits.map((h) => h.url).join("\n") : null,
    });
  }
  return rows;
}

function ScanForm({ onReport, busy, setBusy }) {
  const [url, setUrl] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [error, setError] = useState(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!busy) return undefined;
    const started = Date.now();
    setSeconds(0);
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [busy]);

  async function submit(event) {
    event.preventDefault();
    if (!url.trim()) return setError("Write the address of the site, like example.com.");
    if (!allowed) return setError("Tick the box to confirm you may test this site.");
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) throw new Error(data.error || `The scanner answered with an error (${response.status}). Try again in a minute.`);
      onReport({
        target: data.security_grade?.target ?? url.trim(),
        grade: data.security_grade ?? null,
        findings: data.vulnerabilities ?? [],
        scannedAt: new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
      });
    } catch (err) {
      setError(err instanceof TypeError ? "The scanner could not be reached. Check your connection and try again." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="vx-scan" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="vx-url">Website address</label>
        <div className="vx-scan__row">
          <input id="vx-url" name="url" type="text" inputMode="url" autoComplete="url" spellCheck="false"
            value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby="vx-url-err" aria-invalid={error ? "true" : undefined} />
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? `Scanning, ${seconds}s` : "Scan a site"}
          </button>
        </div>
      </div>
      <label className="vx-consent">
        <input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
        <span>I own this site or have written permission to test it</span>
      </label>
      <p className="vx-scan__status" id="vx-url-err" role="status">
        {error ?? (busy ? "Most scans take 10 to 40 seconds." : "")}
      </p>
    </form>
  );
}

function Bar({ report, children }) {
  return (
    <div className="ui-win__bar">
      <span className="ui-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span className="ui-win__crumb">VulnX <i>/</i> <b>{host(report.target)}</b></span>
      <span className="ui-spacer"></span>
      {children}
    </div>
  );
}

function HeroReport({ report }) {
  const g = report.grade;
  const rows = checks(report);
  return (
    <div className="ui ui-panel vx-hero-report" role="img" aria-label={`Report for ${host(report.target)}: grade ${g?.grade ?? "none"}`}>
      <Bar report={report}>
        <span className="ui-chip ui-chip--plain">{report.scannedAt ?? "Last scan"}</span>
      </Bar>
      <div className="vx-hero-report__head">
        <span className={`vx-grade vx-tone-${tone(g?.grade)}`}>{g?.grade ?? "?"}</span>
        <div>
          <p className="vx-hero-report__score">{g ? `${g.score} of 100 points` : "No grade"}</p>
          <p className="vx-hero-report__sum">{g?.summary ?? "The site could not be graded."}</p>
        </div>
      </div>
      <ul className="vx-rows">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="vx-rows__name">{r.name}</span>
            <span className={`vx-chip vx-chip--${r.status}`}>{STATUS[r.status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AppReport({ report }) {
  const rows = checks(report);
  const [openId, setOpenId] = useState(rows[0]?.id);
  useEffect(() => setOpenId(checks(report)[0]?.id), [report]);
  const open = rows.find((r) => r.id === openId) ?? rows[0];

  function download() {
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const body = rows.map((r) => `<tr><td>${esc(STATUS[r.status])}</td><td>${esc(r.name)}</td><td>${esc(r.points)}</td><td>${esc(r.value ?? r.sub)}</td></tr>`).join("");
    const html = `<!doctype html><meta charset="utf-8"><title>VulnX report: ${esc(host(report.target))}</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#26251e}td{border-top:1px solid #ccc;padding:8px 6px;vertical-align:top}table{border-collapse:collapse;width:100%}</style><h1>VulnX report: ${esc(host(report.target))}</h1><p>Grade ${esc(report.grade?.grade ?? "none")}, ${esc(report.grade?.score ?? 0)} of 100. ${esc(report.grade?.summary ?? "")}</p><p>Scanned ${esc(report.scannedAt ?? "")}</p><table>${body}</table>`;
    const href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const a = Object.assign(document.createElement("a"), { href, download: `vulnx-${host(report.target).replace(/[^a-z0-9]+/gi, "-")}.html` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <div className="ui app vx-app">
      <div className="app__pane app__pane--list">
        <div className="ui ui-panel ui-win">
          <Bar report={report} />
          <div className="ui-win__main">
            <div className="ui-win__cols" aria-hidden="true"><span>Check</span><span>Found</span><span>Result</span></div>
            <ul className="ui-win__rows vx-list">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" className={`vx-list__row${r.id === open?.id ? " is-on" : ""}`} aria-pressed={r.id === open?.id} onClick={() => setOpenId(r.id)}>
                    <span className="ui-win__who">{r.name}</span>
                    <span className="ui-win__sub">{r.sub}</span>
                    <span className={`vx-chip vx-chip--${r.status}`}>{STATUS[r.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="app__pane app__pane--open">
        {open && (
          <div className="ui ui-panel vx-open" aria-live="polite">
            <div className="vx-open__head">
              <h3>{open.name}</h3>
              <span className={`vx-chip vx-chip--${open.status}`}>{STATUS[open.status]}</span>
            </div>
            <p className="vx-open__points">{open.id === "XSS" || open.id === "SQL Injection" ? `${open.points} failed pages` : `${open.points} points`}</p>
            <p className="vx-open__body">{open.body}</p>
            <pre className="vx-open__value"><code>{open.value ?? "Nothing to show: the check passed or the header was not sent."}</code></pre>
            {report.scannedAt && (
              <button type="button" className="btn btn--secondary vx-open__dl" onClick={download}>Download the report</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function App() {
  const [report, setReport] = useState(FIRST_REPORT);
  const [busy, setBusy] = useState(false);
  const formRoot = document.getElementById("scan-form-root");
  const heroRoot = document.getElementById("hero-report-root");
  const appRoot = document.getElementById("app-report-root");

  function onReport(next) {
    setReport(next);
    document.getElementById("report")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  return (
    <>
      {formRoot && createPortal(<ScanForm onReport={onReport} busy={busy} setBusy={setBusy} />, formRoot)}
      {heroRoot && createPortal(<HeroReport report={report} />, heroRoot)}
      {appRoot && createPortal(<AppReport report={report} />, appRoot)}
    </>
  );
}

const host_el = document.createElement("div");
host_el.hidden = true;
document.body.append(host_el);
createRoot(host_el).render(<App />);
