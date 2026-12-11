(function (global) {
  "use strict";

  var registry = global.PomodoroThemeAnimations;
  if (!registry || typeof registry.registerScene !== "function") {
    return;
  }

  var TAU = Math.PI * 2;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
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

  function positiveModulo(value, modulus) {
    return ((value % modulus) + modulus) % modulus;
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

  function createDesertScene(utils) {
    var heatLines = [];
    var sandStreaks = [];
    var grains = [];
    var layoutKey = "";
    var ctxCache = null;
    var time = 0;

    function buildLayout(env) {
      var random = seededRandom(env.view === "immersive" ? 98741 : 98699);
      var narrow = Math.min(env.width, env.height) < 280;
      var heatCount = env.view === "immersive" ? 6 : 4;
      var sandTarget = env.view === "immersive" ? 56 : narrow ? 30 : 36;
      var grainTarget = env.view === "immersive" ? 12 : 9;
      var i;

      heatLines = [];
      sandStreaks = [];
      grains = [];

      for (i = 0; i < heatCount; i += 1) {
        heatLines.push({
          radiusFactor: 1.07 + i * 0.068 + random() * 0.018,
          phase: random() * TAU,
          speed: 0.32 + random() * 0.18,
          waves: 2.1 + random() * 0.8,
          amplitude: 2.0 + random() * 1.8,
          alpha: 0.18 + i * 0.02
        });
      }

      for (i = 0; i < sandTarget; i += 1) {
        sandStreaks.push({
          offset: random(),
          lane: random() > 0.42 ? 1 : 0,
          speed: 17 + random() * 19,
          length: 4.5 + random() * 7.5,
          lift: random() * 3.2,
          tilt: (random() - 0.5) * 0.12,
          width: 0.75 + random() * 0.45,
          alpha: 0.25 + random() * 0.18
        });
      }

      for (i = 0; i < grainTarget; i += 1) {
        grains.push({
          offset: random(),
          lane: random() > 0.5 ? 1 : 0,
          speed: 22 + random() * 17,
          lift: 1 + random() * 3.4,
          size: 0.8 + random() * 0.9,
          alpha: 0.18 + random() * 0.12
        });
      }
    }

    function ensureLayout(source) {
      var env = readEnv(source);
      var key = [env.width, env.height, env.centerX, env.centerY, env.ringRadius, env.positionRadius, env.view].join("|");
      if (key !== layoutKey) {
        layoutKey = key;
        buildLayout(env);
      }
      return env;
    }

    function resize(env) {
      ctxCache = contextFrom(env, ctxCache);
      layoutKey = "";
      ensureLayout(env || {});
    }

    function duneRadius(env, lane) {
      return env.positionRadius * (1.055 + lane * 0.066);
    }

    function duneHalfWidth(env) {
      return env.positionRadius * 0.62;
    }

    function duneY(env, x, lane, scale) {
      var halfWidth = duneHalfWidth(env);
      var radius = duneRadius(env, lane);
      var dx = clamp(x, -halfWidth, halfWidth);
      var base = Math.sqrt(Math.max(1, radius * radius - dx * dx));
      var ripple = Math.sin((dx / halfWidth) * Math.PI * 1.4 + lane * 0.9) * 1.4 * scale;
      return env.centerY + base + ripple;
    }

    function drawHeatLines(ctx, env, palette, sceneTime, alphaScale, staticMode) {
      var scale = clamp(Math.min(env.width, env.height) / 300, 0.72, 1.25);
      var startAngle = -155 * Math.PI / 180;
      var endAngle = -25 * Math.PI / 180;
      var steps = 17;
      var count = staticMode ? Math.min(2, heatLines.length) : heatLines.length;
      var i;
      var j;

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (i = 0; i < count; i += 1) {
        var line = heatLines[i];
        ctx.strokeStyle = i % 2 === 0 ? palette.line : palette.accent;
        ctx.lineWidth = 1.05 * scale;
        ctx.globalAlpha = line.alpha * alphaScale;
        ctx.beginPath();
        for (j = 0; j <= steps; j += 1) {
          var t = j / steps;
          var angle = startAngle + (endAngle - startAngle) * t;
          var wavePhase = angle * line.waves + line.phase + sceneTime * line.speed;
          var radial = env.positionRadius * line.radiusFactor + Math.sin(wavePhase) * line.amplitude * scale;
          var x = env.centerX + Math.cos(angle) * radial;
          var y = env.centerY + Math.sin(angle) * radial;
          if (j === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    }

    function drawDuneContours(ctx, env, palette, alphaScale, staticMode) {
      var scale = clamp(Math.min(env.width, env.height) / 300, 0.72, 1.25);
      var laneCount = staticMode ? 1 : 2;
      var lane;
      var step;

      ctx.strokeStyle = palette.line;
      ctx.lineCap = "round";
      for (lane = 0; lane < laneCount; lane += 1) {
        var halfWidth = duneHalfWidth(env);
        ctx.lineWidth = (lane === 0 ? 1.1 : 0.9) * scale;
        ctx.globalAlpha = (lane === 0 ? 0.16 : 0.11) * alphaScale;
        ctx.beginPath();
        for (step = 0; step <= 18; step += 1) {
          var x = -halfWidth + halfWidth * 2 * step / 18;
          var y = duneY(env, x, lane, scale);
          if (step === 0) {
            ctx.moveTo(env.centerX + x, y);
          } else {
            ctx.lineTo(env.centerX + x, y);
          }
        }
        ctx.stroke();
      }
    }

    function drawSand(ctx, env, palette, sceneTime, intensity, alphaScale, staticMode) {
      var scale = clamp(Math.min(env.width, env.height) / 300, 0.72, 1.25);
      var density = staticMode ? 0.48 : 0.4 + 0.6 * clamp(intensity, 0, 1);
      var visibleCount = Math.max(1, Math.ceil(sandStreaks.length * density));
      var grainCount = Math.max(1, Math.ceil(grains.length * density));
      var i;

      ctx.lineCap = "round";
      ctx.strokeStyle = palette.accentStrong;
      for (i = 0; i < visibleCount; i += 1) {
        var grain = sandStreaks[i];
        var halfWidth = duneHalfWidth(env);
        var travel = halfWidth * 2 + 24 * scale;
        var local = positiveModulo(grain.offset * travel + sceneTime * grain.speed * scale, travel);
        var x = -halfWidth - 12 * scale + local;
        var y = duneY(env, clamp(x, -halfWidth, halfWidth), grain.lane, scale) - grain.lift * scale;
        var length = grain.length * scale;
        var dx = Math.cos(grain.tilt) * length;
        var dy = Math.sin(grain.tilt) * length;

        if (x < -halfWidth || x > halfWidth) {
          continue;
        }
        ctx.lineWidth = grain.width * scale;
        ctx.globalAlpha = grain.alpha * alphaScale;
        ctx.beginPath();
        ctx.moveTo(env.centerX + x, y);
        ctx.lineTo(env.centerX + x + dx, y + dy);
        ctx.stroke();
      }

      ctx.fillStyle = palette.accent;
      for (i = 0; i < grainCount; i += 1) {
        var mote = grains[i];
        var moteHalfWidth = duneHalfWidth(env);
        var moteTravel = moteHalfWidth * 2 + 18 * scale;
        var moteLocal = positiveModulo(mote.offset * moteTravel + sceneTime * mote.speed * scale, moteTravel);
        var mx = -moteHalfWidth - 9 * scale + moteLocal;
        var my = duneY(env, clamp(mx, -moteHalfWidth, moteHalfWidth), mote.lane, scale) - mote.lift * scale;
        if (mx < -moteHalfWidth || mx > moteHalfWidth) {
          continue;
        }
        ctx.globalAlpha = mote.alpha * alphaScale;
        ctx.fillRect(env.centerX + mx, my, mote.size * scale, mote.size * scale);
      }
    }

    function drawScene(ctx, source, sceneTime, intensity, staticMode) {
      var env = ensureLayout(source);
      var palette = readPalette(source);
      var intensityValue = clamp(Number(intensity), 0, 1);
      var alphaScale;

      if (!palette) {
        return;
      }
      if (!isFinite(intensityValue)) {
        intensityValue = 1;
      }
      alphaScale = (palette.isDark ? 1.08 : 1) * (0.35 + 0.65 * intensityValue);

      ctx.save();
      drawHeatLines(ctx, env, palette, sceneTime, alphaScale * (staticMode ? 0.82 : 1), staticMode);
      drawDuneContours(ctx, env, palette, alphaScale * (staticMode ? 0.82 : 1), staticMode);
      drawSand(ctx, env, palette, sceneTime, intensityValue, alphaScale * (staticMode ? 0.78 : 1), staticMode);
      ctx.restore();
    }

    function render(frame) {
      var ctx = contextFrom(frame, contextFrom(utils, ctxCache));
      if (!ctx) {
        return;
      }
      time += normalizeDt(frame && frame.dt);
      drawScene(ctx, frame || {}, time, frame && frame.intensity == null ? 1 : frame.intensity, false);
    }

    function renderStatic(env) {
      var ctx = contextFrom(env, contextFrom(utils, ctxCache));
      if (!ctx) {
        return;
      }
      drawScene(ctx, env || {}, 1.35, 0.72, true);
    }

    function dispose() {
      heatLines = [];
      sandStreaks = [];
      grains = [];
      layoutKey = "";
      ctxCache = null;
      time = 0;
    }

    return {
      resize: resize,
      render: render,
      renderStatic: renderStatic,
      dispose: dispose
    };
  }

  registry.registerScene("desert", createDesertScene);
})(window);
