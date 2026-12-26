import { canvasSettings } from './display';

const ns = 'http://www.w3.org/2000/svg';
export function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  text?: string,
) {
  const item = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs))
    item.setAttribute(key, String(value));
  if (text !== undefined) item.textContent = text;
  return item;
}

const drawings = new WeakMap<HTMLCanvasElement, SVGSVGElement>();
let serial = 0;

export function graphic(canvas: HTMLCanvasElement) {
  const drawing = drawings.get(canvas);
  if (drawing) return drawing;
  // Preserve the actual pixel grid for the bit-depth experiment.
  const svg = svgElement('svg', {
    viewBox: `0 0 ${canvas.width} ${canvas.height}`,
  });
  svg.append(
    svgElement('image', {
      width: canvas.width,
      height: canvas.height,
      'image-rendering': 'pixelated',
      href: canvas.toDataURL(),
    }),
  );
  return svg;
}

/** One isolated surface per export. Leave the browser in charge of fonts,
 * transformations, styles and the save stack. Only the geometry operations
 * used by our figure painters are redirected to SVG, never the live context
 * or the Canvas prototype. All paths in this project have a single CTM. */
export function plateSurface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', canvasSettings)!;
  const svg = svgElement('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    overflow: 'hidden',
  });
  const defs = svgElement('defs', {});
  svg.append(defs);
  drawings.set(canvas, svg);
  const gradients = new Map<CanvasGradient, string>();
  const rasters = new Map<HTMLCanvasElement, string>();
  let group: SVGElement = svg;
  const stack: SVGElement[] = [];
  const save = ctx.save.bind(ctx),
    restore = ctx.restore.bind(ctx);
  const gradient = ctx.createLinearGradient.bind(ctx);
  const transform = () => {
    const m = ctx.getTransform();
    return m.isIdentity
      ? ''
      : `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`;
  };
  const style = (value: typeof ctx.fillStyle) => {
    if (typeof value === 'string') return value;
    const id = value instanceof CanvasGradient && gradients.get(value);
    if (!id) throw new Error('不支持的图案填充');
    return 'url(#' + id + ')';
  };
  function append(node: SVGElement, paint: 'fill' | 'stroke' | 'image') {
    if (paint === 'stroke') {
      node.setAttribute('fill', 'none');
      node.setAttribute('stroke', style(ctx.strokeStyle));
      node.setAttribute('stroke-width', String(ctx.lineWidth));
      node.setAttribute('stroke-linecap', ctx.lineCap);
      node.setAttribute('stroke-linejoin', ctx.lineJoin);
      const dash = ctx.getLineDash();
      if (dash.length) node.setAttribute('stroke-dasharray', dash.join(' '));
    } else if (paint === 'fill')
      node.setAttribute('fill', style(ctx.fillStyle));
    if (ctx.globalAlpha !== 1)
      node.setAttribute('opacity', String(ctx.globalAlpha));
    const matrix = transform();
    if (matrix) node.setAttribute('transform', matrix);
    group.append(node);
  }
  function text(
    content: string,
    x: number,
    y: number,
    mode: 'fill' | 'stroke',
    max?: number,
  ) {
    const anchor =
      ctx.textAlign === 'center'
        ? 'middle'
        : ctx.textAlign === 'right'
          ? 'end'
          : 'start';
    // Baseline keywords are implemented differently by SVG readers. Resolve
    // to the alphabetic baseline with the same browser metrics used on screen.
    const baseline = ctx.textBaseline;
    const box = ctx.measureText(content);
    ctx.textBaseline = 'alphabetic';
    const ascent = ctx.measureText(content).actualBoundingBoxAscent;
    ctx.textBaseline = baseline;
    const node = svgElement(
      'text',
      { x, y: y + ascent - box.actualBoundingBoxAscent, 'text-anchor': anchor },
      content,
    );
    node.style.font = ctx.font;
    node.setAttribute('xml:space', 'preserve');
    if (max && box.width > max) {
      node.setAttribute('textLength', String(max));
      node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
    append(node, mode);
  }
  const rect = (x: number, y: number, w: number, h: number) =>
    `M${x} ${y}h${w}v${h}h${-w}Z`;
  let path = '';
  const line = (x: number, y: number) => {
    path += (path ? 'L' : 'M') + x + ' ' + y;
  };
  const arc = (
    x: number,
    y: number,
    r: number,
    start: number,
    end: number,
    ccw = false,
  ) => {
    line(x + r * Math.cos(start), y + r * Math.sin(start));
    if (Math.abs(end - start) >= 2 * Math.PI) {
      // A single SVG arc with coincident endpoints has no visible length.
      path += `a${r} ${r} 0 1 0 ${-2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0`;
    } else {
      const span = ccw ? start - end : end - start;
      path += `A${r} ${r} 0 ${span > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${x + r * Math.cos(end)} ${y + r * Math.sin(end)}`;
    }
  };
  const drawing: Partial<CanvasRenderingContext2D> = {
    save() {
      stack.push(group);
      save();
    },
    restore() {
      group = stack.pop() ?? svg;
      restore();
    },
    beginPath() {
      path = '';
    },
    moveTo(x, y) {
      path += 'M' + x + ' ' + y;
    },
    lineTo: line,
    closePath() {
      path += 'Z';
    },
    rect(x, y, w, h) {
      path += rect(x, y, w, h);
    },
    arc,
    ellipse(x, y, rx, ry, rotation, start, end) {
      if (rotation !== 0 || end - start !== Math.PI * 2)
        throw new Error('仅支持完整投影椭圆');
      line(x + rx, y);
      path += `a${rx} ${ry} 0 1 0 ${-2 * rx} 0a${rx} ${ry} 0 1 0 ${2 * rx} 0`;
    },
    clip() {
      const id = 'clip-' + ++serial;
      const clip = svgElement('clipPath', { id });
      const item = svgElement('path', { d: path });
      const matrix = transform();
      if (matrix) item.setAttribute('transform', matrix);
      clip.append(item);
      defs.append(clip);
      const clipped = svgElement('g', { 'clip-path': 'url(#' + id + ')' });
      group.append(clipped);
      group = clipped;
    },
    stroke() {
      append(svgElement('path', { d: path }), 'stroke');
    },
    fill() {
      append(svgElement('path', { d: path }), 'fill');
    },
    strokeRect(x, y, w, h) {
      append(svgElement('path', { d: rect(x, y, w, h) }), 'stroke');
    },
    fillRect(x, y, w, h) {
      append(svgElement('path', { d: rect(x, y, w, h) }), 'fill');
    },
    fillText(value, x, y, max) {
      text(value, x, y, 'fill', max);
    },
    strokeText(value, x, y, max) {
      text(value, x, y, 'stroke', max);
    },
    createLinearGradient(x1, y1, x2, y2) {
      const id = 'gradient-' + ++serial;
      const g = gradient(x1, y1, x2, y2);
      const node = svgElement('linearGradient', {
        id,
        x1,
        y1,
        x2,
        y2,
        gradientUnits: 'userSpaceOnUse',
      });
      defs.append(node);
      gradients.set(g, id);
      g.addColorStop = (offset, color) => {
        // Alpha belongs in stop-opacity, including the fade under an SPD.
        const hex = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(color);
        node.append(
          svgElement('stop', {
            offset,
            'stop-color': hex ? '#' + hex[1] : color,
            'stop-opacity': hex ? parseInt(hex[2], 16) / 255 : 1,
          }),
        );
      };
      return g;
    },
    drawImage(
      image: CanvasImageSource,
      x: number,
      y: number,
      w?: number,
      h?: number,
    ) {
      if (!(image instanceof HTMLCanvasElement))
        throw new Error('图版只接收本机画布');
      const child = drawings.get(image);
      const box = { x, y, width: w ?? image.width, height: h ?? image.height };
      if (child) {
        child.setAttribute('x', String(x));
        child.setAttribute('y', String(y));
        append(child, 'image');
        return;
      }
      let id = rasters.get(image);
      if (!id) {
        id = 'raster-' + ++serial;
        rasters.set(image, id);
        const symbol = svgElement('symbol', {
          id,
          viewBox: `0 0 ${image.width} ${image.height}`,
          preserveAspectRatio: 'none',
        });
        symbol.append(
          svgElement('image', {
            width: image.width,
            height: image.height,
            href: image.toDataURL(),
          }),
        );
        defs.append(symbol);
      }
      append(svgElement('use', { ...box, href: '#' + id }), 'image');
    },
  };
  Object.assign(ctx, drawing);
  return canvas;
}
