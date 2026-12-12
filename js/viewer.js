// PDF rendering with pdf.js (bundled locally so it works offline).
const base = new URL('../vendor/pdfjs/', import.meta.url).href;
let pdfjsPromise = null;

export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      return lib;
    });
  }
  return pdfjsPromise;
}

export async function openDoc(data) {
  const pdfjs = await loadPdfjs();
  // pdf.js transfers (detaches) the buffer, so hand it a copy
  return pdfjs.getDocument({
    data: new Uint8Array(data.slice(0)),
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
  }).promise;
}

/** Small JPEG of page 1 for the library list. */
export async function makeThumbnail(data, width = 120) {
  try {
    const doc = await openDoc(data);
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: width / vp1.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    const url = canvas.toDataURL('image/jpeg', 0.7);
    const pages = doc.numPages;
    doc.destroy();
    return { url, pages };
  } catch (e) {
    console.warn('thumbnail failed', e);
    return null;
  }
}

// iOS Safari caps total canvas memory, so keep each canvas modest and only a few pages cached.
const MAX_CANVAS_PIXELS = 4096 * 4096;
const CACHE_PAGES = 6;

/**
 * Page-by-page sheet viewer, like reading real sheet music:
 * one page fitted to the screen (two side by side in landscape),
 * turn pages by swiping, tapping the left/right edge, or with arrow keys / Bluetooth page-turner pedals.
 */
