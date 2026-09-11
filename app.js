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

/* Expands the tappable/hoverable hit area of a small SVG shape without
   changing its visual size: a transparent stroke is still hit-tested by
   the browser (pointer-events: visiblePainted treats a "transparent"
   paint as painted), so this is a zero-visual-cost way to make small dots
   easier to hit on touch devices. Skips shapes that already carry a real
   (non-transparent) stroke for visual purposes. */
function padHit(node, width = 14) {
  if (!node.hasAttribute("stroke") || node.getAttribute("stroke") === "transparent") {
    node.setAttribute("stroke", "transparent");
    node.setAttribute("stroke-width", String(width));
  }
  return node;
}

function markHero(node) {
  node.setAttribute("class", `${node.getAttribute("class") || ""} chart-hero`.trim());
  return node;
}

function circumference(r) {
  return 2 * Math.PI * r;
}

function tintHex(hex, alphaHex) {
  return `${hex}${alphaHex}`;
}

/* --------------------------- Direct-mode trust tiers --------------------- */
/* Every chart element can carry a "directTier" ("yellow" | "red" | "grey")
   sourced from a chapter's directMode.metrics overrides (see
   data/brief.json). These map to the research's four-tier legend:
     🟢 Live, governed, sourced        — trusted mode only, never a tier here
     🟡 Available but ungoverned       — yellow
     🔴 Not available / wrong number   — red
     ⚪ Requires manual reconstruction — grey (rendered hollow/dashed)
   applyDirectTier mutates a shape's attrs in place after its normal
   phase-state attrs have been applied, so tiered elements read as visually
   distinct (recolored, or hollowed-out with a dashed stroke) regardless of
   which chart type renders them. */

/* Tuned directly for legibility against the dark theme: a directTier only
   ever gets applied to a chapter once it's flipped into direct mode, and
   direct-only mode and dark mode are the same state for that chapter in
   this prototype (see .chapter-direct in styles.css, scoped per chapter
   rather than to the whole document) — so there's no separate light-mode
   value to preserve. */
const DIRECT_TIER_COLORS = { yellow: "#e5ac4d", red: "#ff7a5c", grey: "#b7c0d1" };

/* --------------------------- Sentiment/signal color system --------------- */
/* Orthogonal to DIRECT_TIER_COLORS above: those encode *data trust*
   (governed vs. ungoverned vs. missing in direct-only mode). These two
   encode *business sentiment* — whether the underlying number is good news,
   a risk/gap/decline, or genuinely neutral — and apply in trusted mode on
   the specific shapes/labels that actually carry that valence in a
   chapter's narrative (a decline, a coverage gap, a concentration risk, a
   spike). Deliberately not literal traffic-light red/green: a muted
   teal-green and a muted burnt-rust keep the same restrained editorial
   palette as the rest of the chart system while still reading as
   distinctly "good" vs. "risk" at a glance. Any element with a direct-mode
   directTier set still wins in direct mode (applyDirectTier runs after
   sentiment coloring), so the two systems never visually compete. */
const SIGNAL_POSITIVE = "#1F8A70";
const SIGNAL_RISK = "#C1440E";

function toneColor(tone, fallback) {
  if (tone === "positive") return SIGNAL_POSITIVE;
  if (tone === "risk") return SIGNAL_RISK;
  return fallback;
}

function applyDirectTier(node, tier, opts = {}) {
  if (!tier) {
    if (opts.clearWhenAbsent) setAttrs(node, { "stroke-dasharray": null });
    node.removeAttribute("data-direct-tier");
    return;
  }
  // Marks the element so the guided-reveal sequence (runGuidedReveal) can
  // find every tiered shape in a chapter's chart in DOM order and walk
  // through them one at a time, without each of the 11 chart renderers
  // needing to opt into that separately.
  node.setAttribute("data-direct-tier", tier);
  const color = DIRECT_TIER_COLORS[tier] || DIRECT_TIER_COLORS.grey;
  if (tier === "grey") {
    setAttrs(node, {
      fill: opts.strokeShape ? "none" : "#eef0f3",
      stroke: color,
      "stroke-width": opts.strokeWidth || 2,
      "stroke-dasharray": "4 3",
      opacity: opts.opacity ?? 0.55
    });
  } else {
    setAttrs(node, {
      fill: opts.strokeShape ? "none" : color,
      stroke: opts.strokeShape ? color : "none",
      "stroke-width": opts.strokeShape ? opts.strokeWidth || 3 : 0,
      "stroke-dasharray": null,
      opacity: opts.opacity ?? 0.82
    });
  }
}

/* Generic deep-merge for a chapter's directMode.metrics overrides onto its
   trusted metrics. Arrays are merged index-wise via a sparse {"0": {...}}
   map (partial field overrides, or a full replacement value at that index)
   so chapter authors only need to specify what actually changes; a plain
   array value instead replaces the whole array (used for e.g. chip lists
   swapped wholesale). Plain objects merge key-by-key recursively. Anything
   else is a full scalar replacement. */
function applyDirectOverrides(base, overrides) {
  if (overrides === undefined) return base;
  if (Array.isArray(base)) {
    if (Array.isArray(overrides)) return overrides;
    if (overrides && typeof overrides === "object") {
      return base.map((item, i) => {
        const o = overrides[String(i)];
        if (o === undefined) return item;
        if (o && typeof o === "object" && !Array.isArray(o) && item && typeof item === "object") {
          return { ...item, ...o };
        }
        return o;
      });
    }
    return base;
  }
  if (base && typeof base === "object" && overrides && typeof overrides === "object") {
    const merged = { ...base };
    Object.keys(overrides).forEach((k) => {
      merged[k] = applyDirectOverrides(base[k], overrides[k]);
    });
    return merged;
  }
  return overrides;
}

/* Per-chapter direct-mode state. Unlike an earlier version of this
   prototype, flipping the master "See it without Tableau's Knowledge
   Layer" toggle no longer rewrites all 11 chapters at once — only the
   chapters in state.revealedIds (the active one at toggle-on time, plus
   whichever new ones you scroll into afterward) actually render their
   direct-mode content. Everything below that used to read the global
   state.mode for a specific chapter's render now reads this instead. */
function isChapterDirect(chapter) {
  return state.mode === "direct" && state.revealedIds.has(chapter.id);
}

function buildEffectiveChapter(chapter, mode) {
  if (mode !== "direct" || !chapter.directMode) return chapter;
  const dm = chapter.directMode;
  const phases = applyDirectOverrides(chapter.phases, dm.phases);
  const metrics = applyDirectOverrides(chapter.metrics || {}, dm.metrics || {});
  return { ...chapter, phases, metrics };
}

/* Chapters whose directMode.tier is a single value (not "mixed") get their
   whole chart's primary accent swapped to that tier's color — a strong,
   uniform visual signal for chapters that are wholesale one tier ("q2" and
   "deals" are workable-but-ungoverned yellow; "slack" is a hard red wipe).
   "mixed" chapters keep their normal accent and rely on per-element
   directTier overrides instead, since only specific rows/shapes change. */
function resolveRenderAccent(chapter, mode) {
  if (mode !== "direct" || !chapter.directMode) return chapter.accent;
  const tier = chapter.directMode.tier;
  if (tier && tier !== "mixed" && DIRECT_TIER_COLORS[tier]) return DIRECT_TIER_COLORS[tier];
  return chapter.accent;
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
  dumbbell: mountDumbbell,
  timeline: mountTimeline,
  scaleBullet: mountScaleBullet,
  ladder: mountLadder,
  matrix: mountMatrix,
  network: mountNetwork,
  roadmap: mountRoadmap
};

