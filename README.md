# Tableau MCP Laulima

Interactive scrollytelling prototype for demonstrating cloud-native visual experiences powered by Tableau MCP, trusted semantic metrics, and governed KPI lineage — built around Lenore Lang's Day 1, FQ3 FY2027 sales intelligence brief.

## What this project is for

This repo helps you present a clear contrast:

- Direct Salesforce-connected dashboards can look good, but often lose semantic governance.
- Tableau MCP-powered experiences preserve trusted metrics, source lineage, freshness, and data quality context.
- The visual layer can still feel modern and cloud-native while retaining enterprise trust.

## UX model: Flourish-style scrollytelling

Rather than clicking into modals or panels, the brief unfolds as you scroll — modeled on
[Flourish](https://flourish.studio)'s scrollytelling pattern:

- Each of the brief's 11 sections is a **pinned, full-bleed chart** that stays fixed while you
  scroll through it.
- As you scroll within a section, the **same chart smoothly morphs** between 3 data states
  (no re-renders, no pop-ins) — bubbles resize and cluster, radial rings split into arcs, dots
  climb a ladder, a roadmap fills in.
- A small **floating caption card** crossfades in sync with the chart, carrying the single most
  important insight for that moment — chart-first, text-second.
- A minimal **progress dot rail** on the right edge tracks which of the 11 sections is active;
  click any dot to jump there.
- Every chart has a small **`i` info trigger** (hover or tap) that surfaces freshness, source,
  dashboard, and datasource — the trust metadata lives in a tooltip, never on the main canvas.
- The **"See it without governance"** toggle in the top bar re-labels the whole brief as an
  ungoverned, direct-only pass: charts desaturate, the accent shifts to a warning red, and captions
  flag the unverified path — a fast way to show what's lost without semantic governance.

11 distinct chart types are used (bubble cluster, radial progress rings, lollipop/dot-stem, heat
grid, bump/slope dots, timeline, animated trend line, stage ladder, severity matrix, network hub,
sequenced roadmap) — deliberately avoiding plain bar/pie charts in favor of forms that match each
insight's actual shape.

## Run locally

No build step required.

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765/index.html` and scroll.

## Presentation narrative (recommended)

1. **Start with business urgency**
   "I need to close this quarter with confidence, not just pretty charts."
2. **Let the brief scroll itself**
   Don't click anything at first — just scroll. The chart-forward, self-narrating feed is the demo.
3. **Introduce trust differentiation**
   Hover the `i` on any chart to reveal source, dashboard, and freshness.
4. **Prove semantic governance**
   Flip "See it without governance" to show the same brief stripped of Tableau's semantic layer.
5. **Show blended intelligence**
   Point out sections that fuse Tableau, Salesforce Org62, and Slack in one read (Synthesis,
   Slack Signals, Risk Register).
6. **Close with operational payoff**
   Better decisions, safer sharing, repeatable KPI integrity — at a level of visual polish that
   rivals any native Cloud dashboard.

## Demo talk track ideas

- "This number is certified, not computed ad hoc in this dashboard."
- "Anyone viewing this sees the same KPI definition and grain."
- "I can share this confidently because lineage and freshness are explicit — hover to check."
- "Watch what happens when I strip out governance." *(toggle direct-only mode)*
- "The visual layer is cloud-native, but trust comes from Tableau semantics."

## Optional next prototype enhancements

- Add a fake "Explain this metric" conversational panel triggered from the info tooltip.
- Add scenario controls ("what if EMEA slips 5%") that re-morph the relevant chart live.
- Add role-based views (AE, RVP, CRO) that swap which sections lead the scroll.
- Add a condensed "slide mode" that jumps between sections for live presentations.
- Add a real side-by-side compare: direct source vs. semantic source result drift, in one chart.
