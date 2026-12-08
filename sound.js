(function (global) {
  "use strict";

  var context = null;

  function getContext() {
    var AudioContextClass = global.AudioContext || global.webkitAudioContext;
    if (!AudioContextClass) {
      return null;
    }

    if (!context) {
      try {
        context = new AudioContextClass();
      } catch (error) {
        return null;
      }
    }

    return context;
  }

  function ring(ctx, frequency, start, peak) {
    var oscillator = ctx.createOscillator();
    var gain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + 1.15);
  }

  // Autoplay policy only lets a suspended AudioContext resume inside a user gesture.
  function prime() {
    var ctx = getContext();
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(function () {});
    }
  }

  function play() {
    var ctx = getContext();
    if (!ctx) {
      return;
    }

    var schedule = function () {
      var start = ctx.currentTime + 0.03;
      [523.25, 659.25, 783.99].forEach(function (frequency, index) {
        ring(ctx, frequency, start + index * 0.14, 0.1);
      });
      ring(ctx, 1046.5, start + 0.42, 0.06);
    };

    if (ctx.state === "suspended") {
      ctx.resume().then(schedule).catch(function () {});
    } else {
      schedule();
    }
  }

  global.PomodoroSound = { prime: prime, play: play };
})(window);
