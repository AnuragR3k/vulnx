import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import { ReactLenis } from "lenis/react";
import ScrollStatement from "./ScrollStatement.jsx";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const REPO = "https://github.com/AnuragR3k/vulnx";

// Shown before the first scan: example.com in the shape the API returns.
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

const LAYERS = [
  {
    id: "headers", tone: "cobalt", name: "Security headers",
    line: "VulnX reads the response headers of your address and grades six of them.",
    loop: [["GET", "/ HTTP/1.1"], ["READ", "strict-transport-security"], ["FLAG", "content-security-policy: not sent"], ["SCORE", "41 of 100 points"]],
    flag: 2,
    measures: ["HSTS", "CSP", "X-Frame-Options", "Referrer-Policy"],
    result: "A letter grade from A+ to F, with the value each header sent.",
  },
  {
    id: "tls", tone: "mint", name: "TLS certificate",
    line: "VulnX opens a TLS connection and reads the protocol, the issuer and the expiry date.",
    loop: [["OPEN", "example.com:443"], ["READ", "TLSv1.3, issued by DigiCert"], ["CHECK", "expires in 80 days"], ["SCORE", "24 of 40 points"]],
    flag: -1,
    measures: ["Protocol", "Issuer", "Days left"],
    result: "The certificate facts, and a warning when it expires within 30 days.",
  },
  {
    id: "xss", tone: "amber", name: "Reflected XSS",
    line: "VulnX follows your links one level deep and sends a script tag to each page.",
    loop: [["CRAWL", "/ found 12 links"], ["SEND", "?input=<script>alert('XSS')</script>"], ["FLAG", "/search printed it back unescaped"], ["DONE", "12 pages tested"]],
    flag: 2,
    measures: ["Every same-site link", "Query input"],
    result: "Each page that printed the script back, with its address.",
  },
  {
    id: "sql", tone: "coral", name: "SQL error leaks",
    line: "VulnX sends three quote probes to each page and looks for database error text.",
    loop: [["SEND", "?id=' OR '1'='1"], ["READ", "response body, 4.1 kB"], ["FLAG", "\"SQL syntax\" found in /item"], ["DONE", "3 probes a page"]],
    flag: 2,
    measures: ["Quote probes", "Error text"],
    result: "Each address whose response leaked a database error.",
  },
];

const QUESTIONS = [
  ["Which sites can I scan?", "Only sites you own or have written permission to test. The XSS and SQL probes send real test input to the site."],
  ["Does VulnX keep my results?", "No. The report lives in your browser tab and the server stores nothing. Download it if you want a copy."],
  ["Why was my address refused?", "It resolves to a private, local or reserved address. VulnX only scans hosts on the public internet, and checks every redirect too."],
  ["How long does a scan take?", "Usually 10 to 40 seconds, depending on how many links the page has and how fast the site answers."],
  ["Can VulnX run on my own server?", "Yes. Clone the repository, install the Python requirements and run app.py, then start the frontend with npm."],
];

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function tone(grade) {
  if (!grade) return "f";
  return grade.startsWith("A") ? "a" : grade[0].toLowerCase();
}

