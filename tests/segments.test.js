const test = require('node:test');
const assert = require('node:assert/strict');
const SS = require('../extension/lib/segments.js');

const seg = (category, start, end, extra = {}) =>
  ({ category, actionType: 'skip', segment: [start, end], UUID: `${category}-${start}`, ...extra });

test('parseTimestamp', () => {
  assert.equal(SS.parseTimestamp('0:05'), 5);
  assert.equal(SS.parseTimestamp('12:34'), 754);
  assert.equal(SS.parseTimestamp('1:02:03'), 3723);
  assert.equal(SS.parseTimestamp(' 3:00 '), 180);
  assert.equal(SS.parseTimestamp('1:75'), null);
  assert.equal(SS.parseTimestamp('1:60:00'), null);
  assert.equal(SS.parseTimestamp('abc'), null);
  assert.equal(SS.parseTimestamp(undefined), null);
});

test('formatDuration', () => {
  assert.equal(SS.formatDuration(5), '0:05');
  assert.equal(SS.formatDuration(754), '12:34');
  assert.equal(SS.formatDuration(3723), '1:02:03');
  assert.equal(SS.formatDuration(-3), '0:00');
});

test('normalizeSegments filters by category mode and action type', () => {
  const raw = [
    seg('sponsor', 60, 90),
    seg('intro', 0, 10),                          // off by default
    seg('selfpromo', 300, 320),
    seg('sponsor', 400, 450, { actionType: 'mute' }),
    seg('sponsor', 500, 500.2),                   // too short
    seg('unknown', 600, 650),
  ];
  const out = SS.normalizeSegments(raw, SS.DEFAULT_SETTINGS);
  assert.deepEqual(out.map((s) => [s.start, s.end, s.mode]), [
    [60, 90, 'auto'],
    [300, 320, 'manual'],
  ]);
});

test('normalizeSegments merges overlaps, auto wins', () => {
  const raw = [seg('selfpromo', 100, 130), seg('sponsor', 120, 160), seg('sponsor', 10, 20)];
  const out = SS.normalizeSegments(raw, SS.DEFAULT_SETTINGS);
  assert.equal(out.length, 2);
  assert.deepEqual([out[1].start, out[1].end, out[1].mode], [100, 160, 'auto']);
  assert.deepEqual(out[1].categories, ['selfpromo', 'sponsor']);
});

test('normalizeSegments respects user settings', () => {
  const settings = { categories: { sponsor: 'off', intro: 'auto' } };
  const out = SS.normalizeSegments([seg('sponsor', 60, 90), seg('intro', 0, 10)], settings);
  assert.deepEqual(out.map((s) => s.categories[0]), ['intro']);
});

test('findActive and nextSegment', () => {
  const segs = SS.normalizeSegments([seg('sponsor', 60, 90), seg('sponsor', 200, 230)], SS.DEFAULT_SETTINGS);
  assert.equal(SS.findActive(segs, 59.9), null);
  assert.equal(SS.findActive(segs, 60).start, 60);
  assert.equal(SS.findActive(segs, 89.8), null, 'too close to the end to bother');
  assert.equal(SS.nextSegment(segs, 100).start, 200);
  assert.equal(SS.nextSegment(segs, 250), null);
});

test('segmentsFromChapters detects ad-read chapters', () => {
  const chapters = [
    { title: 'Intro', start: 0 },
    { title: 'Sponsor: VPN', start: 45 },
    { title: 'The actual topic', start: 120 },
    { title: 'Adding the final touches', start: 400 }, // "Adding" must not match "ad"
    { title: 'Thanks to our sponsor', start: 600 },
  ];
  const raw = SS.segmentsFromChapters(chapters, 700);
  assert.deepEqual(raw.map((r) => r.segment), [[45, 120], [600, 700]]);
  const out = SS.normalizeSegments(raw, SS.DEFAULT_SETTINGS);
  assert.equal(out[0].source, 'chapter');
  assert.equal(out[0].mode, 'auto');
});

test('videoIdFromUrl', () => {
  assert.equal(SS.videoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(SS.videoIdFromUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(SS.videoIdFromUrl('https://www.youtube.com/live/dQw4w9WgXcQ?si=x'), 'dQw4w9WgXcQ');
  assert.equal(SS.videoIdFromUrl('https://www.youtube.com/'), null);
  assert.equal(SS.videoIdFromUrl('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(SS.videoIdFromUrl('not a url'), null);
});

test('mergeSettings fills new categories without dropping user choices', () => {
  const s = SS.mergeSettings({ enabled: false, categories: { sponsor: 'manual' } });
  assert.equal(s.enabled, false);
  assert.equal(s.categories.sponsor, 'manual');
  assert.equal(s.categories.selfpromo, 'manual');
  assert.equal(s.skipAheadSeconds, 30);
});
