(function (global) {
  "use strict";

  var registry = global.PomodoroThemeAnimations;
  if (!registry || typeof registry.registerScene !== "function") {
    return;
  }

  var MAX_PARTICLES = 64;
  var TAU = Math.PI * 2;
  var instanceCounter = 0;

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function smoothstep(value) {
    var t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function createRandom(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function isContext(value) {
    return value && typeof value.save === "function" && typeof value.clearRect === "function";
  }

  function contextFrom(source) {
    if (!source) {
      return null;
    }
    if (isContext(source)) {
      return source;
    }
    if (isContext(source.ctx)) {
      return source.ctx;
    }
    if (isContext(source.context)) {
      return source.context;
    }
    if (source.canvas && typeof source.canvas.getContext === "function") {
      try {
        return source.canvas.getContext("2d");
      } catch (error) {
        return null;
      }
    }
    if (typeof source.getContext === "function") {
      try {
        return source.getContext("2d");
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  function createSnowScene(utils) {
    utils = utils || {};

    var seed = typeof utils.seed === "number"
      ? utils.seed >>> 0
      : (0x9E3779B9 + (++instanceCounter * 0x85EBCA6B)) >>> 0;
    var random = createRandom(seed);
    var particles = [];
    var staticFlakes = [];
    var canvas = utils.canvas || null;
    var ctx = contextFrom(utils) || null;
    var disposed = false;
    var configured = false;
    var width = 0;
    var height = 0;
    var centerX = 0;
    var centerY = 0;
    var ringRadius = 1;
    var laneInner = 1;
    var laneOuter = 1;
    var baseAvoidX = 1;
    var baseAvoidY = 1;
    var view = "normal";
    var motionScale = 1;
    var countScale = 1;
    var baseCount = 22;
    var gustExtraCount = 8;
    var activeCount = 0;
    var elapsed = 0;
    var gustValue = 0;
    var gustStart = -1;
    var gustDuration = 1.5;
    var nextGustAt = 5.2 + random() * 1.8;
    var sideCursor = random() < 0.5 ? -1 : 1;
    var lastIntensity = 1;
    var lastPalette = utils.palette || null;

    function makeParticle() {
      return {
        active: false,
        doomed: false,
        type: 2,
        lane: 0,
        side: 1,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        rotation: 0,
        spin: 0,
        alpha: 0.5,
        fade: 0,
        phase: 0,
        swayAmp: 0,
        swayFreq: 1,
        seed: 0
      };
    }

    while (particles.length < MAX_PARTICLES) {
      particles.push(makeParticle());
    }

    function resolveCanvas(source) {
      if (!canvas && source) {
        canvas = source.canvas || (typeof source.getContext === "function" ? source : null);
      }
      var resolved = contextFrom(source);
      if (resolved) {
        ctx = resolved;
        if (!canvas && source.canvas) {
          canvas = source.canvas;
        }
      }
    }

    function readGeometry(source) {
      width = Math.max(1, Number(source.width) || (canvas && canvas.width) || 1);
      height = Math.max(1, Number(source.height) || (canvas && canvas.height) || 1);
      centerX = Number(source.centerX);
      centerY = Number(source.centerY);
      ringRadius = Number(source.positionRadius) || Number(source.ringRadius);
      if (!isFinite(centerX)) {
        centerX = width / 2;
      }
      if (!isFinite(centerY)) {
        centerY = height / 2;
      }
      if (!isFinite(ringRadius) || ringRadius <= 0) {
        ringRadius = Math.min(width, height) / 2.9;
      }
      baseAvoidX = ringRadius * 0.78;
      baseAvoidY = ringRadius * 0.43;
      view = source.view === "immersive" ? "immersive" : "normal";

      var fit = Math.min(width, height) / 338;
      motionScale = clamp(fit, 0.68, 1.2);
      countScale = clamp(fit, 0.72, 1);
      baseCount = Math.max(24, Math.round((view === "immersive" ? 42 : 34) * countScale));
      gustExtraCount = Math.max(7, Math.round((view === "immersive" ? 14 : 9) * countScale));
      if (view !== "immersive") {
        baseCount = Math.min(baseCount, 34);
        gustExtraCount = Math.min(gustExtraCount, 9);
      }

      laneOuter = Math.min(ringRadius * 1.36, Math.max(ringRadius * 0.9, width / 2 - 8));
      laneInner = Math.min(ringRadius * 0.96, laneOuter - ringRadius * 0.18);
      if (laneInner < ringRadius * 0.86) {
        laneInner = Math.min(ringRadius * 0.86, laneOuter * 0.9);
      }
    }

    function avoidanceX(size) {
      return baseAvoidX + (size || 0) * 1.2;
    }

    function avoidanceY(size) {
      return baseAvoidY + (size || 0) * 1.2;
    }

    function insideAvoidance(x, y, size, margin) {
      var scale = margin || 1;
      var nx = (x - centerX) / (avoidanceX(size) * scale);
      var ny = (y - centerY) / (avoidanceY(size) * scale);
      return nx * nx + ny * ny < 1;
    }

    function chooseType() {
      var roll = random();
      if (roll < 0.24) {
        return 0;
      }
      return roll < 0.64 ? 1 : 2;
    }

    function configureType(p) {
      p.type = chooseType();
      if (p.type === 0) {
        p.size = (7.2 + random() * 4.6) * motionScale;
        p.vy = (30 + random() * 22) * motionScale;
        p.alpha = 0.46 + random() * 0.16;
      } else if (p.type === 1) {
        p.size = (4.8 + random() * 3.0) * motionScale;
        p.vy = (22 + random() * 17) * motionScale;
        p.alpha = 0.4 + random() * 0.16;
      } else {
        p.size = (2.8 + random() * 2.0) * motionScale;
        p.vy = (15 + random() * 13) * motionScale;
        p.alpha = 0.34 + random() * 0.14;
      }
      p.spin = (random() < 0.5 ? -1 : 1) * (0.35 + random() * 0.95);
      p.phase = random() * TAU;
      p.swayAmp = (2.5 + random() * 5.5) * motionScale;
      p.swayFreq = 0.7 + random() * 1.25;
      p.seed = random();
    }

    function seedParticle(p, initial, gustSpawn) {
      configureType(p);
      p.active = true;
      p.doomed = false;
      p.fade = initial ? 0.65 + random() * 0.35 : 0;
      p.rotation = random() * TAU;
      sideCursor = -sideCursor;
      p.side = sideCursor;
      p.lane = random() < 0.72 ? p.side : 0;

      var topLimit = Math.max(5, centerY - Math.min(ringRadius * 1.38, height / 2 - 8));
      var bottomLimit = Math.min(height - 4, centerY + ringRadius * 1.18);
      if (p.lane !== 0) {
        p.x = centerX + p.side * (laneInner + random() * Math.max(1, laneOuter - laneInner));
        p.y = topLimit + random() * ringRadius * 0.5;
        if (initial) {
          p.y += random() * Math.max(1, bottomLimit - p.y);
        } else if (gustSpawn) {
          p.y += random() * ringRadius * 0.9;
        }
        p.vx = p.side * (4.5 + random() * 10.5) * motionScale;
      } else {
        p.x = centerX + p.side * (0.32 + random() * 0.42) * ringRadius;
        p.y = topLimit + random() * ringRadius * 0.36;
        if (initial) {
          p.y += random() * Math.max(1, bottomLimit - p.y);
        } else if (gustSpawn) {
          p.y += random() * ringRadius * 0.72;
        }
        if (Math.abs(p.x - centerX) < 2) {
          p.x += p.side * 2;
        }
        p.vx = p.side * (8 + random() * 12) * motionScale;

        var fallTime = Math.max(0.45, (centerY - p.y) / Math.max(1, p.vy));
        var missing = avoidanceX(p.size) * 1.1 - Math.abs(p.x - centerX);
        if (missing > 0) {
          var required = (missing / fallTime) * 1.05;
          if (Math.abs(p.vx) < required) {
            p.vx = p.side * required;
          }
        }
      }

      if (insideAvoidance(p.x, p.y, p.size, 1.04)) {
        p.x = centerX + p.side * (avoidanceX(p.size) * (1.06 + random() * 0.14));
      }

      var ringMinimum = ringRadius * 0.92 + p.size * 0.55;
      var dx = p.x - centerX;
      var dy = p.y - centerY;
      if (Math.abs(dy) < ringMinimum && dx * dx + dy * dy < ringMinimum * ringMinimum) {
        var requiredX = Math.sqrt(Math.max(0, ringMinimum * ringMinimum - dy * dy)) * 1.02;
        p.x = centerX + p.side * requiredX;
      }
    }

    function seedStaticFlakes() {
      staticFlakes.length = 0;
      var total = view === "immersive" ? 26 : 20;
      var angles = [-158, -132, -104, -76, -48, -21, 21, 48, 76, 104, 132, 158, -178, 178, -118, 118, -58, 58, -8];
      for (var i = 0; i < total; i += 1) {
        var angle = angles[i % angles.length] * Math.PI / 180;
        var radius = ringRadius * (1.04 + random() * 0.28);
        var size = (i % 5 === 0 ? 7.4 : i % 2 === 0 ? 5.2 : 3.4) * motionScale;
        var x = centerX + Math.cos(angle) * radius;
        var y = centerY + Math.sin(angle) * radius;
        x = clamp(x, size + 2, width - size - 2);
        y = clamp(y, size + 2, height - size - 2);
        if (insideAvoidance(x, y, size, 1.06)) {
          x = centerX + Math.sign(Math.cos(angle) || (i % 2 ? 1 : -1)) * avoidanceX(size) * 1.12;
        }
        staticFlakes.push({
          x: x,
          y: y,
          size: size,
          type: i % 5 === 0 ? 0 : i % 2 === 0 ? 1 : 2,
          rotation: angle * 0.35 + random() * 0.5,
          alpha: i % 5 === 0 ? 0.48 : 0.34
        });
      }
    }

    function configure(source) {
      resolveCanvas(source);
      readGeometry(source || {});
      for (var i = 0; i < particles.length; i += 1) {
        particles[i].active = false;
        particles[i].doomed = false;
      }
      activeCount = 0;
      var initialCount = Math.min(baseCount, particles.length);
      for (var n = 0; n < initialCount; n += 1) {
        seedParticle(particles[n], true);
        activeCount += 1;
      }
      seedStaticFlakes();
      configured = true;
    }

    function normalizeDt(dt) {
      var value = Number(dt);
      if (!isFinite(value) || value < 0) {
        value = 1 / 60;
      }
      if (value === 0) {
        return 0;
      }
      if (value > 0.2) {
        value /= 1000;
      }
      return clamp(value, 0, 0.05);
    }

    function updateGust() {
      if (gustStart < 0 && elapsed >= nextGustAt) {
        gustStart = elapsed;
        gustDuration = 1.2 + random() * 0.6;
      }
      if (gustStart >= 0) {
        var progress = (elapsed - gustStart) / gustDuration;
        if (progress >= 1) {
          gustStart = -1;
          gustValue = 0;
          nextGustAt = elapsed + 4.8 + random() * 2.4;
        } else {
          var attack = smoothstep(progress / 0.28);
          var release = smoothstep((1 - progress) / 0.34);
          gustValue = Math.min(attack, release);
        }
      }
    }

    function desiredCount(intensity) {
      var density = baseCount + gustExtraCount * gustValue;
      var intensityScale = 0.45 + 0.55 * clamp(intensity, 0, 1);
      return clamp(Math.round(density * intensityScale), 8, MAX_PARTICLES);
    }

    function activateOne() {
      for (var i = 0; i < particles.length; i += 1) {
        if (!particles[i].active) {
          seedParticle(particles[i], false, gustValue > 0.18);
          activeCount += 1;
          return true;
        }
      }
      return false;
    }

    function manageDensity(target) {
      if (activeCount < target) {
        var additions = Math.min(2, target - activeCount);
        while (additions > 0 && activateOne()) {
          additions -= 1;
        }
        return;
      }

      var retiring = 0;
      var i;
      for (i = 0; i < particles.length; i += 1) {
        if (particles[i].active && particles[i].doomed) {
          retiring += 1;
        }
      }
      var excess = activeCount - retiring - target;
      var marked = 0;
      for (i = 0; i < particles.length && excess > marked; i += 1) {
        if (particles[i].active && !particles[i].doomed) {
          particles[i].doomed = true;
          marked += 1;
        }
      }
    }

    function deactivate(index) {
      if (particles[index].active) {
        particles[index].active = false;
        activeCount -= 1;
      }
    }

    function applyRingBand(p, dt) {
      var minimum = ringRadius * 0.9 + p.size * 0.55;
      var dx = p.x - centerX;
      var dy = p.y - centerY;
      var distanceSq = dx * dx + dy * dy;
      if (distanceSq >= minimum * minimum || Math.abs(dy) >= minimum) {
        return;
      }
      var distance = Math.sqrt(Math.max(0.0001, distanceSq));
      var side = dx >= 0 ? 1 : -1;
      if (Math.abs(dx) < 2) {
        side = p.side || 1;
      }
      var pressure = clamp((minimum - distance) / minimum, 0, 1);
      p.vx += side * (44 + gustValue * 30) * motionScale * pressure * dt;
      p.x += side * pressure * 30 * motionScale * dt;

      var requiredX = Math.sqrt(Math.max(0, minimum * minimum - dy * dy)) * 1.01;
      var targetX = centerX + side * requiredX;
      var blend = Math.min(1, dt * 12) * pressure;
      p.x += (targetX - p.x) * blend;
    }

    function applyCenterAvoidance(p, dt) {
      var radiiX = avoidanceX(p.size);
      var radiiY = avoidanceY(p.size);
      var nx = (p.x - centerX) / radiiX;
      var ny = (p.y - centerY) / radiiY;
      var distanceSq = nx * nx + ny * ny;
      if (distanceSq >= 1.18) {
        return;
      }

      var side = p.x >= centerX ? 1 : -1;
      if (Math.abs(p.x - centerX) < 2) {
        side = p.side || 1;
      }
      var pressure = (1.18 - distanceSq) / 1.18;
      p.vx += side * (58 + gustValue * 34) * motionScale * pressure * dt;
      p.x += side * pressure * pressure * 34 * motionScale * dt;

      if (distanceSq < 1) {
        var angle = Math.atan2(ny, nx || side * 0.001);
        var targetX = centerX + Math.cos(angle) * radiiX * 1.025;
        var targetY = centerY + Math.sin(angle) * radiiY * 1.025;
        var blend = Math.min(1, dt * 18);
        p.x += (targetX - p.x) * blend;
        p.y += (targetY - p.y) * blend;
      }
    }

    function particleColor(p, palette) {
      if (p.type === 0) {
        return palette.accentStrong || palette.accent || palette.text || palette.line;
      }
      if (p.type === 1) {
        return palette.accent || palette.accentStrong || palette.text || palette.line;
      }
      return palette.line || palette.text || palette.accent || palette.accentStrong;
    }

    function lineSegment(x1, y1, x2, y2) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }

    function drawDendrite(size) {
      var i;
      ctx.beginPath();
      for (i = 0; i < 6; i += 1) {
        var angle = i * Math.PI / 3;
        var ca = Math.cos(angle);
        var sa = Math.sin(angle);
        lineSegment(0, 0, ca * size, sa * size);

        var bx = ca * size * 0.55;
        var by = sa * size * 0.55;
        var branch = size * 0.34;
        var left = angle - 0.68;
        var right = angle + 0.68;
        lineSegment(bx, by, bx + Math.cos(left) * branch, by + Math.sin(left) * branch);
        lineSegment(bx, by, bx + Math.cos(right) * branch, by + Math.sin(right) * branch);

        bx = ca * size * 0.79;
        by = sa * size * 0.79;
        branch = size * 0.2;
        lineSegment(bx, by, bx + Math.cos(left) * branch, by + Math.sin(left) * branch);
        lineSegment(bx, by, bx + Math.cos(right) * branch, by + Math.sin(right) * branch);
      }
      ctx.stroke();
    }

    function drawStar(size) {
      ctx.beginPath();
      for (var i = 0; i < 6; i += 1) {
        var angle = i * Math.PI / 3;
        var endX = Math.cos(angle) * size;
        var endY = Math.sin(angle) * size;
        lineSegment(-endX * 0.18, -endY * 0.18, endX, endY);
        var tickX = Math.cos(angle) * size * 0.58;
        var tickY = Math.sin(angle) * size * 0.58;
        var tickAngle = angle + Math.PI / 2;
        lineSegment(
          tickX - Math.cos(tickAngle) * size * 0.13,
          tickY - Math.sin(tickAngle) * size * 0.13,
          tickX + Math.cos(tickAngle) * size * 0.13,
          tickY + Math.sin(tickAngle) * size * 0.13
        );
      }
      ctx.stroke();
    }

    function drawDiamond(size) {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.58, 0);
      ctx.lineTo(0, size);
      ctx.lineTo(-size * 0.58, 0);
      ctx.closePath();
      lineSegment(-size * 0.78, 0, size * 0.78, 0);
      lineSegment(0, -size * 0.78, 0, size * 0.78);
      ctx.stroke();
    }

    function drawFlake(x, y, size, type, rotation, color, alpha) {
      if (!color || alpha <= 0) {
        return;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.75, size * (type === 0 ? 0.13 : 0.15));
      if (type === 0) {
        drawDendrite(size);
      } else if (type === 1) {
        drawStar(size);
      } else {
        drawDiamond(size);
      }
      ctx.restore();
    }

    function drawScene(frame, dt) {
      var palette = frame.palette || lastPalette || {};
      lastPalette = frame.palette || lastPalette;
      var intensity = clamp(Number(frame.intensity), 0, 1);
      if (!isFinite(intensity)) {
        intensity = 1;
      }
      lastIntensity = intensity;
      var alphaScale = 0.35 + 0.65 * intensity;
      var darkenBoost = palette.isDark ? 1.08 : 1;

      updateGust();
      manageDensity(desiredCount(intensity));

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (var i = 0; i < particles.length; i += 1) {
        var p = particles[i];
        if (!p.active) {
          continue;
        }

        var gustWind = p.side * gustValue * (12 + p.seed * 16) * motionScale;
        var sway = Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp;
        p.x += (p.vx + gustWind + sway) * dt;
        p.y += p.vy * dt;
        p.rotation += p.spin * dt;

        if (p.doomed) {
          p.fade -= dt / 0.9;
        } else {
          p.fade += dt / 0.42;
        }
        p.fade = clamp(p.fade, 0, 1);

        applyRingBand(p, dt);
        applyCenterAvoidance(p, dt);

        var margin = p.size + 8;
        if (p.fade <= 0 || p.y > height + margin || p.x < -margin || p.x > width + margin) {
          if (!p.doomed && activeCount <= desiredCount(intensity)) {
            seedParticle(p, false, gustValue > 0.18);
          } else {
            deactivate(i);
            continue;
          }
        }

        drawFlake(
          p.x,
          p.y,
          p.size,
          p.type,
          p.rotation,
          particleColor(p, palette),
          p.alpha * p.fade * alphaScale * darkenBoost
        );
      }
    }

    function resize(env) {
      if (disposed) {
        return;
      }
      configure(env || {});
    }

    function render(frame) {
      if (disposed || !frame) {
        return;
      }
      resolveCanvas(frame);
      if (!ctx) {
        return;
      }
      var framePositionRadius = Number(frame.positionRadius) || Number(frame.ringRadius) || ringRadius;
      var changed = !configured ||
        Math.abs((Number(frame.width) || width) - width) > 1 ||
        Math.abs((Number(frame.height) || height) - height) > 1 ||
        Math.abs((Number(frame.centerX) || centerX) - centerX) > 1 ||
        Math.abs((Number(frame.centerY) || centerY) - centerY) > 1 ||
        Math.abs(framePositionRadius - ringRadius) > 1 ||
        (frame.view === "immersive" ? "immersive" : "normal") !== view;
      if (changed) {
        configure(frame);
      }
      var dt = normalizeDt(frame.dt);
      elapsed += dt;
      drawScene(frame, dt);
    }

    function renderStatic(env) {
      if (disposed) {
        return;
      }
      resolveCanvas(env);
      if (!ctx) {
        return;
      }
      if (!configured && env) {
        configure(env);
      }
      var palette = env && env.palette ? env.palette : lastPalette || {};
      if (env && env.palette) {
        lastPalette = env.palette;
      }
      if (env && isFinite(Number(env.intensity))) {
        lastIntensity = clamp(Number(env.intensity), 0, 1);
      }
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      var alphaScale = 0.35 + 0.65 * clamp(lastIntensity, 0, 1);
      for (var i = 0; i < staticFlakes.length; i += 1) {
        var flake = staticFlakes[i];
        var color = flake.type === 0
          ? palette.accentStrong || palette.accent || palette.text || palette.line
          : flake.type === 1
            ? palette.accent || palette.accentStrong || palette.text || palette.line
            : palette.line || palette.text || palette.accent || palette.accentStrong;
        drawFlake(flake.x, flake.y, flake.size, flake.type, flake.rotation, color, flake.alpha * alphaScale);
      }
    }

    function dispose() {
      disposed = true;
      particles.length = 0;
      staticFlakes.length = 0;
      canvas = null;
      ctx = null;
    }

    return {
      resize: resize,
      render: render,
      renderStatic: renderStatic,
      dispose: dispose
    };
  }

  registry.registerScene("snow", createSnowScene);
})(window);