/* Every check of a report as one row: six headers, the certificate, then the two injection tests. */
function checks(report) {
  const g = report.grade;
  const rows = (g?.headers ?? []).map((h) => ({
    id: h.name, kind: "Header", tone: "cobalt", name: h.name, status: h.status,
    points: `${h.points}/${h.max_points} pts`, body: h.description,
    value: h.detail && h.detail !== "Missing" ? `${h.name.toLowerCase()}: ${h.detail}` : "Not sent",
  }));
  if (g?.ssl) {
    const c = g.ssl.certificate;
    rows.push({
      id: "tls", kind: "TLS", tone: "mint", name: "TLS certificate",
      status: !g.ssl.enabled ? "fail" : g.ssl.issues?.length ? "warn" : "pass",
      points: `${g.ssl.points}/${g.ssl.max_points} pts`,
      body: c ? `${g.ssl.protocol ?? "TLS"}, issued by ${c.issuer}.` : "The site did not answer over HTTPS.",
      value: c ? `expires ${new Date(c.valid_until).toLocaleDateString(undefined, { dateStyle: "medium" })}, ${c.days_remaining} days left${g.ssl.issues?.length ? `\n${g.ssl.issues.join("\n")}` : ""}` : "No certificate",
    });
  }
  for (const [type, label, t, body] of [
    ["XSS", "Reflected XSS", "amber", "A script tag sent to each linked page, then searched for in the response."],
    ["SQL Injection", "SQL error leaks", "coral", "Quote probes sent to each linked page, then the response searched for database errors."],
  ]) {
    const hits = report.findings.filter((f) => f.type === type);
    rows.push({
      id: type, kind: "Probe", tone: t, name: label, status: hits.length ? "fail" : "pass",
      points: `${hits.length} ${hits.length === 1 ? "page" : "pages"} failed`, body,
      value: hits.length ? hits.map((h) => h.url).join("\n") : "No page failed",
    });
  }
  return rows;
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Counts a number up from 0 when it changes (skipped under reduced motion). */
function useCountUp(value, ms = 900) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (value == null || reducedMotion()) return setShown(value);
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
}

/* True once the element has scrolled into view, for one-time reveals. */
function useInView() {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== "function") return setInView(true);
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setInView(true);
        io.disconnect();
      }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, inView];
}

function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Tag({ tone: t = "ink", children }) {
  return (
    <p className={`tag tag--${t}`}>
      <span className="tag__sq" aria-hidden="true" />
      {children}
    </p>
  );
}

/* Types a word out once, letter by letter, with a blinking block cursor after it. */
function useTypeOnce(word, { delay = 250, speed = 110 } = {}) {
  const [n, setN] = useState(() => (reducedMotion() ? word.length : 0));
  useEffect(() => {
    if (reducedMotion()) return undefined;
    let i = 0;
    let id;
    const start = setTimeout(function step() {
      i += 1;
      setN(i);
      if (i < word.length) id = setTimeout(step, speed);
    }, delay);
    return () => { clearTimeout(start); clearTimeout(id); };
  }, [word, delay, speed]);
  return word.slice(0, n);
}

function Logo({ typed = false }) {
  const text = useTypeOnce("VulnX");
  return (
    <a className="logo" href="#top" aria-label="VulnX">
      <span aria-hidden="true">{typed ? text : "VulnX"}</span>
      {typed && <span className="logo__caret" aria-hidden="true" />}
    </a>
  );
}

/* A small terminal line that types and deletes what VulnX checks, in a loop. */
const NAV_WORDS = ["headers", "tls certificate", "xss probes", "sql errors"];
function NavTicker() {
  const [word, setWord] = useState(0);
  const [len, setLen] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const still = reducedMotion();
  useEffect(() => {
    if (still) return undefined;
    const full = NAV_WORDS[word];
    let t;
    if (!deleting && len < full.length) t = setTimeout(() => setLen(len + 1), 70);
    else if (!deleting) t = setTimeout(() => setDeleting(true), 1600);
    else if (len > 0) t = setTimeout(() => setLen(len - 1), 35);
    else t = setTimeout(() => { setDeleting(false); setWord((word + 1) % NAV_WORDS.length); }, 250);
    return () => clearTimeout(t);
  }, [len, deleting, word, still]);
  return (
    <p className="ticker mono" aria-hidden="true">
      <span className="ticker__p">›</span> scanning <span className="ticker__w">{still ? "headers, tls, xss, sql" : NAV_WORDS[word].slice(0, len)}</span>
      <span className="ticker__caret" />
    </p>
  );
}

