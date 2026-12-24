/* POLY MILITIA — visible battlefield art pass.
 * The original combat simulation and hitboxes remain authoritative.
 * This module upgrades the drawn presentation only.
 */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function rgba(rgb, alpha) {
    return 'rgba(' + rgb + ',' + alpha + ')';
  }

  function glow(ctx, x, y, radius, rgb, strength) {
    if (!(radius > 0)) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, rgba(rgb, strength));
    g.addColorStop(0.24, rgba(rgb, strength * 0.48));
    g.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function wrapSoldier(base) {
    return function drawArmoredSoldier(ctx, fighter, time) {
      base(ctx, fighter, time);
      if (!fighter || !fighter.alive) return;

      const color = fighter.color || { h: 195, s: 80, l: 52 };
      const team = 'hsl(' + color.h + ',' + color.s + '%,' + clamp(color.l + 19, 36, 84) + '%)';
      const shade = 'hsl(' + color.h + ',' + Math.max(20, color.s - 14) + '%,' + clamp(color.l - 16, 8, 42) + '%)';
      const hurt = fighter.hurtFlash > 0;
      const pulse = 0.78 + Math.sin(time * 5.4 + fighter.x * 0.012) * 0.12;

      ctx.save();
      ctx.translate(fighter.x + fighter.w / 2, fighter.y + fighter.h / 2);
      ctx.scale(fighter.face || 1, 1);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Reinforced shoulder pauldrons and their bevels.
      ctx.fillStyle = hurt ? '#fff1e8' : shade;
      ctx.strokeStyle = 'rgba(3,8,18,.9)';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(-11, -12); ctx.lineTo(-16, -8); ctx.lineTo(-14, -2);
      ctx.lineTo(-7, -1); ctx.lineTo(-5, -10); ctx.closePath();
      ctx.moveTo(7, -11); ctx.lineTo(12, -13); ctx.lineTo(16, -7);
      ctx.lineTo(13, -1); ctx.lineTo(6, -3); ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.strokeStyle = team;
      ctx.globalAlpha = 0.86;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-14, -8); ctx.lineTo(-8, -10);
      ctx.moveTo(9, -11); ctx.lineTo(14, -8);
      ctx.stroke();

      // Chest carrier: faceted plates, segmented ribs and central status light.
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(3,8,18,.78)';
      ctx.beginPath();
      ctx.moveTo(-7, -12); ctx.lineTo(7, -12); ctx.lineTo(8, 3);
      ctx.lineTo(0, 8); ctx.lineTo(-8, 3); ctx.closePath();
      ctx.fill();
      const plate = ctx.createLinearGradient(-7, -12, 7, 7);
      plate.addColorStop(0, hurt ? '#fff5eb' : team);
      plate.addColorStop(0.42, shade);
      plate.addColorStop(1, 'rgba(8,15,28,.96)');
      ctx.fillStyle = plate;
      ctx.beginPath();
      ctx.moveTo(-6, -11); ctx.lineTo(5, -11); ctx.lineTo(7, 1);
      ctx.lineTo(0, 5); ctx.lineTo(-7, 1); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(225,245,255,.52)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(-5, -9); ctx.lineTo(4, -9); ctx.lineTo(5, -3);
      ctx.moveTo(-5, -1); ctx.lineTo(4, -1);
      ctx.stroke();

      ctx.fillStyle = 'rgba(7,15,28,.95)';
      ctx.fillRect(-3.2, -7.5, 6.4, 2.4);
      ctx.fillStyle = hurt ? '#fff' : team;
      ctx.shadowColor = team;
      ctx.shadowBlur = 7 * pulse;
      ctx.fillRect(-1.7, -7.2, 3.4, 1.7);
      ctx.shadowBlur = 0;

      // Belt module and utility cells.
      ctx.fillStyle = '#121b2a';
      ctx.fillRect(-7, 5, 14, 4);
      ctx.fillStyle = '#b9c8d4';
      ctx.fillRect(-5.5, 5.7, 2, 2.1);
      ctx.fillStyle = team;
      ctx.fillRect(3.5, 5.7, 2, 2.1);

      // Armoured thigh plates and knee guards.
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 4.2, 15);
        ctx.fillStyle = shade;
        ctx.strokeStyle = 'rgba(2,7,15,.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-3.1, -7); ctx.lineTo(3.1, -7);
        ctx.lineTo(4.2, 1); ctx.lineTo(0, 4); ctx.lineTo(-4.2, 1);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = team;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(-2.4, -5.8); ctx.lineTo(2.4, -5.8);
        ctx.lineTo(1.7, -1.5); ctx.lineTo(-1.7, -1.5); ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#0a111d';
        ctx.fillRect(-3.2, 1, 6.4, 2.3);
        ctx.strokeStyle = 'rgba(220,240,255,.46)';
        ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(2, 2); ctx.stroke();
        ctx.restore();
      }

      // Helmet brow, raised crown ridge and illuminated visor seal.
      ctx.fillStyle = '#0a1422';
      ctx.beginPath();
      ctx.moveTo(-7.7, -22); ctx.lineTo(-5.5, -28);
      ctx.lineTo(1.5, -30); ctx.lineTo(7.8, -25);
      ctx.lineTo(8.8, -20); ctx.lineTo(-7.7, -20);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(210,238,255,.62)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-5.2, -27); ctx.lineTo(1.2, -29); ctx.lineTo(6.3, -25);
      ctx.stroke();
      ctx.fillStyle = hurt ? '#fff' : '#9af5ff';
      ctx.shadowColor = '#55eaff';
      ctx.shadowBlur = 8 * pulse;
      ctx.fillRect(2.4, -23, 6.1, 2.1);
      ctx.shadowBlur = 0;

      // Backpack status rails and a visible jetpack core.
      ctx.fillStyle = '#07111e';
      ctx.fillRect(-15.5, -8, 5.5, 15);
      ctx.fillStyle = team;
      ctx.globalAlpha = 0.82;
      ctx.fillRect(-14.6, -6, 1.1, 9);
      ctx.fillRect(-12.6, -6, 1.1, 9);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d8f8ff';
      ctx.fillRect(-14.1, -3, 3.2, 1);
      if (fighter.thrusting) {
        glow(ctx, -11, 11, 27, '70,205,255', 0.22);
        ctx.fillStyle = 'rgba(150,235,255,.82)';
        ctx.fillRect(-12.2, 8, 4.2, 2);
      }

      // Small readable hard-surface fasteners.
      ctx.fillStyle = '#d8e8f3';
      for (const p of [[-12,-7],[12,-7],[-4,7],[4,7]]) {
        ctx.beginPath(); ctx.arc(p[0], p[1], 0.8, 0, TAU); ctx.fill();
      }

      ctx.restore();
    };
  }

  function wrapGunShapes(base) {
    return function drawDetailedWeapon(ctx, id, bright) {
      base(ctx, id, bright);
      const muzzle = { pistol: 15, smg: 22, ak: 32, shotgun: 34, sniper: 42, rocket: 34 }[id] || 20;
      const accent = id === 'sniper' ? '#9deeff' : id === 'rocket' ? '#ff9c68' : '#d7e8f5';
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Machined receiver bevel and top rail.
      ctx.strokeStyle = bright ? 'rgba(240,250,255,.82)' : 'rgba(222,239,250,.66)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-3, -2.3); ctx.lineTo(Math.max(8, muzzle - 5), -2.3);
      ctx.moveTo(-2, 2.4); ctx.lineTo(Math.max(7, muzzle - 8), 2.4);
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.globalAlpha = bright ? 0.9 : 0.62;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(2, -4.1); ctx.lineTo(Math.max(7, muzzle - 8), -4.1);
      ctx.stroke();

      // Muzzle collar and a small optic for long-range weapons.
      ctx.strokeStyle = '#101a28';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(muzzle - 3, -3); ctx.lineTo(muzzle - 3, 3); ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(muzzle - 5, -3.4); ctx.lineTo(muzzle - 1, -3.4); ctx.stroke();
      if (id === 'sniper') {
        ctx.fillStyle = '#0a1522';
        ctx.fillRect(8, -9, 12, 3);
        ctx.fillStyle = accent;
        ctx.fillRect(11, -8.4, 6, 0.8);
        ctx.strokeStyle = 'rgba(220,250,255,.8)';
        ctx.strokeRect(8, -9, 12, 3);
      } else if (id === 'ak' || id === 'smg') {
        ctx.fillStyle = '#0a1522';
        ctx.fillRect(7, -5.5, 5, 1.7);
        ctx.fillStyle = accent;
        ctx.fillRect(8, -5.2, 3, 0.6);
      }
      if (bright) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 5;
        ctx.fillStyle = accent;
        ctx.fillRect(muzzle - 1, -1, 2, 2);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    };
  }

  function wrapBackground(base) {
    return function cinematicBackground(ctx) {
      base(ctx);
      const world = window.__POLY_MILITIA_WORLD__ && window.__POLY_MILITIA_WORLD__();
      if (!world) return;
      const theme = world.theme || {};
      const view = window.__POLY_MILITIA_VIEW__ && window.__POLY_MILITIA_VIEW__();
      const width = view ? view.cw : ctx.canvas.width;
      const height = view ? view.ch : ctx.canvas.height;
      ctx.save();
      // Low-opacity aerial haze separates the far background from the action.
      const haze = ctx.createLinearGradient(0, height * 0.34, 0, height);
      const rgb = theme.torchRGB || theme.sunGlow || '90,160,210';
      haze.addColorStop(0, 'rgba(' + rgb + ',0)');
      haze.addColorStop(0.68, 'rgba(' + rgb + ',0.025)');
      haze.addColorStop(1, 'rgba(' + rgb + ',0.075)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, width, height);

      // Cinematic lens falloff, kept subtle so HUD and map detail stay legible.
      const vignette = ctx.createRadialGradient(
        width * 0.5, height * 0.48,
        Math.min(width, height) * 0.22,
        width * 0.5, height * 0.48,
        Math.max(width, height) * 0.72
      );
      vignette.addColorStop(0, 'rgba(0,5,14,0)');
      vignette.addColorStop(1, 'rgba(0,5,14,0.22)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    };
  }

  const surfaceCache = new WeakMap();

  function drawBattlefield(ctx, world, camera, zoom, time) {
    if (!world || !world.solids) return;
    const theme = world.theme || {};
    const rgb = theme.torchRGB || theme.sunGlow || '115,205,235';
    const view = window.__POLY_MILITIA_VIEW__ && window.__POLY_MILITIA_VIEW__();
    const vw = (view ? view.cw : ctx.canvas.width) / Math.max(0.001, zoom);
    const vh = (view ? view.ch : ctx.canvas.height) / Math.max(0.001, zoom);
    const left = camera.x, top = camera.y;

    // Collision rectangles are static for the lifetime of a map. Cache only
    // their surface geometry, then draw lightweight bevel strokes each frame.
    let segments = surfaceCache.get(world);
    if (!segments) {
      segments = world.solids
        .filter(s => s && s.skip && s.w >= 28 && s.w <= world.W * 0.72 && s.h <= 500)
        .map(s => ({ x: s.x, y: s.y, w: s.w, h: s.h }));
      surfaceCache.set(world, segments);
    }

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const r of segments) {
      if (r.x > left + vw + 24 || r.x + r.w < left - 24 ||
          r.y > top + vh + 24 || r.y + r.h < top - 24) continue;

      const pulse = 0.84 + Math.sin(time * 1.8 + r.x * 0.009) * 0.08;
      // Thin emissive top bevel and a darker recessed seam make the platform
      // edge visibly catch light without allocating per-frame gradients.
      ctx.globalAlpha = 0.7 * pulse;
      ctx.fillStyle = rgba(rgb, 0.34);
      ctx.fillRect(r.x + 2, r.y - 1, Math.max(0, r.w - 4), 2.2);
      ctx.fillStyle = 'rgba(248,252,255,.30)';
      ctx.fillRect(r.x + 4, r.y + 1, Math.max(0, r.w - 8), 0.9);
      ctx.globalAlpha = 0.48;
      ctx.fillStyle = 'rgba(2,7,15,.64)';
      ctx.fillRect(r.x + 3, r.y + 5, Math.max(0, r.w - 6), 1.4);

      // Small corner chamfers and surface panel seams.
      ctx.globalAlpha = 0.62;
      ctx.strokeStyle = rgba(rgb, 0.50);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.x + 5, r.y + 2); ctx.lineTo(r.x + 17, r.y + 2);
      ctx.moveTo(r.x + r.w - 17, r.y + 2); ctx.lineTo(r.x + r.w - 5, r.y + 2);
      ctx.stroke();
      if (r.w > 220) {
        const seamX = r.x + r.w * 0.5;
        ctx.strokeStyle = 'rgba(4,10,18,.38)';
        ctx.beginPath();
        ctx.moveTo(seamX, r.y + 8);
        ctx.lineTo(seamX, r.y + Math.min(r.h - 4, 24));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawDynamicLights(ctx, bullets, explosions, grenades, time) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    let index = 0;
    for (const bullet of bullets || []) {
      const current = index++;
      const rocket = !!(bullet.d && bullet.d.rocket);
      if (!rocket && current % 4 !== 0) continue;
      if (current > 48) break;
      glow(ctx, bullet.x, bullet.y, rocket ? 72 : 15,
        rocket ? '255,115,48' : '255,205,125', rocket ? 0.32 : 0.13);
      if (rocket) {
        const angle = Math.atan2(bullet.vy, bullet.vx);
        ctx.strokeStyle = 'rgba(255,154,76,.22)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(bullet.x - Math.cos(angle) * 34, bullet.y - Math.sin(angle) * 34);
        ctx.lineTo(bullet.x, bullet.y);
        ctx.stroke();
      }
    }
    for (const grenade of grenades || []) {
      if (grenade.t > 0.8) continue;
      const pulse = 0.7 + Math.sin(time * 18 + grenade.t * 5) * 0.3;
      glow(ctx, grenade.x + 4, grenade.y + 4, 22, '255,88,62', 0.15 * pulse);
    }
    for (const e of explosions || []) {
      const life = clamp(1 - e.t / e.dur, 0, 1);
      if (life > 0.08) glow(ctx, e.x, e.y, e.r * (0.9 + life * 0.8), '255,115,42', 0.20 * life);
    }
    ctx.restore();
  }

  function wrapExplosions(base) {
    return function cinematicExplosions(ctx) {
      base(ctx);
      const state = window.__POLY_MILITIA_EFFECT_STATE__ && window.__POLY_MILITIA_EFFECT_STATE__();
      if (!state || !state.explosions) return;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const e of state.explosions) {
        const age = clamp(e.t / e.dur, 0, 1);
        const radius = e.r * (0.34 + age * 1.06);
        const alpha = Math.pow(1 - age, 1.35);
        if (alpha <= 0.01) continue;

        // Expanding pressure wave with a hot inner ring.
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = 'rgba(255,226,172,.9)';
        ctx.lineWidth = Math.max(1.2, e.r * 0.025 * (1 - age * 0.55));
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius, 0, TAU);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.36;
        ctx.strokeStyle = 'rgba(255,117,53,.9)';
        ctx.lineWidth = Math.max(1, e.r * 0.012);
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius * 0.76, 0, TAU);
        ctx.stroke();

        // Deterministic glowing fragments radiate from the blast core.
        ctx.globalAlpha = alpha * 0.8;
        ctx.lineCap = 'round';
        for (let i = 0; i < 18; i++) {
          const angle = e.seed + i * TAU / 18;
          const inner = e.r * (0.12 + age * 0.46);
          const outer = inner + e.r * (0.12 + ((i * 7) % 5) * 0.025);
          ctx.strokeStyle = i % 3 === 0 ? '#fff0c8' : '#ffad63';
          ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.35;
          ctx.beginPath();
          ctx.moveTo(e.x + Math.cos(angle) * inner, e.y + Math.sin(angle) * inner);
          ctx.lineTo(e.x + Math.cos(angle) * outer, e.y + Math.sin(angle) * outer);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
  }

  window.PolyMilitiaArtPass = Object.freeze({
    wrapSoldier,
    wrapGunShapes,
    wrapBackground,
    wrapExplosions,
    drawBattlefield,
    drawDynamicLights
  });
})();