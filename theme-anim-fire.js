(function (global) {
  "use strict";

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function createRandom(seed) {
    var state = seed >>> 0 || 1;
    return function () {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function normalizeDt(dt) {
    if (!isFinite(dt) || dt <= 0) {
      return 0;
    }
    var seconds = dt > 0.2 ? dt / 1000 : dt;
    return Math.min(seconds, 0.05);
  }

  function geometryFrom(source, fallback) {
    var base = source || fallback || {};
    var width = Math.max(1, Number(base.width) || 1);
    var height = Math.max(1, Number(base.height) || 1);
    return {
      width: width,
      height: height,
      centerX: isFinite(base.centerX) ? base.centerX : width / 2,
      centerY: isFinite(base.centerY) ? base.centerY : height / 2,
      ringRadius: Math.max(1, Number(base.ringRadius) || Math.min(width, height) * 0.36),
      positionRadius: Math.max(1, Number(base.positionRadius) || Number(base.ringRadius) || Math.min(width, height) * 0.36),
      view: base.view || (fallback && fallback.view) || "normal",
      scale: clamp(Math.min(width, height) / 320, 0.62, 1.35)
    };
  }

  function contextFrom(env, frame) {
    if (env && env.ctx) {
      return env.ctx;
    }
    if (env && env.context) {
      return env.context;
    }
    if (frame && frame.ctx) {
      return frame.ctx;
    }
    if (frame && frame.context) {
      return frame.context;
    }
    if (env && env.canvas && typeof env.canvas.getContext === "function") {
      return env.canvas.getContext("2d");
    }
    return null;
  }

  function pickColor(palette) {
    if (!palette) {
      return null;
    }
    for (var i = 1; i < arguments.length; i += 1) {
      if (palette[arguments[i]]) {
        return palette[arguments[i]];
      }
    }
    return null;
  }

  function flameColors(palette) {
    var outer = pickColor(palette, "danger", "accent", "text", "line");
    var bright = pickColor(palette, "accent", "accentStrong", "text", "line");
    var deep = pickColor(palette, "accentStrong", "accent", "rest", "text", "line");
    if (!outer && !bright && !deep) {
      return null;
    }
    var middle = palette && palette.isDark ? bright || deep || outer : deep || bright || outer;
    var inner = palette && palette.isDark ? deep || bright || outer : bright || deep || outer;
    return [outer || middle || inner, middle || outer || inner, inner || middle || outer];
  }

  function createFireScene() {
    var random = createRandom((Math.random() * 4294967295) >>> 0);
    var state = {
      env: null,
      ctx: null,
      anchors: [],
      embers: [],
      time: 0
    };

    function build(env) {
      var geom = geometryFrom(env);
      var immersive = geom.view === "immersive";
      var angles = immersive
        ? [-24, -2, 20, 42, 64, 86, 108, 130, 152, 174, 196, 218]
        : [-24, -2, 22, 46, 70, 94, 118, 142, 166, 192];
      var anchors = [];
      var embers = [];
      var i;
      var j;

      for (i = 0; i < angles.length; i += 1) {
        var angle = angles[i] * Math.PI / 180;
        var lowerness = 1 - Math.abs(Math.cos(angle));
        var radius = geom.positionRadius * (1.055 + random() * 0.065);
        var baseHeight = geom.ringRadius * (0.26 + lowerness * 0.12 + random() * 0.05);
        var baseWidth = geom.ringRadius * (0.115 + random() * 0.03);
        var central = angles[i] >= 42 && angles[i] <= 138;
        var layerCount = central ? 3 : 2;
        var anchor = {
          x: geom.centerX + Math.cos(angle) * radius,
          y: geom.centerY + Math.sin(angle) * radius,
          baseHeight: baseHeight,
          baseWidth: baseWidth,
          layers: []
        };

        for (j = 0; j < layerCount; j += 1) {
          var inner = j / Math.max(1, layerCount - 1);
          anchor.layers.push({
            widthRatio: 1 - inner * 0.42,
            heightRatio: 0.78 + inner * 0.28 + random() * 0.08,
            period: 0.9 + random() * 0.7,
            phase: random() * Math.PI * 2,
            sway: geom.ringRadius * (0.024 + random() * 0.03),
            colorIndex: j,
            alpha: 0.2 + inner * 0.09 + random() * 0.04
          });
        }
        anchors.push(anchor);
      }

      var emberCount = immersive ? 12 : 8;
      for (i = 0; i < emberCount; i += 1) {
        embers.push({
          anchorIndex: Math.floor(random() * anchors.length),
          period: 2.4 + random() * 1.6,
          offset: random() * 4,
          duty: 0.5 + random() * 0.2,
          rise: 0.32 + random() * 0.22,
          drift: (random() - 0.5) * 0.18,
          size: 0.011 + random() * 0.007,
          phase: random() * Math.PI * 2,
          triangle: random() > 0.5
        });
      }

      state.anchors = anchors;
      state.embers = embers;
    }

    function resize(env) {
      state.env = env || {};
      state.ctx = contextFrom(state.env);
      build(state.env);
    }

    function flamePath(ctx, width, height, sway) {
      ctx.beginPath();
      ctx.moveTo(-width * 0.5, 0);
      ctx.bezierCurveTo(
        -width * 0.82,
        -height * 0.24,
        -width * 0.34 + sway * 0.15,
        -height * 0.66,
        sway - width * 0.03,
        -height
      );
      ctx.bezierCurveTo(
        sway + width * 0.18,
        -height * 0.82,
        width * 0.7,
        -height * 0.42,
        width * 0.5,
        0
      );
      ctx.quadraticCurveTo(0, width * 0.18, -width * 0.5, 0);
      ctx.closePath();
    }

    function drawFlame(ctx, anchor, layer, time, intensity, staticFrame, layerColorSet) {
      var wave = staticFrame ? 0.12 : Math.sin(time * Math.PI * 2 / layer.period + layer.phase);
      var ripple = staticFrame ? 0.04 : Math.sin(time * Math.PI * 2 / (layer.period * 0.53) + layer.phase * 1.7);
      var heightPulse = 0.84 + wave * 0.13 + ripple * 0.06;
      var height = anchor.baseHeight * layer.heightRatio * heightPulse * (0.82 + intensity * 0.18);
      var width = anchor.baseWidth * layer.widthRatio * (1.04 - wave * 0.06);
      var sway = staticFrame ? layer.sway * 0.25 : layer.sway * (wave * 0.72 + ripple * 0.38);
      var colors = layerColorSet;

      ctx.fillStyle = colors[layer.colorIndex] || colors[1] || colors[0];
      ctx.globalAlpha = layer.alpha * intensity * (staticFrame ? 0.82 : 1);
      ctx.save();
      ctx.translate(anchor.x, anchor.y);
      flamePath(ctx, width, height, sway);
      ctx.fill();
      ctx.restore();
    }

    function drawEmber(ctx, ember, anchor, geom, time, intensity, fixedProgress) {
      var cycle = fixedProgress != null ? fixedProgress : ((time + ember.offset) % ember.period) / ember.period;
      if (cycle > ember.duty) {
        return;
      }
      var progress = cycle / ember.duty;
      var lift = ember.rise * geom.ringRadius * progress;
      var side = ember.drift * geom.ringRadius * progress +
        Math.sin(time * 2.1 + ember.phase + progress * 4) * geom.ringRadius * 0.018;
      var x = anchor.x + side;
      var y = anchor.y - geom.ringRadius * 0.025 - lift;
      var size = ember.size * geom.ringRadius * (1 - progress * 0.3);
      var alpha = Math.sin(progress * Math.PI) * 0.5 * intensity;

      if (alpha <= 0.01 || size <= 0.4) {
        return;
      }

      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time * 1.7 + ember.phase) * 0.55);
      ctx.beginPath();
      if (ember.triangle) {
        ctx.moveTo(0, -size);
        ctx.lineTo(size * 0.78, size * 0.72);
        ctx.lineTo(-size * 0.78, size * 0.72);
      } else {
        ctx.moveTo(0, -size);
        ctx.lineTo(size * 0.72, 0);
        ctx.lineTo(0, size);
        ctx.lineTo(-size * 0.72, 0);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function render(frame) {
      var env = state.env || {};
      var ctx = state.ctx || contextFrom(env, frame);
      if (!ctx) {
        return;
      }
      var geom = geometryFrom(frame, env);
      var palette = frame.palette || env.palette || {};
      var colors = flameColors(palette);
      if (!colors) {
        return;
      }
      var intensity = clamp(frame.intensity == null ? 1 : frame.intensity, 0, 1);
      var dt = normalizeDt(frame.dt);
      var i;
      var j;

      state.time += dt;
      ctx.clearRect(0, 0, geom.width, geom.height);

      for (i = 0; i < state.anchors.length; i += 1) {
        var anchor = state.anchors[i];
        for (j = 0; j < anchor.layers.length; j += 1) {
          drawFlame(ctx, anchor, anchor.layers[j], state.time, intensity, false, colors);
        }
      }

      var emberLimit = Math.max(1, Math.ceil(state.embers.length * intensity));
      ctx.fillStyle = colors[2];
      for (i = 0; i < emberLimit; i += 1) {
        var ember = state.embers[i];
        drawEmber(ctx, ember, state.anchors[ember.anchorIndex], geom, state.time, intensity, null);
      }
      ctx.globalAlpha = 1;
    }

    function renderStatic(env) {
      var staticEnv = env || state.env;
      var ctx = contextFrom(staticEnv);
      if (!ctx) {
        return;
      }
      if (!state.anchors.length) {
        resize(staticEnv);
      }
      var geom = geometryFrom(staticEnv);
      var palette = staticEnv.palette || {};
      var colors = flameColors(palette);
      if (!colors) {
        return;
      }
      var count = Math.min(7, state.anchors.length);

      ctx.clearRect(0, 0, geom.width, geom.height);
      for (var i = 0; i < count; i += 1) {
        var anchorIndex = Math.min(state.anchors.length - 1, Math.floor(i * state.anchors.length / count));
        var anchor = state.anchors[anchorIndex];
        for (var j = 0; j < Math.min(2, anchor.layers.length); j += 1) {
          drawFlame(ctx, anchor, anchor.layers[j], 0, 0.72, true, colors);
        }
      }

      ctx.fillStyle = colors[2];
      for (i = 0; i < Math.min(2, state.embers.length); i += 1) {
        var ember = state.embers[i];
        drawEmber(ctx, ember, state.anchors[ember.anchorIndex], geom, 0, 0.72, 0.28 + i * 0.22);
      }
      ctx.globalAlpha = 1;
    }

    function dispose() {
      state.env = null;
      state.ctx = null;
      state.anchors = [];
      state.embers = [];
    }

    return {
      resize: resize,
      render: render,
      renderStatic: renderStatic,
      dispose: dispose
    };
  }

  if (global.PomodoroThemeAnimations && typeof global.PomodoroThemeAnimations.registerScene === "function") {
    global.PomodoroThemeAnimations.registerScene("fire", createFireScene);
  }
})(window);