/* A nav link whose letters decode from random glyphs into the word on hover. */
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<>/#$%&";
function TypeLink({ href, children }) {
  const [text, setText] = useState(children);
  const timer = useRef();
  function play() {
    if (reducedMotion()) return;
    clearInterval(timer.current);
    let frame = 0;
    const steps = children.length * 2;
    timer.current = setInterval(() => {
      frame += 1;
      setText(children.split("").map((c, i) => (i < frame / 2 ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(""));
      if (frame >= steps) { clearInterval(timer.current); setText(children); }
    }, 28);
  }
  useEffect(() => () => clearInterval(timer.current), []);
  return (
    <a href={href} onMouseEnter={play} onFocus={play} aria-label={children}>
      <span aria-hidden="true">{text}</span>
    </a>
  );
}

/* True once the page has scrolled past the top, for the nav's glass state. */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return scrolled;
}

function ScanForm({ onReport, onBusy }) {
  const [url, setUrl] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!busy) return undefined;
    const started = Date.now();
    setSeconds(0);
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [busy]);

  useEffect(() => onBusy?.(busy), [busy, onBusy]);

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
    <form className="scan" id="scan" onSubmit={submit} noValidate>
      <label className="scan__label" htmlFor="vx-url">Website address</label>
      <div className="scan__row">
        <input id="vx-url" type="text" inputMode="url" autoComplete="url" spellCheck="false" placeholder="example.com"
          value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby="vx-status" aria-invalid={error ? "true" : undefined} />
        <button className="btn btn--ink" type="submit" disabled={busy}>
          {busy ? `Scanning ${seconds}s` : "Scan a site"}
          {!busy && <Arrow />}
        </button>
      </div>
      <label className="scan__consent">
        <input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
        I own this site or have written permission to test it
      </label>
      <p className={`scan__status${error ? " is-error" : ""}`} id="vx-status" role="status">
        {error ?? (busy ? "Most scans take 10 to 40 seconds." : "")}
      </p>
    </form>
  );
}

