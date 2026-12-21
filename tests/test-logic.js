// Run: node tests/test-logic.js
const S = require('../js/logic.js');
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + msg); } }

// fixed clock: 2026-12-20 10:00 local
const fixed = new Date(2026, 11, 20, 10, 0, 0);
function fresh() { return new S.Store(null, () => new Date(fixed.getTime())); }
const T = '2026-12-20', T1 = '2026-12-21', T2 = '2026-12-22', T3 = '2026-12-23';

// --- auth
let st = fresh();
ok(S.Auth.signUp(st, '', 'A', '1', 'x') === 'All fields are required.', 'empty field rejected');
ok(S.Auth.signUp(st, '1', 'Ann', '555', 'pw') === null, 'signup ok');
ok(S.Auth.signUp(st, '1', 'Bob', '556', 'pw') === 'This student ID is already registered.', 'duplicate id');
ok(S.Auth.login(st, '1', 'bad') === null, 'wrong password');
ok(S.Auth.login(st, '2', 'pw') === null, 'unknown id');
ok(S.Auth.login(st, '1', 'pw').name === 'Ann', 'login ok');

// --- booking window and validation
ok(JSON.stringify(S.Make.getBookingDates(st)) === JSON.stringify([T, T1, T2]), 'booking dates = today + 2');
ok(S.Make.validateInputs(st, '1', T3, 9, 1) !== null, 'day 4 rejected');
ok(S.Make.validateInputs(st, '1', '2026-12-19', 9, 1) !== null, 'yesterday rejected');
ok(S.Make.validateInputs(st, '1', T1, 9, 5) !== null, '5 slots rejected');
ok(S.Make.validateInputs(st, '1', T1, 9, 0) !== null, '0 slots rejected');
ok(S.Make.validateInputs(st, '1', T1, 7, 1) !== null, 'before opening rejected');
ok(S.Make.validateInputs(st, '1', T1, 20, 3) !== null, 'past closing rejected');
ok(S.Make.validateInputs(st, '1', T1, 19, 3) === null, 'ends exactly at 22:00 ok');
ok(S.Make.validateInputs(st, '1', T, 10, 1) !== null, 'slot starting now is past');
ok(S.Make.validateInputs(st, '1', T, 11, 1) === null, 'slot in future ok');
ok(S.Make.validateInputs(st, '1', 'abc', 11, 1) !== null, 'bad date text rejected');
ok(S.Make.validateInputs(st, '1', T1, NaN, 1) !== null, 'NaN start rejected');

// --- make reservation, ids, slot locking, overlap
const r1 = S.Make.createReservation(st, '1', 'R101', T1, 14, 3);
ok(r1 && r1.reservationId === 'R001', 'first id R001');
ok(S.Make.getAvailableHours(st, 'R101', T1).indexOf(14) === -1 && S.Make.getAvailableHours(st, 'R101', T1).indexOf(16) === -1, 'slots 14-16 unavailable');
ok(S.Make.getAvailableHours(st, 'R101', T1).indexOf(17) !== -1, 'slot 17 still free');
ok(S.Make.findAvailableRooms(st, T1, 15, 2).length === 3, 'R101 excluded from rooms');
ok(S.Make.validateInputs(st, '1', T1, 16, 2) !== null, 'overlap with own reservation rejected (FR-32)');
ok(S.Make.validateInputs(st, '1', T1, 17, 2) === null, 'adjacent (touching) ok');
S.Auth.signUp(st, '2', 'Bob', '5', 'pw');
ok(S.Make.validateInputs(st, '2', T1, 14, 1) === null, 'other student may request same hours');
ok(S.Make.createReservation(st, '2', 'R101', T1, 14, 1) === null, 'cannot double-book a room');
ok(S.Make.createReservation(st, '2', 'R102', T1, 14, 1).reservationId === 'R002', 'second id R002');
ok(S.View.getActiveReservations(st, '1').length === 1, 'view lists only own');

// --- cancel: ownership
ok(S.Cancel.findOwnedActiveReservation(st, '2', 'R001') === null, 'cannot cancel others');
ok(S.Cancel.findOwnedActiveReservation(st, '1', 'r001') !== null, 'id case-insensitive');
ok(S.Cancel.findOwnedActiveReservation(st, '1', 'zzz') === null, 'unknown id');