const FALLBACK_BRIEF = {
  "meta": {
    "subjectName": "Lenore Lang",
    "subjectTitle": "EVP, Sales",
    "fiscalPeriod": "FQ3 FY2027",
    "generatedAt": "2026-08-01T14:25:00-07:00",
    "dataMode": "mock",
    "dataModeLabel": "Mock snapshot",
    "note": "Illustrative snapshot mirroring the Aug 1 Lenore Lang brief. See data/tableau-source-catalog.json for the live-query runbook that regenerates this file from Tableau MCP + Salesforce Org62 + Slack."
  },
  "chapters": [
    {
      "id": "exec",
      "accent": "#4C6FFF",
      "kicker": "Executive Summary",
      "title": "Day 1 foundation is strong but concentrated",
      "standfirst": "Day 1 opens at $7.07M in closed ACV — a credible foundation, but concentrated in just a few lines.",
      "freshness": "Aug 1, 2026 · 2:25 PM PT",
      "source": "Tableau ACV + Specialist + Org62 + Slack",
      "dashboard": "EVP, Sales Intelligence Brief",
      "datasource": "Combined Tableau RLS + Org62 + Slack signals",
      "chartType": "bubbles",
      "phases": [
        {
          "headline": "Day 1 opens at <strong>$7.07M</strong> closed ACV",
          "body": "The two largest lines carry most of it — Other/ENTR at $3.25M and Slack/ENTR at $1.91M — together <strong>73% of Day-1 ACV sitting in just two lines</strong>."
        },
        {
          "headline": "Confidence rides on two signals",
          "body": "Named specialists are already producing:<ul class=\"detail-list\"><li>Paul Burdick — $2.15M</li><li>Lauren Leonard — $1.87M</li><li>Todd Walcott — $1.83M</li></ul>But roll-up rows like Sales ($13.9M) and Other ($15.6M) still <strong>dwarf named attribution</strong> this early."
        },
        {
          "headline": "Quality of progression decides August",
          "body": "TMT carried June with a historic <strong>+1070% Y/Y</strong> Strat spike while Data Foundation ran a -48% Y/Y ENTR headwind — August's progression quality, not pipeline volume, decides whether the two portfolios balance."
        }
      ],
      "suggestedAction": "Get RevOps to map named-specialist ownership onto the $29.5M sitting in the Sales and Other roll-up rows this week, before August's trend read leans on that unattributed pipe.",
      "metrics": {
        "closedACVLabel": "$7.07M",
        "commitACVLabel": "$112.4M",
        "entrDeclineLabel": "-48% Y/Y",
        "namedTopLabel": "$2.15M",
        "tips": {
          "c1": "Day-1 closed ACV · $7.07M — led by Other/ENTR $3.25M + Slack/ENTR $1.91M — resolved against Tableau's certified ACV definition, not a guessed CRM formula.",
          "c2": "Day-1 Commit · $112.4M vs. FQ2 close-day Commit $198.0M reference anchor",
          "c3": "Data Foundation ENTR -48% Y/Y in June, vs. TMT Strat +1070% Y/Y spike",
          "c4": "Top named specialists: Burdick $2.15M · Leonard $1.87M · Walcott $1.83M — but roll-ups (Sales $13.9M, Other $15.6M, Service $6.2M, Integration $4.4M) still dwarf named attribution — RLS-scoped to Lenore's hierarchy automatically."
        },
        "chips": [
          {
            "label": "Q3 priority",
            "value": "Run rate discipline"
          },
          {
            "label": "Q3 priority",
            "value": "Core Cloud recovery"
          },
          {
            "label": "Q3 priority",
            "value": "100% pipe gen"
          },
          {
            "label": "Q3 priority",
            "value": "Dreamforce execution"
          }
        ]
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🔴 Most signals need Tableau or Slack",
        "badgeTip": "Closed ACV's formula, the Commit anchor, named-specialist attribution, and the Slack-sourced Strat/ENTR narrative all require Tableau semantics or Slack context Salesforce doesn't store.",
        "note": "3 of 4 headline signals here have no reliable Salesforce-only equivalent — Org62 alone would surface a smaller, unlabeled number with no narrative.",
        "breakdown": {
          "missing": "A governed \"ACV\" field — 4 competing Amount columns, no defined winner",
          "effect": "The $7.07M headline becomes a guess Lenore can't act on with confidence",
          "thesisTag": "T1",
          "thesis": "Metric definitions live in the analysis layer, not raw data — Salesforce alone can't arbitrate which Amount field is \"ACV.\"",
          "risk": "Present a materially wrong Day-1 number to Lenore as settled fact",
          "trustCost": "A confident wrong number costs more trust than a flagged unknown"
        },
        "phases": {
          "0": {
            "headline": "Day 1 opens at <strong>$7.07M</strong> — a number Salesforce can't produce",
            "body": "Org62 — Salesforce's CRM org, used interchangeably with \"Salesforce\" throughout this brief — has no governed \"ACV\" field: Amount, Tableau_Amount__c, Analytics_Amount__c, and AmountConverted__c all coexist on Opportunity with no definition of which one is \"ACV.\" A Salesforce-only brief would guess at a formula, or skip the number entirely."
          },
          "1": {
            "headline": "Named-specialist confidence disappears with Tableau",
            "body": "Burdick ($2.15M), Leonard ($1.87M), and Walcott ($1.83M) come from the Tableau Specialist RLS dataset. In Org62 alone, SpecialistForecast__c is manually maintained with variable completeness — most of this ACV would show as unmapped roll-up, not named reps."
          },
          "2": {
            "headline": "The Strat spike and ENTR headwind vanish entirely",
            "body": "TMT's +1070% Y/Y Strat spike and Data Foundation's -48% Y/Y ENTR headwind are both Slack-sourced. Salesforce contains zero record of either — a direct-only brief would say nothing about why August's progression quality matters."
          }
        },
        "strikes": {
          "1": [
            {
              "text": "Burdick ($2.15M), Leonard ($1.87M), and Walcott ($1.83M)",
              "tier": "grey"
            }
          ],
          "2": [
            {
              "text": "TMT's +1070% Y/Y Strat spike and Data Foundation's -48% Y/Y ENTR headwind",
              "tier": "red"
            }
          ]
        },
        "metrics": {
          "directTiers": {
            "c1": "grey",
            "c2": "red",
            "c3": "red",
            "c4": "grey"
          },
          "tips": {
            "c1": "⚪ Direct mode: \"ACV\" isn't a Salesforce field. Amount, Tableau_Amount__c, Analytics_Amount__c, and AmountConverted__c all exist on Opportunity with no definition of which is \"ACV\" — this $7.07M total can't be reliably reproduced.",
            "c2": "🔴 Direct mode: this Commit figure is a Tableau Forecasting SDM rollup. Salesforce's ForecastCategory field captures per-deal status, not a quarter-level Commit total with this definition — a different number, not just an unavailable one.",
            "c3": "🔴 Direct mode: zero Salesforce equivalent. The -48% Y/Y ENTR headwind and +1070% Y/Y TMT Strat spike are Slack-sourced narrative, not CRM fields.",
            "c4": "⚪ Direct mode: SpecialistForecast__c is a manually-maintained custom object with variable completeness — most of this ACV would show as unmapped roll-up, not named specialists."
          },
          "chips": {
            "0": {
              "value": "∅ Slack-only, no CRM field",
              "directTier": "red",
              "tip": "🔴 Data Foundation's Q3 priorities were posted to Slack on Jul 2 — Org62 has no object that stores strategic priority statements."
            },
            "1": {
              "value": "∅ Slack-only, no CRM field",
              "directTier": "red",
              "tip": "🔴 TMT's Q3 priorities are Slack-sourced, same as Data Foundation's — no Salesforce equivalent."
            },
            "2": {
              "value": "Partially inferable from Org62 pipeline",
              "directTier": "yellow",
              "tip": "🟡 Pipe-gen volume can be approximated from raw Org62 opportunity creation dates, but the \"100%\" target itself is a Slack-stated goal with no CRM record."
            },
            "3": {
              "value": "∅ Slack-only, no CRM field",
              "directTier": "red",
              "tip": "🔴 Dreamforce execution as a stated Q3 priority is Slack-sourced."
            }
          }
        }
      },
      "chartCaption": "4 revenue signals · $7.07M Day-1 closed ACV"
    },
    {
      "id": "q1",
      "accent": "#00B8A9",
      "kicker": "Q1 · Cloud + Segment Mix",
      "title": "ENTR dominates with ~90% of closed ACV",
      "standfirst": "Fifteen cloud and segment lines add up to $7.07M closed — and ENTR alone carries about 90% of it.",
      "freshness": "Aug 1, 2026",
      "source": "Tableau Closed Business ACV (RLS)",
      "dashboard": "Closed Business ACV",
      "datasource": "Tableau ACV RLS",
      "chartType": "radialRings",
      "phases": [
        {
          "headline": "<strong>$7.07M</strong> closed across all clouds",
          "body": "This is the same $7.07M from the Executive Summary, reorganized by Tableau's certified cloud/segment taxonomy — Other/ENTR and Slack/ENTR are still the two largest lines, but now sit alongside <strong>13 smaller lines</strong> that never surfaced by name upstream."
        },
        {
          "headline": "ENTR carries <strong>90%</strong> of the total",
          "body": "ENTR contributes about <strong>$6.35M</strong> while CMRCL contributes roughly $719K — Analytics is entirely CMRCL at $115K, worth watching as a Q4 specialist-coverage question."
        },
        {
          "headline": "Six ENTR lines hold the total",
          "body": "Other, Slack, Marketing, Sales, Salesforce Platform, and Service make up ENTR's $6.35M, with Other/ENTR alone <strong>requiring Finplan normalization</strong> as a likely multi-cloud line."
        }
      ],
      "suggestedAction": "Route the $3.25M Other/ENTR line through Finplan normalization this week — it's the single largest closed line and the most likely to be quietly blending multiple clouds.",
      "metrics": {
        "totalACV": 7.07,
        "totalACVLabel": "$7.07M",
        "totalTip": "Total Day-1 closed ACV · $7.07M across 15 cloud/segment lines",
        "entrFrac": 0.9,
        "entrLabel": "ENTR · $6.35M (90%)",
        "cmrclLabel": "CMRCL · $719K (10%)",
        "labels": [
          "$7.07M",
          "90% / 10%",
          "51% of ENTR"
        ],
        "subs": [
          "Total closed ACV",
          "ENTR vs CMRCL",
          "Other/ENTR — largest line"
        ],
        "subRings": [
          {
            "frac": 0.5117,
            "tone": "accent",
            "tip": "Other/ENTR · $3,247,533 (51% of ENTR) — likely a multi-cloud line, needs Finplan normalization — grouped via Tableau's certified APM L1 cloud taxonomy, the same vocabulary every ACV dashboard uses."
          },
          {
            "frac": 0.3011,
            "tone": "light",
            "tip": "Slack/ENTR · $1,911,461 (30% of ENTR)"
          },
          {
            "frac": 0.0915,
            "tone": "faint",
            "tip": "Marketing/ENTR · $580,968 (9% of ENTR)"
          },
          {
            "frac": 0.0513,
            "tone": "grey",
            "tip": "Sales/ENTR · $325,843 (5% of ENTR)"
          },
          {
            "frac": 0.0252,
            "tone": "faint",
            "tip": "Salesforce Platform/ENTR · $159,895 (3% of ENTR)"
          },
          {
            "frac": 0.0194,
            "tone": "grey",
            "tip": "Service/ENTR · $123,435 (2% of ENTR)"
          }
        ],
        "chips": [
          {
            "label": "Sales/CMRCL",
            "value": "$203,778",
            "offChart": true
          },
          {
            "label": "Service/CMRCL",
            "value": "$198,438",
            "offChart": true
          },
          {
            "label": "Platform/CMRCL",
            "value": "$140,934",
            "offChart": true
          },
          {
            "label": "Analytics/CMRCL",
            "value": "$115,000",
            "offChart": true
          },
          {
            "label": "Marketing/CMRCL",
            "value": "$30,250",
            "offChart": true
          },
          {
            "label": "Slack/CMRCL",
            "value": "$28,144",
            "offChart": true
          }
        ],
        "chipsNote": "CMRCL split — same $7.07M total, different lens than the ENTR rings above"
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🔴 \"Other\" and \"Analytics\" lines break",
        "badgeTip": "The ENTR/CMRCL segment split holds up reasonably well, but the two most specific insights — the Other/ENTR line and the Analytics/CMRCL split — depend on Tableau's APM L1 cloud taxonomy, which has no Salesforce field equivalent.",
        "note": "The two starred lines below — Other/ENTR and Analytics/CMRCL — are the exact \"would have been wrong or missing\" cases named in the source research.",
        "breakdown": {
          "missing": "Other/ENTR's $3.25M line — a Tableau APM L1 residual bucket, no Salesforce field",
          "effect": "The single largest Day-1 ACV line disappears from the read entirely",
          "thesisTag": "T4",
          "thesis": "The cloud/segment taxonomy is semantic capital — years of certified vocabulary Salesforce never encoded.",
          "risk": "Miss the biggest closed line and misjudge where the quarter's revenue came from",
          "trustCost": "Silence on the largest line reads as completeness, not omission"
        },
        "phases": {
          "0": {
            "headline": "<strong>$7.07M</strong> assumes a formula Salesforce doesn't define",
            "body": "Total closed ACV of $7.07M assumes a governed formula. Org62 has four different Amount-like fields on Opportunity; without the Tableau SDM, this total is ambiguous or must be estimated with a formula that varies by deal type."
          },
          "1": {
            "headline": "ENTR/CMRCL holds up, but \"Analytics\" breaks",
            "body": "The ENTR vs. CMRCL segment split is workable from an Account field — but Analytics' $115K, entirely CMRCL, is only correct because Tableau's APM L1 taxonomy groups the right product codes. A Product Family query in Org62 would likely split this differently, or not flag it as a Q4 specialist question at all."
          },
          "2": {
            "headline": "\"Other/ENTR\" $3.25M is functionally invisible",
            "body": "Other is a Tableau APM L1 residual bucket with no Salesforce field equivalent — the largest single Day-1 ACV line would not appear in a Salesforce-only query at all, let alone with the note that it likely needs Finplan normalization as a multi-cloud line."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "Total closed ACV of $7.07M",
              "tier": "grey"
            }
          ],
          "1": [
            {
              "text": "Analytics' $115K, entirely CMRCL",
              "tier": "red"
            }
          ],
          "2": [
            {
              "text": "the largest single Day-1 ACV line",
              "tier": "grey"
            }
          ]
        },
        "actionStrikes": [
          {
            "text": "$3.25M Other/ENTR line",
            "tier": "grey"
          },
          {
            "text": "it's the single largest closed line",
            "tier": "grey"
          }
        ],
        "metrics": {
          "subRings": {
            "0": {
              "directTier": "grey",
              "tip": "⚪ Direct mode: \"Other\" is a Tableau APM L1 residual bucket — no equivalent grouping field exists on Salesforce Opportunity. This $3.25M line would be invisible or need manual multi-cloud reconstruction, with no basis for the \"likely a multi-cloud line\" observation."
            }
          },
          "chips": {
            "3": {
              "value": "$115,000 — split unverifiable",
              "directTier": "red",
              "tip": "🔴 Direct mode: \"Analytics is entirely CMRCL\" requires APM L1 taxonomy. A Salesforce-only query grouping by Product Family would return a different, likely incorrect split — or miss the observation entirely."
            }
          }
        }
      },
      "chartCaption": "6 ENTR cloud lines · Other/ENTR leads at 51% ($3.25M)"
    },
    {
      "id": "q2",
      "accent": "#FF6B6B",
      "kicker": "Q2 · Open Pipeline Concentration",
      "title": "Large August deals carry quarter-shaping risk",
      "standfirst": "Fifteen open deals total $142.1M, led by Uber's $21.1M and Anthropic Headless's $20.0M Commit-category renewal.",
      "freshness": "Aug 1, 2026",
      "source": "Salesforce Org62",
      "dashboard": "TMT hierarchy opportunity view",
      "datasource": "Org62 opportunities",
      "chartType": "lollipop",
      "phases": [
        {
          "headline": "Top 15 deals, <strong>$142.1M</strong> combined",
          "body": "Four deals share an Aug 31 close date:<ul class=\"detail-list\"><li>Uber Renewal — $21.1M (Stage 01)</li><li>Anthropic Headless Early Renewal — $20.0M (Stage 05 / Commit)</li><li>DoorDash — $18.4M (Stage 02)</li><li>Anthropic Headless Upside — $5.0M (Stage 05)</li></ul><strong>$64.5M lands or slips on a single day.</strong>"
        },
        {
          "headline": "Two Commit deals anchor August",
          "body": "Anthropic Headless ($20.0M) and Uber CSG ($9.4M, Sep 25) are the only two Commit-category deals — three more August deals total $45.2M in Best Case/Pipeline, with <strong>no near-term backstop if either Commit deal slips</strong>."
        },
        {
          "headline": "Uber and DoorDash need to move",
          "body": "Uber Renewal sits at Stage 01 with an Aug 31 close — <strong>a stage/date misalignment</strong> — while DoorDash's Stage 02/Best Case needs meaningful progression this month to stay credible."
        }
      ],
      "suggestedAction": "Build a contingency plan for the $45.2M in Best Case/Pipeline deals now, in case either of August's two Commit deals slips past quarter-close.",
      "metrics": {
        "maxScale": 21.1,
        "deals": [
          {
            "name": "Uber Renewal 25 SFA",
            "value": 21.1,
            "tip": "Uber Renewal 25 SFA · $21.1M · Stage 01 / Pipeline · Close Aug 31 — largest deal, but stage/date misaligned",
            "emphasis": [
              1,
              0,
              1
            ],
            "tone": "risk"
          },
          {
            "name": "Anthropic Headless Early Renewal",
            "value": 20,
            "tip": "Anthropic Headless Early Renewal · $20.0M · Stage 05 / Commit · Close Aug 31 — highest-urgency committable deal — Tableau's RLS scopes this to Lenore's hierarchy automatically, no manual SOQL traversal needed.",
            "emphasis": [
              1,
              1,
              0
            ],
            "marker": 1,
            "tone": "positive"
          },
          {
            "name": "DoorDash Renewals Off Cycle",
            "value": 18.4,
            "tip": "DoorDash Renewals Off Cycle · $18.4M · Stage 02 / Best Case · Close Aug 31 — needs stage progression this month",
            "emphasis": [
              1,
              0,
              1
            ],
            "tone": "risk"
          },
          {
            "name": "Thomson Reuters Renewal 10 SFA",
            "value": 13.4,
            "tip": "Thomson Reuters Renewal 10 SFA · $13.4M · Stage 02 / Best Case · Close Oct 31",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Apple - Retail SMB Transformation",
            "value": 9.8,
            "tip": "Apple - Retail SMB Transformation - CSG · $9.8M · Stage 03 / Proposal · Close Oct 28",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Uber - Sales Transformation & RCA Migration",
            "value": 9.4,
            "tip": "Uber - Sales Transformation & RCA Migration - CSG · $9.4M · Stage 03 / Proposal · Commit · Close Sep 25 — 2nd Commit-category deal",
            "emphasis": [
              0,
              1,
              0
            ],
            "marker": 2,
            "tone": "positive"
          },
          {
            "name": "WarnerMedia Renewal 44 SFA",
            "value": 8.1,
            "tip": "WarnerMedia Renewal 44 SFA · $8.1M · Stage 02 / Negotiate · Best Case · Close Oct 7",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Apple - Retail Sales & Service",
            "value": 7.6,
            "tip": "Apple - Retail - Sales & Service (Sugar Replacement) · $7.6M · Stage 04 / Confirming · Best Case · Close Oct 31",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Sophos Limited Renewal",
            "value": 6.6,
            "tip": "Sophos Limited Renewal · $6.6M · Stage 01 / Initiate · Pipeline · Close Oct 10",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Panasonic Blue Yonder Renewals",
            "value": 6.3,
            "tip": "Panasonic Blue Yonder Renewals · $6.3M · Stage 01 / Initiate · Pipeline · Close Aug 31",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Anthropic Renewal 2765 SFA",
            "value": 6.1,
            "tip": "Anthropic Renewal 2765 SFA · $6.1M · Stage 02 / Negotiate · Best Case · Close Oct 13",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Verizon Connect RFP",
            "value": 6,
            "tip": "Verizon Connect RFP - CSG · $6.0M · Stage 02 / Scoping · Best Case · Close Oct 30",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "NVIDIA SELA Upside",
            "value": 5.5,
            "tip": "NVIDIA SELA Upside · $5.5M · Stage 02 · Pipeline · Close Oct 31 — largest ENTR Strat deal in Data Foundation open pipe",
            "emphasis": [
              0,
              0,
              0
            ]
          },
          {
            "name": "Anthropic Headless Upside",
            "value": 5,
            "tip": "Anthropic Headless Upside · $5.0M · Stage 05 / Negotiate · Best Case · Close Aug 31",
            "emphasis": [
              1,
              0,
              0
            ]
          },
          {
            "name": "Rubrik Renewal",
            "value": 4.7,
            "tip": "Rubrik Renewal · $4.7M · Stage 02 / Negotiate · Best Case · Close Sep 30",
            "emphasis": [
              0,
              0,
              0
            ]
          }
        ],
        "chips": [
          {
            "label": "Aug 31 commit anchor",
            "value": "$20.0M",
            "detail": "Anthropic Headless",
            "marker": 1
          },
          {
            "label": "2nd commit deal",
            "value": "$9.4M",
            "detail": "Uber CSG · Sep 25",
            "marker": 2
          },
          {
            "label": "Aug Best Case / Pipeline",
            "value": "$45.2M",
            "detail": "across 3 deals",
            "offChart": true
          },
          {
            "label": "Backloaded into October",
            "value": "3 deals",
            "detail": "Thomson Reuters, Apple, WarnerMedia",
            "offChart": true
          }
        ]
      },
      "directMode": {
        "tier": "yellow",
        "badgeDirect": "🟡 Works, but hierarchy-fragile",
        "badgeTip": "This table is the one section the source research says would still basically work Salesforce-only — but only with correct SOQL traversal across Lenore's sub-org hierarchy.",
        "note": "This section is directly reproducible from Salesforce Org62 — but only with correct SOQL hierarchy traversal. A naive query risks returning only Lenore's directly-owned opportunities, not the full $142.1M across 15 deals.",
        "breakdown": {
          "missing": "RLS's automatic scoping to Lenore's hierarchy",
          "effect": "A naive SOQL query risks returning a handful of deals, not the full $142.1M",
          "thesisTag": "T1",
          "thesis": "Governance is inherited by RLS at query time — Salesforce needs it hand-built into every query instead.",
          "risk": "Read the pipeline as thin when it's really a query gap, and under-forecast the quarter",
          "trustCost": "A silently incomplete deal list still looks like a complete one"
        },
        "phases": {
          "0": {
            "body": "Uber Renewal ($21.1M, Stage 01) and Anthropic Headless Early Renewal ($20.0M, Stage 05/Commit) lead the open stack, with DoorDash ($18.4M) and Anthropic Headless Upside ($5.0M) rounding out the four Aug-31 close deals. This table is directly queryable from Org62 — but only with the right hierarchy traversal; a naive query without Lenore's sub-org IDs would likely return a handful of directly-owned deals, not all 15."
          }
        },
        "metrics": {
          "chips": {
            "3": {
              "tip": "🟡 Direct mode: reproducible directly from Org62, but every one of these 15 deals depends on correctly traversing Lenore's sub-org hierarchy in SOQL — miss one sub-org and deals silently disappear from the list."
            }
          }
        }
      },
      "chartCaption": "Top 15 deals, $142.1M combined"
    },
    {
      "id": "q3",
      "accent": "#FFB020",
      "kicker": "Q3 · Segment Gaps & Quarter-Close Risk",
      "title": "ENTR recovery and commit depth define risk posture",
      "standfirst": "Data Foundation's ENTR line has fallen 48% year-over-year, and its nearest-term recovery bet is just $1.6M.",
      "freshness": "Aug 1, 2026",
      "source": "Org62 + Lenore Jul 2 posts",
      "dashboard": "Segment risk synthesis",
      "datasource": "Org62 + Slack signal context",
      "chartType": "heatGrid",
      "phases": [
        {
          "headline": "Data Foundation ENTR is down <strong>48%</strong> Y/Y",
          "body": "ENTR carried 63% of Data Foundation ACV in June before that decline — this quarter's open pipe (NVIDIA SELA $5.5M, AELA Versant $2.5M, NVIDIA AELA $2M) is all still Stage 02, leaving <strong>Green Dot's $1.6M</strong> as the only near-term bet close enough (Stage 03, Aug 31) to matter for August."
        },
        {
          "headline": "A few named SEs carry Analytics",
          "body": "Analytics' book stays tiny, as flagged in the cloud mix above — Elizabeth Lawrence shows $1.71M closed won but near-zero open pipe, leaving <strong>Mary Love's $3.58M open pipe</strong> as the primary Analytics Q3 bet."
        },
        {
          "headline": "MuleSoft's commit stack runs low-dollar",
          "body": "MuleSoft's Commit-category deals concentrate quarter-close risk in a handful of sub-$200K lines:<ul class=\"detail-list\"><li>MS-ABB — <strong>$700K</strong></li><li>MS-BCI Miami — $175K</li><li>MS-WTA Tour — $116K</li><li>MS-Nestle Organic — $50K</li></ul>"
        }
      ],
      "suggestedAction": "Push NVIDIA's three Stage-02 ENTR deals (SELA $5.5M, AELA Versant $2.5M, NVIDIA AELA $2M) toward a concrete August milestone — none of Data Foundation's recovery pipe has moved past Stage 02 yet.",
      "metrics": {
        "tips": [
          "Data Foundation ENTR closed $22M in June (-48% Y/Y). Q3 pipe: NVIDIA SELA $5.5M, AELA Versant $2.5M, NVIDIA AELA $2M — all Stage 02. Green Dot $1.6M (Stage 03, Aug 31) is the nearest-term bet. Same certified ACV rollup both quarters, so the Y/Y comparison is apples-to-apples.",
          "Analytics closed book is $115K CMRCL on Day 1. Elizabeth Lawrence: $1.71M closed won, $1.1K open pipe. Mary Love carries the Q3 bet with $3.58M open pipe. Named-SE attribution here comes from Tableau's Specialist RLS join, not a manually-updated CRM field.",
          "MuleSoft CMRCL commit stack: MS-ABB Early Renewal $700K, MS-BCI Miami $175K, MS-WTA Tour $116K, MS-Nestle Organic $50K — mostly sub-$200K deals at Stages 02–04.",
          "Q3 open pipe is backloaded into October: Thomson Reuters $13.4M, Apple SMB $9.8M, WarnerMedia $8.1M — all Best Case.",
          "Analytics pipe gen is a bright spot even with thin named-SE coverage: FQ2 $340M, +15% QoQ."
        ],
        "rectLabels": [
          "-48% Y/Y",
          "$1.1K open pipe",
          "$700K largest commit",
          "$31.3M backloaded",
          "+15% QoQ"
        ],
        "rectCaptions": [
          "Data Foundation ENTR",
          "Elizabeth Lawrence coverage",
          "MuleSoft commit stack",
          "Oct-backloaded pipe",
          "Analytics pipe-gen — bright spot"
        ],
        "cellTone": [
          "risk",
          "risk",
          "risk",
          "risk",
          "positive"
        ],
        "chips": [
          {
            "label": "Data Foundation ENTR",
            "value": "-48% Y/Y",
            "marker": 1
          },
          {
            "label": "Analytics coverage",
            "value": "$1.1K",
            "detail": "Lawrence · open pipe",
            "marker": 2
          },
          {
            "label": "MuleSoft CMRCL",
            "value": "$700K",
            "detail": "largest commit",
            "marker": 3
          }
        ]
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🔴 3 of 5 signals need Tableau or Slack",
        "badgeTip": "The MuleSoft deal list and the backloaded-October view survive a direct Org62 query. The ENTR trend, the Analytics coverage gap, and the pipe-gen QoQ trend do not.",
        "note": "This chapter is genuinely mixed: the MuleSoft deal list and October backlog survive a direct query, but the ENTR trend and Analytics coverage-gap insight do not.",
        "breakdown": {
          "missing": "The Specialist RLS join behind the Analytics coverage-gap read",
          "effect": "Elizabeth Lawrence's $1.1K open-pipe warning most likely never appears at all",
          "thesisTag": "T4",
          "thesis": "This coverage-gap claim only exists because Specialist and ACV datasets share one certified Cloud taxonomy.",
          "risk": "Read Elizabeth Lawrence as underperforming rather than under-covered",
          "trustCost": "A missing warning reads as \"no risk\" — the costliest kind of silence"
        },
        "phases": {
          "0": {
            "headline": "Data Foundation ENTR's <strong>-48%</strong> story disappears",
            "body": "The Y/Y ENTR decline and Stage-filtered pipe view are Tableau ACV RLS and Slack-sourced. Org62 alone has no governed Y/Y ENTR rollup — a Salesforce-only brief would show today's pipe with no historical comparison or recovery narrative."
          },
          "1": {
            "headline": "Elizabeth Lawrence's coverage gap likely never appears",
            "body": "This insight needs closed-won ACV and open pipe both attributed to a named SE — from the Tableau Specialist RLS dataset. Org62's SpecialistForecast__c is manually maintained with variable completeness; most likely, this specific low-coverage warning would be missing entirely, not just imprecise."
          },
          "2": {
            "body": "MuleSoft's Commit-category deals — MS-ABB ($700K), MS-BCI Miami ($175K), MS-WTA Tour ($116K), MS-Nestle Organic ($50K) — concentrate quarter-close risk in a handful of sub-$200K lines. These are individually queryable straight from Org62 Opportunity records — the most Salesforce-friendly insight in this chapter."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "The Y/Y ENTR decline and Stage-filtered pipe view",
              "tier": "red"
            }
          ],
          "1": [
            {
              "text": "closed-won ACV and open pipe both attributed to a named SE",
              "tier": "grey"
            }
          ]
        },
        "metrics": {
          "tips": {
            "0": "🔴 Direct mode: Data Foundation ENTR's -48% Y/Y comparison and Stage-filtered pipe view require the Tableau ACV RLS trend; Org62 alone has no rolled-up Y/Y ENTR metric with this definition.",
            "1": "⚪ Direct mode: Elizabeth Lawrence's coverage gap ($1.71M closed / $1.1K open) requires named-SE attribution from Tableau Specialist RLS. Org62's SpecialistForecast__c is manually maintained — this insight would most likely be missing entirely, not just imprecise.",
            "2": "🟡 Direct mode: MuleSoft's Commit-category deals are individual Org62 Opportunity records — directly queryable, though still ungoverned.",
            "3": "🟡 Direct mode: backloaded October pipe (Thomson Reuters, Apple, WarnerMedia) is a straightforward Org62 close-date query.",
            "4": "🔴 Direct mode: Analytics pipe-gen QoQ trend (FQ2 $340M, +15%) is a cross-quarter Tableau/Slack figure with no single-query Org62 equivalent."
          },
          "tierMarks": {
            "0": "red",
            "1": "grey",
            "2": "yellow",
            "3": "yellow",
            "4": "red"
          }
        }
      },
      "chartCaption": "5 segment & quarter-risk cells · ENTR down 48% Y/Y"
    },
    {
      "id": "q4",
      "accent": "#7C5CFC",
      "kicker": "Q4 · Specialist Closed Won + Open Pipe",
      "title": "Named specialist wins are strong, coverage is uneven",
      "standfirst": "As flagged in the Executive Summary, Burdick, Leonard, and Walcott lead closed-won — the open question here is why coverage falls off a cliff everywhere else.",
      "freshness": "Aug 1, 2026",
      "source": "Tableau Specialist ACV Insights",
      "dashboard": "Specialist ACV Insights",
      "datasource": "Tableau Specialist RLS",
      "chartType": "dumbbell",
      "phases": [
        {
          "headline": "Burdick, Leonard, and Walcott lead Day-1 CW",
          "body": "Paul Burdick ($2.15M, AI and Data), Lauren Leonard ($1.87M, Slack), and Todd Walcott ($1.83M, Service) top the leaderboard — but as the chart shows, <strong>coverage drops off sharply</strong> after these three."
        },
        {
          "headline": "Mary Love carries <strong>$3.58M</strong> OP alone",
          "body": "As flagged in the Segment Gaps chapter, Elizabeth Lawrence's $1.71M closed-won comes with just <strong>$1.1K open pipe</strong> — Mary Love's $3.58M open pipe carries the Analytics bet instead."
        },
        {
          "headline": "Roll-up rows still hide the map",
          "body": "Three unmapped roll-up rows dwarf every named specialist and may hide real coverage or data-mapping gaps:<ul class=\"detail-list\"><li>Sales — $769.7M OP</li><li>Other — $308.3M OP</li><li>Integration — <strong>$423.2M OP</strong></li></ul>"
        }
      ],
      "suggestedAction": "Loop in Elizabeth Lawrence this week to convert her Analytics closed-won momentum into named open pipe before Q3 closes — right now her coverage gap is total.",
      "metrics": {
        "maxScale": 3.6,
        "rows": [
          {
            "name": "Paul Burdick",
            "cloud": "AI and Data",
            "cw": 2.149745,
            "op": 1.067198,
            "tipCw": "Paul Burdick (AI and Data) · Closed Won $2,149,745 — attributed automatically via Tableau's Specialist RLS, not a manually-updated CRM field.",
            "tipOp": "Paul Burdick (AI and Data) · Open Pipe $1,067,198",
            "tier": "hero",
            "labelValue": "$2.15M",
            "labelCaption": "Top named specialist",
            "labelPhase": 0,
            "labelSeries": "cw"
          },
          {
            "name": "Lauren Leonard",
            "cloud": "Slack",
            "cw": 1.87166,
            "op": 1.5173,
            "tipCw": "Lauren Leonard (Slack) · Closed Won $1,871,660",
            "tipOp": "Lauren Leonard (Slack) · Open Pipe $1,517,300",
            "tier": "hero"
          },
          {
            "name": "Todd Walcott",
            "cloud": "Service",
            "cw": 1.8297,
            "op": 1.030362,
            "tipCw": "Todd Walcott (Service) · Closed Won $1,829,700",
            "tipOp": "Todd Walcott (Service) · Open Pipe $1,030,362",
            "tier": "hero"
          },
          {
            "name": "Kirk VanDervort",
            "cloud": "Salesforce Platform",
            "cw": 1.803131,
            "op": 1.465117,
            "tipCw": "Kirk VanDervort (Salesforce Platform) · Closed Won $1,803,131",
            "tipOp": "Kirk VanDervort (Salesforce Platform) · Open Pipe $1,465,117",
            "tier": "named"
          },
          {
            "name": "Elizabeth Lawrence",
            "cloud": "Analytics",
            "cw": 1.707596,
            "op": 0.001104,
            "tipCw": "Elizabeth Lawrence (Analytics) · Closed Won $1,707,596",
            "tipOp": "Elizabeth Lawrence (Analytics) · Open Pipe $1,104 — near-zero coverage risk entering Q3. Visible only because Specialist and ACV share one certified Cloud taxonomy.",
            "tier": "gap",
            "labelValue": "$1.1K",
            "labelCaption": "Coverage gap — open pipe",
            "labelPhase": 2,
            "labelSeries": "op"
          },
          {
            "name": "Derek Freitag",
            "cloud": "Service",
            "cw": 1.258274,
            "op": 2.064372,
            "tipCw": "Derek Freitag (Service) · Closed Won $1,258,274",
            "tipOp": "Derek Freitag (Service) · Open Pipe $2,064,372",
            "tier": "named"
          },
          {
            "name": "Christian Farrell",
            "cloud": "Salesforce Platform",
            "cw": 0.883542,
            "op": 1.803189,
            "tipCw": "Christian Farrell (Salesforce Platform) · Closed Won $883,542",
            "tipOp": "Christian Farrell (Salesforce Platform) · Open Pipe $1,803,189",
            "tier": "named"
          },
          {
            "name": "Anthony Cesano",
            "cloud": "Service",
            "cw": 0.864174,
            "op": 1.808072,
            "tipCw": "Anthony Cesano (Service) · Closed Won $864,174",
            "tipOp": "Anthony Cesano (Service) · Open Pipe $1,808,072",
            "tier": "named"
          },
          {
            "name": "Monica Thibeaux",
            "cloud": "Slack",
            "cw": 0.693055,
            "op": 2.483801,
            "tipCw": "Monica Thibeaux (Slack) · Closed Won $693,055",
            "tipOp": "Monica Thibeaux (Slack) · Open Pipe $2,483,801",
            "tier": "named"
          },
          {
            "name": "Domingos Dias",
            "cloud": "Marketing",
            "cw": 0.591268,
            "op": 1.85526,
            "tipCw": "Domingos Dias (Marketing) · Closed Won $591,268",
            "tipOp": "Domingos Dias (Marketing) · Open Pipe $1,855,260",
            "tier": "named"
          },
          {
            "name": "Mary Love",
            "cloud": "Analytics",
            "cw": 0.248,
            "op": 3.58,
            "tipCw": "Mary Love (Analytics) · Closed Won $248K",
            "tipOp": "Mary Love (Analytics) · Open Pipe $3.58M — the strongest Analytics pipe holder in the named-SE set",
            "tier": "bet",
            "labelValue": "$3.58M",
            "labelCaption": "Analytics Q3 bet — open pipe",
            "labelPhase": 1,
            "labelSeries": "op"
          },
          {
            "name": "Rick Hibbert",
            "cloud": "Analytics",
            "cw": 0.337,
            "op": 0.157,
            "tipCw": "Rick Hibbert (Analytics) · Closed Won $337K",
            "tipOp": "Rick Hibbert (Analytics) · Open Pipe $157K",
            "tier": "named"
          },
          {
            "name": "David Lunney",
            "cloud": "Analytics",
            "cw": 0.301,
            "op": 0.087,
            "tipCw": "David Lunney (Analytics) · Closed Won $301K",
            "tipOp": "David Lunney (Analytics) · Open Pipe $87K",
            "tier": "named"
          }
        ],
        "chips": [
          {
            "label": "Sales (roll-up)",
            "value": "$13.9M CW",
            "detail": "$769.7M OP",
            "offChart": true
          },
          {
            "label": "Other (roll-up)",
            "value": "$15.6M CW",
            "detail": "$308.3M OP",
            "offChart": true
          },
          {
            "label": "Service (roll-up)",
            "value": "$6.2M CW",
            "detail": "$239.3M OP",
            "offChart": true
          },
          {
            "label": "Integration (roll-up)",
            "value": "$4.4M CW",
            "detail": "$423.2M OP",
            "offChart": true
          },
          {
            "label": "Core Success Plans (roll-up)",
            "value": "$3.1M CW",
            "detail": "$119.6M OP",
            "offChart": true
          },
          {
            "label": "Salesforce Platform (roll-up)",
            "value": "$1.4M CW",
            "detail": "$46.6M OP",
            "offChart": true
          },
          {
            "label": "Informatica (roll-up)",
            "value": "$1.4M CW",
            "detail": "$311.3M OP",
            "offChart": true
          }
        ],
        "chipsNote": "Book-wide roll-up totals — beyond the named specialists shown above"
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "⚪ Mostly unmapped — coverage gap disappears",
        "badgeTip": "Every named-specialist row here depends on the Tableau Specialist RLS dataset. Most could only be approximated from a manually-maintained Org62 field; Elizabeth Lawrence's specific coverage-gap warning would most likely be missing entirely.",
        "note": "Every named-SE row here is now unverifiable at best; Elizabeth Lawrence's coverage-gap flag is the one line the source research names as \"most likely missing entirely.\"",
        "breakdown": {
          "missing": "Specialist RLS — the join that makes named-SE closed-won ↔ open-pipe possible",
          "effect": "13 named specialists collapse into unmapped, unattributed roll-up rows",
          "thesisTag": "T4",
          "thesis": "This leaderboard runs on Tableau's shared Cloud taxonomy — Salesforce has no equivalent field.",
          "risk": "Read strong named performance as weak, faceless roll-up activity",
          "trustCost": "Losing named attribution quietly erases credit specialists actually earned"
        },
        "phases": {
          "0": {
            "headline": "Burdick, Leonard, Walcott — unverifiable without Tableau",
            "body": "These three names come from the Tableau Specialist RLS dataset. In Org62 alone, SpecialistForecast__c is a manually-maintained custom object with variable completeness — this leaderboard could only be approximated, not reproduced with confidence."
          },
          "1": {
            "headline": "Mary Love's $3.58M bet weakens, Lawrence's gap disappears",
            "body": "Reconstructing \"closed-won ACV attributed to a named SE\" plus \"open pipeline for that same SE\" requires exactly the join Tableau Specialist RLS already did. Mary Love's number could only be approximated; Elizabeth Lawrence's specific low-coverage warning would most likely be missing from a Salesforce-only brief entirely."
          },
          "2": {
            "headline": "\"Roll-up, unmapped\" isn't a Salesforce concept",
            "body": "Sales ($769.7M OP), Other ($308.3M OP), and Integration ($423.2M OP, with zero named-specialist coverage) are only visible as \"unmapped roll-ups\" because Tableau's Specialist and ACV datasets share one Cloud taxonomy. Org62 has no field marking a deal as unmapped — this whole category, and the coverage-gap warning it implies, would not exist."
          }
        },
        "strikes": {
          "1": [
            {
              "text": "Mary Love's number",
              "tier": "grey"
            },
            {
              "text": "Elizabeth Lawrence's specific low-coverage warning",
              "tier": "red"
            }
          ],
          "2": [
            {
              "text": "Sales ($769.7M OP), Other ($308.3M OP), and Integration ($423.2M OP, with zero named-specialist coverage)",
              "tier": "red"
            }
          ]
        },
        "actionStrikes": [
          {
            "text": "right now her coverage gap is total",
            "tier": "red"
          }
        ],
        "metrics": {
          "rows": {
            "0": {
              "directTier": "grey",
              "tipCw": "⚪ Paul Burdick (AI and Data) — could only be approximated from a manually-maintained SpecialistForecast__c record; completeness unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "1": {
              "directTier": "grey",
              "tipCw": "⚪ Lauren Leonard (Slack) — same dependency on Tableau Specialist RLS; unverifiable from Org62 alone.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "2": {
              "directTier": "grey",
              "tipCw": "⚪ Todd Walcott (Service) — same dependency on Tableau Specialist RLS; unverifiable from Org62 alone.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "3": {
              "directTier": "grey",
              "tipCw": "⚪ Kirk VanDervort (Salesforce Platform) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "4": {
              "directTier": "red",
              "tipCw": "🔴 Elizabeth Lawrence (Analytics) — the coverage-gap warning itself requires named-SE attribution from Tableau Specialist RLS.",
              "tipOp": "🔴 This is the research's named example: cannot be reproduced from Org62 without SpecialistForecast__c + a correct ACV formula. Most likely missing entirely, not just wrong."
            },
            "5": {
              "directTier": "grey",
              "tipCw": "⚪ Derek Freitag (Service) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "6": {
              "directTier": "grey",
              "tipCw": "⚪ Christian Farrell (Salesforce Platform) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "7": {
              "directTier": "grey",
              "tipCw": "⚪ Anthony Cesano (Service) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "8": {
              "directTier": "grey",
              "tipCw": "⚪ Monica Thibeaux (Slack) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "9": {
              "directTier": "grey",
              "tipCw": "⚪ Domingos Dias (Marketing) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "10": {
              "directTier": "grey",
              "tipCw": "⚪ Mary Love (Analytics) — the \"$3.58M open pipe bet\" framing requires named-SE attribution from Tableau Specialist RLS; could only be approximated from manually-maintained records.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "11": {
              "directTier": "grey",
              "tipCw": "⚪ Rick Hibbert (Analytics) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            },
            "12": {
              "directTier": "grey",
              "tipCw": "⚪ David Lunney (Analytics) — unverifiable without Tableau Specialist RLS.",
              "tipOp": "⚪ Open pipe figure unverifiable without Tableau Specialist RLS."
            }
          },
          "chips": {
            "0": {
              "directTier": "red",
              "tip": "🔴 \"Roll-up (unmapped)\" is a Tableau Specialist RLS categorization requiring the same Cloud taxonomy as the ACV dataset — Org62 has no field marking a deal as unmapped-specialist."
            },
            "1": {
              "directTier": "red",
              "tip": "🔴 Same dependency — this category would not exist in a Salesforce-only pass."
            },
            "2": {
              "directTier": "red",
              "tip": "🔴 Same dependency — this category would not exist in a Salesforce-only pass."
            },
            "3": {
              "directTier": "red",
              "tip": "🔴 Same dependency — and the \"$423.2M OP with zero named-specialist coverage\" framing needs Tableau's shared Cloud taxonomy to even be stated."
            },
            "4": {
              "directTier": "red",
              "tip": "🔴 Same dependency — this category would not exist in a Salesforce-only pass."
            },
            "5": {
              "directTier": "red",
              "tip": "🔴 Same dependency — this category would not exist in a Salesforce-only pass."
            },
            "6": {
              "directTier": "red",
              "tip": "🔴 Same dependency — this category would not exist in a Salesforce-only pass."
            }
          }
        }
      },
      "chartCaption": "13 named specialists · $14.5M combined closed-won"
    },
    {
      "id": "slack",
      "accent": "#FF5C93",
      "kicker": "Slack Signals",
      "title": "Strategic priorities are explicit at quarter start",
      "standfirst": "Lenore's own Slack posts show June finishing 10% below commit, with two reps posting standout year-over-year gains.",
      "freshness": "Jul 2 + Jul 27 context",
      "source": "Lenore posts + Brian Ford snippet",
      "dashboard": "Slack org channels",
      "datasource": "Slack signals",
      "chartType": "timeline",
      "phases": [
        {
          "headline": "Monthly discipline, full pipe, ENTR accountability",
          "body": "Data Foundation's three stated Q3 priorities trace straight back to that shortfall: <strong>make every month</strong>, 100% pipe gen, and CS stabilization. Julie Nemirovsky (+145% Y/Y) and Danilo Bordini (+136% Y/Y) are the two reps already showing what that discipline looks like."
        },
        {
          "headline": "Sustain the Q2 strat momentum",
          "body": "TMT's Jul 2 post fills in the Strat spike flagged in the Executive Summary: June closed at <strong>+324% Y/Y</strong>, powered by a $97.7M Strat quarter (974% of plan) led by Zayo ($1.6M) and Databricks ($1.4M) — Q3 priorities are run rate, Core Clouds, pipe gen, and Dreamforce."
        },
        {
          "headline": "Dreamforce is the joint lever",
          "body": "Day-1 Commit sits at $112.4M against a $198M FQ2 reference. Pipe gen is swinging hard by cloud:<ul class=\"detail-list\"><li>Slack — +33%</li><li>AI and Data — +15%</li><li>Sales — -15%</li></ul>The Jul 27 MNW snippet adds two more signals: Rubrik's <strong>$5.67M renewal</strong> under evaluation to pull into September, and Agentforce Co-Worker going live Aug 4."
        }
      ],
      "suggestedAction": "Confirm with the MNW team this week whether Rubrik's $5.67M renewal is really pulling into September, before it quietly reshapes the forecast either way.",
      "metrics": {
        "nodes": [
          {
            "label": "Jul 2 · DF priorities",
            "tip": "Data Foundation Q3 priorities: make every month, 100% Q3 pipe gen, CS stabilization. June finished 10% below Day-1 commit. Top performers: Julie Nemirovsky (MuleSoft+INFA) +145% Y/Y, Danilo Bordini +136%, Ryan Carrigan +58%.",
            "heroValue": "+145% Y/Y",
            "heroCaption": "Julie Nemirovsky — top performer",
            "tone": "positive"
          },
          {
            "label": "Jul 2 · TMT priorities",
            "tip": "TMT June +324% Y/Y, driven by Strat $97.7M (974% of plan) — Zayo $1.6M + Databricks $1.4M top deals. Manufactured C&C +19% Y/Y. Q3 priorities: run rate, Core Clouds (Sales/Service/Platform), pipe gen, Dreamforce.",
            "heroValue": "$97.7M · 974%",
            "heroCaption": "TMT Strat vs. plan",
            "tone": "positive"
          },
          {
            "label": "Trend",
            "tip": "FQ2 close-day Commit $198M → FQ3 Day-1 Commit $112.4M. Pipe gen QoQ: Sales -15%, AI and Data +15%, Slack +33%, Marketing -14%, Platform -12%. Analytics FQ1 $296M → FQ2 $340M (+15%). Both Commit figures share the same governed Forecasting SDM definition, so the trend compares like with like.",
            "heroValue": "$198M → $112.4M",
            "heroCaption": "Commit trend — down from FQ2 close",
            "tone": "risk"
          },
          {
            "label": "Jul 27 · MNW",
            "tip": "MNW sub-org Q3 Fin Plan $1.97M, Commit $2.06M, AD Rollup $1.91M (96% of fin). Renewals: Rubrik $5.67M (evaluating pull to Sep), DigiCert $288K, Qualtrics $280K. Agentforce Co-Worker turns on Aug 4 for A4X customers.",
            "heroValue": "$2.06M",
            "heroCaption": "MNW Q3 commit",
            "tone": "neutral"
          }
        ],
        "chips": [
          {
            "label": "Top performer",
            "value": "+145% Y/Y",
            "detail": "Julie Nemirovsky",
            "marker": 1
          },
          {
            "label": "TMT Strat",
            "value": "$97.7M",
            "detail": "974% of plan",
            "marker": 2
          },
          {
            "label": "Pipe gen · Slack",
            "value": "+33% QoQ",
            "marker": 3
          },
          {
            "label": "MNW Q3 commit",
            "value": "$2.06M",
            "marker": 4
          }
        ]
      },
      "directMode": {
        "tier": "red",
        "badgeDirect": "🔴 Zero Salesforce equivalent",
        "badgeTip": "Salesforce does not store Slack message content. None of these four signals — priorities, performance callouts, trend context, or deal-risk notes — exist as a CRM field.",
        "note": "Every one of this chapter's four signals has zero Salesforce equivalent — the clearest, most complete failure case in the source research.",
        "breakdown": {
          "missing": "All 4 signals — Slack message content has zero Salesforce equivalent",
          "effect": "June's 10%-below-commit finish and TMT's 974%-of-plan quarter both vanish",
          "thesisTag": "T4",
          "thesis": "Slack context resolves against Tableau's certified definitions via MCP — Salesforce never sees it at all.",
          "risk": "Assume the quarter opened clean, missing two live signals that actually matter",
          "trustCost": "Total silence on 4 real signals reads as \"nothing to report,\" not \"can't see it\""
        },
        "phases": {
          "0": {
            "headline": "Zero of these signals exist in Salesforce",
            "body": "Org62 does not contain Slack message content. June's 10%-below-commit finish, Julie Nemirovsky's +145% Y/Y, and Danilo Bordini's +136% Y/Y have no CRM record — a Salesforce-only brief would simply say nothing here."
          },
          "1": {
            "headline": "The $97.7M Strat quarter is invisible",
            "body": "TMT's 974%-of-plan Strat performance, the Zayo and Databricks deal callouts, and the stated Q3 priorities (run rate, Core Clouds, pipe gen, Dreamforce) all come from Slack. None of it exists as a Salesforce field."
          },
          "2": {
            "headline": "Agentforce, Rubrik's pull risk, MNW's commit — all gone",
            "body": "Agentforce Co-Worker going live Aug 4, Rubrik's $5.67M renewal evaluating a pull to September, and MNW's $2.06M sub-org Commit are Slack-sourced. This is the starkest gap in the whole brief: four real signals, zero Salesforce equivalents."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "June's 10%-below-commit finish, Julie Nemirovsky's +145% Y/Y, and Danilo Bordini's +136% Y/Y",
              "tier": "red"
            }
          ],
          "1": [
            {
              "text": "TMT's 974%-of-plan Strat performance, the Zayo and Databricks deal callouts, and the stated Q3 priorities (run rate, Core Clouds, pipe gen, Dreamforce)",
              "tier": "red"
            }
          ],
          "2": [
            {
              "text": "Agentforce Co-Worker going live Aug 4, Rubrik's $5.67M renewal evaluating a pull to September, and MNW's $2.06M sub-org Commit",
              "tier": "red"
            }
          ]
        },
        "actionStrikes": [
          {
            "text": "Confirm with the MNW team this week whether Rubrik's $5.67M renewal is really pulling into September, before it quietly reshapes the forecast either way.",
            "tier": "red"
          }
        ],
        "metrics": {
          "allWiped": true,
          "wipedBannerText": "∅ No Salesforce equivalent for any of these 4 signals",
          "nodes": {
            "0": {
              "label": "∅ no CRM record",
              "wiped": true,
              "heroValue": "∅ Not available",
              "tip": "🔴 Zero Salesforce equivalent. Salesforce does not store Slack message content — the -48% Y/Y ENTR headwind and named top-performer callouts (Julie Nemirovsky +145% Y/Y) exist nowhere in Org62."
            },
            "1": {
              "label": "∅ no CRM record",
              "wiped": true,
              "heroValue": "∅ Not available",
              "tip": "🔴 Zero Salesforce equivalent. The $97.7M Strat quarter at 974% of plan and the Zayo/Databricks deal callouts are Slack-only; Org62 has no comparable field."
            },
            "2": {
              "label": "∅ no CRM record",
              "wiped": true,
              "heroValue": "∅ Not available",
              "tip": "🔴 Zero Salesforce equivalent. The cross-quarter Commit trend ($198M → $112.4M) and pipe-gen swings by cloud are Tableau/Slack-sourced; Org62 has no rolled-up trend with this definition."
            },
            "3": {
              "label": "∅ no CRM record",
              "wiped": true,
              "heroValue": "∅ Not available",
              "tip": "🔴 Zero Salesforce equivalent. Agentforce going live Aug 4, Rubrik's $5.67M pull-risk, and MNW's $2.06M sub-org Commit are Slack-only signals with no CRM record."
            }
          },
          "chips": {
            "0": {
              "value": "∅ No CRM field",
              "directTier": "red",
              "tip": "🔴 Named top-performer callouts are Slack-only."
            },
            "1": {
              "value": "∅ No CRM field",
              "directTier": "red",
              "tip": "🔴 The Strat quarter's % of plan is Slack-only."
            },
            "2": {
              "value": "∅ No CRM field",
              "directTier": "red",
              "tip": "🔴 QoQ pipe-gen swings by cloud are Slack-only."
            },
            "3": {
              "value": "∅ No CRM field",
              "directTier": "red",
              "tip": "🔴 Sub-org Commit figures are Slack-only."
            }
          }
        }
      },
      "chartCaption": "4 Slack signals · TMT Strat $97.7M, 974% of plan"
    },
    {
      "id": "kpi",
      "accent": "#2D9CDB",
      "kicker": "KPI Scorecard",
      "title": "Anchor metrics frame the quarter-close lens",
      "standfirst": "This scorecard anchors the quarter on $7.07M closed against a $112.4M Day-1 Commit target.",
      "freshness": "Aug 1, 2026",
      "source": "Tableau + prior brief + Org62",
      "dashboard": "KPI scorecard",
      "datasource": "Cross-source KPI table",
      "chartType": "scaleBullet",
      "phases": [
        {
          "headline": "$7.07M closed against <strong>$112.4M</strong> commit",
          "body": "$7.07M in Closed ACV is just <strong>6% of the way</strong> to the $112.4M Day-1 Commit target — the two headline numbers from the Executive Summary, side by side on one scale for the first time."
        },
        {
          "headline": "FQ2 closed at <strong>$198M</strong> commit",
          "body": "$112.4M in Day-1 Commit is barely <strong>57% of FQ2's $198M</strong> close-day reference — a real gap, but Day-1 figures always understate where a quarter finishes."
        },
        {
          "headline": "Anthropic Headless is the pressure point",
          "body": "As the two Commit-category deals from the pipeline view, <strong>Anthropic Headless ($20.0M)</strong> and Uber CSG ($9.4M) remain the scorecard's highest-urgency nodes — both dwarfing MuleSoft's $700K MS-ABB commit line."
        }
      ],
      "suggestedAction": "Set a weekly Closed-ACV-vs-Commit checkpoint through August, using FQ2's $198M finish — not the $112.4M Day-1 anchor — as the real pace-setting bar.",
      "metrics": {
        "scaleMax": 210,
        "points": [
          {
            "value": 7.07,
            "label": "$7.07M",
            "caption": "Day-1 Closed ACV",
            "tone": "positive",
            "tip": "Closed ACV · $7.07M"
          },
          {
            "value": 112.4,
            "label": "$112.4M",
            "caption": "Day-1 Commit anchor",
            "tone": "neutral",
            "tip": "Day-1 Commit anchor · $112.4M — a certified Tableau Forecasting SDM rollup, not Salesforce's per-deal ForecastCategory status.",
            "isTarget": true
          },
          {
            "value": 198,
            "label": "$198M",
            "caption": "FQ2 close-day reference",
            "tone": "neutral",
            "tip": "FQ2 commit reference · $198M — same governed Commit definition as this quarter's anchor, making the comparison meaningful."
          },
          {
            "value": 20,
            "label": "$20.0M",
            "caption": "Anthropic urgency node — Aug 31 Commit",
            "tone": "risk",
            "tip": "Anthropic urgency node · $20.0M Commit, Aug 31"
          }
        ],
        "chips": [
          {
            "label": "Day-1 Closed ACV",
            "value": "$7.07M",
            "marker": 1
          },
          {
            "label": "Day-1 Commit",
            "value": "$112.4M",
            "marker": 2
          },
          {
            "label": "FQ2 close-day commit",
            "value": "$198.0M",
            "marker": 3
          },
          {
            "label": "Top specialist CW",
            "value": "$2.15M",
            "detail": "Burdick",
            "offChart": true
          },
          {
            "label": "Analytics OP leader",
            "value": "$3.58M",
            "detail": "Love",
            "offChart": true
          },
          {
            "label": "Largest pipeline deal",
            "value": "$21.1M",
            "detail": "Uber Renewal",
            "offChart": true
          },
          {
            "label": "Largest commit deal",
            "value": "$20.0M",
            "detail": "Anthropic Headless",
            "offChart": true
          },
          {
            "label": "2nd commit deal",
            "value": "$9.4M",
            "detail": "Uber CSG",
            "offChart": true
          },
          {
            "label": "Largest MuleSoft commit",
            "value": "$700K",
            "detail": "MS-ABB",
            "offChart": true
          },
          {
            "label": "Data Foundation ENTR YoY",
            "value": "-48%",
            "offChart": true
          },
          {
            "label": "TMT YoY",
            "value": "+324%",
            "offChart": true
          }
        ],
        "chipsNote": "Related figures from other sections — not plotted on this scorecard"
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🔴 Commit figures don't match Salesforce",
        "badgeTip": "The Day-1 Commit ($112.4M) and FQ2 reference ($198M) are Tableau Forecasting SDM rollups with no Salesforce equivalent — the clearest \"different number, not a missing one\" case in the brief.",
        "note": "The Commit figure is this brief's cleanest \"different number, not a missing one\" example.",
        "breakdown": {
          "missing": "The governed Commit definition — a Tableau Forecasting SDM rollup",
          "effect": "$112.4M becomes an unreproducible figure, not simply a smaller correct one",
          "thesisTag": "T1",
          "thesis": "ForecastCategory captures one deal's status — the analysis layer, not Salesforce, defines a quarter-level Commit.",
          "risk": "Anchor the quarter to a fabricated Commit number instead of flagging the gap",
          "trustCost": "A different-but-confident number costs more than an admitted gap"
        },
        "phases": {
          "0": {
            "headline": "<strong>$7.07M</strong> is a governed number Salesforce can't produce",
            "body": "Closed ACV assumes a single defined formula; Org62 has four competing Amount-like fields. Paul Burdick's $2.15M \"top specialist\" line also depends on the Tableau Specialist RLS dataset that doesn't exist in Salesforce."
          },
          "1": {
            "headline": "<strong>$112.4M</strong> Commit ≠ any Salesforce field",
            "body": "This is the clearest case in the whole brief: Salesforce's ForecastCategory field captures each deal's individual status, not a governed, rolled-up \"Commit\" figure with this definition. $112.4M and $198M are both Tableau Forecasting SDM numbers with no Salesforce equivalent — different, not missing."
          },
          "2": {
            "body": "At $20.0M (Stage 05, Commit), Anthropic Headless remains the highest-urgency node in the scorecard — this specific deal-level read is one of the few numbers here Salesforce alone gets right, just ahead of Uber CSG's $9.4M Commit deal and the $700K MS-ABB MuleSoft commit line."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "Paul Burdick's $2.15M \"top specialist\" line",
              "tier": "grey"
            }
          ],
          "1": [
            {
              "text": "$112.4M and $198M",
              "tier": "red"
            }
          ]
        },
        "actionStrikes": [
          {
            "text": "FQ2's $198M finish",
            "tier": "red"
          },
          {
            "text": "the $112.4M Day-1 anchor",
            "tier": "red"
          }
        ],
        "metrics": {
          "points": {
            "0": {
              "directTier": "grey",
              "tip": "⚪ Direct mode: Closed ACV assumes a governed formula Org62 doesn't define — Amount, Tableau_Amount__c, Analytics_Amount__c, and AmountConverted__c all coexist."
            },
            "1": {
              "directTier": "red",
              "tip": "🔴 Direct mode: this Commit figure is a Tableau Forecasting SDM rollup with no Salesforce equivalent — ForecastCategory captures per-deal status only."
            },
            "2": {
              "directTier": "red",
              "tip": "🔴 Direct mode: same dependency — the FQ2 reference is a Tableau Forecasting SDM number, not reproducible from Org62."
            },
            "3": {
              "directTier": "yellow",
              "tip": "🟡 Direct mode: this deal-level urgency read comes straight from Org62 and is one of the few numbers here Salesforce alone gets right."
            }
          },
          "chips": {
            "0": {
              "directTier": "grey",
              "tip": "⚪ ACV formula ambiguous in Org62 — see Executive Summary."
            },
            "1": {
              "directTier": "red",
              "tip": "🔴 Tableau Forecasting SDM rollup, no Salesforce equivalent."
            },
            "2": {
              "directTier": "red",
              "tip": "🔴 Same dependency as Day-1 Commit."
            },
            "3": {
              "directTier": "grey",
              "tip": "⚪ Requires Tableau Specialist RLS; unverifiable from Org62 alone."
            },
            "4": {
              "directTier": "grey",
              "tip": "⚪ Requires Tableau Specialist RLS; unverifiable from Org62 alone."
            },
            "6": {
              "directTier": "yellow",
              "tip": "🟡 Deal-level Commit tag is an Org62 Stage/ForecastCategory field — workable, though still ungoverned."
            },
            "7": {
              "directTier": "yellow",
              "tip": "🟡 Same as above — workable directly from Org62."
            },
            "8": {
              "directTier": "yellow",
              "tip": "🟡 Individual Org62 Opportunity record — workable directly."
            },
            "9": {
              "directTier": "red",
              "tip": "🔴 Y/Y trend figure is Tableau/Slack-sourced, no Org62 equivalent."
            },
            "10": {
              "directTier": "red",
              "tip": "🔴 Same dependency — Slack-sourced Y/Y figure."
            }
          }
        }
      },
      "chartCaption": "4 anchor metrics on one scale · $7.07M closed vs. $112.4M commit"
    },
    {
      "id": "deals",
      "accent": "#F2554C",
      "kicker": "Deal Spotlight",
      "title": "Top risks cluster around stage and timing readiness",
      "standfirst": "Five deals carry the most quarter-close risk, led by Anthropic Headless's $20.0M Commit-category renewal.",
      "freshness": "Aug 1, 2026",
      "source": "Salesforce Org62",
      "dashboard": "Top risk deals",
      "datasource": "Org62 opportunity set",
      "chartType": "ladder",
      "phases": [
        {
          "headline": "Anthropic Headless: <strong>$20.0M</strong> commit anchor",
          "body": "The largest committable deal in the portfolio must close cleanly — <strong>confirm the checklist, approvals, and documentation are complete</strong> before Aug 31."
        },
        {
          "headline": "Uber and DoorDash face timing pressure",
          "body": "As flagged in the pipeline view, <strong>Uber's $21.1M Stage-01/Aug-31 mismatch</strong> remains unresolved, and DoorDash's $18.4M Best Case still needs progression this month or it's a material miss."
        },
        {
          "headline": "Green Dot and NVIDIA need proof",
          "body": "Two more bets flagged in the Segment Gaps chapter need proof this month: Green Dot's $1.6M advancing to Commit <strong>within 10 days</strong>, and NVIDIA's $5.5M SELA Upside landing a concrete August milestone."
        }
      ],
      "suggestedAction": "Assign named owners and this-week checkpoints to all five deals here — not just the two Commit-category ones — before next week's forecast call.",
      "metrics": {
        "deals": [
          {
            "name": "Anthropic Headless",
            "value": "$20.0M",
            "tip": "Anthropic Headless Early Renewal · $20.0M · Stage 05 / Commit · Aug 31 — largest committable deal in the portfolio; confirm close checklist, approvals, and documentation. Stage/Commit status is RLS-scoped to Lenore's hierarchy automatically, the same governance every deal below inherits.",
            "tone": "positive"
          },
          {
            "name": "Uber Renewal",
            "value": "$21.1M",
            "tip": "Uber Renewal 25 SFA · $21.1M · Stage 01 / Pipeline · Aug 31 — largest deal by amount, but Stage 01 with an Aug 31 close is a significant stage/date misalignment.",
            "tone": "risk"
          },
          {
            "name": "DoorDash",
            "value": "$18.4M",
            "tip": "DoorDash Renewals Off Cycle · $18.4M · Stage 02 / Best Case · Aug 31 — second-largest August deal; a slip here would be a material miss.",
            "tone": "risk"
          },
          {
            "name": "Green Dot",
            "value": "$1.6M",
            "tip": "INFA - Green Dot Corporation MDM · $1.6M · Stage 03 / Pipeline · Aug 31 — highest-urgency Data Foundation deal; needs advancement to Commit within 10 days.",
            "tone": "risk"
          },
          {
            "name": "NVIDIA",
            "value": "$5.5M",
            "tip": "NVIDIA SELA Upside · $5.5M · Stage 02 / Pipeline · Oct 31 — largest ENTR Strat deal in the Data Foundation open pipe; needs a concrete August milestone to be credible.",
            "tone": "risk"
          }
        ]
      },
      "directMode": {
        "tier": "yellow",
        "badgeDirect": "🟡 Workable, but hierarchy-fragile",
        "badgeTip": "All five deals here are raw Org62 Opportunity records — directly reproducible, but only with hierarchy-scoped SOQL. Unlike Tableau's RLS, nothing here auto-scopes to Lenore's org.",
        "note": "All five deals here are raw Org62 Opportunity records — reproducible directly, but only with correct hierarchy-scoped SOQL; unlike Tableau's RLS, nothing here auto-scopes to Lenore's org.",
        "breakdown": {
          "missing": "RLS's automatic hierarchy scoping — same dependency as the pipeline table",
          "effect": "These 5 deals stay correct only if SOQL hierarchy traversal is hand-built right",
          "thesisTag": "T1",
          "thesis": "Inherited RLS governance vs. hand-built hierarchy logic, rebuilt in every single query.",
          "risk": "Silently drop a real risk deal because one sub-org was missed",
          "trustCost": "A shorter deal list looks clean, not incomplete"
        },
        "phases": {
          "0": {
            "body": "The largest committable deal in the portfolio must close cleanly — confirm the checklist, approvals, and documentation are complete before Aug 31. This record is a direct Org62 read, workable without Tableau — but only if the query correctly scopes to Lenore's hierarchy."
          }
        },
        "metrics": {
          "deals": {
            "0": {
              "tip": "Anthropic Headless Early Renewal · $20.0M · Stage 05 / Commit · Aug 31 — largest committable deal in the portfolio; confirm close checklist, approvals, and documentation. 🟡 Direct-mode: reproducible from Org62 directly, if hierarchy-scoped correctly."
            },
            "1": {
              "tip": "Uber Renewal 25 SFA · $21.1M · Stage 01 / Pipeline · Aug 31 — largest deal by amount, but Stage 01 with an Aug 31 close is a significant stage/date misalignment. 🟡 Direct-mode: reproducible from Org62 directly, if hierarchy-scoped correctly."
            },
            "2": {
              "tip": "DoorDash Renewals Off Cycle · $18.4M · Stage 02 / Best Case · Aug 31 — second-largest August deal; a slip here would be a material miss. 🟡 Direct-mode: reproducible from Org62 directly, if hierarchy-scoped correctly."
            },
            "3": {
              "tip": "INFA - Green Dot Corporation MDM · $1.6M · Stage 03 / Pipeline · Aug 31 — highest-urgency Data Foundation deal; needs advancement to Commit within 10 days. 🟡 Direct-mode: reproducible from Org62 directly, if hierarchy-scoped correctly."
            },
            "4": {
              "tip": "NVIDIA SELA Upside · $5.5M · Stage 02 / Pipeline · Oct 31 — largest ENTR Strat deal in the Data Foundation open pipe; needs a concrete August milestone to be credible. 🟡 Direct-mode: the deal record itself is Org62-direct; the \"ENTR Strat / Data Foundation\" cloud framing is a Tableau taxonomy call."
            }
          }
        }
      },
      "chartCaption": "Top 5 risk deals, $66.6M combined"
    },
    {
      "id": "register",
      "accent": "#E8590C",
      "kicker": "Risk Register",
      "title": "Severity is high where concentration meets uncertainty",
      "standfirst": "Three high-severity risks — ENTR recovery, commit concentration, and a stage/date mismatch — top this week's register.",
      "freshness": "Aug 1, 2026",
      "source": "Org62 + Tableau + Slack + prior runs",
      "dashboard": "Risk register",
      "datasource": "Cross-source risk table",
      "chartType": "matrix",
      "phases": [
        {
          "headline": "Three items sit in the red zone",
          "body": "The register consolidates three risks already flagged earlier — Data Foundation's ENTR recovery, <strong>the $20M + $9.4M August commit concentration</strong>, and Uber's stage/date misalignment — as this week's highest-severity items."
        },
        {
          "headline": "Org62 and Tableau agree",
          "body": "Five more risks round out the register:<ul class=\"detail-list\"><li>Thin Analytics specialist coverage</li><li>A backloaded October pipe</li><li>Green Dot's advancement risk</li><li>Unproven NVIDIA Strat deals</li><li>Unvalidated Shawn Whitcomb org numbers</li></ul>"
        },
        {
          "headline": "Two controls lead the response",
          "body": "Stage/date correction on Uber and commit-depth reinforcement around the two August anchors are the <strong>top-priority controls for week one</strong>."
        }
      ],
      "suggestedAction": "Assign a named risk owner and a Friday check-in to each of the three red-zone items before the week starts.",
      "metrics": {
        "risks": [
          {
            "tip": "High: Data Foundation ENTR down -48% Y/Y — recovery depends on Informatica Strat deals advancing (Slack Jul 2)",
            "severity": "high",
            "pos": [
              190,
              120
            ],
            "emphasis": [
              1,
              1,
              0
            ]
          },
          {
            "tip": "High: August Commit concentrated in two deals (Anthropic $20M + Uber CSG $9.4M) — no backstop if either slips (Salesforce Org62)",
            "severity": "high",
            "pos": [
              310,
              108
            ],
            "emphasis": [
              1,
              1,
              1
            ],
            "labelValue": "$20M + $9.4M",
            "labelCaption": "Aug commit concentration — top risk"
          },
          {
            "tip": "High: Uber Renewal $21.1M at Stage 01 with Aug 31 close — stage/date misalignment (Salesforce Org62)",
            "severity": "high",
            "pos": [
              420,
              132
            ],
            "emphasis": [
              1,
              1,
              1
            ]
          },
          {
            "tip": "Medium: Analytics specialist open pipe thin — Elizabeth Lawrence $1.1K open pipe entering Q3 (Tableau Specialist RLS) — visible because Specialist attribution runs through the same certified Cloud taxonomy as the rest of the brief.",
            "severity": "medium",
            "pos": [
              230,
              268
            ],
            "emphasis": [
              0,
              1,
              0
            ]
          },
          {
            "tip": "High: Q3 open pipe heavily backloaded in October with limited Commit-category deals (Salesforce Org62)",
            "severity": "high",
            "pos": [
              530,
              152
            ],
            "emphasis": [
              0,
              1,
              0
            ]
          },
          {
            "tip": "High: Green Dot INFA MDM $1.6M at Stage 03 / Pipeline, Aug 31 — advancement risk (Salesforce Org62)",
            "severity": "high",
            "pos": [
              610,
              176
            ],
            "emphasis": [
              0,
              1,
              0
            ]
          },
          {
            "tip": "Medium: NVIDIA deals (SELA $5.5M + AELA $2M) both Stage 02 — no near-term commit path (Salesforce Org62)",
            "severity": "medium",
            "pos": [
              420,
              282
            ],
            "emphasis": [
              0,
              1,
              0
            ]
          },
          {
            "tip": "Medium: Shawn Whitcomb org numbers should be independently validated before external use (Prior runs)",
            "severity": "medium",
            "pos": [
              555,
              296
            ],
            "emphasis": [
              0,
              0,
              0
            ]
          }
        ]
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🟡 Mostly intact — 2 of 8 risks need Tableau/Slack",
        "badgeTip": "Six of eight risks are plain Org62 (or prior-run) reads and stay reproducible. The Slack-sourced ENTR dependency and the Tableau Specialist-sourced Analytics coverage-gap risk do not.",
        "note": "Six of eight risks below are reproducible directly from Salesforce Org62. The Slack-sourced ENTR dependency and the Tableau Specialist coverage-gap risk are the two that don't survive.",
        "breakdown": {
          "missing": "The Slack-sourced ENTR driver and the Specialist RLS coverage-gap risk",
          "effect": "2 of these 8 risks — including the Analytics coverage gap — most likely disappear",
          "thesisTag": "T4",
          "thesis": "The coverage-gap risk only exists because Specialist and ACV share one certified taxonomy.",
          "risk": "Call the register \"clean\" at 6 risks instead of the real 8",
          "trustCost": "A shorter risk register reads as lower risk, not lower visibility"
        },
        "phases": {
          "0": {
            "headline": "Two of three \"red zone\" items don't survive intact",
            "body": "The ENTR recovery risk (Slack-sourced) and the August commit concentration are both real risks, but Org62 alone gets the commit-concentration and Uber misalignment risks right while having zero record of the Slack-sourced ENTR dependency."
          },
          "1": {
            "headline": "The Analytics coverage-gap risk likely disappears",
            "body": "Four of the five remaining risks are plain Org62 queries (backloaded pipe, Green Dot, NVIDIA, prior-run validation) — but Elizabeth Lawrence's thin open-pipe risk needs the Tableau Specialist RLS join and would most likely not appear in a Salesforce-only register at all."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "the Slack-sourced ENTR dependency",
              "tier": "red"
            }
          ],
          "1": [
            {
              "text": "Elizabeth Lawrence's thin open-pipe risk",
              "tier": "grey"
            }
          ]
        },
        "metrics": {
          "risks": {
            "0": {
              "directTier": "red",
              "tip": "🔴 High: Data Foundation ENTR down -48% Y/Y — this dependency is Slack-sourced (Jul 2). Direct mode: zero Salesforce equivalent for this specific risk driver."
            },
            "1": {
              "tip": "High: August Commit concentrated in two deals (Anthropic $20M + Uber CSG $9.4M) — no backstop if either slips (Salesforce Org62). 🟡 Direct mode: reproducible directly from Org62."
            },
            "2": {
              "tip": "High: Uber Renewal $21.1M at Stage 01 with Aug 31 close — stage/date misalignment (Salesforce Org62). 🟡 Direct mode: reproducible directly from Org62."
            },
            "3": {
              "directTier": "grey",
              "tip": "⚪ Medium: Analytics specialist open pipe thin — Elizabeth Lawrence $1.1K open pipe entering Q3 (Tableau Specialist RLS). Direct mode: requires named-SE attribution Org62 doesn't have natively — this risk would most likely be missing entirely, not just imprecise."
            },
            "4": {
              "tip": "High: Q3 open pipe heavily backloaded in October with limited Commit-category deals (Salesforce Org62). 🟡 Direct mode: reproducible directly from Org62."
            },
            "5": {
              "tip": "High: Green Dot INFA MDM $1.6M at Stage 03 / Pipeline, Aug 31 — advancement risk (Salesforce Org62). 🟡 Direct mode: reproducible directly from Org62."
            },
            "6": {
              "tip": "Medium: NVIDIA deals (SELA $5.5M + AELA $2M) both Stage 02 — no near-term commit path (Salesforce Org62). 🟡 Direct mode: reproducible directly from Org62."
            },
            "7": {
              "tip": "Medium: Shawn Whitcomb org numbers should be independently validated before external use (Prior runs). 🟡 Direct mode: unaffected — this risk already flags its own provenance uncertainty."
            }
          }
        }
      },
      "chartCaption": "8 risks tracked · 3 in this week's red zone"
    },
    {
      "id": "synthesis",
      "accent": "#6D5BD0",
      "kicker": "Cross-Dashboard Synthesis",
      "title": "All sources converge on the same strategic pattern",
      "standfirst": "Tableau's closed-ACV and specialist data, Salesforce's pipeline, and Slack all converge on the same read: Slack/ENTR is this quarter's standout.",
      "freshness": "Aug 1, 2026",
      "source": "Tableau + Org62 + Slack",
      "dashboard": "Cross-dashboard synthesis",
      "datasource": "Combined evidence layer",
      "chartType": "network",
      "phases": [
        {
          "headline": "Four sources, one story",
          "body": "Closed ACV, pipeline, specialist, and Slack framing agree: Slack/ENTR ($1.91M) is the strongest closed-book performer, consistent with a <strong>+5392% Y/Y Slack surge</strong> Lenore flagged in June."
        },
        {
          "headline": "TMT momentum must offset ENTR recovery",
          "body": "Service specialists hold 5 of the top 15 named closed-won lines. Integration's $423M roll-up open pipe — flagged in the Specialist chapter — carries the <strong>same zero-named-attribution coverage gap as Elizabeth Lawrence</strong>, just at roll-up scale."
        },
        {
          "headline": "A few paths carry the outcome",
          "body": "That TMT-Strat-vs-Data-Foundation-ENTR split — introduced in the Executive Summary, detailed in the Slack chapter — still frames Q3: the open question is whether <strong>Dreamforce becomes the shared catalyst</strong> both portfolios need."
        }
      ],
      "suggestedAction": "Validate the Integration cloud's $423M unmapped open pipe with RevOps before treating it as real coverage rather than a data-mapping artifact.",
      "metrics": {
        "sources": [
          {
            "tip": "Tableau Closed ACV — Slack/ENTR $1.91M is the strongest performer, tied to a +5392% Y/Y Slack surge in June. Marketing/ENTR ($581K) is next-highest.",
            "label": "Closed ACV"
          },
          {
            "tip": "Salesforce Org62 pipeline — Uber Renewal $21.1M + Anthropic Headless $20.0M anchor the August cluster; Q3 pipe is backloaded into October.",
            "label": "Org62 Pipeline"
          },
          {
            "tip": "Tableau Specialist coverage — Service specialists hold 5 of the top 15 named-SE closed-won lines. Mary Love's $3.58M open pipe is the real Analytics Q3 bet.",
            "label": "Specialist Coverage"
          },
          {
            "tip": "Slack strategic framing — TMT +1070% Y/Y Strat spike vs. Data Foundation's -48% Y/Y ENTR headwind; Dreamforce is the shared Q3 lever.",
            "label": "Slack Framing"
          }
        ],
        "flag": {
          "label": "Coverage gap",
          "value": "$423.2M OP",
          "tip": "Integration cloud carries $423.2M in roll-up open pipe with no named-specialist attribution — a coverage gap or data-mapping issue worth validating. Visible only because all four sources resolve against one shared Tableau Cloud taxonomy — the same vocabulary every chapter in this brief uses."
        }
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🔴 3 of 4 sources vanish without Tableau/Slack",
        "badgeTip": "Only the Salesforce Org62 pipeline satellite would exist on its own. Closed ACV, Specialist coverage, and Slack framing all require Tableau semantics or Slack context — and the cross-source coverage-gap flag disappears entirely.",
        "note": "This chapter's entire premise — cross-source synthesis — depends on shared semantic vocabulary. Without it, three of four satellites disconnect and the coverage-gap flag disappears.",
        "breakdown": {
          "missing": "The shared Cloud taxonomy tying Tableau, Org62, and Slack into one read",
          "effect": "3 of 4 sources go dark, and the $423.2M coverage-gap flag disappears with them",
          "thesisTag": "T3",
          "thesis": "Tableau is the governance layer federating these platforms — no single source gets there alone.",
          "risk": "Treat two disconnected numbers as if they told one coherent story",
          "trustCost": "A synthesis quietly missing 3 of 4 sources still looks like a synthesis"
        },
        "phases": {
          "0": {
            "headline": "Three of four sources vanish without Tableau",
            "body": "Closed ACV, Specialist coverage, and Slack framing all depend on Tableau semantics or Slack context that Salesforce doesn't store. Only the Org62 pipeline satellite would survive on its own — the other three go dark."
          },
          "1": {
            "headline": "\"Integration: $423M, no coverage\" isn't a claim Salesforce can make",
            "body": "This coverage-gap insight only exists because Tableau's Specialist and ACV datasets share one Cloud taxonomy. Org62 spreads these same deals across MuleSoft, Informatica, and other product families with no single grouping field — the claim is invisible, not just harder to find."
          },
          "2": {
            "headline": "A single narrative needs a shared vocabulary",
            "body": "TMT's Strat spike and Data Foundation's ENTR recovery only read as \"two parallel Q3 narratives\" because every source speaks Tableau's business language. Strip that away and a Salesforce-only pass reports two disconnected numbers with no connecting logic."
          }
        },
        "strikes": {
          "0": [
            {
              "text": "Closed ACV",
              "tier": "red"
            },
            {
              "text": "Specialist coverage",
              "tier": "grey"
            },
            {
              "text": "Slack framing",
              "tier": "red"
            }
          ],
          "1": [
            {
              "text": "This coverage-gap insight",
              "tier": "grey"
            }
          ]
        },
        "actionStrikes": [
          {
            "text": "$423M unmapped open pipe",
            "tier": "grey"
          }
        ],
        "metrics": {
          "sources": {
            "0": {
              "directTier": "red",
              "tip": "🔴 Direct mode: this satellite is Tableau Closed ACV — it wouldn't exist as a standalone Salesforce-only source at all."
            },
            "2": {
              "directTier": "grey",
              "tip": "⚪ Direct mode: this satellite is Tableau Specialist coverage — Org62's SpecialistForecast__c is manually maintained; unverifiable standalone."
            },
            "3": {
              "directTier": "red",
              "tip": "🔴 Direct mode: this satellite is Slack strategic framing — zero Salesforce equivalent."
            }
          },
          "flag": {
            "directTier": "grey",
            "tip": "⚪ Direct mode: this coverage-gap claim only exists because Tableau's Specialist and ACV datasets share one Cloud taxonomy — invisible without that shared semantic layer."
          }
        }
      },
      "chartCaption": "4 cross-dashboard sources · $423.2M coverage gap exposed"
    },
    {
      "id": "next",
      "accent": "#16A34A",
      "kicker": "Recommended Next Steps",
      "title": "Six execution actions for week one",
      "standfirst": "Six ordered actions turn this week's risks into closed business, starting with Anthropic's close and Uber's date fix.",
      "freshness": "Aug 1, 2026",
      "source": "Brief recommendations",
      "dashboard": "Action roadmap",
      "datasource": "Brief action section",
      "chartType": "roadmap",
      "phases": [
        {
          "headline": "Close Anthropic. Fix Uber's dates.",
          "body": "Verify the $20M Anthropic Headless close checklist is complete, and get AE clarity on Uber's <strong>still-unresolved Stage-01/Aug-31 mismatch</strong> — real target, or should it move?"
        },
        {
          "headline": "Push DoorDash, Anthropic Upside, Green Dot",
          "body": "Two Best Case deals totaling <strong>$23.4M</strong> need stage progression this month, and Green Dot's $1.6M still needs that concrete mutual plan to reach Commit within 10 days."
        },
        {
          "headline": "Pressure-test NVIDIA, build Dreamforce pipe",
          "body": "NVIDIA's Strat bets (SELA $5.5M, AELA $2M) need milestone advancement or should move to Q4 — the more novel piece is <strong>Dreamforce registration targets</strong> closing out the roadmap as the shared demand-gen lever both portfolios can pull together."
        }
      ],
      "suggestedAction": "Lock owners and dates against all six steps by end of day Monday — the $41.1M at stake in steps 1–2 alone can't wait for a later planning cycle.",
      "metrics": {
        "steps": [
          {
            "tip": "1. Close Anthropic Headless Early Renewal — $20M Commit, Aug 31. Verify close checklist, approvals, and DocuSign are complete. Most important deal to land in August."
          },
          {
            "tip": "2. Clarify Uber Renewal stage vs. close date — $21.1M at Stage 01 with an Aug 31 close is a misalignment. Get AE clarity on whether this is a real August target."
          },
          {
            "tip": "3. Advance DoorDash + Anthropic Upside — two Best Case deals totaling $23.4M with Aug 31 close dates; both need meaningful stage progression this month."
          },
          {
            "tip": "4. Advance Green Dot INFA MDM to Commit — $1.6M Stage 03 / Pipeline, Aug 31. Needs a concrete mutual plan in the next 10 days."
          },
          {
            "tip": "5. Pressure-test NVIDIA Strat deals — SELA $5.5M + AELA $2M, both Stage 02 / Pipeline. Advance with a milestone this month, or move to Q4 now. \"ENTR Strat\" is a certified Tableau segment tag, not an ad hoc list, so targeting stays consistent quarter to quarter."
          },
          {
            "tip": "6. Build Dreamforce pipeline — confirm customer registration targets across TMT Strat and Data Foundation accounts as a demand-gen and deal-acceleration lever."
          }
        ],
        "chips": [
          {
            "label": "Steps 1–2 at stake",
            "value": "$41.1M",
            "detail": "Anthropic + Uber",
            "marker": "1–2"
          },
          {
            "label": "Steps 3–4 at stake",
            "value": "$25.0M",
            "detail": "DoorDash + Green Dot",
            "marker": "3–4"
          },
          {
            "label": "Steps 5–6 at stake",
            "value": "$7.5M",
            "detail": "NVIDIA Strat bets",
            "marker": "5–6"
          }
        ]
      },
      "directMode": {
        "tier": "mixed",
        "badgeDirect": "🟡 4 of 6 steps stay actionable",
        "badgeTip": "Steps 1-4 are individual Org62 deals and remain fully actionable. Steps 5-6 lean on Tableau/Slack cloud-and-segment framing that doesn't translate directly to a Salesforce-only view.",
        "note": "4 of 6 steps here are individual Org62 deals and stay fully actionable; the two steps that lean on cloud/segment framing (NVIDIA's \"ENTR Strat\" tag, and the TMT/Data Foundation account split for Dreamforce) don't translate directly.",
        "breakdown": {
          "missing": "The \"ENTR Strat\" and \"TMT vs. Data Foundation\" account groupings",
          "effect": "Steps 5-6 need rebuilding around raw account lists, not certified segments",
          "thesisTag": "T2",
          "thesis": "These groupings are context that should carry forward from analysis into action, not restart from zero.",
          "risk": "Target the wrong accounts for Dreamforce because the segment framing didn't survive",
          "trustCost": "Confidently wrong targeting wastes the exact effort it claims to focus"
        },
        "phases": {
          "2": {
            "headline": "Steps 5–6 need reframing without Tableau",
            "body": "Steps 1 through 4 are individual Org62 deals — fully actionable as written. But \"ENTR Strat bets\" and \"TMT Strat vs. Data Foundation accounts\" are Tableau/Slack cloud-and-segment framing; without it, these two steps would need to be rebuilt around raw account lists, not semantic groupings."
          }
        },
        "strikes": {
          "2": [
            {
              "text": "\"ENTR Strat bets\"",
              "tier": "grey"
            },
            {
              "text": "\"TMT Strat vs. Data Foundation accounts\"",
              "tier": "red"
            }
          ]
        },
        "metrics": {
          "steps": {
            "4": {
              "directTier": "grey",
              "tip": "5. Pressure-test NVIDIA Strat deals — SELA $5.5M + AELA $2M, both Stage 02 / Pipeline. ⚪ Direct mode: the two Opportunity records are Org62-direct, but the \"ENTR Strat / Data Foundation\" framing that groups them this way is a Tableau taxonomy call."
            },
            "5": {
              "directTier": "red",
              "tip": "6. Build Dreamforce pipeline — confirm registration targets across TMT Strat and Data Foundation accounts. 🔴 Direct mode: grouping accounts into \"TMT Strat\" vs. \"Data Foundation\" is a Tableau/Slack cloud-and-segment frame, not a Salesforce field — this targeting logic doesn't translate directly to Org62."
            }
          }
        }
      },
      "chartCaption": "6 execution steps · $73.6M combined at stake"
    }
  ]
};

