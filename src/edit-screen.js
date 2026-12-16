import { LOOKS, BORDERS, DEFAULT_SETTINGS, createEditor } from './film/index.js';

const PREVIEW_MAX = 1280;
const JPEG_QUALITY = 0.93;
// iPhone Safari refuses canvases above about 16.7 megapixels, so imports are scaled to fit.
const EXPORT_MAX = 4032;
const FILM_START = { grain: 0.25, halation: 0.2 };
const THUMB_WIDTH = 120;
const THUMB_HEIGHT = 150;
const THUMB_RENDER_MAX = 270; // long side that still covers a thumbnail for a 9:16 photo
const URL_LIFETIME_MS = 10_000;

const SLIDERS = {
  Light: [['exposure', 'Exposure'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['whites', 'Whites'], ['blacks', 'Blacks'], ['fade', 'Fade']],
  Color: [['temperature', 'Warmth'], ['tint', 'Tint'], ['saturation', 'Saturation']],
  Effects: [['grain', 'Grain'], ['halation', 'Halation'], ['glow', 'Glow'], ['leak', 'Light leak'], ['dust', 'Dust'], ['vignette', 'Vignette']],
};
const TWO_SIDED = new Set(['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation']);

const twoDigits = (n) => String(n).padStart(2, '0');
const stamp = (d) => `'${[d.getFullYear() % 100, d.getMonth() + 1, d.getDate()].map(twoDigits).join(' ')}`;

export function createEditScreen(root, { onClose, notify }) {
  const $ = (s) => root.querySelector(s);
  const canvas = $('#photo');
  const tabs = $('#edit-tabs');
  const chips = $('#edit-chips');
  const slider = $('#edit-slider');
  const saveButton = $('#save');
  let editor = null;
  let settings = { ...DEFAULT_SETTINGS };
  let takenAt = new Date();
  let tab = 'Looks';
  let key = 'strength';
  const thumbs = new Map(); // look id -> canvas
  let queued = false;
  let readyFile = null; // exported photo waiting for a second tap, see save()

  function draw() {
    readyFile = null;
    saveButton.textContent = 'Save';
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      editor?.render(settings, { maxSize: PREVIEW_MAX });
    });
  }

  function chip(label, selected, onTap) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = label;
    b.setAttribute('aria-pressed', String(selected));
    b.addEventListener('click', () => { onTap(); build(); });
    return b;
  }

  function pickLook(id) {
    // Looks only change color, so the first one picked also brings a little film texture.
    if (settings.look === 'none' && id !== 'none') {
      for (const [effect, amount] of Object.entries(FILM_START)) settings[effect] ||= amount;
    }
    settings.look = id;
  }

  /** One small preview per look. Each is copied right after drawing, as WebGL may clear its canvas later. */
  function drawThumbs() {
    for (const { id } of LOOKS) {
      editor.render({ ...settings, look: id }, { maxSize: THUMB_RENDER_MAX });
      const thumb = Object.assign(document.createElement('canvas'), { width: THUMB_WIDTH, height: THUMB_HEIGHT });
      const scale = Math.max(THUMB_WIDTH / canvas.width, THUMB_HEIGHT / canvas.height);
      const w = canvas.width * scale;
      const h = canvas.height * scale;
      thumb.getContext('2d').drawImage(canvas, (THUMB_WIDTH - w) / 2, (THUMB_HEIGHT - h) / 2, w, h);
      thumbs.set(id, thumb);
    }
  }

  function lookCard(look) {
    const b = chip('', settings.look === look.id, () => { pickLook(look.id); draw(); });
    b.className = 'look';
    b.append(thumbs.get(look.id), Object.assign(document.createElement('span'), { textContent: look.name }));
    return b;
  }

  function showLevel() {
    $('#edit-value').textContent = slider.value;
    const span = slider.max - slider.min;
    const at = (v) => ((v - slider.min) / span) * 100;
    // The filled part starts at zero, which is the middle for two-sided sliders.
    slider.style.setProperty('--from', `${Math.min(at(0), at(slider.value))}%`);
    slider.style.setProperty('--to', `${Math.max(at(0), at(slider.value))}%`);
  }

  function openTab(name) {
    tab = name;
    key = name === 'Looks' ? 'strength' : SLIDERS[name]?.[0][0] ?? null;
  }

  function build() {
    const scroll = chips.scrollLeft;
    tabs.replaceChildren(...['Looks', ...Object.keys(SLIDERS), 'Border'].map((name) => chip(name, name === tab, () => openTab(name))));
    if (tab === 'Looks') {
      chips.replaceChildren(...LOOKS.map(lookCard));
    } else if (tab === 'Border') {
      chips.replaceChildren(
        chip('Date stamp', settings.dateStamp !== '', () => { settings.dateStamp = settings.dateStamp ? '' : stamp(takenAt); draw(); }),
        ...BORDERS.map((b) => chip(b.name, settings.border === b.id, () => { settings.border = b.id; draw(); })),
      );
    } else {
      chips.replaceChildren(...SLIDERS[tab].map(([id, label]) => chip(settings[id] ? `${label} •` : label, key === id, () => { key = id; })));
    }
    chips.scrollLeft = scroll;
    const usable = key !== null && !(tab === 'Looks' && settings.look === 'none');
    $('#edit-level').style.visibility = usable ? 'visible' : 'hidden';
    if (usable) {
      slider.min = TWO_SIDED.has(key) ? -100 : 0;
      slider.value = Math.round(settings[key] * 100);
      showLevel();
      slider.setAttribute('aria-label', key === 'strength' ? 'Look strength' : SLIDERS[tab].find(([id]) => id === key)[1]);
    }
  }

  slider.addEventListener('input', () => { settings[key] = slider.value / 100; showLevel(); draw(); });
  slider.addEventListener('change', build);

  async function save() {
    saveButton.disabled = true;
    try {
      if (!readyFile) {
        saveButton.textContent = 'Saving…';
        const blob = await editor.exportBlob(settings, { quality: JPEG_QUALITY, maxSize: EXPORT_MAX });
        readyFile = new File([blob], `lineup-${Date.now()}.jpg`, { type: 'image/jpeg' });
      }
      if (navigator.canShare?.({ files: [readyFile] })) {
        await navigator.share({ files: [readyFile] });
      } else {
        const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(readyFile), download: readyFile.name });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), URL_LIFETIME_MS);
      }
      saveButton.textContent = 'Save';
    } catch (err) {
      saveButton.textContent = 'Save';
      if (err.name === 'NotAllowedError' && readyFile) {
        // Safari only opens the share sheet soon after a tap; a slow export can use that time up.
        saveButton.textContent = 'Tap to save';
      } else if (err.name !== 'AbortError') {
        notify("Couldn't save the photo. Try again.");
      }
    } finally {
      saveButton.disabled = false;
    }
  }

  function close() {
    root.hidden = true;
    readyFile = null;
    onClose();
  }
  saveButton.addEventListener('click', save);
  $('#retake').addEventListener('click', close);

  return {
    open(source, width, height, { exposure = 0, date = new Date() } = {}) {
      settings = { ...DEFAULT_SETTINGS, exposure };
      takenAt = date;
      openTab('Looks');
      root.hidden = false;
      editor ??= createEditor(canvas);
      editor.setImage(source, width, height);
      drawThumbs();
      build();
      draw();
    },
  };
}
