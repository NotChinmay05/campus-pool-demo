/* ==========================================================================
   Campus Pool — demo-render.js
   High-DPI canvas renderer for the algorithm demo. Everything drawn here is
   derived from the engine trace and the current stage/progress; the renderer
   never computes matching results.
   ========================================================================== */
(function (global) {
  'use strict';

  const City = global.CP.City;
  const PAD = 42;
  const NODE_RADIUS = 1.25;

  const COLORS = {
    bg: '#0a1220',
    blockA: '#0e1a2c',
    blockB: '#101d31',
    blockC: '#0c1929',
    park: '#0c2322',
    water: '#0b2233',
    local: '#2a3a50',
    arterial: '#3c5169',
    highway: '#4a617c',
    highwayDash: '#7991ab',
    label: '#8fa6bb',
    labelStrong: '#dbeafe',
    cyan: '#22d3ee',
    indigo: '#818cf8',
    white: '#f8fafc',
    gold: '#fbbf24'
  };

  const PARK_CELLS = new Set(['0,3', '0,4', '1,4', '5,0', '6,0', '7,2', '10,5', '12,7', '3,2']);
  const WATER_CELLS = new Set(['0,5', '12,2']);

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function easeOut(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  function easeInOut(t) {
    t = clamp(t, 0, 1);
    return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function hash(x, y) {
    let h = x * 374761393 + y * 668265263;
    h = (h ^ (h >> 13)) * 1274126177;
    return (h ^ (h >> 16)) >>> 0;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    const staticCanvas = document.createElement('canvas');
    const staticCtx = staticCanvas.getContext('2d');
    const stateRef = { dpr: 1, w: 0, h: 0, view: null };
    let hits = [];
    let lastState = null;

    function computeView(w, h) {
      const scale = Math.min((w - PAD * 2) / 14, (h - PAD * 2) / 9);
      return {
        scale,
        ox: (w - 14 * scale) / 2,
        oy: (h - 9 * scale) / 2,
        w,
        h
      };
    }

    function toScreen(x, y) {
      const v = stateRef.view;
      return { x: v.ox + x * v.scale, y: v.oy + y * v.scale };
    }

    function line(ctx2, a, b) {
      const p = toScreen(a.x, a.y);
      const q = toScreen(b.x, b.y);
      ctx2.moveTo(p.x, p.y);
      ctx2.lineTo(q.x, q.y);
    }

    /* ---------------------------------------------------------------------
       Static city layer
       --------------------------------------------------------------------- */
    function drawStatic() {
      const { w, h, view } = stateRef;
      const sctx = staticCtx;
      sctx.setTransform(stateRef.dpr, 0, 0, stateRef.dpr, 0, 0);
      sctx.clearRect(0, 0, w, h);
      sctx.fillStyle = COLORS.bg;
      sctx.fillRect(0, 0, w, h);

      // Subtle atmospheric wash.
      const wash = sctx.createRadialGradient(w * .28, h * .24, 0, w * .28, h * .24, Math.max(w, h) * .9);
      wash.addColorStop(0, 'rgba(16, 185, 129, .075)');
      wash.addColorStop(.45, 'rgba(14, 116, 144, .035)');
      wash.addColorStop(1, 'rgba(2, 6, 23, 0)');
      sctx.fillStyle = wash;
      sctx.fillRect(0, 0, w, h);

      // City blocks.
      for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 13; x += 1) {
          const key = x + ',' + y;
          const p = toScreen(x + .08, y + .08);
          const q = toScreen(x + .92, y + .92);
          let fill = COLORS.blockA;
          if (PARK_CELLS.has(key)) fill = COLORS.park;
          else if (WATER_CELLS.has(key)) fill = COLORS.water;
          else if (hash(x, y) % 3 === 0) fill = COLORS.blockB;
          else if (hash(x, y) % 7 === 0) fill = COLORS.blockC;
          sctx.fillStyle = fill;
          roundRect(sctx, p.x, p.y, q.x - p.x, q.y - p.y, Math.max(2, view.scale * .018));
          sctx.fill();
        }
      }

      // A few tiny building footprints, deterministic.
      for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 13; x += 1) {
          const key = x + ',' + y;
          if (PARK_CELLS.has(key) || WATER_CELLS.has(key)) continue;
          const n = 1 + (hash(x + 3, y + 5) % 2);
          for (let i = 0; i < n; i += 1) {
            const hx = hash(x * 7 + i, y * 11 + i) % 1000 / 1000;
            const hy = hash(x * 13 + i, y * 17 + i) % 1000 / 1000;
            const bw = .1 + (hash(x + i, y) % 12) / 100;
            const bh = .08 + (hash(x, y + i) % 10) / 100;
            const p = toScreen(x + .18 + hx * .55, y + .18 + hy * .55);
            sctx.fillStyle = 'rgba(148, 163, 184, .055)';
            sctx.fillRect(p.x, p.y, Math.max(2, bw * view.scale), Math.max(2, bh * view.scale));
          }
        }
      }

      // Roads: casing first, then surface, then highway dashes.
      const groups = { local: [], arterial: [], highway: [] };
      City.geoEdges.forEach((e) => {
        const a = City.nodes.get(e.a);
        const b = City.nodes.get(e.b);
        if (a && b) groups[e.type].push([a, b]);
      });
      const casing = { local: 3.4, arterial: 6.4, highway: 9.2 };
      const width = { local: 2.1, arterial: 4.4, highway: 6.8 };
      const color = { local: COLORS.local, arterial: COLORS.arterial, highway: COLORS.highway };
      ['local', 'arterial', 'highway'].forEach((type) => {
        sctx.beginPath();
        groups[type].forEach(([a, b]) => line(sctx, a, b));
        sctx.lineCap = 'round';
        sctx.strokeStyle = 'rgba(3, 8, 17, .55)';
        sctx.lineWidth = casing[type];
        sctx.stroke();
      });
      ['local', 'arterial', 'highway'].forEach((type) => {
        sctx.beginPath();
        groups[type].forEach(([a, b]) => line(sctx, a, b));
        sctx.lineCap = 'round';
        sctx.strokeStyle = color[type];
        sctx.lineWidth = width[type];
        sctx.stroke();
      });
      // Center dashes on the two fast corridors.
      sctx.beginPath();
      groups.highway.forEach(([a, b]) => line(sctx, a, b));
      sctx.setLineDash([6, 8]);
      sctx.strokeStyle = 'rgba(160, 183, 205, .24)';
      sctx.lineWidth = 1;
      sctx.stroke();
      sctx.setLineDash([]);

      // Landmark markers + labels.
      sctx.textBaseline = 'middle';
      City.LANDMARKS.forEach((lm) => {
        const p = toScreen(lm.x, lm.y);
        const isTransit = lm.kind === 'transit';
        sctx.save();
        sctx.translate(p.x, p.y);
        sctx.fillStyle = 'rgba(226, 236, 247, .92)';
        if (isTransit) {
          sctx.rotate(Math.PI / 4);
          sctx.fillRect(-3.4, -3.4, 6.8, 6.8);
        } else if (lm.kind === 'park') {
          sctx.beginPath();
          sctx.arc(0, 0, 3.6, 0, Math.PI * 2);
          sctx.fill();
        } else {
          roundRect(sctx, -3.2, -3.2, 6.4, 6.4, 1.6);
          sctx.fill();
        }
        sctx.restore();
        sctx.font = '600 9px ' + getComputedStyle(canvas).fontFamily;
        sctx.fillStyle = COLORS.label;
        sctx.textAlign = 'left';
        sctx.fillText(lm.short, p.x + 7, p.y + 9);
      });

      // Scale bar is DOM; add a small compass mark.
      sctx.save();
      sctx.translate(w - 34, 30);
      sctx.strokeStyle = 'rgba(148, 163, 184, .35)';
      sctx.fillStyle = 'rgba(203, 213, 225, .55)';
      sctx.lineWidth = 1;
      sctx.beginPath();
      sctx.moveTo(0, 8); sctx.lineTo(0, -8);
      sctx.stroke();
      sctx.beginPath();
      sctx.moveTo(0, -12); sctx.lineTo(-3.5, -6); sctx.lineTo(3.5, -6); sctx.closePath();
      sctx.fill();
      sctx.font = '700 8px ' + getComputedStyle(canvas).fontFamily;
      sctx.textAlign = 'center';
      sctx.fillText('N', 0, 16);
      sctx.restore();
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(10, rect.width);
      const h = Math.max(10, rect.height);
      const dpr = Math.min(2.5, global.devicePixelRatio || 1);
      stateRef.dpr = dpr;
      stateRef.w = w;
      stateRef.h = h;
      stateRef.view = computeView(w, h);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      staticCanvas.width = canvas.width;
      staticCanvas.height = canvas.height;
      drawStatic();
      if (lastState) draw(lastState, performance.now());
    }

    /* ---------------------------------------------------------------------
       Drawing helpers
       --------------------------------------------------------------------- */
    function drawLabel(text, x, y, opts) {
      opts = opts || {};
      ctx.save();
      ctx.font = (opts.bold ? '700 ' : '600 ') + (opts.size || 9.5) + 'px ' + getComputedStyle(canvas).fontFamily;
      const padX = opts.padX || 5;
      const padY = opts.padY || 3;
      const width = ctx.measureText(text).width + padX * 2;
      const height = (opts.size || 9.5) + padY * 2 + 1;
      let ax = x;
      let ay = y;
      if (opts.align === 'center') ax -= width / 2;
      if (opts.align === 'right') ax -= width;
      roundRect(ctx, ax, ay, width, height, 4);
      ctx.fillStyle = opts.bg || 'rgba(7, 17, 31, .86)';
      ctx.fill();
      if (opts.border) {
        ctx.strokeStyle = opts.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = opts.color || '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, ax + padX, ay + height / 2 + .5);
      ctx.restore();
      return { w: width, h: height, x: ax, y: ay };
    }

    function pathFor(offerId) {
      return lastState ? lastState.pathMap.get(offerId) : null;
    }

    function nodePoint(nodeId) {
      const n = City.nodes.get(nodeId);
      return n ? toScreen(n.x, n.y) : null;
    }

    function pointAlongPath(path, t) {
      const ids = path.nodeIds;
      if (!ids.length) return null;
      const f = clamp(t, 0, 1) * (ids.length - 1);
      const i = Math.floor(f);
      const frac = f - i;
      const a = City.nodes.get(ids[i]);
      const b = City.nodes.get(ids[Math.min(ids.length - 1, i + 1)]);
      if (!a || !b) return null;
      const x = a.x + (b.x - a.x) * frac;
      const y = a.y + (b.y - a.y) * frac;
      return toScreen(x, y);
    }

    function strokePolyline(points, color, width, alpha, dash) {
      if (points.length < 2) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
      ctx.restore();
    }

    function screenPoints(path, fromIndex, toIndex) {
      const out = [];
      const a = Math.max(0, fromIndex);
      const b = Math.min(path.nodeIds.length - 1, toIndex);
      for (let i = a; i <= b; i += 1) {
        const n = City.nodes.get(path.nodeIds[i]);
        if (n) out.push(toScreen(n.x, n.y));
      }
      return out;
    }

    function drawArea(area, center, shape, progress, alphaMul) {
      if (!area) return;
      const radiusUnits = (lastState.trace.config.searchRadius / City.UNIT_KM) * easeOut(progress);
      const c = toScreen(center.x, center.y);
      const color = shape === 'circle' ? COLORS.cyan : COLORS.indigo;
      ctx.save();
      ctx.globalAlpha = alphaMul;
      ctx.beginPath();
      if (shape === 'circle') {
        ctx.arc(c.x, c.y, Math.max(1, radiusUnits * stateRef.view.scale), 0, Math.PI * 2);
      } else {
        const r = radiusUnits * stateRef.view.scale;
        ctx.rect(c.x - r, c.y - r, r * 2, r * 2);
      }
      ctx.fillStyle = shape === 'circle' ? 'rgba(34, 211, 238, .09)' : 'rgba(129, 140, 248, .08)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Corner ticks for bbox.
      if (shape === 'bbox') {
        const r = radiusUnits * stateRef.view.scale;
        ctx.strokeStyle = 'rgba(129, 140, 248, .85)';
        ctx.lineWidth = 1.4;
        const tick = Math.min(9, r * .25);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy]) => {
          ctx.beginPath();
          ctx.moveTo(c.x + dx * r, c.y + dy * r - dy * tick);
          ctx.lineTo(c.x + dx * r, c.y + dy * r);
          ctx.lineTo(c.x + dx * r - dx * tick, c.y + dy * r);
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    function drawRiderDot(pos, offer, opts) {
      const { alpha = 1, pulse = true, time = 0, badge = true, winner = false, label = false } = opts || {};
      if (!pos) return;
      const color = offer.color || COLORS.green;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pulse) {
        const p = (Math.sin(time / 520 + (offer.id.charCodeAt(0) || 0)) + 1) / 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 8 + p * 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha * (.08 + p * .08);
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, winner ? 7.5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = winner ? '#fde68a' : 'rgba(255,255,255,.85)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(3, 12, 10, .55)';
      ctx.fill();
      if (badge) {
        const labelText = offer.vehicle + ' · ' + offer.freeSeats;
        ctx.font = '700 8px ' + getComputedStyle(canvas).fontFamily;
        const tw = ctx.measureText(labelText).width;
        const bw = tw + 8;
        roundRect(ctx, pos.x - bw / 2, pos.y - 20, bw, 11, 4);
        ctx.fillStyle = 'rgba(7, 17, 31, .88)';
        ctx.fill();
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, pos.x, pos.y - 14.3);
      }
      if (label) {
        drawLabel(offer.name, pos.x + 11, pos.y + 2, {
          size: 9, bg: 'rgba(7,17,31,.9)', color: '#e2e8f0', border: 'rgba(148,163,184,.25)'
        });
      }
      ctx.restore();
    }

    function drawPassenger(time) {
      if (!lastState || lastState.stage < 1) return;
      const rs = City.resolvePoint(lastState.trace.request.pickupNodeId);
      const rd = City.resolvePoint(lastState.trace.request.dropNodeId);
      if (!rs || !rd) return;
      const p = toScreen(rs.x, rs.y);
      const d = toScreen(rd.x, rd.y);

      // Dashed hint before routes exist.
      if (lastState.stage === 1) {
        ctx.save();
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = 'rgba(248, 250, 252, .35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
        ctx.restore();
      }

      // Drop flag.
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.strokeStyle = COLORS.white;
      ctx.fillStyle = 'rgba(248,250,252,.12)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, 7); ctx.lineTo(0, -7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -7); ctx.lineTo(8, -4.5); ctx.lineTo(0, -2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(248, 250, 252, .9)';
      ctx.fill();
      ctx.restore();
      drawLabel('Drop', d.x + 7, d.y - 19, { size: 8, color: '#cbd5e1', bg: 'rgba(7,17,31,.75)' });

      // Pickup glow.
      const ringT = (time / 1200) % 1;
      ctx.save();
      for (let i = 0; i < 2; i += 1) {
        const t = (ringT + i * .5) % 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 + t * 22, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.32 * (1 - t)) + ')';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 20);
      glow.addColorStop(0, 'rgba(255,255,255,.55)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.white;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(34,211,238,.8)';
      ctx.stroke();
      ctx.restore();
      drawLabel('Pickup', p.x + 9, p.y + 4, { size: 8, color: '#e2e8f0', bg: 'rgba(7,17,31,.78)' });
    }

    function drawDecisionRider(time) {
      const dec = lastState.decision || {};
      const offerId = lastState.selectedOfferId;
      const path = pathFor(offerId);
      const offer = lastState.offerMap.get(offerId);
      if (!path || !offer) return;
      const dir = lastState.directionMap.get(offerId);
      const cond = lastState.conditionMap.get(offerId);
      if (!dir || !cond) return;

      let t = dec.progress || 0;
      let pos;
      let passengerPos = null;
      if (dec.status === 'accepted') {
        const orderA = dir.orderA - 1;
        const orderB = dir.orderB - 1;
        if (t < .3) {
          const f = easeInOut(t / .3) * (orderA / (path.nodeIds.length - 1));
          pos = pointAlongPath(path, f);
        } else if (t < .42) {
          pos = pointAlongPath(path, orderA / (path.nodeIds.length - 1));
          // Pickup pulse.
          ctx.save();
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 8 + ((time / 130) % 12), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(94, 234, 212, ' + (0.5 - ((time / 130) % 12) / 30) + ')';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        } else {
          const f0 = orderA / (path.nodeIds.length - 1);
          const f1 = orderB / (path.nodeIds.length - 1);
          const f = f0 + (f1 - f0) * easeInOut((t - .42) / .58);
          pos = pointAlongPath(path, f);
          passengerPos = pos;
        }
        if (pos) {
          // Subtle trail.
          ctx.save();
          ctx.globalAlpha = .18;
          ctx.fillStyle = offer.color;
          for (let i = 1; i <= 5; i += 1) {
            const trail = Math.max(0, t - i * .025);
            if (trail < 0.3) continue;
            const f0 = dir.orderA / (path.nodeIds.length - 1);
            const f1 = dir.orderB / (path.nodeIds.length - 1);
            const fp = f0 + (f1 - f0) * easeInOut((trail - .42) / .58);
            const tp = pointAlongPath(path, fp);
            if (tp) {
              ctx.beginPath();
              ctx.arc(tp.x, tp.y, 3.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }
      } else {
        pos = pointAlongPath(path, 0);
      }
      if (!pos) return;
      drawRiderDot(pos, offer, {
        alpha: 1, pulse: dec.status === 'accepted', winner: true, time,
        label: true
      });
      if (passengerPos && dec.status === 'accepted') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(passengerPos.x + 9, passengerPos.y + 7, 4.6, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
      if (dec.status === 'accepted' && t > .42) {
        drawLabel('OTP ' + (lastState.otp || '—') + ' · in ride', pos.x + 12, pos.y + 16, {
          size: 8, bg: 'rgba(4, 30, 24, .9)', color: '#5eead4', border: 'rgba(94,234,212,.3)'
        });
      }
      if (dec.status === 'accepted' && t >= .985) {
        drawLabel('Completed · ₹' + cond.fare.fare, pos.x + 12, pos.y - 28, {
          size: 9, bold: true, bg: 'rgba(6, 78, 59, .95)', color: '#d1fae5', border: 'rgba(94,234,212,.35)'
        });
      }
    }

    /* ---------------------------------------------------------------------
       Main render
       --------------------------------------------------------------------- */
    function draw(state, time) {
      lastState = state;
      state.pathMap = new Map(state.trace.paths.map((p) => [p.offerId, p]));
      state.offerMap = new Map(state.trace.offers.map((o) => [o.id, o]));
      state.intersectionMap = new Map(state.trace.intersections.map((x) => [x.offerId, x]));
      state.closestMap = new Map(state.trace.closest.map((x) => [x.offerId, x]));
      state.directionMap = new Map(state.trace.direction.map((x) => [x.offerId, x]));
      state.conditionMap = new Map(state.trace.conditions.map((x) => [x.offerId, x]));
      state.rankMap = new Map(state.trace.ranking.map((x) => [x.offerId, x]));

      const { w, h, dpr, view } = stateRef;
      if (!view) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(staticCanvas, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      hits = [];
      const stage = state.stage;
      const progress = clamp(state.progress, 0, 1);
      const offerMap = state.offerMap;
      const paths = state.trace.paths;
      const focus = state.focusOfferId;
      const survivors = new Set();
      state.trace.intersections.forEach((i) => {
        if (!i.eliminated) survivors.add(i.offerId);
      });
      const rankedSet = new Set(state.trace.ranking.map((r) => r.offerId));

      // --- search areas (below routes) ------------------------------------
      if (stage >= 4) {
        const areaP = stage === 4 ? easeOut(progress) : 1;
        const rs = City.resolvePoint(state.trace.request.pickupNodeId);
        const rd = City.resolvePoint(state.trace.request.dropNodeId);
        const shape = state.trace.config.searchShape;
        if (state.shapeAnim && state.shapeAnim.t < 1) {
          drawArea(state.trace.areas.CS, rs, state.shapeAnim.from, 1, (1 - state.shapeAnim.t) * .8);
          drawArea(state.trace.areas.CD, rd, state.shapeAnim.from, 1, (1 - state.shapeAnim.t) * .8);
          drawArea(state.trace.areas.CS, rs, state.shapeAnim.to, areaP, state.shapeAnim.t * .95);
          drawArea(state.trace.areas.CD, rd, state.shapeAnim.to, areaP, state.shapeAnim.t * .95);
        } else {
          drawArea(state.trace.areas.CS, rs, shape, areaP, .95);
          drawArea(state.trace.areas.CD, rd, shape, areaP, .95);
        }
        // Area captions.
        const radius = state.trace.config.searchRadius / City.UNIT_KM * stateRef.view.scale * areaP;
        if (radius > 20) {
          drawLabel('C_S · pickup', toScreen(rs.x, rs.y).x - radius, toScreen(rs.x, rs.y).y - radius - 12, {
            size: 8.5, color: COLORS.cyan, bg: 'rgba(7,17,31,.8)', border: 'rgba(34,211,238,.28)'
          });
          drawLabel('C_D · drop', toScreen(rd.x, rd.y).x - radius, toScreen(rd.x, rd.y).y - radius - 12, {
            size: 8.5, color: '#a5b4fc', bg: 'rgba(7,17,31,.8)', border: 'rgba(129,140,248,.3)'
          });
        }
      }

      // --- routes and nodes ------------------------------------------------
      paths.forEach((path, index) => {
        const offer = offerMap.get(path.offerId);
        if (!offer) return;
        const color = offer.color || '#22c55e';
        const inter = state.intersectionMap.get(path.offerId);
        const dir = state.directionMap.get(path.offerId);
        const cond = state.conditionMap.get(path.offerId);
        const ranked = state.rankMap.get(path.offerId);

        let alpha = .28;
        let width = 1.6;
        let dash = null;

        if (stage === 0 || stage === 1) {
          if (focus === path.offerId) {
            alpha = .34;
          } else {
            return;
          }
        }
        if (stage === 2) {
          alpha = .78;
          width = 2.1;
        }
        if (stage >= 3) {
          alpha = .26;
          if (inter && inter.eliminated) alpha = .07;
        }
        if (stage >= 5 && inter && !inter.eliminated) alpha = .5;
        if (stage === 7 && dir && !dir.ok) {
          alpha = .42; width = 2.2; dash = [3, 4];
        }
        if (stage >= 8 && cond && cond.eliminated) {
          alpha = .22; width = 2;
          if (cond.failReason && cond.failReason.indexOf('Detour') === 0) dash = [4, 4];
        }
        if (stage >= 9) {
          alpha = ranked ? .58 : .08;
          width = ranked && ranked.rank === 1 ? 3 : 2;
        }
        if (stage >= 10 && state.decision.status !== 'accepted') {
          const selected = state.selectedOfferId;
          if (path.offerId !== selected) alpha = state.decision.status === 'rejected' ? .07 : .12;
          else { alpha = .82; width = 3.4; }
        }
        if (state.decision.status === 'accepted' && stage >= 10) {
          if (path.offerId !== state.selectedOfferId) alpha = Math.min(alpha, .06);
        }
        if (focus === path.offerId) { alpha = Math.max(alpha, .85); width = Math.max(width, 2.6); }
        if (state.hoveredOfferId === path.offerId) { alpha = Math.max(alpha, .9); width = Math.max(width, 2.8); }

        const reveal = stage === 2
          ? easeOut(clamp((progress - index * .035) / .62, 0, 1))
          : 1;
        if (stage === 2 && reveal <= 0) return;

        const pts = screenPoints(path, 0, path.nodeIds.length - 1);
        let drawPts = pts;
        if (stage === 2) {
          const count = Math.max(1, Math.ceil(reveal * pts.length));
          drawPts = pts.slice(0, count);
        }
        if (state.decision.status === 'accepted' && stage >= 10 && path.offerId === state.selectedOfferId) {
          // Hide the static route behind the moving rider; keep a subtle base.
          alpha = .28; width = 2.4; dash = [2, 5];
        }
        strokePolyline(drawPts, color, width, alpha, dash);

        // Node dots.
        if (stage >= 2) {
          const showAll = stage >= 3;
          const maxNodes = reveal;
          const focusMode = focus === path.offerId || state.hoveredOfferId === path.offerId;
          const canLabel = state.showLabels && (focusMode || index < 3);
          path.nodeIds.forEach((nodeId, ni) => {
            const frac = ni / Math.max(1, path.nodeIds.length - 1);
            if (stage === 2 && frac > maxNodes) return;
            const n = City.nodes.get(nodeId);
            if (!n) return;
            const p = toScreen(n.x, n.y);
            let nodeAlpha = stage === 2 ? .9 : .42;
            if (stage >= 5 && inter && inter.eliminated) nodeAlpha = .12;
            if (stage >= 9 && !ranked) nodeAlpha = .1;
            ctx.save();
            ctx.globalAlpha = nodeAlpha;
            ctx.beginPath();
            ctx.arc(p.x, p.y, NODE_RADIUS, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.restore();
            if (canLabel && (ni % 3 === 0 || ni === 0 || ni === path.nodeIds.length - 1)) {
              drawLabel(String(ni + 1), p.x + 3.5, p.y - 9, {
                size: 7.5, color: 'rgba(226,232,240,.9)', bg: 'rgba(7,17,31,.72)', padX: 3, padY: 1.5
              });
            }
          });
        }

        // SS / SD intersection halos.
        if (stage >= 5 && inter && !inter.eliminated) {
          const flash = .55 + .45 * Math.abs(Math.sin(time / 360));
          inter.SS.forEach((hit) => {
            const p = nodePoint(hit.nodeId);
            if (!p) return;
            ctx.save();
            ctx.globalAlpha = flash;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = COLORS.cyan;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(p.x, p.y, 9 + (1 - flash) * 5, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(34,211,238,.55)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          });
          inter.SD.forEach((hit) => {
            const p = nodePoint(hit.nodeId);
            if (!p) return;
            ctx.save();
            ctx.globalAlpha = flash;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = COLORS.indigo;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(p.x, p.y, 9 + (1 - flash) * 5, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(129,140,248,.55)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          });
        }

        // Closest-node lines.
        if (stage >= 6) {
          const close = state.closestMap.get(path.offerId);
          if (close && close.Xa && close.Xb && !inter.eliminated) {
            const rs = City.resolvePoint(state.trace.request.pickupNodeId);
            const rd = City.resolvePoint(state.trace.request.dropNodeId);
            const rsp = toScreen(rs.x, rs.y);
            const rdp = toScreen(rd.x, rd.y);
            const ap = nodePoint(close.Xa.nodeId);
            const bp = nodePoint(close.Xb.nodeId);
            if (ap && bp) {
              ctx.save();
              ctx.globalAlpha = .66;
              ctx.strokeStyle = color;
              ctx.lineWidth = 1;
              ctx.setLineDash([2, 3]);
              ctx.beginPath();
              ctx.moveTo(rsp.x, rsp.y); ctx.lineTo(ap.x, ap.y);
              ctx.moveTo(rdp.x, rdp.y); ctx.lineTo(bp.x, bp.y);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.beginPath();
              ctx.arc(ap.x, ap.y, 3.4, 0, Math.PI * 2);
              ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.stroke();
              ctx.beginPath();
              ctx.arc(bp.x, bp.y, 3.4, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
              if (inter && !inter.eliminated) {
                drawLabel(Math.round(close.Xa.distanceM) + ' m', (rsp.x + ap.x) / 2 + 4, (rsp.y + ap.y) / 2 - 10, {
                  size: 7.5, color: '#a5f3fc', bg: 'rgba(7,17,31,.8)', padX: 3, padY: 1.5
                });
              }
            }
          }
        }

        // Direction badges.
        if (stage >= 7 && dir && dir.orderA) {
          const ap = nodePoint(state.closestMap.get(path.offerId).Xa.nodeId);
          const bp = nodePoint(state.closestMap.get(path.offerId).Xb.nodeId);
          if (ap && bp) {
            const ok = dir.ok;
            drawLabel(String(dir.orderA), ap.x - 6, ap.y - 17, {
              size: 8, bold: true, color: ok ? '#a7f3d0' : '#fecaca',
              bg: ok ? 'rgba(6,78,59,.92)' : 'rgba(127,29,29,.92)',
              border: ok ? 'rgba(94,234,212,.35)' : 'rgba(248,113,113,.4)'
            });
            drawLabel(String(dir.orderB), bp.x + 6, bp.y - 17, {
              size: 8, bold: true, color: ok ? '#a7f3d0' : '#fecaca',
              bg: ok ? 'rgba(6,78,59,.92)' : 'rgba(127,29,29,.92)',
              border: ok ? 'rgba(94,234,212,.35)' : 'rgba(248,113,113,.4)'
            });
            if (!ok) {
              ctx.save();
              ctx.globalAlpha = .9;
              ctx.strokeStyle = '#ef4444';
              ctx.lineWidth = 2.2;
              const mx = (ap.x + bp.x) / 2;
              const my = (ap.y + bp.y) / 2;
              ctx.beginPath();
              ctx.moveTo(mx - 5, my - 5); ctx.lineTo(mx + 5, my + 5);
              ctx.moveTo(mx + 5, my - 5); ctx.lineTo(mx - 5, my + 5);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      });

      // --- condition detours ----------------------------------------------
      if (stage >= 8) {
        let shown = 0;
        state.trace.conditions.forEach((c) => {
          if (!c.detourKm || shown >= 5) return;
          const inter = state.intersectionMap.get(c.offerId);
          const dir = state.directionMap.get(c.offerId);
          if (!inter || inter.eliminated || !dir || !dir.ok) return;
          const close = state.closestMap.get(c.offerId);
          if (!close || !close.Xa) return;
          const offer = offerMap.get(c.offerId);
          const rs = City.resolvePoint(state.trace.request.pickupNodeId);
          const rd = City.resolvePoint(state.trace.request.dropNodeId);
          const rsp = toScreen(rs.x, rs.y);
          const rdp = toScreen(rd.x, rd.y);
          const ap = nodePoint(close.Xa.nodeId);
          const bp = nodePoint(close.Xb.nodeId);
          if (!ap || !bp) return;
          const fail = c.eliminated;
          const color = fail ? '#ef4444' : (offer.color || '#22c55e');
          ctx.save();
          ctx.globalAlpha = fail ? .85 : .55;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(ap.x, ap.y); ctx.lineTo(rsp.x, rsp.y);
          ctx.moveTo(bp.x, bp.y); ctx.lineTo(rdp.x, rdp.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          drawLabel((fail ? '✕ ' : '+') + c.detourKm.toFixed(1) + ' km', ap.x + 10, ap.y + 12, {
            size: 8, bold: true,
            color: fail ? '#fecaca' : '#d1fae5',
            bg: fail ? 'rgba(127,29,29,.92)' : 'rgba(6,78,59,.9)'
          });
          shown += 1;
        });
      }

      // --- passenger pickup/drop ------------------------------------------
      drawPassenger(time);

      // --- rider dots ------------------------------------------------------
      if (stage < 11 || !state.decision || state.decision.status !== 'accepted') {
        paths.forEach((path, index) => {
          const offer = offerMap.get(path.offerId);
          if (!offer) return;
          const pos = toScreen(City.nodes.get(path.nodeIds[0]).x, City.nodes.get(path.nodeIds[0]).y);
          const inter = state.intersectionMap.get(path.offerId);
          let alpha = 1;
          if (stage >= 5 && inter && inter.eliminated) alpha = .28;
          if (stage >= 9 && !rankedSet.has(path.offerId)) alpha = .25;
          if (stage >= 10) {
            if (path.offerId === state.selectedOfferId) alpha = 1;
            else alpha = .18;
          }
          if (stage === 2 && easeOut(clamp((progress - index * .035) / .62, 0, 1)) < .15) return;
          drawRiderDot(pos, offer, {
            alpha,
            pulse: true,
            time,
            badge: stage < 9,
            winner: stage >= 10 && path.offerId === state.selectedOfferId,
            label: focus === path.offerId || state.hoveredOfferId === path.offerId ||
              (stage >= 10 && path.offerId === state.selectedOfferId)
          });
          hits.push({ type: 'rider', offerId: path.offerId, x: pos.x, y: pos.y, r: 14 });
        });
      }

      // --- direction order-along-route arrow -------------------------------
      if (stage === 7) {
        state.trace.direction.forEach((d) => {
          if (!d.ok) return;
          const path = pathFor(d.offerId);
          const close = state.closestMap.get(d.offerId);
          if (!path || !close) return;
          const pts = screenPoints(path, close.Xa.order - 1, close.Xb.order - 1);
          if (pts.length < 2) return;
          const mid = pts[Math.floor(pts.length * .55)];
          const prev = pts[Math.max(0, Math.floor(pts.length * .55) - 1)];
          const angle = Math.atan2(mid.y - prev.y, mid.x - prev.x);
          const offer = offerMap.get(d.offerId);
          ctx.save();
          ctx.globalAlpha = .9;
          ctx.translate(mid.x, mid.y);
          ctx.rotate(angle);
          ctx.fillStyle = offer.color;
          ctx.beginPath();
          ctx.moveTo(7, 0); ctx.lineTo(-4, -4.5); ctx.lineTo(-4, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        });
      }

      // --- ranking badges --------------------------------------------------
      if (stage >= 9) {
        state.trace.ranking.forEach((r) => {
          const path = pathFor(r.offerId);
          if (!path) return;
          const p = toScreen(City.nodes.get(path.nodeIds[0]).x, City.nodes.get(path.nodeIds[0]).y);
          const isWinner = r.offerId === state.selectedOfferId && stage >= 10;
          const col = r.rank === 1 ? COLORS.gold : '#94a3b8';
          ctx.save();
          ctx.beginPath();
          ctx.arc(p.x - 14, p.y - 12, 7, 0, Math.PI * 2);
          ctx.fillStyle = isWinner ? 'rgba(251,191,36,.95)' : 'rgba(15,23,42,.92)';
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = isWinner ? '#451a03' : '#e2e8f0';
          ctx.font = '800 8px ' + getComputedStyle(canvas).fontFamily;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(r.rank), p.x - 14, p.y - 11.5);
          ctx.restore();
          drawLabel(Math.round(r.scoreM) + ' m', p.x - 8, p.y - 24, {
            size: 7.5, color: isWinner ? '#fde68a' : '#94a3b8', bg: 'rgba(7,17,31,.8)', padX: 3, padY: 1.5
          });
        });
      }

      // --- request card flight / winner glow -------------------------------
      if (stage >= 10) {
        const selectedPath = pathFor(state.selectedOfferId);
        if (selectedPath) {
          const offer = offerMap.get(state.selectedOfferId);
          const p = toScreen(City.nodes.get(selectedPath.nodeIds[0]).x, City.nodes.get(selectedPath.nodeIds[0]).y);
          const rs = City.resolvePoint(state.trace.request.pickupNodeId);
          const rp = toScreen(rs.x, rs.y);
          const flyT = stage === 10 ? easeInOut(clamp((progress - .1) / .75, 0, 1)) : 1;
          if (flyT > 0 && flyT < .98) {
            const cx = (rp.x + p.x) / 2;
            const cy = Math.min(rp.y, p.y) - 58;
            const t = flyT;
            const x = (1 - t) * (1 - t) * rp.x + 2 * (1 - t) * t * cx + t * t * p.x;
            const y = (1 - t) * (1 - t) * rp.y + 2 * (1 - t) * t * cy + t * t * p.y;
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,.45)';
            ctx.shadowBlur = 12;
            roundRect(ctx, x - 32, y - 14, 64, 28, 7);
            ctx.fillStyle = '#f8fafc';
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#0f9f7a';
            roundRect(ctx, x - 27, y - 9, 17, 18, 4);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.font = '800 9px ' + getComputedStyle(canvas).fontFamily;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('R', x - 18.5, y);
            ctx.fillStyle = '#0b172a';
            ctx.font = '700 8px ' + getComputedStyle(canvas).fontFamily;
            ctx.textAlign = 'left';
            ctx.fillText('REQUEST', x - 5, y - 3);
            ctx.fillStyle = '#64748b';
            ctx.font = '600 7px ' + getComputedStyle(canvas).fontFamily;
            ctx.fillText(offer ? offer.name.split(' ')[0] : '', x - 5, y + 6);
            ctx.restore();
          }
          // Winner halo.
          ctx.save();
          const pulse = (Math.sin(time / 280) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 12 + pulse * 6, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(251,191,36,' + (.25 + pulse * .25) + ')';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
          if (stage >= 10 && state.decision.status !== 'rejected') {
            drawLabel('Best match', p.x + 12, p.y + 16, {
              size: 8, bold: true, bg: 'rgba(69, 26, 3, .9)', color: '#fde68a',
              border: 'rgba(251,191,36,.35)'
            });
          }
        }
      }

      // --- decision animation ----------------------------------------------
      if (stage >= 11 && state.decision.status === 'accepted') {
        drawDecisionRider(time);
      }
      if (stage >= 11 && state.decision.status === 'rejected') {
        const selected = state.decision.candidateId;
        const path = pathFor(selected);
        if (path) {
          const offer = offerMap.get(selected);
          const p = toScreen(City.nodes.get(path.nodeIds[0]).x, City.nodes.get(path.nodeIds[0]).y);
          ctx.save();
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(p.x - 7, p.y - 7); ctx.lineTo(p.x + 7, p.y + 7);
          ctx.moveTo(p.x + 7, p.y - 7); ctx.lineTo(p.x - 7, p.y + 7);
          ctx.stroke();
          ctx.restore();
          drawLabel('Rejected', p.x + 12, p.y + 14, {
            size: 8, bold: true, bg: 'rgba(127,29,29,.92)', color: '#fecaca'
          });
          if (offer) drawRiderDot(p, offer, { alpha: .4, pulse: false, time, badge: false });
        }
      }

      // Dim veil + stage stamp during setup.
      if (stage === 0) {
        const p = { x: w * .5, y: h - 84 };
        ctx.save();
        ctx.globalAlpha = .72;
        drawLabel('LIVE CAMPUS · RIDERS ACCEPTING RIDES', p.x - 118, p.y, {
          size: 8, bold: true, color: '#5eead4', bg: 'rgba(4, 30, 24, .85)', border: 'rgba(94,234,212,.25)'
        });
        ctx.restore();
      }

      // --- hit targets for landmarks/nodes --------------------------------
      City.LANDMARKS.forEach((lm) => {
        const p = toScreen(lm.x, lm.y);
        hits.push({ type: 'landmark', name: lm.name, x: p.x, y: p.y, r: 11 });
      });
      if (state.showIndex || stage === 3) {
        const nodes = state.trace.indexList.slice(0, 260);
        nodes.forEach((entry) => {
          const p = nodePoint(entry.nodeId);
          if (p) hits.push({
            type: 'node', nodeId: entry.nodeId, entries: entry.entries,
            x: p.x, y: p.y, r: 7
          });
        });
      }
    }

    function pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best = null;
      let bestD = Infinity;
      hits.forEach((hit) => {
        const d = Math.hypot(hit.x - x, hit.y - y);
        if (d <= hit.r && d < bestD) {
          best = hit;
          bestD = d;
        }
      });
      return best;
    }

    // Keep the view in sync with CSS size.
    const ro = global.ResizeObserver ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(canvas);

    return { resize, draw, pick, toScreen, getView: () => stateRef.view };
  }

  global.CP = global.CP || {};
  global.CP.DemoRender = { create, easeOut };
})(typeof window !== 'undefined' ? window : globalThis);
