(() => {
  let page;
  let automatic = false;
  let undo;
  let replay;

  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; position: absolute; right: 3%; bottom: 18%;
        z-index: 1000; pointer-events: auto; }
      button { display: flex; gap: 12px; align-items: center; background: #101820ef;
        border: 1px solid #ffffff70; border-radius: 24px; padding: 11px 17px;
        font: 600 15px system-ui; color: white; cursor: pointer;
        box-shadow: 0 2px 10px #0004; }
      button:hover { background: #075985; }
      button:focus-visible { outline: 3px solid #7dd3fc; }
      span { color: #7dd3fc; font-variant-numeric: tabular-nums; }
    </style>
    <button type="button"><strong></strong><span></span></button>`;
  const button = root.querySelector("button");
  const label = root.querySelector("strong");
  const detail = root.querySelector("span");

  function show(player, title, action) {
    if (label.textContent !== title) label.textContent = title;
    if (detail.textContent !== action) detail.textContent = action;
    if (host.parentNode !== player) player.append(host);
  }

  function videoId() {
    return location.pathname === "/watch"
      ? new URLSearchParams(location.search).get("v") : null;
  }

  function load(id) {
    const request = page = { id, ranges: [], status: "Checking SponsorBlock…" };
    undo = replay = null;
    host.remove();
    if (!id || !/^[\w-]{11}$/.test(id)) {
      request.status = "Open a YouTube video to get started.";
      return;
    }
    chrome.runtime.sendMessage({ type: "lookup", id }).catch(() => null).then(ranges => {
      if (page !== request) return;
      request.ranges = ranges ?? [];
      request.status = ranges == null ? "Lookup failed. Reload the video to retry."
        : ranges.length === 0 ? "No sponsors reported for this video."
        : `${ranges.length} sponsor segment${ranges.length === 1 ? "" : "s"} found.`;
      update();
    });
  }

  function update(clicked = false) {
    const id = videoId();
    if (page?.id !== id) load(id);
    if (!page.ranges.length) return;
    const player = document.getElementById("movie_player");
    const video = player?.querySelector("video.html5-main-video");
    const activeId = document.querySelector("ytd-watch-flexy:not([hidden])")?.getAttribute("video-id");
    if (!video || video.ended || (activeId && activeId !== id) || video.readyState < 1 ||
        player.matches(".ad-showing, .ad-interrupting") || !Number.isFinite(video.duration)) {
      host.remove();
      return;
    }
    const time = video.currentTime;
    if (undo && (undo.video !== video || performance.now() >= undo.until ||
        time < undo.range.end - 0.1 || time > undo.range.end + 20)) undo = null;

    if (undo && clicked && label.textContent === "Sponsor skipped") {
      replay = undo.range;
      video.currentTime = undo.time;
      undo = null;
      host.remove();
      return;
    }
    const range = page.ranges.find(r => time >= r.start && time < r.end &&
      r.end <= video.duration + 0.5);
    if (range !== replay && !video.seeking) replay = null;
    if (range && !video.seeking) {
      undo = null;
      if ((clicked && label.textContent === "Skip sponsor") ||
          (automatic && !video.paused && replay !== range)) {
        undo = { video, range, time, until: performance.now() + 6000 };
        video.currentTime = Math.min(range.end, video.duration);
      } else {
        show(player, "Skip sponsor", `+${Math.ceil(range.end - time)}s ⏭`);
        return;
      }
    }
    if (undo) show(player, "Sponsor skipped", "Undo");
    else host.remove();
  }

  button.addEventListener("click", event => {
    event.stopPropagation();
    update(true);
  });
  chrome.storage.local.get("automatic").then(settings => {
    automatic = !!settings.automatic;
    update();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.automatic) {
      automatic = !!changes.automatic.newValue;
      update();
    }
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.type === "status") {
      update();
      reply(page.status);
    }
  });
  // YouTube reuses the document and can replace the player during navigation.
  document.addEventListener("yt-navigate-finish", () => update());
  const timer = setInterval(() => {
    if (chrome.runtime.id) update();
    else {
      clearInterval(timer);
      host.remove();
    }
  }, 250);
})();
