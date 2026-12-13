// Shared, DOM-free logic. Loaded by the service worker (importScripts),
// the content script, the popup, and the Node tests.
(function (root) {
  'use strict';

  // SponsorBlock categories we understand, in display order.
  const CATEGORIES = {
    sponsor:        { label: 'Sponsor',            color: '#00d400' },
    selfpromo:      { label: 'Self-promotion',     color: '#ffff00' },
    interaction:    { label: 'Like/subscribe nag', color: '#cc00ff' },
    intro:          { label: 'Intro',              color: '#00ffff' },
    outro:          { label: 'End cards/credits',  color: '#0202ed' },
    preview:        { label: 'Preview/recap',      color: '#008fd6' },
    filler:         { label: 'Filler tangent',     color: '#7300ff' },
    music_offtopic: { label: 'Non-music section',  color: '#ff9900' },
  };

  // Per-category behaviour: 'auto' skips immediately, 'manual' shows a
  // skip button, 'off' ignores the segment entirely.
  const MODES = ['auto', 'manual', 'off'];

  const DEFAULT_SETTINGS = {
    enabled: true,
    categories: {
      sponsor: 'auto',
      selfpromo: 'manual',
      interaction: 'manual',
      intro: 'off',
      outro: 'off',
      preview: 'off',
      filler: 'off',
      music_offtopic: 'off',
    },
    useChapters: true,      // fall back to chapters named "Sponsor", "Ad", ...
    showMarkers: true,      // draw segments on the progress bar
    skipAheadSeconds: 30,   // keyboard shortcut jump when not in a segment
  };

  // Don't bother skipping when this little of a segment remains.
  const END_TOLERANCE = 0.4;

  function mergeSettings(stored) {
    const s = stored || {};
    return {
      ...DEFAULT_SETTINGS,
      ...s,
      categories: { ...DEFAULT_SETTINGS.categories, ...(s.categories || {}) },
    };
  }

  // "1:02:03" | "12:34" | "0:05" -> seconds. Returns null if not a timestamp.
  function parseTimestamp(str) {
    if (typeof str !== 'string') return null;
    const m = str.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const [, h, mm, ss] = m;
    if (Number(ss) >= 60 || (h !== undefined && Number(mm) >= 60)) return null;
    return Number(h || 0) * 3600 + Number(mm) * 60 + Number(ss);
  }

  function formatDuration(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  }

  // Chapter titles that look like an in-video ad read.
  const SPONSOR_CHAPTER = /\b(sponsor(ed|ship)?|ad|ads|advert(isement)?|ad[- ]read|paid promotion|promo(tion)?|brought to you by)\b/i;

  // chapters: [{ title, start }] in any order. Returns raw segments in the
  // same shape as SponsorBlock's API so they flow through normalizeSegments.
  function segmentsFromChapters(chapters, duration) {
    const sorted = (chapters || [])
      .filter((c) => c && typeof c.start === 'number' && c.title)
      .sort((a, b) => a.start - b.start);
    const out = [];
    sorted.forEach((c, i) => {
      if (!SPONSOR_CHAPTER.test(c.title)) return;
      const end = i + 1 < sorted.length ? sorted[i + 1].start : duration;
      if (!(end > c.start)) return;
      out.push({
        category: 'sponsor',
        actionType: 'skip',
        segment: [c.start, end],
        UUID: `chapter:${c.start}`,
        source: 'chapter',
        title: c.title,
      });
    });
    return out;
  }

  // raw: SponsorBlock segments ({ category, actionType, segment: [s, e], UUID }).
  // Returns sorted, non-overlapping segments the user wants handled:
  //   { start, end, mode, categories: [...], ids: [...], source }
  function normalizeSegments(raw, settings) {
    const cfg = mergeSettings(settings);
    const list = [];
    for (const r of raw || []) {
      if (!r || !Array.isArray(r.segment)) continue;
      if (r.actionType && r.actionType !== 'skip') continue;
      const mode = cfg.categories[r.category];
      if (!mode || mode === 'off') continue;
      const [start, end] = r.segment.map(Number);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 0.5) continue;
      list.push({
        start: Math.max(0, start),
        end,
        mode,
        categories: [r.category],
        ids: [r.UUID || `${r.category}:${start}`],
        source: r.source || 'sponsorblock',
      });
    }
    list.sort((a, b) => a.start - b.start || a.end - b.end);

    // Merge overlapping/touching segments so we never land inside another
    // segment right after a skip. 'auto' wins over 'manual' when merged.
    const merged = [];
    for (const seg of list) {
      const last = merged[merged.length - 1];
      if (last && seg.start <= last.end + 0.25) {
        last.end = Math.max(last.end, seg.end);
        if (seg.mode === 'auto') last.mode = 'auto';
        for (const c of seg.categories) if (!last.categories.includes(c)) last.categories.push(c);
        last.ids.push(...seg.ids);
        if (last.source !== seg.source) last.source = 'mixed';
      } else {
        merged.push({ ...seg, categories: [...seg.categories], ids: [...seg.ids] });
      }
    }
    return merged;
  }

  // The segment the playhead is currently inside (with enough left to skip).
  function findActive(segments, t) {
    return (segments || []).find((s) => t >= s.start && t < s.end - END_TOLERANCE) || null;
  }

  function nextSegment(segments, t) {
    return (segments || []).find((s) => s.start > t) || null;
  }

  function segmentKey(seg) {
    return seg.ids.join('|');
  }

  function labelFor(seg) {
    return seg.categories.map((c) => (CATEGORIES[c] ? CATEGORIES[c].label : c)).join(' + ');
  }

  // Extract the video id from any YouTube URL we care about.
  function videoIdFromUrl(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    if (!/(^|\.)youtube\.com$/.test(url.hostname)) return null;
    let id = null;
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/);
      if (m) id = m[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }

  const api = {
    CATEGORIES,
    MODES,
    DEFAULT_SETTINGS,
    END_TOLERANCE,
    mergeSettings,
    parseTimestamp,
    formatDuration,
    segmentsFromChapters,
    normalizeSegments,
    findActive,
    nextSegment,
    segmentKey,
    labelFor,
    videoIdFromUrl,
  };

  root.SponsorSkip = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