async function fetchBriefJson(path) {
  const res = await fetch(`${path}?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!json || !Array.isArray(json.chapters) || !json.chapters.length) throw new Error(`Malformed ${path}`);
  return json;
}

/* source is "demo" (data/brief.json, default) or "real" (data/live.json,
   written by an agent after a live Tableau MCP pass — not present until
   then). Returns { brief, fellBackToDemo }: fellBackToDemo is true only
   when "real" was requested but data/live.json was missing/malformed, so
   the caller can surface a small "no live data yet" notice rather than
   silently pretending the demo snapshot is live. data/brief.json itself
   is expected to always exist; if even that fetch fails (e.g. opened via
   file:// or offline), the embedded FALLBACK_BRIEF keeps the page from
   ever breaking, same as before this toggle existed. */
async function loadBrief(source) {
  if (source === "real") {
    try {
      return { brief: await fetchBriefJson("./data/live.json"), fellBackToDemo: false };
    } catch (err) {
      console.warn("[brief] No live data yet, falling back to demo snapshot —", err.message);
    }
  }
  try {
    return { brief: await fetchBriefJson("./data/brief.json"), fellBackToDemo: source === "real" };
  } catch (err) {
    console.warn("[brief] Falling back to embedded snapshot —", err.message);
    return { brief: FALLBACK_BRIEF, fellBackToDemo: source === "real" };
  }
}

/* ------------------------------ Chart mounts ----------------------------- */
/* Each mount(svg, accent) builds the phase-0 shapes and returns
   update(phaseIndex) which mutates attributes only — CSS transitions
   (declared once in styles.css on .shape) do the morphing. */

/* --------------------------- Auto-visible insight label ------------------ */
/* Every chart carries exactly one permanent, always-visible primary data
   label — the single most load-bearing number for the chapter's *current*
   phase, baked directly into the SVG rather than gated behind the
   hover/tap tooltip system. Built once per chart mount as a small <g>
   (so it never leaves stale/duplicated nodes behind — renderChapterMode()
   always clears and remounts the whole <svg> on phase/mode changes), then
   repositioned/relabeled in place via .render(cfg) from inside each
   mount's own update(phaseIndex), right alongside the existing per-shape
   attribute updates.
   cfg: { x, y, value, caption, tier, compact }
     x, y      — anchor point (SVG user units) closest to the shape this
                 label is annotating for the current phase.
     value     — the bold headline number/text (required; omit cfg to hide).
     caption   — optional small context line under the value; auto-hidden
                 on narrow viewports so the one primary number always wins.
     tier      — optional "yellow" | "red" | "grey" direct-mode trust tier;
                 recolors the chip to match the same legend used elsewhere
                 (applyDirectTier) without ever silently keeping a
                 trusted-only color once a chapter's data has been
                 re-rendered for direct-only mode.
     compact   — slightly smaller type for charts with tight canvases. */
function mountPrimaryLabel(svg) {
  const group = svgEl("g", { class: "primary-label", "pointer-events": "none" });
  const leader = svgEl("line", { class: "primary-label-leader" });
  const anchorDot = svgEl("circle", { class: "primary-label-anchor", r: 3.5 });
  const bg = svgEl("rect", { class: "primary-label-bg" });
  const valueText = svgEl("text", {
    class: "primary-label-value",
    "text-anchor": "middle",
    "font-family": "Fraunces, serif",
    "font-weight": 700
  });
  const capText = svgEl("text", {
    class: "primary-label-caption",
    "text-anchor": "middle",
    "font-family": "Inter, sans-serif",
    "font-weight": 700
  });
  // Hard "X-out" badge — only ever drawn when this label's tier means
  // "not available" / "wrong number" / "requires manual reconstruction"
  // (red or grey), never for yellow ("workable, just ungoverned"), which
  // keeps only its existing color treatment. A small ✕ pinned to the
  // chip's top-right corner reads as "struck out" at a glance, distinct
  // from a merely-recolored value.
  const xBadge = svgEl("g", { class: "primary-label-x", "pointer-events": "none", opacity: 0 });
  const xBg = svgEl("circle", { r: 8.5 });
  const xS1 = svgEl("line", { "stroke-width": 2, "stroke-linecap": "round" });
  const xS2 = svgEl("line", { "stroke-width": 2, "stroke-linecap": "round" });
  xBadge.appendChild(xBg);
  xBadge.appendChild(xS1);
  xBadge.appendChild(xS2);
  // Leader line + anchor dot draw first so the label chip's own background
  // paints over the segment nearest the box, leaving a clean line that
  // visibly runs from the chip straight to the exact point on the shape
  // it's annotating — the "which data point is this label about" tether
  // called out in user feedback (no more labels that just float near a
  // chart without a visible connection to a specific mark).
  group.appendChild(leader);
  group.appendChild(anchorDot);
  group.appendChild(bg);
  group.appendChild(valueText);
  group.appendChild(capText);
  group.appendChild(xBadge);
  svg.appendChild(group);

  function render(cfg) {
    if (!cfg || cfg.value == null || cfg.value === "") {
      setAttrs(group, { opacity: 0 });
      return;
    }
    const narrow = window.innerWidth <= 480;
    const showCaption = Boolean(cfg.caption) && !narrow;
    const valueSize = cfg.compact ? 19 : 26;
    const capSize = 10.5;
    const tierColor = cfg.tier ? DIRECT_TIER_COLORS[cfg.tier] : null;
    // Only draw a tether when the caller explicitly names a separate
    // anchor point — some charts (e.g. a center-of-ring or center-of-cell
    // label) intentionally sit right on top of the shape they annotate,
    // and cfg.y there is just the label's own text position, not a
    // meaningfully distinct point to draw a line down to.
    const hasAnchor = cfg.anchorX != null || cfg.anchorY != null;
    const anchorX = cfg.anchorX != null ? cfg.anchorX : cfg.x;
    const anchorY = cfg.anchorY != null ? cfg.anchorY : cfg.y;

    valueText.textContent = cfg.value;
    setAttrs(valueText, {
      x: cfg.x,
      y: showCaption ? cfg.y - 3 : cfg.y + valueSize * 0.3,
      "font-size": valueSize,
      fill: tierColor || cfg.color || "#12141c"
    });

    capText.textContent = showCaption ? cfg.caption : "";
    setAttrs(capText, {
      x: cfg.x,
      y: cfg.y + capSize + 9,
      "font-size": capSize,
      opacity: showCaption ? 0.85 : 0,
      fill: tierColor || "#565b6b"
    });

    const vb = valueText.getBBox();
    const cb = showCaption ? capText.getBBox() : null;
    const padX = 13;
    const topPad = 8;
    const bottomPad = showCaption ? 10 : 8;
    const width = Math.max(vb.width, cb ? cb.width : 0) + padX * 2;
    const topY = vb.y - topPad;
    const bottomY = (showCaption ? cb.y + cb.height : vb.y + vb.height) + bottomPad;
    setAttrs(bg, {
      x: cfg.x - width / 2,
      y: topY,
      width,
      height: Math.max(bottomY - topY, 4),
      rx: 9,
      ry: 9,
      fill: cfg.tier === "grey" ? "rgba(238,240,243,0.95)" : "rgba(255,255,255,0.95)",
      stroke: tierColor || "rgba(18,20,28,0.12)",
      "stroke-width": cfg.tier ? 1.6 : 1
    });
    // setAttrs intentionally skips null/undefined values rather than
    // clearing them (see setAttrs above), so a dash pattern set while this
    // same label was "grey" on an earlier phase needs an explicit
    // removeAttribute here once the tier changes to red/yellow/none —
    // otherwise it would silently persist across phase/mode transitions.
    if (cfg.tier === "grey") bg.setAttribute("stroke-dasharray", "4 3");
    else bg.removeAttribute("stroke-dasharray");

    // Hard X-out badge: pinned to the chip's top-right corner, only for
    // red/grey tiers (never yellow — "workable, just ungoverned" keeps
    // only its color treatment, no X).
    if (cfg.tier === "red" || cfg.tier === "grey") {
      const bx = cfg.x + width / 2;
      const by = topY;
      setAttrs(xBg, { cx: bx, cy: by, fill: "#1b1d27", stroke: tierColor, "stroke-width": 1.4 });
      setAttrs(xS1, { x1: bx - 3.6, y1: by - 3.6, x2: bx + 3.6, y2: by + 3.6, stroke: tierColor });
      setAttrs(xS2, { x1: bx - 3.6, y1: by + 3.6, x2: bx + 3.6, y2: by - 3.6, stroke: tierColor });
      setAttrs(xBadge, { opacity: 1 });
    } else {
      setAttrs(xBadge, { opacity: 0 });
    }

    // Tether: only draw a visible leader line + anchor dot when the label
    // chip doesn't already sit directly on top of the point it's
    // annotating (e.g. a center-of-shape label needs no line — it's
    // already "touching"). Connects from whichever box edge (top or
    // bottom) is nearest the anchor, so the line never doubles back
    // through the chip itself.
    const connectFromTop = anchorY < topY;
    const startY = connectFromTop ? topY : bottomY;
    const gap = hasAnchor ? Math.hypot(anchorX - cfg.x, anchorY - startY) : 0;
    const leaderColor = tierColor || "rgba(18,20,28,0.4)";
    if (gap > 6) {
      setAttrs(leader, {
        x1: cfg.x,
        y1: startY,
        x2: anchorX,
        y2: anchorY,
        stroke: leaderColor,
        "stroke-width": 1.5,
        opacity: 0.85,
        "stroke-dasharray": cfg.tier === "grey" ? "3 3" : null
      });
      if (cfg.tier !== "grey") leader.removeAttribute("stroke-dasharray");
      setAttrs(anchorDot, { cx: anchorX, cy: anchorY, fill: tierColor || cfg.color || "#12141c", opacity: 0.9 });
    } else {
      setAttrs(leader, { opacity: 0 });
      setAttrs(anchorDot, { opacity: 0 });
    }

    setAttrs(group, { opacity: 1 });
    // classList (not a full setAttribute("class", ...) overwrite) so an
    // externally-toggled "breathing" class (added once autoplay settles,
    // see revealChapter()) survives any later render() call, e.g. from a
    // resize-triggered re-layout.
    group.className.baseVal
      .split(/\s+/)
      .filter((c) => c.startsWith("tier-"))
      .forEach((c) => group.classList.remove(c));
    if (cfg.tier) group.classList.add(`tier-${cfg.tier}`);
  }

  return {
    render,
    markAsHero() {
      group.classList.add("chart-hero");
    }
  };
}

/* Small permanent numbered badges — the SVG-side half of the chip-tether
   fix. Placed once at mount time (not phase-dependent, so they survive
   every phase/mode re-render as a stable reference key) directly on top
   of specific shapes; the matching number is rendered in front of that
   shape's chip label (see renderChips' chip-marker), so there is zero
   ambiguity about which chip refers to which mark on the chart. */
function mountIndexBadges(svg, points, opts = {}) {
  const tone = opts.tone || "#565b6b";
  points.forEach((p, i) => {
    if (!p) return;
    const g = svgEl("g", { class: "shape-static index-badge", "pointer-events": "none" });
    const circle = svgEl("circle", { cx: p.x, cy: p.y, r: opts.r || 9, fill: "#ffffff", stroke: tone, "stroke-width": 1.4, opacity: 0.95 });
    const text = svgEl("text", { x: p.x, y: p.y + 3.5, "text-anchor": "middle", "font-size": p.label && String(p.label).length > 1 ? 8 : 9.5, "font-weight": 700, fill: tone, "font-family": "Inter, sans-serif" });
    text.textContent = p.label != null ? String(p.label) : String(i + 1);
    g.appendChild(circle);
    g.appendChild(text);
    svg.appendChild(g);
  });
}

/* Hard "X-out" badge for a specific plotted shape/value — the per-shape
   sibling to mountPrimaryLabel's own corner badge above. Every chart mount
   function that colors an individual shape via a directTier override
   (see DIRECT_TIER_COLORS/applyDirectTier) also drops one of these at that
   shape's own position, so the tiered value reads as visibly "struck out"
   on the chart itself, not just recolored — but only for red/grey
   ("not available" / "wrong" / "requires manual reconstruction") tiers;
   yellow ("workable, just ungoverned") is deliberately left un-X'd.
   Returns a markX(x, y, tier) updater so callers can reposition/hide it on
   every phase re-render, same pattern as the chart's own shapes. */
function mountTierXBadge(svg, opts = {}) {
  const r = opts.r ?? 8.5;
  const g = svgEl("g", { class: "tier-x-badge", "pointer-events": "none", opacity: 0 });
  const bg = svgEl("circle", { r, fill: "#1b1d27" });
  const s1 = svgEl("line", { "stroke-width": 2, "stroke-linecap": "round" });
  const s2 = svgEl("line", { "stroke-width": 2, "stroke-linecap": "round" });
  g.appendChild(bg);
  g.appendChild(s1);
  g.appendChild(s2);
  svg.appendChild(g);
  return function markX(x, y, tier) {
    if (tier !== "red" && tier !== "grey") {
      setAttrs(g, { opacity: 0 });
      return;
    }
    const color = DIRECT_TIER_COLORS[tier];
    const k = r * 0.42;
    setAttrs(bg, { cx: x, cy: y, stroke: color, "stroke-width": 1.4 });
    setAttrs(s1, { x1: x - k, y1: y - k, x2: x + k, y2: y + k, stroke: color });
    setAttrs(s2, { x1: x - k, y1: y + k, x2: x + k, y2: y - k, stroke: color });
    setAttrs(g, { opacity: 1 });
  };
}

function mountBubbles(svg, accent, metrics = {}) {
  const dim = "#d7dae3";
  const tips = metrics.tips || {};
  // Signal encoding: c1/c2 carry the core "foundation is real" facts (base
  // accent). c3 is the ENTR recovery headwind that decides August — a
  // genuine caution, so it renders in the risk tone instead of a neutral
  // dim grey. c4 is the named-specialist strength that backs "confidence" —
  // a genuine positive, so it renders in the positive tone. This turns two
  // previously sentiment-neutral bubbles into ones that actually read as
  // "good" vs. "watch this" at a glance, matching the phase-2 headline
  // ("quality of progression decides August") and phase-1 headline
  // ("confidence rides on two signals").
  const riskTone = SIGNAL_RISK;
  const positiveTone = SIGNAL_POSITIVE;
  const c1 = padHit(tip(svgEl("circle", { class: "shape", cx: 160, cy: 190, r: 70, fill: accent, opacity: 0.8 }), tips.c1 || "Closed ACV base signal"));
  const c2 = padHit(tip(svgEl("circle", { class: "shape", cx: 330, cy: 235, r: 62, fill: accent, opacity: 0.65 }), tips.c2 || "Commit concentration"));
  const c3 = padHit(tip(svgEl("circle", { class: "shape", cx: 500, cy: 165, r: 54, fill: riskTone, opacity: 0.55 }), tips.c3 || "Recovery headwind"));
  const c4 = padHit(tip(svgEl("circle", { class: "shape", cx: 615, cy: 265, r: 40, fill: positiveTone, opacity: 0.55 }), tips.c4 || "Coverage dependency"));
  const core = markHero(svgEl("circle", { class: "shape", cx: 380, cy: 235, r: 40, fill: "none", stroke: accent, "stroke-width": 2, opacity: 0 }));
  [c1, c2, c3, c4, core].forEach((n) => svg.appendChild(n));

  const states = [
    { c1: { cx: 160, cy: 190, r: 70, opacity: 0.8, fill: accent }, c2: { cx: 330, cy: 235, r: 62, opacity: 0.65, fill: accent }, c3: { cx: 500, cy: 165, r: 54, opacity: 0.55, fill: riskTone }, c4: { cx: 615, cy: 265, r: 40, opacity: 0.55, fill: positiveTone }, core: { r: 40, opacity: 0 } },
    { c1: { cx: 275, cy: 215, r: 96, opacity: 0.85, fill: accent }, c2: { cx: 420, cy: 210, r: 88, opacity: 0.8, fill: accent }, c3: { cx: 565, cy: 140, r: 30, opacity: 0.35, fill: riskTone }, c4: { cx: 635, cy: 285, r: 22, opacity: 0.75, fill: positiveTone }, core: { r: 40, opacity: 0 } },
    { c1: { cx: 335, cy: 235, r: 68, opacity: 0.85, fill: accent }, c2: { cx: 415, cy: 235, r: 62, opacity: 0.8, fill: accent }, c3: { cx: 465, cy: 185, r: 26, opacity: 0.85, fill: riskTone }, c4: { cx: 470, cy: 285, r: 20, opacity: 0.35, fill: positiveTone }, core: { cx: 380, cy: 235, r: 140, opacity: 0.7 } }
  ];

  // Lightweight "lat/long" reference: a static bubble-size legend so the
  // size-encodes-value relationship (the whole point of a bubble chart)
  // is legible at a glance rather than requiring three hovers to infer.
  const legend = svgEl("g", { class: "shape-static axis-legend" });
  const legX = 56, legY = 404;
  const legSmall = svgEl("circle", { cx: legX, cy: legY, r: 14, fill: "none", stroke: "#9aa6b2", "stroke-width": 1.2, "stroke-dasharray": "2 3" });
  const legBig = svgEl("circle", { cx: legX + 42, cy: legY, r: 30, fill: "none", stroke: "#9aa6b2", "stroke-width": 1.2, "stroke-dasharray": "2 3" });
  const legLabel = svgEl("text", { x: legX + 21, y: legY + 46, "text-anchor": "middle", "font-size": 9.5, fill: "#8b93a3", "font-family": "Inter, sans-serif", "font-weight": 600 });
  legLabel.textContent = "size ≈ signal magnitude";
  [legSmall, legBig, legLabel].forEach((n) => legend.appendChild(n));
  svg.appendChild(legend);

  const tiers = metrics.directTiers || {};
  const primaryLabel = mountPrimaryLabel(svg);
  // Phase 0 → Day-1 closed ACV (c1, the base signal). Phase 1 → the top
  // named specialist backing "confidence" (c4's coverage-dependency
  // circle). Phase 2 → the ENTR recovery headwind that decides August
  // (c3). Anchored to whichever bubble is largest/most prominent in that
  // phase's state, matching the story the shapes themselves are telling.
  const labelByPhase = [
    { value: metrics.closedACVLabel || "$7.07M", caption: "Day-1 closed ACV", tierKey: "c1", color: null },
    { value: metrics.namedTopLabel || "$2.15M", caption: "Top named specialist", tierKey: "c4", color: positiveTone },
    { value: metrics.entrDeclineLabel || "-48% Y/Y", caption: "Data Foundation ENTR", tierKey: "c3", color: riskTone }
  ];
  const labelAnchorShape = [c1, c1, core];
  // One X-out badge per tiered bubble, pinned to its own upper-right edge
  // (not dead-center, so it reads as "overlaid on" the shape rather than
  // replacing its value/tooltip hotspot).
  const bubbleXMarks = { c1: mountTierXBadge(svg, { r: 8 }), c2: mountTierXBadge(svg, { r: 8 }), c3: mountTierXBadge(svg, { r: 8 }), c4: mountTierXBadge(svg, { r: 8 }) };

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    setAttrs(c1, s.c1);
    setAttrs(c2, s.c2);
    setAttrs(c3, s.c3);
    setAttrs(c4, s.c4);
    setAttrs(core, s.core);
    applyDirectTier(c1, tiers.c1, { opacity: s.c1.opacity });
    applyDirectTier(c2, tiers.c2, { opacity: s.c2.opacity });
    applyDirectTier(c3, tiers.c3, { opacity: s.c3.opacity });
    applyDirectTier(c4, tiers.c4, { opacity: s.c4.opacity });
    ["c1", "c2", "c3", "c4"].forEach((key) => {
      const st = s[key];
      bubbleXMarks[key](st.cx + st.r * 0.58, st.cy - st.r * 0.58, tiers[key]);
    });

    const cfg = labelByPhase[phaseIndex];
    const anchor = labelAnchorShape[phaseIndex];
    const ax = Number(anchor.getAttribute("cx"));
    const ay = Number(anchor.getAttribute("cy"));
    const ar = Number(anchor.getAttribute("r"));
    primaryLabel.render({
      x: ax,
      y: Math.max(30, ay - ar - 16),
      anchorX: ax,
      anchorY: ay - ar,
      value: cfg.value,
      caption: cfg.caption,
      color: cfg.color,
      tier: tiers[cfg.tierKey]
    });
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

  // Lightweight "lat/long" reference: faint 0/25/50/75% tick marks around
  // the ring's own circumference (it starts at 12 o'clock and sweeps
  // clockwise), so a share's position on the ring is legible without
  // hovering to read the tooltip's percentage.
  const tickR = rTotal + 15;
  [0, 90, 180, 270].forEach((deg, i) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    const tx = cx + tickR * Math.cos(rad);
    const ty = cy + tickR * Math.sin(rad);
    const tick = svgEl("text", { class: "shape-static", x: tx, y: ty + 3.5, "text-anchor": "middle", "font-size": 8, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.5 });
    tick.textContent = `${i * 25}%`;
    svg.appendChild(tick);
  });

  const ringTotal = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: accent, "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round" }), metrics.totalTip || "Total Day-1 closed ACV");
  const cTotal = circumference(rTotal);
  setAttrs(ringTotal, { "stroke-dasharray": `${cTotal} 0`, "stroke-dashoffset": 0, opacity: 1 });

  const entrLen = cTotal * entrFrac;
  const ringEntr = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: accent, "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round", opacity: 0 }), metrics.entrLabel || "ENTR");
  const ringCmrcl = tip(svgEl("circle", { class: "shape", cx, cy, r: rTotal, fill: "none", stroke: "#c9cee0", "stroke-width": 26, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": "round", opacity: 0 }), metrics.cmrclLabel || "CMRCL");
  setAttrs(ringEntr, { "stroke-dasharray": `${entrLen} ${cTotal - entrLen}`, "stroke-dashoffset": 0 });
  setAttrs(ringCmrcl, { "stroke-dasharray": `${cTotal - entrLen} ${entrLen}`, "stroke-dashoffset": -entrLen });

  const ringStep = subRingDefs.length > 4 ? 20 : 28;
  const ringStart = subRingDefs.length > 4 ? 138 : 128;
  const ringWidth = subRingDefs.length > 4 ? 11 : 15;
  const subRings = subRingDefs.map((cfg, i) => {
    const r = Math.max(16, ringStart - i * ringStep);
    const c = circumference(r);
    const len = c * cfg.frac;
    const strokeColor = cfg.directTier ? (DIRECT_TIER_COLORS[cfg.directTier] || toneMap[cfg.tone]) : (toneMap[cfg.tone] || accent);
    const attrs = { class: "shape", cx, cy, r, fill: "none", stroke: strokeColor, "stroke-width": ringWidth, transform: `rotate(-90 ${cx} ${cy})`, "stroke-linecap": cfg.directTier === "grey" ? "butt" : "round", opacity: 0, "stroke-dasharray": cfg.directTier === "grey" ? `${Math.min(len, 6)} 5` : `${len} ${c - len}`, "stroke-dashoffset": 0 };
    const node = tip(svgEl("circle", attrs), cfg.tip);
    if (cfg.directTier) {
      node.dataset.tierOpacity = cfg.directTier === "grey" ? "0.65" : "0.9";
      node.setAttribute("data-direct-tier", cfg.directTier);
    }
    svg.appendChild(node);
    return node;
  });
  // One X-out badge per tiered sub-ring, pinned to that ring's own 12
  // o'clock point — only ever visible in phase 2, the one phase sub-rings
  // themselves are shown in.
  const subRingXMarks = subRingDefs.map((cfg) => (cfg.directTier ? mountTierXBadge(svg, { r: 7.5 }) : null));

  svg.appendChild(ringTotal);
  svg.appendChild(ringEntr);
  svg.appendChild(ringCmrcl);

  // The always-visible primary label lives at ring-center for every phase —
  // the one spot every sub-ring naturally frames. Phase 2 swaps the generic
  // "Cloud mix" caption for the actual load-bearing number (Other/ENTR's
  // 51% share, the largest single line) and picks up that line's
  // direct-mode tier straight from its subRing definition.
  const primaryLabel = mountPrimaryLabel(svg);
  primaryLabel.markAsHero();

  const labels = metrics.labels || [metrics.totalACVLabel || "", "", "51% of ENTR"];
  const subs = metrics.subs || ["Total closed ACV", "ENTR vs CMRCL", "Other/ENTR — largest line"];
  const phase2Tier = subRingDefs[0] && subRingDefs[0].directTier;

  return function update(phaseIndex) {
    primaryLabel.render({
      x: cx,
      y: cy - 6,
      value: labels[phaseIndex],
      caption: subs[phaseIndex],
      tier: phaseIndex === 2 ? phase2Tier : null
    });
    if (phaseIndex === 0) {
      setAttrs(ringTotal, { opacity: 1 });
      setAttrs(ringEntr, { opacity: 0 });
      setAttrs(ringCmrcl, { opacity: 0 });
      subRings.forEach((n) => setAttrs(n, { opacity: 0 }));
      subRingXMarks.forEach((mark) => mark && mark(0, 0, null));
    } else if (phaseIndex === 1) {
      setAttrs(ringTotal, { opacity: 0 });
      setAttrs(ringEntr, { opacity: 1 });
      setAttrs(ringCmrcl, { opacity: 1 });
      subRings.forEach((n) => setAttrs(n, { opacity: 0 }));
      subRingXMarks.forEach((mark) => mark && mark(0, 0, null));
    } else {
      setAttrs(ringTotal, { opacity: 0 });
      setAttrs(ringEntr, { opacity: 0.35 });
      setAttrs(ringCmrcl, { opacity: 0.2 });
      subRings.forEach((n) => setAttrs(n, { opacity: n.dataset.tierOpacity ? Number(n.dataset.tierOpacity) : 1 }));
      subRingXMarks.forEach((mark, i) => mark && mark(cx, cy - Math.max(16, ringStart - i * ringStep), subRingDefs[i].directTier));
    }
  };
}

function mountLollipop(svg, accent, metrics = {}) {
  const baseline = 380;
  const dim = "#d7dae3";
  const dealData = metrics.deals && metrics.deals.length ? metrics.deals : [
    { value: 21.1, tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31", emphasis: [1, 0, 1] },
    { value: 20.0, tip: "Anthropic Headless Early Renewal · $20.0M", emphasis: [1, 1, 0] },
    { value: 18.4, tip: "DoorDash Renewals Off Cycle · $18.4M · Best Case", emphasis: [1, 0, 1] },
    { value: 5.0, tip: "Anthropic Upside · $5.0M", emphasis: [1, 0, 0] }
  ];
  const maxScale = metrics.maxScale || 22;
  const n = dealData.length;
  const leftX = 82, rightX = 702;
  const scaleH = (v) => 16 + (v / maxScale) * 248;
  const tailR = (v) => Math.max(4.5, Math.min(12, 3 + Math.sqrt(v) * 2.4));
  const heroR = (v) => Math.max(15, Math.min(26, 11 + Math.sqrt(v) * 3.1));

  const base = svgEl("line", { class: "shape-static", x1: leftX - 6, y1: baseline, x2: rightX + 6, y2: baseline, stroke: "#e6e3dc", "stroke-width": 2 });
  svg.appendChild(base);

  // Lightweight "lat/long" reference: a faint $ y-axis so stem height
  // reads as a real dollar scale at a glance, not just a relative bar.
  const axisStep = maxScale > 15 ? 10 : 5;
  for (let v = axisStep; v <= maxScale; v += axisStep) {
    const gy = baseline - scaleH(v);
    svg.appendChild(svgEl("line", { class: "shape-static", x1: leftX - 6, y1: gy, x2: rightX + 6, y2: gy, stroke: "#efece4", "stroke-width": 1 }));
    const gl = svgEl("text", { class: "shape-static", x: leftX - 14, y: gy + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7 });
    gl.textContent = `$${v}M`;
    svg.appendChild(gl);
  }

  const nodes = dealData.map((d, i) => {
    const x = n === 1 ? (leftX + rightX) / 2 : leftX + ((rightX - leftX) * i) / (n - 1);
    const h = scaleH(d.value);
    const emphasis = d.emphasis && d.emphasis.length === 3 ? d.emphasis : [i < 3 ? 1 : 0, 0, 0];
    const base_ = tailR(d.value);
    const hero = heroR(d.value);
    // Signal encoding: deals flagged "risk" (a real stage/date misalignment
    // or a deal that needs meaningful progression this month) get the risk
    // tone when active; deals flagged "positive" (already in the Commit
    // category — the de-risked, highest-confidence deals) get the positive
    // tone. Everything else keeps the neutral accent, so the two Commit
    // anchors and the two at-risk deals are visually distinct from the rest
    // of the ranked list, not just from each other's tooltip text.
    const activeColor = toneColor(d.tone, accent);
    const stem = svgEl("rect", { class: "shape", x: x - 2, y: baseline - h, width: 4, height: h, fill: dim, opacity: 0.35, rx: 2 });
    const dot = padHit(tip(svgEl("circle", { class: "shape", cx: x, cy: baseline - h, r: base_, fill: dim, opacity: 0.32 }), d.tip));
    svg.appendChild(stem);
    svg.appendChild(dot);
    if (i === 0) markHero(stem);
    return { x, h, value: d.value, name: d.name, marker: d.marker, tone: d.tone, activeColor, stem, dot, emphasis, base: base_, hero };
  });

  // Primary label follows whichever deal is the largest-dollar one
  // actively emphasized in the current phase — the top August close
  // (phase 0), the Commit anchor (phase 1), or the deal that most needs
  // to move (phase 2).
  const primaryLabel = mountPrimaryLabel(svg);

  // Two of the chips below this chart ("Aug 31 commit anchor" and "2nd
  // commit deal") name specific deals that are plotted here — a matching
  // numbered badge on each dot removes any ambiguity about which point
  // they refer to (see the matching chip-marker in renderChips). Placed
  // to the dot's side (its cy is stable across phases) rather than above
  // it, and mounted after (so appended on top of) the primary label, so
  // it's never hidden if the two ever spatially overlap.
  mountIndexBadges(
    svg,
    nodes.filter((nd) => nd.marker).map((nd) => ({ x: nd.x + 17, y: baseline - nd.h, label: nd.marker })),
    { tone: accent, r: 8 }
  );

  return function update(phaseIndex) {
    let top = null;
    nodes.forEach((nd) => {
      const on = Boolean(nd.emphasis[phaseIndex]);
      setAttrs(nd.dot, { r: on ? nd.hero : nd.base, opacity: on ? 0.94 : 0.32, fill: on ? nd.activeColor : dim });
      setAttrs(nd.stem, { opacity: on ? 0.7 : 0.25 });
      if (on && (!top || nd.value > top.value)) top = nd;
    });
    if (top) {
      primaryLabel.render({
        x: top.x,
        y: Math.max(24, baseline - top.h - top.hero - 16),
        anchorX: top.x,
        anchorY: baseline - top.h - top.hero,
        value: `$${top.value.toFixed(1)}M`,
        caption: top.name || "Largest active deal",
        color: top.tone ? top.activeColor : null
      });
    } else {
      primaryLabel.render(null);
    }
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
  // Signal encoding: this mosaic mixes four genuine risk pockets (ENTR
  // decline, near-zero named coverage, a fragile low-dollar commit stack,
  // pipe backloaded past quarter-end) with one real bright spot (Analytics
  // pipe-gen +15% QoQ despite thin coverage) — cellTone lets each cell's
  // fill carry that sentiment instead of every cell reading as the same
  // undifferentiated accent wash regardless of whether the underlying
  // number is bad news or good news.
  const cellTone = metrics.cellTone && metrics.cellTone.length ? metrics.cellTone : ["risk", "risk", "risk", "risk", "positive"];
  const cellFill = (i) => toneColor(cellTone[i], accent);
  const rects = [
    tip(svgEl("rect", { class: "shape", x: 76, y: 90, width: 280, height: 130, rx: 14, fill: cellFill(0), opacity: 0.35 }), tips[0]),
    tip(svgEl("rect", { class: "shape", x: 372, y: 90, width: 280, height: 130, rx: 14, fill: cellFill(1), opacity: 0.35 }), tips[1]),
    tip(svgEl("rect", { class: "shape", x: 76, y: 236, width: 576, height: 96, rx: 14, fill: cellFill(2), opacity: 0.25 }), tips[2]),
    tip(svgEl("rect", { class: "shape", x: 76, y: 348, width: 280, height: 46, rx: 12, fill: cellFill(3), opacity: 0.2 }), tips[3]),
    tip(svgEl("rect", { class: "shape", x: 372, y: 348, width: 280, height: 46, rx: 12, fill: cellFill(4), opacity: 0.2 }), tips[4])
  ];
  rects.forEach((r) => svg.appendChild(r));

  const states = [
    [0.85, 0.3, 0.28, 0.16, 0.16],
    [0.3, 0.85, 0.28, 0.16, 0.16],
    [0.25, 0.25, 0.85, 0.55, 0.55]
  ];
  const tierMarks = metrics.tierMarks || {};

  // Each phase spotlights a different rectangle (ENTR recovery risk →
  // Analytics coverage gap → MuleSoft commit stack); the primary label
  // follows the currently-emphasized rect's center and picks up that
  // rect's direct-mode tier so the flagged/unflagged states are visible
  // without any hover.
  const rectCenters = rects.map((r) => ({
    x: Number(r.getAttribute("x")) + Number(r.getAttribute("width")) / 2,
    y: Number(r.getAttribute("y")) + Number(r.getAttribute("height")) / 2
  }));
  const rectLabels = metrics.rectLabels && metrics.rectLabels.length ? metrics.rectLabels : ["-48% Y/Y", "$1.1K open pipe", "$700K largest commit", "$31.3M backloaded", "+15% QoQ"];
  const rectCaptions = metrics.rectCaptions && metrics.rectCaptions.length ? metrics.rectCaptions : ["Data Foundation ENTR", "Elizabeth Lawrence coverage", "MuleSoft commit stack", "Oct-backloaded pipe", "Analytics pipe-gen — bright spot"];

  // Every cell now carries its own small always-visible label — previously
  // only the 3 cells matching a phase's hero ever got a caption (via the
  // primary label below), and cells 3–4 ("backloaded October" and the
  // Analytics bright spot) were legible only on hover/tap. These persist
  // across every phase so all 5 risk pockets read at a glance, not just
  // whichever one the autoplay happens to be spotlighting.
  rects.forEach((r, i) => {
    const rx = Number(r.getAttribute("x"));
    const ry = Number(r.getAttribute("y"));
    // The first 3 cells also carry a numbered index badge in their
    // top-left corner (mounted below) — push these persistent captions
    // down far enough to clear it instead of overlapping.
    const hasBadge = i < 3;
    const vy = ry + (hasBadge ? 46 : 20);
    const cy = vy + 15;
    const valueText = svgEl("text", { class: "shape-static", x: rx + 16, y: vy, "font-size": 13, "font-weight": 700, "font-family": "Fraunces, serif", fill: cellFill(i), opacity: 0.92 });
    valueText.textContent = rectLabels[i] || "";
    const capText = svgEl("text", { class: "shape-static", x: rx + 16, y: cy, "font-size": 9.5, "font-weight": 600, "font-family": "Inter, sans-serif", fill: "#6b7180", opacity: 0.85 });
    capText.textContent = rectCaptions[i] || "";
    svg.appendChild(valueText);
    svg.appendChild(capText);
  });

  // Lightweight "lat/long" reference: opacity still encodes each cell's
  // relative share of Q3 risk within its tone; a small swatch legend
  // spells out both axes (opacity = share, hue = sentiment) instead of
  // leaving either to be inferred from hovering every cell.
  const legend = svgEl("g", { class: "shape-static axis-legend" });
  const legX = 76, legY = 414;
  [0.2, 0.5, 0.85].forEach((op, i) => {
    legend.appendChild(svgEl("rect", { x: legX + i * 22, y: legY, width: 16, height: 13, rx: 3, fill: SIGNAL_RISK, opacity: op }));
  });
  const legLabel = svgEl("text", { x: legX + 74, y: legY + 10.5, "font-size": 9, fill: "#8b93a3", "font-family": "Inter, sans-serif", "font-weight": 600 });
  legLabel.textContent = "darker = larger share  ·  ";
  legend.appendChild(legLabel);
  const legSwatch2 = svgEl("rect", { x: legX + 226, y: legY, width: 16, height: 13, rx: 3, fill: SIGNAL_POSITIVE, opacity: 0.85 });
  legend.appendChild(legSwatch2);
  const legLabel2 = svgEl("text", { x: legX + 248, y: legY + 10.5, "font-size": 9, fill: "#8b93a3", "font-family": "Inter, sans-serif", "font-weight": 600 });
  legLabel2.textContent = "bright spot";
  legend.appendChild(legLabel2);
  svg.appendChild(legend);

  const primaryLabel = mountPrimaryLabel(svg);

  // Matching numbered badges for the first three chips below this chart
  // ("1 · Data Foundation ENTR", "2 · Analytics coverage", "3 · MuleSoft
  // CMRCL") — placed at each cell's own corner so the chip-to-cell
  // mapping is unambiguous without hovering. Mounted after the primary
  // label so a badge is never hidden if the two ever overlap.
  mountIndexBadges(
    svg,
    rectCenters.slice(0, 3).map((c, i) => ({ x: Number(rects[i].getAttribute("x")) + 18, y: Number(rects[i].getAttribute("y")) + 18 })),
    { tone: accent }
  );

  // One X-out badge per red/grey-tiered rect, pinned to that cell's own
  // top-right corner so it reads as struck out on the mosaic itself, not
  // just recolored.
  const rectXMarks = rects.map((r) => mountTierXBadge(svg, { r: 7 }));

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    rects.forEach((r, i) => {
      setAttrs(r, { opacity: s[i], fill: cellFill(i) });
      const tier = tierMarks[String(i)];
      if (tier) applyDirectTier(r, tier, { opacity: Math.max(s[i], tier === "grey" ? 0.4 : 0.55) });
      const rx = Number(r.getAttribute("x"));
      const ry = Number(r.getAttribute("y"));
      const rw = Number(r.getAttribute("width"));
      rectXMarks[i](rx + rw - 14, ry + 14, tier);
    });
    const heroIdx = phaseIndex;
    primaryLabel.render({
      x: rectCenters[heroIdx].x,
      y: rectCenters[heroIdx].y,
      value: rectLabels[heroIdx],
      caption: rectCaptions[heroIdx],
      color: tierMarks[String(heroIdx)] ? null : cellFill(heroIdx),
      tier: tierMarks[String(heroIdx)]
    });
  };
}

/* q4's story is a two-metric-per-entity comparison ("closed-won vs. open
   pipe, is this specialist covered going forward or not") — the textbook
   case for a paired-dot / dumbbell chart, not a bump chart (bump/slope
   grammar conventionally shows rank change across an ordered sequence of
   categories, which isn't what's happening here: there's no third
   category to rank across, just two states of the same 13 entities).
   mountDumbbell draws one horizontal row per specialist with a solid dot
   at their Closed Won value and a hollow ring at their Open Pipe value,
   connected by a line — the line's length and direction *is* the
   coverage-gap signal, legible without reading two separate columns and
   mentally re-pairing them by height. Role color doubles as sentiment:
   "gap" rows (near-zero forward pipe backing real closed-won) render in
   the risk tone; "bet" rows (an outsized forward bet) render in the
   positive tone; "hero" rows (the closed-won leaderboard) render in the
   chapter accent; everything else stays a muted neutral. */
const DUMBBELL_ROLE_COLOR = { hero: null, named: "#9aa6b2", gap: SIGNAL_RISK, bet: SIGNAL_POSITIVE };
const DUMBBELL_ROLE_STATES = {
  hero: [
    { r: 8.5, op: 0.92, lineOp: 0.55 },
    { r: 6, op: 0.55, lineOp: 0.35 },
    { r: 6.5, op: 0.6, lineOp: 0.4 }
  ],
  named: [
    { r: 5, op: 0.42, lineOp: 0.26 },
    { r: 5, op: 0.4, lineOp: 0.25 },
    { r: 4.5, op: 0.38, lineOp: 0.24 }
  ],
  gap: [
    { r: 5.5, op: 0.55, lineOp: 0.4 },
    { r: 5.5, op: 0.6, lineOp: 0.45 },
    { r: 9, op: 0.98, lineOp: 0.8 }
  ],
  bet: [
    { r: 5.5, op: 0.5, lineOp: 0.35 },
    { r: 9, op: 0.98, lineOp: 0.8 },
    { r: 6.5, op: 0.55, lineOp: 0.4 }
  ]
};

function mountDumbbell(svg, accent, metrics = {}) {
  const rows = metrics.rows && metrics.rows.length ? metrics.rows : [
    { name: "Paul Burdick", cw: 2.15, op: 0.6, tipCw: "Paul Burdick CW · $2.15M", tipOp: "Paul Burdick OP · $0.6M", tier: "hero" },
    { name: "Lauren Leonard", cw: 1.87, op: 0.9, tipCw: "Lauren Leonard CW · $1.87M", tipOp: "Lauren Leonard OP · $0.9M", tier: "hero" },
    { name: "Mary Love", cw: 0.4, op: 3.58, tipCw: "Mary Love CW · $0.4M", tipOp: "Mary Love OP · $3.58M", tier: "bet" }
  ];
  const maxScale = metrics.maxScale || 3.6;
  const xLeft = 234, xRight = 686;
  const yTop = 62, yBottom = 406;
  const step = rows.length > 1 ? (yBottom - yTop) / (rows.length - 1) : 0;
  const valueToX = (v) => xLeft + (v / maxScale) * (xRight - xLeft);

  // Lightweight "lat/long" reference: a faint shared $ x-axis so each
  // dot's horizontal position reads as a real dollar figure, not just a
  // relative one.
  const axisStep = maxScale > 2 ? 1 : 0.5;
  for (let v = 0; v <= maxScale + 0.01; v += axisStep) {
    const gx = valueToX(v);
    svg.appendChild(svgEl("line", { class: "shape-static", x1: gx, y1: yTop - 14, x2: gx, y2: yBottom + 8, stroke: "#efece4", "stroke-width": 1 }));
    const gl = svgEl("text", { class: "shape-static", x: gx, y: yTop - 20, "text-anchor": "middle", "font-size": 9, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7 });
    gl.textContent = `$${v % 1 === 0 ? v : v.toFixed(1)}M`;
    svg.appendChild(gl);
  }

  // Legend: solid = Closed Won, hollow ring = Open Pipe — the same visual
  // convention used at every row, spelled out once instead of only in
  // tooltip text.
  const legend = svgEl("g", { class: "shape-static axis-legend" });
  legend.appendChild(svgEl("circle", { cx: 244, cy: 40, r: 6, fill: accent, opacity: 0.85 }));
  const legL1 = svgEl("text", { x: 256, y: 43.5, "font-size": 10, "font-weight": 600, fill: "#8b93a3", "font-family": "Inter, sans-serif" });
  legL1.textContent = "Closed Won";
  legend.appendChild(legL1);
  legend.appendChild(svgEl("circle", { cx: 356, cy: 40, r: 6, fill: "#fff", stroke: accent, "stroke-width": 2, opacity: 0.85 }));
  const legL2 = svgEl("text", { x: 368, y: 43.5, "font-size": 10, "font-weight": 600, fill: "#8b93a3", "font-family": "Inter, sans-serif" });
  legL2.textContent = "Open Pipe";
  legend.appendChild(legL2);
  svg.appendChild(legend);

  const elements = rows.map((row, i) => {
    const y = yTop + step * i;
    const tier = row.tier && DUMBBELL_ROLE_STATES[row.tier] ? row.tier : "named";
    const roleColor = DUMBBELL_ROLE_COLOR[tier] || accent;
    const cwX = valueToX(row.cw);
    const opX = valueToX(row.op);
    const nameText = svgEl("text", { class: "shape-static", x: xLeft - 12, y: y + 3.5, "text-anchor": "end", "font-size": 10, "font-weight": tier === "named" ? 600 : 700, fill: tier === "named" ? "#6b7180" : roleColor, "font-family": "Inter, sans-serif", opacity: tier === "named" ? 0.75 : 0.95 });
    nameText.textContent = row.name || "";
    svg.appendChild(nameText);
    const connector = svgEl("line", { class: "shape", x1: cwX, y1: y, x2: opX, y2: y, stroke: roleColor, "stroke-width": 2 });
    const cwDot = padHit(tip(svgEl("circle", { class: "shape", cx: cwX, cy: y, r: 5, fill: roleColor }), row.tipCw), 7);
    const opDot = padHit(tip(svgEl("circle", { class: "shape", cx: opX, cy: y, r: 4.5, fill: "#fff", stroke: roleColor, "stroke-width": 2 }), row.tipOp), 7);
    svg.appendChild(connector);
    svg.appendChild(cwDot);
    svg.appendChild(opDot);
    if (i === 0) markHero(connector);
    return {
      connector, cwDot, opDot, tier, directTier: row.directTier,
      cwX, cwY: y, opX, opY: y,
      labelValue: row.labelValue, labelCaption: row.labelCaption,
      labelPhase: row.labelPhase, labelSeries: row.labelSeries
    };
  });

  // One named row per phase carries a permanently-visible label: the top
  // closed-won specialist (phase 0), the Analytics open-pipe bet (phase 1),
  // and Elizabeth Lawrence's near-zero coverage gap (phase 2) — the exact
  // three numbers the phase headlines call out, each picking up its row's
  // own direct-mode tier and (absent that) its role's sentiment color.
  const primaryLabel = mountPrimaryLabel(svg);
  const labelRows = elements.filter((el) => el.labelValue);

  // One X-out badge per tiered row, pinned to the midpoint between its
  // Closed Won dot and Open Pipe ring — the single point that best reads
  // as "this whole row" rather than favoring one of its two values.
  const rowXMarks = elements.map((el) => (el.directTier ? mountTierXBadge(svg, { r: 6.5 }) : null));

  return function update(phaseIndex) {
    elements.forEach(({ connector, cwDot, opDot, tier, directTier }, i) => {
      const s = DUMBBELL_ROLE_STATES[tier][phaseIndex];
      const roleColor = DUMBBELL_ROLE_COLOR[tier] || accent;
      setAttrs(cwDot, { r: s.r, opacity: s.op, fill: roleColor });
      setAttrs(opDot, { r: s.r * 0.88, opacity: s.op, stroke: roleColor });
      setAttrs(connector, { opacity: s.lineOp, stroke: roleColor, "stroke-width": tier === "named" ? 1.5 : 2.4 });
      if (directTier) {
        applyDirectTier(cwDot, directTier, { opacity: Math.max(s.op, 0.5), strokeWidth: 1.5 });
        applyDirectTier(opDot, directTier, { opacity: Math.max(s.op, 0.5), strokeWidth: 1.5, strokeShape: true });
        applyDirectTier(connector, directTier, { opacity: 0.4, strokeShape: true, strokeWidth: 1.5 });
        const midX = (Number(cwDot.getAttribute("cx")) + Number(opDot.getAttribute("cx"))) / 2;
        rowXMarks[i](midX, Number(cwDot.getAttribute("cy")), directTier);
      }
    });
    const active = labelRows.find((row) => row.labelPhase === phaseIndex) || labelRows[0];
    if (active) {
      const isCw = active.labelSeries !== "op";
      const ax = isCw ? active.cwX : active.opX;
      const ay = isCw ? active.cwY : active.opY;
      const roleColor = DUMBBELL_ROLE_COLOR[active.tier] || null;
      primaryLabel.render({
        x: ax,
        y: ay - 24,
        anchorX: ax,
        anchorY: ay,
        value: active.labelValue,
        caption: active.labelCaption,
        color: active.directTier ? null : roleColor,
        tier: active.directTier
      });
    }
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
  const nodes = nodeData.map((n, i) => ({ x: xs[i] ?? 150 + i * 150, label: n.label, tipText: n.tip, wiped: !!n.wiped, heroValue: n.heroValue, heroCaption: n.heroCaption, tone: n.tone }));
  const line = markHero(svgEl("line", { class: "shape-static", x1: 90, y1: y, x2: 700, y2: y, stroke: "#e6e3dc", "stroke-width": 3 }));
  svg.appendChild(line);

  const dots = nodes.map((n) => {
    const dot = padHit(tip(svgEl("circle", { class: "shape", cx: n.x, cy: y, r: 14, fill: dim, opacity: 0.6 }), n.tipText));
    const tick = svgEl("rect", { class: "shape", x: n.x - 1, y: y + 22, width: 2, height: 0, fill: accent, opacity: 0 });
    svg.appendChild(dot);
    svg.appendChild(tick);
    return { dot, tick };
  });

  // Lightweight "lat/long" reference: node dates/names now stay faintly
  // legible even when not the active phase (was fully hidden, opacity 0,
  // forcing a hover to identify a node at all) — brightening to full
  // opacity only for the active node(s).
  const labels = nodes.map((n) => {
    const t = svgEl("text", { x: n.x, y: y + 46, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: n.wiped ? DIRECT_TIER_COLORS.red : "#565b6b", "font-family": "Inter, sans-serif", opacity: 0.4 });
    t.textContent = n.label;
    svg.appendChild(t);
    return t;
  });

  /* When a chapter's data is fully "wiped" (slack in direct mode — the
     starkest research case, zero Salesforce equivalent for any of the 4
     signals), every node renders hollow/dashed regardless of autoplay
     phase, and a static banner makes the wipe legible at a glance rather
     than only on hover/tap. */
  let wipedBanner = null;
  if (metrics.allWiped) {
    wipedBanner = svgEl("text", { x: 380, y: 56, "text-anchor": "middle", "font-size": 14, "font-weight": 700, fill: DIRECT_TIER_COLORS.red, "font-family": "Inter, sans-serif" });
    wipedBanner.textContent = metrics.wipedBannerText || "No Salesforce equivalent for any of these signals";
    svg.appendChild(wipedBanner);
  }

  const active = [[0], [1], [2, 3]];
  // Phase 0/1 label the single active node; phase 2 activates two nodes
  // (trend + MNW) so the label follows MNW's concrete $2.06M commit
  // figure — the more load-bearing of the pair.
  const labelNodeByPhase = [0, 1, 3];
  const primaryLabel = mountPrimaryLabel(svg);

  // The 4 chips below this chart are numbered 1–4 in this same node
  // order — a matching badge beside each dot makes the chip↔node pairing
  // unambiguous without hovering. Placed to the dot's upper-left (not
  // directly above) and mounted after the primary label so a badge is
  // never hidden if the two ever overlap.
  mountIndexBadges(svg, nodes.map((n) => ({ x: n.x - 20, y: y - 20 })), { tone: accent, r: 8 });
  const nodeXMarks = nodes.map((n) => (n.wiped ? mountTierXBadge(svg, { r: 8 }) : null));

  return function update(phaseIndex) {
    const activeSet = active[phaseIndex];
    dots.forEach((d, i) => {
      const isActive = activeSet.includes(i);
      const node = nodes[i];
      if (node.wiped) {
        setAttrs(d.dot, { r: isActive ? 19 : 11, fill: "none", stroke: DIRECT_TIER_COLORS.red, "stroke-width": 2, "stroke-dasharray": "4 3", opacity: isActive ? 0.6 : 0.32 });
        setAttrs(d.tick, { height: 0, opacity: 0 });
        nodeXMarks[i](node.x, y, "red");
      } else {
        // Signal encoding: an active node's dot picks up its own
        // tone (a genuinely positive post like TMT's +324% Y/Y, or a
        // genuinely cautionary one like the Commit trend sliding from
        // $198M to $112.4M) instead of every node reading as the same
        // neutral accent regardless of whether the underlying post was
        // good or bad news.
        const toneFill = isActive ? toneColor(node.tone, accent) : dim;
        setAttrs(d.tick, { fill: toneColor(node.tone, accent) });
        setAttrs(d.dot, { r: isActive ? 22 : 12, fill: toneFill, stroke: "none", "stroke-dasharray": null, opacity: isActive ? 1 : 0.55 });
        setAttrs(d.tick, { height: isActive ? 16 : 0, opacity: isActive ? 0.8 : 0 });
      }
    });
    labels.forEach((l, i) => setAttrs(l, { opacity: activeSet.includes(i) ? (nodes[i].wiped ? 0.65 : 1) : 0.4 }));

    const heroIdx = labelNodeByPhase[phaseIndex];
    const heroNode = nodes[heroIdx];
    if (heroNode && heroNode.heroValue) {
      primaryLabel.render({
        x: heroNode.x,
        y: y - 22 - 18,
        anchorX: heroNode.x,
        anchorY: y - (heroNode.wiped ? 19 : 22),
        value: heroNode.heroValue,
        caption: heroNode.heroCaption,
        color: heroNode.wiped ? null : toneColor(heroNode.tone, null),
        tier: heroNode.wiped ? "red" : null
      });
    } else {
      primaryLabel.render(null);
    }
  };
}

/* The KPI scorecard's 4 numbers ($7.07M closed, $112.4M Commit, $198M FQ2
   reference, $20.0M Anthropic urgency deal) aren't a time series — they're
   4 anchor figures that all happen to share one unit ($). The old
   "trendLine" drew a decorative wavy curve whose y-position the code's own
   comment admitted was "illustrative, not a real $ scale" — a fittingly
   honest comment, but also a sign the chart type was wrong for what the
   data actually is. A shared numeric axis (sqrt-scaled so the ~28x spread
   from $7M to $198M stays legible, with true tick positions so the
   compression is never misleading) is both a more honest fit and lets the
   same axis carry the scorecard's real central question — the room
   between Closed ACV and the Commit target — as a permanent visual
   bracket instead of only in prose. It also fixes a real bug in the old
   version: phase 2's headline is entirely about the $20.0M Anthropic
   deal, but the old chart kept displaying the $198M FQ2 number for that
   phase (points[2] and points[3] shared identical coordinates, and only
   the tooltip text differed) — the deal the phase is actually about never
   got its own visible number. */
const KPI_TONE_COLORS = { positive: SIGNAL_POSITIVE, risk: SIGNAL_RISK, neutral: "#8b93a3" };

function mountScaleBullet(svg, accent, metrics = {}) {
  const y = 235;
  const xLeft = 100, xRight = 692;
  const scaleMax = metrics.scaleMax || 210;
  const valueToX = (v) => xLeft + (Math.sqrt(Math.max(v, 0)) / Math.sqrt(scaleMax)) * (xRight - xLeft);

  const pts = metrics.points && metrics.points.length ? metrics.points : [
    { value: 7.07, label: "$7.07M", caption: "Day-1 Closed ACV", tone: "positive", tip: "Closed ACV · $7.07M" },
    { value: 112.4, label: "$112.4M", caption: "Day-1 Commit anchor", tone: "neutral", tip: "Day-1 Commit anchor · $112.4M", isTarget: true },
    { value: 198, label: "$198M", caption: "FQ2 close-day reference", tone: "neutral", tip: "FQ2 commit reference · $198M" },
    { value: 20, label: "$20.0M", caption: "Anthropic urgency node — Aug 31 Commit", tone: "risk", tip: "Anthropic urgency node · $20.0M Commit, Aug 31" }
  ];
  const targetIdx = pts.findIndex((p) => p.isTarget);
  const heroIdxByPhase = pts.map((_, i) => i).filter((i) => i !== targetIdx);
  while (heroIdxByPhase.length < 3) heroIdxByPhase.push(heroIdxByPhase[heroIdxByPhase.length - 1] ?? 0);

  const axis = svgEl("line", { class: "shape-static", x1: xLeft - 6, y1: y, x2: xRight + 6, y2: y, stroke: "#e6e3dc", "stroke-width": 3 });
  svg.appendChild(axis);

  // Lightweight "lat/long" reference: a real (sqrt-scaled) $ number line
  // with true tick positions, so the axis is honest about the compression
  // rather than implying a false even spacing.
  [0, 25, 50, 100, 150, 200].forEach((v) => {
    if (v > scaleMax + 1) return;
    const tx = valueToX(v);
    svg.appendChild(svgEl("line", { class: "shape-static", x1: tx, y1: y - 6, x2: tx, y2: y + 6, stroke: "#c9cee0", "stroke-width": 1.4 }));
    const tl = svgEl("text", { class: "shape-static", x: tx, y: y + 22, "text-anchor": "middle", "font-size": 9, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7 });
    tl.textContent = `$${v}M`;
    svg.appendChild(tl);
  });

  // The scorecard's central question — how much room sits between what's
  // already closed and the Commit anchor — is drawn as a permanent
  // bracket rather than only living in prose, so it's the first thing
  // visible on this chart regardless of autoplay phase.
  if (targetIdx >= 0 && pts[0]) {
    const x0 = valueToX(pts[0].value);
    const x1 = valueToX(pts[targetIdx].value);
    svg.appendChild(svgEl("line", { class: "shape-static", x1: x0, y1: y - 46, x2: x1, y2: y - 46, stroke: "#c9cee0", "stroke-width": 2, "stroke-dasharray": "3 4" }));
    [x0, x1].forEach((bx) => svg.appendChild(svgEl("line", { class: "shape-static", x1: bx, y1: y - 52, x2: bx, y2: y - 40, stroke: "#c9cee0", "stroke-width": 2 })));
    const bracketLabel = svgEl("text", { class: "shape-static", x: (x0 + x1) / 2, y: y - 58, "text-anchor": "middle", "font-size": 9.5, "font-weight": 600, fill: "#8b93a3", "font-family": "Inter, sans-serif" });
    bracketLabel.textContent = "room to Day-1 Commit";
    svg.appendChild(bracketLabel);
  }

  // The Commit anchor renders as a permanent target marker (a small flag)
  // rather than one of the 3 phase-cycling hero numbers below — it's the
  // fixed reference every other point on this scorecard is read against,
  // so it stays visible at every phase instead of only its own turn.
  let targetTipNode = null;
  if (targetIdx >= 0) {
    const tpt = pts[targetIdx];
    const tx = valueToX(tpt.value);
    const marker = svgEl("path", { class: "shape", d: `M${tx - 7},${y - 24} L${tx + 7},${y - 24} L${tx},${y - 12} Z`, fill: "#565b6b", opacity: 0.85 });
    targetTipNode = tip(marker, tpt.tip);
    svg.appendChild(targetTipNode);
    if (tpt.directTier) applyDirectTier(targetTipNode, tpt.directTier, { opacity: 0.85 });
    const tName = svgEl("text", { class: "shape-static", x: tx, y: y - 32, "text-anchor": "middle", "font-size": 9.5, "font-weight": 700, fill: tpt.directTier ? DIRECT_TIER_COLORS[tpt.directTier] : "#565b6b", "font-family": "Inter, sans-serif", opacity: 0.85 });
    tName.textContent = "Commit target";
    svg.appendChild(tName);
    // This target flag is static (mounted once, not phase-cycling), so its
    // X-out badge is placed once too rather than in update().
    if (tpt.directTier === "red" || tpt.directTier === "grey") {
      mountTierXBadge(svg, { r: 7 })(tx, y - 30, tpt.directTier);
    }
  }

  // The 3 heroIdxByPhase points (Closed ACV, FQ2 reference, Anthropic
  // urgency) each carry their own sentiment tone — positive for the real
  // achievement, neutral for a historical comparison point, risk for the
  // deal flagged as this scorecard's pressure point — instead of every
  // dot rendering in the same undifferentiated accent regardless of
  // whether the number behind it is good news or a risk to watch.
  //
  // The sqrt scale that keeps $7M and $198M both legible on one axis also
  // means small values compress close together (Closed ACV's $7.07M and
  // the Anthropic $20M urgency node can land within ~70px of each other)
  // — stagger any captions that would otherwise collide onto a second
  // line instead of letting them overlap illegibly.
  const rawDots = heroIdxByPhase.map((i) => {
    const p = pts[i] || {};
    return { i, x: valueToX(p.value || 0), p };
  });
  const byX = [...rawDots].sort((a, b) => a.x - b.x);
  let prevX = -Infinity;
  let row = 0;
  byX.forEach((d) => {
    row = d.x - prevX < 110 ? row + 1 : 0;
    d.capRow = row;
    prevX = d.x;
  });
  const dots = rawDots.map(({ i, x: dx, p, capRow }) => {
    const color = KPI_TONE_COLORS[p.tone] || accent;
    const dot = padHit(tip(svgEl("circle", { class: "shape", cx: dx, cy: y, r: 8, fill: color, opacity: 0.4 }), p.tip));
    svg.appendChild(dot);
    const label = svgEl("text", { class: "shape-static", x: dx, y: y + 22 + capRow * 14, "text-anchor": "middle", "font-size": 9.5, "font-weight": 600, fill: color, "font-family": "Inter, sans-serif", opacity: 0.55 });
    label.textContent = (p.caption || "").split(" — ")[0];
    svg.appendChild(label);
    return { i, x: dx, dot, label, color };
  });

  // The 3 chips below this chart are numbered 1–3, matching Closed ACV →
  // Commit target → FQ2 reference in that order; matching badges remove
  // any doubt about which point each chip figure came from. Mounted after
  // the primary label so a badge is never hidden if the two ever overlap.
  const badgeTargets = [];
  const acvDot = dots.find((d) => d.i === 0);
  if (acvDot) badgeTargets.push({ x: acvDot.x, y, label: 1 });
  if (targetIdx >= 0) badgeTargets.push({ x: valueToX(pts[targetIdx].value), y, label: 2 });
  const fq2Dot = dots.find((d) => d.i === 2);
  if (fq2Dot) badgeTargets.push({ x: fq2Dot.x, y, label: 3 });

  const primaryLabel = mountPrimaryLabel(svg);
  primaryLabel.markAsHero();
  mountIndexBadges(svg, badgeTargets, { tone: accent, r: 8 });
  const dotXMarks = dots.map(() => mountTierXBadge(svg, { r: 6.5 }));

  return function update(phaseIndex) {
    const heroIdx = heroIdxByPhase[phaseIndex] ?? heroIdxByPhase[0];
    dots.forEach((d, i) => {
      const active = d.i === heroIdx;
      setAttrs(d.dot, { r: active ? 16 : 8, opacity: active ? 0.95 : 0.4, fill: d.color });
      setAttrs(d.label, { opacity: active ? 0.95 : 0.55 });
      const p = pts[d.i];
      if (p && p.directTier) applyDirectTier(d.dot, p.directTier, { opacity: active ? 0.85 : 0.45 });
      dotXMarks[i](d.x, y, p && p.directTier);
    });
    const heroPoint = pts[heroIdx] || {};
    const heroDot = dots.find((d) => d.i === heroIdx);
    primaryLabel.render({
      x: 380,
      y: 60,
      anchorX: heroDot ? heroDot.x : 380,
      anchorY: y - 16,
      value: heroPoint.label,
      caption: heroPoint.caption,
      color: heroPoint.directTier ? null : (KPI_TONE_COLORS[heroPoint.tone] || null),
      tier: heroPoint.directTier
    });
  };
}

function mountLadder(svg, accent, metrics = {}) {
  const baseline = 372;
  const xs = [120, 290, 450, 570, 680];
  const dealData = metrics.deals && metrics.deals.length ? metrics.deals : [
    { tip: "Anthropic Headless · $20.0M · Commit", tone: "positive" },
    { tip: "Uber Renewal · $21.1M · Stage 01 / Aug 31", tone: "risk" },
    { tip: "DoorDash · $18.4M · Best Case / Aug 31", tone: "risk" },
    { tip: "Green Dot · $1.6M · Stage 03", tone: "risk" },
    { tip: "NVIDIA · early bet", tone: "risk" }
  ];
  const valueNums = dealData.map((d) => (d.value ? parseFloat(String(d.value).replace(/[^0-9.]/g, "")) || 0 : 0));
  const maxVal = Math.max(...valueNums, 1);
  // The ladder's y-position used to be a hand-placed decorative wander
  // with no relationship to the deals' actual dollar values — now it's a
  // real (if compressed, via sqrt) magnitude scale, so a taller point
  // genuinely means a bigger deal instead of just "a different step in
  // the walk". x-position stays the deliberate narrative order (which
  // deal pair each autoplay phase spotlights), since that sequencing is
  // meaningful and matches the roadmap-style "step through these" framing.
  const scaleH = (v) => 18 + (Math.sqrt(v) / Math.sqrt(maxVal)) * 260;
  const points = dealData.map((d, i) => {
    const valueNum = valueNums[i];
    return {
      x: xs[i] ?? 120 + i * 120,
      y: baseline - scaleH(valueNum),
      tipText: d.tip,
      name: d.name,
      value: d.value,
      valueNum,
      tone: d.tone,
      color: toneColor(d.tone, "#9aa6b2")
    };
  });

  // Lightweight "lat/long" reference: a faint $ y-axis so each step's
  // height reads as a real dollar figure, not just a relative wiggle.
  [1, 5, 10, 20].forEach((v) => {
    if (v > maxVal + 0.5) return;
    const gy = baseline - scaleH(v);
    svg.appendChild(svgEl("line", { class: "shape-static", x1: 70, y1: gy, x2: 712, y2: gy, stroke: "#f0eee7", "stroke-width": 1 }));
    const gl = svgEl("text", { class: "shape-static", x: 62, y: gy + 3.5, "text-anchor": "end", "font-size": 9, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7 });
    gl.textContent = `$${v}M`;
    svg.appendChild(gl);
  });

  const d = `M${points.map((p) => `${p.x},${p.y}`).join(" L")}`;
  const path = markHero(svgEl("path", { class: "shape-static", d, fill: "none", stroke: "#c9cee0", "stroke-width": 3 }));
  svg.appendChild(path);
  points.forEach((p) => {
    const grid = svgEl("line", { class: "shape-static", x1: p.x, y1: 40, x2: p.x, y2: baseline, stroke: "#f0eee7", "stroke-width": 1 });
    svg.insertBefore(grid, path);
  });

  // Signal encoding: Anthropic Headless is already in the Commit category
  // — the one deal in this spotlight that's fundamentally on track — so
  // it renders in the positive tone. The other four are flagged risks
  // (a stage/date misalignment, deals needing progression or a concrete
  // milestone this month) and render in the risk tone, always, not just
  // while their phase is active — so "which of these 5 is actually okay"
  // is legible at a glance instead of requiring 5 tooltip reads.
  const dots = points.map((p) => padHit(tip(svgEl("circle", { class: "shape", cx: p.x, cy: p.y, r: 10, fill: p.color, opacity: 0.45 }), p.tipText)));
  dots.forEach((n) => svg.appendChild(n));

  // Lightweight "lat/long" reference: deal names stay faintly legible at
  // every point (not just the active one), so identifying a dot never
  // requires a hover.
  const nameTexts = points.map((p) => {
    const t = svgEl("text", { class: "shape-static", x: p.x, y: p.y - 20, "text-anchor": "middle", "font-size": 10, "font-weight": 600, fill: p.color, "font-family": "Inter, sans-serif", opacity: 0.55 });
    t.textContent = p.name || "";
    svg.appendChild(t);
    return t;
  });

  const groups = [[0], [1, 2], [3, 4]];
  // Each phase's group can hold 1-2 deals; the label follows whichever one
  // carries the larger dollar figure (Anthropic, then Uber, then NVIDIA).
  const primaryLabel = mountPrimaryLabel(svg);

  return function update(phaseIndex) {
    const activeSet = groups[phaseIndex];
    dots.forEach((n, i) => {
      const isActive = activeSet.includes(i);
      setAttrs(n, { r: isActive ? 18 : 9, fill: points[i].color, opacity: isActive ? 0.95 : 0.45 });
    });
    const top = activeSet.map((i) => points[i]).reduce((a, b) => (b.valueNum > a.valueNum ? b : a));
    const topIdx = points.indexOf(top);
    // The active "top" point's name already appears as the primary
    // label's caption just above it — suppress the static name text
    // there to avoid showing the same name twice in the same spot.
    nameTexts.forEach((t, i) => setAttrs(t, { opacity: i === topIdx ? 0 : activeSet.includes(i) ? 0.95 : 0.45 }));
    primaryLabel.render({
      x: top.x,
      y: Math.max(24, top.y - 42),
      anchorX: top.x,
      anchorY: top.y - 10,
      value: top.value,
      caption: top.name,
      color: top.color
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

  // Lightweight "lat/long" reference: Low/Med/High tick labels at each
  // gridline band, so a dot's severity/likelihood reads directly off its
  // position instead of only through the tooltip text.
  ["Low", "Med", "High"].forEach((word, i) => {
    svg.appendChild(svgEl("text", {
      class: "shape-static", x: x0 - 10, y: y0 + h - (h / 3) * i - (h / 6), "text-anchor": "end",
      "font-size": 9, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7
    })).textContent = word;
  });
  ["Low", "Med", "High"].forEach((word, i) => {
    svg.appendChild(svgEl("text", {
      class: "shape-static", x: x0 + (w / 3) * i + (w / 6), y: y0 + h + 16, "text-anchor": "middle",
      "font-size": 9, fill: "#9aa6b2", "font-family": "Inter, sans-serif", "font-weight": 600, opacity: 0.7
    })).textContent = word;
  });

  const defaultPositions = [[190, 120], [310, 108], [420, 132]];
  const riskData = metrics.risks && metrics.risks.length ? metrics.risks : [
    { tip: "High: ENTR recovery dependency", severity: "high", pos: defaultPositions[0], emphasis: [1, 1, 0] },
    { tip: "High: August commit concentration", severity: "high", pos: defaultPositions[1], emphasis: [1, 1, 1] },
    { tip: "High: Uber stage/date misalignment", severity: "high", pos: defaultPositions[2], emphasis: [1, 1, 1] }
  ];
  // Every item on this register is, by definition, a risk — so instead of
  // tinting dots in the chapter's own accent (which reads as brand color,
  // not sentiment), high/medium severity map onto the app-wide risk tone
  // at two intensities. That keeps "this is a risk" legible independent
  // of which chapter you're in, consistent with the sentiment coloring
  // used elsewhere (bubbles, lollipop, timeline, dumbbell, ladder).
  const severityTint = { high: SIGNAL_RISK, medium: tintHex(SIGNAL_RISK, "99") };
  const items = riskData.map((r, i) => ({
    tipText: r.tip,
    pos: Array.isArray(r.pos) ? r.pos : defaultPositions[i] ?? [380, 200],
    emphasis: r.emphasis && r.emphasis.length === 3 ? r.emphasis : [i < 3 ? 1 : 0, 1, i < 3 ? 1 : 0],
    fill: severityTint[r.severity] || accent,
    directTier: r.directTier,
    labelValue: r.labelValue,
    labelCaption: r.labelCaption
  }));
  const dots = items.map((item) => padHit(tip(svgEl("circle", { class: "shape", cx: item.pos[0], cy: item.pos[1], r: 12, fill: item.fill, opacity: 0.4 }), item.tipText)));
  const halos = items.map((item) => svgEl("circle", { class: "shape", cx: item.pos[0], cy: item.pos[1], r: 0, fill: "none", stroke: item.fill, "stroke-width": 2, opacity: 0 }));
  halos.forEach((n) => svg.appendChild(n));
  dots.forEach((n) => svg.appendChild(n));
  const alwaysOnIdx = items.findIndex((item) => item.emphasis.every(Boolean));
  if (halos[alwaysOnIdx] != null) markHero(halos[alwaysOnIdx]);
  else if (halos[0]) markHero(halos[0]);

  // The register's single standout risk — the one item emphasized in
  // every phase (August's commit concentration, by design) — carries a
  // permanent label; severity doesn't change scene to scene, so neither
  // does this annotation.
  const topRiskIdx = items.findIndex((item) => item.labelValue) >= 0
    ? items.findIndex((item) => item.labelValue)
    : alwaysOnIdx;
  const primaryLabel = mountPrimaryLabel(svg);
  const itemXMarks = items.map((item) => (item.directTier ? mountTierXBadge(svg, { r: 7 }) : null));

  return function update(phaseIndex) {
    items.forEach((item, i) => {
      const on = Boolean(item.emphasis[phaseIndex]);
      setAttrs(dots[i], { r: on ? 24 : 12, opacity: on ? 0.85 : 0.3, fill: item.fill, stroke: "none", "stroke-dasharray": null });
      setAttrs(halos[i], { r: on ? 32 : 0, opacity: on ? 0.5 : 0, stroke: item.fill });
      if (item.directTier) {
        applyDirectTier(dots[i], item.directTier, { opacity: on ? 0.85 : 0.35 });
        setAttrs(halos[i], { stroke: DIRECT_TIER_COLORS[item.directTier] });
        itemXMarks[i](item.pos[0], item.pos[1], item.directTier);
      }
    });
    const topRisk = items[topRiskIdx];
    if (topRisk && topRisk.labelValue) {
      primaryLabel.render({
        x: topRisk.pos[0],
        y: Math.max(24, topRisk.pos[1] - 40),
        anchorX: topRisk.pos[0],
        anchorY: topRisk.pos[1],
        value: topRisk.labelValue,
        caption: topRisk.labelCaption,
        tier: topRisk.directTier
      });
    }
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
  const sats = sourceData.map((s, i) => ({ x: coords[i]?.[0] ?? 190, y: coords[i]?.[1] ?? 120, tipText: s.tip, label: s.label, directTier: s.directTier }));
  const spokes = sats.map((s) => svgEl("line", { class: "shape", x1: hub.x, y1: hub.y, x2: s.x, y2: s.y, stroke: s.directTier ? DIRECT_TIER_COLORS[s.directTier] : accent, "stroke-width": 2, "stroke-dasharray": s.directTier === "grey" ? "3 4" : null, opacity: s.directTier ? 0.45 : 0.25 }));
  spokes.forEach((n) => svg.appendChild(n));
  const satDots = sats.map((s) => padHit(tip(svgEl("circle", { class: "shape", cx: s.x, cy: s.y, r: 42, fill: accent, opacity: 0.55 }), s.tipText)));
  satDots.forEach((n) => svg.appendChild(n));

  // Lightweight "lat/long" reference: each satellite's name is always
  // visible beside it, rather than only surfacing on hover.
  sats.forEach((s) => {
    if (!s.label) return;
    const above = s.y < hub.y;
    const t = svgEl("text", {
      class: "shape-static", x: s.x, y: s.y + (above ? -54 : 58), "text-anchor": "middle",
      "font-size": 10.5, "font-weight": 700, fill: s.directTier ? DIRECT_TIER_COLORS[s.directTier] : "#565b6b",
      "font-family": "Inter, sans-serif", opacity: 0.85
    });
    t.textContent = s.label;
    svg.appendChild(t);
  });
  // Signal encoding: 4 independent sources landing on the same read
  // (Slack/ENTR as the standout performer) is itself good news — more
  // corroboration, more confidence — so the hub's halo carries the
  // positive tone instead of a sentiment-neutral copy of the chapter
  // accent. The one real caution here (Integration's $423M coverage gap)
  // stays on its own separate flag node/color below, so the hub reads as
  // "convergence = confidence" and the flag reads as "except for this."
  const hubHalo = markHero(svgEl("circle", { class: "shape", cx: hub.x, cy: hub.y, r: 62, fill: "none", stroke: SIGNAL_POSITIVE, "stroke-width": 1.5, opacity: 0.4 }));
  svg.appendChild(hubHalo);
  const hubDot = tip(svgEl("circle", { class: "shape", cx: hub.x, cy: hub.y, r: 56, fill: accent, opacity: 0.85 }), "Cross-dashboard alignment core — 4 independent sources converge on the same read");
  svg.appendChild(hubDot);
  const hubCaption = svgEl("text", { class: "shape-static", x: hub.x, y: hub.y + 96, "text-anchor": "middle", "font-size": 10, "font-weight": 700, fill: SIGNAL_POSITIVE, "font-family": "Inter, sans-serif", opacity: 0.85 });
  hubCaption.textContent = "4 sources agree — high confidence";
  svg.appendChild(hubCaption);

  const warn = "#b5432b";
  const flagIsGreyedOut = metrics.flag && metrics.flag.directTier === "grey";
  let flagNode = null;
  let primaryLabel = null;
  if (metrics.flag) {
    const fx = 380, fy = 68;
    const flagColor = flagIsGreyedOut ? DIRECT_TIER_COLORS.grey : warn;
    const flagSpoke = svgEl("line", { class: "shape", x1: hub.x, y1: hub.y, x2: fx, y2: fy, stroke: flagColor, "stroke-width": 2, "stroke-dasharray": "3 5", opacity: flagIsGreyedOut ? 0.25 : 0.5 });
    svg.appendChild(flagSpoke);
    flagNode = padHit(tip(svgEl("circle", { class: "shape", cx: fx, cy: fy, r: flagIsGreyedOut ? 16 : 24, fill: flagIsGreyedOut ? "none" : flagColor, opacity: flagIsGreyedOut ? 0.35 : 0.8, stroke: flagColor, "stroke-width": 2, "stroke-dasharray": "4 3" }), metrics.flag.tip));
    if (metrics.flag.directTier) flagNode.setAttribute("data-direct-tier", metrics.flag.directTier);
    svg.appendChild(flagNode);
    // The coverage-gap dollar figure — synthesis's core finding — is
    // permanently visible above the hub regardless of phase, carrying the
    // same grey "requires reconstruction" tier already used for the flag
    // node itself in direct mode.
    primaryLabel = mountPrimaryLabel(svg);
    primaryLabel.render({
      x: fx,
      y: fy - 42,
      anchorX: fx,
      anchorY: fy,
      value: metrics.flag.value || metrics.flag.label || "Coverage gap",
      caption: flagIsGreyedOut ? "Coverage gap — invisible" : metrics.flag.label || "Coverage gap",
      tier: metrics.flag.directTier
    });
    // The flag node is static (mounted once), so its X-out badge is placed
    // once here too rather than in update().
    if (metrics.flag.directTier === "red" || metrics.flag.directTier === "grey") {
      mountTierXBadge(svg, { r: 8 })(fx, fy, metrics.flag.directTier);
    }
  }

  const states = [
    { hubR: 56, satR: [42, 42, 42, 42], spokeOp: 0.25 },
    { hubR: 50, satR: [50, 34, 50, 34], spokeOp: 0.4 },
    { hubR: 70, satR: [30, 30, 30, 30], spokeOp: 0.65 }
  ];
  // One X-out badge per tiered satellite — position is fixed across
  // phases (only radius/opacity cycle), so a single static placement
  // right after mount keeps update() from having to re-place it every
  // phase.
  sats.forEach((s) => {
    if (s.directTier === "red" || s.directTier === "grey") {
      mountTierXBadge(svg, { r: 8 })(s.x, s.y, s.directTier);
    }
  });

  return function update(phaseIndex) {
    const s = states[phaseIndex];
    setAttrs(hubDot, { r: s.hubR });
    satDots.forEach((n, i) => {
      setAttrs(n, { r: s.satR[i] ?? 34, fill: accent, stroke: "none", "stroke-dasharray": null, opacity: 0.55 });
      if (sats[i].directTier) applyDirectTier(n, sats[i].directTier, { opacity: 0.55 });
    });
    spokes.forEach((n, i) => setAttrs(n, { opacity: sats[i].directTier ? 0.45 : s.spokeOp }));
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
  const steps = stepData.map((s, i) => ({ x: xs[i] ?? 110 + i * 110, tipText: s.tip, directTier: s.directTier }));
  const track = svgEl("rect", { class: "shape-static", x: 90, y: y - 3, width: 610, height: 6, rx: 3, fill: "#e6e3dc" });
  svg.appendChild(track);
  const fill = markHero(svgEl("rect", { class: "shape", x: 90, y: y - 3, width: 0, height: 6, rx: 3, fill: accent, opacity: 0.9 }));
  svg.appendChild(fill);

  const dots = steps.map((s) => padHit(tip(svgEl("circle", { class: "shape", cx: s.x, cy: y, r: 12, fill: dim, opacity: 0.6 }), s.tipText)));
  dots.forEach((n) => svg.appendChild(n));

  const widths = [220, 440, 610];
  const groups = [[0, 1], [2, 3], [4, 5]];
  // The chip row below the chart already carries the exact dollar figure
  // at stake for each phase's step pair — reused here, in-canvas, above
  // the currently-active pair of steps, worst-tier-first if either step
  // in the pair has been flagged in direct mode.
  const TIER_RANK = { red: 3, grey: 2, yellow: 1 };
  const chipData = metrics.chips && metrics.chips.length ? metrics.chips : [];
  const primaryLabel = mountPrimaryLabel(svg);

  // Lightweight "lat/long" reference + chip tether: permanent step
  // numbers on every dot, matching the "Steps 1–2 / 3–4 / 5–6 at stake"
  // phrasing already used by the chips below this chart. Placed below
  // the track (not above) and mounted after the primary label, so a
  // badge is never hidden if the two ever overlap.
  mountIndexBadges(svg, steps.map((s) => ({ x: s.x, y: y + 34 })), { tone: accent, r: 8 });
  const stepXMarks = steps.map((s) => (s.directTier ? mountTierXBadge(svg, { r: 7 }) : null));

  return function update(phaseIndex) {
    setAttrs(fill, { width: widths[phaseIndex] });
    const activeSet = groups[phaseIndex];
    dots.forEach((n, i) => {
      const isActive = activeSet.includes(i);
      const isDone = i < activeSet[0];
      setAttrs(n, { r: isActive ? 16 : 10, fill: isActive || isDone ? accent : dim, stroke: "none", "stroke-dasharray": null, opacity: isActive ? 1 : isDone ? 0.7 : 0.4 });
      if (steps[i].directTier) {
        applyDirectTier(n, steps[i].directTier, { opacity: isActive ? 0.85 : 0.5 });
        stepXMarks[i](steps[i].x, y, steps[i].directTier);
      }
    });
    const chip = chipData[phaseIndex];
    if (chip) {
      const worstTier = activeSet
        .map((i) => steps[i].directTier)
        .filter(Boolean)
        .sort((a, b) => (TIER_RANK[b] || 0) - (TIER_RANK[a] || 0))[0];
      const midX = (xs[activeSet[0]] + xs[activeSet[activeSet.length - 1]]) / 2;
      primaryLabel.render({
        x: midX,
        y: y - 42,
        anchorX: midX,
        anchorY: y,
        value: chip.value,
        caption: chip.label,
        tier: worstTier
      });
    }
  };
}

/* -------------------------- Data source selection ------------------------ */
/* "demo" -> data/brief.json (default, always present). "real" ->
   data/live.json (agent-written once a live Tableau MCP pass has run; not
   present yet — see loadBrief()'s fallback). Resolved once at boot from
   the ?data= URL param (kept working as a direct-link shortcut, in sync
   with the topbar toggle below) or a prior session's toggle choice, so a
   plain refresh doesn't silently reset a deliberate selection. */
const DATA_SOURCE_STORAGE_KEY = "tableauBrief.dataSource";

function getInitialDataSource() {
  const params = new URLSearchParams(window.location.search);
  const urlValue = params.get("data");
  if (urlValue === "live") return "real";
  if (urlValue === "demo") return "demo";
  try {
    const stored = sessionStorage.getItem(DATA_SOURCE_STORAGE_KEY);
    if (stored === "real" || stored === "demo") return stored;
  } catch (err) {
    /* sessionStorage unavailable (e.g. private browsing) — default below */
  }
  return "demo";
}

/* ------------------------------- App state ------------------------------- */

const state = {
  mode: "trusted",
  chapters: [],
  activeId: null,
  // Chapter ids that have already flipped into direct-mode content. Reset
  // whenever the master toggle returns to trusted, so re-entering direct
  // mode always rebuilds progressively from whichever chapter is active
  // again, rather than remembering last time's progress.
  revealedIds: new Set(),
  dataSource: getInitialDataSource()
};

const storyRoot = document.getElementById("story");
const dotsRoot = document.getElementById("progress-dots");
const tooltip = document.getElementById("chart-tooltip");
const modeBadge = document.getElementById("mode-badge");
const toggleBtn = document.getElementById("toggle-mode-btn");
const dataToggleDemoBtn = document.getElementById("data-toggle-demo");
const dataToggleRealBtn = document.getElementById("data-toggle-real");
const dataFallbackBanner = document.getElementById("data-fallback-banner");
const dataFallbackBannerDismiss = document.getElementById("data-fallback-banner-dismiss");
const topbarNameEl = document.getElementById("topbar-name");
const subjectNameEl = document.getElementById("subject-name");
const subjectTitleEl = document.getElementById("subject-title");
const subjectInitialsEl = document.getElementById("subject-initials");

const infoPanel = document.createElement("div");
infoPanel.className = "info-panel";
document.body.appendChild(infoPanel);

const ENTRANCE_VARIANTS = ["pan-left", "pan-right", "rise"];
const EASE_VARIANTS = [
  "cubic-bezier(0.65, 0, 0.35, 1)",
  "cubic-bezier(0.16, 1, 0.3, 1)",
  "cubic-bezier(0.22, 0.61, 0.36, 1)"
];

/* Chips come in two flavors, and now look visibly different so neither
   reads as an ambiguous floating callout:
   - Tethered chips (chip.marker set) name a value that's also plotted as
     a matching numbered badge on the chart itself (see mountIndexBadges)
     — a small numbered marker in front of the chip label pairs them up.
   - Off-chart chips (chip.offChart) are real supplementary figures that
     simply aren't part of what's drawn above (a different aggregation,
     a different chart's figure, etc.) — dashed/muted styling plus a
     small "↗" cue makes that explicit instead of leaving it to guesswork. */
function buildChipEl(c) {
  const chip = document.createElement("span");
  const classes = ["chip"];
  if (c.directTier) classes.push(`tier-${c.directTier}`);
  if (c.offChart) classes.push("chip-offchart");
  chip.className = classes.join(" ");
  if (c.tip) chip.setAttribute("data-tip", c.tip);
  // Hard X-out badge: only for tiers that mean "not available" / "wrong"
  // / "requires manual reconstruction" (red/grey) — never for yellow
  // ("workable, just ungoverned"), which keeps only its tinted border.
  if (c.directTier === "red" || c.directTier === "grey") {
    const xBadge = document.createElement("span");
    xBadge.className = "chip-x-badge";
    xBadge.textContent = "✕";
    xBadge.setAttribute("aria-hidden", "true");
    chip.appendChild(xBadge);
  }
  const label = document.createElement("span");
  label.className = "chip-label";
  if (c.marker != null) {
    const marker = document.createElement("span");
    marker.className = "chip-marker";
    marker.textContent = c.marker;
    label.appendChild(marker);
  }
  label.appendChild(document.createTextNode(c.label));
  const value = document.createElement("span");
  value.className = "chip-value";
  value.textContent = c.value;
  chip.appendChild(label);
  chip.appendChild(value);
  // Optional secondary line — for chips whose real content is two
  // distinct facts (a dollar figure plus the deal/name it belongs to,
  // or two combined numbers) rather than one, so that combination
  // renders as a clearly separated sub-line instead of one crammed
  // "$25.0M · DoorDash + Green Dot"-style string with no room to wrap
  // cleanly at narrow widths.
  if (c.detail) {
    const detail = document.createElement("span");
    detail.className = "chip-detail";
    detail.textContent = c.detail;
    chip.appendChild(detail);
  }
  return chip;
}

/* Chip-row density control — a chapter that has grown to 4+ supplementary
   rows (e.g. Q1's 6-way CMRCL breakdown, Q4's 7 book-wide roll-ups, the
   KPI scorecard's 8 "related figures from elsewhere" chips) no longer
   dumps all of them on-canvas: only the chips that are load-bearing for
   reading the chart stay always-visible, everything else collapses behind
   a compact "+N more" toggle so a first glance never requires scrolling
   past a wall of chip rows to reach the narrative text. "Load-bearing"
   here means: tied to a numbered badge drawn on the chart itself (marker
   != null — hiding those would break the chip↔shape correspondence the
   numbered-badge system depends on), or, for chip sets with no markers at
   all, simply the first couple of entries (chip arrays are authored
   largest/most-important first, e.g. Q1's CMRCL rows are already sorted
   descending by value). */
function splitChipsForDensity(chips) {
  const hasMarker = chips.some((c) => c.marker != null && c.marker !== "");
  if (hasMarker) {
    return {
      visible: chips.filter((c) => c.marker != null && c.marker !== ""),
      hidden: chips.filter((c) => !(c.marker != null && c.marker !== ""))
    };
  }
  if (chips.length > 4) {
    return { visible: chips.slice(0, 2), hidden: chips.slice(2) };
  }
  return { visible: chips, hidden: [] };
}

function renderChips(chips, note) {
  const row = document.createElement("div");
  row.className = "chart-chips";
  if (note) {
    const noteEl = document.createElement("div");
    noteEl.className = "chart-chips-note";
    noteEl.textContent = note;
    row.appendChild(noteEl);
  }
  const list = document.createElement("div");
  list.className = "chart-chips-list";

  const { visible, hidden } = splitChipsForDensity(chips);
  visible.forEach((c) => list.appendChild(buildChipEl(c)));

  if (hidden.length) {
    let expanded = false;
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "chip chip-more";
    moreBtn.textContent = `+${hidden.length} more`;
    moreBtn.addEventListener("click", () => {
      expanded = !expanded;
      if (expanded) {
        hidden.forEach((c) => {
          const el = buildChipEl(c);
          el.classList.add("chip-extra");
          list.insertBefore(el, moreBtn);
        });
        moreBtn.textContent = "Show less";
      } else {
        list.querySelectorAll(".chip-extra").forEach((el) => el.remove());
        moreBtn.textContent = `+${hidden.length} more`;
      }
    });
    list.appendChild(moreBtn);
  }

  row.appendChild(list);
  return row;
}

/* In-place paragraph strikethrough — the load-bearing-claim-level sibling
   to the 5-row breakdown card below. A chapter's directMode.strikes (keyed
   by phase index) and directMode.actionStrikes each list the exact
   substring(s) of that phase's already-rendered body/action HTML that the
   missing Knowledge Layer invalidates, plus which trust tier colors the
   strike. Applied as a plain string replace over the authored HTML (body
   text is first-party/authored, same trust boundary as the <strong>/<ul>
   markup it already contains) so a struck phrase can land partly or fully
   inside an existing <strong> span without any parsing. Deliberately not
   "strike every red/grey fact" — chapters name only the 1-2 phrases per
   phase that carry the specific invalidated number/claim, so a paragraph
   never turns into a wall of struck-through text. */
function applyStrikes(html, strikes) {
  if (!html || !strikes || !strikes.length) return html;
  let out = html;
  strikes.forEach((entry) => {
    const text = typeof entry === "string" ? entry : entry.text;
    const tier = typeof entry === "string" ? null : entry.tier;
    if (!text || !out.includes(text)) return;
    const cls = tier ? ` class="strike-${tier}"` : "";
    out = out.replace(text, `<s${cls}>${text}</s>`);
  });
  return out;
}

/* Direct-only breakdown card — the second half of the "See it without
   Tableau's Knowledge Layer" mode. Every chapter's directMode.breakdown
   carries the same 5-part shape (what's missing, the concrete effect on
   this brief, which thesis theme the gap traces back to, the bad decision
   risk, and the trust cost of surfacing a wrong number confidently) so the
   degraded-mode read is consistently structured chapter to chapter, not a
   one-off paragraph. Kept as short labeled rows (fragments, not prose) —
   same "label above short value" idea as the chip system — so it stays
   legible at 360px without wrapping into a wall of text. Rebuilt on every
   renderChapterMode() call (see chipsContainer for the same pattern), so
   toggling modes repeatedly never leaves stale rows behind. */
const BREAKDOWN_ROWS = [
  { key: "missing", label: "Missing", rowClass: "db-missing" },
  { key: "effect", label: "Effect here", rowClass: "db-effect" },
  { key: "thesis", label: null, rowClass: "db-thesis" },
  { key: "risk", label: "Risk", rowClass: "db-risk" },
  { key: "trustCost", label: "Trust cost", rowClass: "db-trust" }
];

function renderDirectBreakdown(breakdown) {
  const card = document.createElement("div");
  card.className = "direct-breakdown-card";
  const heading = document.createElement("p");
  heading.className = "db-heading";
  heading.textContent = "Without Tableau's Knowledge Layer";
  card.appendChild(heading);

  BREAKDOWN_ROWS.forEach(({ key, label, rowClass }) => {
    const text = breakdown[key];
    if (!text) return;
    const row = document.createElement("div");
    row.className = `db-row ${rowClass}`;
    const tag = document.createElement("span");
    tag.className = "db-tag";
    tag.textContent = key === "thesis" ? breakdown.thesisTag || "Thesis" : label;
    const value = document.createElement("span");
    value.className = "db-text";
    value.textContent = text;
    row.appendChild(tag);
    row.appendChild(value);
    card.appendChild(row);
  });

  return card;
}

/* Chapter-level trust signal — the "trust signal on every row" ask.
   Trusted mode always reads green (governed regardless of underlying
   source, since even Org62 direct reads made through the trusted Tableau
   MCP path are hierarchy-scoped and lineage-tracked). Direct mode shows
   the tier a chapter's directMode data was assigned, grounded in the
   research doc. Consolidated onto the chart's info-trigger icon (a
   data-tier attribute drives its ring/corner-dot color in CSS) rather than
   a separate badge pill — the full text is still available in full via
   that same icon's existing hover/tap info panel (see bindInfoTrigger),
   so no signal is lost, it's just not permanently occupying its own row. */
function updateTrustIndicator(entry) {
  const dm = entry.chapter.directMode;
  const trigger = entry.infoTrigger;
  if (!isChapterDirect(entry.chapter) || !dm) {
    trigger.dataset.tier = "green";
    trigger.setAttribute("aria-label", "Data quality info — live, governed, sourced");
  } else {
    trigger.dataset.tier = dm.tier || "yellow";
    trigger.setAttribute("aria-label", `Data quality info — ${dm.badgeDirect || "ungoverned in direct-only mode"}`);
  }
}

function buildChapters(chapters) {
  storyRoot.innerHTML = "";
  dotsRoot.innerHTML = "";
  state.chapters = [];

  chapters.forEach((chapter, index) => {
    const section = document.createElement("section");
    section.className = `chapter ${ENTRANCE_VARIANTS[index % ENTRANCE_VARIANTS.length]}`;
    section.id = `chapter-${chapter.id}`;
    section.style.setProperty("--chapter-accent", chapter.accent);
    section.style.setProperty("--ease", EASE_VARIANTS[index % EASE_VARIANTS.length]);

    const stage = document.createElement("div");
    stage.className = "chapter-stage";

    const backdrop = document.createElement("div");
    backdrop.className = "chapter-backdrop";
    stage.appendChild(backdrop);

    const frame = document.createElement("div");
    frame.className = "chapter-frame";

    const kickerRow = document.createElement("div");
    kickerRow.className = "chapter-kicker-row";
    const indexEl = document.createElement("span");
    indexEl.className = "chapter-index";
    indexEl.textContent = String(index + 1).padStart(2, "0");
    const kickerEl = document.createElement("span");
    kickerEl.className = "chapter-kicker";
    kickerEl.textContent = chapter.kicker;
    kickerRow.appendChild(indexEl);
    kickerRow.appendChild(kickerEl);
    // The chapter's live/governed trust signal is no longer its own kicker
    // pill — it's consolidated onto the chart's info-trigger icon instead
    // (see updateTrustIndicator + bindInfoTrigger below), so it stops
    // eating a second line of chrome while staying glanceable via the
    // icon's ring/corner-dot color and fully explained in its tooltip.

    const title = document.createElement("h2");
    title.className = "chapter-title";
    title.textContent = chapter.title;

    const columns = document.createElement("div");
    columns.className = "chapter-columns";

    const chartCol = document.createElement("div");
    chartCol.className = "chart-col";

    const caption = document.createElement("div");
    caption.className = "chart-caption";
    chartCol.appendChild(caption);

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
      <div class="paragraph-shell">
        <p class="detail-paragraph"></p>
      </div>
      <button class="read-more-btn" type="button" hidden>Read more <span aria-hidden="true">↓</span></button>
      <div class="direct-breakdown"></div>
      <div class="detail-meta"><div class="phase-track"><div class="phase-fill"></div></div></div>
    `;

    columns.appendChild(chartCol);
    columns.appendChild(detailCol);

    frame.appendChild(kickerRow);
    frame.appendChild(title);
    frame.appendChild(columns);
    stage.appendChild(frame);
    section.appendChild(stage);
    storyRoot.appendChild(section);

    bindInfoTrigger(infoTrigger, chapter);

    const dot = document.createElement("div");
    dot.className = "pdot";
    dot.style.setProperty("--dot-accent", chapter.accent);
    dot.innerHTML = `<span class="pdot-label">${chapter.kicker}</span>`;
    dot.addEventListener("click", () => {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    dotsRoot.appendChild(dot);

    const entry = {
      chapter,
      index,
      section,
      stage,
      backdrop,
      infoTrigger,
      svg,
      chartCol,
      captionEl: caption,
      chipsContainer: null,
      detailBriefEl: detailCol.querySelector(".detail-brief"),
      paragraphShellEl: detailCol.querySelector(".paragraph-shell"),
      paragraphEl: detailCol.querySelector(".detail-paragraph"),
      readMoreBtn: detailCol.querySelector(".read-more-btn"),
      breakdownEl: detailCol.querySelector(".direct-breakdown"),
      fillEl: detailCol.querySelector(".phase-fill"),
      dot,
      update: null,
      phase: 0,
      breathing: false,
      hasEntered: false,
      ratio: 0,
      expanded: false
    };
    // Read-more affordance for the merged lede/narrative/action paragraph
    // (see setupReadMore) — bound once here rather than inside
    // renderChapterMode, since that function reruns on every mode toggle
    // and would otherwise stack duplicate listeners on the same button.
    entry.readMoreBtn.addEventListener("click", () => {
      entry.expanded = !entry.expanded;
      entry.paragraphShellEl.classList.toggle("clamped", !entry.expanded);
      entry.readMoreBtn.innerHTML = entry.expanded
        ? 'Show less <span aria-hidden="true">↑</span>'
        : 'Read more <span aria-hidden="true">↓</span>';
    });
    state.chapters.push(entry);
    renderChapterMode(entry);
  });
}

/* Renders (or re-renders) everything mode-dependent for one chapter: the
   chart (fully remounted from merged trusted/direct metrics, so shapes,
   labels, and tooltip text are genuinely content-reactive rather than a
   CSS filter), the supplementary chips, the headline/paragraph copy, the
   direct-mode note, and the per-chapter trust badge. Called once at build
   time (trusted mode) and again for every chapter whenever setMode() runs. */
/* Progressive-disclosure clamp for the merged lede/narrative/action
   paragraph (see renderChapterMode). Most chapters' merged text fits
   comfortably without a clamp — those never show the affordance at all.
   Only a chapter whose combined lede + phase prose + action genuinely
   overflows a ~one-screen-friendly height gets the fade + "Read more"
   toggle, so length control is automatic/content-driven rather than a
   fixed rule applied uniformly regardless of how much a chapter actually
   has to say. Re-run on every renderChapterMode call (mode toggle changes
   the lede/body text length), always resetting to collapsed first. */
function setupReadMore(entry) {
  entry.expanded = false;
  entry.readMoreBtn.hidden = true;
  entry.readMoreBtn.innerHTML = 'Read more <span aria-hidden="true">↓</span>';
  entry.paragraphShellEl.classList.remove("clamped");
  requestAnimationFrame(() => {
    entry.paragraphShellEl.classList.add("clamped");
    const full = entry.paragraphEl.scrollHeight;
    const visible = entry.paragraphShellEl.clientHeight;
    if (full > visible + 4) {
      entry.readMoreBtn.hidden = false;
    } else {
      entry.paragraphShellEl.classList.remove("clamped");
    }
  });
}

function renderChapterMode(entry) {
  const chapter = entry.chapter;
  const chapterMode = isChapterDirect(chapter) ? "direct" : "trusted";
  const eff = buildEffectiveChapter(chapter, chapterMode);
  const renderAccent = resolveRenderAccent(chapter, chapterMode);
  entry.section.style.setProperty("--chapter-accent", renderAccent);
  entry.section.classList.toggle("chapter-direct", chapterMode === "direct");

  entry.svg.innerHTML = "";
  const renderChart = CHART_RENDERERS[chapter.chartType];
  entry.update = renderChart(entry.svg, renderAccent, eff.metrics || {});
  entry.update(entry.phase);
  if (!entry.hasEntered) {
    Array.from(entry.svg.querySelectorAll(".shape, .shape-static")).forEach((el, i) => {
      el.style.transitionDelay = `${Math.min(i * 45, 480)}ms`;
    });
  }
  if (entry.breathing) {
    entry.svg.querySelectorAll(".chart-hero").forEach((el) => el.classList.add("breathing"));
  }
  bindTooltips(entry.svg);

  if (entry.chipsContainer) {
    entry.chipsContainer.remove();
    entry.chipsContainer = null;
  }
  if (eff.metrics && Array.isArray(eff.metrics.chips) && eff.metrics.chips.length) {
    entry.chipsContainer = renderChips(eff.metrics.chips, eff.metrics.chipsNote);
    entry.chartCol.appendChild(entry.chipsContainer);
    bindTooltips(entry.chipsContainer);
  }

  // Chart caption — states what's plotted plus its real aggregate value
  // ("Top 15 deals, $142.1M combined"), right above the chart itself, so
  // the headline number never requires "flying over" to the right-hand
  // column to be understood.
  entry.captionEl.textContent = chapter.chartCaption || "";

  const dm = chapter.directMode;

  entry.detailBriefEl.innerHTML = eff.phases[0].headline;
  entry.paragraphEl.innerHTML = "";

  // One flowing text block instead of three separate bordered chrome
  // pieces (a boxed "In short" standfirst above, the phase prose, and a
  // boxed "Suggested action" card below). The lede and the action are now
  // typographic roles inside the SAME paragraph — bold/ink for the lede,
  // plain for the narrative, italic+accent+arrow for the action — so the
  // section reads as one cohesive piece of prose with internal hierarchy,
  // not three disconnected UI cards competing for attention and vertical
  // space. Trusted mode uses the chapter's authored standfirst as the
  // lede; direct mode reuses the same dm.note already written for the
  // info-panel rather than inventing a third near-duplicate summary.
  const leadText = chapterMode === "direct" && dm && dm.note ? dm.note : chapter.standfirst || "";
  if (leadText) {
    const lede = document.createElement("span");
    lede.className = "lede-inline";
    lede.textContent = `${leadText} `;
    entry.paragraphEl.appendChild(lede);
  }

  // Body text is authored as first-party HTML (see data/brief.json): a
  // <strong> around the single most load-bearing number/claim per phase,
  // and occasionally a small <ul class="detail-list"> in place of a
  // comma-heavy sentence when a phase is really 3+ parallel facts. Using
  // innerHTML (not textContent) is what makes both possible; content is
  // first-party/authored, so sanitization isn't a concern here.
  const strikes = chapterMode === "direct" && dm ? dm.strikes : null;
  eff.phases.forEach((phase, i) => {
    const seg = document.createElement("span");
    seg.className = "seg";
    if (/<ul[\s>]/i.test(phase.body || "")) seg.classList.add("seg-block");
    seg.innerHTML = strikes ? applyStrikes(phase.body, strikes[String(i)]) : phase.body;
    entry.paragraphEl.appendChild(seg);
    if (i < eff.phases.length - 1) entry.paragraphEl.appendChild(document.createTextNode(" "));
  });

  // Suggested Action — still one crisp, concrete next step per chapter,
  // authored once in trusted data and shown in both modes (the recommended
  // action doesn't change based on whether the Knowledge Layer is on, only
  // how much you'd trust the numbers behind it) — except where the
  // action's own premise assumed a since-invalidated Tableau-sourced fact
  // (directMode.actionStrikes), in which case the specific dependent
  // phrase(s) get struck in place, same as the paragraph. Now rendered as
  // the paragraph's own closing sentence (italic, accent-colored, →
  // marker) instead of a separate bordered card, so it always reads as
  // part of the same thought instead of a follow-up UI element.
  const actionText = strikes
    ? applyStrikes(chapter.suggestedAction || "", dm.actionStrikes)
    : chapter.suggestedAction || "";
  if (actionText) {
    entry.paragraphEl.appendChild(document.createTextNode(" "));
    const action = document.createElement("span");
    action.className = "action-inline seg";
    action.innerHTML = actionText;
    entry.paragraphEl.appendChild(action);
  }

  entry.breakdownEl.innerHTML = "";
  if (chapterMode === "direct" && dm && dm.breakdown) {
    entry.breakdownEl.appendChild(renderDirectBreakdown(dm.breakdown));
  }

  setupReadMore(entry);

  updateTrustIndicator(entry);
}

/* Timing is staggered per chapter (deterministic, seeded by index) so all
   11 sections don't auto-play in visual lockstep — subtle variety, still
   quick enough to feel responsive. A short idle "breathing" pulse kicks in
   on each chart's hero shape once it settles, so sections don't go
   completely static after the auto-play finishes. */
function revealChapter(entry) {
  if (entry.hasEntered) return;
  entry.hasEntered = true;
  entry.section.classList.add("in-view");

  const seed = entry.index ?? 0;
  const p1 = 720 + ((seed * 67) % 260);
  const p2 = p1 + 1080 + ((seed * 91) % 340);
  const breatheDelay = p2 + 550;

  entry.timers = [
    window.setTimeout(() => {
      entry.phase = 1;
      entry.update(1);
    }, p1),
    window.setTimeout(() => {
      entry.phase = 2;
      entry.update(2);
    }, p2),
    window.setTimeout(() => {
      entry.breathing = true;
      entry.section.querySelectorAll(".chart-hero").forEach((el) => el.classList.add("breathing"));
    }, breatheDelay)
  ];

  entry.fillEl.style.transitionDuration = `${p2 + 450}ms`;
  window.requestAnimationFrame(() => {
    entry.fillEl.style.width = "100%";
  });
}

/* Shape tooltips work on hover (desktop) via pointer events, and on tap
   (touch) via click — following the same show/toggle/outside-click-to-hide
   pattern already used for the info-trigger button. Only one tapped
   tooltip is active at a time. */
let activeTipNode = null;

/* Generic — works for SVG shapes and plain HTML elements alike (e.g. chip
   spans), since it only relies on querySelectorAll/pointer events. */
function bindTooltips(root) {
  root.querySelectorAll("[data-tip]").forEach((node) => {
    node.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      showTooltip(e, node.getAttribute("data-tip"));
    });
    node.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      positionTooltip(e);
    });
    node.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return;
      hideTooltip();
    });
    node.addEventListener("click", (e) => {
      e.stopPropagation();
      if (activeTipNode === node) {
        hideTooltip();
        activeTipNode = null;
        return;
      }
      showTooltip(e, node.getAttribute("data-tip"));
      activeTipNode = node;
    });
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

