# Tableau MCP Laulima

Interactive scrollytelling prototype for demonstrating cloud-native visual experiences powered by Tableau MCP, trusted semantic metrics, and governed KPI lineage — built around Lenore Lang's Day 1, FQ3 FY2027 sales intelligence brief.

**Live demo:** https://jrstiefeling.github.io/tableau-mcp-laulima/
**Repo:** https://github.com/jrstiefeling/tableau-mcp-laulima

## What this project is for

This repo helps you present a clear contrast:

- Direct Salesforce-connected dashboards can look good, but often lose semantic governance.
- Tableau MCP-powered experiences preserve trusted metrics, source lineage, freshness, and data quality context.
- The visual layer can still feel modern and cloud-native while retaining enterprise trust.

## UX model: Flourish-style scrollytelling

Rather than clicking into modals or requiring extra scrolling to unlock content, the brief unfolds
as you reach each section — modeled on [Flourish](https://flourish.studio)'s scrollytelling pattern:

- Each of the brief's 11 sections is a normal-height panel. As it scrolls into view, the chart and
  its insight text **pan in from the side** (direction varies section to section, so the page
  doesn't feel repetitive).
- Once revealed, each chart **auto-plays through its data states** on a short timer (shapes cascade
  in, then the chart morphs through 2 additional states) — no extra scrolling required to see the
  fuller picture.
- The insight text renders as **one complete paragraph** as soon as the section is reached (not
  chunked behind further scrolling), with a quick cascading fade so it still feels alive.
- A minimal **progress dot rail** on the right edge tracks which of the 11 sections is active;
  click any dot to jump there.
- Every chart has a small **`i` info trigger** (hover or tap) that surfaces freshness, source,
  dashboard, and datasource, plus the chapter's live/governed trust tier — the trigger's ring and
  corner dot recolor to that tier (green = trusted, yellow/red/grey/mixed = the specific gap in
  direct-only mode) so the signal is glanceable without a separate badge taking up its own row; the
  full explanation is still one hover/tap away, never permanently on the main canvas.
- The **"See it without Tableau's Knowledge Layer"** toggle in the top bar re-labels the whole brief
  as an ungoverned, direct-only pass **and switches the entire page to a dark theme** (a smooth CSS
  transition, not an instant flip): charts recolor per research-grounded trust tier, sentiment tones
  brighten for legibility on the dark surface, and a per-chapter breakdown card spells out exactly
  what's missing, what it costs, and which thesis theme it traces back to — a fast way to show what's
  lost without Tableau's semantic layer, and see it, not just read about it.

11 distinct chart types are used (bubble cluster, radial progress rings, lollipop/dot-stem, heat
grid, bump/slope dots, timeline, animated trend line, stage ladder, severity matrix, network hub,
sequenced roadmap) — deliberately avoiding plain bar/pie charts in favor of forms that match each
insight's actual shape.

## Data layer — mock now, ready to switch to live Tableau MCP

All brief content lives in **`data/brief.json`**, not hardcoded in `app.js`. The app fetches it at
load time, falls back to an embedded copy (`FALLBACK_BRIEF` in `app.js`) if the fetch fails (e.g.
opened via `file://` or offline), and never breaks either way.

```
data/
  brief.json                  # current snapshot: per-chapter text + chart metrics (the "live" data)
  tableau-source-catalog.json # runbook: which Tableau MCP / Salesforce Org62 / Slack query
                               # feeds each of the 11 sections, with LUIDs, field captions,
                               # SDM utterances, and SOQL templates
```

A small **data badge** in the top bar (next to the Knowledge Layer toggle) shows which mode is active —
"Mock snapshot" today, "Live · Tableau MCP" once switched over — sourced from `meta.dataMode` in
`brief.json`.

**How the schema stays swap-safe:** each chapter has a `chartType` (e.g. `"radialRings"`) that maps
to a renderer function, plus a `metrics` object with the exact numbers that chart type needs (e.g.
the lollipop chart's `metrics.deals[].value` directly drives bar height — it isn't cosmetic). So
updating `brief.json` with live numbers updates both the on-page text *and* the chart geometry, not
just the copy.

### Switching this over to live data (when asked)

`data/tableau-source-catalog.json` is the exact runbook — it mirrors the LUID catalog, field
captions, filter schemas, and SDM utterances from the source Tableau MCP Multi-Dashboard
Intelligence Brief skill package, scoped to just the 11 sections this prototype uses. The short
version of `switchOverProcedure` from that file:

1. Confirm the Tableau MCP connection is healthy (see note below — it needs reconnecting as of this
   writing).
2. Run each section's listed query (`query-datasource` via Tableau Cloud MCP, `analyze_data` via
   Tableau Next MCP against the SDMs, or Salesforce Org62 SOQL — see `connections` in the catalog
   for exact filter syntax).
3. Map results into `data/brief.json`'s existing shape per chapter — same `chartType`, updated
   `phases[]` text and `metrics{}`.
4. Set `meta.dataMode` to `"live"` and `meta.generatedAt` to the query timestamp.
5. Commit and push — GitHub Pages redeploys in about a minute.

This app never calls Tableau MCP directly from the browser (MCP tools are invoked by an AI agent
with credentials, not by client-side JS in a visitor's browser — that's also not something you'd
want exposed publicly). "Live" here means an **agent-refreshed snapshot**: an agent with a working
Tableau MCP connection runs the real queries and regenerates `data/brief.json`, and every visitor
then sees that fresh snapshot. That matches how the source brief itself works — it's generated
per-run, not continuously streaming.

There's also a `?data=live` URL flag wired up already: it will fetch `data/live.json` instead of
`data/brief.json` if you'd rather keep the two side by side (e.g. to demo mock vs. live) — just add
that file with the same shape and it'll pick it up automatically.

> **Status as of this writing:** the `user-tableau` MCP connection in this workspace is failing at
> the connection level (tool discovery error), not just needing re-auth. It'll need to be
> reconnected in Cursor's MCP settings before step 1 above can run.

## Run locally

No build step required. Serve it over HTTP (not `file://`) so the `data/brief.json` fetch works:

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
   Flip "See it without Tableau's Knowledge Layer" to show the same brief stripped of Tableau's semantic layer.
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
- "Watch what happens when I strip out Tableau's Knowledge Layer." *(toggle direct-only mode)*
- "The visual layer is cloud-native, but trust comes from Tableau semantics."

## Optional next prototype enhancements

- Add a fake "Explain this metric" conversational panel triggered from the info tooltip.
- Add scenario controls ("what if EMEA slips 5%") that re-morph the relevant chart live.
- Add role-based views (AE, RVP, CRO) that swap which sections lead the scroll.
- Add a condensed "slide mode" that jumps between sections for live presentations.
- Add a real side-by-side compare: direct source vs. semantic source result drift, in one chart.
