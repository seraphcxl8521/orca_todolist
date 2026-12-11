(function (global) {
  "use strict";

  var registry = global.PomodoroThemeAnimations;
  if (!registry || typeof registry.registerScene !== "function") {
    return;
  }

  var TAU = Math.PI * 2;
  var LEAF_POSITIONS = [0.18, 0.42, 0.66, 0.88, 0.55];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function smoothstep(edge0, edge1, value) {
    var t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function normalizeDt(dt) {
    var value = Number(dt);
    if (!isFinite(value) || value < 0) {
      value = 0.016;
    }
    if (value > 0.2 && value < 500) {
      value /= 1000;
    }
    return Math.min(value, 0.05);
  }

  function seededRandom(seed) {
    var state = seed >>> 0;
    return function () {
      state += 0x6D2B79F5;
      var value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function readEnv(source) {
    var width = Number(source && source.width) || 300;
    var height = Number(source && source.height) || 300;
    return {
      width: width,
      height: height,
      centerX: Number(source && source.centerX) || width / 2,
      centerY: Number(source && source.centerY) || height / 2,
      ringRadius: Number(source && source.ringRadius) || Math.min(width, height) * 0.38,
      positionRadius: Number(source && source.positionRadius) || Number(source && source.ringRadius) || Math.min(width, height) * 0.38,
      view: source && source.view === "immersive" ? "immersive" : "normal"
    };
  }

  function readPalette(source) {
    var palette = source && source.palette;
    if (!palette) {
      return null;
    }
    var accent = palette.accent || palette.focus || palette.line || palette.text;
    var line = palette.line || palette.accent || palette.text;
    if (!accent || !line) {
      return null;
    }
    return {
      accent: accent,
      accentStrong: palette.accentStrong || accent,
      line: line,
      text: palette.text || line,
      isDark: !!palette.isDark
    };
  }

  function contextFrom(source, fallback) {
    if (!source) {
      return fallback;
    }
    if (source.ctx) {
      return source.ctx;
    }
    if (source.context) {
      return source.context;
    }
    if (source.canvas && typeof source.canvas.getContext === "function") {
      return source.canvas.getContext("2d");
    }
    if (typeof source.getContext === "function") {
      return source.getContext();
    }
    return fallback;
  }

  function createForestScene(utils) {
    var branches = [];
    var layoutKey = "";
    var ctxCache = null;
    var time = 0;
    var gust = null;
    var nextGustAt = 0.9;
    var gustRandom = seededRandom(892371);
    var intensityValue = 1;
    var windScratch = { energy: 0, local: 0 };
    var basisScratch = { ux: 1, uy: 0, vx: 1, vy: 0 };
    var branchPoints = [{}, {}, {}, {}];
    var leafPoint = { x: 0, y: 0, angle: 0 };

    function buildBranches(env) {
      var random = seededRandom(env.view === "immersive" ? 44117 : 44029);
      var narrow = Math.min(env.width, env.height) < 280;
      var count = env.view === "immersive" ? 10 : narrow ? 7 : 8;
      var angleSets = {
        normal: [-162, -126, -90, -54, -18, 18, 54, 150],
        narrow: [-152, -114, -76, -38, 0, 42, 152],
        immersive: [-168, -136, -104, -72, -40, -8, 24, 56, 150, 178]
      };
      var angles = env.view === "immersive" ? angleSets.immersive : narrow ? angleSets.narrow : angleSets.normal;
      var minX = Infinity;
      var maxX = -Infinity;
      var i;

      branches = [];
      for (i = 0; i < count; i += 1) {
        var angle = angles[i] * Math.PI / 180;
        var radiusFactor = 1.04 + random() * 0.1;
        var radius = env.positionRadius * radiusFactor;
        var anchorX = env.centerX + Math.cos(angle) * radius;
        var anchorY = env.centerY + Math.sin(angle) * radius;
        minX = Math.min(minX, anchorX);
        maxX = Math.max(maxX, anchorX);
        branches.push({
          angle: angle,
          radiusFactor: radiusFactor,
          lengthFactor: 0.27 + random() * 0.1,
          curveFactor: 0.035 + random() * 0.035,
          outwardFactor: 0.015 + random() * 0.025,
          leafCount: 5,
          phase: random() * TAU,
          frequency: 4.7 + random() * 1.4,
          branchDegrees: 2.1 + random() * 1.8,
          leafDegrees: 6.0 + random() * 3.2,
          leafScale: 0.82 + random() * 0.35,
          leafFlip: random() > 0.5 ? 1 : -1,
          anchorX: anchorX,
          anchorY: anchorY,
          xNorm: 0
        });
      }

      for (i = 0; i < branches.length; i += 1) {
        branches[i].xNorm = maxX === minX ? 0.5 : (branches[i].anchorX - minX) / (maxX - minX);
      }
    }

    function ensureLayout(source) {
      var env = readEnv(source);
      var key = [env.width, env.height, env.centerX, env.centerY, env.ringRadius, env.positionRadius, env.view].join("|");
      if (key !== layoutKey) {
        layoutKey = key;
        buildBranches(env);
      }
      return env;
    }

    function resize(env) {
      ctxCache = contextFrom(env, ctxCache);
      layoutKey = "";
      ensureLayout(env || {});
    }

    function startGust() {
      gust = {
        start: time,
        duration: 1.0 + gustRandom() * 0.4,
        resetDuration: 0.8 + gustRandom() * 0.4,
        direction: gustRandom() > 0.5 ? 1 : -1
      };
      nextGustAt = time + 4.5 + gustRandom() * 2.5;
    }

    function update(dt) {
      time += normalizeDt(dt);
      if (!gust && time >= nextGustAt) {
        startGust();
      }
      if (gust && time > gust.start + gust.duration + gust.resetDuration + 0.05) {
        gust = null;
      }
    }

    function windSample(branch) {
      if (!gust) {
        windScratch.energy = 0;
        windScratch.local = 0;
        return windScratch;
      }
      var order = gust.direction > 0 ? branch.xNorm : 1 - branch.xNorm;
      var local = time - gust.start - order * 0.58;
      if (local <= 0 || local >= gust.duration + gust.resetDuration) {
        windScratch.energy = 0;
        windScratch.local = local;
        return windScratch;
      }
      var energy;
      if (local < gust.duration) {
        energy = smoothstep(0, gust.duration * 0.22, local);
        energy *= 1 - 0.22 * smoothstep(gust.duration * 0.58, gust.duration, local);
      } else {
        energy = 0.78 * (1 - smoothstep(0, gust.resetDuration, local - gust.duration));
      }
      windScratch.energy = energy;
      windScratch.local = local;
      return windScratch;
    }

    function branchBasis(branch, sway, out) {
      var tangent = branch.angle + Math.PI / 2 + sway;
      var radial = branch.angle + sway;
      out.ux = Math.cos(tangent);
      out.uy = Math.sin(tangent);
      out.vx = Math.cos(radial);
      out.vy = Math.sin(radial);
      return out;
    }

    function branchPoint(env, branch, basis, t, out) {
      var length = env.ringRadius * branch.lengthFactor;
      var curve = env.ringRadius * branch.curveFactor;
      var outward = env.ringRadius * branch.outwardFactor;
      var u = length * t;
      var v = curve * Math.sin(Math.PI * t) + outward * t;
      var radius = env.positionRadius * branch.radiusFactor;
      var ax = env.centerX + Math.cos(branch.angle) * radius;
      var ay = env.centerY + Math.sin(branch.angle) * radius;
      out.x = ax + basis.ux * u + basis.vx * v;
      out.y = ay + basis.uy * u + basis.vy * v;
      out.angle = Math.atan2(basis.uy * length + basis.vy * (curve * Math.PI * Math.cos(Math.PI * t) + outward), basis.ux * length + basis.vx * (curve * Math.PI * Math.cos(Math.PI * t) + outward));
      return out;
    }

    function drawLeaf(ctx, x, y, angle, length, width) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(length * 0.42, -width, length, 0);
      ctx.quadraticCurveTo(length * 0.42, width, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawBranch(ctx, env, palette, branch, sway, leafSway, alphaScale) {
      var basis = branchBasis(branch, sway, basisScratch);
      var p0 = branchPoint(env, branch, basis, 0, branchPoints[0]);
      var p1 = branchPoint(env, branch, basis, 0.36, branchPoints[1]);
      var p2 = branchPoint(env, branch, basis, 0.72, branchPoints[2]);
      var p3 = branchPoint(env, branch, basis, 1, branchPoints[3]);
      var scale = clamp(Math.min(env.width, env.height) / 300, 0.72, 1.25);
      var i;

      ctx.strokeStyle = palette.line;
      ctx.lineWidth = 1.35 * scale;
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.42 * alphaScale;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.quadraticCurveTo((p2.x + p3.x) / 2, (p2.y + p3.y) / 2, p3.x, p3.y);
      ctx.stroke();

      ctx.fillStyle = palette.accent;
      for (i = 0; i < branch.leafCount; i += 1) {
        var t = LEAF_POSITIONS[i];
        var point = branchPoint(env, branch, basis, t, leafPoint);
        var side = (i % 2 === 0 ? 1 : -1) * branch.leafFlip;
        var length = env.ringRadius * (0.086 + i * 0.003) * branch.leafScale * (0.86 + 0.14 * scale);
        var width = length * (0.25 + (i % 2) * 0.04);
        var angle = point.angle + side * (0.78 + 0.12 * Math.sin(branch.phase + i)) + leafSway;
        ctx.globalAlpha = (0.34 + 0.06 * (i % 2)) * alphaScale;
        drawLeaf(ctx, point.x, point.y, angle, length, width);
      }
    }

    function drawScene(ctx, source, intensity, staticMode) {
      var env = ensureLayout(source);
      var palette = readPalette(source);
      var alphaScale;
      var i;

      if (!palette) {
        return;
      }
      intensityValue = clamp(Number(intensity), 0, 1);
      if (!isFinite(intensityValue)) {
        intensityValue = 1;
      }
      alphaScale = (palette.isDark ? 1.08 : 1) * (0.35 + 0.65 * intensityValue);

      ctx.save();
      for (i = 0; i < branches.length; i += 1) {
        var branch = branches[i];
        var sample = staticMode ? windScratch : windSample(branch);
        if (staticMode) {
          windScratch.energy = 0;
          windScratch.local = 0;
        }
        var windScale = staticMode ? 0 : intensityValue;
        var windDirection = gust ? gust.direction : 1;
        var branchSway = sample.energy * windScale * branch.branchDegrees * Math.PI / 180 * (0.75 * Math.sin(sample.local * branch.frequency + branch.phase) + 0.25 * windDirection);
        var leafSway = sample.energy * windScale * branch.leafDegrees * Math.PI / 180 * (0.78 * Math.sin(sample.local * branch.frequency * 1.35 + branch.phase + 0.8) + 0.22 * windDirection);
        if (staticMode && i >= 6) {
          break;
        }
        drawBranch(ctx, env, palette, branch, branchSway, leafSway, alphaScale * (staticMode ? 0.72 : 1));
      }
      ctx.restore();
    }

    function render(frame) {
      var ctx = contextFrom(frame, contextFrom(utils, ctxCache));
      if (!ctx) {
        return;
      }
      update(frame && frame.dt);
      drawScene(ctx, frame || {}, frame && frame.intensity == null ? 1 : frame.intensity, false);
    }

    function renderStatic(env) {
      var ctx = contextFrom(env, contextFrom(utils, ctxCache));
      if (!ctx) {
        return;
      }
      drawScene(ctx, env || {}, 0.72, true);
    }

    function dispose() {
      branches = [];
      layoutKey = "";
      ctxCache = null;
      time = 0;
      gust = null;
      nextGustAt = 0.9;
    }

    return {
      resize: resize,
      render: render,
      renderStatic: renderStatic,
      dispose: dispose
    };
  }

  registry.registerScene("forest", createForestScene);
})(window);