/* -------------------------------- Guided reveal ----------------------------
   Runs right after a chapter flips into direct mode, and again every time
   you re-enter an already-flipped chapter while scrolling in either
   direction (see revealChapterDirect / updateActiveChapter). An earlier
   version pulsed each tiered element one at a time on a fixed timer —
   feedback was that it moved too fast and it was unclear which shape a
   given tip actually belonged to. This version instead shows everything
   at once: a small numbered badge mounted directly on every element the
   chart tagged with data-direct-tier (set by applyDirectTier, reused
   across all 11 chart renderers), positioned via that element's own
   getBBox() so it works for any chart's coordinate system without
   per-renderer changes. The explanatory text stays exactly where it
   already lived — the standard hover/tap tooltip on that same shape (see
   bindTooltips/data-tip), unchanged — rather than also being duplicated
   into a permanent list under the chart, which read as too busy sitting
   in the page flow. The badge itself has pointer-events:none, so it never
   blocks hovering/tapping the shape underneath it. */

function clearDirectBadges(entry) {
  (entry.directBadgeNodes || []).forEach((n) => n.remove());
  entry.directBadgeNodes = [];
}

function runGuidedReveal(entry) {
  clearDirectBadges(entry);
  const nodes = Array.from(entry.svg.querySelectorAll("[data-direct-tier]")).filter((node) => {
    const op = parseFloat(node.getAttribute("opacity"));
    return Number.isNaN(op) || op > 0.05;
  });
  if (!nodes.length) return;

  const badgeNodes = [];
  nodes.forEach((node, i) => {
    const number = i + 1;
    const tier = node.getAttribute("data-direct-tier");
    const color = DIRECT_TIER_COLORS[tier] || DIRECT_TIER_COLORS.grey;

    let bbox = null;
    try {
      bbox = node.getBBox();
    } catch (err) {
      bbox = null;
    }
    if (!bbox || bbox.width + bbox.height === 0) return;
    const cx = bbox.x + bbox.width / 2;
    const cy = bbox.y + bbox.height / 2;
    const badge = svgEl("g", { class: "shape-static direct-tier-badge", "pointer-events": "none" });
    badge.appendChild(svgEl("circle", { cx, cy, r: 9.5, fill: color, stroke: "#ffffff", "stroke-width": 1.4, opacity: 0.96 }));
    const label = svgEl("text", { x: cx, y: cy + 3.5, "text-anchor": "middle", "font-size": String(number).length > 1 ? 8 : 9.5, "font-weight": 700, fill: "#ffffff", "font-family": "Inter, sans-serif" });
    label.textContent = String(number);
    badge.appendChild(label);
    entry.svg.appendChild(badge);
    badgeNodes.push(badge);
  });

  entry.directBadgeNodes = badgeNodes;
}

