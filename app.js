/* =========================================================================
   Lenore Brief — Flourish-style scrollytelling engine
   Chart-first, minimal chrome: a pinned SVG per chapter smoothly morphs
   between data states as you scroll; a small floating caption card carries
   the narrative. No modals, no side rails — the chart IS the insight.
   ========================================================================= */

const NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  setAttrs(node, attrs);
  return node;
}

function setAttrs(node, attrs = {}) {
  Object.entries(attrs).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    node.setAttribute(k, v);
  });
  return node;
}

function tip(node, text) {
  if (text) node.setAttribute("data-tip", text);
  return node;
}

function circumference(r) {
  return 2 * Math.PI * r;
}

function tintHex(hex, alphaHex) {
  return `${hex}${alphaHex}`;
}

/* --------------------------- Chapter copy + data ------------------------ */
/* Content and per-chart metrics live in data/brief.json so the brief can be
   regenerated from live Tableau MCP / Salesforce Org62 / Slack sources
   without touching this file — see data/tableau-source-catalog.json for the
   exact query runbook. FALLBACK_BRIEF is an identical embedded copy used if
   the fetch fails (e.g. opened via file:// or offline), so the prototype
   never breaks. */

const CHART_RENDERERS = {
  bubbles: mountBubbles,
  radialRings: mountRadialRings,
  lollipop: mountLollipop,
  heatGrid: mountHeatGrid,
  bump: mountBump,
  timeline: mountTimeline,
  trendLine: mountTrendLine,
  ladder: mountLadder,
  matrix: mountMatrix,
  network: mountNetwork,
  roadmap: mountRoadmap
};

