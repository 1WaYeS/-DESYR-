

### 27 November 2026 — Mobile magazine layout and performance

- Fixed portrait navigation: Previous and Next stay visible as full touch targets, with collections below them. Landscape no longer forces a 320px book over its controls.
- Used dynamic viewport height and safe-area padding; coalesced resize, orientation and font-ready measurements without interrupting a turn. Opening timers now start after the first animation frame and cancel correctly.
- Added an MIT-licensed StPageFlip 2.0.7 local rendering patch: idle books stop rewriting DOM styles, closed books cancel their animation frame, and resize listeners are always removed. Direct page changes still redraw, including reduced motion. Mouse/drag page turning remains disabled; footer controls and keyboard arrows turn pages.
- Production build, size and price-alert tests pass. Touch browser checks cover all three brands at portrait first load, 320/390/430px widths, landscape/portrait rotation, animated forward/back turns, reduced motion, cover opening, desktop arrow keys and render-loop cleanup. These are Chrome device-emulation checks, not physical iPhone/Safari certification.
- Regression command: `node scripts/test-mobile-magazine.cjs`; requires the site served locally and an isolated Chrome debugging port 9444. Override TEST_URL or CDP_PORT when needed.