function bindInfoTrigger(trigger, chapter) {
  const text = `Freshness: ${chapter.freshness}\nSource: ${chapter.source}\nDashboard: ${chapter.dashboard}\nDatasource: ${chapter.datasource}`;
  const show = () => {
    const dm = chapter.directMode;
    // Full trust-tier read for the info panel — this is where the old
    // standalone badge's text lives now that the badge itself has been
    // folded into this icon's ring/corner-dot color (see
    // updateTrustIndicator). Trusted mode gets an explicit green line for
    // the same at-a-glance parity direct mode already had via badgeDirect.
    const trustLine = isChapterDirect(chapter)
      ? `\n\n${dm ? dm.badgeDirect || "🟡 Ungoverned" : "🟡 Ungoverned"}\n${dm ? dm.note || "Semantic normalization skipped — compare only." : "Semantic normalization skipped — compare only."}`
      : "\n\n🟢 Live · governed · sourced — traces to a governed Tableau semantic definition or a hierarchy-scoped Org62 query.";
    infoPanel.textContent = `${text}${trustLine}`;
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
  if (activeTipNode) {
    hideTooltip();
    activeTipNode = null;
  }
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
    // Direct mode builds progressively as you scroll, not all at once: the
    // master toggle just decides whether newly-active chapters flip as you
    // reach them (see revealChapterDirect / setMode below). This fires the
    // same way regardless of scroll direction — updateActiveChapter only
    // cares that a *different* chapter just became active, not which way
    // you crossed into it — so scrolling back up through an already-flipped
    // chapter re-runs its guided callout (the content itself doesn't need
    // re-rendering, since it's already sitting in direct mode; only the
    // pulse-and-tip walkthrough replays).
    if (state.mode === "direct") {
      if (!state.revealedIds.has(best.chapter.id)) {
        revealChapterDirect(best);
      } else {
        runGuidedReveal(best);
      }
    }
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
/* Turning the Knowledge Layer toggle on no longer rewrites all 11 chapters
   at once — that instant, page-wide flip (dark theme + struck-through text
   + recolored charts everywhere simultaneously) was the "too much to take
   in at once" problem. Now: the master toggle just arms direct mode and
   immediately reveals the chapter currently in view (with a numbered
   badge-and-legend callout over what changed, all at once — see
   runGuidedReveal); every other chapter stays in its trusted state and
   flips — the same way, with the same callout — only at the moment you
   scroll into it (see updateActiveChapter). Turning the
   toggle back off instantly restores every chapter to trusted, and the
   next time you turn it on, the build-as-you-scroll experience starts
   fresh from whatever chapter is active then. */

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  document.body.classList.toggle("direct-active", mode === "direct");
  modeBadge.textContent = mode === "trusted" ? "Trusted · Tableau MCP" : "Direct-only · No Knowledge Layer";
  modeBadge.classList.toggle("direct", mode === "direct");
  toggleBtn.textContent = mode === "trusted" ? "See it without Tableau's Knowledge Layer" : "Return to trusted view";

  if (mode === "direct") {
    const activeEntry = state.chapters.find((e) => e.chapter.id === state.activeId) || state.chapters[0];
    if (activeEntry) revealChapterDirect(activeEntry);
  } else {
    state.revealedIds.clear();
    state.chapters.forEach((entry) => {
      entry.section.classList.remove("chapter-direct");
      // renderChapterMode wipes and remounts entry.svg, which already
      // clears the guided-reveal badge nodes with it; this just resets
      // the tracking array to match.
      clearDirectBadges(entry);
      renderChapterMode(entry);
    });
  }
}

toggleBtn.addEventListener("click", () => setMode(state.mode === "trusted" ? "direct" : "trusted"));

/* Flips exactly one chapter into direct-mode content (re-rendering its
   chart/copy from the merged direct metrics, same as before) and then runs
   a short guided callout over the specific elements that changed, reusing
   whichever tip/strike text is already authored for that element — no new
   copy needed, just a more deliberate way to notice it than "the whole
   page went dark and you have to go hover things yourself." */
function revealChapterDirect(entry) {
  if (state.revealedIds.has(entry.chapter.id)) return;
  state.revealedIds.add(entry.chapter.id);
  renderChapterMode(entry);
  runGuidedReveal(entry);
}

/* -------------------------------- Data source toggle ----------------------
   A second, independent topbar control (Demo/Real), distinct from the
   Knowledge Layer toggle above — the two keep working in any combination.
   Unlike the Knowledge Layer toggle (which re-renders chapters in place as
   you scroll), switching data source changes every
   chapter's headline, chart data, and metrics, so this persists the
   choice and does a full reload against the newly selected file rather
   than hot-swapping live chart/timer/observer state in place. The
   pre-existing ?data=live URL flag is kept working as a direct-link
   shortcut — it's the same underlying mechanism this toggle drives, so
   both stay in sync automatically (see getInitialDataSource above). */
function persistDataSource(source) {
  try {
    sessionStorage.setItem(DATA_SOURCE_STORAGE_KEY, source);
  } catch (err) {
    /* sessionStorage unavailable — the URL param still carries the choice */
  }
}

function navigateToDataSource(source) {
  persistDataSource(source);
  const url = new URL(window.location.href);
  if (source === "real") {
    url.searchParams.set("data", "live");
  } else {
    url.searchParams.delete("data");
  }
  window.location.href = url.toString();
}

function setDataToggleUI(source) {
  const isReal = source === "real";
  if (dataToggleDemoBtn) {
    dataToggleDemoBtn.classList.toggle("is-active", !isReal);
    dataToggleDemoBtn.setAttribute("aria-pressed", String(!isReal));
  }
  if (dataToggleRealBtn) {
    dataToggleRealBtn.classList.toggle("is-active", isReal);
    dataToggleRealBtn.setAttribute("aria-pressed", String(isReal));
  }
}

if (dataToggleDemoBtn) {
  dataToggleDemoBtn.addEventListener("click", () => {
    if (state.dataSource === "demo") return;
    navigateToDataSource("demo");
  });
}
if (dataToggleRealBtn) {
  dataToggleRealBtn.addEventListener("click", () => {
    if (state.dataSource === "real") return;
    navigateToDataSource("real");
  });
}

function showDataFallbackBanner() {
  if (dataFallbackBanner) dataFallbackBanner.hidden = false;
}

function dismissDataFallbackBanner() {
  if (dataFallbackBanner) dataFallbackBanner.hidden = true;
}

if (dataFallbackBannerDismiss) {
  dataFallbackBannerDismiss.addEventListener("click", dismissDataFallbackBanner);
}

setDataToggleUI(state.dataSource);

/* Sticky header identifies the brief product itself ("what this artifact
   is"), not its subject — so its text is built from meta.fiscalPeriod
   (falling back to a formatted meta.generatedAt if the fiscal period is
   ever missing) rather than hardcoded, so it can never drift from the data
   it's describing. The document <title> mirrors it for the browser tab. */
function renderProductHeader(meta) {
  const period =
    meta.fiscalPeriod ||
    (meta.generatedAt ? new Date(meta.generatedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "");
  const label = period ? `Daily Brief · ${period}` : "Daily Brief";
  if (topbarNameEl) topbarNameEl.textContent = label;
  document.title = period ? `Tableau Daily Brief in Claude · ${period}` : "Tableau Daily Brief in Claude";
}

/* Subject card — "who this brief is for" — sits right before the story
   begins. Name/title/initials are all derived from meta so a different
   subject in a future run never requires a markup edit. */
function renderSubjectCard(meta) {
  const name = meta.subjectName || "";
  const title = meta.subjectTitle || "";
  if (subjectNameEl) subjectNameEl.textContent = name;
  if (subjectTitleEl) subjectTitleEl.textContent = title;
  if (subjectInitialsEl) {
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("");
    subjectInitialsEl.textContent = initials || "?";
  }
}

/* Re-runs each chart's own update(phase) (not a full renderChapterMode
   remount) on resize so the primary label's narrow-viewport caption
   handling reacts if the window crosses the 480px breakpoint — cheap,
   since update() only mutates attributes it already owns. */
let resizeRaf = null;
window.addEventListener("resize", () => {
  if (resizeRaf) return;
  resizeRaf = window.requestAnimationFrame(() => {
    resizeRaf = null;
    state.chapters.forEach((entry) => {
      if (entry.update) entry.update(entry.phase);
    });
  });
});

/* ---------------------------------- Boot ---------------------------------- */

loadBrief(state.dataSource).then(({ brief, fellBackToDemo }) => {
  if (fellBackToDemo) showDataFallbackBanner();
  state.meta = brief.meta || {};
  renderProductHeader(state.meta);
  renderSubjectCard(state.meta);
  buildChapters(brief.chapters);
  observeChapters();
});
