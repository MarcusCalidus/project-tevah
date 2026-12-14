/**
 * A small stand-in for the browser's canvas, for unit tests of the code that paints into canvases
 * (render/planning.ts): pixels are kept in a buffer, image data is put and drawn, and a filled path
 * is filled pixel by pixel (a pixel whose middle lies inside, even-odd), in one flat colour. Every
 * other call does nothing. `install` puts `document.createElement('canvas')` and `window.setTimeout`
 * in place for the test and returns a function that takes them away again.
 */

export interface FakeCanvas {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  getContext(kind: string): FakeContext;
}

export interface FakeContext {
  readonly canvas: FakeCanvas;
  fillStyle: string;
  globalAlpha: number;
  createImageData(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray };
  putImageData(image: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(source: FakeCanvas, x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
}

export function fakeCanvas(width: number, height: number): FakeCanvas {
  const canvas: FakeCanvas = {
    width,
    height,
    data: new Uint8ClampedArray(Math.max(1, width * height * 4)),
    getContext: () => ctx,
  };
  let path: number[][] = [];
  const ctx: FakeContext = new Proxy(
    {
      canvas,
      fillStyle: '#000000',
      globalAlpha: 1,
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData(image: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number) {
        resize();
        for (let j = 0; j < image.height; j++) {
          for (let i = 0; i < image.width; i++) {
            const tx = x + i;
            const ty = y + j;
            if (tx < 0 || ty < 0 || tx >= canvas.width || ty >= canvas.height) continue;
            const o = (ty * canvas.width + tx) * 4;
            const s = (j * image.width + i) * 4;
            for (let k = 0; k < 4; k++) canvas.data[o + k] = image.data[s + k] as number;
          }
        }
      },
      clearRect(x: number, y: number, w: number, h: number) {
        resize();
        for (let j = Math.max(0, y); j < Math.min(canvas.height, y + h); j++) canvas.data.fill(0, (j * canvas.width + Math.max(0, x)) * 4, (j * canvas.width + Math.min(canvas.width, x + w)) * 4);
      },
      drawImage(source: FakeCanvas, x: number, y: number) {
        resize();
        ctx.putImageData({ width: source.width, height: source.height, data: source.data }, x, y);
      },
      beginPath() {
        path = [];
      },
      moveTo(x: number, y: number) {
        path.push([x, y]);
      },
      lineTo(x: number, y: number) {
        (path[path.length - 1] ?? (path[0] = [])).push(x, y);
      },
      closePath() {},
      fill() {
        resize();
        const rgb = /^#([0-9a-f]{6})$/i.exec(ctx.fillStyle);
        const c = rgb ? parseInt(rgb[1] as string, 16) : 0;
        for (const poly of path) {
          let x0 = Infinity;
          let y0 = Infinity;
          let x1 = -Infinity;
          let y1 = -Infinity;
          for (let k = 0; k < poly.length; k += 2) {
            x0 = Math.min(x0, poly[k] as number);
            x1 = Math.max(x1, poly[k] as number);
            y0 = Math.min(y0, poly[k + 1] as number);
            y1 = Math.max(y1, poly[k + 1] as number);
          }
          for (let j = Math.max(0, Math.floor(y0)); j <= Math.min(canvas.height - 1, Math.ceil(y1)); j++) {
            for (let i = Math.max(0, Math.floor(x0)); i <= Math.min(canvas.width - 1, Math.ceil(x1)); i++) {
              if (!inside(poly, i + 0.5, j + 0.5)) continue;
              const o = (j * canvas.width + i) * 4;
              canvas.data[o] = (c >> 16) & 255;
              canvas.data[o + 1] = (c >> 8) & 255;
              canvas.data[o + 2] = c & 255;
              canvas.data[o + 3] = 255;
            }
          }
        }
      },
    } as unknown as FakeContext,
    { get: (t, k) => (k in t ? (t as unknown as Record<string | symbol, unknown>)[k] : () => undefined) },
  );
  // A canvas whose size was set after it was made (makeCanvas sets width and height) gets its buffer then.
  function resize(): void {
    if (canvas.data.length !== Math.max(1, canvas.width * canvas.height * 4)) canvas.data = new Uint8ClampedArray(Math.max(1, canvas.width * canvas.height * 4));
  }
  return canvas;
}

function inside(poly: readonly number[], x: number, y: number): boolean {
  let odd = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2] as number;
    const yi = poly[i * 2 + 1] as number;
    const xj = poly[j * 2] as number;
    const yj = poly[j * 2 + 1] as number;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}

/** Puts the fake canvas and a timer that never fires in place; returns the function that takes them away. */
export function install(): () => void {
  const g = globalThis as unknown as Record<string, unknown>;
  const had = { document: g['document'], window: g['window'] };
  g['document'] = { createElement: () => fakeCanvas(1, 1) };
  g['window'] = { setTimeout: () => 1, clearTimeout: () => undefined };
  return () => {
    g['document'] = had.document;
    g['window'] = had.window;
  };
}
