/* ==========================================================================
   Campus Pool — app.js
   Passenger / rider product prototype.

   The UI is a pure projection of the shared store: every screen reads from
   Store.getState(), and every mutation goes through Store.dispatch(). The
   split-view phones therefore stay in sync, and two browser tabs stay in
   sync through the store's BroadcastChannel bridge.

   The canvas renderer below is app-specific and intentionally separate from
   the algorithm demo's renderer. It only draws derived state; matching is
   always delegated to the pure engine via store helpers.
   ========================================================================== */
(function (global) {
  'use strict';

  const City = global.CP && global.CP.City;
  const Store = global.CP && global.CP.Store;
  const Scenarios = global.CP && global.CP.Scenarios;

  if (!City || !Store || !Scenarios) {
    throw new Error('Campus Pool app requires city.js, engine.js, scenarios.js and store.js.');
  }

  const H = Store.helpers;
  const STATUS = Store.STATUS;
  const LANDMARK_NAMES = City.LANDMARKS.map((l) => l.name);
  const REDUCED_MOTION = !!(global.matchMedia &&
    global.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const ui = {
    screen: 'welcome',
    mode: 'split',
    role: 'passenger',
    welcomeRole: 'passenger',
    pinTarget: null,          // { role, which }
    modal: null,              // { type, data }
    focusToken: null,
    toastIds: new Set(),
    lastEventId: null,
    otpValue: '',
    otpError: '',
    mapSpecs: new Map(),
    lastFocus: null
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ---------------------------------------------------------------------
     Small formatting helpers
     --------------------------------------------------------------------- */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2)
      .map((part) => part[0] || '').join('').toUpperCase();
  }

  function money(n) {
    return '₹' + Math.max(0, Math.round(Number(n) || 0));
  }

  function minsLabel(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    return m < 1 ? '<1 min' : m + ' min';
  }

  function countdownText(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }

  function vehicleLabel(vehicle) {
    return vehicle === '4W' ? 'Four-wheeler' : vehicle === '2W' ? 'Two-wheeler' : 'Any vehicle';
  }

  function statusCopy(status) {
    return Store.STATUS_COPY[status] || status;
  }

  function currentClock(s) {
    return City.formatTime(s.clockMin);
  }

  function profileFor(s, role) {
    return role === 'rider' ? H.riderProfile(s) : H.passengerProfile(s);
  }

  function requestForRole(s, role) {
    return role === 'rider' ? H.currentRiderRequest(s) : H.currentPassengerRequest(s);
  }

  function avatar(person, extra) {
    const verified = person && person.verified !== false
      ? '<span class="verified" aria-hidden="true">✓</span>' : '';
    return '<span class="avatar ' + (extra || '') + '" aria-hidden="true">' +
      esc(initials(person && person.name)) + verified + '</span>';
  }

  function stars(rating) {
    return '<span aria-label="' + esc(rating) + ' out of 5">★ ' + Number(rating || 4.5).toFixed(1) + '</span>';
  }

  /* ---------------------------------------------------------------------
     Inline icon vocabulary. No external assets are used anywhere.
     --------------------------------------------------------------------- */
  const ICONS = {
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
    car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15.5c0-1.4 1.1-2.5 2.5-2.5h11c1.4 0 2.5 1.1 2.5 2.5V18H4v-2.5Z"/><path d="M6.8 13 8.3 9h7.4l1.5 4"/><circle cx="7.7" cy="17.3" r="1.2"/><circle cx="16.3" cy="17.3" r="1.2"/></svg>',
    bike: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M8.5 17h4l3-7h3M12.5 17l-3-7H7M14 7h4"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5.5c0 4.2 2.9 7.3 7 9.5 4.1-2.2 7-5.3 7-9.5V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4.3L9.5 5.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4.3l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.2-.8.2-1.2Z"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 11 8-7 8 7"/><path d="M6.5 9.5V20h11V9.5M10 20v-5h4v5"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v5h5"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h3l1.2 4.2-2 1.5a13 13 0 0 0 5.6 5.6l1.5-2 4.2 1.2v3c0 1.4-1.1 2.5-2.5 2.5A15.5 15.5 0 0 1 4.5 6C4.5 4.6 5.6 3.5 7 3.5Z"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="m8.2 10.9 7.6-4.1M8.2 13.1l7.6 4.1"/></svg>',
    sos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17.5v.1"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 6.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6-5.7 6-11a6 6 0 1 0-12 0c0 5.3 6 11 6 11Z"/><circle cx="12" cy="10" r="2.2"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8 3v5M16 3v5"/></svg>',
    seat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.5h8.5A2.5 2.5 0 0 1 18 7v5H7V4.5Z"/><path d="M7 12v7.5M18 12v7.5M9.5 16h6"/></svg>',
    rupee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 5h10M7 9h10M15.5 5c0 4.5-2.5 6-6.5 6h-2l8 8"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.5v.1"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17.5v.1"/></svg>',
    route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h4a3 3 0 0 0 3-3V9M15 6h1"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5M3 17l9 5 9-5"/></svg>'
  };

  function icon(name, cls) {
    return '<span class="cp-icon ' + (cls || '') + '" aria-hidden="true">' + (ICONS[name] || '') + '</span>';
  }

  /* ---------------------------------------------------------------------
     Toasts, live announcements and action plumbing
     --------------------------------------------------------------------- */
  function live(message) {
    const el = $('#liveAnnounce');
    if (!el) return;
    el.textContent = '';
    global.setTimeout(() => { el.textContent = message; }, 30);
  }

  function toast(message, tone) {
    const host = $('#toastHost');
    if (!host || !message) return;
    const node = document.createElement('div');
    node.className = 'toast' + (tone === 'error' ? ' error' : '');
    node.innerHTML = '<span class="dot" aria-hidden="true"></span><span>' + esc(message) + '</span>';
    host.appendChild(node);
    const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    ui.toastIds.add(id);
    while (host.children.length > 2) host.removeChild(host.firstElementChild);
    global.setTimeout(() => {
      if (!node.isConnected) return;
      node.classList.add('out');
      global.setTimeout(() => { if (node.isConnected) node.remove(); ui.toastIds.delete(id); }, 260);
    }, 3300);
  }

  function syncEventToast(s, force) {
    const ev = s.lastEvent;
    if (!ev || !ev.id || (!force && ev.id === ui.lastEventId)) return;
    ui.lastEventId = ev.id;
    toast(ev.message, ev.tone);
  }

  function focusToken(el) {
    if (!el || !el.dataset) return null;
    if (el.dataset.focusKey) return { kind: 'key', value: el.dataset.focusKey };
    if (el.id) return { kind: 'id', value: el.id };
    if (el.dataset.action) return { kind: 'action', value: el.dataset.action };
    return null;
  }

  function restoreFocus(token) {
    if (!token) return;
    let el = null;
    if (token.kind === 'key') el = $('[data-focus-key="' + token.value + '"]');
    else if (token.kind === 'id') el = document.getElementById(token.value);
    else if (token.kind === 'action') el = $('[data-action="' + token.value + '"]:not([disabled])');
    if (el && typeof el.focus === 'function') {
      try { el.focus({ preventScroll: true }); } catch (err) { el.focus(); }
    }
  }

  function run(action, opts) {
    opts = opts || {};
    const active = document.activeElement;
    ui.focusToken = opts.focusToken || focusToken(active);
    const result = Store.dispatch(action);
    if (!result.ok) {
      // Failed actions do not commit, so render explicitly to show any local
      // error state the caller may have set.
      if (opts.rerender) render();
      if (result.error) toast(result.error, 'error');
      ui.focusToken = null;
    }
    return result;
  }

  /* ---------------------------------------------------------------------
     Canvas city map
     --------------------------------------------------------------------- */
  const MAP_PAD = 18;
  const MAP_KEY_LABELS = new Set(['Campus Main Gate', 'Hostel Block A', 'Hostel Block B',
    'Central Library', 'Metro Station', 'City Mall', 'Tech Park']);

  const MAP_COLORS = {
    bg: '#08111f',
    block: '#0d1a2c',
    blockAlt: '#101f33',
    park: '#0c2825',
    water: '#0b2337',
    local: '#223349',
    arterial: '#334b67',
    highway: '#45617f',
    label: '#7890a8',
    route: '#34d399',
    routeGlow: 'rgba(52,211,153,.22)',
    cyan: '#22d3ee',
    indigo: '#818cf8',
    pickup: '#f8fafc',
    drop: '#d7e3ef',
    gold: '#fbbf24',
    red: '#ef4444'
  };

  const PARK_CELLS = new Set(['0,3', '0,4', '1,4', '5,0', '6,0', '7,2', '10,5', '12,7', '3,2']);
  const WATER_CELLS = new Set(['0,5', '12,2']);

  function hash2(x, y) {
    let h = x * 374761393 + y * 668265263;
    h = (h ^ (h >> 13)) * 1274126177;
    return (h ^ (h >> 16)) >>> 0;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function mapView(w, h) {
    const scale = Math.min((w - MAP_PAD * 2) / City.GRID_W, (h - MAP_PAD * 2) / City.GRID_H);
    return {
      scale: Math.max(1, scale),
      ox: (w - City.GRID_W * scale) / 2,
      oy: (h - City.GRID_H * scale) / 2,
      w,
      h
    };
  }

  function toMapScreen(view, x, y) {
    return { x: view.ox + x * view.scale, y: view.oy + y * view.scale };
  }

  function drawMapLabel(ctx, text, x, y, opts) {
    opts = opts || {};
    const font = (opts.bold ? '800 ' : '600 ') + (opts.size || 7) + 'px system-ui, sans-serif';
    ctx.save();
    ctx.font = font;
    ctx.textBaseline = 'middle';
    const padX = 4;
    const padY = 3;
    const width = Math.min(opts.maxWidth || 120, ctx.measureText(text).width + padX * 2);
    const height = (opts.size || 7) + padY * 2;
    let left = x;
    if (opts.align === 'right') left = x - width;
    if (opts.align === 'center') left = x - width / 2;
    const top = y - height / 2;
    ctx.fillStyle = opts.bg || 'rgba(9,18,32,.86)';
    roundRect(ctx, left, top, width, height, 4);
    ctx.fill();
    ctx.fillStyle = opts.color || '#dbe7f3';
    ctx.textAlign = 'left';
    ctx.fillText(text, left + padX, y + 0.3, width - padX * 2);
    ctx.restore();
    return { left, top, width, height };
  }

  function drawMapBase(ctx, view, spec) {
    const { w, h } = view;
    ctx.fillStyle = MAP_COLORS.bg;
    ctx.fillRect(0, 0, w, h);

    // Atmospheric wash.
    const wash = ctx.createRadialGradient(w * .3, h * .2, 0, w * .3, h * .2, Math.max(w, h) * .9);
    wash.addColorStop(0, 'rgba(16,185,129,.08)');
    wash.addColorStop(.55, 'rgba(34,211,238,.025)');
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);

    // City blocks.
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 13; x += 1) {
        const key = x + ',' + y;
        const a = toMapScreen(view, x + .07, y + .07);
        const b = toMapScreen(view, x + .93, y + .93);
        let fill = MAP_COLORS.block;
        if (PARK_CELLS.has(key)) fill = MAP_COLORS.park;
        else if (WATER_CELLS.has(key)) fill = MAP_COLORS.water;
        else if (hash2(x, y) % 4 === 0) fill = MAP_COLORS.blockAlt;
        ctx.fillStyle = fill;
        roundRect(ctx, a.x, a.y, b.x - a.x, b.y - a.y, Math.max(1.5, view.scale * .02));
        ctx.fill();
      }
    }

    // Roads, grouped by class so the strokes are cheap.
    const groups = { local: [], arterial: [], highway: [] };
    City.geoEdges.forEach((edge) => {
      const a = City.nodes.get(edge.a);
      const b = City.nodes.get(edge.b);
      if (a && b) groups[edge.type].push([a, b]);
    });
    const widths = { local: 1.25, arterial: 2.1, highway: 3.1 };
    const colors = { local: MAP_COLORS.local, arterial: MAP_COLORS.arterial, highway: MAP_COLORS.highway };
    ['local', 'arterial', 'highway'].forEach((type) => {
      ctx.beginPath();
      groups[type].forEach(([a, b]) => {
        const p = toMapScreen(view, a.x, a.y);
        const q = toMapScreen(view, b.x, b.y);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      });
      ctx.lineCap = 'round';
      ctx.strokeStyle = colors[type];
      ctx.lineWidth = widths[type];
      ctx.stroke();
    });

    // Landmark dots and a few labels.
    City.LANDMARKS.forEach((lm) => {
      const p = toMapScreen(view, lm.x, lm.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.2, view.scale * .06), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(226,236,247,.72)';
      ctx.fill();
      if (MAP_KEY_LABELS.has(lm.name)) {
        ctx.font = '600 6.5px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(143,166,187,.8)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(lm.short, p.x + 4, p.y + 5);
      }
    });

    // Scale bar.
    ctx.save();
    const barX = 10;
    const barY = h - 10;
    const unit = view.scale;
    ctx.strokeStyle = 'rgba(148,163,184,.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(barX, barY);
    ctx.lineTo(barX + unit, barY);
    ctx.stroke();
    ctx.fillStyle = 'rgba(148,163,184,.65)';
    ctx.font = '600 6px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('250 m', barX, barY - 2);
    ctx.restore();
  }

  function drawPath(ctx, view, nodeIds, opts) {
    if (!nodeIds || nodeIds.length < 2) return;
    opts = opts || {};
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    nodeIds.forEach((nodeId, i) => {
      const node = City.nodes.get(nodeId);
      if (!node) return;
      const p = toMapScreen(view, node.x, node.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    if (opts.glow) {
      ctx.strokeStyle = opts.glow;
      ctx.lineWidth = (opts.width || 3) + (opts.glowWidth || 5);
      ctx.stroke();
    }
    ctx.strokeStyle = opts.color || MAP_COLORS.route;
    ctx.lineWidth = opts.width || 2.2;
    if (opts.dash) ctx.setLineDash(opts.dash);
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    ctx.stroke();
    ctx.restore();
  }

  function drawPoint(ctx, view, nodeId, kind, time, label) {
    const node = City.resolvePoint(nodeId);
    if (!node) return;
    const p = toMapScreen(view, node.x, node.y);
    ctx.save();
    if (kind === 'pickup') {
      const pulse = REDUCED_MOTION ? .5 : (Math.sin(time / 450) + 1) / 2;
      const glow = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 13 + pulse * 4);
      glow.addColorStop(0, 'rgba(255,255,255,.55)');
      glow.addColorStop(.55, 'rgba(34,211,238,.22)');
      glow.addColorStop(1, 'rgba(34,211,238,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 13 + pulse * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.3, 0, Math.PI * 2);
      ctx.fillStyle = MAP_COLORS.pickup;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = '#0891b2';
      ctx.fill();
    } else if (kind === 'drop') {
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = MAP_COLORS.drop;
      ctx.lineWidth = 1.7;
      ctx.fillStyle = 'rgba(8,17,31,.75)';
      roundRect(ctx, -4, -4, 8, 8, 1.4);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'rider') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = MAP_COLORS.gold;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251,191,36,.35)';
      ctx.stroke();
    }
    ctx.restore();
    if (label) {
      drawMapLabel(ctx, label, p.x + 8, p.y - 10, {
        size: 6.5, bold: true, color: kind === 'rider' ? '#fde68a' : '#e2e8f0'
      });
    }
  }

  function pathPointAt(nodeIds, t) {
    if (!nodeIds || !nodeIds.length) return null;
    if (nodeIds.length === 1 || t <= 0) {
      const only = City.nodes.get(nodeIds[0]);
      return only ? { x: only.x, y: only.y } : null;
    }
    if (t >= 1) {
      const last = City.nodes.get(nodeIds[nodeIds.length - 1]);
      return last ? { x: last.x, y: last.y } : null;
    }
    const pos = t * (nodeIds.length - 1);
    const i = Math.floor(pos);
    const f = pos - i;
    const a = City.nodes.get(nodeIds[i]);
    const b = City.nodes.get(nodeIds[i + 1]);
    if (!a || !b) return null;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }

  function rideGeometry(spec, time) {
    const req = spec.request;
    if (!req || !req.matchedOffer) return null;
    const offer = req.matchedOffer;
    const start = offer.startNodeId;
    const dest = offer.destNodeId;
    if (!start || !dest) return null;
    const path = City.shortestPath(start, dest);
    if (!path) return null;
    const xaOrder = offer.Xa && offer.Xa.order ? offer.Xa.order - 1 : 0;
    const xbOrder = offer.Xb && offer.Xb.order ? offer.Xb.order - 1 : path.nodeIds.length - 1;
    const maxA = Math.min(Math.max(0, xaOrder), path.nodeIds.length - 1);
    const maxB = Math.min(Math.max(maxA, xbOrder), path.nodeIds.length - 1);
    let point = null;
    if (req.status === STATUS.IN_RIDE || req.status === STATUS.COMPLETED) {
      const started = req.rideStartedAt || req.acceptedAt || Date.now();
      const t = req.status === STATUS.COMPLETED ? 1 :
        Math.min(1, Math.max(0, (time - started) / 22000));
      const segment = path.nodeIds.slice(maxA, maxB + 1);
      point = pathPointAt(segment, t);
    } else {
      const accepted = req.acceptedAt || Date.now();
      const t = Math.min(1, Math.max(0, (time - accepted) / 18000));
      const segment = path.nodeIds.slice(0, maxA + 1);
      point = pathPointAt(segment, t);
    }
    return { path, point, xaOrder: maxA, xbOrder: maxB, offer };
  }

  function drawAppMap(canvas, spec, time) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const wantW = Math.round(rect.width * dpr);
    const wantH = Math.round(rect.height * dpr);
    if (canvas.width !== wantW || canvas.height !== wantH) {
      canvas.width = wantW;
      canvas.height = wantH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const view = mapView(rect.width, rect.height);
    drawMapBase(ctx, view, spec);

    // Search radius, drawn as a translucent ring around both request points.
    if (spec.showArea) {
      const radiusUnits = (spec.searchRadius || .6) / City.UNIT_KM;
      [spec.pickup, spec.drop].forEach((point, i) => {
        const node = City.resolvePoint(point);
        if (!node) return;
        const p = toMapScreen(view, node.x, node.y);
        const r = radiusUnits * view.scale;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? 'rgba(34,211,238,.10)' : 'rgba(129,140,248,.09)';
        ctx.fill();
        ctx.strokeStyle = i === 0 ? 'rgba(34,211,238,.35)' : 'rgba(129,140,248,.30)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }

    // Other active offers as faint route possibilities.
    (spec.offers || []).forEach((offer) => {
      const path = City.shortestPath(offer.start, offer.dest);
      if (path) drawPath(ctx, view, path.nodeIds, {
        color: offer.color || MAP_COLORS.route, width: 1.2, alpha: .18
      });
      const node = City.resolvePoint(offer.start);
      if (node) {
        const p = toMapScreen(view, node.x, node.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = offer.color || MAP_COLORS.route;
        ctx.globalAlpha = .55;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });

    // Primary route.
    if (spec.route) {
      drawPath(ctx, view, spec.route, {
        color: spec.routeColor || MAP_COLORS.route,
        glow: spec.routeColor === MAP_COLORS.red ? 'rgba(239,68,68,.18)' : MAP_COLORS.routeGlow,
        glowWidth: 5,
        width: 2.3
      });
    }

    // Ride path + shared segment + moving rider.
    const ride = spec.ride ? rideGeometry(spec, time) : null;
    if (ride) {
      drawPath(ctx, view, ride.path.nodeIds, {
        color: 'rgba(148,163,184,.32)', width: 2.4
      });
      const shared = ride.path.nodeIds.slice(ride.xaOrder, ride.xbOrder + 1);
      drawPath(ctx, view, shared, {
        color: MAP_COLORS.gold, glow: 'rgba(251,191,36,.18)', glowWidth: 6, width: 2.8
      });
      if (ride.point) {
        drawPoint(ctx, view, null, 'rider', time);
        const p = toMapScreen(view, ride.point.x, ride.point.y);
        const pulse = REDUCED_MOTION ? .5 : (Math.sin(time / 340) + 1) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7 + pulse * 3, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(251,191,36,.32)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = MAP_COLORS.gold;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.7, 0, Math.PI * 2);
        ctx.fillStyle = '#78350f';
        ctx.fill();
        ctx.restore();
      }
    }

    if (spec.pickup) {
      drawPoint(ctx, view, spec.pickup, 'pickup', time,
        spec.pickupLabel && spec.showEndpointLabels ? spec.pickupLabel : 'Pickup');
    }
    if (spec.drop) {
      drawPoint(ctx, view, spec.drop, 'drop', time,
        spec.dropLabel && spec.showEndpointLabels ? spec.dropLabel : 'Drop');
    }

    // Active pin target.
    if (spec.pinTarget && spec.pinPoint) {
      const node = City.resolvePoint(spec.pinPoint);
      if (node) {
        const p = toMapScreen(view, node.x, node.y);
        ctx.save();
        ctx.strokeStyle = 'rgba(94,234,212,.8)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Small route result badge for the form screens.
    if (spec.badge) {
      drawMapLabel(ctx, spec.badge, 8, 12, {
        size: 7, bold: true, color: '#a7f3d0', bg: 'rgba(4,30,24,.86)',
        align: 'left'
      });
    }
  }

  function mapSpecFor(kind, s) {
    const now = Date.now();
    if (kind === 'passenger') {
      const req = H.currentPassengerRequest(s);
      const pin = ui.pinTarget && ui.pinTarget.role === 'passenger' ? ui.pinTarget : null;
      if (req) {
        const path = City.shortestPath(req.pickup, req.drop);
        const ride = [STATUS.PICKUP_PENDING, STATUS.MATCHED, STATUS.ACCEPTED, STATUS.IN_RIDE, STATUS.COMPLETED].includes(req.status);
        return {
          kind,
          pickup: req.pickup,
          drop: req.drop,
          pickupLabel: req.pickupLabel,
          dropLabel: req.dropLabel,
          showEndpointLabels: true,
          route: path ? path.nodeIds : null,
          routeColor: req.status === STATUS.EXPIRED || req.status === STATUS.CANCELLED ? MAP_COLORS.red : MAP_COLORS.route,
          showArea: req.status === STATUS.SEARCHING,
          searchRadius: s.passenger.searchRadius,
          offers: req.status === STATUS.SEARCHING
            ? H.activeOffers(s).slice(0, 7).map((o) => ({
              start: o.start, dest: o.dest, color: o.color
            })) : [],
          ride: ride ? { request: req, time: now } : null,
          badge: req.status === STATUS.SEARCHING
            ? 'Searching ' + s.passenger.searchRadius.toFixed(1) + ' km radius'
            : null
        };
      }
      const draft = s.passenger.draft;
      const path = City.shortestPath(draft.pickup, draft.drop);
      return {
        kind,
        pickup: draft.pickup && H.placeNodeId(draft.pickup),
        drop: draft.drop && H.placeNodeId(draft.drop),
        pickupLabel: H.placeLabel(draft.pickup),
        dropLabel: H.placeLabel(draft.drop),
        showEndpointLabels: true,
        route: path ? path.nodeIds : null,
        pinTarget: pin ? pin.which : null,
        pinPoint: pin ? (pin.which === 'drop' ? draft.drop : draft.pickup) : null,
        badge: path ? City.formatKm(path.km) + ' · ' + minsLabel(path.km / 20 * 60) : null
      };
    }

    if (kind === 'rider') {
      const pin = ui.pinTarget && ui.pinTarget.role === 'rider' ? ui.pinTarget : null;
      const req = H.currentRiderRequest(s);
      if (req) {
        return {
          kind,
          pickup: req.pickup,
          drop: req.drop,
          pickupLabel: req.pickupLabel,
          dropLabel: req.dropLabel,
          showEndpointLabels: true,
          ride: { request: req, time: now },
          route: null
        };
      }
      const draft = s.rider.draft;
      const path = City.shortestPath(draft.start, draft.dest);
      return {
        kind,
        pickup: H.placeNodeId(draft.start),
        drop: H.placeNodeId(draft.dest),
        pickupLabel: H.placeLabel(draft.start),
        dropLabel: H.placeLabel(draft.dest),
        showEndpointLabels: true,
        route: path ? path.nodeIds : null,
        pinTarget: pin ? pin.which : null,
        pinPoint: pin ? (pin.which === 'dest' ? draft.dest : draft.start) : null,
        badge: path ? City.formatKm(path.km) : null
      };
    }
    return { kind };
  }

  function mountMaps(s) {
    ui.mapSpecs = new Map();
    $$('[data-app-map]').forEach((canvas) => {
      const spec = mapSpecFor(canvas.dataset.appMap, s);
      spec.showEndpointLabels = spec.showEndpointLabels !== false;
      ui.mapSpecs.set(canvas, spec);
    });
  }

  function mapAnimationLoop(time) {
    if (!document.hidden) {
      ui.mapSpecs.forEach((spec, canvas) => {
        if (!canvas.isConnected) {
          ui.mapSpecs.delete(canvas);
          return;
        }
        drawAppMap(canvas, spec, time);
      });
    }
    global.requestAnimationFrame(mapAnimationLoop);
  }

  function mapClick(canvas, clientX, clientY) {
    const kind = canvas.dataset.appMap;
    const role = kind === 'passenger' ? 'passenger' : 'rider';
    const which = ui.pinTarget && ui.pinTarget.role === role
      ? ui.pinTarget.which
      : (role === 'passenger' ? 'pickup' : 'start');
    const rect = canvas.getBoundingClientRect();
    const view = mapView(rect.width, rect.height);
    const x = (clientX - rect.left - view.ox) / view.scale;
    const y = (clientY - rect.top - view.oy) / view.scale;
    if (x < -1 || y < -1 || x > City.GRID_W + 1 || y > City.GRID_H + 1) return;
    const node = City.snapPoint(x, y);
    if (!node) {
      toast('That point is outside the campus road network.', 'error');
      return;
    }
    ui.pinTarget = null;
    if (role === 'passenger') {
      run({ type: 'SET_PASSENGER_PLACE', payload: { which, nodeId: node.id, pinned: true } });
      toast('Pinned ' + which + ' to the nearest road.', 'ok');
    } else {
      const target = which === 'dest' ? 'dest' : 'start';
      run({ type: 'SET_RIDER_PLACE', payload: { which: target, nodeId: node.id, pinned: true } });
      toast('Pinned ' + (target === 'start' ? 'start' : 'destination') + ' to the nearest road.', 'ok');
    }
  }

  /* ---------------------------------------------------------------------
     Top bar + welcome / entry experience
     --------------------------------------------------------------------- */
  function renderTopbar(s) {
    const host = $('#topSession');
    if (!host) return;
    const app = ui.screen === 'app';
    const viewSwitch =
      '<div class="segmented view-switch" role="group" aria-label="Phone view">' +
        '<button type="button" data-action="set-mode" data-mode="single" data-focus-key="mode-single" aria-pressed="' + (ui.mode === 'single') + '">Single phone</button>' +
        '<button type="button" data-action="set-mode" data-mode="split" data-focus-key="mode-split" aria-pressed="' + (ui.mode === 'split') + '">Split view</button>' +
      '</div>';
    const roleSwitch = app && ui.mode === 'single'
      ? '<div class="segmented role-switch" role="group" aria-label="Active phone role">' +
          '<button type="button" data-action="set-role" data-role="passenger" data-focus-key="role-passenger" aria-pressed="' + (ui.role === 'passenger') + '">Passenger</button>' +
          '<button type="button" data-action="set-role" data-role="rider" data-focus-key="role-rider" aria-pressed="' + (ui.role === 'rider') + '">Rider</button>' +
        '</div>'
      : '';

    host.innerHTML =
      (app
        ? '<button class="top-link top-home-link" type="button" data-action="home" data-focus-key="nav-home">' + icon('home') + 'Home</button>'
        : '<a class="top-link top-demo-link" href="demo.html">Algorithm demo →</a>') +
      viewSwitch +
      roleSwitch +
      '<span class="top-clock" title="Synthetic campus clock"><span class="dot"></span>' + currentClock(s) + ' · demo</span>' +
      '<button class="top-icon-btn" type="button" data-action="open-settings" data-focus-key="settings" aria-label="Open demo settings" title="Demo settings">' + icon('settings') + '</button>' +
      '<button class="top-icon-btn" type="button" data-action="confirm-reset" data-focus-key="reset" aria-label="Reset demo data" title="Reset demo data">' + icon('reset') + '</button>';
  }

  function profileOption(s, role, profile) {
    const selected = role === 'rider'
      ? s.riderProfileId === profile.id
      : s.passengerProfileId === profile.id;
    return '<button class="profile-option' + (selected ? ' selected' : '') + '" type="button" ' +
      'data-action="set-profile" data-role="' + role + '" data-profile-id="' + esc(profile.id) + '" ' +
      'data-focus-key="profile-' + role + '-' + esc(profile.id) + '" aria-pressed="' + selected + '">' +
      avatar(profile) +
      '<span class="who"><b>' + esc(profile.name) + '</b><span>' + esc(profile.dept) + ' · ' + esc(profile.year) + '</span></span>' +
      '<span class="rating">★ ' + Number(profile.rating).toFixed(1) + '</span>' +
      '<span class="tick" aria-hidden="true">✓</span>' +
    '</button>';
  }

  function welcomeMarkup(s) {
    const passenger = H.passengerProfile(s);
    const rider = H.riderProfile(s);
    const active = ui.welcomeRole === 'rider' ? 'rider' : 'passenger';
    const selected = active === 'rider' ? rider : passenger;
    const modeLabel = ui.mode === 'split' ? 'split-view' : 'single-phone';
    const online = s.offers.filter((o) => o.active !== false).length + (s.rider.accepting ? 1 : 0);

    return '' +
    '<section class="welcome">' +
      '<div class="welcome-hero">' +
        '<span class="eyebrow"><span class="live-dot" aria-hidden="true"></span>Campus pilot · live prototype</span>' +
        '<h1>Share the ride.<br><span>Split the cost.</span></h1>' +
        '<p class="welcome-lede">A campus-only carpool that matches students already heading the same way. ' +
          'No fixed stops, minimal detours and a transparent fare split for every seat. ' +
          '<b>All data and people here are simulated.</b></p>' +
        '<div class="welcome-stats" aria-label="Prototype statistics">' +
          '<div class="welcome-stat"><b>' + City.stats.nodes.toLocaleString() + '</b><span>road nodes</span></div>' +
          '<div class="welcome-stat"><b>' + online + '</b><span>riders online</span></div>' +
          '<div class="welcome-stat"><b>±15 min</b><span>matching window</span></div>' +
          '<div class="welcome-stat"><b>₹0</b><span>platform fee</span></div>' +
        '</div>' +
        '<div class="role-grid">' +
          '<button class="role-card passenger" type="button" data-action="start-demo" data-role="passenger" data-focus-key="start-passenger">' +
            '<span class="role-icon">' + icon('user') + '</span>' +
            '<span class="role-kicker">I need a ride</span>' +
            '<b>Join as a passenger</b>' +
            '<span class="role-copy">Set a pickup and drop, see the fair fare and watch the match arrive.</span>' +
            '<span class="role-cta">Open passenger demo ' + icon('arrow') + '</span>' +
          '</button>' +
          '<button class="role-card rider" type="button" data-action="start-demo" data-role="rider" data-focus-key="start-rider">' +
            '<span class="role-icon">' + icon('car') + '</span>' +
            '<span class="role-kicker">I\u2019m driving anyway</span>' +
            '<b>Join as a rider</b>' +
            '<span class="role-copy">Post your route, go live and pick up requests ranked by real detour.</span>' +
            '<span class="role-cta">Open rider demo ' + icon('arrow') + '</span>' +
          '</button>' +
        '</div>' +
        '<p class="welcome-note">' + icon('shield') +
          '<span>Rides include a pickup OTP, verified campus profiles, trip sharing and a campus-security SOS sheet. ' +
          'Open two tabs or use split view to see both sides react together.</span></p>' +
      '</div>' +

      '<aside class="welcome-panel" aria-label="Demo login and start">' +
        '<div class="welcome-panel-top">' +
          '<div><span class="kicker" style="font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">Demo account</span>' +
          '<h2>Pick a student</h2></div>' +
          '<span class="badge green">' + icon('check') + 'Verified</span>' +
        '</div>' +
        '<p>Choose the profile for each side of the demo. You can change it any time from the phone.</p>' +
        '<div class="segmented welcome-role-switch" role="group" aria-label="Profile to choose" style="width:100%;margin-bottom:9px">' +
          '<button type="button" data-action="welcome-role" data-role="passenger" aria-pressed="' + (active === 'passenger') + '" style="flex:1">Passenger</button>' +
          '<button type="button" data-action="welcome-role" data-role="rider" aria-pressed="' + (active === 'rider') + '" style="flex:1">Rider</button>' +
        '</div>' +
        '<div class="profile-picker" aria-label="' + active + ' demo profiles">' +
          s.profiles.map((p) => profileOption(s, active, p)).join('') +
        '</div>' +
        '<div class="verified-strip">' +
          '<span class="shield">' + icon('shield') + '</span>' +
          '<span><b>' + esc(selected.name) + '</b> · Campus ID verified<br>' +
          'Currently selected as ' + active + ' · ★ ' + Number(selected.rating).toFixed(1) + ' rating</span>' +
        '</div>' +
        '<button class="btn primary lg" type="button" data-action="start-demo" data-role="' + active + '" data-focus-key="start-demo">' +
          'Open ' + modeLabel + ' demo ' + icon('arrow') +
        '</button>' +
        '<div class="welcome-links">' +
          '<button type="button" data-action="set-mode" data-mode="' + (ui.mode === 'split' ? 'single' : 'split') + '">' +
            'Switch to ' + (ui.mode === 'split' ? 'single phone' : 'split view') +
          '</button>' +
          '<a href="demo.html">See the matching engine</a>' +
        '</div>' +
        '<p class="muted-note" style="margin-top:10px;text-align:center">' +
          'Passenger: <b>' + esc(passenger.name.split(' ')[0]) + '</b> · Rider: <b>' + esc(rider.name.split(' ')[0]) + '</b> · ' +
          'data stays in this browser.</p>' +
      '</aside>' +
    '</section>';
  }

  /* ---------------------------------------------------------------------
     Phone shell
     --------------------------------------------------------------------- */
  function phoneStatusBar() {
    return '<div class="phone-status" aria-hidden="true">' +
      '<span>08:30</span>' +
      '<span class="status-icons">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h2v6H4zM9 6h2v9H9zM14 4h2v11h-2zM19 7h1v8h-1z"/></svg>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8c6 6 12 6 18 0M6 11c4 4 8 4 12 0M9 14c2 2 4 2 6 0"/></svg>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10v4"/></svg>' +
      '</span>' +
    '</div>';
  }

  function phoneAppbar(s, role) {
    const profile = profileFor(s, role);
    const roleLabel = role === 'rider' ? 'Rider' : 'Passenger';
    return '<div class="phone-appbar">' +
      '<button class="profile-chip" type="button" data-action="profile-modal" data-role="' + role + '" data-focus-key="profile-chip-' + role + '" aria-label="Change ' + roleLabel.toLowerCase() + ' profile">' +
        avatar(profile) +
        '<span class="pc-text"><b>' + esc(profile.name) + '</b><span>' + roleLabel + ' · ' + esc(profile.dept) + '</span></span>' +
      '</button>' +
      '<div class="phone-actions">' +
        (ui.mode === 'single'
          ? '<button class="icon-btn" type="button" data-action="set-role" data-role="' + (role === 'rider' ? 'passenger' : 'rider') + '" aria-label="Switch to ' + (role === 'rider' ? 'passenger' : 'rider') + ' view" title="Switch role">' + icon('swap') + '</button>'
          : '') +
        '<button class="icon-btn" type="button" data-action="share-trip" data-role="' + role + '" aria-label="Share this trip" title="Share trip">' + icon('share') + '</button>' +
        '<button class="icon-btn sos" type="button" data-action="sos" aria-label="Open SOS and campus security" title="SOS">SOS</button>' +
      '</div>' +
    '</div>';
  }

  function phoneFrame(s, role) {
    const profile = profileFor(s, role);
    const screen = role === 'rider' ? riderScreen(s) : passengerScreen(s);
    return '<div class="phone-column" data-role="' + role + '">' +
      '<div class="phone-label"><span class="role-dot" aria-hidden="true"></span>' + (role === 'rider' ? 'Rider' : 'Passenger') +
        '<span class="sync-badge">Live' + (ui.mode === 'split' ? ' sync' : '') + '</span></div>' +
      '<div class="phone">' +
        '<div class="phone-screen">' +
          phoneStatusBar() +
          phoneAppbar(s, role) +
          '<div class="phone-scroll" data-phone-scroll="' + role + '" tabindex="0" aria-label="' + role + ' screen">' +
            screen +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function appStage(s) {
    const roles = ui.mode === 'single' ? [ui.role] : ['passenger', 'rider'];
    return '<datalist id="cpLandmarks">' +
        LANDMARK_NAMES.map((name) => '<option value="' + esc(name) + '"></option>').join('') +
      '</datalist>' +
      '<div class="phone-stage ' + (ui.mode === 'single' ? 'single' : 'split') + '">' +
        roles.map((role) => phoneFrame(s, role)).join('') +
      '</div>';
  }

  /* ---------------------------------------------------------------------
     Shared screen primitives
     --------------------------------------------------------------------- */
  function screenHead(kicker, title, right, s) {
    return '<div class="screen-head">' +
      '<div><span class="kicker">' + esc(kicker) + '</span><h2>' + esc(title) + '</h2></div>' +
      '<div class="head-badge">' + (right || '') +
        '<span class="clock-badge">' + icon('clock') + currentClock(s) + '</span>' +
      '</div>' +
    '</div>';
  }

  function progressRail(steps, current) {
    return '<div class="progress-rail" aria-label="Ride progress">' +
      steps.map((step, i) =>
        '<div class="progress-step ' + (i < current ? 'done' : i === current ? 'current' : '') + '">' +
          '<span class="bar"></span><span>' + esc(step) + '</span>' +
        '</div>').join('') +
    '</div>';
  }

  function placeRow(which, label, value, role, focusPrefix, pinned) {
    const drop = which === 'drop' || which === 'dest';
    const id = role + '-' + which;
    return '<div class="place-row' + (drop ? ' drop' : '') + '">' +
      '<span class="place-dot" aria-hidden="true"></span>' +
      '<div class="place-field">' +
        '<label for="' + id + '">' + esc(label) + '</label>' +
        '<input id="' + id + '" type="text" value="' + esc(value || '') + '" list="cpLandmarks" ' +
          'placeholder="Search a campus landmark" autocomplete="off" spellcheck="false" ' +
          'data-change="place" data-role="' + role + '" data-which="' + which + '" ' +
          'data-focus-key="' + focusPrefix + '-' + which + '" aria-label="' + esc(label) + '">' +
      '</div>' +
      (pinned ? '<span class="pinned-chip">Pinned</span>' : '') +
    '</div>';
  }

  function safetyStrip(s) {
    return '<div class="safety-strip">' + icon('shield') +
      '<span>Campus-verified profiles · 4-digit pickup OTP · live trip share. ' +
      '<button type="button" data-action="safety">How safety works</button></span>' +
    '</div>';
  }

  function mapCard(kind, extraClass, buttons, note) {
    return '<div class="map-card ' + (extraClass || '') + '">' +
      '<canvas data-app-map="' + kind + '" tabindex="0" role="img" ' +
        'aria-label="Synthetic campus map. Tap near a road to drop a pin, or use the pickup and drop fields."></canvas>' +
      '<span class="map-badge"><span class="dot"></span>' + (kind === 'rider' ? 'Your route' : 'Live campus map') + '</span>' +
      '<div class="map-overlay">' + (buttons || '') +
        '<span class="map-note">' + esc(note || 'Tap map to pin') + '</span>' +
      '</div>' +
    '</div>';
  }

  function pinButtons(role) {
    const first = role === 'passenger' ? 'pickup' : 'start';
    const second = role === 'passenger' ? 'drop' : 'dest';
    const active = ui.pinTarget && ui.pinTarget.role === role ? ui.pinTarget.which : null;
    return '<button class="pin-btn" type="button" data-action="pin-target" data-role="' + role + '" data-which="' + first + '" aria-pressed="' + (active === first) + '">' +
        icon('pin') + (role === 'passenger' ? 'Pickup' : 'Start') + '</button>' +
      '<button class="pin-btn" type="button" data-action="pin-target" data-role="' + role + '" data-which="' + second + '" aria-pressed="' + (active === second) + '">' +
        icon('pin') + (role === 'passenger' ? 'Drop' : 'End') + '</button>';
  }

  function personCard(person, meta, role) {
    if (!person) return '';
    return '<div class="person-card">' +
      avatar(person) +
      '<div class="who"><b>' + esc(person.name) + '</b>' +
        '<span>' + esc(meta) + '</span>' +
        '<div class="person-meta">' +
          '<span class="mini-chip">★ ' + Number(person.rating || 4.5).toFixed(1) + '</span>' +
          '<span class="mini-chip">' + esc(person.dept || person.department || 'Campus member') + '</span>' +
          (Number(person.rating) < 3.5 ? '<span class="mini-chip" style="color:#b91c1c;background:#fef2f2">Low rating</span>' : '') +
        '</div>' +
      '</div>' +
      '<button class="call-btn" type="button" data-action="call" data-name="' + esc(person.name) + '" aria-label="Call ' + esc(person.name) + ' (demo)">' + icon('phone') + '</button>' +
    '</div>';
  }

  function tripPoints(pickupLabel, dropLabel, pickupSide, dropSide) {
    return '<div class="trip-points">' +
      '<div class="trip-point"><span class="tp-dot" aria-hidden="true"></span>' +
        '<span class="tp-copy"><span>Pickup</span><b>' + esc(pickupLabel) + '</b></span>' +
        (pickupSide ? '<span class="tp-side">' + esc(pickupSide) + '</span>' : '') + '</div>' +
      '<div class="trip-point"><span class="tp-dot" aria-hidden="true"></span>' +
        '<span class="tp-copy"><span>Drop</span><b>' + esc(dropLabel) + '</b></span>' +
        (dropSide ? '<span class="tp-side">' + esc(dropSide) + '</span>' : '') + '</div>' +
    '</div>';
  }

  function rideSteps(req) {
    let current = 0;
    if (req.status === STATUS.IN_RIDE) current = 2;
    else if (req.status === STATUS.COMPLETED) current = 3;
    else if (req.status === STATUS.PICKUP_PENDING || req.status === STATUS.MATCHED || req.status === STATUS.ACCEPTED) current = 1;
    const steps = ['Matched', 'Pickup', 'In ride', 'Done'];
    return '<div class="ride-steps" aria-label="Ride status">' +
      steps.map((step, i) =>
        '<div class="ride-step ' + (i < current ? 'done' : i === current ? 'current' : '') + '">' +
          '<span class="bubble">' + (i < current ? '✓' : i + 1) + '</span><span>' + step + '</span>' +
        '</div>').join('') +
    '</div>';
  }

  function rideEta(req) {
    const offer = req.matchedOffer;
    if (!offer) return '--';
    if (req.status === STATUS.IN_RIDE) {
      const path = City.shortestPath(offer.Xa && offer.Xa.nodeId, offer.Xb && offer.Xb.nodeId);
      if (path) return minsLabel(path.km / 20 * 60);
      return '--';
    }
    if (offer.startNodeId && offer.Xa && offer.Xa.nodeId) {
      const path = City.shortestPath(offer.startNodeId, offer.Xa.nodeId);
      if (path) return minsLabel(path.km / 20 * 60);
    }
    return '--';
  }

  /* ---------------------------------------------------------------------
     Passenger flow
     --------------------------------------------------------------------- */
  function passengerScreen(s) {
    const req = H.currentPassengerRequest(s);
    if (!req) return passengerForm(s);
    if (req.status === STATUS.SEARCHING) return passengerSearching(s, req);
    if (req.status === STATUS.EXPIRED || req.status === STATUS.REJECTED) return passengerRecovery(s, req);
    if (req.status === STATUS.PICKUP_PENDING || req.status === STATUS.MATCHED ||
        req.status === STATUS.ACCEPTED) return passengerMatch(s, req);
    if (req.status === STATUS.IN_RIDE) return passengerInRide(s, req);
    if (req.status === STATUS.COMPLETED) return passengerCompleted(s, req);
    if (req.status === STATUS.CANCELLED) return passengerForm(s);
    return passengerForm(s);
  }

  function passengerForm(s) {
    const draft = s.passenger.draft;
    const pickup = H.placeNodeId(draft.pickup);
    const drop = H.placeNodeId(draft.drop);
    const est = H.estimateTrip(s, draft.pickup, draft.drop, draft.vehicle);
    const same = pickup && drop && pickup === drop;
    const noRoute = pickup && drop && !same && !est;
    const canSend = !!est && !same;
    const err = same
      ? 'Pickup and drop must be different points.'
      : noRoute ? 'No road route connects these two points.' : '';
    const pin = ui.pinTarget && ui.pinTarget.role === 'passenger';

    return '<div class="screen">' +
      screenHead('Passenger', 'Where to?', '<span class="badge green">Live riders</span>', s) +
      progressRail(['Request', 'Match', 'Pickup', 'Ride'], 0) +
      mapCard('passenger', '', pinButtons('passenger'),
        pin ? 'Tap map to pin ' + pin.which : 'Tap map to pin') +

      '<div class="booking-card">' +
        '<div class="place-stack">' +
          placeRow('pickup', 'Pickup', H.placeLabel(draft.pickup), 'passenger', 'pax', draft.pickup.pinned) +
          placeRow('drop', 'Drop', H.placeLabel(draft.drop), 'passenger', 'pax', draft.drop.pinned) +
          '<button class="swap-btn" type="button" data-action="swap-passenger" aria-label="Swap pickup and drop" title="Swap">' + icon('swap') + '</button>' +
        '</div>' +

        '<div class="option-block">' +
          '<div class="option-label"><span>When</span><span class="tiny">' + (draft.mode === 'now' ? 'Leaving now' : 'Scheduled') + '</span></div>' +
          '<div class="option-row">' +
            '<div class="segmented tiny-segmented" role="group" aria-label="Departure timing">' +
              '<button type="button" data-action="passenger-field" data-field="mode" data-value="now" aria-pressed="' + (draft.mode === 'now') + '">Ride now</button>' +
              '<button type="button" data-action="passenger-field" data-field="mode" data-value="schedule" aria-pressed="' + (draft.mode === 'schedule') + '">Schedule</button>' +
            '</div>' +
            (draft.mode === 'schedule'
              ? '<input class="time-input" type="time" value="' + esc(draft.time) + '" data-change="passenger-field" data-field="time" data-focus-key="pax-time" aria-label="Scheduled departure time">'
              : '') +
          '</div>' +
        '</div>' +

        '<div class="option-block">' +
          '<div class="option-label"><span>Vehicle</span><span class="tiny">Preference</span></div>' +
          '<div class="segmented tiny-segmented" role="group" aria-label="Vehicle preference">' +
            ['any', '2W', '4W'].map((v) =>
              '<button type="button" data-action="passenger-field" data-field="vehicle" data-value="' + v + '" aria-pressed="' + (draft.vehicle === v) + '">' +
                (v === 'any' ? 'Any' : v === '2W' ? 'Two-wheeler' : 'Four-wheeler') +
              '</button>').join('') +
          '</div>' +
        '</div>' +

        '<div class="filters-row" aria-label="Match preferences">' +
          '<button type="button" class="filter-toggle" data-action="passenger-toggle" data-field="womenOnly" aria-pressed="' + !!draft.womenOnly + '">' +
            icon('shield') + 'Women-only</button>' +
          '<button type="button" class="filter-toggle" data-action="passenger-toggle" data-field="sameDepartment" aria-pressed="' + !!draft.sameDepartment + '">' +
            icon('user') + 'Same department</button>' +
          '<button type="button" class="filter-toggle" data-action="passenger-toggle" data-field="sameHostel" aria-pressed="' + !!draft.sameHostel + '">' +
            icon('home') + 'Same hostel</button>' +
        '</div>' +

        '<div class="option-block">' +
          '<div class="option-label"><span>Seats needed</span><span class="tiny">Up to 4</span></div>' +
          '<div class="seat-stepper" aria-label="Seats needed">' +
            '<button type="button" data-action="passenger-seats" data-delta="-1" aria-label="One fewer seat">−</button>' +
            '<b>' + draft.seats + '</b>' +
            '<button type="button" data-action="passenger-seats" data-delta="1" aria-label="One more seat">+</button>' +
          '</div>' +
        '</div>' +

        (est
          ? '<div class="fare-preview">' +
              '<div class="fare-main"><b>' + money(est.fare) + '</b><span>estimated share' + (draft.vehicle === '4W' ? ' / person' : '') + '</span></div>' +
              '<div class="fare-side"><b>Auto ~' + money(est.autoFare) + '</b>You save ' + money(est.savings) + ' · ' + City.formatKm(est.km) + '</div>' +
            '</div>'
          : '') +
        (err
          ? '<div class="inline-error">' + icon('alert') + '<span>' + esc(err) + '</span></div>'
          : '') +
        '<button class="btn primary block" type="button" data-action="send-request" data-focus-key="send-request"' + (canSend ? '' : ' disabled') + '>' +
          icon('search') + 'Find my pool' + icon('arrow') +
        '</button>' +
      '</div>' +
      safetyStrip(s) +
      '<p class="muted-note" style="margin-top:8px;text-align:center">Eligible riders see this request at the same time. First accept wins.</p>' +
    '</div>';
  }

  function passengerSearching(s, req) {
    const match = H.requestMatches(s);
    const ranked = match ? match.allRanked : [];
    const winner = match && match.winner;
    const totalMs = Math.max(1, (req.searchTimeoutSec || s.settings.searchTimeoutSec) * 1000 / (req.searchSpeed || s.settings.demoSpeed || 1));
    const rem = H.remainingMs(s, req);
    const pct = Math.max(0, Math.min(100, rem / totalMs * 100));
    const low = pct < 22;

    return '<div class="screen">' +
      screenHead('Passenger', 'Finding your ride', '<span class="badge blue">Live search</span>', s) +
      progressRail(['Request', 'Match', 'Pickup', 'Ride'], 1) +
      mapCard('passenger', '', '', s.passenger.searchRadius.toFixed(1) + ' km radius') +
      '<div class="search-card">' +
        '<div class="radar" aria-hidden="true"></div>' +
        '<span class="kicker">Waiting for a rider</span>' +
        '<h2>Matching along your route</h2>' +
        '<p>Your request is visible to all eligible riders. The first rider to accept gets the seat.</p>' +
        '<div class="countdown" data-countdown aria-live="off">' + countdownText(rem) + '</div>' +
        '<div class="timer-bar"><span data-countdown-bar class="' + (low ? 'low' : '') + '" style="width:' + pct + '%"></span></div>' +
        (ranked.length
          ? '<div class="match-peek"><span class="avatars">' +
              ranked.slice(0, 3).map((r) => avatar({ name: r.offer.name, verified: r.offer.verified })).join('') +
            '</span><span class="peek-text"><b>' + ranked.length + ' eligible rider' + (ranked.length === 1 ? '' : 's') + '</b><br>' +
            'Best: ' + esc(winner.offer.name) + ' · avg walk ' + City.formatMeters(winner.scoreM) + '</span></div>'
          : '<div class="match-peek"><span class="peek-text"><b>No rider on your route yet</b><br>Widen the radius or try again shortly.</span></div>') +
        '<div class="speed-row">' +
          '<span class="speed-copy"><b>Demo speed</b>Only changes the timer</span>' +
          '<div class="segmented" role="group" aria-label="Demo timer speed">' +
            [1, 5, 20].map((v) =>
              '<button type="button" data-action="setting-speed" data-value="' + v + '" aria-pressed="' + (Number(s.settings.demoSpeed) === v) + '">' + v + '×</button>').join('') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="search-actions">' +
        '<button class="btn primary" type="button" data-action="simulate-accept"' + (winner ? '' : ' disabled') + '>' + icon('check') + 'Demo accept</button>' +
        '<button class="btn danger" type="button" data-action="cancel-request">Cancel</button>' +
        '<button class="btn wide" type="button" data-action="widen-search">' + icon('search') + 'Widen by 0.3 km</button>' +
        '<button class="btn wide ghost" type="button" data-action="schedule-instead">Schedule instead</button>' +
      '</div>' +
      '<p class="muted-note" style="margin-top:9px;text-align:center">Timer: ' + Math.round((req.searchTimeoutSec || 150) / 60) + ' min at ' + (req.searchSpeed || 1) + '× demo speed. ' +
        'Going offline or rejecting removes a rider from this search.</p>' +
    '</div>';
  }

  function passengerRecovery(s, req) {
    const expired = req.status === STATUS.EXPIRED;
    return '<div class="screen">' +
      screenHead('Passenger', expired ? 'No rider yet' : 'Request needs attention', '', s) +
      progressRail(['Request', 'Match', 'Pickup', 'Ride'], 0) +
      '<div class="state-hero ' + (expired ? 'gold' : 'red') + '">' +
        '<span class="state-icon">' + icon(expired ? 'clock' : 'alert') + '</span>' +
        '<div class="state-copy"><span class="kicker">' + (expired ? 'Search timed out' : 'Not matched') + '</span>' +
          '<h2>' + (expired ? 'No rider accepted in time' : 'This request needs a retry') + '</h2>' +
          '<p>' + (expired ? 'The request has expired. Nothing was charged. Try one of the recovery paths below.' : 'The request is not active any more.') + '</p>' +
        '</div>' +
      '</div>' +
      mapCard('passenger', '', '', 'Request area') +
      '<div class="recovery-list">' +
        '<button class="recovery-btn" type="button" data-action="retry-search">' +
          '<span class="ri">' + icon('reset') + '</span><span class="rc"><b>Retry the same request</b><span>Restart the timer with the current radius.</span></span>' + icon('chevron') + '</button>' +
        '<button class="recovery-btn" type="button" data-action="widen-search">' +
          '<span class="ri">' + icon('search') + '</span><span class="rc"><b>Widen the search by 0.3 km</b><span>Include riders who are slightly off your route.</span></span>' + icon('chevron') + '</button>' +
        '<button class="recovery-btn" type="button" data-action="schedule-instead">' +
          '<span class="ri">' + icon('calendar') + '</span><span class="rc"><b>Schedule for later</b><span>Pick a departure time and match closer to it.</span></span>' + icon('chevron') + '</button>' +
        '<button class="recovery-btn" type="button" data-action="new-passenger-ride">' +
          '<span class="ri">' + icon('route') + '</span><span class="rc"><b>Edit the request</b><span>Change pickup, drop, time or preferences.</span></span>' + icon('chevron') + '</button>' +
      '</div>' +
      safetyStrip(s) +
    '</div>';
  }

  function passengerMatch(s, req) {
    const offer = req.matchedOffer;
    if (!offer) return passengerForm(s);
    const walkPickup = offer.Xa && offer.Xa.distanceM ? City.formatMeters(offer.Xa.distanceM) : null;
    const walkDrop = offer.Xb && offer.Xb.distanceM ? City.formatMeters(offer.Xb.distanceM) : null;
    const eta = rideEta(req);
    const otp = req.otp || H.otpFor(req.id, offer.offerId);
    return '<div class="screen">' +
      screenHead('Passenger', 'You\u2019re matched', '<span class="badge green">On the way</span>', s) +
      progressRail(['Request', 'Match', 'Pickup', 'Ride'], 2) +
      '<div class="state-hero green">' +
        '<span class="state-icon">' + icon('car') + '</span>' +
        '<div class="state-copy"><span class="kicker">Rider on the way</span>' +
          '<h2>' + esc(offer.name) + ' is heading over</h2>' +
          '<p>About ' + eta + ' to pickup · ' + vehicleLabel(offer.vehicle) + ' · ' + esc(offer.plate || 'Campus permit') + '</p>' +
        '</div>' +
      '</div>' +
      mapCard('passenger', 'tall', '', 'Live rider approach') +
      personCard(offer, vehicleLabel(offer.vehicle) + ' · ' + esc(offer.plate || 'Campus permit'), 'passenger') +
      '<div class="otp-grid">' +
        '<div class="otp-card"><span>Pickup OTP</span><b>' + esc(otp) + '</b><small>Share only with your rider</small></div>' +
        '<div class="fare-card"><span>Your share</span><b>' + money(offer.fare) + '</b><small>Auto ~' + money(offer.autoFare) + ' · save ' + money(offer.savings) + '</small></div>' +
      '</div>' +
      tripPoints(req.pickupLabel, req.dropLabel,
        walkPickup ? 'Walk ' + walkPickup : '', walkDrop ? 'Walk ' + walkDrop : '') +
      rideSteps(req) +
      '<div class="sec-actions">' +
        '<button class="btn" type="button" data-action="share-trip">' + icon('share') + 'Share trip</button>' +
        '<button class="btn danger" type="button" data-action="sos">' + icon('sos') + 'SOS</button>' +
      '</div>' +
      '<div class="search-actions">' +
        '<button class="btn primary wide" type="button" data-action="start-passenger-ride">' + icon('check') + 'Demo: start the ride</button>' +
        '<button class="btn wide ghost" type="button" data-action="call" data-name="' + esc(offer.name) + '">' + icon('phone') + 'Call rider (demo)</button>' +
      '</div>' +
      '<button class="btn-danger-link" type="button" data-action="cancel-request">Cancel this ride</button>' +
      '<p class="muted-note" style="margin-top:2px;text-align:center">Demo controls let one reviewer advance both sides without switching phones.</p>' +
    '</div>';
  }

  function passengerInRide(s, req) {
    const offer = req.matchedOffer || {};
    return '<div class="screen">' +
      screenHead('Passenger', 'In ride', '<span class="badge blue">Moving</span>', s) +
      progressRail(['Request', 'Match', 'Pickup', 'Ride'], 2) +
      '<div class="state-hero blue">' +
        '<span class="state-icon">' + icon('route') + '</span>' +
        '<div class="state-copy"><span class="kicker">On the way</span>' +
          '<h2>' + esc(req.dropLabel) + '</h2>' +
          '<p>Sharing the ride with ' + esc(offer.name || 'your rider') + ' · about ' + rideEta(req) + ' remaining</p>' +
        '</div>' +
      '</div>' +
      mapCard('passenger', 'tall', '', 'Trip in progress') +
      tripPoints(req.pickupLabel, req.dropLabel, 'Collected', City.formatKm(offer.sharedKm || 0) + ' shared') +
      '<div class="otp-grid">' +
        '<div class="otp-card"><span>Trip OTP verified</span><b style="font-size:18px;letter-spacing:.05em">✓ ' + esc(req.otp || '') + '</b><small>Keep this receipt</small></div>' +
        '<div class="fare-card"><span>Trip share</span><b>' + money(offer.fare) + '</b><small>You save ' + money(offer.savings) + ' vs auto</small></div>' +
      '</div>' +
      rideSteps(req) +
      '<div class="sec-actions">' +
        '<button class="btn" type="button" data-action="share-trip">' + icon('share') + 'Share trip</button>' +
        '<button class="btn danger" type="button" data-action="sos">' + icon('sos') + 'SOS</button>' +
      '</div>' +
      '<div class="search-actions">' +
        '<button class="btn primary wide" type="button" data-action="complete-passenger-ride">' + icon('check') + 'Demo: complete the ride</button>' +
      '</div>' +
    '</div>';
  }

  function passengerCompleted(s, req) {
    const offer = req.matchedOffer || {};
    const given = req.ratingGiven;
    return '<div class="screen">' +
      screenHead('Passenger', 'Trip complete', '<span class="badge green">Receipt</span>', s) +
      '<div class="summary-card">' +
        '<span class="summary-kicker">Campus Pool · cost shared</span>' +
        '<h2>' + esc(req.dropLabel) + '</h2>' +
        '<p>With ' + esc(offer.name || 'your rider') + ' · ' + esc(offer.plate || 'campus permit') + '</p>' +
        '<div class="summary-total"><span class="total">' + money(offer.fare) + '<small> your share</small></span>' +
          '<span class="saved">Saved ' + money(offer.savings) + '<br>vs auto ' + money(offer.autoFare) + '</span></div>' +
      '</div>' +
      tripPoints(req.pickupLabel, req.dropLabel, City.formatKm(offer.sharedKm || 0) + ' shared', 'OTP ' + esc(req.otp || '')) +
      '<div class="rating-card">' +
        '<h3>' + (given ? 'Thanks for rating' : 'How was the ride?') + '</h3>' +
        '<p>' + (given ? 'Your feedback helps keep the campus pool trustworthy.' : 'Rate ' + esc(offer.name || 'your rider') + ' to help the next passenger.') + '</p>' +
        (given
          ? '<div class="rating-thanks" style="margin-top:8px">' + icon('star') + 'You gave ' + given + ' star' + (given === 1 ? '' : 's') + '</div>'
          : '<div class="stars" role="group" aria-label="Rate the ride">' +
              [1, 2, 3, 4, 5].map((n) =>
                '<button class="star-btn" type="button" data-action="rate-ride" data-value="' + n + '" aria-label="' + n + ' star' + (n === 1 ? '' : 's') + '">' + icon('star') + '</button>').join('') +
            '</div>') +
      '</div>' +
      '<div class="completed-actions">' +
        '<button class="btn primary block" type="button" data-action="new-passenger-ride">' + icon('plus') + 'Book another ride</button>' +
        '<button class="btn block" type="button" data-action="rate-report">' + icon('alert') + 'Report a problem (demo)</button>' +
        '<a class="btn block ghost" href="demo.html">Open the algorithm demo ' + icon('arrow') + '</a>' +
      '</div>' +
      safetyStrip(s) +
    '</div>';
  }

  /* ---------------------------------------------------------------------
     Rider flow
     --------------------------------------------------------------------- */
  function riderScreen(s) {
    const req = H.currentRiderRequest(s);
    if (!req) return riderSetup(s);
    if (req.status === STATUS.PICKUP_PENDING || req.status === STATUS.MATCHED ||
        req.status === STATUS.ACCEPTED) return riderNavigation(s, req);
    if (req.status === STATUS.IN_RIDE) return riderInRide(s, req);
    if (req.status === STATUS.COMPLETED) return riderCompleted(s, req);
    return riderSetup(s);
  }

  function riderSetup(s) {
    const draft = s.rider.draft;
    const start = H.placeNodeId(draft.start);
    const dest = H.placeNodeId(draft.dest);
    const path = City.shortestPath(draft.start, draft.dest);
    const speed = draft.vehicle === '2W' ? 22 : 20;
    const eta = path ? minsLabel(path.km / speed * 60) : '--';
    const pin = ui.pinTarget && ui.pinTarget.role === 'rider';
    const candidates = H.riderCandidates(s);
    const acceptReady = !!start && !!dest && start !== dest;
    const maxSeats = draft.vehicle === '2W' ? 1 : 4;

    const requestCards = candidates.length
      ? candidates.map((cand) => riderRequestCard(s, cand)).join('')
      : '<div class="empty-state"><span class="empty-icon">' + icon('search') + '</span>' +
          '<h3>Listening for requests along your route…</h3>' +
          '<p>' + (s.rider.accepting
            ? 'New requests appear here as soon as they intersect both of your search areas.'
            : 'Turn accepting rides on to enter the live matching index.') + '</p></div>';

    return '<div class="screen">' +
      screenHead('Rider', 'Share your route', '<span class="badge ' + (s.rider.accepting ? 'green' : 'gray') + '">' + (s.rider.accepting ? 'Accepting rides' : 'Offline') + '</span>', s) +
      progressRail(['Route', 'Requests', 'Pickup', 'Ride'], 0) +
      mapCard('rider', '', pinButtons('rider'),
        pin ? 'Tap map to pin ' + pin.which : 'Tap map to pin') +
      '<div class="booking-card">' +
        '<div class="place-stack">' +
          placeRow('start', 'Start point', H.placeLabel(draft.start), 'rider', 'rider', draft.start.pinned) +
          placeRow('dest', 'Destination', H.placeLabel(draft.dest), 'rider', 'rider', draft.dest.pinned) +
          '<button class="swap-btn" type="button" data-action="swap-rider" aria-label="Swap start and destination" title="Swap">' + icon('swap') + '</button>' +
        '</div>' +

        '<div class="option-block">' +
          '<div class="option-label"><span>Leaving</span><span class="tiny">' + (draft.mode === 'now' ? 'As soon as possible' : 'Scheduled') + '</span></div>' +
          '<div class="option-row">' +
            '<div class="segmented tiny-segmented" role="group" aria-label="Departure timing">' +
              '<button type="button" data-action="rider-field" data-field="mode" data-value="now" aria-pressed="' + (draft.mode === 'now') + '">Now</button>' +
              '<button type="button" data-action="rider-field" data-field="mode" data-value="schedule" aria-pressed="' + (draft.mode === 'schedule') + '">Schedule</button>' +
            '</div>' +
            (draft.mode === 'schedule'
              ? '<input class="time-input" type="time" value="' + esc(draft.time) + '" data-change="rider-field" data-field="time" data-focus-key="rider-time" aria-label="Scheduled departure time">'
              : '') +
          '</div>' +
        '</div>' +

        '<div class="option-row" style="margin-top:11px;gap:11px;flex-wrap:wrap">' +
          '<div style="flex:1 1 150px">' +
            '<div class="option-label"><span>Vehicle</span></div>' +
            '<div class="segmented tiny-segmented" role="group" aria-label="Your vehicle">' +
              '<button type="button" data-action="rider-field" data-field="vehicle" data-value="2W" aria-pressed="' + (draft.vehicle === '2W') + '">' + icon('bike') + '2W</button>' +
              '<button type="button" data-action="rider-field" data-field="vehicle" data-value="4W" aria-pressed="' + (draft.vehicle === '4W') + '">' + icon('car') + '4W</button>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div class="option-label"><span>Free seats</span></div>' +
            '<div class="seat-stepper" aria-label="Free seats">' +
              '<button type="button" data-action="rider-seats" data-delta="-1" aria-label="One fewer free seat">−</button>' +
              '<b>' + s.rider.freeSeats + '</b>' +
              '<button type="button" data-action="rider-seats" data-delta="1" aria-label="One more free seat"' + (s.rider.freeSeats >= maxSeats ? ' disabled' : '') + '>+</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="option-block">' +
          '<div class="detour-control">' +
            '<div class="detour-head"><span>Maximum detour</span><b data-detour-output>' + Number(draft.maxDetourKm).toFixed(1) + ' km</b></div>' +
            '<input type="range" min="0.5" max="3" step="0.1" value="' + Number(draft.maxDetourKm) + '" ' +
              'data-range-output data-change="rider-field" data-field="maxDetourKm" aria-label="Maximum detour in kilometres">' +
            '<div class="detour-scale"><span>0.5 km</span><span>3 km</span></div>' +
          '</div>' +
        '</div>' +

        '<div class="route-stats">' +
          '<div class="route-stat"><span>Route</span><b>' + (path ? City.formatKm(path.km) : '—') + '</b></div>' +
          '<div class="route-stat"><span>Drive time</span><b>' + eta + '</b></div>' +
          '<div class="route-stat"><span>Seats</span><b>' + s.rider.freeSeats + ' free</b></div>' +
        '</div>' +
      '</div>' +

      '<button class="accept-card ' + (s.rider.accepting ? 'on' : '') + '" type="button" data-action="toggle-accepting" data-focus-key="accepting" aria-pressed="' + s.rider.accepting + '">' +
        '<span class="accept-icon">' + icon(s.rider.accepting ? 'route' : 'car') + '</span>' +
        '<span class="accept-copy"><b>' + (s.rider.accepting ? 'Accepting rides · you\u2019re live' : 'Accepting rides is off') + '</b>' +
          '<span>' + (s.rider.accepting
            ? 'Requests are ranked by walking distance, detour and seats.'
            : (acceptReady ? 'Flip this on to join the matching index.' : 'Set a valid start and destination first.')) + '</span>' +
        '</span>' +
        '<span class="badge ' + (s.rider.accepting ? 'green' : 'gray') + '">' + (s.rider.accepting ? 'ON' : 'OFF') + '</span>' +
      '</button>' +

      '<div class="requests-section">' +
        '<div class="mini-title"><span>Recommended requests</span><span class="count">' +
          (s.rider.accepting ? candidates.length + ' ranked by score' : 'Offline') + '</span></div>' +
        '<div class="request-list">' + requestCards + '</div>' +
      '</div>' +

      '<div class="demo-tools">' +
        '<span class="demo-label">Reviewer tools</span>' +
        '<button class="btn sm" type="button" data-action="add-request">' + icon('plus') + 'Add request</button>' +
        '<button class="btn sm ghost" type="button" data-action="confirm-reset">' + icon('reset') + 'Reset data</button>' +
        '<p class="muted-note" style="width:100%;margin-top:2px">Requests stay visible to every eligible rider. First accept wins; rejecting removes you from that request.</p>' +
      '</div>' +
    '</div>';
  }

  function riderRequestCard(s, cand) {
    const req = cand.request;
    const w = cand.winner;
    const condition = cand.match.trace.conditions.find((c) => c.offerId === w.offerId) || {};
    const my = H.myOffer(s);
    return '<article class="request-card" data-request-card="' + esc(req.id) + '">' +
      '<div class="request-top">' +
        avatar(req) +
        '<div class="who"><b>' + esc(req.name) + '</b><span>★ ' + Number(req.rating || 4.5).toFixed(1) + ' · ' + esc(req.department || 'Campus member') + '</span></div>' +
        '<span class="score-badge" title="Average walking distance">' + City.formatMeters(w.scoreM) + '</span>' +
      '</div>' +
      '<div class="request-route">' +
        '<span class="rr-dot"></span>' + esc(req.pickupLabel) + icon('arrow') +
        '<span class="rr-dot drop"></span>' + esc(req.dropLabel) +
      '</div>' +
      '<div class="request-meta">' +
        '<span class="mini-chip">' + icon('clock') + ' ' + esc(req.timeLabel || City.formatTime(req.time)) + '</span>' +
        '<span class="mini-chip">' + req.seats + ' seat' + (req.seats === 1 ? '' : 's') + '</span>' +
        '<span class="mini-chip good">' + money(w.fare) + ' fare</span>' +
        '<span class="mini-chip">+' + Number(w.detourKm).toFixed(1) + ' km detour</span>' +
      '</div>' +
      '<details class="why-match">' +
        '<summary>Why this match?</summary>' +
        '<div class="why-chips">' +
          '<span class="why-chip ok">' + icon('check') + 'Pickup #' + w.Xa.order + ' → drop #' + w.Xb.order + '</span>' +
          '<span class="why-chip ' + (condition.seatsOK === false ? 'bad' : 'ok') + '">' + icon(condition.seatsOK === false ? 'x' : 'check') + 'Seats ' + my.freeSeats + ' ≥ ' + req.seats + '</span>' +
          '<span class="why-chip ' + (condition.detourOK === false ? 'bad' : 'ok') + '">' + icon(condition.detourOK === false ? 'x' : 'check') + 'Detour ' + Number(w.detourKm).toFixed(2) + ' ≤ ' + Number(my.maxDetourKm).toFixed(1) + ' km</span>' +
          '<span class="why-chip ' + (condition.timeOK === false ? 'bad' : 'ok') + '">' + icon(condition.timeOK === false ? 'x' : 'check') + 'Time Δ ' + Math.round(condition.timeDeltaMin || 0) + ' min</span>' +
        '</div>' +
        '<p class="why-note">Walk to pickup: ' + City.formatMeters(w.Xa.distanceM) + ' · walk after drop: ' + City.formatMeters(w.Xb.distanceM) + '. Your route stays within ' + Number(my.maxDetourKm).toFixed(1) + ' km extra.</p>' +
      '</details>' +
      '<div class="request-actions">' +
        '<button class="btn danger" type="button" data-action="reject-request" data-request-id="' + esc(req.id) + '">Reject</button>' +
        '<button class="btn primary" type="button" data-action="accept-request" data-request-id="' + esc(req.id) + '">Accept · ' + money(w.fare) + '</button>' +
      '</div>' +
    '</article>';
  }

  function riderNavigation(s, req) {
    const offer = req.matchedOffer || H.myOffer(s);
    const error = ui.otpError || '';
    const otpValue = ui.otpValue || s.rider.otpInput || '';
    return '<div class="screen">' +
      screenHead('Rider', 'Pick up passenger', '<span class="badge green">Seat reserved</span>', s) +
      progressRail(['Route', 'Requests', 'Pickup', 'Ride'], 2) +
      mapCard('rider', 'tall', '', 'Navigation to pickup') +
      personCard(req, '★ ' + Number(req.rating || 4.5).toFixed(1) + ' · ' + esc(req.department || 'Campus member'), 'rider') +
      tripPoints(req.pickupLabel, req.dropLabel,
        City.formatMeters(offer.Xa && offer.Xa.distanceM || 0) + ' from route',
        'Fare ' + money(offer.fare)) +
      '<form class="otp-form" data-form="verify-otp">' +
        '<span class="otp-label">Ask ' + esc(req.name.split(' ')[0]) + ' for the 4-digit pickup OTP</span>' +
        '<input class="otp-input" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="4" ' +
          'value="' + esc(otpValue) + '" placeholder="••••" aria-label="Four-digit pickup OTP" data-focus-key="otp-input">' +
        (error ? '<p class="otp-error">' + esc(error) + '</p>' : '') +
        '<div class="otp-hint">OTP assigned by the store · ' + icon('lock') +
          '<button type="button" data-action="fill-otp">Autofill demo OTP</button></div>' +
        '<button class="btn primary block" type="submit">' + icon('check') + 'Verify &amp; start ride</button>' +
      '</form>' +
      '<div class="sec-actions">' +
        '<button class="btn" type="button" data-action="share-trip">' + icon('share') + 'Share trip</button>' +
        '<button class="btn danger" type="button" data-action="sos">' + icon('sos') + 'SOS</button>' +
      '</div>' +
      '<button class="btn ghost block" style="margin-top:8px" type="button" data-action="call" data-name="' + esc(req.name) + '">' + icon('phone') + 'Call passenger (demo)</button>' +
      '<p class="muted-note" style="margin-top:8px;text-align:center">The shared seat is already reserved. The passenger sees this OTP on their phone.</p>' +
    '</div>';
  }

  function riderInRide(s, req) {
    const offer = req.matchedOffer || {};
    return '<div class="screen">' +
      screenHead('Rider', 'Ride in progress', '<span class="badge blue">In ride</span>', s) +
      progressRail(['Route', 'Requests', 'Pickup', 'Ride'], 3) +
      '<div class="state-hero blue">' +
        '<span class="state-icon">' + icon('route') + '</span>' +
        '<div class="state-copy"><span class="kicker">Drop-off</span>' +
          '<h2>' + esc(req.dropLabel) + '</h2><p>' + esc(req.name) + ' · OTP verified · ' + rideEta(req) + ' remaining</p></div>' +
      '</div>' +
      mapCard('rider', 'tall', '', 'Shared route') +
      tripPoints(req.pickupLabel, req.dropLabel, 'Collected', 'Fare ' + money(offer.fare)) +
      '<div class="earn-card">' +
        '<div><span>You earn</span><b>' + money(offer.fare) + '</b><small>fuel offset</small></div>' +
        '<div><span>Shared distance</span><b>' + City.formatKm(offer.sharedKm || 0) + '</b><small>cost-split</small></div>' +
      '</div>' +
      '<div class="sec-actions">' +
        '<button class="btn" type="button" data-action="share-trip">' + icon('share') + 'Share trip</button>' +
        '<button class="btn danger" type="button" data-action="sos">' + icon('sos') + 'SOS</button>' +
      '</div>' +
      '<div class="trip-actions">' +
        '<button class="btn primary block" type="button" data-action="complete-rider-ride">' + icon('check') + 'Complete ride</button>' +
        '<button class="btn ghost" type="button" data-action="call" data-name="' + esc(req.name) + '">' + icon('phone') + 'Call passenger (demo)</button>' +
      '</div>' +
    '</div>';
  }

  function riderCompleted(s, req) {
    const offer = req.matchedOffer || {};
    return '<div class="screen">' +
      screenHead('Rider', 'Ride complete', '<span class="badge green">Paid</span>', s) +
      '<div class="summary-card">' +
        '<span class="summary-kicker">Campus Pool · rider receipt</span>' +
        '<h2>' + esc(req.name) + '</h2>' +
        '<p>' + esc(req.pickupLabel) + ' → ' + esc(req.dropLabel) + '</p>' +
        '<div class="summary-total"><span class="total">' + money(offer.fare) + '<small> earned</small></span>' +
          '<span class="saved">' + City.formatKm(offer.sharedKm || 0) + ' shared<br>' + s.rider.freeSeats + ' seats free</span></div>' +
      '</div>' +
      '<div class="earn-card">' +
        '<div><span>Detour</span><b>+' + Number(offer.detourKm || 0).toFixed(1) + ' km</b><small>within your limit</small></div>' +
        '<div><span>Passenger rating</span><b>★ ' + Number(req.rating || 4.5).toFixed(1) + '</b><small>community trust</small></div>' +
      '</div>' +
      '<div class="rating-card">' +
        '<h3>Seat released</h3>' +
        '<p>Your free-seat count was updated when the trip completed. Go back online for the next request.</p>' +
      '</div>' +
      '<div class="completed-actions">' +
        '<button class="btn primary block" type="button" data-action="clear-rider">' + icon('route') + 'Back to listening</button>' +
        '<button class="btn block" type="button" data-action="rate-report">' + icon('alert') + 'Report a problem (demo)</button>' +
        '<a class="btn block ghost" href="demo.html">Open the algorithm demo ' + icon('arrow') + '</a>' +
      '</div>' +
    '</div>';
  }

  /* ---------------------------------------------------------------------
     Modals
     --------------------------------------------------------------------- */
  function modalCloseButton() {
    return '<button class="modal-close" type="button" data-action="close-modal" aria-label="Close dialog">' + icon('close') + '</button>';
  }

  function modalShell(title, copy, body, actions, wide) {
    return '<div class="modal-backdrop" data-modal-backdrop>' +
      '<div class="modal ' + (wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="modalTitle">' +
        '<div class="modal-head"><div><h3 id="modalTitle">' + esc(title) + '</h3>' +
          (copy ? '<p>' + esc(copy) + '</p>' : '') + '</div>' + modalCloseButton() + '</div>' +
        body +
        (actions ? '<div class="modal-actions">' + actions + '</div>' : '') +
      '</div>' +
    '</div>';
  }

  function settingsModal(s) {
    return modalShell('Demo settings', 'Tune the search timer and simulation speed. State is shared between the phones and any open tabs.',
      '<div class="settings-list">' +
        '<div class="setting-row">' +
          '<span class="setting-copy"><b>Search timer</b><span>How long a request waits for a rider.</span></span>' +
          '<select data-change="setting" data-key="searchTimeoutSec" aria-label="Search timer length">' +
            [120, 150, 180].map((v) => '<option value="' + v + '"' + (Number(s.settings.searchTimeoutSec) === v ? ' selected' : '') + '>' + (v / 60).toFixed(1).replace('.0', '') + ' min</option>').join('') +
          '</select>' +
        '</div>' +
        '<div class="setting-row">' +
          '<span class="setting-copy"><b>Demo speed</b><span>Accelerates the countdown only.</span></span>' +
          '<div class="segmented" role="group" aria-label="Demo speed">' +
            [1, 5, 20].map((v) => '<button type="button" data-action="setting-speed" data-value="' + v + '" aria-pressed="' + (Number(s.settings.demoSpeed) === v) + '">' + v + '×</button>').join('') +
          '</div>' +
        '</div>' +
        '<div class="setting-row">' +
          '<span class="setting-copy"><b>View</b><span>Split view is best on a wide screen.</span></span>' +
          '<div class="segmented" role="group" aria-label="View mode">' +
            '<button type="button" data-action="set-mode" data-mode="single" aria-pressed="' + (ui.mode === 'single') + '">Single</button>' +
            '<button type="button" data-action="set-mode" data-mode="split" aria-pressed="' + (ui.mode === 'split') + '">Split</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-note">Matching is live. Sending a request in one phone immediately changes the other. The seeded campus clock is fixed at 08:30 so the dataset stays consistent.</div>',
      '<button class="btn ghost" type="button" data-action="close-modal">Done</button>' +
      '<button class="btn danger" type="button" data-action="confirm-reset">Reset demo data</button>');
  }

  function shareModal(s, role) {
    const req = role === 'rider' ? H.currentRiderRequest(s) : H.currentPassengerRequest(s);
    const offer = req && req.matchedOffer;
    const code = req ? (req.otp || H.otpFor(req.id, offer && offer.offerId)) : 'CP-DEMO';
    const label = req ? (req.pickupLabel || 'Campus') + ' → ' + (req.dropLabel || 'Campus') : 'Campus trip';
    return modalShell('Share this trip', 'Mock share sheet. No messages or links leave this page.',
      '<div class="share-sheet">' +
        '<div class="share-code"><span>Trip code</span><b>' + esc(code) + '</b></div>' +
        '<div class="share-links">' +
          '<button class="share-link" type="button" data-action="share-demo">' + icon('shield') + '<span>Send to a trusted campus contact</span></button>' +
          '<button class="share-link" type="button" data-action="share-demo">' + icon('phone') + '<span>Share live location with campus security</span></button>' +
          '<button class="share-link" type="button" data-action="share-demo">' + icon('route') + '<span>' + esc(label) + '</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="modal-note">In a production app this would attach the live ride, rider identity and OTP state. This is a clearly labelled mock.</div>',
      '<button class="btn primary" type="button" data-action="close-modal">Done</button>');
  }

  function sosModal() {
    return modalShell('Campus security SOS', 'This is a simulation. No call is placed from the prototype.',
      '<div class="sos-box">' +
        '<span class="sos-icon">' + icon('sos') + '</span>' +
        '<div><b>Emergency assistance</b><p>Campus security is standing by for verified students. Share this trip and stay on the line.</p>' +
          '<span class="sos-number">080-5555-0100</span></div>' +
      '</div>' +
      '<div class="modal-note">In a real emergency call campus security directly. This prototype does not connect to emergency services.</div>',
      '<button class="btn ghost" type="button" data-action="close-modal">Close</button>' +
      '<button class="btn danger" type="button" data-action="call-security">' + icon('phone') + 'Call security (demo)</button>');
  }

  function profileModal(s, role) {
    const profile = profileFor(s, role);
    return modalShell('Demo profile', 'Switch the student attached to this side of the demo. The verified campus ID and ratings stay in the store.',
      '<div class="profile-detail">' + avatar(profile, 'lg') +
        '<div><h4>' + esc(profile.name) + '</h4><p>' + esc(profile.dept) + ' · ' + esc(profile.year) + ' · ' + esc(role) + '</p>' +
          '<div class="profile-badges"><span class="badge green">Campus ID verified</span><span class="badge gold">★ ' + Number(profile.rating).toFixed(1) + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="profile-picker" style="margin-top:12px;max-height:300px">' +
        s.profiles.map((p) => profileOption(s, role, p)).join('') +
      '</div>' +
      '<div class="modal-note">Profiles are synthetic. Ratings and department filters are used by the real matching engine.</div>',
      '<button class="btn primary" type="button" data-action="close-modal">Done</button>');
  }

  function reportModal() {
    return modalShell('Report a problem', 'Tell campus safety what happened. This mock submission is not sent anywhere.',
      '<div class="report-box"><textarea placeholder="Describe the issue with this ride…" aria-label="Problem description"></textarea></div>' +
      '<div class="modal-note">For a real emergency, use the SOS sheet instead. Reports are stored only for the duration of this demo.</div>',
      '<button class="btn ghost" type="button" data-action="close-modal">Cancel</button>' +
      '<button class="btn primary" type="button" data-action="submit-report">Submit report</button>');
  }

  function safetyModal() {
    return modalShell('Safety on Campus Pool', 'Campus-specific safeguards used in this prototype.',
      '<div class="recovery-list">' +
        '<div class="recovery-btn"><span class="ri">' + icon('shield') + '</span><span class="rc"><b>Campus ID verified</b><span>Every demo profile carries a verified college identity.</span></span></div>' +
        '<div class="recovery-btn"><span class="ri">' + icon('lock') + '</span><span class="rc"><b>Pickup OTP</b><span>The rider enters the four digits shown only to the passenger.</span></span></div>' +
        '<div class="recovery-btn"><span class="ri">' + icon('share') + '</span><span class="rc"><b>Live trip sharing</b><span>Share a mock trip sheet with a trusted contact.</span></span></div>' +
        '<div class="recovery-btn"><span class="ri">' + icon('sos') + '</span><span class="rc"><b>Campus security SOS</b><span>One tap opens the security contact sheet.</span></span></div>' +
      '</div>',
      '<button class="btn primary" type="button" data-action="close-modal">Got it</button>');
  }

  function callModal(name) {
    return modalShell('Call ' + name, 'This is a demo call sheet. No phone call is placed.',
      '<div class="profile-detail">' + avatar({ name }) +
        '<div><h4>' + esc(name) + '</h4><p>Campus phone number hidden in this prototype</p>' +
          '<div class="profile-badges"><span class="badge green">Masked number</span><span class="badge gray">Mock call</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-note">In production, a masked number protects both students. The prototype stays fully offline.</div>',
      '<button class="btn ghost" type="button" data-action="close-modal">Cancel</button>' +
      '<button class="btn primary" type="button" data-action="call-demo">' + icon('phone') + 'Start mock call</button>');
  }

  function resetModal() {
    return modalShell('Reset the demo?', 'This restores the seeded campus state, clears your request and releases all accepted seats.',
      '<div class="modal-note">Useful before a walkthrough. The reset is shared with every open Campus Pool tab.</div>',
      '<button class="btn ghost" type="button" data-action="close-modal">Cancel</button>' +
      '<button class="btn danger" type="button" data-action="reset-now">' + icon('reset') + 'Reset everything</button>');
  }

  function modalMarkup(s) {
    if (!ui.modal) return '';
    switch (ui.modal.type) {
      case 'settings': return settingsModal(s);
      case 'share': return shareModal(s, ui.modal.role || ui.role);
      case 'sos': return sosModal();
      case 'profile': return profileModal(s, ui.modal.role || ui.role);
      case 'report': return reportModal();
      case 'safety': return safetyModal();
      case 'call': return callModal(ui.modal.name || 'Campus member');
      case 'reset': return resetModal();
      default: return '';
    }
  }

  function renderModal(focusFirst) {
    const host = $('#modalRoot');
    if (!host) return;
    host.innerHTML = modalMarkup(Store.getState());
    if (!ui.modal) return;
    if (focusFirst) {
      const target = host.querySelector('[data-autofocus], .modal-close, button, input, select, textarea');
      if (target) {
        try { target.focus({ preventScroll: true }); } catch (err) { target.focus(); }
      }
    }
  }

  function openModal(type, data) {
    ui.lastFocus = document.activeElement;
    ui.modal = { type, data: data || {} };
    ui.modal.role = (data && data.role) || ui.role;
    ui.modal.name = data && data.name;
    renderModal(true);
  }

  function closeModal() {
    ui.modal = null;
    renderModal(false);
    if (ui.lastFocus && ui.lastFocus.isConnected) {
      try { ui.lastFocus.focus({ preventScroll: true }); } catch (err) { ui.lastFocus.focus(); }
    }
    ui.lastFocus = null;
  }

  /* ---------------------------------------------------------------------
     Render + state sync
     --------------------------------------------------------------------- */
  function captureScrolls() {
    const out = {};
    $$('[data-phone-scroll]').forEach((el) => {
      out[el.dataset.phoneScroll] = el.scrollTop;
    });
    return out;
  }

  function restoreScrolls(scrolls) {
    $$('[data-phone-scroll]').forEach((el) => {
      const key = el.dataset.phoneScroll;
      if (Object.prototype.hasOwnProperty.call(scrolls, key)) el.scrollTop = scrolls[key];
    });
  }

  function scrollPhoneTop(role) {
    const el = $('[data-phone-scroll="' + (role || ui.role) + '"]');
    if (el) el.scrollTop = 0;
  }

  function updateCountdowns(s) {
    s = s || Store.getState();
    const req = H.currentPassengerRequest(s);
    if (!req || req.status !== STATUS.SEARCHING) return;
    const rem = H.remainingMs(s, req);
    const total = Math.max(1, (req.searchTimeoutSec || s.settings.searchTimeoutSec) * 1000 /
      (req.searchSpeed || s.settings.demoSpeed || 1));
    const pct = Math.max(0, Math.min(100, rem / total * 100));
    $$('[data-countdown]').forEach((el) => { el.textContent = countdownText(rem); });
    $$('[data-countdown-bar]').forEach((el) => {
      el.style.width = pct + '%';
      el.classList.toggle('low', pct < 22);
    });
  }

  function render() {
    const s = Store.getState();
    const root = $('#appRoot');
    if (!root) return;
    const scrolls = captureScrolls();
    const token = ui.focusToken;
    ui.focusToken = null;

    renderTopbar(s);
    root.innerHTML = ui.screen === 'welcome' ? welcomeMarkup(s) : appStage(s);
    mountMaps(s);
    restoreScrolls(scrolls);
    updateCountdowns(s);
    restoreFocus(token);
  }

  function afterNavigate(role) {
    ui.focusToken = null;
    scrollPhoneTop(role || ui.role);
  }

  /* ---------------------------------------------------------------------
     Event handling
     --------------------------------------------------------------------- */
  function setMode(mode) {
    if (mode !== 'single' && mode !== 'split') return;
    ui.mode = mode;
    ui.pinTarget = null;
    render();
  }

  function setRole(role) {
    if (role !== 'passenger' && role !== 'rider') return;
    ui.role = role;
    ui.pinTarget = null;
    render();
  }

  function modalRefresh() {
    if (ui.modal) renderModal(false);
  }

  function handleAction(action, el) {
    const role = el.dataset.role || ui.role;
    switch (action) {
      case 'home':
        ui.screen = 'welcome';
        ui.pinTarget = null;
        closeModal();
        render();
        break;
      case 'start-demo':
        ui.screen = 'app';
        ui.role = role === 'rider' ? 'rider' : 'passenger';
        ui.pinTarget = null;
        render();
        break;
      case 'set-mode':
        setMode(el.dataset.mode);
        if (ui.modal && ui.modal.type === 'settings') renderModal(false);
        break;
      case 'set-role':
        setRole(el.dataset.role);
        scrollPhoneTop(el.dataset.role);
        break;
      case 'welcome-role':
        ui.welcomeRole = el.dataset.role === 'rider' ? 'rider' : 'passenger';
        render();
        break;
      case 'profile-modal':
        openModal('profile', { role });
        break;
      case 'set-profile':
        run({ type: 'SET_PROFILE', payload: { role, profileId: el.dataset.profileId } },
          { focusToken: focusToken(el) });
        if (ui.modal && ui.modal.type === 'profile') renderModal(false);
        break;
      case 'pin-target': {
        const which = el.dataset.which;
        const same = ui.pinTarget && ui.pinTarget.role === role && ui.pinTarget.which === which;
        ui.pinTarget = same ? null : { role, which };
        ui.focusToken = focusToken(el);
        render();
        break;
      }
      case 'swap-passenger':
        run({ type: 'SWAP_PASSENGER_PLACES' }, { focusToken: focusToken(el) });
        break;
      case 'swap-rider':
        run({ type: 'SWAP_RIDER_PLACES' }, { focusToken: focusToken(el) });
        break;
      case 'passenger-field':
        run({
          type: 'SET_PASSENGER_FIELD',
          payload: { field: el.dataset.field, value: el.dataset.value }
        }, { focusToken: focusToken(el) });
        break;
      case 'rider-field':
        run({
          type: 'SET_RIDER_FIELD',
          payload: { field: el.dataset.field, value: el.dataset.value }
        }, { focusToken: focusToken(el) });
        break;
      case 'passenger-toggle': {
        const draft = Store.getState().passenger.draft;
        const field = el.dataset.field;
        run({
          type: 'SET_PASSENGER_FIELD',
          payload: { field, value: !draft[field] }
        }, { focusToken: focusToken(el) });
        break;
      }
      case 'passenger-seats': {
        const draft = Store.getState().passenger.draft;
        const next = Math.max(1, Math.min(4, draft.seats + Number(el.dataset.delta || 0)));
        run({ type: 'SET_PASSENGER_FIELD', payload: { field: 'seats', value: next } },
          { focusToken: focusToken(el) });
        break;
      }
      case 'rider-seats': {
        const s = Store.getState();
        const max = s.rider.draft.vehicle === '2W' ? 1 : 4;
        const next = Math.max(1, Math.min(max, s.rider.freeSeats + Number(el.dataset.delta || 0)));
        run({ type: 'SET_RIDER_FIELD', payload: { field: 'seats', value: next } },
          { focusToken: focusToken(el) });
        break;
      }
      case 'send-request': {
        const result = run({ type: 'SEND_REQUEST' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'cancel-request': {
        const result = run({ type: 'CANCEL_REQUEST' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'retry-search': {
        const result = run({ type: 'RETRY_SEARCH' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'widen-search': {
        const result = run({ type: 'WIDEN_SEARCH' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'schedule-instead': {
        const result = run({ type: 'SCHEDULE_INSTEAD' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'new-passenger-ride': {
        const result = run({ type: 'NEW_PASSENGER_RIDE' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'simulate-accept': {
        const result = run({ type: 'SIMULATE_ACCEPT' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'setting-speed': {
        const value = Number(el.dataset.value);
        run({ type: 'SET_SETTING', payload: { key: 'demoSpeed', value } },
          { focusToken: focusToken(el) });
        if (ui.modal && ui.modal.type === 'settings') {
          renderModal(false);
          const target = $('#modalRoot [data-action="setting-speed"][data-value="' + value + '"]');
          if (target) target.focus();
        }
        break;
      }
      case 'toggle-accepting':
        run({ type: 'TOGGLE_ACCEPTING' }, { focusToken: focusToken(el) });
        break;
      case 'accept-request': {
        const result = run({
          type: 'ACCEPT_REQUEST',
          payload: { requestId: el.dataset.requestId, offerId: 'MY' }
        });
        if (result.ok) afterNavigate('rider');
        break;
      }
      case 'reject-request':
        run({ type: 'REJECT_REQUEST', payload: { requestId: el.dataset.requestId } },
          { focusToken: focusToken(el) });
        break;
      case 'fill-otp':
        ui.otpError = '';
        ui.otpValue = '';
        run({ type: 'FILL_DEMO_OTP' }, { focusToken: focusToken(el) });
        break;
      case 'start-passenger-ride': {
        const result = run({ type: 'START_RIDE_PASSENGER_DEMO' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'complete-passenger-ride': {
        const result = run({ type: 'COMPLETE_RIDE_PASSENGER_DEMO' });
        if (result.ok) afterNavigate('passenger');
        break;
      }
      case 'complete-rider-ride': {
        const result = run({ type: 'COMPLETE_RIDE' });
        if (result.ok) afterNavigate('rider');
        break;
      }
      case 'clear-rider': {
        const result = run({ type: 'CLEAR_RIDER_ACCEPTED' });
        if (result.ok) afterNavigate('rider');
        break;
      }
      case 'rate-ride':
        run({ type: 'RATE_RIDE', payload: { value: Number(el.dataset.value) } },
          { focusToken: focusToken(el) });
        break;
      case 'add-request': {
        const result = run({ type: 'ADD_RANDOM_REQUEST' }, { focusToken: focusToken(el) });
        if (result.ok) toast('A new simulated passenger request joined the pool.', 'ok');
        break;
      }
      case 'open-settings':
        openModal('settings');
        break;
      case 'confirm-reset':
        openModal('reset');
        break;
      case 'reset-now':
        closeModal();
        ui.screen = 'app';
        ui.pinTarget = null;
        Store.dispatch({ type: 'RESET_DEMO' });
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'share-trip':
        openModal('share', { role });
        break;
      case 'share-demo':
        toast('Mock trip shared with a trusted contact.', 'ok');
        closeModal();
        break;
      case 'sos':
        openModal('sos');
        break;
      case 'call':
        openModal('call', { name: el.dataset.name || 'Campus member' });
        break;
      case 'call-demo':
        closeModal();
        toast('Mock call started. No audio leaves this page.', 'ok');
        break;
      case 'call-security':
        closeModal();
        toast('Campus security mock line: 080-5555-0100.', 'ok');
        break;
      case 'safety':
        openModal('safety');
        break;
      case 'rate-report':
        openModal('report');
        break;
      case 'submit-report':
        closeModal();
        toast('Problem report recorded for this demo session.', 'ok');
        break;
      default:
        break;
    }
  }

  function handleSubmit(form) {
    const type = form.dataset.form;
    if (type === 'verify-otp') {
      const input = form.querySelector('input[name="otp"]');
      const otp = input ? input.value.trim() : '';
      ui.otpValue = otp;
      ui.otpError = '';
      if (!/^\d{4}$/.test(otp)) {
        ui.otpError = 'Enter the four digits shown on the passenger\u2019s phone.';
        render();
        toast(ui.otpError, 'error');
        return;
      }
      const result = Store.dispatch({ type: 'VERIFY_OTP_AND_START', payload: { otp } });
      if (!result.ok) {
        ui.otpError = result.error || 'That OTP did not match.';
        render();
        toast(ui.otpError, 'error');
        const next = $('input[name="otp"]');
        if (next) {
          next.focus();
          next.select();
        }
      } else {
        ui.otpValue = '';
        ui.otpError = '';
        afterNavigate('rider');
      }
    } else if (type === 'report') {
      closeModal();
      toast('Problem report recorded for this demo session.', 'ok');
    }
  }

  function handleChange(el) {
    const kind = el.dataset.change;
    if (kind === 'place') {
      const role = el.dataset.role;
      const which = el.dataset.which;
      const type = role === 'rider' ? 'SET_RIDER_PLACE' : 'SET_PASSENGER_PLACE';
      run({
        type,
        payload: { which, placeText: el.value }
      }, { focusToken: focusToken(el) });
      return;
    }
    if (kind === 'passenger-field') {
      run({
        type: 'SET_PASSENGER_FIELD',
        payload: { field: el.dataset.field, value: el.value }
      }, { focusToken: focusToken(el) });
      return;
    }
    if (kind === 'rider-field') {
      run({
        type: 'SET_RIDER_FIELD',
        payload: { field: el.dataset.field, value: el.value }
      }, { focusToken: focusToken(el) });
      return;
    }
    if (kind === 'setting') {
      run({ type: 'SET_SETTING', payload: { key: el.dataset.key, value: el.value } },
        { focusToken: focusToken(el) });
    }
  }

  function handleInput(el) {
    if (el.matches('[data-range-output]')) {
      const control = el.closest('.detour-control');
      const out = control && control.querySelector('[data-detour-output]');
      if (out) out.textContent = Number(el.value).toFixed(1) + ' km';
    }
    if (el.name === 'otp') {
      ui.otpValue = el.value;
      if (ui.otpError) ui.otpError = '';
    }
  }

  function focusablesIn(container) {
    return $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', container)
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
  }

  function handleKeydown(event) {
    if (!ui.modal) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = $('#modalRoot .modal');
    if (!dialog) return;
    const list = focusablesIn(dialog);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ---------------------------------------------------------------------
     Timer + bootstrap
     --------------------------------------------------------------------- */
  let expireGuard = null;

  function tickTimer() {
    const s = Store.getState();
    const req = H.currentPassengerRequest(s);
    updateCountdowns(s);
    if (!req || req.status !== STATUS.SEARCHING || !req.deadlineAt) return;
    const rem = H.remainingMs(s, req);
    if (rem <= 0 && expireGuard !== req.id) {
      expireGuard = req.id;
      const result = Store.dispatch({ type: 'EXPIRE_REQUEST', payload: { requestId: req.id } });
      expireGuard = null;
      if (result && result.ok) afterNavigate('passenger');
    }
  }

  function wireEvents() {
    document.addEventListener('click', (event) => {
      if (ui.modal) {
        const backdrop = event.target.closest('[data-modal-backdrop]');
        if (backdrop && event.target === backdrop) {
          closeModal();
          return;
        }
      }

      const canvas = event.target.closest('canvas[data-app-map]');
      if (canvas && !ui.modal) {
        mapClick(canvas, event.clientX, event.clientY);
        return;
      }

      const el = event.target.closest('[data-action]');
      if (!el || el.disabled) return;
      if (el.tagName === 'A') return;
      handleAction(el.dataset.action, el);
    });

    document.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-form]');
      if (!form) return;
      event.preventDefault();
      handleSubmit(form);
    });

    document.addEventListener('change', (event) => {
      const el = event.target.closest('[data-change]');
      if (!el) return;
      handleChange(el);
    });

    document.addEventListener('input', (event) => {
      const el = event.target.closest('[data-range-output], input[name="otp"]');
      if (el) handleInput(el);
    });

    document.addEventListener('keydown', handleKeydown);

    // A tab may be restored from the back/forward cache with stale state.
    window.addEventListener('pageshow', () => { render(); });
    window.addEventListener('resize', () => {
      // Redraw canvases on the next frame; the renderer normalises its backing
      // store itself, so a re-layout is enough.
      updateCountdowns();
    });
  }

  function bootstrap() {
    const params = new URLSearchParams(global.location.search);
    const view = params.get('view');
    const role = params.get('role');
    const start = params.get('start');
    const narrow = global.innerWidth <= 870;

    ui.mode = view === 'single' ? 'single' : view === 'split' ? 'split' : (narrow ? 'single' : 'split');
    if (role === 'rider' || role === 'passenger') ui.role = role;
    ui.welcomeRole = ui.role;
    if (start) {
      ui.screen = 'app';
      if (start === 'rider' || start === 'passenger') {
        ui.role = start;
        if (!view) ui.mode = narrow ? 'single' : ui.mode;
      }
      if (start === 'single') ui.mode = 'single';
      if (start === 'split') ui.mode = 'split';
    }

    const initial = Store.getState();
    ui.lastEventId = initial.lastEvent && initial.lastEvent.id ? initial.lastEvent.id : null;

    Store.subscribe((s) => {
      render();
      syncEventToast(s);
    });

    wireEvents();
    render();
    renderModal(false);
    global.setInterval(tickTimer, 500);
    global.requestAnimationFrame(mapAnimationLoop);
  }

  bootstrap();
})(typeof window !== 'undefined' ? window : globalThis);

