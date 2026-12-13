const SS = globalThis.SponsorSkip;
const $ = (id) => document.getElementById(id);
const MODE_LABELS = { auto: 'Auto skip', manual: 'Show button', off: 'Ignore' };

let settings = SS.mergeSettings();

function save() {
  chrome.storage.sync.set({ settings });
  document.body.classList.toggle('disabled', !settings.enabled);
  setTimeout(renderStatus, 150); // content script re-filters on change
}

function renderSettings() {
  $('enabled').checked = settings.enabled;
  $('useChapters').checked = settings.useChapters;
  $('showMarkers').checked = settings.showMarkers;
  $('skipAheadSeconds').value = settings.skipAheadSeconds;
  document.body.classList.toggle('disabled', !settings.enabled);

  const box = $('categories');
  box.replaceChildren();
  for (const [key, { label, color }] of Object.entries(SS.CATEGORIES)) {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = color;
    name.append(sw, label);
    const select = document.createElement('select');
    for (const mode of SS.MODES) {
      const opt = new Option(MODE_LABELS[mode], mode, false, settings.categories[key] === mode);
      select.add(opt);
    }
    select.addEventListener('change', () => {
      settings.categories[key] = select.value;
      save();
    });
    row.append(name, select);
    box.appendChild(row);
  }
}

for (const id of ['enabled', 'useChapters', 'showMarkers']) {
  $(id).addEventListener('change', () => { settings[id] = $(id).checked; save(); });
}
$('skipAheadSeconds').addEventListener('change', () => {
  const n = Math.min(600, Math.max(5, Math.round(Number($('skipAheadSeconds').value) || 30)));
  $('skipAheadSeconds').value = n;
  settings.skipAheadSeconds = n;
  save();
});

async function renderStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !SS.videoIdFromUrl(tab.url || '')) return;
  let status;
  try {
    status = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
  } catch {
    $('status').textContent = 'Reload the YouTube tab to activate the extension.';
    return;
  }
  if (!status) return;
  const list = $('segments');
  list.replaceChildren();
  if (status.error) {
    $('status').textContent = `Couldn't reach SponsorBlock (${status.error}).`;
  } else if (!status.segments.length) {
    $('status').textContent = settings.enabled
      ? 'No sponsor segments found for this video.'
      : 'Skipping is turned off.';
  } else {
    const via = status.source === 'chapters' ? 'from video chapters' : 'from SponsorBlock';
    $('status').textContent = `${status.segments.length} segment(s) ${via}:`;
    for (const s of status.segments) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.textContent = `${SS.formatDuration(s.start)}–${SS.formatDuration(s.end)}`;
      btn.title = 'Jump to this point';
      btn.addEventListener('click', () => chrome.tabs.sendMessage(tab.id, { type: 'seekTo', time: s.start }));
      li.append(btn, ` ${s.label} · ${MODE_LABELS[s.mode].toLowerCase()}`);
      list.appendChild(li);
    }
  }
}

async function renderStats() {
  const { stats = { skips: 0, secondsSaved: 0 } } = await chrome.storage.local.get('stats');
  $('skips').textContent = stats.skips;
  $('saved').textContent = SS.formatDuration(stats.secondsSaved);
}

async function renderShortcut() {
  const cmds = await chrome.commands.getAll();
  const cmd = cmds.find((c) => c.name === 'skip-ahead');
  $('shortcut').textContent = cmd?.shortcut
    ? `Press ${cmd.shortcut} to skip the current segment or jump ahead.`
    : 'Set a keyboard shortcut at chrome://extensions/shortcuts.';
}

chrome.storage.sync.get('settings').then(({ settings: stored }) => {
  settings = SS.mergeSettings(stored);
  renderSettings();
  renderStatus();
});
renderStats();
renderShortcut();
