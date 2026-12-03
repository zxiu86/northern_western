/**
 * Pure deterministic Virtual Clock & CSS/Web Animations timeline bridge
 * injected at the top of vanilla HTML/CSS/JS montages so standard
 * requestAnimationFrame, performance.now(), Date.now(), setTimeout/setInterval,
 * and CSS @keyframes/transitions lock 1:1 to world animation timeline time `t`
 * across both live preview and offline export.
 */

export function createMontageClockBridgeScript(): string {
  return `<script data-montage-bridge="true">
(function () {
  if (window.__montageBridgeInstalled) return;
  window.__montageBridgeInstalled = true;

  var origPerfNow = typeof performance !== 'undefined' && performance.now
    ? performance.now.bind(performance)
    : function () { return 0; };
  var origSetTimeout = window.setTimeout.bind(window);
  var origClearTimeout = window.clearTimeout.bind(window);
  var origSetInterval = window.setInterval.bind(window);
  var origClearInterval = window.clearInterval.bind(window);

  var realEpochOffset = Date.now() - origPerfNow();
  var virtualTimeMs = 0;
  var currentDurationMs = 0;
  var isPlaying = false;
  var nextTimerId = 1;
  var rafQueue = [];
  var timers = [];

  try {
    Object.defineProperty(window.performance, 'now', {
      configurable: true,
      writable: true,
      value: function () {
        return virtualTimeMs;
      }
    });
  } catch (e) {
    try {
      window.performance.now = function () { return virtualTimeMs; };
    } catch (e2) {}
  }

  Date.now = function () {
    return Math.round(realEpochOffset + virtualTimeMs);
  };

  window.requestAnimationFrame = function (cb) {
    if (typeof cb !== 'function') return 0;
    var id = nextTimerId++;
    rafQueue.push({ id: id, cb: cb });
    return id;
  };

  window.cancelAnimationFrame = function (id) {
    for (var i = rafQueue.length - 1; i >= 0; i--) {
      if (rafQueue[i].id === id) {
        rafQueue.splice(i, 1);
      }
    }
  };

  window.setTimeout = function (fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    var id = nextTimerId++;
    var ms = Math.max(0, Number(delay) || 0);
    timers.push({
      id: id,
      fn: fn,
      args: args,
      triggerAt: virtualTimeMs + ms,
      interval: 0,
      cancelled: false
    });
    return id;
  };

  window.clearTimeout = function (id) {
    for (var i = 0; i < timers.length; i++) {
      if (timers[i].id === id) timers[i].cancelled = true;
    }
    origClearTimeout(id);
  };

  window.setInterval = function (fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    var id = nextTimerId++;
    var ms = Math.max(1, Number(delay) || 16.6667);
    timers.push({
      id: id,
      fn: fn,
      args: args,
      triggerAt: virtualTimeMs + ms,
      interval: ms,
      cancelled: false
    });
    return id;
  };

  window.clearInterval = function (id) {
    for (var i = 0; i < timers.length; i++) {
      if (timers[i].id === id) timers[i].cancelled = true;
    }
    origClearInterval(id);
  };

  function runTimerEntry(entry) {
    try {
      if (typeof entry.fn === 'function') {
        entry.fn.apply(window, entry.args);
      }
    } catch (err) {
      // Isolate script callback error
    }
  }

  function flushTimersUpTo(targetMs) {
    var safety = 0;
    while (safety++ < 256) {
      timers.sort(function (a, b) { return a.triggerAt - b.triggerAt; });
      var next = null;
      for (var i = 0; i < timers.length; i++) {
        if (!timers[i].cancelled && timers[i].triggerAt <= targetMs) {
          next = timers[i];
          break;
        }
      }
      if (!next) break;
      virtualTimeMs = Math.max(virtualTimeMs, next.triggerAt);
      if (next.interval > 0) {
        next.triggerAt += next.interval;
      } else {
        next.cancelled = true;
      }
      runTimerEntry(next);
    }
    // Prune cancelled entries
    timers = timers.filter(function (t) { return !t.cancelled; });
  }

  function flushRafAt(targetMs) {
    if (rafQueue.length === 0) return;
    var batch = rafQueue.splice(0, rafQueue.length);
    virtualTimeMs = targetMs;
    for (var i = 0; i < batch.length; i++) {
      try {
        batch[i].cb(virtualTimeMs);
      } catch (err) {
        // Isolate rAF callback error
      }
    }
  }

  function syncCssAnimations(targetMs) {
    if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return;
    try {
      var anims = document.getAnimations({ subtree: true });
      for (var i = 0; i < anims.length; i++) {
        var anim = anims[i];
        try {
          if (anim.playState !== 'paused') {
            anim.pause();
          }
          anim.currentTime = targetMs;
        } catch (err) {}
      }
    } catch (err) {}
  }

  function syncToTimeline(timeSeconds, durationSeconds, playing) {
    var safeTimeSec = Math.max(0, Number(timeSeconds) || 0);
    var safeDurSec = Math.max(0, Number(durationSeconds) || 0);
    var targetMs = safeTimeSec * 1000;
    currentDurationMs = safeDurSec * 1000;
    isPlaying = Boolean(playing);

    if (typeof document !== 'undefined' && document.documentElement) {
      var rootStyle = document.documentElement.style;
      rootStyle.setProperty('--montage-time', safeTimeSec.toFixed(4));
      rootStyle.setProperty('--montage-duration', safeDurSec.toFixed(4));
      var ratio = safeDurSec > 0 ? Math.max(0, Math.min(1, safeTimeSec / safeDurSec)) : 0;
      rootStyle.setProperty('--montage-progress', ratio.toFixed(5));
    }

    if (targetMs > virtualTimeMs) {
      var deltaMs = targetMs - virtualTimeMs;
      var stepSize = 1000 / 30;
      if (deltaMs > stepSize * 2 && rafQueue.length > 0) {
        var steps = Math.min(120, Math.max(1, Math.ceil(deltaMs / stepSize)));
        var startMs = virtualTimeMs;
        for (var s = 1; s <= steps; s++) {
          var sliceMs = startMs + (deltaMs * s) / steps;
          flushTimersUpTo(sliceMs);
          flushRafAt(sliceMs);
        }
      } else {
        flushTimersUpTo(targetMs);
        flushRafAt(targetMs);
      }
    } else {
      virtualTimeMs = targetMs;
      flushRafAt(targetMs);
    }

    virtualTimeMs = targetMs;
    syncCssAnimations(targetMs);
  }

  window.__montageSync = syncToTimeline;
  window.__montageGetState = function () {
    return {
      timeSeconds: virtualTimeMs / 1000,
      durationSeconds: currentDurationMs / 1000,
      playing: isPlaying
    };
  };

  window.addEventListener('message', function (ev) {
    var data = ev.data;
    if (!data || data.type !== 'MONTAGE_SYNC') return;
    syncToTimeline(data.timeSeconds, data.durationSeconds, data.playing);
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      syncCssAnimations(virtualTimeMs);
    });
  }
  window.addEventListener('load', function () {
    syncCssAnimations(virtualTimeMs);
  });
})();
</script>`;
}

export function buildInstrumentedMontageHtml(html: string): string {
  const bridgeScript = createMontageClockBridgeScript();
  if (!html || !html.trim()) {
    return `<!DOCTYPE html><html><head>${bridgeScript}</head><body></body></html>`;
  }

  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, (_m, attrs: string) => `<head${attrs}>\n${bridgeScript}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html([^>]*)>/i, (_m, attrs: string) => `<html${attrs}>\n<head>${bridgeScript}</head>`);
  }
  return `<!DOCTYPE html><html><head>${bridgeScript}</head><body>${html}</body></html>`;
}
