/**
 * Scroll animation adapted from Skiper UI, "Skiper 31 ScrollAnimation_002"
 * by @gurvinder-singh02 (https://gxuri.me). Free to use and modify; attribution
 * to Skiper UI is required, and is also given in the site footer.
 *
 * Changes for VulnX: plain JavaScript and CSS instead of TypeScript and Tailwind;
 * VulnX's own words and check tags instead of the demo text and app icons; a still,
 * finished state under prefers-reduced-motion.
 */
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";

// V1: each letter starts pushed out from the centre and tipped back, then settles into the line.
function Letter({ char, index, centerIndex, progress }) {
  const d = index - centerIndex;
  const x = useTransform(progress, [0, 0.5], [d * 50, 0]);
  const rotateX = useTransform(progress, [0, 0.5], [d * 50, 0]);
  return (
    <motion.span className={`sx-char${char === " " ? " sx-space" : ""}`} style={{ x, rotateX }}>
      {char}
    </motion.span>
  );
}

// V3: each tag starts spread wide, lifted and turned, then lands in the row.
function Chip({ chip, index, centerIndex, progress }) {
  const d = index - centerIndex;
  const x = useTransform(progress, [0, 0.5], [d * 90, 0]);
  const rotate = useTransform(progress, [0, 0.5], [d * 50, 0]);
  const y = useTransform(progress, [0, 0.5], [-Math.abs(d) * 20, 0]);
  const scale = useTransform(progress, [0, 0.5], [0.75, 1]);
  return (
    <motion.li className={`sx-chip sx-chip--${chip.tone}`} style={{ x, rotate, y, scale }}>
      <span className="sx-chip__sq" aria-hidden="true" />
      {chip.label}
    </motion.li>
  );
}

const CHIPS = [
  { label: "HSTS", tone: "cobalt" },
  { label: "CSP", tone: "cobalt" },
  { label: "X-Frame", tone: "cobalt" },
  { label: "nosniff", tone: "cobalt" },
  { label: "TLS 1.3", tone: "mint" },
  { label: "Referrer", tone: "cobalt" },
  { label: "Permissions", tone: "cobalt" },
  { label: "XSS", tone: "amber" },
  { label: "SQL", tone: "coral" },
];

export default function ScrollStatement() {
  const still = useReducedMotion();
  const ref1 = useRef(null);
  const ref2 = useRef(null);
  const { scrollYProgress: p1 } = useScroll({ target: ref1 });
  const { scrollYProgress: p2 } = useScroll({ target: ref2 });

  const text = "Scan before attackers do";
  const chars = text.split("");
  const center = Math.floor(chars.length / 2);
  // keep each word whole when the line wraps; letters keep their index in the full line
  let at = 0;
  const words = text.split(" ").map((word) => {
    const item = { word, start: at };
    at += word.length + 1;
    return item;
  });
  const chipCenter = Math.floor(CHIPS.length / 2);

  if (still) {
    return (
      <section className="sx sx--still" aria-label="Scan before attackers do">
        <p className="sx-line">{text}</p>
        <p className="sx-lead">Nine checks in every scan</p>
        <ul className="sx-chips">
          {CHIPS.map((c) => (
            <li key={c.label} className={`sx-chip sx-chip--${c.tone}`}><span className="sx-chip__sq" aria-hidden="true" />{c.label}</li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="sx" aria-label="Scan before attackers do. Nine checks in every scan.">
      <div ref={ref1} className="sx-stage sx-stage--1">
        <p className="sx-line" aria-hidden="true">
          {words.map(({ word, start }, w) => (
            <span key={w} className="sx-word">
              {word.split("").map((c, k) => (
                <Letter key={k} char={c} index={start + k} centerIndex={center} progress={p1} />
              ))}
              {w < words.length - 1 && <Letter char=" " index={start + word.length} centerIndex={center} progress={p1} />}
            </span>
          ))}
        </p>
      </div>
      <div ref={ref2} className="sx-stage sx-stage--2">
        <p className="sx-lead" aria-hidden="true">
          <Bracket />
          <span>Nine checks in every scan</span>
          <Bracket flip />
        </p>
        <ul className="sx-chips" aria-hidden="true">
          {CHIPS.map((c, i) => (
            <Chip key={c.label} chip={c} index={i} centerIndex={chipCenter} progress={p2} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function Bracket({ flip }) {
  return (
    <svg className={`sx-bracket${flip ? " sx-bracket--flip" : ""}`} viewBox="0 0 27 78" fill="none" aria-hidden="true">
      <path fill="currentColor" d="M26.52 77.21h-5.75c-6.83 0-12.38-5.56-12.38-12.38V48.38C8.39 43.76 4.63 40 .01 40v-4c4.62 0 8.38-3.76 8.38-8.38V12.4C8.38 5.56 13.94 0 20.77 0h5.75v4h-5.75c-4.62 0-8.38 3.76-8.38 8.38V27.6c0 4.34-2.25 8.17-5.64 10.38 3.39 2.21 5.64 6.04 5.64 10.38v16.45c0 4.62 3.76 8.38 8.38 8.38h5.75v4.02Z" />
    </svg>
  );
}
