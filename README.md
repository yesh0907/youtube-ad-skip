<img src="assets/icon.svg" width="64" height="64" alt="">

# Sponsor Skip for YouTube

Skip creator-read sponsorships on desktop YouTube watch pages. The extension uses community timestamps from [SponsorBlock](https://sponsor.ajay.app/). It leaves YouTube's own ads alone.

## Install in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the **extension** folder containing the manifest. If using the ZIP, extract it first.
3. Refresh any open YouTube tabs. Keep the folder in place while the extension is installed.

## Use

Click **Skip sponsor** in the video player during a reported sponsorship. The countdown shows how much time you can skip. Click **Undo** within six seconds to return to where you skipped.

Open **Sponsor Skip** in Chrome's Extensions menu to check the current video's coverage or turn on **Skip automatically**. After Undo, automatic skipping waits until you leave that segment.

Only reported sponsor segments are supported. Unmarked promotions, self-promotion, intros, Shorts, and embedded players are outside the current scope. If a lookup fails, refresh the video to retry.

## Privacy

For each watch page the extension sends SponsorBlock the first four hexadecimal characters of the video ID's SHA-256 hash and the sponsor category. It matches the full ID locally. SponsorBlock can see your IP address and the hash prefix. The automatic skipping preference is stored locally.

## Development

No build step is required. Run `node --test` with Node.js 22 or newer for the lookup tests. After edits, reload the extension in Chrome and refresh the YouTube tab.
