(function (global) {
  "use strict";

  var scenes = Object.create(null);
  var TAU = Math.PI * 2;
  var MAX_DPR = 2;
  var MAX_DT_MS = 50;
  var FRAME_INTERVAL_MS = 1000 / 30;
  var FADEOUT_MS = 280;
  var SCENE_SCALE = 2;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function lerp(start, end, amount) {
    return start + (end - start) * amount;
  }

  function smoothstep(edge0, edge1, value) {
    if (edge0 === edge1) {
      return value < edge0 ? 0 : 1;
    }
    var t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function polar(centerX, centerY, radius, angle) {
    return {
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius
    };
  }

  function parseColor(color) {
    if (typeof color !== "string") {
      return null;
    }

    var value = color.trim();
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
    if (hex) {
      var raw = hex[1];
      if (raw.length === 3) {
        raw = raw.replace(/(.)/g, "$1$1");
      }
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16)
      };
    }

    var rgb = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*[0-9.]+)?\s*\)$/i.exec(value);
    if (rgb) {
      return {
        r: clamp(Number(rgb[1]), 0, 255),
        g: clamp(Number(rgb[2]), 0, 255),
        b: clamp(Number(rgb[3]), 0, 255)
      };
    }

    return null;
  }

  function withAlpha(color, alpha) {
    var parsed = parseColor(color);
    if (!parsed) {
      return color;
    }
    return "rgba(" + Math.round(parsed.r) + ", " + Math.round(parsed.g) + ", " + Math.round(parsed.b) + ", " + clamp(alpha, 0, 1) + ")";
  }

  function createRandom(seed) {
    var state = (seed >>> 0) || 0x9e3779b9;
    return function () {
      state ^= state << 13;
      state >>>= 0;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 4294967296;
    };
  }

  function randomRange(random, min, max) {
    return min + random() * (max - min);
  }

  var utils = {
    TAU: TAU,
    clamp: clamp,
    lerp: lerp,
    smoothstep: smoothstep,
    polar: polar,
    withAlpha: withAlpha,
    createRandom: createRandom,
    randomRange: randomRange
  };

  function registerScene(themeName, createScene) {
    if (typeof themeName !== "string" || !themeName || typeof createScene !== "function") {
      return;
    }
    scenes[themeName] = createScene;
  }

  function hasScene(themeName) {
    return typeof scenes[themeName] === "function";
  }

  function addMediaListener(query, listener) {
    if (!query) {
      return;
    }
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", listener);
    } else if (typeof query.addListener === "function") {
      query.addListener(listener);
    }
  }

  function removeMediaListener(query, listener) {
    if (!query) {
      return;
    }
    if (typeof query.removeEventListener === "function") {
      query.removeEventListener("change", listener);
    } else if (typeof query.removeListener === "function") {
      query.removeListener(listener);
    }
  }

  function createController(options) {
    options = options || {};

    var selectCanvas = typeof options.getCanvas === "function"
      ? options.getCanvas
      : function (view) {
        return document.querySelector(".theme-animation-layer-" + view);
      };
    var reducedMotionQuery = typeof global.matchMedia === "function"
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    var colorSchemeQuery = typeof global.matchMedia === "function"
      ? global.matchMedia("(prefers-color-scheme: dark)")
      : null;

    var desired = {
      theme: "",
      active: false,
      view: "normal",
      finalMinute: false
    };
    var palette = readPalette();
    var current = null;
    var rafId = null;
    var fadeTimerId = null;
    var destroyed = false;
    var resizeObserver = null;
    var observedCanvas = null;
    var resizeFallbackAttached = false;
    var mutationObserver = null;

    function cssVar(styles, name) {
      return styles.getPropertyValue(name).trim();
    }

    function readPalette() {
      var styles = global.getComputedStyle(document.documentElement);
      var line = cssVar(styles, "--line-strong") || cssVar(styles, "--line");
      return {
        accent: cssVar(styles, "--focus"),
        accentStrong: cssVar(styles, "--focus-strong"),
        accentSoft: cssVar(styles, "--focus-soft"),
        danger: cssVar(styles, "--danger"),
        rest: cssVar(styles, "--rest"),
        line: line,
        text: cssVar(styles, "--text"),
        isDark: !!(colorSchemeQuery && colorSchemeQuery.matches)
      };
    }

    function samePalette(first, second) {
      return first.accent === second.accent &&
        first.accentStrong === second.accentStrong &&
        first.accentSoft === second.accentSoft &&
        first.danger === second.danger &&
        first.rest === second.rest &&
        first.line === second.line &&
        first.text === second.text &&
        first.isDark === second.isDark;
    }

    function refreshPalette() {
      var nextPalette = readPalette();
      if (samePalette(palette, nextPalette)) {
        return;
      }
      palette = nextPalette;
      if (!current) {
        return;
      }
      current.env.palette = palette;
      current.frame.palette = palette;
      if (isReducedMotion() && !current.fading) {
        renderStaticCurrent();
      }
    }

    function isReducedMotion() {
      return !!(reducedMotionQuery && reducedMotionQuery.matches);
    }

    function currentIntensity() {
      return desired.finalMinute ? 0.4 : 1;
    }

    function measureCanvas(canvas, view) {
      if (!canvas || !canvas.isConnected) {
        return null;
      }

      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        return null;
      }

      var dpr = clamp(global.devicePixelRatio || 1, 1, MAX_DPR);
      var pixelWidth = Math.max(1, Math.round(rect.width * dpr));
      var pixelHeight = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== pixelWidth) {
        canvas.width = pixelWidth;
      }
      if (canvas.height !== pixelHeight) {
        canvas.height = pixelHeight;
      }

      var ctx = canvas.getContext("2d");
      if (!ctx) {
        return null;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var parent = canvas.parentElement;
      var parentRect = parent ? parent.getBoundingClientRect() : rect;
      var parentSize = Math.min(parentRect.width || rect.width, parentRect.height || rect.height);
      var ringRatio = view === "immersive" ? 112 / 240 : 104 / 240;

      return {
        canvas: canvas,
        ctx: ctx,
        context: ctx,
        dpr: dpr,
        width: rect.width,
        height: rect.height,
        centerX: parentRect.left + parentRect.width / 2 - rect.left,
        centerY: parentRect.top + parentRect.height / 2 - rect.top,
        ringRadius: parentSize * ringRatio * SCENE_SCALE,
        positionRadius: parentSize * ringRatio,
        view: view,
        theme: desired.theme,
        intensity: currentIntensity(),
        palette: palette
      };
    }

    function copyEnv(target, source) {
      for (var key in source) {
        target[key] = source[key];
      }
    }

    function clearCanvas(canvas) {
      if (!canvas) {
        return;
      }
      var ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    function syncFrame() {
      if (!current) {
        return;
      }
      copyEnv(current.frame, current.env);
      current.frame.time = current.time;
      current.frame.intensity = currentIntensity();
      current.frame.palette = palette;
      current.env.intensity = current.frame.intensity;
      current.env.palette = palette;
    }

    function reportSceneError(error) {
      if (global.console && typeof global.console.error === "function") {
        global.console.error("Theme animation scene error:", error);
      }
      clearNow();
    }

    function renderFrame(dt) {
      if (!current || current.fading) {
        return;
      }

      current.time += dt;
      syncFrame();
      current.frame.dt = dt;

      var ctx = current.ctx;
      ctx.setTransform(current.env.dpr, 0, 0, current.env.dpr, 0, 0);
      ctx.clearRect(0, 0, current.env.width, current.env.height);
      ctx.save();
      try {
        current.scene.render(current.frame);
      } catch (error) {
        ctx.restore();
        reportSceneError(error);
        return;
      }
      ctx.restore();
    }

    function renderStaticCurrent() {
      if (!current || current.fading) {
        return;
      }

      syncFrame();
      current.frame.dt = 0;

      var ctx = current.ctx;
      ctx.setTransform(current.env.dpr, 0, 0, current.env.dpr, 0, 0);
      ctx.clearRect(0, 0, current.env.width, current.env.height);
      ctx.save();
      try {
        if (typeof current.scene.renderStatic === "function") {
          current.scene.renderStatic(current.env);
        } else {
          current.scene.render(current.frame);
        }
      } catch (error) {
        ctx.restore();
        reportSceneError(error);
        return;
      }
      ctx.restore();
    }

    function stopLoop() {
      if (rafId !== null) {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function animationLoop(timestamp) {
      rafId = null;
      if (!current || current.fading || document.hidden || isReducedMotion()) {
        return;
      }

      if (current.lastRenderTimestamp === null) {
        current.lastRenderTimestamp = timestamp;
      }

      var elapsed = timestamp - current.lastRenderTimestamp;
      if (elapsed + 0.5 < FRAME_INTERVAL_MS) {
        rafId = global.requestAnimationFrame(animationLoop);
        return;
      }

      var dt = current.hasRendered ? clamp(elapsed, 0, MAX_DT_MS) : 0;
      current.lastRenderTimestamp = timestamp;
      current.hasRendered = true;
      renderFrame(dt);

      if (current && !current.fading) {
        rafId = global.requestAnimationFrame(animationLoop);
      }
    }

    function startLoop() {
      if (!current || current.fading || rafId !== null || document.hidden || isReducedMotion()) {
        return;
      }
      rafId = global.requestAnimationFrame(animationLoop);
    }

    function cancelFadeTimer() {
      if (fadeTimerId !== null) {
        global.clearTimeout(fadeTimerId);
        fadeTimerId = null;
      }
    }

    function unobserveCanvas() {
      if (resizeObserver && observedCanvas) {
        resizeObserver.unobserve(observedCanvas);
      }
      observedCanvas = null;
    }

    function teardownCurrent(shouldClear) {
      if (!current) {
        return;
      }
      var old = current;
      current = null;
      stopLoop();
      cancelFadeTimer();
      unobserveCanvas();
      old.canvas.classList.remove("is-active", "is-muted");
      if (typeof old.scene.dispose === "function") {
        try {
          old.scene.dispose();
        } catch (error) {
          if (global.console && typeof global.console.error === "function") {
            global.console.error("Theme animation dispose error:", error);
          }
        }
      }
      if (shouldClear) {
        clearCanvas(old.canvas);
      }
    }

    function beginFadeOut() {
      if (!current || current.fading) {
        return;
      }
      stopLoop();
      current.fading = true;
      current.canvas.classList.remove("is-active", "is-muted");
      cancelFadeTimer();
      fadeTimerId = global.setTimeout(function () {
        fadeTimerId = null;
        if (current && current.fading) {
          teardownCurrent(true);
        }
      }, FADEOUT_MS + 40);
    }

    function observeCanvas(canvas) {
      unobserveCanvas();
      if (typeof global.ResizeObserver === "function") {
        if (!resizeObserver) {
          resizeObserver = new global.ResizeObserver(handleResize);
        }
        resizeObserver.observe(canvas);
        observedCanvas = canvas;
      } else if (!resizeFallbackAttached) {
        global.addEventListener("resize", handleResize);
        resizeFallbackAttached = true;
      }
    }

    function callResize() {
      if (!current) {
        return;
      }
      if (typeof current.scene.resize === "function") {
        try {
          current.scene.resize(current.env);
        } catch (error) {
          reportSceneError(error);
        }
      }
    }

    function sameGeometry(first, second) {
      return first.width === second.width &&
        first.height === second.height &&
        first.dpr === second.dpr &&
        first.centerX === second.centerX &&
        first.centerY === second.centerY &&
        first.ringRadius === second.ringRadius;
    }

    function handleResize() {
      if (!current || current.fading) {
        return;
      }
      var env = measureCanvas(current.canvas, current.view);
      if (!env || sameGeometry(current.env, env)) {
        return;
      }
      copyEnv(current.env, env);
      copyEnv(current.frame, current.env);
      callResize();
      if (current && isReducedMotion()) {
        renderStaticCurrent();
      }
    }

    function makeCurrent(canvas) {
      if (!hasScene(desired.theme)) {
        canvas.classList.remove("is-active", "is-muted");
        return false;
      }

      var env = measureCanvas(canvas, desired.view);
      if (!env) {
        return false;
      }

      var scene;
      try {
        scene = scenes[desired.theme](utils);
      } catch (error) {
        if (global.console && typeof global.console.error === "function") {
          global.console.error("Theme animation scene error:", error);
        }
        return false;
      }

      if (!scene || typeof scene.render !== "function") {
        return false;
      }

      current = {
        canvas: canvas,
        ctx: env.ctx,
        scene: scene,
        theme: desired.theme,
        view: desired.view,
        env: env,
        frame: {},
        time: 0,
        hasRendered: false,
        lastRenderTimestamp: null,
        fading: false
      };
      copyEnv(current.frame, env);
      current.frame.dt = 0;
      current.frame.time = 0;

      observeCanvas(canvas);
      callResize();
      if (!current) {
        return false;
      }

      if (isReducedMotion()) {
        renderStaticCurrent();
      } else {
        renderFrame(0);
      }
      if (!current) {
        return false;
      }

      canvas.classList.add("is-active");
      canvas.classList.toggle("is-muted", desired.finalMinute);
      if (!isReducedMotion()) {
        startLoop();
      }
      return true;
    }

    function resumeCurrent() {
      cancelFadeTimer();
      current.fading = false;
      current.canvas.classList.add("is-active");
      current.canvas.classList.toggle("is-muted", desired.finalMinute);
      syncFrame();
      if (isReducedMotion()) {
        stopLoop();
        renderStaticCurrent();
      } else {
        startLoop();
      }
    }

    function update(nextState) {
      if (destroyed) {
        return;
      }

      nextState = nextState || {};
      desired = {
        theme: typeof nextState.theme === "string" ? nextState.theme : "",
        active: nextState.active === true,
        view: nextState.view === "immersive" ? "immersive" : "normal",
        finalMinute: nextState.finalMinute === true
      };
      refreshPalette();

      var canvas = selectCanvas(desired.view) || null;

      if (!desired.active) {
        if (current) {
          beginFadeOut();
        }
        return;
      }

      if (current && (current.canvas !== canvas || current.view !== desired.view || current.theme !== desired.theme)) {
        teardownCurrent(true);
      }

      if (!canvas) {
        return;
      }

      canvas.classList.toggle("is-muted", desired.finalMinute);
      if (!current) {
        makeCurrent(canvas);
      } else {
        resumeCurrent();
      }
    }

    function clearNow() {
      cancelFadeTimer();
      stopLoop();
      if (current) {
        teardownCurrent(true);
      }
      var layers = document.querySelectorAll(".theme-animation-layer");
      for (var index = 0; index < layers.length; index += 1) {
        layers[index].classList.remove("is-active", "is-muted");
        clearCanvas(layers[index]);
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopLoop();
        return;
      }
      if (current && !current.fading && desired.active && !isReducedMotion()) {
        current.lastRenderTimestamp = null;
        startLoop();
      }
    }

    function handleReducedMotionChange() {
      if (!current || current.fading) {
        return;
      }
      if (isReducedMotion()) {
        stopLoop();
        renderStaticCurrent();
      } else {
        current.lastRenderTimestamp = null;
        startLoop();
      }
    }

    function handleColorSchemeChange() {
      refreshPalette();
    }

    addMediaListener(reducedMotionQuery, handleReducedMotionChange);
    addMediaListener(colorSchemeQuery, handleColorSchemeChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (typeof global.MutationObserver === "function" && document.documentElement) {
      mutationObserver = new global.MutationObserver(refreshPalette);
      mutationObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "class", "style"]
      });
    }

    return {
      update: update,
      clearNow: clearNow,
      dispose: function () {
        if (destroyed) {
          return;
        }
        destroyed = true;
        clearNow();
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        if (resizeFallbackAttached) {
          global.removeEventListener("resize", handleResize);
          resizeFallbackAttached = false;
        }
        if (mutationObserver) {
          mutationObserver.disconnect();
          mutationObserver = null;
        }
        removeMediaListener(reducedMotionQuery, handleReducedMotionChange);
        removeMediaListener(colorSchemeQuery, handleColorSchemeChange);
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }

  global.PomodoroThemeAnimations = {
    registerScene: registerScene,
    hasScene: hasScene,
    createController: createController,
    utils: utils
  };
})(window);
