# Sponsor Skip for YouTube

A Chrome extension (Manifest V3) that skips the sponsored segments **inside**
YouTube videos — the "this video is brought to you by…" ad reads — not
YouTube's own ads.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/` folder.
3. Open any YouTube video. Known sponsor segments show up as green marks on
   the progress bar and are skipped automatically.

## How it finds sponsor segments

1. **SponsorBlock** (primary). Segment timestamps come from the community-run
   [SponsorBlock](https://sponsor.ajay.app) database. The lookup is
   privacy-preserving: only the first 4 hex characters of the video id's
   SHA-256 hash are sent, and the matching video is picked locally from the
   response. Results are cached for an hour per browser session.
2. **Video chapters** (fallback). If SponsorBlock has nothing for a video,
   chapters titled things like "Sponsor", "Ad read", or "Thanks to our
   sponsor" are treated as sponsor segments. You can turn this off in the popup.

## Using it

- **Auto skip**: the player jumps past the segment, and a toast at the
  bottom left offers **Undo** if you want to watch it.
- **Show button**: a "Skip sponsor ▸▸" button appears while the segment plays.
- **Keyboard shortcut** `Alt+Shift+S`: skips the segment you're in, or jumps
  ahead 30 seconds (adjustable) if you're not in one. This is handy for ad reads
  nobody has submitted yet. Change the key at `chrome://extensions/shortcuts`.
- **Popup**: turn skipping on or off, set what each category does (auto skip /
  show button / ignore), see this video's segments (click one to jump to it),
  and see how much time you've saved.

Default behaviour: sponsors are auto-skipped. Self-promotion and
"like & subscribe" reminders show a button. Intros, outros, recaps, filler and
non-music sections are ignored until you enable them.

YouTube's own ads are left alone: nothing happens while the player is in ad
mode.

## Layout

```
extension/
  manifest.json
  background.js     service worker: SponsorBlock lookup, cache, stats, shortcut
  content.js        runs on youtube.com: watches the player, skips, draws UI
  content.css       skip button, toast, progress-bar markers
  popup.html/.js    settings + current video + stats
  lib/segments.js   shared pure logic (parsing, filtering, merging)
  icons/
tests/
  segments.test.js
```

## Tests

```
npm test        # node --test tests/
```
