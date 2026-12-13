// Service worker: looks up sponsor segments, keeps stats, routes the
// keyboard shortcut to the active YouTube tab.
importScripts('lib/segments.js');

const { CATEGORIES, DEFAULT_SETTINGS, mergeSettings } = self.SponsorSkip;

const API = 'https://sponsor.ajay.app/api/skipSegments';
const CACHE_TTL_MS = 60 * 60 * 1000;
const ALL_CATEGORIES = Object.keys(CATEGORIES);

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Privacy-preserving lookup: we only send the first 4 hex chars of the
// video id's hash, receive every video sharing that prefix, and pick ours.
async function fetchSegments(videoId) {
  const prefix = (await sha256Hex(videoId)).slice(0, 4);
  const params = new URLSearchParams({
    categories: JSON.stringify(ALL_CATEGORIES),
    actionTypes: JSON.stringify(['skip']),
  });
  const res = await fetch(`${API}/${prefix}?${params}`);
  if (res.status === 404) return []; // no segments for any video with this prefix
  if (!res.ok) throw new Error(`SponsorBlock responded ${res.status}`);
  const videos = await res.json();
  const match = Array.isArray(videos) ? videos.find((v) => v.videoID === videoId) : null;
  return match ? match.segments || [] : [];
}

async function getSegments(videoId) {
  const key = `seg:${videoId}`;
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.segments;
  const segments = await fetchSegments(videoId);
  await chrome.storage.session.set({ [key]: { at: Date.now(), segments } });
  return segments;
}

async function recordSkip(seconds) {
  const { stats = { skips: 0, secondsSaved: 0 } } = await chrome.storage.local.get('stats');
  stats.skips += 1;
  stats.secondsSaved += Math.max(0, seconds || 0);
  await chrome.storage.local.set({ stats });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'getSegments') {
    getSegments(msg.videoId)
      .then((segments) => sendResponse({ ok: true, segments }))
      .catch((err) => sendResponse({ ok: false, error: String(err.message || err) }));
    return true; // async response
  }
  if (msg?.type === 'recordSkip') {
    recordSkip(msg.seconds);
  }
  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'skip-ahead') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && tab.url?.includes('youtube.com')) {
    chrome.tabs.sendMessage(tab.id, { type: 'skipAhead' }).catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.sync.get('settings');
  await chrome.storage.sync.set({ settings: mergeSettings(settings || DEFAULT_SETTINGS) });
});