const FALLBACK_BRIEF = {
  meta: {
    subjectName: "Lenore Lang",
    subjectTitle: "EVP, Sales",
    fiscalPeriod: "FQ3 FY2027",
    generatedAt: "2026-08-01T14:25:00-07:00",
    dataMode: "mock",
    dataModeLabel: "Mock snapshot",
    note: "Embedded fallback copy — data/brief.json could not be loaded."
  },
  chapters: [
    { id: "exec", accent: "#4C6FFF", kicker: "Executive Summary", title: "Day 1 foundation is strong but concentrated", freshness: "Aug 1, 2026 · 2:25 PM PT", source: "Tableau ACV + Specialist + Org62 + Slack", dashboard: "EVP, Sales Intelligence Brief", datasource: "Combined Tableau RLS + Org62 + Slack signals", chartType: "bubbles",
      phases: [
        { headline: "Day 1 opens at <strong>$7.07M</strong> closed ACV", body: "Lenore starts Q3 with credible Day-1 closed ACV — but the signal is concentrated in a few lines." },
        { headline: "Confidence rides on two signals", body: "A small number of large opportunities dominate decision confidence for the next few weeks." },
        { headline: "Quality of progression decides August", body: "Near-term outcome depends on progression quality, not broad pipeline volume." }
      ],
      metrics: { closedACVLabel: "$7.07M", commitACVLabel: "$112.4M", entrDeclineLabel: "-48% Y/Y",
        tips: { c1: "Closed ACV base signal · $7.07M Day-1", c2: "Commit concentration · $112.4M Day-1 Commit", c3: "ENTR recovery headwind · -48% Y/Y (Data Foundation)", c4: "Specialist coverage dependency · few named SEs" } }
    },
    { id: "q1", accent: "#00B8A9", kicker: "Q1 · Cloud + Segment Mix", title: "ENTR dominates with ~90% of closed ACV", freshness: "Aug 1, 2026", source: "Tableau Closed Business ACV (RLS)", dashboard: "Closed Business ACV", datasource: "Tableau ACV RLS", chartType: "radialRings",
      phases: [
        { headline: "<strong>$7.07M</strong> closed across all clouds", body: "Total Day-1 closed ACV is $7.07M heading into the quarter." },
        { headline: "ENTR carries <strong>90%</strong> of the total", body: "ENTR contributes about $6.35M while CMRCL contributes roughly $719K." },
        { headline: "Two clouds hold the line", body: "Other/ENTR and Slack/ENTR are the largest lines, with a long, low-value tail underneath." }
      ],
      metrics: { totalACV: 7.07, totalACVLabel: "$7.07M", totalTip: "Total Day-1 closed ACV · $7.07M", entrFrac: 0.9, entrLabel: "ENTR · $6.35M (90%)", cmrclLabel: "CMRCL · $719K (10%)",
        labels: ["$7.07M", "90% / 10%", "Cloud mix"], subs: ["Total closed ACV", "ENTR vs CMRCL", "within ENTR"],
        subRings: [
          { frac: 0.51, tone: "accent", tip: "Other/ENTR · $3.25M (51% of ENTR)" },
          { frac: 0.30, tone: "light", tip: "Slack/ENTR · $1.91M (30% of ENTR)" },
          { frac: 0.09, tone: "faint", tip: "Marketing/ENTR · $581K (9% of ENTR)" },
          { frac: 0.10, tone: "grey", tip: "Long-tail day-1 clouds · $609K (10% of ENTR)" }
        ] }
    },
    { id: "q2", accent: "#FF6B6B", kicker: "Q2 · Open Pipeline Concentration", title: "Large August deals carry quarter-shaping risk", freshness: "Aug 1, 2026", source: "Salesforce Org62", dashboard: "TMT hierarchy opportunity view", datasource: "Org62 opportunities", chartType: "lollipop",
      phases: [
        { headline: "Four deals, <strong>$64.5M</strong> combined", body: "Uber Renewal ($21.1M) and Anthropic Headless Early Renewal ($20.0M) lead the open stack." },
        { headline: "The backstop is thin", body: "August commit resilience concentrates in very few deals with limited cushion if they slip." },
        { headline: "Uber and DoorDash need to move", body: "Both require accelerated stage progression to stay credible in-quarter." }
      ],
      metrics: { maxScale: 22, deals: [
        { name: "Uber Renewal", value: 21.1, tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31" },
        { name: "Anthropic Headless", value: 20.0, tip: "Anthropic Headless Early Renewal · $20.0M" },
        { name: "DoorDash", value: 18.4, tip: "DoorDash Renewals Off Cycle · $18.4M · Best Case" },
        { name: "Anthropic Upside", value: 5.0, tip: "Anthropic Upside · $5.0M" }
      ] }
    },
    { id: "q3", accent: "#FFB020", kicker: "Q3 · Segment Gaps & Quarter-Close Risk", title: "ENTR recovery and commit depth define risk posture", freshness: "Aug 1, 2026", source: "Org62 + Lenore Jul 2 posts", dashboard: "Segment risk synthesis", datasource: "Org62 + Slack signal context", chartType: "heatGrid",
      phases: [
        { headline: "Data Foundation ENTR is down <strong>48%</strong> Y/Y", body: "ENTR recovery remains the highest structural risk entering Q3." },
        { headline: "A few named SEs carry Analytics", body: "Analytics open-pipe confidence concentrates in very few named specialists." },
        { headline: "MuleSoft's commit stack runs low-dollar", body: "The CMRCL commit stack is vulnerable to small execution misses." }
      ],
      metrics: { tips: ["Data Foundation ENTR recovery risk · -48% Y/Y", "Analytics coverage concentration · few named SEs", "MuleSoft CMRCL commit fragility · low-dollar stack", "Backloaded October exposure", "Commit depth pockets"] }
    },
    { id: "q4", accent: "#7C5CFC", kicker: "Q4 · Specialist Closed Won + Open Pipe", title: "Named specialist wins are strong, coverage is uneven", freshness: "Aug 1, 2026", source: "Tableau Specialist ACV Insights", dashboard: "Specialist ACV Insights", datasource: "Tableau Specialist RLS", chartType: "bump",
      phases: [
        { headline: "Burdick and Leonard lead Day-1 CW", body: "Paul Burdick ($2.15M) and Lauren Leonard ($1.87M) are strong named specialist leaders." },
        { headline: "Mary Love carries <strong>$3.58M</strong> OP alone", body: "Open pipeline depth is uneven, especially across Analytics specialist coverage." },
        { headline: "Roll-up rows still hide the map", body: "Roll-up rows dominate pipe and may hide coverage and mapping gaps." }
      ],
      metrics: { maxScale: 3.6, rows: [
        { name: "Paul Burdick", cw: 2.15, op: 0.6, tipCw: "Paul Burdick CW · $2.15M", tipOp: "Paul Burdick OP · $0.6M" },
        { name: "Lauren Leonard", cw: 1.87, op: 0.9, tipCw: "Lauren Leonard CW · $1.87M", tipOp: "Lauren Leonard OP · $0.9M" },
        { name: "Mary Love", cw: 0.4, op: 3.58, tipCw: "Mary Love CW · $0.4M", tipOp: "Mary Love OP · $3.58M" },
        { name: "Roll-up rows", cw: 0.3, op: 2.1, tipCw: "Roll-up CW (attribution gap)", tipOp: "Roll-up OP (attribution gap)", isRollup: true }
      ] }
    },
    { id: "slack", accent: "#FF5C93", kicker: "Slack Signals", title: "Strategic priorities are explicit at quarter start", freshness: "Jul 2 + Jul 27 context", source: "Lenore posts + Brian Ford snippet", dashboard: "Slack org channels", datasource: "Slack signals", chartType: "timeline",
      phases: [
        { headline: "Monthly discipline, full pipe, ENTR accountability", body: "Priorities emphasize making every month and full Q3 pipe generation." },
        { headline: "Sustain the Q2 strat momentum", body: "TMT narrative is about run-rate discipline after an exceptional Q2." },
        { headline: "Dreamforce is the joint lever", body: "Dreamforce is framed as a shared acceleration lever for both portfolios." }
      ],
      metrics: { nodes: [
        { label: "Jul 2 · DF priorities", tip: "Jul 2 Data Foundation priorities post" },
        { label: "Jul 2 · TMT priorities", tip: "Jul 2 TMT priorities post" },
        { label: "Trend", tip: "Day-1 commit and pipe-gen trend" },
        { label: "Jul 27 · MNW", tip: "Jul 27 MNW forecast snippet (Brian Ford)" }
      ] }
    },
    { id: "kpi", accent: "#2D9CDB", kicker: "KPI Scorecard", title: "Anchor metrics frame the quarter-close lens", freshness: "Aug 1, 2026", source: "Tableau + prior brief + Org62", dashboard: "KPI scorecard", datasource: "Cross-source KPI table", chartType: "trendLine",
      phases: [
        { headline: "$7.07M closed against <strong>$112.4M</strong> commit", body: "Day-1 Closed ACV is $7.07M with Day-1 Commit anchored at $112.4M." },
        { headline: "FQ2 closed at <strong>$198M</strong> commit", body: "That close-day reference should frame expectations for this quarter." },
        { headline: "Anthropic Headless is the pressure point", body: "It remains the highest urgency commit node in the scorecard." }
      ],
      metrics: { labels: ["$7.07M", "$112.4M", "$198M"], tips: ["Closed ACV · $7.07M", "Day-1 Commit anchor · $112.4M", "FQ2 commit reference · $198M", "Anthropic urgency node"] }
    },
    { id: "deals", accent: "#F2554C", kicker: "Deal Spotlight", title: "Top risks cluster around stage and timing readiness", freshness: "Aug 1, 2026", source: "Salesforce Org62", dashboard: "Top risk deals", datasource: "Org62 opportunity set", chartType: "ladder",
      phases: [
        { headline: "Anthropic Headless: <strong>$20.0M</strong> commit anchor", body: "It must close cleanly to hold the quarter's commit anchor." },
        { headline: "Uber and DoorDash face timing pressure", body: "Stage-to-close timing pressure is building on both deals." },
        { headline: "Green Dot and NVIDIA need proof", body: "Both bets need clear milestone credibility now." }
      ],
      metrics: { deals: [
        { name: "Anthropic Headless", tip: "Anthropic Headless · $20.0M · Commit" },
        { name: "Uber Renewal", tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31" },
        { name: "DoorDash", tip: "DoorDash · $18.4M · Best Case / Aug 31" },
        { name: "Green Dot", tip: "Green Dot · $1.6M · Stage 03" },
        { name: "NVIDIA", tip: "NVIDIA · early bet" }
      ] }
    },
    { id: "register", accent: "#E8590C", kicker: "Risk Register", title: "Severity is high where concentration meets uncertainty", freshness: "Aug 1, 2026", source: "Org62 + Tableau + Slack + prior runs", dashboard: "Risk register", datasource: "Cross-source risk table", chartType: "matrix",
      phases: [
        { headline: "Three items sit in the red zone", body: "Highest severity items are concentration-driven and readiness-driven." },
        { headline: "Org62 and Tableau agree", body: "Both signals align on August concentration and stage-path concerns." },
        { headline: "Two controls lead the response", body: "Stage/date correction and commit-depth reinforcement are top priority." }
      ],
      metrics: { risks: [{ tip: "High: ENTR recovery dependency" }, { tip: "High: August commit concentration" }, { tip: "High: Uber stage/date misalignment" }] }
    },
    { id: "synthesis", accent: "#6D5BD0", kicker: "Cross-Dashboard Synthesis", title: "All sources converge on the same strategic pattern", freshness: "Aug 1, 2026", source: "Tableau + Org62 + Slack", dashboard: "Cross-dashboard synthesis", datasource: "Combined evidence layer", chartType: "network",
      phases: [
        { headline: "Four sources, one story", body: "Closed ACV, pipeline, specialist, and Slack framing tell the same directional story." },
        { headline: "TMT momentum must offset ENTR recovery", body: "The two portfolios must balance for a stable quarter-close." },
        { headline: "A few paths carry the outcome", body: "Execution depends on advancing a small number of high-impact deal paths." }
      ],
      metrics: { sources: [{ tip: "Tableau Closed ACV" }, { tip: "Salesforce Org62 pipeline" }, { tip: "Tableau Specialist coverage" }, { tip: "Slack strategic framing" }] }
    },
    { id: "next", accent: "#16A34A", kicker: "Recommended Next Steps", title: "Six execution actions for week one", freshness: "Aug 1, 2026", source: "Brief recommendations", dashboard: "Action roadmap", datasource: "Brief action section", chartType: "roadmap",
      phases: [
        { headline: "Close Anthropic. Fix Uber's dates.", body: "Start with the highest-ACV items and resolve stage/date alignment now." },
        { headline: "Push DoorDash, Anthropic Upside, Green Dot", body: "Progression on these three is next in sequence." },
        { headline: "Pressure-test NVIDIA, build Dreamforce pipe", body: "Catalyst-driven actions close out the roadmap." }
      ],
      metrics: { steps: [{ tip: "1. Close Anthropic" }, { tip: "2. Clarify Uber stage/date" }, { tip: "3. Advance DoorDash + Anthropic Upside" }, { tip: "4. Move Green Dot to Commit" }, { tip: "5. Pressure-test NVIDIA path" }, { tip: "6. Build Dreamforce pipeline" }] }
    }
  ]
};

async function loadBrief() {
  try {
    const params = new URLSearchParams(window.location.search);
    const url = params.get("data") === "live" ? "./data/live.json" : "./data/brief.json";
    const res = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json || !Array.isArray(json.chapters) || !json.chapters.length) throw new Error("Malformed brief.json");
    return json;
  } catch (err) {
    console.warn("[brief] Falling back to embedded snapshot —", err.message);
    return FALLBACK_BRIEF;
  }
}

/* ------------------------------ Chart mounts ----------------------------- */
/* Each mount(svg, accent) builds the phase-0 shapes and returns
   update(phaseIndex) which mutates attributes only — CSS transitions
   (declared once in styles.css on .shape) do the morphing. */

function mountBubbles(svg, accent, metrics = {}) {
  const dim = "#d7dae3";
  const tips = metrics.tips || {};
  const c1 = tip(svgEl("circle", { class: "shape", cx: 160, cy: 190, r: 70, fill: accent, opacity: 0.8 }), tips.c1 || "Closed ACV base signal");
  const c2 = tip(svgEl("circle", { class: "shape", cx: 330, cy: 235, r: 62, fill: accent, opacity: 0.65 }), tips.c2 || "Commit concentration");
  const c3 = tip(svgEl("circle", { class: "shape", cx: 500, cy: 165, r: 54, fill: dim, opacity: 0.7 }), tips.c3 || "Recovery headwind");
  const c4 = tip(svgEl("circle", { class: "shape", cx: 615, cy: 265, r: 40, fill: dim, opacity: 0.6 }), tips.c4 || "Coverage dependency");
  const core = svgEl("circle", { class: "shape", cx: 380, cy: 235, r: 40, fill: "none", stroke: accent, "stroke-width": 2, opacity: 0 });
  [c1, c2, c3, c4, core].forEach((n) => svg.appendChild(n));

  const states = [
    { c1: { cx: 160, cy: 190, r: 70, opacity: 0.8, fill: accent }, c2: { cx: 330, cy: 235, r: 62, opacity: 0.65, fill: accent }, c3: { cx: 500, cy: 165, r: 54, opacity: 0.7, fill: dim }, c4: { cx: 615, cy: 265, r: 40, opacity: 0.6, fill: dim }, core: { r: 40, opacity: 0 } },
    { c1: { cx: 275, cy: 215, r: 96, opacity: 0.85, fill: accent }, c2: { cx: 420, cy: 210, r: 88, opacity: 0.8, fill: accent }, c3: { cx: 565, cy: 140, r: 30, opacity: 0.4, fill: dim }, c4: { cx: 635, cy: 285, r: 22, opacity: 0.35, fill: dim }, core: { r: 40, opacity: 0 } },
    { c1: { cx: 335, cy: 235, r: 68, opacity: 0.85, fill: accent }, c2: { cx: 415, cy: 235, r: 62, opacity: 0.8, fill: accent }, c3: { cx: 465, cy: 185, r: 26, opacity: 0.45, fill: dim }, c4: { cx: 470, cy: 285, r: 20, opacity: 0.4, fill: dim }, core: { cx: 380, cy: 235, r: 140, opacity: 0.7 } }
  ];

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    setAttrs(c1, s.c1);
    setAttrs(c2, s.c2);
    setAttrs(c3, s.c3);
    setAttrs(c4, s.c4);
    setAttrs(core, s.core);
  };
}

