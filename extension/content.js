// Runs on youtube.com. Watches the player and skips (or offers to skip)
// sponsored segments inside the video itself.
(function () {
  'use strict';
  if (window.__sponsorSkipLoaded) return;
  window.__sponsorSkipLoaded = true;

  const SS = globalThis.SponsorSkip;

  const state = {
    settings: SS.mergeSettings(),
    videoId: null,
    raw: [],            // segments as fetched (SponsorBlock or chapters)
    source: null,       // 'sponsorblock' | 'chapters' | null
    error: null,
    segments: [],       // normalized, filtered by settings
    allowed: new Set(), // segment keys the user chose to watch (Undo)
    video: null,
    timer: null,
    loadToken: 0,
  };

  // ---------- player helpers ----------

  function player() {
    return document.querySelector('#movie_player');
  }

  function findVideo() {
    return document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('#movie_player video');
  }

  // A real YouTube ad (not in-video sponsorship) is playing; leave it alone.
  function adShowing() {
    const p = player();
    return !!p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));
  }

  function attachVideo() {
    const v = findVideo();
    if (!v || v === state.video) return;
    if (state.video) {
      for (const ev of VIDEO_EVENTS) state.video.removeEventListener(ev, check);
    }
    state.video = v;
    for (const ev of VIDEO_EVENTS) v.addEventListener(ev, check);
  }
  const VIDEO_EVENTS = ['timeupdate', 'seeked', 'play', 'playing', 'pause', 'ratechange', 'durationchange', 'loadedmetadata'];

  // ---------- UI: skip button, toast, progress-bar markers ----------

  let button, toast, toastTimer;

  function ensureUi() {
    const p = player();
    if (!p) return false;
    if (!button || !p.contains(button)) {
      button = document.createElement('button');
      button.className = 'ss-skip-button';
      button.type = 'button';
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        const seg = currentSegment();
        if (seg) skip(seg);
      });
      p.appendChild(button);
    }
    if (!toast || !p.contains(toast)) {
      toast = document.createElement('div');
      toast.className = 'ss-toast';
      toast.addEventListener('click', (e) => e.stopPropagation());
      p.appendChild(toast);
    }
    return true;
  }

  function showButton(seg) {
    if (!ensureUi()) return;
    const remaining = SS.formatDuration(seg.end - state.video.currentTime);
    button.textContent = `Skip ${SS.labelFor(seg).toLowerCase()} (${remaining}) ▸▸`;
    button.classList.add('ss-visible');
  }

  function hideButton() {
    if (button) button.classList.remove('ss-visible');
  }

  function showToast(text, undo) {
    if (!ensureUi()) return;
    toast.replaceChildren();
    const span = document.createElement('span');
    span.textContent = text;
    toast.appendChild(span);
    if (undo) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Undo';
      btn.addEventListener('click', () => {
        undo();
        toast.classList.remove('ss-visible');
      });
      toast.appendChild(btn);
    }
    toast.classList.add('ss-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('ss-visible'), 5000);
  }

  function renderMarkers() {
    const bar = document.querySelector('#movie_player .ytp-progress-bar');
    const old = bar && bar.querySelector('.ss-markers');
    const duration = state.video && state.video.duration;
    if (!bar || !state.settings.enabled || !state.settings.showMarkers ||
        !state.segments.length || !Number.isFinite(duration) || duration <= 0) {
      if (old) old.remove();
      return;
    }
    const sig = `${state.videoId}|${duration}|${state.segments.map(SS.segmentKey).join(',')}`;
    if (old && old.dataset.sig === sig) return;
    const wrap = document.createElement('div');
    wrap.className = 'ss-markers';
    wrap.dataset.sig = sig;
    for (const seg of state.segments) {
      const m = document.createElement('div');
      m.className = 'ss-marker';
      const color = (SS.CATEGORIES[seg.categories[0]] || {}).color || '#00d400';
      m.style.left = `${(seg.start / duration) * 100}%`;
      m.style.width = `${(Math.min(seg.end, duration) - seg.start) / duration * 100}%`;
      m.style.background = color;
      m.title = `${SS.labelFor(seg)} ${SS.formatDuration(seg.start)}–${SS.formatDuration(seg.end)}`;
      wrap.appendChild(m);
    }
    if (old) old.replaceWith(wrap); else bar.appendChild(wrap);
  }

  // ---------- core skipping ----------

  function currentSegment() {
    if (!state.video) return null;
    return SS.findActive(state.segments, state.video.currentTime);
  }

  function skip(seg) {
    const v = state.video;
    if (!v) return;
    const from = v.currentTime;
    const to = Number.isFinite(v.duration) ? Math.min(seg.end, v.duration) : seg.end;
    v.currentTime = to;
    hideButton();
    chrome.runtime.sendMessage({ type: 'recordSkip', seconds: to - from }).catch(() => {});
    const key = SS.segmentKey(seg);
    showToast(
      `Skipped ${SS.labelFor(seg).toLowerCase()} · ${SS.formatDuration(to - from)} saved`,
      () => {
        state.allowed.add(key);
        v.currentTime = from;
      },
    );
  }

  function check() {
    attachVideo();
    clearTimeout(state.timer);
    const v = state.video;
    if (!v || !state.settings.enabled || adShowing() || !state.segments.length) {
      hideButton();
      return;
    }
    renderMarkers();

    const t = v.currentTime;
    const seg = SS.findActive(state.segments, t);
    if (seg && !state.allowed.has(SS.segmentKey(seg))) {
      if (seg.mode === 'auto' && !v.paused) {
        skip(seg);
        return;
      }
      showButton(seg);
    } else {
      hideButton();
    }

    // timeupdate only fires ~4x/second; schedule a precise wake-up for the
    // next segment so we don't play a sliver of the ad read.
    if (!v.paused) {
      const next = SS.nextSegment(state.segments, t);
      if (next) {
        const ms = ((next.start - t) / (v.playbackRate || 1)) * 1000;
        if (ms < 5000) state.timer = setTimeout(check, Math.max(0, ms + 20));
      }
    }
  }

  // Keyboard shortcut: skip the current segment, or jump ahead N seconds.
  function skipAhead() {
    attachVideo();
    const v = state.video;
    if (!v) return;
    const seg = currentSegment();
    if (seg) {
      state.allowed.delete(SS.segmentKey(seg));
      skip(seg);
      return;
    }
    const n = Number(state.settings.skipAheadSeconds) || 30;
    const from = v.currentTime;
    v.currentTime = Math.min(from + n, Number.isFinite(v.duration) ? v.duration : from + n);
    showToast(`Jumped ahead ${n}s`, () => { v.currentTime = from; });
  }

  // ---------- loading segments ----------

  function applySettings() {
    state.segments = state.settings.enabled ? SS.normalizeSegments(state.raw, state.settings) : [];
    renderMarkers();
    check();
  }

  // Chapters listed in the description ("0:00 Intro, 1:20 Sponsor, ...").
  function readChapters() {
    const items = document.querySelectorAll(
      'ytd-engagement-panel-section-list-renderer[target-id*="macro-markers"] ytd-macro-markers-list-item-renderer',
    );
    const seen = new Set();
    const chapters = [];
    for (const el of items) {
      const title = el.querySelector('h4')?.textContent?.trim();
      const start = SS.parseTimestamp(el.querySelector('#time')?.textContent || '');
      if (!title || start === null || seen.has(start)) continue;
      seen.add(start);
      chapters.push({ title, start });
    }
    return chapters;
  }

  async function tryChapters(token) {
    // Chapters render a little after navigation; poll briefly.
    for (const delay of [1500, 3000, 6000]) {
      await new Promise((r) => setTimeout(r, delay));
      if (token !== state.loadToken || state.raw.length) return;
      const duration = state.video && state.video.duration;
      if (!Number.isFinite(duration)) continue;
      const chapters = readChapters();
      // Guard against stale chapters left over from the previous video.
      if (!chapters.length || chapters.some((c) => c.start > duration)) continue;
      const raw = SS.segmentsFromChapters(chapters, duration);
      if (raw.length) {
        state.raw = raw;
        state.source = 'chapters';
        applySettings();
      }
      return;
    }
  }

  async function loadVideo(videoId) {
    const token = ++state.loadToken;
    state.videoId = videoId;
    state.raw = [];
    state.source = null;
    state.error = null;
    state.allowed.clear();
    applySettings();
    if (!videoId) return;

    try {
      const res = await chrome.runtime.sendMessage({ type: 'getSegments', videoId });
      if (token !== state.loadToken) return;
      if (res && res.ok) {
        state.raw = res.segments;
        state.source = res.segments.length ? 'sponsorblock' : null;
      } else {
        state.error = (res && res.error) || 'lookup failed';
      }
    } catch (err) {
      if (token !== state.loadToken) return;
      state.error = String(err.message || err);
    }
    applySettings();
    if (!state.raw.length && state.settings.useChapters) tryChapters(token);
  }

  function onNavigate() {
    attachVideo();
    const id = SS.videoIdFromUrl(location.href);
    if (id !== state.videoId) loadVideo(id);
  }

  // ---------- wiring ----------

  chrome.storage.sync.get('settings').then(({ settings }) => {
    state.settings = SS.mergeSettings(settings);
    onNavigate();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) {
      state.settings = SS.mergeSettings(changes.settings.newValue);
      if (!state.raw.length && state.settings.useChapters && state.videoId) tryChapters(state.loadToken);
      applySettings();
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'skipAhead') {
      skipAhead();
    } else if (msg?.type === 'getStatus') {
      sendResponse({
        videoId: state.videoId,
        source: state.source,
        error: state.error,
        segments: state.segments.map((s) => ({
          start: s.start, end: s.end, mode: s.mode, label: SS.labelFor(s),
        })),
      });
    } else if (msg?.type === 'seekTo' && state.video) {
      state.video.currentTime = msg.time;
    }
    return false;
  });

  // YouTube is a single-page app.
  document.addEventListener('yt-navigate-finish', onNavigate);
  window.addEventListener('popstate', onNavigate);
  // Fallback for navigations that don't fire the event, plus re-attaching UI
  // when YouTube rebuilds the player.
  setInterval(() => {
    onNavigate();
    renderMarkers();
  }, 1000);
})();
