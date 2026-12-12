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

async function openDoc(data) {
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

// iOS Safari caps total canvas memory, so keep each canvas modest and only render nearby pages.
const MAX_CANVAS_PIXELS = 4096 * 4096;

export class PdfViewer {
  constructor(container, onPageChange) {
    this.container = container;
    this.onPageChange = onPageChange;
    this.zoom = 1;
    this.pages = [];
    container.addEventListener('scroll', () => this.onScroll(), { passive: true });
    window.addEventListener('resize', () => this.doc && this.layout(true));
  }

  async open(data, { page = 1, zoom = 1 } = {}) {
    this.close();
    this.zoom = zoom;
    this.doc = await openDoc(data);
    const sizes = [];
    for (let i = 1; i <= this.doc.numPages; i++) {
      const p = await this.doc.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      sizes.push({ w: vp.width, h: vp.height });
    }
    this.pages = sizes.map((s, i) => {
      const div = document.createElement('div');
      div.className = 'page';
      div.dataset.page = i + 1;
      this.container.appendChild(div);
      return { div, ...s, rendered: null, task: null };
    });
    this.io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const p = this.pages[+e.target.dataset.page - 1];
        if (e.isIntersecting) this.renderPage(p);
        else this.unrenderPage(p);
      }
    }, { root: this.container, rootMargin: '150% 0px' });
    this.pages.forEach((p) => this.io.observe(p.div));
    this.layout();
    this.goTo(page);
    return this.doc.numPages;
  }

  layout(keepPosition = false) {
    const ratio = keepPosition && this.container.scrollHeight
      ? this.container.scrollTop / this.container.scrollHeight : null;
    const avail = this.container.clientWidth - 16;
    for (const p of this.pages) {
      const w = Math.round(avail * this.zoom);
      p.cssW = w;
      p.cssH = Math.round(w * (p.h / p.w));
      p.div.style.width = w + 'px';
      p.div.style.height = p.cssH + 'px';
      if (p.rendered && p.rendered !== w) { this.unrenderPage(p); this.maybeRender(p); }
    }
    if (ratio !== null) this.container.scrollTop = ratio * this.container.scrollHeight;
  }

  maybeRender(p) {
    const r = p.div.getBoundingClientRect(), c = this.container.getBoundingClientRect();
    if (r.bottom > c.top - c.height * 1.5 && r.top < c.bottom + c.height * 1.5) this.renderPage(p);
  }

  async renderPage(p) {
    if (p.rendered === p.cssW || p.task) return;
    const index = this.pages.indexOf(p) + 1;
    const page = await this.doc.getPage(index);
    let scale = (p.cssW / p.w) * Math.min(window.devicePixelRatio || 1, 3);
    const px = p.w * scale * p.h * scale;
    if (px > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / px);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const targetW = p.cssW;
    p.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    try {
      await p.task.promise;
      if (p.cssW !== targetW) return; // zoom changed meanwhile
      p.div.replaceChildren(canvas);
      p.rendered = targetW;
    } catch { /* cancelled */ } finally {
      p.task = null;
    }
  }

  unrenderPage(p) {
    p.task?.cancel();
    p.task = null;
    const c = p.div.querySelector('canvas');
    if (c) { c.width = c.height = 0; c.remove(); } // free memory on iOS
    p.rendered = null;
  }

  setZoom(z) {
    this.zoom = Math.max(0.5, Math.min(3, z));
    this.layout(true);
    return this.zoom;
  }

  goTo(n) {
    const p = this.pages[Math.max(0, Math.min(this.pages.length - 1, n - 1))];
    if (p) this.container.scrollTop = p.div.offsetTop - 10;
    this.onScroll();
  }

  onScroll() {
    if (!this.pages.length) return;
    const mid = this.container.scrollTop + this.container.clientHeight / 3;
    let current = 1;
    for (const p of this.pages) {
      if (p.div.offsetTop <= mid) current = +p.div.dataset.page; else break;
    }
    if (current !== this.current) {
      this.current = current;
      this.onPageChange?.(current, this.pages.length);
    }
  }

  close() {
    this.io?.disconnect();
    this.pages.forEach((p) => this.unrenderPage(p));
    this.pages = [];
    this.container.replaceChildren();
    this.doc?.destroy();
    this.doc = null;
    this.current = 0;
  }
}
