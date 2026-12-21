/* Study Room Reservation System - user interface (boundary layer). Uses logic.js (window.SRR). */
(function () {
  'use strict';
  var L = window.SRR;
  var store = new L.Store(safeStorage('local'));
  var appEl = document.getElementById('app');

  // ---- session (stay logged in on refresh, forget when the tab closes) ----
  function safeStorage(kind) {
    try { var s = kind === 'local' ? window.localStorage : window.sessionStorage; s.setItem('__t', '1'); s.removeItem('__t'); return s; }
    catch (e) { return null; }
  }
  var session = safeStorage('session');
  var state = {
    userId: null,
    view: 'home',                 // 'home' | 'list' | 'make' | 'cancel'
    make: freshMake(),
    cancel: freshCancel()
  };
  function freshMake() { return { stage: 'form', date: '', start: 14, count: 1, matches: [], room: '', error: '', done: null }; }
  function freshCancel() { return { stage: 'ask', id: '', error: '', reservation: null, late: false, result: null }; }
  try { state.userId = session && session.getItem('srr-user'); } catch (e) { /* ignore */ }
  if (state.userId && !store.findStudent(state.userId)) state.userId = null;

  // ---- tiny DOM helper (always uses textContent, so user input can never inject HTML) ----
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }
  function msg(kind, title, text) {
    return h('div', { class: 'msg ' + kind, role: kind === 'error' ? 'alert' : 'status' },
      [title ? h('strong', { text: title }) : null, text ? h('span', { text: text }) : null]);
  }
  function fmtDateTime(ms) {
    var d = new Date(ms);
    return L.dateKey(d) + ' ' + L.hourLabel(d.getHours()).slice(0, 3) + ('0' + d.getMinutes()).slice(-2);
  }
  function dayLabel(dateStr, idx) {
    var d = L.parseDateKey(dateStr);
    var name = idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long' });
    return name + ' (' + dateStr + ')';
  }
  function slotText(r) {
    var out = [];
    for (var i = 0; i < r.count; i++) out.push(L.hourLabel(r.startSlot + i) + '-' + L.hourLabel(r.startSlot + i + 1));
    return out.join(', ');
  }
  function currentStudent() { return state.userId ? store.findStudent(state.userId) : null; }

  // =====================================================================
  // Render root
  // =====================================================================
  function render() {
    updateHeader();
    appEl.textContent = '';
    if (!currentStudent()) { renderAuth(); return; }
    renderDashboard();
  }

  function updateHeader() {
    var s = currentStudent();
    document.getElementById('userbox').classList.toggle('hidden', !s);
    if (s) {
      document.getElementById('userName').textContent = s.name;
      document.getElementById('userId').textContent = 'ID ' + s.studentId;
    }
    document.getElementById('simNow').textContent = fmtDateTime(store.now().getTime()) +
      (store.clockOffsetMs ? '  (shifted)' : '  (real time)');
  }

  // =====================================================================
  // Sign up / log in  (FR-01, FR-02)
  // =====================================================================
  function renderAuth() {
    var mode = 'login';
    var card = h('section', { class: 'card auth-card' });
    var tabs = h('div', { class: 'tabs', role: 'tablist' });
    var msgBox = h('div');
    var formBox = h('div');

    function setMode(m, keepMsg) {
      mode = m;
      tabs.textContent = '';
      [['login', 'Log in'], ['signup', 'Sign up']].forEach(function (t) {
        tabs.appendChild(h('button', {
          class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(mode === t[0]),
          text: t[1], onclick: function () { setMode(t[0]); }
        }));
      });
      if (!keepMsg) msgBox.textContent = '';
      formBox.textContent = '';
      formBox.appendChild(mode === 'login' ? loginForm() : signupForm());
    }
    function field(id, label, type, extra) {
      return h('div', { class: 'field' }, [
        h('label', { for: id, text: label }),
        h('input', Object.assign({ id: id, name: id, type: type || 'text', required: true }, extra || {}))
      ]);
    }
    function loginForm() {
      return h('form', {
        novalidate: true,
        onsubmit: function (e) {
          e.preventDefault();
          var f = e.target;
          var s = L.Auth.login(store, f.studentId.value, f.password.value);
          if (!s) { show(msg('error', 'Login failed', 'Wrong student ID or password.')); return; }
          state.userId = s.studentId;
          try { session && session.setItem('srr-user', s.studentId); } catch (x) { /* ignore */ }
          state.view = 'home'; state.make = freshMake(); state.cancel = freshCancel();
          render();
        }
      }, [
        h('h2', { text: 'Welcome back' }),
        h('p', { class: 'muted', text: 'Log in with your student ID to reserve a library study room.' }),
        msgBox,
        field('studentId', 'Student ID', 'text', { autocomplete: 'username', inputmode: 'numeric' }),
        field('password', 'Password', 'password', { autocomplete: 'current-password' }),
        h('button', { class: 'btn', type: 'submit', text: 'Log in' })
      ]);
    }
    function signupForm() {
      return h('form', {
        novalidate: true,
        onsubmit: function (e) {
          e.preventDefault();
          var f = e.target;
          var err = L.Auth.signUp(store, f.studentId.value, f.name.value, f.phone.value, f.password.value);
          if (err) { show(msg('error', 'Sign up failed', err)); return; }
          setMode('login', true);
          show(msg('success', 'Sign up successful', 'You can log in now.'));
        }
      }, [
        h('h2', { text: 'Create an account' }),
        h('p', { class: 'muted', text: 'All fields are required.' }),
        msgBox,
        field('studentId', 'Student ID', 'text', { inputmode: 'numeric', autocomplete: 'off' }),
        field('name', 'Name', 'text', { autocomplete: 'name' }),
        field('phone', 'Phone number', 'tel', { autocomplete: 'tel' }),
        field('password', 'Password', 'password', { autocomplete: 'new-password' }),
        h('button', { class: 'btn', type: 'submit', text: 'Sign up' })
      ]);
    }
    function show(node) { msgBox.textContent = ''; msgBox.appendChild(node); }

    card.appendChild(tabs);
    card.appendChild(formBox);
    appEl.appendChild(card);
    setMode('login');
  }

  // =====================================================================
  // Dashboard (FR-06 main menu)
  // =====================================================================
  function renderDashboard() {
    var s = currentStudent();
    if (state.view === 'home') { appEl.appendChild(viewHome(s)); return; }
    var menu = h('nav', { class: 'card menu', 'aria-label': 'Main menu' });
    [['home', 'Main Menu'], ['list', 'View My Reservations'], ['make', 'Make a Reservation'], ['cancel', 'Cancel a Reservation']].forEach(function (m) {
      menu.appendChild(h('button', {
        type: 'button', text: m[1], 'aria-current': state.view === m[0] ? 'page' : null,
        onclick: function () { go(m[0]); }
      }));
    });
    var warnings = store.countActiveWarnings(s.studentId);
    var block = store.findActiveBlock(s.studentId);
    menu.appendChild(h('div', { class: 'status' }, [
      h('div', {}, ['Warnings: ', h('span', { class: 'pill ' + (warnings ? 'warn' : 'ok'), text: warnings + ' / ' + L.WARNINGS_FOR_BLOCK })]),
      h('div', { style: 'margin-top:.4rem' }, ['Booking: ', h('span', { class: 'pill ' + (block ? 'bad' : 'ok'), text: block ? 'Blocked' : 'Allowed' })])
    ]));

    var content = h('div');
    if (state.view === 'list') content.appendChild(viewList(s));
    else if (state.view === 'make') content.appendChild(viewMake(s));
    else content.appendChild(viewCancel(s));

    appEl.appendChild(h('div', { class: 'layout' }, [menu, content]));
  }

  function go(view, keep) {
    state.view = view;
    if (!keep) { state.make = freshMake(); state.cancel = freshCancel(); }
    render();
    window.scrollTo(0, 0);
  }


  // =====================================================================
  // Home screen: the 3 main menu buttons (FR-06), glass style
  // =====================================================================
  var ICONS = {
    list: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/></svg>',
    make: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M12 13v5M9.5 15.5h5"/></svg>',
    cancel: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M9.5 13.5l5 5M14.5 13.5l-5 5"/></svg>'
  };
  function viewHome(s) {
    var warnings = store.countActiveWarnings(s.studentId);
    var block = store.findActiveBlock(s.studentId);
    var count = L.View.getActiveReservations(store, s.studentId).length;
    var tiles = [
      ['list', 'View My Reservations', 'See your active bookings'],
      ['make', 'Make a Reservation', 'Pick a room, date and time'],
      ['cancel', 'Cancel a Reservation', 'Cancel with your reservation ID']
    ].map(function (t) {
      var icon = h('span', { class: 'tile-icon', 'aria-hidden': 'true' });
      icon.innerHTML = ICONS[t[0]];                       // static markup, no user data
      return h('button', { class: 'tile', type: 'button', onclick: function () { go(t[0]); } }, [
        icon, h('span', { class: 'tile-title', text: t[1] }), h('span', { class: 'tile-sub', text: t[2] })
      ]);
    });
    return h('section', { class: 'home' }, [
      h('div', { class: 'blob b1' }), h('div', { class: 'blob b2' }), h('div', { class: 'blob b3' }),
      h('div', { class: 'home-inner' }, [
        h('h2', { text: 'Hello, ' + s.name }),
        h('p', { class: 'home-sub', text: 'What would you like to do?' }),
        h('div', { class: 'home-status' }, [
          h('span', { class: 'glass-pill', text: count + (count === 1 ? ' active reservation' : ' active reservations') }),
          h('span', { class: 'glass-pill', text: 'Warnings ' + warnings + ' / ' + L.WARNINGS_FOR_BLOCK }),
          h('span', { class: 'glass-pill' + (block ? ' bad' : ''), text: block ? 'Booking blocked' : 'Booking allowed' })
        ]),
        h('div', { class: 'tiles' }, tiles)
      ])
    ]);
  }

  // =====================================================================
  // UC-01 View My Reservations (FR-07)
  // =====================================================================
  function viewList(s) {
    var list = L.View.getActiveReservations(store, s.studentId);
    var card = h('section', { class: 'card' }, [h('h2', { text: 'My Reservations' })]);
    if (!list.length) {
      card.appendChild(h('p', { class: 'muted', text: 'You have no active reservation.' }));
      card.appendChild(h('button', { class: 'btn', type: 'button', text: 'Make a Reservation', onclick: function () { go('make'); } }));
      return card;
    }
    var tbody = h('tbody');
    list.forEach(function (r) {
      var room = L.ROOMS.filter(function (x) { return x.roomNumber === r.roomNumber; })[0];
      tbody.appendChild(h('tr', {}, [
        h('td', { class: 'id', text: r.reservationId }),
        h('td', { text: r.roomNumber + ' (capacity ' + room.capacity + ')' }),
        h('td', { text: r.date }),
        h('td', { text: slotText(r) }),
        h('td', {}, [h('button', {
          class: 'btn secondary small', type: 'button', text: 'Cancel',
          onclick: function () { state.cancel = freshCancel(); state.cancel.id = r.reservationId; go('cancel', true); }
        })])
      ]));
    });
    card.appendChild(h('div', { class: 'table-wrap' }, [h('table', {}, [
      h('thead', {}, [h('tr', {}, ['ID', 'Room', 'Date', 'Slots', ''].map(function (t) { return h('th', { text: t }); }))]),
      tbody
    ])]));
    return card;
  }

  // =====================================================================
  // UC-02 Make a Reservation (FR-03 .. FR-17, FR-32)
  // =====================================================================
  function blockMessage(block) {
    return h('div', {}, [
      msg('error', 'You cannot view rooms or make a reservation.', 'Reason: ' + block.reason),
      msg('warning', null, 'Block ends: ' + fmtDateTime(block.created + L.KEEP_DAYS * L.DAY_MS))
    ]);
  }

  var PERSON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7.5" r="3.6"/><path d="M4.5 20c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5z"/></svg>';
  function people(n) {
    var el = h('span', { class: 'people', title: 'Capacity ' + n, 'aria-label': 'Capacity ' + n });
    el.innerHTML = new Array(Math.min(n, 10) + 1).join(PERSON);   // static markup
    return el;
  }
  function makeHero(step) {
    var steps = ['Choose time', 'Pick a room', 'Confirm'];
    return h('section', { class: 'make-hero' }, [
      h('div', { class: 'blob b1' }), h('div', { class: 'blob b2' }),
      h('div', { class: 'make-hero-inner' }, [
        h('h2', { text: 'Make a Reservation' }),
        h('p', { text: 'Find a quiet room, choose your time, and you are all set.' }),
        h('ol', { class: 'steps' }, steps.map(function (t, i) {
          return h('li', { class: 'step' + (i + 1 === step ? ' on' : i + 1 < step ? ' past' : ''), 'aria-current': i + 1 === step ? 'step' : null }, [
            h('span', { class: 'n', text: i + 1 < step ? '\u2713' : String(i + 1) }), t
          ]);
        }))
      ])
    ]);
  }
  function relDay(d, i) { return i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : L.parseDateKey(d).toLocaleDateString('en-GB', { weekday: 'long' }); }

  function viewMake(s) {
    var m = state.make;
    var step = m.stage === 'form' ? 1 : m.stage === 'choose' ? 2 : 3;
    var wrap = h('div', { class: 'make' }, [makeHero(step)]);

    // FR-03/04/05/30/31: a blocked student can not view rooms
    var block = store.findActiveBlock(s.studentId);
    if (block) { wrap.appendChild(h('section', { class: 'card' }, [blockMessage(block)])); return wrap; }

    if (m.stage === 'done') {
      var done = h('section', { class: 'card ticket' }, [
        msg('success', 'Reservation confirmed', 'Your reservation ID is ' + m.done.reservationId + '.'),
        h('div', { class: 'summary' }, [summaryList(m.done)]),
        h('div', { class: 'actions' }, [
          h('button', { class: 'btn', type: 'button', text: 'View My Reservations', onclick: function () { go('list'); } }),
          h('button', { class: 'btn secondary', type: 'button', text: 'Make another', onclick: function () { go('make'); } })
        ])
      ]);
      wrap.appendChild(done); return wrap;
    }
    if (m.stage === 'choose') return chooseStage(wrap, s);

    // ---- step 1: choose time (FR-08, FR-10) ----
    var dates = L.Make.getBookingDates(store);
    if (!m.date || dates.indexOf(m.date) === -1) m.date = dates[0];
    var now = store.now();
    function seg(label, items, isOn, onPick, cls) {
      return h('div', { class: 'field' }, [
        h('div', { class: 'lbl', text: label }),
        h('div', { class: cls || 'seg', role: 'group', 'aria-label': label }, items.map(function (it) {
          return h('button', {
            type: 'button', class: 'opt', text: it.text, disabled: it.disabled, 'aria-pressed': String(isOn(it.value)),
            onclick: function () { onPick(it.value); }
          });
        }))
      ]);
    }
    var dateField = seg('Date', dates.map(function (d, i) { return { value: d, text: relDay(d, i) + ' \u00B7 ' + d.slice(5) }; }),
      function (v) { return v === m.date; }, function (v) { m.date = v; m.error = ''; render(); });
    var hourItems = [];
    for (var hr = L.OPEN_HOUR; hr < L.CLOSE_HOUR; hr++) hourItems.push({ value: hr, text: L.hourLabel(hr), disabled: !(L.slotStart(m.date, hr) > now) });
    var timeField = seg('Start time', hourItems, function (v) { return v === m.start; }, function (v) { m.start = v; m.error = ''; render(); }, 'chips');
    var durItems = [1, 2, 3, 4].map(function (n) { return { value: n, text: n + (n === 1 ? ' hour' : ' hours') }; });
    var durField = seg('Duration (max ' + L.MAX_SLOTS + ' consecutive slots)', durItems, function (v) { return v === m.count; }, function (v) { m.count = v; m.error = ''; render(); });

    var endHour = m.start + m.count;
    var dIdx = dates.indexOf(m.date);
    var request = h('p', { class: 'request-line' }, [
      'Your request: ', h('strong', { text: relDay(m.date, dIdx) + ', ' + L.hourLabel(m.start) + ' \u2013 ' + L.hourLabel(endHour) })
    ]);

    var form = h('form', {
      novalidate: true,
      onsubmit: function (e) {
        e.preventDefault();
        var why = L.Make.validateInputs(store, s.studentId, m.date, m.start, m.count);   // FR-11
        var rooms = why ? [] : L.Make.findAvailableRooms(store, m.date, m.start, m.count);
        if (why || !rooms.length) {                                                       // FR-13
          m.error = why || 'All rooms are already reserved for these hours. Try other hours or another day.';
          render(); return;
        }
        m.error = ''; m.matches = rooms; m.room = ''; m.stage = 'choose';                // FR-12
        render();
      }
    }, [
      h('section', { class: 'card' }, [
        h('h3', { text: '1. When do you need a room?' }),
        m.error ? msg('error', 'No matching rooms found.', m.error) : null,
        dateField, timeField, durField, request,
        h('p', { class: 'hint', text: 'Open ' + L.hourLabel(L.OPEN_HOUR) + '\u2013' + L.hourLabel(L.CLOSE_HOUR) + ' \u00B7 bookable up to ' + L.BOOKING_DAYS + ' days ahead \u00B7 grey times have already passed.' })
      ]),
      h('section', { class: 'card' }, [
        h('h3', { text: 'Rooms on ' + relDay(m.date, dIdx).toLowerCase() }),
        h('p', { class: 'muted', style: 'margin-bottom:.5rem', text: 'The outlined hours are your requested time.' }),
        h('div', { class: 'legend' }, [h('span', { class: 'f', text: 'Free' }), h('span', { class: 't', text: 'Reserved' }), h('span', { class: 'p', text: 'Past' })]),
        roomCards(m)
      ]),
      h('div', { class: 'actions sticky-actions' }, [h('button', { class: 'btn big', type: 'submit', text: 'Find available rooms  \u2192' })])
    ]);
    wrap.appendChild(form);
    return wrap;
  }

  /** One card per room: capacity, status for the requested window, and an hour-by-hour timeline for the chosen date. */
  function roomCards(m) {
    var grid = h('div', { class: 'room-grid' });
    L.Make.getRooms().forEach(function (room) {
      var free = L.Make.getAvailableHours(store, room.roomNumber, m.date);
      var axis = h('div', { class: 'axis cells' });
      for (var a = L.OPEN_HOUR; a < L.CLOSE_HOUR; a++) axis.appendChild(h('div', { class: 'cell', text: a % 2 === 0 ? String(a) : '' }));
      var cells = h('div', { class: 'cells' });
      var reservedCount = 0, windowFree = true;
      for (var x = L.OPEN_HOUR; x < L.CLOSE_HOUR; x++) {
        var taken = store.isSlotTaken(room.roomNumber, m.date, x);
        var kind = free.indexOf(x) !== -1 ? '' : (taken ? ' taken' : ' past');
        if (taken) reservedCount++;
        var inWin = x >= m.start && x < m.start + m.count;
        if (inWin && kind !== '') windowFree = false;
        var label = L.hourLabel(x) + (kind === '' ? ' free' : kind === ' taken' ? ' reserved' : ' past');
        cells.appendChild(h('div', { class: 'cell' + kind + (inWin ? ' sel' : ''), title: label, 'aria-label': label }));
      }
      grid.appendChild(h('article', { class: 'room-card' + (windowFree ? '' : ' busy') }, [
        h('header', {}, [
          h('div', {}, [h('h4', { text: 'Room ' + room.roomNumber }), people(room.capacity)]),
          h('span', { class: 'pill ' + (windowFree ? 'ok' : 'bad'), text: windowFree ? 'Free for your time' : 'Not free then' })
        ]),
        cells, axis,
        h('p', { class: 'muted small', text: reservedCount + (reservedCount === 1 ? ' hour' : ' hours') + ' reserved on this day' })
      ]));
    });
    return grid;
  }

  function summaryList(r) {
    var room = L.ROOMS.filter(function (x) { return x.roomNumber === r.roomNumber; })[0];
    return h('dl', {}, [
      h('dt', { text: 'Room' }), h('dd', { text: r.roomNumber + (room ? ' (capacity ' + room.capacity + ')' : '') }),
      h('dt', { text: 'Date' }), h('dd', { text: r.date }),
      h('dt', { text: 'Time' }), h('dd', { text: L.hourLabel(r.startSlot) + ' - ' + L.hourLabel(r.startSlot + r.count) + ' (' + r.count + (r.count === 1 ? ' slot' : ' slots') + ')' })
    ]);
  }

  // FR-12 / FR-14: choose a room and Approve
  function chooseStage(wrap, s) {
    var m = state.make;
    var card = h('section', { class: 'card' });
    var di = L.Make.getBookingDates(store).indexOf(m.date);
    card.appendChild(h('h3', { text: m.matches.length === 1 ? '2. One room is available' : '2. Pick one of the ' + m.matches.length + ' available rooms' }));
    card.appendChild(h('p', { class: 'request-line' }, ['For ', h('strong', { text: relDay(m.date, di) + ' (' + m.date + '), ' + L.hourLabel(m.start) + ' \u2013 ' + L.hourLabel(m.start + m.count) })]));
    var errBox = h('div');
    var choices = h('div', { class: 'choices room-choices', role: 'radiogroup', 'aria-label': 'Rooms' });
    m.matches.forEach(function (room) {
      choices.appendChild(h('label', { class: 'choice' }, [
        h('input', { type: 'radio', name: 'room', value: room.roomNumber, checked: m.room === room.roomNumber, onchange: function () { m.room = room.roomNumber; } }),
        h('span', { class: 'choice-body' }, [h('strong', { text: 'Room ' + room.roomNumber }), people(room.capacity), h('span', { class: 'muted small', text: 'capacity ' + room.capacity })])
      ]));
    });
    card.appendChild(errBox);
    card.appendChild(choices);
    card.appendChild(h('div', { class: 'actions' }, [
      h('button', {
        class: 'btn big', type: 'button', text: 'Approve',
        onclick: function () {
          if (!m.room) { errBox.textContent = ''; errBox.appendChild(msg('error', null, 'Please choose a room first.')); return; }
          var r = L.Make.createReservation(store, s.studentId, m.room, m.date, m.start, m.count);   // FR-15/16
          if (!r) {
            m.stage = 'form'; m.error = 'That room was just taken or your request is no longer valid. Please try again.';
            render(); return;
          }
          m.done = r; m.stage = 'done'; render();                                                    // FR-17
        }
      }),
      h('button', {
        class: 'btn secondary big', type: 'button', text: 'Abort',
        onclick: function () { m.stage = 'form'; m.error = ''; render(); }
      })
    ]));
    wrap.appendChild(card);
    return wrap;
  }

  // =====================================================================
  // UC-03 Cancel a Reservation (FR-18 .. FR-29)
  // =====================================================================
  function viewCancel(s) {
    var c = state.cancel;
    var card = h('section', { class: 'card' }, [h('h2', { text: 'Cancel a Reservation' })]);

    if (c.stage === 'done') {
      (c.result.nodes || []).forEach(function (n) { card.appendChild(n); });
      card.appendChild(h('div', { class: 'actions' }, [
        h('button', { class: 'btn', type: 'button', text: 'View My Reservations', onclick: function () { go('list'); } }),
        h('button', { class: 'btn secondary', type: 'button', text: 'Cancel another', onclick: function () { go('cancel'); } })
      ]));
      return card;
    }

    if (c.stage === 'confirm') {
      var r = c.reservation;
      card.appendChild(h('p', { text: 'You are about to cancel this reservation:' }));
      card.appendChild(h('div', { class: 'summary' }, [h('dl', {}, [
        h('dt', { text: 'ID' }), h('dd', { text: r.reservationId }),
        h('dt', { text: 'Room' }), h('dd', { text: r.roomNumber }),
        h('dt', { text: 'Date' }), h('dd', { text: r.date }),
        h('dt', { text: 'Slots' }), h('dd', { text: slotText(r) })
      ])]));
      if (c.late) {                                                                                  // FR-22
        card.appendChild(msg('warning', 'Late cancellation',
          'This cancellation is late (less than ' + L.LATE_HOURS + ' hours before the first slot). Confirming it will cause a warning record to be saved.'));
      }
      card.appendChild(h('div', { class: 'actions' }, [
        h('button', {
          class: c.late ? 'btn danger' : 'btn', type: 'button', text: 'Confirm',
          onclick: function () {                                                                      // FR-24..27, 29
            var wasBlocked = !!store.findActiveBlock(s.studentId);
            L.Cancel.cancelReservation(store, r, c.late);
            var nodes = [msg('success', 'Reservation cancelled.', null)];
            if (c.late) {
              nodes.push(msg('warning', 'A warning record was saved.',
                'Active warnings: ' + store.countActiveWarnings(s.studentId) + ' / ' + L.WARNINGS_FOR_BLOCK + '. Warnings expire after ' + L.KEEP_DAYS + ' days.'));
              var b = store.findActiveBlock(s.studentId);
              if (b && !wasBlocked) nodes.push(msg('error', 'You are now blocked.', 'You cannot make reservations until ' + fmtDateTime(b.created + L.KEEP_DAYS * L.DAY_MS) + '.'));
            }
            c.result = { nodes: nodes }; c.stage = 'done'; render();
          }
        }),
        h('button', {
          class: 'btn secondary', type: 'button', text: 'Deny',
          onclick: function () {                                                                      // FR-28
            c.result = { nodes: [msg('warning', 'Cancellation was rejected.', 'Your reservation is unchanged.')] };
            c.stage = 'done'; render();
          }
        })
      ]));
      return card;
    }

    // stage: ask for the reservation ID (FR-18)
    var input = h('input', { id: 'c-id', name: 'id', type: 'text', value: c.id, autocomplete: 'off', placeholder: 'e.g. R001' });
    var mine = L.View.getActiveReservations(store, s.studentId);
    card.appendChild(h('form', {
      novalidate: true,
      onsubmit: function (e) {
        e.preventDefault();
        c.id = input.value.trim();
        var r = L.Cancel.findOwnedActiveReservation(store, s.studentId, c.id);                      // FR-19
        if (!r) { c.error = 'Reservation not found.'; render(); return; }                           // FR-20
        c.error = ''; c.reservation = r; c.late = L.Cancel.checkLateCancellation(store, r);          // FR-21/22
        c.stage = 'confirm'; render();                                                               // FR-23
      }
    }, [
      c.error ? msg('error', c.error, 'Check the ID in "View My Reservations". Only your own active reservations can be cancelled.') : null,
      h('div', { class: 'field' }, [h('label', { for: 'c-id', text: 'Reservation ID' }), input,
        h('p', { class: 'hint', text: mine.length ? 'Your active reservations: ' + mine.map(function (x) { return x.reservationId; }).join(', ') : 'You have no active reservation.' })]),
      h('button', { class: 'btn', type: 'submit', text: 'Continue' })
    ]));
    return card;
  }

  // =====================================================================
  // Header / demo tools
  // =====================================================================
  document.getElementById('logoutBtn').addEventListener('click', function () {
    state.userId = null;
    try { session && session.removeItem('srr-user'); } catch (e) { /* ignore */ }
    state.make = freshMake(); state.cancel = freshCancel(); state.view = 'home';
    render();
  });

  document.querySelectorAll('[data-shift]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var k = btn.getAttribute('data-shift');
      if (k === 'wipe') {
        if (!window.confirm('Delete all accounts, reservations and records stored in this browser?')) return;
        store.reset(); L.Demo.seed(store); state.userId = null;
        try { session && session.removeItem('srr-user'); } catch (e) { /* ignore */ }
      } else if (k === 'seed') L.Demo.seed(store);
      else if (k === 'unseed') L.Demo.unseed(store);
      else if (k === 'reset') store.resetClock();
      else store.shiftClock({ '1h': 3600e3, '3h': 3 * 3600e3, '1d': L.DAY_MS, '7d': 7 * L.DAY_MS }[k]);
      state.make = freshMake(); state.cancel = freshCancel();
      render();
    });
  });

  if (!store.data.seeded) L.Demo.seed(store);   // sample bookings of fictional students, so the rooms look alive

  // keep the simulated time display fresh
  setInterval(updateHeader, 15000);
  render();

// ---- opening scene: shown once per browser tab session ----
(function () {
  var splash = document.getElementById('splash');
  if (!splash) return;
  var seen = false;
  try { seen = !!(session && session.getItem('srr-splash')); } catch (e) { /* ignore */ }
  if (seen) { splash.remove(); return; }
  var closed = false, timer = null;
  function close() {
    if (closed) return; closed = true; clearTimeout(timer);
    try { session && session.setItem('srr-splash', '1'); } catch (e) { /* ignore */ }
    splash.classList.add('leaving');
    setTimeout(function () { splash.remove(); }, 800);
  }
  document.getElementById('splashEnter').addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === 'Escape') close(); });
  timer = setTimeout(close, 5000);
})();
})();