export class PdfViewer {
  constructor(stage, onPageChange) {
    this.stage = stage;
    this.onPageChange = onPageChange;
    this.zoom = 1;
    this.page = 1;
    this.sizes = [];
    this.cache = new Map(); // page → { canvas, w }
    this.spreadMode = 'auto'; // 'auto' | 'single'

    this.track = document.createElement('div');
    this.track.className = 'spread';
    stage.appendChild(this.track);

    this.bindGestures();
    window.addEventListener('resize', () => this.doc && this.show(this.page, 0));
    document.addEventListener('keydown', (e) => {
      if (!this.doc || this.stage.closest('[hidden]')) return;
      if (['ArrowRight', 'PageDown', 'ArrowDown', ' '].includes(e.key)) { e.preventDefault(); this.next(); }
      if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) { e.preventDefault(); this.prev(); }
    });
  }

  async open(data, { page = 1 } = {}) {
    this.close();
    this.doc = await openDoc(data);
    this.sizes = [];
    for (let i = 1; i <= this.doc.numPages; i++) {
      const vp = (await this.doc.getPage(i)).getViewport({ scale: 1 });
      this.sizes.push({ w: vp.width, h: vp.height });
    }
    this.zoom = 1;
    await this.show(page, 0);
    return this.doc.numPages;
  }

  get numPages() { return this.sizes.length; }

  /** Two pages side by side when the screen is wide enough (landscape iPad / iPhone). */
  get perView() {
    if (this.spreadMode === 'single' || this.numPages < 2) return 1;
    const r = this.stage.clientWidth / this.stage.clientHeight;
    const pr = this.sizes[0].w / this.sizes[0].h;
    return r > pr * 1.6 ? 2 : 1;
  }

  /** First page of the spread that contains page n. */
  spreadStart(n) {
    n = Math.max(1, Math.min(this.numPages, n));
    return this.perView === 2 ? n - ((n - 1) % 2) : n;
  }

  next() { return this.show(this.page + this.perView, 1); }
  prev() { return this.show(this.page - this.perView, -1); }
  goTo(n) { return this.show(n, 0); }

  async show(n, dir = 0) {
    if (!this.doc) return;
    const start = this.spreadStart(n);
    if (dir && start === this.page) { this.bump(dir); return; }
    this.page = start;
    const pages = [start];
    if (this.perView === 2 && start + 1 <= this.numPages) pages.push(start + 1);

    const availW = this.stage.clientWidth - 12, availH = this.stage.clientHeight - 12;
    const fit = Math.min(
      availW / pages.reduce((a, p) => a + this.sizes[p - 1].w, 0),
      availH / Math.max(...pages.map((p) => this.sizes[p - 1].h)),
    );
    const scale = fit * this.zoom;

    const frag = document.createDocumentFragment();
    const slots = pages.map((p) => {
      const div = document.createElement('div');
      div.className = 'page';
      div.style.width = Math.round(this.sizes[p - 1].w * scale) + 'px';
      div.style.height = Math.round(this.sizes[p - 1].h * scale) + 'px';
      frag.appendChild(div);
      return { p, div, cssW: Math.round(this.sizes[p - 1].w * scale) };
    });
    this.track.replaceChildren(frag);
    this.track.classList.toggle('zoomed', this.zoom > 1);
    this.stage.classList.toggle('zoomed', this.zoom > 1);
    this.stage.scrollTo(0, 0);
    if (dir) {
      this.track.style.transition = 'none';
      this.track.style.transform = `translateX(${dir * 40}px)`;
      this.track.style.opacity = '.4';
      requestAnimationFrame(() => {
        this.track.style.transition = 'transform .18s ease-out, opacity .18s';
        this.track.style.transform = '';
        this.track.style.opacity = '';
      });
    }
    this.onPageChange?.(start, this.numPages, pages.length);

    await Promise.all(slots.map(async (s) => {
      const canvas = await this.renderPage(s.p, s.cssW);
      if (canvas && s.div.isConnected) s.div.replaceChildren(canvas);
    }));
    // pre-render neighbours so the next turn is instant
    const pv = this.perView;
    for (const p of [start + pv, start + pv + 1, start - pv]) {
      if (p >= 1 && p <= this.numPages) this.renderPage(p, Math.round(this.sizes[p - 1].w * scale));
    }
    this.evict();
  }

  bump(dir) { // feedback at the first / last page
    this.track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-dir * 18}px)` }, { transform: 'translateX(0)' }], { duration: 220 });
  }

  async renderPage(p, cssW) {
    const hit = this.cache.get(p);
    if (hit && hit.w === cssW) { hit.used = performance.now(); return hit.canvas; }
    if (hit?.pending && hit.w === cssW) return hit.pending;
    const pending = (async () => {
      const page = await this.doc.getPage(p);
      const size = this.sizes[p - 1];
      let scale = (cssW / size.w) * Math.min(window.devicePixelRatio || 1, 3);
      const px = size.w * scale * size.h * scale;
      if (px > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / px);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      return canvas;
    })();
    this.cache.set(p, { w: cssW, pending, used: performance.now() });
    try {
      const canvas = await pending;
      const entry = this.cache.get(p);
      if (entry && entry.pending === pending) { this.free(entry.canvas); entry.canvas = canvas; entry.pending = null; }
      return canvas;
    } catch (e) {
      console.warn('render failed', e);
      this.cache.delete(p);
      return null;
    }
  }

  free(canvas) { if (canvas && !canvas.isConnected) { canvas.width = canvas.height = 0; } }

  evict() {
    if (this.cache.size <= CACHE_PAGES) return;
    const visible = new Set([this.page, this.page + 1]);
    const entries = [...this.cache.entries()].filter(([p, e]) => !visible.has(p) && !e.pending)
      .sort((a, b) => a[1].used - b[1].used);
    while (this.cache.size > CACHE_PAGES && entries.length) {
      const [p, e] = entries.shift();
      this.free(e.canvas);
      this.cache.delete(p);
    }
  }

  setZoom(z) {
    this.zoom = Math.max(1, Math.min(3, z));
    this.show(this.page, 0);
    return this.zoom;
  }

  setSpreadMode(mode) { this.spreadMode = mode; this.show(this.page, 0); }

  bindGestures() {
    let x0 = 0, y0 = 0, t0 = 0, tracking = false;
    this.stage.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { tracking = false; return; }
      tracking = true;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    this.stage.addEventListener('touchend', (e) => {
      if (!tracking || this.zoom > 1) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 600) {
        e.preventDefault();
        dx < 0 ? this.next() : this.prev();
        this.swiped = Date.now();
      }
    });
    // tap on the left / right third turns the page (also works with a mouse)
    this.stage.addEventListener('click', (e) => {
      if (this.swiped && Date.now() - this.swiped < 400) return;
      if (this.zoom > 1) return; // while zoomed, taps are for scrolling around the page
      const r = this.stage.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (x > 0.66) this.next();
      else if (x < 0.34) this.prev();
      else this.onCenterTap?.();
    });
  }

  close() {
    for (const e of this.cache.values()) { e.canvas && (e.canvas.width = e.canvas.height = 0); }
    this.cache.clear();
    this.track.replaceChildren();
    this.doc?.destroy();
    this.doc = null;
    this.sizes = [];
    this.page = 1;
  }
}
