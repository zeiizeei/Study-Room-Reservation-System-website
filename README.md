# Study Room Reservation System - Web version (BIM209 Team 5)

Browser version of the Java console project. Same rules, same use cases.

## Run
Open `index.html` in any modern browser. No server, no install.

## Change fonts and colors
Edit only `css/theme.css`. Outfit is loaded from Google Fonts (needs internet); for offline use put Outfit .woff2 files in `fonts/` and add an @font-face in theme.css.

## Files
- `js/logic.js` - business logic (port of entity/control/data from the Java code, no DOM)
- `js/app.js`   - screens (port of the boundary views)
- `css/theme.css` - fonts + color palette; `css/style.css` - layout
- `tests/test-logic.js` - `node tests/test-logic.js` (49 checks of the FR/NFR rules)

## Rules implemented
Sign up / log in (FR-01/02); view active reservations (FR-07); 1-4 consecutive 1-hour slots,
08:00-22:00, today + 2 days, rooms R101/R102/R201/R202 (FR-08..17); no overlapping own reservations (FR-32);
cancel by reservation ID, Confirm/Deny, late (<2 h) cancellation saves a warning (FR-18..28);
2 active warnings create a 7-day block that stops reservations (FR-29..31); warnings and blocks
are deleted after 7 days (NFR-01..04).

## Notes
- Data is saved in the browser (localStorage), per browser. "Demo tools" at the bottom moves a
  simulated clock so you can show the late-cancellation rule and the 7-day expiry.
- Passwords are stored as plain text, like the Java prototype (course project only).
