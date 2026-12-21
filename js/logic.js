/*
 * Study Room Reservation System - business logic
 * Direct port of the Java project (entity / control / data layers).
 * No DOM code in this file, so it can be tested in Node.
 */
(function (root) {
  'use strict';

  // ---- constants (same as DataStore / CancelReservationController) ----
  var OPEN_HOUR = 8;          // first slot starts 08:00
  var CLOSE_HOUR = 22;        // last slot ends 22:00
  var BOOKING_DAYS = 3;       // today + next 2 days
  var MAX_SLOTS = 4;
  var KEEP_DAYS = 7;          // warning + block records (NFR-01..04)
  var LATE_HOURS = 2;
  var WARNINGS_FOR_BLOCK = 2;
  var DAY_MS = 24 * 60 * 60 * 1000;

  var ROOMS = [
    { roomNumber: 'R101', capacity: 4 },
    { roomNumber: 'R102', capacity: 6 },
    { roomNumber: 'R201', capacity: 8 },
    { roomNumber: 'R202', capacity: 10 }
  ];

  // ---- date helpers (local time, "yyyy-MM-dd" strings) ----
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDateKey(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return dateKey(d) === s ? d : null;   // rejects 2026-02-31 etc.
  }
  function slotStart(dateStr, hour) {
    var d = parseDateKey(dateStr);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0, 0);
  }
  function hourLabel(h) { return pad(h) + ':00'; }

  /**
   * Store: persistent state. `storage` is anything with getItem/setItem (localStorage),
   * or null for pure in-memory use (tests). `clock` returns the current Date.
   */
  function Store(storage, clock) {
    this.storage = storage || null;
    this.key = 'bim209-team5-study-rooms';
    this.clockOffsetMs = 0;           // demo clock (like DataStore.setCurrentTime in the tests)
    this._clock = clock || function () { return new Date(); };
    this.data = { students: [], reservations: [], warnings: [], blocks: [], counter: 0, clockOffsetMs: 0, seeded: false };
    this.load();
  }
  Store.prototype.load = function () {
    if (!this.storage) return;
    try {
      var raw = this.storage.getItem(this.key);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k in this.data) if (parsed[k] !== undefined) this.data[k] = parsed[k];
      }
    } catch (e) { /* corrupted or blocked storage: start empty */ }
    this.clockOffsetMs = this.data.clockOffsetMs || 0;
  };
  Store.prototype.save = function () {
    this.data.clockOffsetMs = this.clockOffsetMs;
    if (!this.storage) return;
    try { this.storage.setItem(this.key, JSON.stringify(this.data)); } catch (e) { /* ignore */ }
  };
  Store.prototype.reset = function () {
    this.data = { students: [], reservations: [], warnings: [], blocks: [], counter: 0, clockOffsetMs: 0, seeded: false };
    this.clockOffsetMs = 0;
    this.save();
  };
  Store.prototype.now = function () { return new Date(this._clock().getTime() + this.clockOffsetMs); };
  Store.prototype.shiftClock = function (ms) { this.clockOffsetMs += ms; this.save(); };
  Store.prototype.resetClock = function () { this.clockOffsetMs = 0; this.save(); };

  // ---- students ----
  Store.prototype.findStudent = function (id) {
    for (var i = 0; i < this.data.students.length; i++) if (this.data.students[i].studentId === id) return this.data.students[i];
    return null;
  };

  // ---- warning / block records (expired ones are deleted on access) ----
  Store.prototype.purgeExpiredRecords = function () {
    var now = this.now().getTime();
    var keep = KEEP_DAYS * DAY_MS;
    var w = this.data.warnings.length, b = this.data.blocks.length;
    this.data.warnings = this.data.warnings.filter(function (x) { return now < x.created + keep; });
    this.data.blocks = this.data.blocks.filter(function (x) { return now < x.created + keep; });
    if (w !== this.data.warnings.length || b !== this.data.blocks.length) this.save();
  };
  Store.prototype.countActiveWarnings = function (studentId) {
    this.purgeExpiredRecords();
    return this.data.warnings.filter(function (w) { return w.studentId === studentId; }).length;
  };
  Store.prototype.findActiveBlock = function (studentId) {
    this.purgeExpiredRecords();
    for (var i = 0; i < this.data.blocks.length; i++) if (this.data.blocks[i].studentId === studentId) return this.data.blocks[i];
    return null;
  };
  Store.prototype.warningsOf = function (studentId) {
    this.purgeExpiredRecords();
    return this.data.warnings.filter(function (w) { return w.studentId === studentId; });
  };

  // ---- reservations ----
  Store.prototype.activeReservationsOf = function (studentId) {
    return this.data.reservations.filter(function (r) { return r.studentId === studentId && r.status === 'ACTIVE'; });
  };
  Store.prototype.findReservation = function (studentId, reservationId) {
    var id = String(reservationId).toLowerCase();
    for (var i = 0; i < this.data.reservations.length; i++) {
      var r = this.data.reservations[i];
      if (r.status === 'ACTIVE' && r.studentId === studentId && r.reservationId.toLowerCase() === id) return r;
    }
    return null;
  };
  Store.prototype.nextReservationId = function () {
    this.data.counter++;
    return 'R' + ('00' + this.data.counter).slice(-3);
  };
  /** A slot is Unavailable when an ACTIVE reservation holds it. */
  Store.prototype.isSlotTaken = function (roomNumber, date, hour) {
    return this.data.reservations.some(function (r) {
      return r.status === 'ACTIVE' && r.roomNumber === roomNumber && r.date === date &&
        hour >= r.startSlot && hour < r.startSlot + r.count;
    });
  };
  Store.prototype.hasOverlappingReservation = function (studentId, date, startSlot, count) {
    return this.activeReservationsOf(studentId).some(function (r) {
      return r.date === date && r.startSlot < startSlot + count && startSlot < r.startSlot + r.count;
    });
  };

  // =====================================================================
  // Auth (AuthController, FR-01 / FR-02)
  // =====================================================================
  var Auth = {
    /** Returns null on success, otherwise an error message. */
    signUp: function (store, studentId, name, phone, password) {
      studentId = (studentId || '').trim(); name = (name || '').trim();
      phone = (phone || '').trim(); password = (password || '').trim();
      if (!studentId || !name || !phone || !password) return 'All fields are required.';
      if (store.findStudent(studentId)) return 'This student ID is already registered.';
      store.data.students.push({ studentId: studentId, name: name, phone: phone, password: password });
      store.save();
      return null;
    },
    /** Returns the student if the credentials are correct, otherwise null. */
    login: function (store, studentId, password) {
      var s = store.findStudent((studentId || '').trim());
      return s && s.password === (password || '').trim() ? s : null;
    }
  };

  // =====================================================================
  // View My Reservations (UC-01)
  // =====================================================================
  var View = {
    getActiveReservations: function (store, studentId) {
      return store.activeReservationsOf(studentId).slice().sort(function (a, b) {
        return a.date < b.date ? -1 : a.date > b.date ? 1 : a.startSlot - b.startSlot;
      });
    }
  };

  // =====================================================================
  // Make a Reservation (UC-02, MakeReservationController)
  // =====================================================================
  var Make = {
    /** Returns the active block record of the student, or null (FR-03/04/30). */
    checkBlocked: function (store, studentId) { return store.findActiveBlock(studentId); },

    getRooms: function () { return ROOMS; },

    /** Today and the next BOOKING_DAYS-1 days. */
    getBookingDates: function (store) {
      var t = store.now(), out = [];
      for (var d = 0; d < BOOKING_DAYS; d++) out.push(dateKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() + d)));
      return out;
    },

    /** Free, not-in-the-past hours of a room on a date (FR-08). */
    getAvailableHours: function (store, roomNumber, date) {
      var now = store.now(), hours = [];
      for (var h = OPEN_HOUR; h < CLOSE_HOUR; h++) {
        if (!store.isSlotTaken(roomNumber, date, h) && slotStart(date, h) > now) hours.push(h);
      }
      return hours;
    },

    /**
     * FR-11: date inside the booking window, 1..4 slots, inside opening hours,
     * not in the past, and no overlapping active reservation of the same student (FR-32).
     * Returns null when valid, otherwise a reason string.
     */
    validateInputs: function (store, studentId, date, startSlot, count) {
      if (!date || !parseDateKey(date)) return 'Please choose a valid date.';
      if (Make.getBookingDates(store).indexOf(date) === -1) return 'The date must be today or one of the next 2 days.';
      if (!(count >= 1 && count <= MAX_SLOTS)) return 'You can reserve 1 to ' + MAX_SLOTS + ' slots.';
      if (!(startSlot >= OPEN_HOUR) || startSlot + count > CLOSE_HOUR) {
        return 'The slots must be inside opening hours (' + hourLabel(OPEN_HOUR) + '-' + hourLabel(CLOSE_HOUR) + ').';
      }
      if (!(slotStart(date, startSlot) > store.now())) return 'The first slot is already in the past.';
      if (store.hasOverlappingReservation(studentId, date, startSlot, count)) {
        return 'You already have an active reservation that overlaps these hours.';
      }
      return null;
    },

    /** Rooms whose requested consecutive slots are all available (FR-12). */
    findAvailableRooms: function (store, date, startSlot, count) {
      return ROOMS.filter(function (room) {
        for (var h = startSlot; h < startSlot + count; h++) if (store.isSlotTaken(room.roomNumber, date, h)) return false;
        return true;
      });
    },

    /** FR-15/16: marks the slots Unavailable and saves the reservation with a new ID. */
    createReservation: function (store, studentId, roomNumber, date, startSlot, count) {
      // Defensive re-check (same checks the view ran), so a stale screen cannot double-book.
      if (Make.validateInputs(store, studentId, date, startSlot, count)) return null;
      var free = Make.findAvailableRooms(store, date, startSlot, count).some(function (r) { return r.roomNumber === roomNumber; });
      if (!free) return null;
      var r = {
        reservationId: store.nextReservationId(), studentId: studentId, roomNumber: roomNumber,
        date: date, startSlot: startSlot, count: count, status: 'ACTIVE'
      };
      store.data.reservations.push(r);
      store.save();
      return r;
    }
  };

  // =====================================================================
  // Cancel a Reservation (UC-03, CancelReservationController)
  // =====================================================================
  var Cancel = {
    /** FR-19: the ACTIVE reservation owned by the student, or null. */
    findOwnedActiveReservation: function (store, studentId, reservationId) {
      return store.findReservation(studentId, (reservationId || '').trim());
    },
    /** FR-22: true if less than 2 hours remain before the first slot starts. */
    checkLateCancellation: function (store, reservation) {
      var start = slotStart(reservation.date, reservation.startSlot).getTime();
      var minutesLeft = Math.trunc((start - store.now().getTime()) / 60000);
      return minutesLeft < LATE_HOURS * 60;
    },
    /** FR-24..27, FR-29: cancel, release slots, and if late save a warning (and a block if needed). */
    cancelReservation: function (store, reservation, late) {
      reservation.status = 'CANCELLED';   // slots are released because only ACTIVE reservations hold slots
      if (late) {
        var id = reservation.studentId;
        store.data.warnings.push({ studentId: id, created: store.now().getTime() });
        if (store.countActiveWarnings(id) >= WARNINGS_FOR_BLOCK && !store.findActiveBlock(id)) {
          store.data.blocks.push({
            studentId: id,
            reason: 'You have ' + WARNINGS_FOR_BLOCK + ' active warning records because of late cancellations.',
            created: store.now().getTime()
          });
        }
      }
      store.save();
    }
  };


  // =====================================================================
  // Sample bookings by fictional students (presentation only; they use ids D01.. and never touch R001.. numbering)
  // =====================================================================
  var SAMPLE = [  // [dayOffset, room, startHour, hours]
    [0, 'R101', 10, 2], [0, 'R102', 11, 3], [0, 'R201', 15, 2], [0, 'R202', 18, 1], [0, 'R101', 18, 2],
    [1, 'R101', 9, 3], [1, 'R102', 9, 2], [1, 'R201', 9, 1], [1, 'R202', 13, 4], [1, 'R201', 14, 2], [1, 'R102', 14, 3], [1, 'R101', 19, 2],
    [2, 'R101', 8, 2], [2, 'R201', 12, 3], [2, 'R202', 16, 4], [2, 'R102', 17, 2]
  ];
  var Demo = {
    unseed: function (store) {
      store.data.reservations = store.data.reservations.filter(function (r) { return r.studentId.indexOf('demo-') !== 0; });
      store.data.seeded = false; store.save();
    },
    /** (Re)creates sample reservations inside the current booking window. Never leaves a time with all 4 rooms taken. */
    seed: function (store) {
      Demo.unseed(store);
      var dates = Make.getBookingDates(store);
      SAMPLE.forEach(function (x, i) {
        store.data.reservations.push({
          reservationId: 'D' + ('0' + (i + 1)).slice(-2), studentId: 'demo-' + (i + 1), roomNumber: x[1],
          date: dates[x[0]], startSlot: x[2], count: x[3], status: 'ACTIVE'
        });
      });
      store.data.seeded = true; store.save();
    }
  };

  var api = {
    OPEN_HOUR: OPEN_HOUR, CLOSE_HOUR: CLOSE_HOUR, BOOKING_DAYS: BOOKING_DAYS, MAX_SLOTS: MAX_SLOTS,
    KEEP_DAYS: KEEP_DAYS, LATE_HOURS: LATE_HOURS, WARNINGS_FOR_BLOCK: WARNINGS_FOR_BLOCK, DAY_MS: DAY_MS,
    ROOMS: ROOMS, Store: Store, Auth: Auth, View: View, Make: Make, Cancel: Cancel, Demo: Demo,
    dateKey: dateKey, parseDateKey: parseDateKey, slotStart: slotStart, hourLabel: hourLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SRR = api;
})(typeof window !== 'undefined' ? window : this);
