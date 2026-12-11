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

  function createIceScene() {
    var random = createRandom((Math.random() * 4294967295) >>> 0);
    var state = {
      env: null,
      ctx: null,
      templates: [],
      order: [],
      orderIndex: 0,
      lastActivationAngle: null,
      maxActive: 3,
      time: 0,
      spawnTimer: 0.15
    };

    function layoutTemplate(template, geom) {
      var angle = template.angle * Math.PI / 180;
      var rx = Math.cos(angle);
      var ry = Math.sin(angle);
      var tx = -ry;
      var ty = rx;
      var length = template.lengthRatio * geom.ringRadius;
      var baseRadius = template.radiusRatio * geom.positionRadius;
      var points = [];
      var i;

      for (i = 0; i <= template.segments; i += 1) {
        var along = (i / template.segments - 0.5) * length;
        var radial = baseRadius + template.zigzag[i] * geom.ringRadius + template.drift * (i / template.segments - 0.5) * geom.ringRadius;
        points.push({
          x: geom.centerX + rx * radial + tx * along,
          y: geom.centerY + ry * radial + ty * along
        });
      }
      template.points = points;

      for (i = 0; i < template.branches.length; i += 1) {
        var branch = template.branches[i];
        var start = points[branch.at];
        var dx = tx * branch.tangentSign * 0.74 + rx * branch.radialSign * 0.67;
        var dy = ty * branch.tangentSign * 0.74 + ry * branch.radialSign * 0.67;
        var dlen = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= dlen;
        dy /= dlen;
        var px = -dy;
        var py = dx;
        var branchLength = branch.lengthRatio * geom.ringRadius;
        branch.points = [start];
        for (var j = 1; j <= branch.segments; j += 1) {
          var step = j / branch.segments;
          var jag = branch.zigzag[j] * geom.ringRadius;
          branch.points.push({
            x: start.x + dx * branchLength * step + px * jag,
            y: start.y + dy * branchLength * step + py * jag
          });
        }
      }
    }

    function build(env) {
      var geom = geometryFrom(env);
      var immersive = geom.view === "immersive";
      var count = immersive ? 20 : 18;
      var templates = [];
      var angle = random() * 360;
      var i;
      var j;

      state.maxActive = immersive ? 7 : 5;

      for (i = 0; i < count; i += 1) {
        angle = (angle + 64 + random() * 72) % 360;
        var segments = 5 + Math.floor(random() * 2);
        var zigzag = [];
        for (j = 0; j <= segments; j += 1) {
          zigzag.push((j % 2 === 0 ? -1 : 1) * (0.014 + random() * 0.026) + (random() - 0.5) * 0.012);
        }

        var branches = [];
        var branchCount = 1 + Math.floor(random() * 2);
        for (j = 0; j < branchCount; j += 1) {
          var branchSegments = 2 + Math.floor(random() * 2);
          var branchZigzag = [0];
          for (var k = 1; k <= branchSegments; k += 1) {
            branchZigzag.push((k % 2 === 0 ? -1 : 1) * (0.006 + random() * 0.012));
          }
          branches.push({
            at: 2 + Math.floor(random() * Math.max(1, segments - 3)),
            tangentSign: random() > 0.5 ? 1 : -1,
            radialSign: random() > 0.35 ? 1 : -1,
            lengthRatio: 0.11 + random() * 0.075,
            segments: branchSegments,
            zigzag: branchZigzag,
            points: []
          });
        }

        var template = {
          angle: angle,
          radiusRatio: 1.12 + random() * 0.09,
          lengthRatio: 0.32 + random() * 0.12,
          segments: segments,
          zigzag: zigzag,
          drift: (random() - 0.5) * 0.12,
          branches: branches,
          grow: 0.18,
          hold: 0.7 + random() * 0.4,
          fade: 0.6 + random() * 0.3,
          active: false,
          age: 0,
          points: []
        };
        layoutTemplate(template, geom);
        templates.push(template);
      }

      var order = [];
      for (i = 0; i < count; i += 1) {
        order.push(i);
      }
      for (i = order.length - 1; i > 0; i -= 1) {
        var swap = Math.floor(random() * (i + 1));
        var tmp = order[i];
        order[i] = order[swap];
        order[swap] = tmp;
      }

      state.templates = templates;
      state.order = order;
      state.orderIndex = 0;
      state.lastActivationAngle = null;
      state.spawnTimer = 0.15;
    }

    function resize(env) {
      state.env = env || {};
      state.ctx = contextFrom(state.env);
      build(state.env);
    }

    function activeCount() {
      var count = 0;
      for (var i = 0; i < state.templates.length; i += 1) {
        if (state.templates[i].active) {
          count += 1;
        }
      }
      return count;
    }

    function angularDistance(a, b) {
      var diff = Math.abs(a - b) % 360;
      return diff > 180 ? 360 - diff : diff;
    }

    function activateTemplate() {
      var fallback = null;
      for (var tries = 0; tries < state.order.length; tries += 1) {
        var index = state.order[state.orderIndex % state.order.length];
        state.orderIndex += 1;
        var template = state.templates[index];
        if (template.active) {
          continue;
        }
        if (!fallback) {
          fallback = template;
        }
        if (state.lastActivationAngle == null || angularDistance(template.angle, state.lastActivationAngle) >= 45) {
          template.active = true;
          template.age = 0;
          state.lastActivationAngle = template.angle;
          return true;
        }
      }
      if (fallback) {
        fallback.active = true;
        fallback.age = 0;
        state.lastActivationAngle = fallback.angle;
        return true;
      }
      return false;
    }

    function strokePartial(ctx, points, progress) {
      if (points.length < 2 || progress <= 0) {
        return;
      }
      var segments = points.length - 1;
      var exact = clamp(progress, 0, 1) * segments;
      var full = Math.floor(exact);
      var fraction = exact - full;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (var i = 1; i <= full; i += 1) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      if (full < segments && fraction > 0) {
        var a = points[full];
        var b = points[full + 1];
        ctx.lineTo(a.x + (b.x - a.x) * fraction, a.y + (b.y - a.y) * fraction);
      }
      ctx.stroke();
    }

    function crackAlpha(template, intensity) {
      var total = template.grow + template.hold + template.fade;
      if (!template.active || template.age >= total) {
        return 0;
      }
      if (template.age < template.grow) {
        return template.age / template.grow * intensity;
      }
      if (template.age < template.grow + template.hold) {
        return intensity;
      }
      return (1 - (template.age - template.grow - template.hold) / template.fade) * intensity;
    }

    function drawCrack(ctx, template, alpha, geom, palette, staticFrame) {
      if (alpha <= 0.01) {
        return;
      }
      var lineColor = pickColor(palette, "accentStrong", "accent", "line", "text");
      var branchColor = pickColor(palette, "line", "text", "accentStrong", "accent");
      if (!lineColor && !branchColor) {
        return;
      }
      var progress = staticFrame ? 1 : clamp(template.age / template.grow, 0, 1);
      var width = Math.max(1, 1.28 * geom.scale);

      ctx.lineJoin = "miter";
      ctx.lineCap = "butt";
      ctx.strokeStyle = lineColor || branchColor;
      ctx.globalAlpha = alpha * 0.45;
      ctx.lineWidth = width;
      strokePartial(ctx, template.points, progress);

      ctx.strokeStyle = branchColor || lineColor;
      ctx.globalAlpha = alpha * 0.38;
      ctx.lineWidth = width * 0.72;
      for (var i = 0; i < template.branches.length; i += 1) {
        var branch = template.branches[i];
        var startAt = branch.at / template.segments;
        var branchProgress = staticFrame ? 1 : clamp((progress - startAt) / Math.max(0.001, 1 - startAt), 0, 1);
        strokePartial(ctx, branch.points, branchProgress);
      }
    }

    function render(frame) {
      var env = state.env || {};
      var ctx = state.ctx || contextFrom(env, frame);
      if (!ctx) {
        return;
      }
      var geom = geometryFrom(frame, env);
      var palette = frame.palette || env.palette || {};
      var intensity = clamp(frame.intensity == null ? 1 : frame.intensity, 0, 1);
      var dt = normalizeDt(frame.dt);
      var i;

      state.time += dt;
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        if (activeCount() < state.maxActive && activateTemplate()) {
          state.spawnTimer = (0.3 + random() * 0.45) * (1 + (1 - intensity) * 1.15);
        } else {
          state.spawnTimer = 0.25;
        }
      }

      for (i = 0; i < state.templates.length; i += 1) {
        var template = state.templates[i];
        if (template.active) {
          template.age += dt;
          if (template.age >= template.grow + template.hold + template.fade) {
            template.active = false;
          }
        }
      }

      ctx.clearRect(0, 0, geom.width, geom.height);
      for (i = 0; i < state.templates.length; i += 1) {
        template = state.templates[i];
        if (template.active) {
          drawCrack(ctx, template, crackAlpha(template, intensity), geom, palette, false);
        }
      }
      ctx.globalAlpha = 1;
    }

    function renderStatic(env) {
      var staticEnv = env || state.env;
      var ctx = contextFrom(staticEnv);
      if (!ctx) {
        return;
      }
      if (!state.templates.length) {
        resize(staticEnv);
      }
      var geom = geometryFrom(staticEnv);
      var palette = staticEnv.palette || {};
      var first = state.templates[0];
      var second = null;
      var bestError = Infinity;
      if (first) {
        for (var i = 1; i < state.templates.length; i += 1) {
          var diff = Math.abs(state.templates[i].angle - first.angle) % 360;
          var circular = diff > 180 ? 360 - diff : diff;
          var error = Math.abs(180 - circular);
          if (error < bestError) {
            bestError = error;
            second = state.templates[i];
          }
        }
      }

      ctx.clearRect(0, 0, geom.width, geom.height);
      if (first) {
        drawCrack(ctx, first, 0.72, geom, palette, true);
      }
      if (second) {
        drawCrack(ctx, second, 0.58, geom, palette, true);
      }
      ctx.globalAlpha = 1;
    }

    function dispose() {
      state.env = null;
      state.ctx = null;
      state.templates = [];
      state.order = [];
      state.orderIndex = 0;
      state.lastActivationAngle = null;
      state.spawnTimer = 0.15;
    }

    return {
      resize: resize,
      render: render,
      renderStatic: renderStatic,
      dispose: dispose
    };
  }

  if (global.PomodoroThemeAnimations && typeof global.PomodoroThemeAnimations.registerScene === "function") {
    global.PomodoroThemeAnimations.registerScene("ice", createIceScene);
  }
})(window);
