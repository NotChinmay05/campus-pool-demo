/* ==========================================================================
   Campus Pool — store.js
   Shared application state for the passenger/rider prototype.

   The store is deliberately DOM-free. It owns:
     • seeded students, offers and requests
     • the explicit request lifecycle
     • matching calls into the pure engine
     • localStorage persistence and BroadcastChannel sync (with fallbacks)

   API: getState(), subscribe(fn), dispatch(action), reset()
   All UI lives in app.js and re-renders from this single state tree.
   ========================================================================== */
(function (global) {
  'use strict';

  const City = global.CP && global.CP.City
    ? global.CP.City
    : (typeof require !== 'undefined' ? require('./city.js') : null);
  const Engine = global.CP && global.CP.Engine
    ? global.CP.Engine
    : (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Scenarios = global.CP && global.CP.Scenarios
    ? global.CP.Scenarios
    : (typeof require !== 'undefined' ? require('./scenarios.js') : null);

  if (!City || !Engine || !Scenarios) {
    throw new Error('Campus Pool store requires city.js, engine.js and scenarios.js first.');
  }

  const SCHEMA = 2;
  const STORAGE_KEY = 'campusPool.state.v2';
  const CHANNEL_NAME = 'campus-pool-v2';
  const DEMO_CLOCK_MIN = 8 * 60 + 30; // 08:30 — a stable synthetic campus morning

  const STATUS = {
    DRAFT: 'DRAFT',
    SEARCHING: 'SEARCHING',
    OFFERED_TO_RIDER: 'OFFERED_TO_RIDER',
    ACCEPTED: 'ACCEPTED',
    REJECTED: 'REJECTED',
    MATCHED: 'MATCHED',
    PICKUP_PENDING: 'PICKUP_PENDING',
    IN_RIDE: 'IN_RIDE',
    COMPLETED: 'COMPLETED',
    EXPIRED: 'EXPIRED',
    CANCELLED: 'CANCELLED'
  };

  const TRANSITIONS = {
    DRAFT: ['SEARCHING', 'CANCELLED'],
    SEARCHING: ['OFFERED_TO_RIDER', 'ACCEPTED', 'EXPIRED', 'CANCELLED', 'REJECTED'],
    OFFERED_TO_RIDER: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'],
    ACCEPTED: ['MATCHED', 'CANCELLED'],
    REJECTED: ['OFFERED_TO_RIDER', 'SEARCHING', 'CANCELLED', 'EXPIRED'],
    MATCHED: ['PICKUP_PENDING', 'CANCELLED'],
    PICKUP_PENDING: ['IN_RIDE', 'CANCELLED'],
    IN_RIDE: ['COMPLETED'],
    COMPLETED: [],
    EXPIRED: ['SEARCHING', 'CANCELLED'],
    CANCELLED: ['SEARCHING']
  };

  const STATUS_COPY = {
    DRAFT: 'Draft',
    SEARCHING: 'Searching',
    OFFERED_TO_RIDER: 'Offered to rider',
    ACCEPTED: 'Accepted',
    REJECTED: 'Rejected',
    MATCHED: 'Match found',
    PICKUP_PENDING: 'Rider on the way',
    IN_RIDE: 'In ride',
    COMPLETED: 'Completed',
    EXPIRED: 'No rider accepted',
    CANCELLED: 'Cancelled'
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const nowMs = () => Date.now();

  let state = null;
  let listeners = [];
  let storage = null;
  let channel = null;
  let seededRequestCount = 0;

  /* ---------------------------------------------------------------------
     Places: every endpoint is { nodeId, label, pinned }
     --------------------------------------------------------------------- */
  function landmarkForNode(nodeId) {
    return City.LANDMARKS.find((l) => l.nodeId === nodeId) || null;
  }

  function placeFromNode(nodeId, forcePinned) {
    const node = City.resolvePoint(nodeId);
    if (!node) return { nodeId: null, label: '', pinned: false };
    const lm = landmarkForNode(node.id);
    if (lm && !forcePinned) {
      return { nodeId: node.id, label: lm.name, pinned: false };
    }
    return {
      nodeId: node.id,
      label: forcePinned ? 'Pinned · ' + node.x.toFixed(1) + ', ' + node.y.toFixed(1) : (lm ? lm.name : node.id),
      pinned: !!forcePinned
    };
  }

  function placeFromValue(value) {
    if (!value) return { nodeId: null, label: '', pinned: false };
    if (typeof value === 'object' && value.nodeId) return placeFromNode(value.nodeId, value.pinned);
    if (typeof value === 'object' && value.x != null) {
      const n = City.snapPoint(value.x, value.y);
      return placeFromNode(n.id, true);
    }
    if (typeof value === 'string') {
      const node = City.resolvePoint(value);
      if (node) return placeFromNode(node.id, false);
      return { nodeId: null, label: value, pinned: false };
    }
    return { nodeId: null, label: String(value), pinned: false };
  }

  function placeFromText(text) {
    const raw = String(text || '').trim();
    if (!raw) return { nodeId: null, label: '', pinned: false };
    const lm = City.LANDMARKS.find((l) =>
      l.name.toLowerCase() === raw.toLowerCase() || l.short.toLowerCase() === raw.toLowerCase());
    if (lm) return placeFromNode(lm.nodeId, false);
    if (City.nodes.has(raw)) return placeFromNode(raw, false);
    return { nodeId: null, label: raw, pinned: false };
  }

  function placeLabel(place) {
    return place && place.label ? place.label : 'Choose a point';
  }

  function placeNodeId(place) {
    return place && place.nodeId ? place.nodeId : null;
  }

  /* ---------------------------------------------------------------------
     Seed data
     --------------------------------------------------------------------- */
  const EXTRA_REQUESTS = [
    {
      id: 'Q7', name: 'Riya Sen', pickup: 'Hostel Block B', drop: 'Central Library',
      time: '08:32', seats: 1, rating: 4.6, department: 'Computer Science',
      hostel: 'Hostel Block B', gender: 'F', preference: { vehicle: 'any', womenOnly: false }
    },
    {
      id: 'Q8', name: 'Ved Malhotra', pickup: 'Campus Main Gate', drop: 'Metro Station',
      time: '08:30', seats: 1, rating: 4.4, department: 'Mechanical',
      hostel: 'Hostel Block C', gender: 'M', preference: { vehicle: 'any', womenOnly: false }
    },
    {
      id: 'Q9', name: 'Ishita Roy', pickup: 'Central Library', drop: 'Metro Station',
      time: '08:35', seats: 1, rating: 4.7, department: 'Design',
      hostel: 'Hostel Block B', gender: 'F', preference: { vehicle: 'any', womenOnly: false }
    }
  ];

  function seedOfferList() {
    return clone(Scenarios.seedRiders).map((offer) => Object.assign({}, offer, {
      active: offer.active !== false,
      verified: offer.verified !== false
    }));
  }

  function initialRequest(raw, index) {
    const pickup = placeFromValue(raw.pickup);
    const drop = placeFromValue(raw.drop);
    const at = nowMs() - (index + 1) * 42000;
    return Object.assign({}, raw, {
      pickup: pickup.nodeId,
      drop: drop.nodeId,
      pickupLabel: raw.pickupLabel || pickup.label,
      dropLabel: raw.dropLabel || drop.label,
      seats: raw.seats || 1,
      preference: Object.assign({ vehicle: 'any', womenOnly: false }, raw.preference || {}),
      status: STATUS.SEARCHING,
      source: 'seed',
      createdAt: at,
      deadlineAt: null,
      statusHistory: [
        { from: STATUS.DRAFT, to: STATUS.SEARCHING, at, detail: 'Seeded campus request' }
      ],
      color: '#f8fafc'
    });
  }

  function seedRequestList() {
    const list = clone(Scenarios.seedRequests).concat(EXTRA_REQUESTS);
    seededRequestCount = list.length;
    return list.map(initialRequest);
  }

  function profileById(s, id) {
    return s.profiles.find((p) => p.id === id) || s.profiles[0];
  }

  function riderPlate(profile) {
    const n = profile && profile.id ? Number(profile.id.replace(/\D/g, '')) || 1 : 1;
    return 'KA 05 CP ' + String(1200 + n * 427).slice(-4);
  }

  function makeRiderDraft(s) {
    return {
      start: placeFromValue('Hostel Block B'),
      dest: placeFromValue('Metro Station'),
      mode: 'now',
      time: City.formatTime(s.clockMin - 2),
      vehicle: '4W',
      seats: 3,
      maxDetourKm: 1.5
    };
  }

  function makePassengerDraft(s) {
    return {
      pickup: placeFromValue('Hostel Block A'),
      drop: placeFromValue('Metro Station'),
      mode: 'now',
      time: City.formatTime(s.clockMin + 30),
      vehicle: 'any',
      womenOnly: false,
      sameDepartment: false,
      sameHostel: false,
      seats: 1
    };
  }

  function defaultState() {
    const s = {
      schema: SCHEMA,
      revision: 0,
      updatedAt: nowMs(),
      clockMin: DEMO_CLOCK_MIN,
      profiles: clone(Scenarios.PROFILES),
      passengerProfileId: 'u2',
      riderProfileId: 'u1',
      passenger: {
        draft: null,
        currentRequestId: null,
        searchRadius: 0.6,
        lastFareCheck: null,
        widenCount: 0
      },
      rider: {
        draft: null,
        freeSeats: 3,
        accepting: false,
        acceptedRequestId: null,
        rejectedRequestIds: [],
        otpInput: '',
        otpError: '',
        rating: 0
      },
      requests: [],
      offers: [],
      history: [],
      settings: {
        searchTimeoutSec: 150,
        demoSpeed: 1,
        autoSimulatePassenger: false
      },
      nextRequestNo: 1,
      lastEvent: null
    };
    s.passenger.draft = makePassengerDraft(s);
    s.rider.draft = makeRiderDraft(s);
    s.offers = seedOfferList();
    s.requests = seedRequestList();
    return s;
  }

  /* ---------------------------------------------------------------------
     Derived data
     --------------------------------------------------------------------- */
  function currentPassengerRequest(s) {
    s = s || state;
    if (!s.passenger.currentRequestId) return null;
    return s.requests.find((r) => r.id === s.passenger.currentRequestId) || null;
  }

  function currentRiderRequest(s) {
    s = s || state;
    if (!s.rider.acceptedRequestId) return null;
    return s.requests.find((r) => r.id === s.rider.acceptedRequestId) || null;
  }

  function riderProfile(s) {
    s = s || state;
    return profileById(s, s.riderProfileId);
  }

  function passengerProfile(s) {
    s = s || state;
    return profileById(s, s.passengerProfileId);
  }

  function myOffer(s) {
    s = s || state;
    const r = s.rider;
    const p = riderProfile(s);
    const draft = r.draft;
    return {
      id: 'MY',
      name: p.name,
      vehicle: draft.vehicle,
      start: placeNodeId(draft.start),
      dest: placeNodeId(draft.dest),
      startLabel: placeLabel(draft.start),
      destLabel: placeLabel(draft.dest),
      departTime: draft.mode === 'now' ? City.formatTime(s.clockMin - 2) : draft.time,
      freeSeats: Math.max(0, r.freeSeats),
      maxDetourKm: draft.maxDetourKm,
      rating: p.rating,
      gender: p.gender,
      verified: p.verified !== false,
      womenVerified: p.gender === 'F',
      active: !!r.accepting,
      plate: riderPlate(p),
      color: '#f59e0b',
      department: p.dept,
      hostel: p.hostel,
      ownerProfileId: p.id
    };
  }

  function activeOffers(s) {
    s = s || state;
    const offers = s.offers.filter((o) => o.active !== false).map((o) => Object.assign({}, o));
    if (s.rider.accepting) {
      const mine = myOffer(s);
      if (mine.start && mine.dest) offers.push(mine);
    }
    return offers;
  }

  function passengerConfig(s) {
    return {
      searchRadius: s.passenger.searchRadius,
      searchShape: 'bbox',
      topN: 3
    };
  }

  function requestMatches(s) {
    s = s || state;
    const req = currentPassengerRequest(s);
    if (!req) return null;
    try {
      return Engine.match(req, activeOffers(s), passengerConfig(s));
    } catch (err) {
      return null;
    }
  }

  function riderCandidates(s) {
    s = s || state;
    if (!s.rider.accepting) return [];
    const offer = myOffer(s);
    if (!offer.start || !offer.dest) return [];
    const rejected = new Set(s.rider.rejectedRequestIds);
    const out = [];
    s.requests.forEach((req) => {
      if (req.status !== STATUS.SEARCHING || rejected.has(req.id)) return;
      let match;
      try {
        match = Engine.match(req, [offer], { searchRadius: 0.6, searchShape: 'bbox', topN: 3 });
      } catch (err) {
        return;
      }
      if (!match.winner) return;
      out.push({
        request: req,
        match,
        winner: match.winner,
        trace: match.trace
      });
    });
    out.sort((a, b) => {
      if (Math.abs(a.winner.scoreM - b.winner.scoreM) > 10) return a.winner.scoreM - b.winner.scoreM;
      return b.winner.rating - a.winner.rating;
    });
    return out;
  }

  function estimateTrip(s, pickupPlace, dropPlace, vehicle) {
    s = s || state;
    const p = placeNodeId(pickupPlace || s.passenger.draft.pickup);
    const d = placeNodeId(dropPlace || s.passenger.draft.drop);
    if (!p || !d || p === d) return null;
    const path = City.shortestPath(p, d);
    if (!path) return null;
    const km = path.km;
    const v = vehicle === '4W' ? '4W' : '2W';
    const fare = Math.round(10 + (v === '4W' ? 6 : 4) * km);
    const autoFare = Math.round(30 + 14 * km);
    return {
      km,
      fare,
      autoFare,
      savings: Math.max(0, autoFare - fare),
      etaMin: Math.max(2, Math.round((km / 20) * 60))
    };
  }

  function otpFor(requestId, offerId) {
    const input = String(requestId || '') + '|' + String(offerId || '');
    let n = 7;
    for (let i = 0; i < input.length; i += 1) n = (n * 31 + input.charCodeAt(i)) % 9000;
    return String(1000 + Math.abs(n));
  }

  function remainingMs(s, request) {
    s = s || state;
    const req = request || currentPassengerRequest(s);
    if (!req || !req.deadlineAt || req.status !== STATUS.SEARCHING) return 0;
    return Math.max(0, req.deadlineAt - nowMs());
  }

  function canTransition(from, to) {
    return !!(TRANSITIONS[from] && TRANSITIONS[from].includes(to));
  }

  function transition(req, to, detail) {
    const from = req.status;
    if (!canTransition(from, to)) return false;
    req.status = to;
    req.statusHistory = req.statusHistory || [];
    req.statusHistory.push({
      from,
      to,
      at: nowMs(),
      detail: detail || ''
    });
    return true;
  }

  /* ---------------------------------------------------------------------
     Store mechanics
     --------------------------------------------------------------------- */
  function safeStorage() {
    if (storage !== null) return storage;
    try {
      const test = '__cp_test__';
      global.localStorage.setItem(test, '1');
      global.localStorage.removeItem(test);
      storage = global.localStorage;
    } catch (err) {
      storage = false;
    }
    return storage;
  }

  function readStored() {
    const ls = safeStorage();
    if (!ls) return null;
    try {
      const raw = ls.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.schema !== SCHEMA) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function save() {
    const ls = safeStorage();
    if (!ls) return;
    try {
      ls.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      /* Quota/privacy mode: the in-memory store still works. */
    }
  }

  function publishRemote() {
    if (!channel) return;
    try {
      channel.postMessage({ type: 'state', state: state, at: nowMs() });
    } catch (err) {
      /* Channel closed — no problem. */
    }
  }

  function eventMessage(message, tone) {
    return {
      id: 'ev_' + nowMs() + '_' + Math.random().toString(36).slice(2, 7),
      message: message,
      tone: tone || 'ok',
      at: nowMs()
    };
  }

  function note(message, tone) {
    state.lastEvent = eventMessage(message, tone);
  }

  function notify(meta) {
    const snapshot = state;
    listeners.slice().forEach((fn) => {
      try { fn(snapshot, meta || {}); } catch (err) {
        if (global.console) console.error('[CampusPool] subscriber failed', err);
      }
    });
  }

  function initChannel() {
    // A Browser-only convenience. Node keeps the store as a pure module.
    if (typeof global.window === 'undefined' ||
        typeof global.BroadcastChannel !== 'function') return;
    try {
      channel = new global.BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        const data = event && event.data;
        if (!data || data.type !== 'state' || !data.state || data.state.schema !== SCHEMA) return;
        if (data.state.revision <= state.revision) return;
        state = data.state;
        notify({ remote: true });
      };
    } catch (err) {
      channel = null;
    }
  }

  function hydrate() {
    const stored = readStored();
    if (stored) {
      state = stored;
      // Keep the most recent seeded offer colours/labels if an older stored
      // copy is missing additions we rely on. Schema checks above protect us.
      if (!state.settings) state.settings = defaultState().settings;
      if (!state.passenger || !state.passenger.draft) {
        const d = defaultState();
        state.passenger = d.passenger;
      }
      if (!state.rider || !state.rider.draft) {
        const d = defaultState();
        state.rider = d.rider;
      }
      return;
    }
    state = defaultState();
  }

  function commit(action, result) {
    state.revision += 1;
    state.updatedAt = nowMs();
    save();
    publishRemote();
    notify({ remote: false, action: action.type });
    return result;
  }

  /* ---------------------------------------------------------------------
     Request helpers
     --------------------------------------------------------------------- */
  function armDeadline(req) {
    const realMs = state.settings.searchTimeoutSec * 1000 / Math.max(0.1, state.settings.demoSpeed);
    req.deadlineAt = nowMs() + realMs;
    req.searchTimeoutSec = state.settings.searchTimeoutSec;
    req.searchSpeed = state.settings.demoSpeed;
  }

  function passengerPreferences() {
    const draft = state.passenger.draft;
    return {
      vehicle: draft.vehicle,
      womenOnly: !!draft.womenOnly,
      sameDepartment: !!draft.sameDepartment,
      sameHostel: !!draft.sameHostel,
      department: passengerProfile(state).dept,
      hostel: passengerProfile(state).hostel
    };
  }

  function buildPassengerRequest() {
    const draft = state.passenger.draft;
    const profile = passengerProfile(state);
    const pickup = placeNodeId(draft.pickup);
    const drop = placeNodeId(draft.drop);
    const id = 'RQ' + String(state.nextRequestNo).padStart(2, '0') + '_' + nowMs().toString(36).slice(-4);
    state.nextRequestNo += 1;
    const time = draft.mode === 'now' ? state.clockMin : City.parseTime(draft.time);
    return {
      id,
      name: profile.name,
      pickup,
      drop,
      pickupLabel: placeLabel(draft.pickup),
      dropLabel: placeLabel(draft.drop),
      time,
      timeLabel: City.formatTime(time),
      seats: draft.seats,
      rating: profile.rating,
      department: profile.dept,
      hostel: profile.hostel,
      gender: profile.gender,
      preference: passengerPreferences(),
      color: '#f8fafc',
      source: 'passenger',
      ownerProfileId: profile.id,
      status: STATUS.DRAFT,
      createdAt: nowMs(),
      deadlineAt: null,
      statusHistory: []
    };
  }

  function validatePassengerDraft() {
    const draft = state.passenger.draft;
    const pickup = placeNodeId(draft.pickup);
    const drop = placeNodeId(draft.drop);
    if (!pickup) return { ok: false, error: 'Choose a pickup point from the list or tap the map.' };
    if (!drop) return { ok: false, error: 'Choose a drop point from the list or tap the map.' };
    if (pickup === drop) return { ok: false, error: 'Pickup and drop must be different points.' };
    const path = City.shortestPath(pickup, drop);
    if (!path) return { ok: false, error: 'No road route connects these two points.' };
    if (path.km < 0.3) return { ok: false, error: 'Trips must be at least 300 m to keep pooling useful.' };
    if (draft.mode === 'schedule' && !/^\d{2}:\d{2}$/.test(String(draft.time || ''))) {
      return { ok: false, error: 'Choose a valid scheduled departure time.' };
    }
    return { ok: true, km: path.km, pickup, drop };
  }

  function invalidatePassengerMatches() {
    /* Matches are derived on render; no cached result to clear. */
  }

  function clearPassengerSelection() {
    state.passenger.currentRequestId = null;
  }

  function driverAccept(requestId, offerId) {
    const req = state.requests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: 'That request no longer exists.' };
    if (req.status !== STATUS.SEARCHING) {
      return { ok: false, error: 'Already taken — first accept wins.' };
    }
    const offers = activeOffers(state);
    if (!offers.length) return { ok: false, error: 'No active ride offers right now.' };
    let match;
    try {
      match = Engine.match(req, offers, { searchRadius: 0.6, searchShape: 'bbox', topN: 3 });
    } catch (err) {
      return { ok: false, error: 'The request could not be matched.' };
    }
    const chosenId = offerId || (match.winner && match.winner.offerId);
    const winner = match.allRanked.find((r) => r.offerId === chosenId);
    if (!winner) {
      return { ok: false, error: 'That rider is not eligible for this request any more.' };
    }
    const offer = offers.find((o) => o.id === chosenId);
    if (!offer || offer.freeSeats < req.seats) {
      return { ok: false, error: 'Not enough free seats for this request.' };
    }

    if (!transition(req, STATUS.ACCEPTED, 'Rider accepted the request')) {
      return { ok: false, error: 'This request can no longer be accepted.' };
    }
    transition(req, STATUS.MATCHED, 'Match confirmed for both sides');
    transition(req, STATUS.PICKUP_PENDING, 'Rider navigation started');

    req.acceptedBy = chosenId;
    req.acceptedAt = nowMs();
    req.pickupStartedAt = nowMs();
    req.otp = otpFor(req.id, chosenId);
    req.matchedOffer = {
      offerId: chosenId,
      name: offer.name,
      vehicle: offer.vehicle,
      plate: offer.plate,
      rating: offer.rating,
      gender: offer.gender,
      color: offer.color,
      department: offer.department || '',
      hostel: offer.hostel || '',
      startNodeId: offer.startNodeId || City.resolvePoint(offer.start).id,
      destNodeId: offer.destNodeId || City.resolvePoint(offer.dest).id,
      startLabel: offer.startLabel,
      destLabel: offer.destLabel,
      Xa: { nodeId: winner.Xa.nodeId, order: winner.Xa.order, distanceM: winner.Xa.distanceM },
      Xb: { nodeId: winner.Xb.nodeId, order: winner.Xb.order, distanceM: winner.Xb.distanceM },
      scoreM: winner.scoreM,
      detourKm: winner.detourKm,
      fare: winner.fare,
      autoFare: winner.autoFare,
      savings: winner.savings,
      sharedKm: winner.sharedKm,
      departMin: Number.isFinite(offer.departMin) ? offer.departMin : City.parseTime(offer.departTime)
    };

    // First accept wins: reserve the seat immediately.
    if (chosenId === 'MY') {
      state.rider.freeSeats = Math.max(0, state.rider.freeSeats - req.seats);
      state.rider.acceptedRequestId = req.id;
      state.rider.otpInput = '';
      state.rider.otpError = '';
    } else {
      const seed = state.offers.find((o) => o.id === chosenId);
      if (seed) seed.freeSeats = Math.max(0, seed.freeSeats - req.seats);
    }

    if (state.passenger.currentRequestId === req.id) {
      note(offer.name + ' accepted your request. OTP ' + req.otp + ' is ready.', 'ok');
    } else {
      note('Ride accepted for ' + req.name + '. Seat reserved.', 'ok');
    }
    return { ok: true, request: req, winner };
  }

  /* ---------------------------------------------------------------------
     Action handlers
     --------------------------------------------------------------------- */
  const actions = {
    SET_VIEW_MODE() {
      /* View mode is intentionally per-tab in app.js; no shared state. */
      return { ok: true, silent: true };
    },

    OPEN_HOME() {
      return { ok: true, silent: true };
    },

    SET_PROFILE(payload) {
      const role = payload.role === 'rider' ? 'rider' : 'passenger';
      const profile = state.profiles.find((p) => p.id === payload.profileId);
      if (!profile) return { ok: false, error: 'Unknown demo profile.' };
      if (role === 'rider') {
        state.riderProfileId = profile.id;
        note('Rider profile switched to ' + profile.name + '.', 'ok');
      } else {
        state.passengerProfileId = profile.id;
        state.passenger.draft = state.passenger.draft || makePassengerDraft(state);
        note('Passenger profile switched to ' + profile.name + '.', 'ok');
      }
      return { ok: true, silent: true };
    },

    SET_PASSENGER_FIELD(payload) {
      const draft = state.passenger.draft;
      const field = payload.field;
      if (!(field in draft)) return { ok: false, error: 'Unknown passenger field.' };
      if (field === 'seats') {
        draft.seats = clamp(Number(payload.value) || 1, 1, 4);
      } else if (field === 'time') {
        draft.time = payload.value;
      } else if (field === 'mode') {
        draft.mode = payload.value === 'schedule' ? 'schedule' : 'now';
        if (draft.mode === 'schedule' && !draft.time) draft.time = City.formatTime(state.clockMin + 30);
      } else if (field === 'vehicle') {
        draft.vehicle = ['any', '2W', '4W'].includes(payload.value) ? payload.value : 'any';
      } else if (['womenOnly', 'sameDepartment', 'sameHostel'].includes(field)) {
        draft[field] = !!payload.value;
      } else {
        draft[field] = payload.value;
      }
      invalidatePassengerMatches();
      return { ok: true, silent: true };
    },

    SET_PASSENGER_PLACE(payload) {
      const draft = state.passenger.draft;
      const which = payload.which === 'drop' ? 'drop' : 'pickup';
      const place = payload.placeText != null
        ? placeFromText(payload.placeText)
        : (payload.pinned ? placeFromNode(payload.nodeId, true) : placeFromValue(payload.nodeId));
      draft[which] = place;
      invalidatePassengerMatches();
      return { ok: true, silent: true };
    },

    SWAP_PASSENGER_PLACES() {
      const draft = state.passenger.draft;
      const tmp = draft.pickup;
      draft.pickup = draft.drop;
      draft.drop = tmp;
      invalidatePassengerMatches();
      note('Pickup and drop swapped.', 'ok');
      return { ok: true };
    },

    SEND_REQUEST() {
      const validation = validatePassengerDraft();
      if (!validation.ok) return { ok: false, error: validation.error };
      if (state.passenger.currentRequestId) {
        const old = currentPassengerRequest(state);
        if (old && ![STATUS.CANCELLED, STATUS.EXPIRED, STATUS.COMPLETED].includes(old.status)) {
          return { ok: false, error: 'You already have an active request.' };
        }
      }
      const req = buildPassengerRequest();
      if (!transition(req, STATUS.SEARCHING, 'Request sent to matching riders')) {
        return { ok: false, error: 'Could not start the request.' };
      }
      armDeadline(req);
      state.requests.unshift(req);
      state.passenger.currentRequestId = req.id;
      note('Request sent. Nearby riders are being matched.', 'ok');
      return { ok: true, request: req };
    },

    CANCEL_REQUEST() {
      const req = currentPassengerRequest(state);
      if (!req) return { ok: false, error: 'No active request to cancel.' };
      if (req.status === STATUS.COMPLETED) return { ok: false, error: 'This ride is already complete.' };
      const previous = req.status;
      if (!transition(req, STATUS.CANCELLED, 'Cancelled by passenger')) {
        return { ok: false, error: 'This request cannot be cancelled now.' };
      }
      if (req.matchedOffer) {
        if (req.matchedOffer.offerId === 'MY') {
          state.rider.freeSeats = Math.min(state.rider.draft.seats, state.rider.freeSeats + req.seats);
          if (state.rider.acceptedRequestId === req.id) state.rider.acceptedRequestId = null;
        } else {
          const seed = state.offers.find((o) => o.id === req.matchedOffer.offerId);
          if (seed) seed.freeSeats += req.seats;
        }
      }
      clearPassengerSelection();
      note(previous === STATUS.PICKUP_PENDING || previous === STATUS.IN_RIDE
        ? 'Ride cancelled. The rider and passenger have been notified.'
        : 'Request cancelled.', 'ok');
      return { ok: true };
    },

    EXPIRE_REQUEST(payload) {
      const req = state.requests.find((r) => r.id === payload.requestId) || currentPassengerRequest(state);
      if (!req || req.status !== STATUS.SEARCHING) return { ok: true, silent: true };
      if (!req.deadlineAt || req.deadlineAt > nowMs()) return { ok: true, silent: true };
      if (!transition(req, STATUS.EXPIRED, 'Search timer ended')) return { ok: true, silent: true };
      note('No rider accepted in time. Try again, widen the radius, or schedule.', 'error');
      return { ok: true };
    },

    RETRY_SEARCH() {
      let req = currentPassengerRequest(state);
      if (!req) {
        // If the passenger cancelled or a previous request finished, a retry
        // simply sends the current draft again.
        return actions.SEND_REQUEST();
      }
      if (req.status === STATUS.SEARCHING) {
        armDeadline(req);
        note('Timer restarted. Asking riders again.', 'ok');
        return { ok: true };
      }
      if (!transition(req, STATUS.SEARCHING, 'Passenger retried the request')) {
        return { ok: false, error: 'This request cannot be retried.' };
      }
      armDeadline(req);
      req.acceptedBy = null;
      req.matchedOffer = null;
      note('Retry sent. Riders are being asked again.', 'ok');
      return { ok: true };
    },

    WIDEN_SEARCH() {
      const before = state.passenger.searchRadius;
      state.passenger.searchRadius = Math.round((before + 0.3) * 10) / 10;
      state.passenger.widenCount += 1;
      let req = currentPassengerRequest(state);
      if (req && [STATUS.EXPIRED, STATUS.CANCELLED].includes(req.status)) {
        if (transition(req, STATUS.SEARCHING, 'Search radius widened to ' + state.passenger.searchRadius + ' km')) {
          armDeadline(req);
          req.acceptedBy = null;
          req.matchedOffer = null;
        }
      } else if (!req) {
        note('Search radius widened to ' + state.passenger.searchRadius.toFixed(1) +
          ' km. Send the request to use it.', 'ok');
        return { ok: true };
      }
      note('Search widened to ' + state.passenger.searchRadius.toFixed(1) + ' km. Asking riders again.', 'ok');
      return { ok: true };
    },

    SCHEDULE_INSTEAD() {
      const req = currentPassengerRequest(state);
      if (req && req.status !== STATUS.COMPLETED) {
        transition(req, STATUS.CANCELLED, 'Passenger switched to a scheduled ride');
      }
      clearPassengerSelection();
      state.passenger.draft.mode = 'schedule';
      state.passenger.draft.time = City.formatTime(state.clockMin + 45);
      note('Switched to a scheduled ride. Choose a departure time.', 'ok');
      return { ok: true };
    },

    SIMULATE_ACCEPT() {
      const req = currentPassengerRequest(state);
      if (!req) return { ok: false, error: 'Send a request first.' };
      if (req.status !== STATUS.SEARCHING) return { ok: false, error: 'This request is no longer waiting.' };
      let match;
      try {
        match = Engine.match(req, activeOffers(state), passengerConfig(state));
      } catch (err) {
        return { ok: false, error: 'No match available.' };
      }
      if (!match.winner) return { ok: false, error: 'No eligible rider found yet. Widen the search or schedule.' };
      return driverAccept(req.id, match.winner.offerId);
    },

    SET_RIDER_FIELD(payload) {
      const draft = state.rider.draft;
      const field = payload.field;
      if (!(field in draft)) return { ok: false, error: 'Unknown rider field.' };
      if (field === 'seats') {
        const max = draft.vehicle === '2W' ? 1 : 4;
        draft.seats = clamp(Number(payload.value) || 1, 1, max);
        if (!state.rider.acceptedRequestId) state.rider.freeSeats = draft.seats;
      } else if (field === 'vehicle') {
        draft.vehicle = payload.value === '2W' ? '2W' : '4W';
        if (draft.vehicle === '2W') {
          draft.seats = 1;
          if (!state.rider.acceptedRequestId) state.rider.freeSeats = 1;
        } else if (!state.rider.acceptedRequestId) {
          draft.seats = Math.max(1, Math.min(4, state.rider.freeSeats || 2));
        }
      } else if (field === 'maxDetourKm') {
        draft.maxDetourKm = clamp(Number(payload.value) || 1.5, 0.5, 3);
      } else if (field === 'mode') {
        draft.mode = payload.value === 'schedule' ? 'schedule' : 'now';
        if (draft.mode === 'schedule' && !draft.time) draft.time = City.formatTime(state.clockMin + 15);
      } else if (field === 'time') {
        draft.time = payload.value;
      } else {
        draft[field] = payload.value;
      }
      return { ok: true, silent: true };
    },

    SET_RIDER_PLACE(payload) {
      const draft = state.rider.draft;
      const which = payload.which === 'dest' ? 'dest' : 'start';
      const place = payload.placeText != null
        ? placeFromText(payload.placeText)
        : (payload.pinned ? placeFromNode(payload.nodeId, true) : placeFromValue(payload.nodeId));
      draft[which] = place;
      return { ok: true, silent: true };
    },

    SWAP_RIDER_PLACES() {
      const draft = state.rider.draft;
      const tmp = draft.start;
      draft.start = draft.dest;
      draft.dest = tmp;
      note('Start and destination swapped.', 'ok');
      return { ok: true };
    },

    TOGGLE_ACCEPTING() {
      const rider = state.rider;
      if (!rider.accepting) {
        const start = placeNodeId(rider.draft.start);
        const dest = placeNodeId(rider.draft.dest);
        if (!start || !dest) return { ok: false, error: 'Set a valid start and destination first.' };
        if (start === dest) return { ok: false, error: 'Start and destination must be different.' };
        if (rider.freeSeats < 1) return { ok: false, error: 'You need at least one free seat to accept rides.' };
        rider.accepting = true;
        note('You are live. Requests along your route will appear here.', 'ok');
      } else {
        rider.accepting = false;
        note('You are offline. New requests will not be sent to you.', 'ok');
      }
      return { ok: true };
    },

    ACCEPT_REQUEST(payload) {
      return driverAccept(payload.requestId, payload.offerId || 'MY');
    },

    REJECT_REQUEST(payload) {
      const req = state.requests.find((r) => r.id === payload.requestId);
      if (!req) return { ok: false, error: 'That request no longer exists.' };
      if (req.status !== STATUS.SEARCHING) return { ok: false, error: 'Already taken — first accept wins.' };
      if (!state.rider.rejectedRequestIds.includes(req.id)) {
        state.rider.rejectedRequestIds.push(req.id);
      }
      if (transition(req, STATUS.REJECTED, 'Rejected by ' + riderProfile(state).name)) {
        transition(req, STATUS.OFFERED_TO_RIDER, 'Kept open for the next eligible rider');
        transition(req, STATUS.SEARCHING, 'Available to other riders');
      }
      note('Request declined. It stays visible to other eligible riders.', 'error');
      return { ok: true };
    },

    VERIFY_OTP_AND_START(payload) {
      const req = currentRiderRequest(state);
      if (!req) return { ok: false, error: 'No accepted ride to start.' };
      if (req.status !== STATUS.PICKUP_PENDING) return { ok: false, error: 'This ride cannot be started yet.' };
      const entered = String(payload.otp || '').trim();
      if (entered.length !== 4 || entered !== req.otp) {
        state.rider.otpError = 'That OTP does not match. Ask the passenger for the 4-digit code.';
        return { ok: false, error: state.rider.otpError };
      }
      if (!transition(req, STATUS.IN_RIDE, 'Pickup OTP verified — ride started')) {
        return { ok: false, error: 'This ride cannot move to in-ride.' };
      }
      req.rideStartedAt = nowMs();
      state.rider.otpError = '';
      state.rider.otpInput = '';
      note('OTP verified. Ride started.', 'ok');
      return { ok: true };
    },

    FILL_DEMO_OTP() {
      const req = currentRiderRequest(state);
      if (!req) return { ok: false, error: 'No accepted ride.' };
      state.rider.otpInput = req.otp;
      state.rider.otpError = '';
      return { ok: true, silent: true };
    },

    START_RIDE_PASSENGER_DEMO() {
      const req = currentPassengerRequest(state);
      if (!req) return { ok: false, error: 'No active ride.' };
      if (req.status !== STATUS.PICKUP_PENDING) return { ok: false, error: 'This ride cannot be started yet.' };
      if (!transition(req, STATUS.IN_RIDE, 'Demo passenger started the ride')) {
        return { ok: false, error: 'This ride cannot move to in-ride.' };
      }
      req.rideStartedAt = nowMs();
      note('Demo ride started. Watch the shared route progress.', 'ok');
      return { ok: true };
    },

    COMPLETE_RIDE() {
      const req = currentRiderRequest(state);
      if (!req) return { ok: false, error: 'No active ride.' };
      if (req.status !== STATUS.IN_RIDE) return { ok: false, error: 'Start the ride with the OTP first.' };
      if (!transition(req, STATUS.COMPLETED, 'Drop-off reached — fare split')) {
        return { ok: false, error: 'This ride cannot be completed.' };
      }
      req.completedAt = nowMs();
      state.history.unshift({
        id: req.id,
        passenger: req.name,
        rider: req.matchedOffer ? req.matchedOffer.name : riderProfile(state).name,
        fare: req.matchedOffer ? req.matchedOffer.fare : 0,
        at: req.completedAt
      });
      note('Ride completed. Fare split is ready for review.', 'ok');
      return { ok: true };
    },

    COMPLETE_RIDE_PASSENGER_DEMO() {
      const req = currentPassengerRequest(state);
      if (!req) return { ok: false, error: 'No active ride.' };
      if (req.status !== STATUS.IN_RIDE) return { ok: false, error: 'This ride has not started yet.' };
      if (!transition(req, STATUS.COMPLETED, 'Drop-off reached — demo completed')) {
        return { ok: false, error: 'This ride cannot be completed.' };
      }
      req.completedAt = nowMs();
      state.history.unshift({
        id: req.id,
        passenger: req.name,
        rider: req.matchedOffer ? req.matchedOffer.name : 'Campus rider',
        fare: req.matchedOffer ? req.matchedOffer.fare : 0,
        at: req.completedAt
      });
      note('Demo ride completed. Fare split and rating are ready.', 'ok');
      return { ok: true };
    },

    NEW_PASSENGER_RIDE() {
      clearPassengerSelection();
      state.passenger.draft.mode = 'now';
      state.passenger.draft.time = City.formatTime(state.clockMin + 30);
      note('Ready for a new request. Pickup and drop are kept for convenience.', 'ok');
      return { ok: true };
    },

    RATE_RIDE(payload) {
      const req = currentPassengerRequest(state);
      const value = clamp(Number(payload.value) || 0, 1, 5);
      if (!req || req.status !== STATUS.COMPLETED) return { ok: false, error: 'No completed ride to rate.' };
      req.ratingGiven = value;
      req.ratedAt = nowMs();
      note('Thanks — you rated the ride ' + value + ' star' + (value === 1 ? '' : 's') + '.', 'ok');
      return { ok: true };
    },

    CLEAR_RIDER_ACCEPTED() {
      const req = currentRiderRequest(state);
      if (req && req.status !== STATUS.COMPLETED) {
        return { ok: false, error: 'Complete or cancel the active ride first.' };
      }
      state.rider.acceptedRequestId = null;
      state.rider.otpInput = '';
      state.rider.otpError = '';
      state.rider.rating = 0;
      note('Back to listening for requests.', 'ok');
      return { ok: true };
    },

    ADD_RANDOM_REQUEST() {
      const samples = [
        { name: 'Kavya Nair', pickup: 'Hostel Block B', drop: 'Tech Park', time: '08:42' },
        { name: 'Aryan Bose', pickup: 'Central Library', drop: 'City Mall', time: '08:38' },
        { name: 'Mira Shah', pickup: 'Campus Main Gate', drop: 'Metro Station', time: '08:33' },
        { name: 'Neel Verma', pickup: 'Hostel Block A', drop: 'Central Library', time: '08:36' },
        { name: 'Tanya Dutta', pickup: 'Sports Complex', drop: 'Metro Station', time: '08:40' },
        { name: 'Jai Kapoor', pickup: 'Lake Layout', drop: 'Campus Main Gate', time: '08:44' }
      ];
      const sample = samples[state.nextRequestNo % samples.length];
      const pickup = placeFromValue(sample.pickup);
      const drop = placeFromValue(sample.drop);
      const id = 'QR' + String(state.nextRequestNo).padStart(2, '0');
      state.nextRequestNo += 1;
      const req = {
        id,
        name: sample.name,
        pickup: pickup.nodeId,
        drop: drop.nodeId,
        pickupLabel: pickup.label,
        dropLabel: drop.label,
        time: City.parseTime(sample.time),
        timeLabel: sample.time,
        seats: 1,
        rating: 4.3 + (state.nextRequestNo % 5) / 10,
        department: 'Computer Science',
        hostel: 'Hostel Block B',
        gender: state.nextRequestNo % 2 ? 'F' : 'M',
        preference: { vehicle: 'any', womenOnly: false },
        color: '#f8fafc',
        source: 'generated',
        status: STATUS.DRAFT,
        createdAt: nowMs(),
        deadlineAt: null,
        statusHistory: []
      };
      transition(req, STATUS.SEARCHING, 'Added by demo control');
      state.requests.unshift(req);
      note('Added a new passenger request from ' + req.name + '.', 'ok');
      return { ok: true };
    },

    SET_SETTING(payload) {
      if (!payload || !payload.key) return { ok: false, error: 'Unknown setting.' };
      if (payload.key === 'searchTimeoutSec') {
        state.settings.searchTimeoutSec = clamp(Number(payload.value) || 150, 120, 180);
        return { ok: true, silent: true };
      }
      if (payload.key === 'demoSpeed') {
        const oldSpeed = Math.max(0.1, state.settings.demoSpeed);
        const nextSpeed = [1, 5, 20].includes(Number(payload.value)) ? Number(payload.value) : 1;
        state.settings.demoSpeed = nextSpeed;
        const now = nowMs();
        state.requests.forEach((req) => {
          if (req.status === STATUS.SEARCHING && req.deadlineAt) {
            const remaining = Math.max(0, req.deadlineAt - now);
            req.deadlineAt = now + remaining * oldSpeed / nextSpeed;
            req.searchSpeed = nextSpeed;
          }
        });
        return { ok: true, silent: true };
      }
      return { ok: false, error: 'Unknown setting.' };
    },

    RESET_DEMO() {
      state = defaultState();
      save();
      publishRemote();
      note('Demo data reset to the seeded morning campus.', 'ok');
      notify({ remote: false, action: 'RESET_DEMO' });
      return { ok: true };
    }
  };

  /* ---------------------------------------------------------------------
     Public dispatch
     --------------------------------------------------------------------- */
  function dispatch(action) {
    if (!action || !action.type) return { ok: false, error: 'Missing action type.' };
    if (action.type === 'RESET_DEMO') return actions.RESET_DEMO();
    const handler = actions[action.type];
    if (!handler) return { ok: false, error: 'Unknown action: ' + action.type };
    let result;
    try {
      result = handler(action.payload || action);
    } catch (err) {
      if (global.console) console.error('[CampusPool] action failed', action.type, err);
      return { ok: false, error: 'Something went wrong: ' + err.message };
    }
    if (!result) result = { ok: true };
    if (result.ok && !result.silent) {
      commit(action, result);
    } else if (result.ok && result.silent) {
      state.revision += 1;
      state.updatedAt = nowMs();
      save();
      publishRemote();
      notify({ remote: false, action: action.type, silent: true });
    }
    return result;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((listener) => listener !== fn);
    };
  }

  function getState() {
    return state;
  }

  function reset() {
    return dispatch({ type: 'RESET_DEMO' });
  }

  /* ---------------------------------------------------------------------
     Bootstrap
     --------------------------------------------------------------------- */
  hydrate();
  initChannel();

  // Another tab may write while this one is sleeping. Pick up the newer state
  // whenever the tab regains focus.
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('focus', () => {
      const stored = readStored();
      if (stored && stored.revision > state.revision) {
        state = stored;
        notify({ remote: true });
      }
    });
  }

  const Store = {
    SCHEMA,
    STATUS,
    STATUS_COPY,
    TRANSITIONS,
    STORAGE_KEY,
    getState,
    subscribe,
    dispatch,
    reset,
    canTransition,
    helpers: {
      placeFromNode,
      placeFromValue,
      placeFromText,
      placeLabel,
      placeNodeId,
      profileById,
      passengerProfile,
      riderProfile,
      myOffer,
      activeOffers,
      currentPassengerRequest,
      currentRiderRequest,
      passengerConfig,
      requestMatches,
      riderCandidates,
      estimateTrip,
      otpFor,
      remainingMs,
      riderPlate,
      landmarkForNode
    }
  };

  global.CP = global.CP || {};
  global.CP.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