/* Hero picture: every check as a tile on the dotted paper, coloured by its result. */
function CheckBoard({ report, busy }) {
  const rows = checks(report);
  const g = report.grade;
  const score = useCountUp(g?.score);
  return (
    <div className={`board paper${busy ? " is-scanning" : ""}`} role="img" aria-label={`Grade ${g?.grade ?? "none"} for ${host(report.target)}: ${rows.filter((r) => r.status === "pass").length} of ${rows.length} checks passed`}>
      <div className={`board__grade tone-${tone(g?.grade)}`}>
        <span className="board__letter" key={report.scannedAt ?? "first"}>{busy ? "…" : g?.grade ?? "?"}</span>
        <span className="board__meta">
          <span className="mono">{host(report.target)}</span>
          <span className="mono">{busy ? "scanning…" : g ? `${score} / 100` : "no grade"}</span>
        </span>
      </div>
      <ul className="board__tiles" key={report.scannedAt ?? "first"}>
        {rows.map((r, n) => (
          <li key={r.id} className={`tile tile--${r.status} tile--${r.tone}`} style={{ "--i": n }}>
            <span className="tile__kind mono">{r.kind}</span>
            <span className="tile__name">{r.name}</span>
            <span className="tile__status mono">{STATUS[r.status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Report({ report }) {
  const rows = checks(report);
  const failed = rows.filter((r) => r.status !== "pass").length;

  function download() {
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const body = rows.map((r) => `<tr><td>${esc(STATUS[r.status])}</td><td>${esc(r.name)}</td><td>${esc(r.points)}</td><td>${esc(r.value)}</td></tr>`).join("");
    const html = `<!doctype html><meta charset="utf-8"><title>VulnX report: ${esc(host(report.target))}</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#0a0e0c}td{border-top:1px solid #ccc;padding:8px 6px;vertical-align:top;white-space:pre-wrap}table{border-collapse:collapse;width:100%}</style><h1>VulnX report: ${esc(host(report.target))}</h1><p>Grade ${esc(report.grade?.grade ?? "none")}, ${esc(report.grade?.score ?? 0)} of 100. ${esc(report.grade?.summary ?? "")}</p><p>Scanned ${esc(report.scannedAt ?? "")}</p><table>${body}</table>`;
    const href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    Object.assign(document.createElement("a"), { href, download: `vulnx-${host(report.target).replace(/[^a-z0-9]+/gi, "-")}.html` }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <section className="section" id="report" aria-labelledby="report-h" tabIndex={-1}>
      <div className="wrap">
        <div className="head-row">
          <h2 id="report-h">Checks, with evidence</h2>
          <p className="mono head-row__meta">
            {host(report.target)} · {report.scannedAt ?? "last scan"} · {rows.length} checks · {failed} to fix
          </p>
          {report.scannedAt && (
            <button type="button" className="text-link" onClick={download}>Download report <Arrow /></button>
          )}
        </div>
        <ul className={`evidence${report.scannedAt ? " is-fresh" : ""}`} key={report.scannedAt ?? "first"}>
          {rows.map((r, n) => (
            <li key={r.id} className={`evidence__row is-${r.status}`} style={{ "--i": n }}>
              <p className="evidence__side mono">
                <span>{r.kind}</span>
                <span>{r.points}</span>
              </p>
              <div className="evidence__main">
                <p className="evidence__src mono">
                  <span className={`chip chip--${r.status}`}>{STATUS[r.status]}</span>
                </p>
                <h3>{r.name}</h3>
                <p className="evidence__body">{r.body}</p>
                <pre className="evidence__value"><code>{r.value}</code></pre>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Layers() {
  const [i, setI] = useState(0);
  const layer = LAYERS[i];
  return (
    <section className="section" id="checks" aria-labelledby="checks-h">
      <div className="wrap">
        <div className="split-head">
          <div>
            <Tag tone="ink">Checks</Tag>
            <h2 id="checks-h">Four checks. <span className="dim">Each with its own layer.</span></h2>
          </div>
          <p className="split-head__aside">Every scan runs all four, from the outside in: the headers your server sends, the certificate it presents, then the pages behind its links.</p>
        </div>
        <div className="layers">
          <div className="layers__pick">
            <div className="stack" aria-hidden="true">
              {LAYERS.map((l, n) => (
                <span key={l.id} className={`stack__plate tone-bg-${l.tone}${n === i ? " is-on" : ""}`} style={{ "--n": n }} />
              ))}
            </div>
            <ul className="layers__list">
              {LAYERS.map((l, n) => (
                <li key={l.id}>
                  <button type="button" aria-pressed={n === i} className={n === i ? "is-on" : ""} onClick={() => setI(n)}>
                    <span className={`layers__sq tone-bg-${l.tone}`} aria-hidden="true" />
                    {l.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className={`layer tone-bg-${layer.tone}`} aria-live="polite" key={layer.id}>
            <p className="mono layer__count">Layer {String(i + 1).padStart(2, "0")} of 04</p>
            <h3>{layer.name}</h3>
            <p className="layer__line">{layer.line}</p>
            <div className="term">
              <p className="term__bar mono"><span>Scan log</span><span>{layer.id}</span></p>
              <ol className="term__lines">
                {layer.loop.map(([verb, text], n) => (
                  <li key={verb + n} className={n === layer.flag ? "is-flag" : ""} style={{ "--i": n }}>
                    <span className="mono term__verb">{verb}</span>
                    <span className="mono">{text}</span>
                  </li>
                ))}
              </ol>
            </div>
            <ul className="layer__chips">
              {layer.measures.map((m) => <li key={m}>{m}</li>)}
            </ul>
            <p className="mono layer__label">What you get</p>
            <p className="layer__result">{layer.result}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function App() {
  const [report, setReport] = useState(FIRST_REPORT);
  const [busy, setBusy] = useState(false);
  const [wordRef, wordIn] = useInView();
  const scrolled = useScrolled();

  function onReport(next) {
    setReport(next);
    requestAnimationFrame(() => {
      const el = document.getElementById("report");
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }

  const year = useMemo(() => new Date().getFullYear(), []);

  return (
    <>
      <a className="skip" href="#scan">Skip to the scanner</a>
      <header className={`nav${scrolled ? " is-scrolled" : ""}`}>
        <div className="wrap nav__bar">
          <div className="nav__brand">
            <Logo typed />
            <NavTicker />
          </div>
          <nav className="nav__links" aria-label="Main">
            <TypeLink href="#report">Report</TypeLink>
            <TypeLink href="#checks">Checks</TypeLink>
            <TypeLink href="#questions">Questions</TypeLink>
            <TypeLink href={REPO}>Source</TypeLink>
          </nav>
          <a className="btn btn--ink btn--sm" href="#scan">Scan a site</a>
        </div>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-h">
          <div className="wrap">
            <h1 id="hero-h">
              <span className="line">Scan your website.</span>
              <span className="line dim">See what attackers see.</span>
            </h1>
            <div className="hero__body">
              <div className="hero__text">
                <p className="hero__lead">
                  VulnX grades six security headers and the TLS certificate, then tests the pages behind
                  your links for reflected XSS and SQL error leaks. Free, open source, no account.
                </p>
                <ScanForm onReport={onReport} onBusy={setBusy} />
              </div>
              <CheckBoard report={report} busy={busy} />
            </div>
          </div>
        </section>

        <Report report={report} />
        <ScrollStatement />
        <Layers />

        <section className="section" id="questions" aria-labelledby="questions-h">
          <div className="wrap">
            <div className="head-row">
              <h2 id="questions-h">Questions, answered once</h2>
              <a className="text-link" href={REPO}>Read the source code <Arrow /></a>
            </div>
            <ol className="qa">
              {QUESTIONS.map(([q, a], n) => (
                <li key={q}>
                  <span className="mono qa__n">{String(n + 1).padStart(2, "0")}</span>
                  <h3>{q}</h3>
                  <p>{a}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="band" aria-labelledby="band-h">
          <div className="wrap band__grid">
            <div>
              <Tag tone="ink">Use the API</Tag>
              <h2 id="band-h">Scan from your terminal <span className="band__soft">or from this page.</span></h2>
              <p className="band__text">The scanner is one POST request. Send an address you may test and read the same report as JSON.</p>
              <div className="band__actions">
                <a className="btn btn--ink" href="#scan">Scan a site <Arrow /></a>
                <a className="btn btn--line" href={REPO}>Read the source code <Arrow /></a>
              </div>
            </div>
            <div className="term term--band">
              <p className="term__bar mono"><span>Terminal</span><span>bash</span></p>
              <pre className="term__code mono"><code><span className="term__p">$</span> curl -X POST https://vulnx.vercel.app/api/scan \{"\n"}    -H 'Content-Type: application/json' \{"\n"}    -d '{"{"}"url": "example.com"{"}"}'{"\n\n"}<span className="term__out">{"{"} "security_grade": {"{"} "grade": "D", "score": 41, ... {"}"},{"\n"}  "vulnerabilities": [] {"}"}</span></code></pre>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap">
          <div className="footer__top">
            <div className="footer__about">
              <Logo />
              <p>A website security scanner for headers, certificates and injection leaks. Open source, built by Anurag Raghatwan.</p>
            </div>
            <div className="footer__cols">
              <div><p className="tag tag--cobalt"><span className="tag__sq" />Scanner</p><a href="#scan">Scan a site</a><a href="#report">The report</a></div>
              <div><p className="tag tag--mint"><span className="tag__sq" />Checks</p><a href="#checks">Headers and TLS</a><a href="#checks">XSS and SQL</a></div>
              <div><p className="tag tag--amber"><span className="tag__sq" />Project</p><a href={REPO}>Source code</a><a href={`${REPO}/issues`}>Report a bug</a></div>
              <div><p className="tag tag--coral"><span className="tag__sq" />Author</p><a href="https://anuragr3k.vercel.app/">Portfolio</a><a href="https://github.com/AnuragR3k">GitHub</a></div>
            </div>
          </div>
          <p ref={wordRef} className={`footer__word${wordIn ? " is-in" : ""}`} aria-hidden="true">
            {"VulnX".split("").map((ch, n) => <span key={n} style={{ "--i": n }}>{ch}</span>)}
          </p>
          <div className="footer__legal">
            <span>Scan only sites you own or have permission to test.</span>
            <span>Scroll animation adapted from <a href="https://skiper-ui.com">Skiper UI</a> (Skiper 31)</span>
            <span>© {year} VulnX</span>
          </div>
        </div>
      </footer>
    </>
  );
}

// Lenis smooths the page's scroll for the Skiper 31 animation; skipped under reduced motion.
const root = createRoot(document.getElementById("root"));
root.render(reducedMotion() ? <App /> : <ReactLenis root><App /></ReactLenis>);
