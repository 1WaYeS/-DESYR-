# StPageFlip mobile rendering patch

`page-flip.js` is the readable ES module from StPageFlip 2.0.7 (MIT; license beside the module). Its public API and page-turn calculations are unchanged.

The upstream renderer rewrites page styles on every animation frame, even at rest, and never cancels that loop on destruction. DESYR draws only when animating or invalidated by a resize or a direct page change, cancels the scheduled frame when destroying the book, and always unregisters the UI resize handler (including when mouse gestures are disabled). The frame clock still advances while idle so the next turn starts at the correct time.

Keep the npm dependency for its stylesheet and API types. When upgrading, review these three lifecycle changes and run the mobile browser regression checks before replacing this file.
