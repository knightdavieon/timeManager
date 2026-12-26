# Redesign brief: frontend worker (mockups only)

The owner asked for three cafe-style mockups before any redesign of the app.
Read CLAUDE.md first. Only create files under `web/mockups/`. Do not change anything
else, including `web/src`. Nothing under `web/mockups/` may affect the build or tests.

## What to make
Three styles, one folder each: `warm-rustic` (coffee and cream), `light-modern`
(white, wood, sage), `dark-espresso`. Each has three screens as HTML files:
1. Kiosk, Android tablet: live clock, staff name picker, PIN pad, unsynced status.
2. Owner timesheet: late and sync marks, filters.
3. Owner payroll: cutoff picker, totals per person, pending days.
Plus `web/mockups/index.html` linking all nine with a line describing each style.

## Rules
- Follow Material Design 3 (color roles, type scale, elevation, state layers), with
  large touch targets (48dp or more), clear text and obvious feedback. WCAG AA contrast.
- Use the ui-ux-pro-max skill for palette, type and accessibility checks, and
  taste-skill for art direction only.
- Self-contained: plain HTML and CSS (small inline script allowed), opened by double
  click, no internet. No external fonts, images, CDNs, image services or API keys.
  Draw decoration with CSS or inline SVG. Install nothing and start no servers.
- Keep the app name TimeManager, a logo placeholder, and peso amounts. Made-up data
  only. Show only features the app has today.
- Phone width must also work for the owner screens.

Done means: all files exist and open offline. Commit on this branch and report
briefly, including what you could not check.