function mountRadialRings(svg, accent, metrics = {}) {
  const cx = 380, cy = 235;
  const light = tintHex(accent, "55");
  const faint = tintHex(accent, "2a");
  const entrFrac = metrics.entrFrac ?? 0.9;
  const toneMap = { accent, light, faint, grey: "#c9cee0" };
  const subRingDefs = metrics.subRings && metrics.subRings.length
    ? metrics.subRings
    : [
        { frac: 0.51, tone: "accent", tip: "Other/ENTR" },
        { frac: 0.30, tone: "light", tip: "Slack/ENTR" },
        { frac: 0.09, tone: "faint", tip: "Marketing/ENTR" },
        { frac: 0.10, tone: "grey", tip: "Long-tail day-1 clouds" }
      ];

  const rTotal = 168;
  const ringTotal = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: accent, "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round" }), metrics.totalTip || "Total Day-1 closed ACV");
  const cTotal = circumference(rTotal);
  setAttrs(ringTotal, { "stroke-dasharray": `${cTotal} 0`, "stroke-dashoffset": 0, opacity: 1 });

  const entrLen = cTotal * entrFrac;
  const ringEntr = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: accent, "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round", opacity: 0 }), metrics.entrLabel || "ENTR");
  const ringCmrcl = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: "#c9cee0", "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round", opacity: 0 }), metrics.cmrclLabel || "CMRCL");
  setAttrs(ringEntr, { "stroke-dasharray": `${entrLen} ${cTotal - entrLen}`, "stroke-dashoffset": 0 });
  setAttrs(ringCmrcl, { "stroke-dasharray": `${cTotal - entrLen} ${entrLen}`, "stroke-dashoffset": -entrLen });

  const subRings = subRingDefs.map((cfg, i) => {
    const r = [128, 100, 72, 44][i] ?? 44 - (i - 3) * 20;
    const w = 15;
    const c = circumference(r);
    const len = c * cfg.frac;
    const node = tip(svgEl("circle", { class: "shape", cx, cy, r, fill: "none", stroke: toneMap[cfg.tone] || accent, "stroke-width": w, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round", opacity: 0, "stroke-dasharray": `${len} ${c - len}`, "stroke-dashoffset": 0 }), cfg.tip);
    svg.appendChild(node);
    return node;
  });

  svg.appendChild(ringTotal);
  svg.appendChild(ringEntr);
  svg.appendChild(ringCmrcl);

  const label = svgEl("text", { x: cx, y: cy - 6, "text-anchor": "middle", "font-size": 34, "font-weight": 700, fill: "#12141c", "font-family": "Fraunces, serif" });
  const sub = svgEl("text", { x: cx, y: cy + 22, "text-anchor": "middle", "font-size": 13, fill: "#565b6b", "font-family": "Inter, sans-serif", "font-weight": 600 });
  svg.appendChild(label);
  svg.appendChild(sub);

  const labels = metrics.labels || [metrics.totalACVLabel || "", "", "Cloud mix"];
  const subs = metrics.subs || ["Total closed ACV", "ENTR vs CMRCL", "within ENTR"];

  return function update(phaseIndex) {
    label.textContent = labels[phaseIndex];
    sub.textContent = subs[phaseIndex];
    if (phaseIndex === 0) {
      setAttrs(ringTotal, { opacity: 1 });
      setAttrs(ringEntr, { opacity: 0 });
      setAttrs(ringCmrcl, { opacity: 0 });
      subRings.forEach((n) => setAttrs(n, { opacity: 0 }));
    } else if (phaseIndex === 1) {
      setAttrs(ringTotal, { opacity: 0 });
      setAttrs(ringEntr, { opacity: 1 });
      setAttrs(ringCmrcl, { opacity: 1 });
      subRings.forEach((n) => setAttrs(n, { opacity: 0 }));
    } else {
      setAttrs(ringTotal, { opacity: 0 });
      setAttrs(ringEntr, { opacity: 0.35 });
      setAttrs(ringCmrcl, { opacity: 0.2 });
      subRings.forEach((n) => setAttrs(n, { opacity: 1 }));
    }
  };
}

function mountLollipop(svg, accent, metrics = {}) {
  const baseline = 380;
  const dim = "#d7dae3";
  const xs = [150, 300, 450, 600];
  const dealData = metrics.deals && metrics.deals.length ? metrics.deals : [
    { value: 21.1, tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31" },
    { value: 20.0, tip: "Anthropic Headless Early Renewal · $20.0M" },
    { value: 18.4, tip: "DoorDash Renewals Off Cycle · $18.4M · Best Case" },
    { value: 5.0, tip: "Anthropic Upside · $5.0M" }
  ];
  const deals = dealData.map((d, i) => ({ x: xs[i] ?? 150 + i * 150, value: d.value, name: d.name, tipBase: d.tip }));
  const maxScale = metrics.maxScale || 22;
  const scale = (v) => 20 + (v / maxScale) * 260;

  const stems = [];
  const dots = [];
  deals.forEach((d) => {
    const h = scale(d.value);
    const stem = svgEl("rect", { class: "shape", x: d.x - 3, y: baseline - h, width: 6, height: h, fill: dim, opacity: 0.55, rx: 3 });
    const dot = tip(svgEl("circle", { class: "shape", cx: d.x, cy: baseline - h, r: 16, fill: accent, opacity: 0.85 }), d.tipBase);
    svg.appendChild(stem);
    svg.appendChild(dot);
    stems.push({ stem, dot, d, h });
  });

  const base = svgEl("line", { class: "shape-static", x1: 90, y1: baseline, x2: 700, y2: baseline, stroke: "#e6e3dc", "stroke-width": 2 });
  svg.insertBefore(base, svg.firstChild);

  const states = [
    [1, 1, 1, 1].map((_, i) => ({ dotR: 16, stemOp: 0.55, dotOp: 0.85, dotFill: accent })),
    [1.15, 1.1, 1.05, 0.7].map((f, i) => ({ dotR: 16 * f, stemOp: i === 3 ? 0.25 : 0.65, dotOp: i === 3 ? 0.35 : 0.95, dotFill: accent })),
    [0, 1, 2, 3].map((i) => ({ dotR: i === 0 || i === 2 ? 20 : 12, stemOp: i === 0 || i === 2 ? 0.75 : 0.3, dotOp: i === 0 || i === 2 ? 1 : 0.4, dotFill: accent }))
  ];

  return function update(phaseIndex) {
    const state = states[phaseIndex];
    stems.forEach(({ stem, dot }, i) => {
      const s = state[i];
      setAttrs(dot, { r: s.dotR, opacity: s.dotOp, fill: s.dotFill });
      setAttrs(stem, { opacity: s.stemOp });
    });
  };
}

function mountHeatGrid(svg, accent, metrics = {}) {
  const tips = metrics.tips && metrics.tips.length ? metrics.tips : [
    "Data Foundation ENTR recovery risk",
    "Analytics coverage concentration",
    "MuleSoft CMRCL commit fragility",
    "Backloaded October exposure",
    "Commit depth pockets"
  ];
  const rects = [
    tip(svgEl("rect", { class: "shape", x: 76, y: 90, width: 280, height: 130, rx: 14, fill: accent, opacity: 0.35 }), tips[0]),
    tip(svgEl("rect", { class: "shape", x: 372, y: 90, width: 280, height: 130, rx: 14, fill: accent, opacity: 0.35 }), tips[1]),
    tip(svgEl("rect", { class: "shape", x: 76, y: 236, width: 576, height: 96, rx: 14, fill: accent, opacity: 0.25 }), tips[2]),
    tip(svgEl("rect", { class: "shape", x: 76, y: 348, width: 280, height: 46, rx: 12, fill: accent, opacity: 0.2 }), tips[3]),
    tip(svgEl("rect", { class: "shape", x: 372, y: 348, width: 280, height: 46, rx: 12, fill: accent, opacity: 0.2 }), tips[4])
  ];
  rects.forEach((r) => svg.appendChild(r));

  const states = [
    [0.85, 0.3, 0.28, 0.16, 0.16],
    [0.3, 0.85, 0.28, 0.16, 0.16],
    [0.25, 0.25, 0.85, 0.55, 0.55]
  ];

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    rects.forEach((r, i) => setAttrs(r, { opacity: s[i] }));
  };
}

function mountBump(svg, accent, metrics = {}) {
  const baseline = 380;
  const dim = "#d7dae3";
  const cwX = 260, opX = 560;
  const rows = metrics.rows && metrics.rows.length ? metrics.rows : [
    { name: "Paul Burdick", cw: 2.15, op: 0.6, tipCw: "Paul Burdick CW · $2.15M", tipOp: "Paul Burdick OP · $0.6M" },
    { name: "Lauren Leonard", cw: 1.87, op: 0.9, tipCw: "Lauren Leonard CW · $1.87M", tipOp: "Lauren Leonard OP · $0.9M" },
    { name: "Mary Love", cw: 0.4, op: 3.58, tipCw: "Mary Love CW · $0.4M", tipOp: "Mary Love OP · $3.58M" },
    { name: "Roll-up rows", cw: 0.3, op: 2.1, tipCw: "Roll-up CW (attribution gap)", tipOp: "Roll-up OP (attribution gap)", isRollup: true }
  ];
  const maxScale = metrics.maxScale || 3.6;
  const yOf = (v) => baseline - 30 - (v / maxScale) * 250;

  const elements = rows.map((row, i) => {
    const cwY = yOf(row.cw);
    const opY = yOf(row.op);
    const cwStem = svgEl("rect", { class: "shape", x: cwX + i * 6 - 44, y: cwY, width: 4, height: baseline - cwY, fill: dim, opacity: 0.4 });
    const opStem = svgEl("rect", { class: "shape", x: opX + i * 6 - 44, y: opY, width: 4, height: baseline - opY, fill: dim, opacity: 0.4 });
    const cwDot = tip(svgEl("circle", { class: "shape", cx: cwX + i * 6 - 42, cy: cwY, r: 14, fill: accent, opacity: 0.9 }), row.tipCw);
    const opDot = tip(svgEl("circle", { class: "shape", cx: opX + i * 6 - 42, cy: opY, r: 10, fill: accent, opacity: 0.45 }), row.tipOp);
    [cwStem, opStem, cwDot, opDot].forEach((n) => svg.appendChild(n));
    return { cwStem, opStem, cwDot, opDot, cwY, opY, dashed: Boolean(row.isRollup) };
  });

  const colLabelCw = svgEl("text", { x: cwX - 42, y: baseline + 34, "text-anchor": "middle", "font-size": 12, "font-weight": 700, fill: "#565b6b", "font-family": "Inter, sans-serif" });
  const colLabelOp = svgEl("text", { x: opX - 42, y: baseline + 34, "text-anchor": "middle", "font-size": 12, "font-weight": 700, fill: "#565b6b", "font-family": "Inter, sans-serif" });
  colLabelCw.textContent = "Closed Won";
  colLabelOp.textContent = "Open Pipe";
  svg.appendChild(colLabelCw);
  svg.appendChild(colLabelOp);

  return function update(phaseIndex) {
    elements.forEach((e, i) => {
      if (phaseIndex === 0) {
        setAttrs(e.cwDot, { r: 16, opacity: 0.95 });
        setAttrs(e.opDot, { r: 8, opacity: 0.3 });
        setAttrs(e.cwStem, { opacity: 0.55 });
        setAttrs(e.opStem, { opacity: 0.2 });
      } else if (phaseIndex === 1) {
        setAttrs(e.cwDot, { r: 10, opacity: 0.4 });
        setAttrs(e.opDot, { r: i === 2 ? 20 : 12, opacity: i === 2 ? 1 : 0.6 });
        setAttrs(e.cwStem, { opacity: 0.25 });
        setAttrs(e.opStem, { opacity: i === 2 ? 0.7 : 0.4 });
      } else {
        const isRollup = e.dashed;
        setAttrs(e.cwDot, { r: isRollup ? 12 : 9, opacity: isRollup ? 0.85 : 0.35, fill: isRollup ? "#b5432b" : accent });
        setAttrs(e.opDot, { r: isRollup ? 20 : 9, opacity: isRollup ? 0.95 : 0.35, fill: isRollup ? "#b5432b" : accent });
        setAttrs(e.cwStem, { opacity: isRollup ? 0.6 : 0.2 });
        setAttrs(e.opStem, { opacity: isRollup ? 0.75 : 0.2 });
      }
    });
  };
}

function mountTimeline(svg, accent, metrics = {}) {
  const y = 235;
  const dim = "#d7dae3";
  const xs = [150, 330, 480, 630];
  const nodeData = metrics.nodes && metrics.nodes.length ? metrics.nodes : [
    { label: "Jul 2 · DF priorities", tip: "Jul 2 Data Foundation priorities post" },
    { label: "Jul 2 · TMT priorities", tip: "Jul 2 TMT priorities post" },
    { label: "Trend", tip: "Day-1 commit and pipe-gen trend" },
    { label: "Jul 27 · MNW", tip: "Jul 27 MNW forecast snippet (Brian Ford)" }
  ];
  const nodes = nodeData.map((n, i) => ({ x: xs[i] ?? 150 + i * 150, label: n.label, tipText: n.tip }));
  const line = svgEl("line", { class: "shape-static", x1: 90, y1: y, x2: 700, y2: y, stroke: "#e6e3dc", "stroke-width": 3 });
  svg.appendChild(line);

  const dots = nodes.map((n) => {
    const dot = tip(svgEl("circle", { class: "shape", cx: n.x, cy: y, r: 14, fill: dim, opacity: 0.6 }), n.tipText);
    const tick = svgEl("rect", { class: "shape", x: n.x - 1, y: y + 22, width: 2, height: 0, fill: accent, opacity: 0 });
    svg.appendChild(dot);
    svg.appendChild(tick);
    return { dot, tick };
  });

  const labels = nodes.map((n) => {
    const t = svgEl("text", { x: n.x, y: y + 46, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: "#565b6b", "font-family": "Inter, sans-serif", opacity: 0 });
    t.textContent = n.label;
    svg.appendChild(t);
    return t;
  });

  const active = [[0], [1], [2, 3]];

  return function update(phaseIndex) {
    const activeSet = active[phaseIndex];
    dots.forEach((d, i) => {
      const isActive = activeSet.includes(i);
      setAttrs(d.dot, { r: isActive ? 22 : 12, fill: isActive ? accent : dim, opacity: isActive ? 1 : 0.55 });
      setAttrs(d.tick, { height: isActive ? 16 : 0, opacity: isActive ? 0.8 : 0 });
    });
    labels.forEach((l, i) => setAttrs(l, { opacity: activeSet.includes(i) ? 1 : 0 }));
  };
}

function mountTrendLine(svg, accent, metrics = {}) {
  const path = svgEl("path", {
    class: "shape-static",
    d: "M70,270 C170,270 170,120 270,120 C340,120 350,290 450,290 C530,290 550,190 640,190 C700,190 710,250 700,250",
    fill: "none",
    stroke: accent,
    "stroke-width": 5,
    opacity: 0.9
  });
  svg.appendChild(path);

  const defaultTips = ["Closed ACV", "Day-1 Commit anchor", "FQ2 commit reference", "Anthropic urgency node"];
  const tips = metrics.tips && metrics.tips.length ? metrics.tips : defaultTips;
  const points = [
    { cx: 270, cy: 120, tipText: tips[0] },
    { cx: 450, cy: 290, tipText: tips[1] },
    { cx: 640, cy: 190, tipText: tips[2] },
    { cx: 640, cy: 190, tipText: tips[3] }
  ];
  const dots = points.map((p) =>
    tip(svgEl("circle", { class: "shape", cx: p.cx, cy: p.cy, r: 9, fill: accent, opacity: 0.45 }), p.tipText)
  );
  dots.forEach((d) => svg.appendChild(d));

  const label = svgEl("text", { x: 380, y: 60, "text-anchor": "middle", "font-size": 30, "font-weight": 700, fill: "#12141c", "font-family": "Fraunces, serif" });
  svg.appendChild(label);
  const labels = metrics.labels && metrics.labels.length ? metrics.labels : ["$7.07M", "$112.4M", "$198M"];

  return function update(phaseIndex) {
    label.textContent = labels[phaseIndex];
    dots.forEach((d, i) => {
      const active = i === phaseIndex || (phaseIndex === 2 && i === 3);
      setAttrs(d, { r: active ? 16 : 8, opacity: active ? 1 : 0.35 });
    });
  };
}

function mountLadder(svg, accent, metrics = {}) {
  const coords = [[120, 260], [290, 140], [450, 210], [570, 300], [680, 330]];
  const dealData = metrics.deals && metrics.deals.length ? metrics.deals : [
    { tip: "Anthropic Headless · $20.0M · Commit" },
    { tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31" },
    { tip: "DoorDash · $18.4M · Best Case / Aug 31" },
    { tip: "Green Dot · $1.6M · Stage 03" },
    { tip: "NVIDIA · early bet" }
  ];
  const points = dealData.map((d, i) => ({ x: coords[i]?.[0] ?? 120 + i * 120, y: coords[i]?.[1] ?? 260, tipText: d.tip }));
  const d = `M${points.map((p) => `${p.x},${p.y}`).join(" L")}`;
  const path = svgEl("path", { class: "shape-static", d, fill: "none", stroke: "#c9cee0", "stroke-width": 3 });
  svg.appendChild(path);
  points.forEach((p) => {
    const grid = svgEl("line", { class: "shape-static", x1: p.x, y1: 40, x2: p.x, y2: 380, stroke: "#f0eee7", "stroke-width": 1 });
    svg.insertBefore(grid, path);
  });

  const dots = points.map((p) => tip(svgEl("circle", { class: "shape", cx: p.x, cy: p.y, r: 10, fill: "#c9cee0", opacity: 0.6 }), p.tipText));
  dots.forEach((n) => svg.appendChild(n));

  const groups = [[0], [1, 2], [3, 4]];

  return function update(phaseIndex) {
    const activeSet = groups[phaseIndex];
    dots.forEach((n, i) => {
      const isActive = activeSet.includes(i);
      setAttrs(n, { r: isActive ? 18 : 9, fill: isActive ? accent : "#c9cee0", opacity: isActive ? 1 : 0.45 });
    });
  };
}

function mountMatrix(svg, accent, metrics = {}) {
  const x0 = 110, y0 = 70, w = 560, h = 300;
  const grid = svgEl("rect", { class: "shape-static", x: x0, y: y0, width: w, height: h, rx: 16, fill: "#faf9f6", stroke: "#e6e3dc" });
  svg.appendChild(grid);
  for (let i = 1; i < 4; i++) {
    svg.appendChild(svgEl("line", { class: "shape-static", x1: x0 + (w / 4) * i, y1: y0, x2: x0 + (w / 4) * i, y2: y0 + h, stroke: "#efece4" }));
    svg.appendChild(svgEl("line", { class: "shape-static", x1: x0, y1: y0 + (h / 3) * i, x2: x0 + w, y2: y0 + (h / 3) * i, stroke: "#efece4" }));
  }
  const yLabel = svgEl("text", { x: x0 - 14, y: y0 + 20, "text-anchor": "end", "font-size": 11, fill: "#565b6b", "font-family": "Inter, sans-serif", "font-weight": 600 });
  yLabel.textContent = "Severity ↑";
  svg.appendChild(yLabel);
  const xLabel = svgEl("text", { x: x0 + w, y: y0 + h + 26, "text-anchor": "end", "font-size": 11, fill: "#565b6b", "font-family": "Inter, sans-serif", "font-weight": 600 });
  xLabel.textContent = "Likelihood →";
  svg.appendChild(xLabel);

  const positions = [
    [[560, 130], [560, 130], [530, 110]],
    [[500, 160], [500, 160], [470, 140]],
    [[440, 200], [460, 190], [330, 260]]
  ];
  const riskData = metrics.risks && metrics.risks.length ? metrics.risks : [
    { tip: "High: ENTR recovery dependency" },
    { tip: "High: August commit concentration" },
    { tip: "High: Uber stage/date misalignment" }
  ];
  const items = riskData.map((r, i) => ({ tipText: r.tip, pos: positions[i] ?? positions[positions.length - 1] }));
  const dots = items.map((item) => tip(svgEl("circle", { class: "shape", cx: item.pos[0][0], cy: item.pos[0][1], r: 20, fill: accent, opacity: 0.75 }), item.tipText));
  const halos = items.map(() => svgEl("circle", { class: "shape", cx: 0, cy: 0, r: 0, fill: "none", stroke: accent, "stroke-width": 2, opacity: 0 }));
  halos.forEach((n, i) => {
    setAttrs(n, { cx: items[i].pos[0][0], cy: items[i].pos[0][1] });
    svg.appendChild(n);
  });
  dots.forEach((n) => svg.appendChild(n));

  return function update(phaseIndex) {
    items.forEach((item, i) => {
      const [x, y] = item.pos[phaseIndex];
      const isThird = phaseIndex === 2;
      const emphasize = isThird ? i !== 2 : true;
      setAttrs(dots[i], { cx: x, cy: y, r: isThird ? (emphasize ? 26 : 14) : 20, opacity: isThird ? (emphasize ? 0.9 : 0.35) : 0.75 });
      setAttrs(halos[i], { cx: x, cy: y, r: phaseIndex >= 1 ? 30 : 0, opacity: phaseIndex >= 1 ? 0.5 : 0 });
    });
  };
}

function mountNetwork(svg, accent, metrics = {}) {
  const hub = { x: 380, y: 235 };
  const coords = [[190, 120], [570, 120], [200, 340], [570, 340]];
  const sourceData = metrics.sources && metrics.sources.length ? metrics.sources : [
    { tip: "Tableau Closed ACV" },
    { tip: "Salesforce Org62 pipeline" },
    { tip: "Tableau Specialist coverage" },
    { tip: "Slack strategic framing" }
  ];
  const sats = sourceData.map((s, i) => ({ x: coords[i]?.[0] ?? 190, y: coords[i]?.[1] ?? 120, tipText: s.tip }));
  const spokes = sats.map((s) => svgEl("line", { class: "shape", x1: hub.x, y1: hub.y, x2: s.x, y2: s.y, stroke: accent, "stroke-width": 2, opacity: 0.25 }));
  spokes.forEach((n) => svg.appendChild(n));
  const satDots = sats.map((s) => tip(svgEl("circle", { class: "shape", cx: s.x, cy: s.y, r: 42, fill: accent, opacity: 0.55 }), s.tipText));
  satDots.forEach((n) => svg.appendChild(n));
  const hubDot = tip(svgEl("circle", { class: "shape", cx: hub.x, cy: hub.y, r: 56, fill: accent, opacity: 0.85 }), "Cross-dashboard alignment core");
  svg.appendChild(hubDot);

  const states = [
    { hubR: 56, satR: [42, 42, 42, 42], spokeOp: 0.25 },
    { hubR: 50, satR: [50, 34, 50, 34], spokeOp: 0.4 },
    { hubR: 70, satR: [30, 30, 30, 30], spokeOp: 0.65 }
  ];

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    setAttrs(hubDot, { r: s.hubR });
    satDots.forEach((n, i) => setAttrs(n, { r: s.satR[i] }));
    spokes.forEach((n) => setAttrs(n, { opacity: s.spokeOp }));
  };
}

function mountRoadmap(svg, accent, metrics = {}) {
  const y = 235;
  const dim = "#d7dae3";
  const xs = [110, 220, 330, 440, 550, 660];
  const stepData = metrics.steps && metrics.steps.length ? metrics.steps : [
    { tip: "1. Close Anthropic" },
    { tip: "2. Clarify Uber stage/date" },
    { tip: "3. Advance DoorDash + Anthropic Upside" },
    { tip: "4. Move Green Dot to Commit" },
    { tip: "5. Pressure-test NVIDIA path" },
    { tip: "6. Build Dreamforce pipeline" }
  ];
  const steps = stepData.map((s, i) => ({ x: xs[i] ?? 110 + i * 110, tipText: s.tip }));
  const track = svgEl("rect", { class: "shape-static", x: 90, y: y - 3, width: 610, height: 6, rx: 3, fill: "#e6e3dc" });
  svg.appendChild(track);
  const fill = svgEl("rect", { class: "shape", x: 90, y: y - 3, width: 0, height: 6, rx: 3, fill: accent, opacity: 0.9 });
  svg.appendChild(fill);

  const dots = steps.map((s) => tip(svgEl("circle", { class: "shape", cx: s.x, cy: y, r: 12, fill: dim, opacity: 0.6 }), s.tipText));
  dots.forEach((n) => svg.appendChild(n));

  const widths = [220, 440, 610];
  const groups = [[0, 1], [2, 3], [4, 5]];

  return function update(phaseIndex) {
    setAttrs(fill, { width: widths[phaseIndex] });
    const activeSet = groups[phaseIndex];
    dots.forEach((n, i) => {
      const isActive = activeSet.includes(i);
      const isDone = i < activeSet[0];
      setAttrs(n, { r: isActive ? 16 : 10, fill: isActive || isDone ? accent : dim, opacity: isActive ? 1 : isDone ? 0.7 : 0.4 });
    });
  };
}

/* ------------------------------- App state ------------------------------- */

const state = {
  mode: "trusted",
  chapters: [],
  activeId: null
};

const storyRoot = document.getElementById("story");
const dotsRoot = document.getElementById("progress-dots");
const tooltip = document.getElementById("chart-tooltip");
const modeBadge = document.getElementById("mode-badge");
const toggleBtn = document.getElementById("toggle-mode-btn");
const dataBadge = document.getElementById("data-badge");

const infoPanel = document.createElement("div");
infoPanel.className = "info-panel";
document.body.appendChild(infoPanel);

const ENTRANCE_VARIANTS = ["pan-left", "pan-right", "rise"];

function buildChapters(chapters) {
  storyRoot.innerHTML = "";
  dotsRoot.innerHTML = "";
  state.chapters = [];

  chapters.forEach((chapter, index) => {
    const section = document.createElement("section");
    section.className = `chapter ${ENTRANCE_VARIANTS[index % ENTRANCE_VARIANTS.length]}`;
    section.id = `chapter-${chapter.id}`;
    section.style.setProperty("--chapter-accent", chapter.accent);

    const stage = document.createElement("div");
    stage.className = "chapter-stage";

    const backdrop = document.createElement("div");
    backdrop.className = "chapter-backdrop";
    stage.appendChild(backdrop);

    const frame = document.createElement("div");
    frame.className = "chapter-frame";

    const kickerRow = document.createElement("div");
    kickerRow.className = "chapter-kicker-row";
    kickerRow.innerHTML = `<span class="chapter-index">${String(index + 1).padStart(2, "0")}</span><span class="chapter-kicker">${chapter.kicker}</span>`;

    const title = document.createElement("h2");
    title.className = "chapter-title";
    title.textContent = chapter.title;

    const columns = document.createElement("div");
    columns.className = "chapter-columns";

    const chartCol = document.createElement("div");
    chartCol.className = "chart-col";

    const viewport = document.createElement("div");
    viewport.className = "chart-viewport";

    const svg = svgEl("svg", { viewBox: "0 0 760 460" });
    viewport.appendChild(svg);

    const infoTrigger = document.createElement("button");
    infoTrigger.className = "info-trigger";
    infoTrigger.type = "button";
    infoTrigger.setAttribute("aria-label", "Data quality info");
    infoTrigger.textContent = "i";
    viewport.appendChild(infoTrigger);
    chartCol.appendChild(viewport);

    const detailCol = document.createElement("div");
    detailCol.className = "detail-col";
    detailCol.innerHTML = `
      <p class="detail-brief"></p>
      <p class="detail-paragraph"></p>
      <p class="detail-direct-note">Direct-only mode: semantic normalization skipped — compare only, not a decision source.</p>
      <div class="detail-meta"><div class="phase-track"><div class="phase-fill"></div></div></div>
    `;
    detailCol.querySelector(".detail-brief").innerHTML = chapter.phases[0].headline;
    const paragraphEl = detailCol.querySelector(".detail-paragraph");
    chapter.phases.forEach((phase, i) => {
      const seg = document.createElement("span");
      seg.className = "seg";
      seg.textContent = phase.body;
      paragraphEl.appendChild(seg);
      if (i < chapter.phases.length - 1) paragraphEl.appendChild(document.createTextNode(" "));
    });

    columns.appendChild(chartCol);
    columns.appendChild(detailCol);

    frame.appendChild(kickerRow);
    frame.appendChild(title);
    frame.appendChild(columns);
    stage.appendChild(frame);
    section.appendChild(stage);
    storyRoot.appendChild(section);

    const renderChart = CHART_RENDERERS[chapter.chartType];
    const update = renderChart(svg, chapter.accent, chapter.metrics || {});
    update(0);
    Array.from(svg.querySelectorAll(".shape, .shape-static")).forEach((el, i) => {
      el.style.transitionDelay = `${Math.min(i * 45, 480)}ms`;
    });
    bindShapeTooltips(svg);
    bindInfoTrigger(infoTrigger, chapter);

    const dot = document.createElement("div");
    dot.className = "pdot";
    dot.style.setProperty("--dot-accent", chapter.accent);
    dot.innerHTML = `<span class="pdot-label">${chapter.kicker}</span>`;
    dot.addEventListener("click", () => {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    dotsRoot.appendChild(dot);

    state.chapters.push({
      chapter,
      section,
      stage,
      backdrop,
      fillEl: detailCol.querySelector(".phase-fill"),
      dot,
      update,
      hasEntered: false,
      ratio: 0
    });
  });
}

function revealChapter(entry) {
  if (entry.hasEntered) return;
  entry.hasEntered = true;
  entry.section.classList.add("in-view");

  const timers = [
    window.setTimeout(() => entry.update(1), 850),
    window.setTimeout(() => entry.update(2), 2000)
  ];
  entry.timers = timers;

  entry.fillEl.style.transitionDuration = "2500ms";
  window.requestAnimationFrame(() => {
    entry.fillEl.style.width = "100%";
  });
}

function bindShapeTooltips(svg) {
  svg.querySelectorAll("[data-tip]").forEach((node) => {
    node.addEventListener("pointerenter", (e) => showTooltip(e, node.getAttribute("data-tip")));
    node.addEventListener("pointermove", (e) => positionTooltip(e));
    node.addEventListener("pointerleave", hideTooltip);
  });
}

function showTooltip(e, text) {
  tooltip.textContent = text;
  tooltip.classList.add("visible");
  positionTooltip(e);
}

function positionTooltip(e) {
  tooltip.style.left = `${e.clientX}px`;
  tooltip.style.top = `${e.clientY}px`;
}

function hideTooltip() {
  tooltip.classList.remove("visible");
}

function bindInfoTrigger(trigger, chapter) {
  const text = `Freshness: ${chapter.freshness}\nSource: ${chapter.source}\nDashboard: ${chapter.dashboard}\nDatasource: ${chapter.datasource}`;
  const show = () => {
    infoPanel.textContent = state.mode === "direct" ? `${text}\n\nDirect-only mode: semantic normalization skipped — compare only.` : text;
    const rect = trigger.getBoundingClientRect();
    infoPanel.style.left = `${Math.min(rect.left - 240, window.innerWidth - 280)}px`;
    infoPanel.style.top = `${rect.bottom + 8}px`;
    infoPanel.classList.add("visible");
  };
  const hide = () => infoPanel.classList.remove("visible");
  trigger.addEventListener("pointerenter", show);
  trigger.addEventListener("pointerleave", hide);
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    show();
  });
}

document.addEventListener("click", (e) => {
  if (!infoPanel.contains(e.target)) infoPanel.classList.remove("visible");
});

/* ------------------------------ Reveal engine ----------------------------- */
/* Each chapter is a normal-height panel. An IntersectionObserver triggers a
   one-time "pan in from the side" entrance (varied per chapter) plus a short
   auto-play through the chart's richer states — no extra scrolling required
   to see the full insight, which renders as one complete text block. */

function updateActiveChapter() {
  let best = null;
  state.chapters.forEach((entry) => {
    if (!best || entry.ratio > best.ratio) best = entry;
  });
  if (best && best.ratio > 0 && best.chapter.id !== state.activeId) {
    state.activeId = best.chapter.id;
    state.chapters.forEach((e) => e.dot.classList.toggle("active", e === best));
    setBackdropTheme(best.chapter.accent);
  }
}

function setBackdropTheme(accent) {
  const tint = tintHex(accent, "10");
  document.querySelectorAll(".chapter-backdrop").forEach((el) => {
    el.style.background = `radial-gradient(circle at 30% 20%, ${tint} 0%, transparent 55%)`;
  });
}

const revealObserver = new IntersectionObserver(
  (observed) => {
    observed.forEach((obs) => {
      const entry = state.chapters.find((c) => c.section === obs.target);
      if (!entry) return;
      entry.ratio = obs.isIntersecting ? obs.intersectionRatio : 0;
      if (obs.isIntersecting && obs.intersectionRatio > 0.28) {
        revealChapter(entry);
      }
    });
    updateActiveChapter();
  },
  { threshold: [0, 0.15, 0.28, 0.5, 0.75, 1] }
);

function observeChapters() {
  state.chapters.forEach((entry) => revealObserver.observe(entry.section));
}

/* -------------------------------- Mode toggle ----------------------------- */

function setMode(mode) {
  state.mode = mode;
  document.body.classList.toggle("direct-mode", mode === "direct");
  modeBadge.textContent = mode === "trusted" ? "Trusted · Tableau MCP" : "Direct-only · Ungoverned";
  modeBadge.classList.toggle("direct", mode === "direct");
  toggleBtn.textContent = mode === "trusted" ? "See it without governance" : "Return to trusted view";
}

toggleBtn.addEventListener("click", () => setMode(state.mode === "trusted" ? "direct" : "trusted"));

/* ---------------------------------- Data indicator ------------------------ */

function renderDataBadge(meta) {
  if (!dataBadge) return;
  const isLive = meta.dataMode === "live";
  dataBadge.textContent = meta.dataModeLabel || (isLive ? "Live · Tableau MCP" : "Mock snapshot");
  dataBadge.classList.toggle("live", isLive);
  dataBadge.title = meta.generatedAt ? `Generated ${new Date(meta.generatedAt).toLocaleString()}${meta.note ? `\n${meta.note}` : ""}` : meta.note || "";
}

/* ---------------------------------- Boot ---------------------------------- */

loadBrief().then((brief) => {
  state.meta = brief.meta || {};
  renderDataBadge(state.meta);
  buildChapters(brief.chapters);
  observeChapters();
});
