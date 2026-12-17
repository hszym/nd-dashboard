---
# Read by the dashboard from meeting.html's header; kept here as the brief's record.
status: draft          # draft | approved (only "approved" can be shown in a meeting)
approved_by:           # name of the person who approved meeting.html
approved_on:           # YYYY-MM-DD
updated_on:            # YYYY-MM-DD
---

<!--
MEETING BRIEF: one file per deal.
Save it in the deal's OneDrive folder as documents/meeting-brief.md.
Claude builds documents/meeting.html from this brief and the deal's documents.
A person reviews meeting.html, then sets status to approved.

The dashboard shows meeting.html full-screen, inside a sandbox. Each deal's presentation
is designed for that deal; there is no fixed layout.

CONTENT RULES (they apply to everything in meeting.html)
1. Everything in it can be seen by a prospect.
2. Never include: amount raised or remaining, other investors' names, internal review
   comments, open questions, internal links, or this brief's "Internal" section.
3. No team or sponsor section.
4. Use only facts found in the deal's documents. If something is unknown, leave it out
   instead of guessing.
5. Terms are a suggestion. Show them under "Indicative structure, open to discussion",
   with "could" and "proposed" wording, never "must" or "required".
6. Forecasts and targets must be labelled as such. Returns are never guaranteed.
7. It supports a conversation. Keep text short and visual; the prospect should see
   tiles, maps, numbers and images, not paragraphs.

TECHNICAL RULES FOR meeting.html
1. One self-contained file: HTML, CSS, JS, fonts and images all inside it.
2. No outside requests (no CDN, no web fonts, no embedded video links, no analytics),
   so it works offline.
3. Size: 15 MB at most. Compress images.
4. Works by touch (iPad) and by mouse, on screens from tablet to wide laptop.
   Everything must be reachable without a keyboard.
5. The dashboard shows its own thin bar (back, interest bookmark) outside the file.
   Do not add your own "close" or "next deal" controls, and keep the bottom 56 px free.
6. Put the header below at the top of the file so the dashboard can read the deal.
   <script type="application/json" id="meeting-meta">
   { "deal": "Deal name", "pitch": "One sentence, 20 words at most",
     "cover": "data URI or empty", "status": "draft", "approved_by": "",
     "approved_on": "", "version": 1 }
   </script>
7. Any change after approval sets the status back to draft.
-->

# Deal name

## Pitch
<!-- REQUIRED. One sentence, 20 words at most. Goes in the file's header and on the
     overview canvas. -->

## Creative direction
<!-- REQUIRED. What makes this deal's presentation different. Answer briefly:
- Who is the audience, and what do they care about most?
- What should the first screen show (a map, a number, a product, a place)?
- What story order fits this asset (e.g. network of stores to unit economics to growth;
  or resource to permitting to timeline)?
- Tone and style: sober, industrial, premium, energetic?
- Visuals to lean on: maps, charts, timelines, photos, diagrams?
- Anything to avoid. -->

## Must show
<!-- REQUIRED. What the prospect must understand, in priority order. Each point can be
     a tile or a zoom-in. 3 to 6 points. -->
-

## Key figures
<!-- Optional. "- Label: value (source, date)". The source stays internal and is not
     shown. Label forecasts and targets as such. -->
-

## Indicative structure
<!-- Optional. A suggestion of how the investment could be organised. Include only what
     applies:
- Vehicle:
- Instrument:
- Indicative ticket:
- Indicative horizon:
- Target return (not guaranteed):
- Fees:
- Possible timing:
-->

## Risks
<!-- Optional. Main risks, one line each. Include them if your investor materials
     require it. -->
-

## Images and sources
<!-- Files in the deal folder to use, each with what it shows. Only use images the team
     has the right to show. -->
-

## Follow-up material
<!-- What the team sends if the prospect is interested. Never shown in the meeting.
     Use document names as in the dashboard (2-pager, Deck, ...). -->
-

## Internal
<!-- Never shown. Sources, items to confirm, talking tips for salespeople. -->
