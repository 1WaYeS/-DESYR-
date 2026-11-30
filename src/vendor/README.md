# StPageFlip mobile rendering patch

`page-flip.js` is the readable ES module from StPageFlip 2.0.7 (MIT; license beside the module). Its public API and page-turn calculations are unchanged.

The upstream renderer rewrites page styles on every animation frame, even at rest, and never cancels that loop on destruction. DESYR schedules frames only when animating or invalidated by a resize or direct page change. The renderer sleeps completely at rest, pauses while the document is hidden, and cancels scheduled work and listeners on destruction. New animations use `performance.now()` so an idle or background interval cannot leave a stale start time. UI resize handlers are always removed, including when mouse gestures are disabled.

Keep the npm dependency for its stylesheet and API types. When upgrading, review the lifecycle, frame scheduler, page invalidation and animation-clock changes. Run `node scripts/test-mobile-magazine.cjs`, and repeat with `LOW_SPEC=1` to exercise CPU throttling and lightweight effects, before replacing this file.
