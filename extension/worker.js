async function sponsors(id) {
  // Request a bucket of videos so the full ID stays in the browser.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  const prefix = Array.from(new Uint8Array(digest, 0, 2),
    byte => byte.toString(16).padStart(2, "0")).join("");
  const response = await fetch(
    `https://sponsor.ajay.app/api/skipSegments/${prefix}?category=sponsor`,
    { credentials: "omit", signal: AbortSignal.timeout(10000) }
  );
  if (response.status === 404) return [];
  if (!response.ok) throw new Error("SponsorBlock unavailable");
  const video = (await response.json()).find(item => item.videoID === id);
  const ranges = [];
  for (const entry of video?.segments ?? []) {
    if (entry.category !== "sponsor" || entry.actionType !== "skip") continue;
    if (!Array.isArray(entry.segment)) continue;
    const [start, end] = entry.segment;
    if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start) {
      ranges.push({ start, end });
    }
  }

  const merged = [];
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push(range);
  }
  return merged;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== "lookup" || !/^[\w-]{11}$/.test(message.id)) return;
  sponsors(message.id).then(reply, () => reply(null));
  return true;
});