// --- cancel: not late (next day 14:00 is far away)
ok(S.Cancel.checkLateCancellation(st, r1) === false, 'far reservation not late');
S.Cancel.cancelReservation(st, r1, false);
ok(S.Cancel.findOwnedActiveReservation(st, '1', 'R001') === null, 'cancelled not findable again');
ok(S.Make.getAvailableHours(st, 'R101', T1).indexOf(14) !== -1, 'slots released');
ok(st.countActiveWarnings('1') === 0, 'no warning for normal cancel');

// --- late boundary: exactly 2h is NOT late, 119 min IS late
st = fresh(); S.Auth.signUp(st, '1', 'Ann', '5', 'pw');
let a = S.Make.createReservation(st, '1', 'R101', T, 12, 1);   // starts 12:00, now 10:00 -> 120 min
ok(S.Cancel.checkLateCancellation(st, a) === false, 'exactly 2h is not late (FR-22)');
st.shiftClock(60 * 1000);                                      // 10:01 -> 119 min
ok(S.Cancel.checkLateCancellation(st, a) === true, '119 min is late');

// --- warnings and block
st = fresh(); S.Auth.signUp(st, '1', 'Ann', '5', 'pw');
a = S.Make.createReservation(st, '1', 'R101', T, 11, 1);
ok(S.Cancel.checkLateCancellation(st, a) === true, '1h ahead is late');
S.Cancel.cancelReservation(st, a, true);
ok(st.countActiveWarnings('1') === 1 && !S.Make.checkBlocked(st, '1'), 'one warning, no block');
let b = S.Make.createReservation(st, '1', 'R101', T, 12, 1);
S.Cancel.cancelReservation(st, b, true);
ok(st.countActiveWarnings('1') === 2, 'two warnings');
const blk = S.Make.checkBlocked(st, '1');
ok(blk && /2 active warning records/.test(blk.reason), 'block created with reason (FR-29/31)');
ok(st.data.blocks.length === 1, 'exactly one block');
ok(S.View.getActiveReservations(st, '1').length === 0, 'view still works while blocked');

// --- warning expiry (7 days) and block expiry
st.shiftClock(6 * S.DAY_MS + 23 * 3600 * 1000);
ok(S.Make.checkBlocked(st, '1') !== null, 'block still active before 7 days');
st.shiftClock(2 * 3600 * 1000);
ok(S.Make.checkBlocked(st, '1') === null, 'block deleted after 7 days (NFR-04)');
ok(st.countActiveWarnings('1') === 0, 'warnings deleted after 7 days (NFR-03)');
ok(st.data.warnings.length === 0 && st.data.blocks.length === 0, 'records physically purged');

// --- persistence round trip
const mem = {}; const storage = { getItem: k => mem[k] || null, setItem: (k, v) => { mem[k] = v; } };
let p = new S.Store(storage, () => new Date(fixed.getTime()));
S.Auth.signUp(p, '9', 'Zed', '1', 'pw'); S.Make.createReservation(p, '9', 'R202', T1, 9, 2);
let p2 = new S.Store(storage, () => new Date(fixed.getTime()));
ok(p2.findStudent('9') && p2.activeReservationsOf('9').length === 1, 'state survives reload');
ok(S.parseDateKey('2026-02-31') === null, 'invalid calendar date rejected');

// --- sample bookings never use the R001.. counter, never double-book, never fill all 4 rooms
{ const d = new S.Store(null, () => new Date(fixed.getTime())); S.Demo.seed(d);
  ok(d.data.counter === 0, 'sample ids do not use counter');
  let worst = 0; S.Make.getBookingDates(d).forEach(x => { for (let h = 8; h < 22; h++) worst = Math.max(worst, S.ROOMS.filter(r => d.isSlotTaken(r.roomNumber, x, h)).length); });
  ok(worst <= 3, 'at least one room free at every hour');
  S.Demo.unseed(d); ok(d.data.reservations.length === 0, 'unseed removes samples'); }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
