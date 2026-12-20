import { bindCanvasPointer } from './canvas-input';
import {
  canvasSettings,
  channelsCss,
  cssColor,
  displayChannels,
  displayGamut,
} from './display';
import { clamp, MAX_ZOOM, MIN_ZOOM, type LabState, type Vec3 } from './model';

export interface VolumeData {
  guides?: {
    origin: Vec3;
    originLabel: string;
    ends: Vec3[];
    labels: string[];
  };
  positions: Vec3[];
  /** Replace the array when colours change so camera frames can reuse display styles. */
  colors: Vec3[];
  /** Keep the lattice indices stable for picking, A/B and both vector ends. */
  visible?: boolean[];
  /** Omit axes for a geometric transition between coordinate systems. */
  axes?: [string, string, string];
  cube: boolean;
  origins?: Vec3[];
  /** Polylines drawn over the points (overlays, lattices, paths). */
  lines?: {
    points: Vec3[];
    color: string;
    width: number;
    closed?: boolean;
    /** Optional per-vertex display colours, drawn as small dots. */
    dots?: Vec3[];
    /** Optional per-segment colours (lattice edges). */
    segmentColors?: string[];
    /** Radius of `dots` in CSS px. */
    dotRadius?: number;
    /** Draw above the points even when `linesBehind` is set (annotations). */
    front?: boolean;
  }[];
  /** Explicit dot radius in CSS px; otherwise derived from the sampling density. */
  radius?: number;
  /** Draw the polylines underneath the points (lattice wireframes). */
  linesBehind?: boolean;
}
interface Projected {
  x: number;
  y: number;
  z: number;
  index: number;
}
type Project = (point: Vec3, reuse?: Projected) => Projected;
const cubeCorners: Vec3[] = [
  [-0.5, -0.5, -0.5],
  [0.5, -0.5, -0.5],
  [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5],
  [0.5, 0.5, -0.5],
  [0.5, -0.5, 0.5],
  [-0.5, 0.5, 0.5],
  [0.5, 0.5, 0.5],
];
export type VolumeViewChange = 'resize' | 'rotate' | 'zoom';

export class VolumeView {
  private context: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private heightScale = 0.64;
  private points: Projected[] = [];
  /** Dot radius of the last frame in CSS px, for hit testing. */
  private radius = 0;
  private unbindPointer?: () => void;
  private observer?: ResizeObserver;
  private sprites = new Map<string, HTMLCanvasElement>();
  private colors?: Vec3[];
  private flat = true;
  private styles: (string | HTMLCanvasElement)[] = [];

  constructor(
    public canvas: HTMLCanvasElement,
    private state: LabState,
    ...interaction:
      | []
      | [
          onViewChange: (change: VolumeViewChange) => void,
          onPick: (index: number) => void,
        ]
  ) {
    const context = canvas.getContext('2d', canvasSettings);
    canvas.dataset.display = displayGamut;
    if (!context)
      throw new Error(
        '浏览器无法创建 Canvas 2D 画布，请使用支持 Canvas 的浏览器。',
      );
    this.context = context;
    if (!interaction.length) {
      // A detached export canvas has bitmap dimensions but no CSS layout or input events.
      this.width = canvas.width;
      this.height = canvas.height;
      return;
    }
    const [onViewChange, onPick] = interaction;
    this.observer = new ResizeObserver(() => {
      this.width = canvas.clientWidth;
      this.height = canvas.clientHeight;
      // Workbench panels reserve vertical space for the rotated RGB cube.
      this.heightScale =
        parseFloat(
          getComputedStyle(canvas).getPropertyValue('--volume-height-scale'),
        ) || 0.64;
      onViewChange('resize');
    });
    this.observer.observe(canvas);
    this.unbindPointer = bindCanvasPointer(canvas, {
      drag: (_event, dx, dy) => {
        // Rotate the object toward the pointer; camera-orbit signs invert direct manipulation.
        this.state.yaw = (this.state.yaw - dx * 0.008) % (2 * Math.PI);
        this.state.pitch = clamp(
          this.state.pitch + dy * 0.008,
          -Math.PI / 2,
          Math.PI / 2,
        );
        onViewChange('rotate');
      },
      tap: (event) => {
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left,
          y = event.clientY - rect.top;
        const distance = (p: Projected) => Math.hypot(p.x - x, p.y - y);
        // Points are drawn back to front, so the frontmost disc covering the
        // pointer is the dot the user sees there.
        let point: Projected | undefined;
        for (let i = this.points.length - 1; i >= 0; i--) {
          if (distance(this.points[i]) <= this.radius) {
            point = this.points[i];
            break;
          }
        }
        // Between dots (small dots, touch), take the nearest one within reach.
        if (!point) {
          let reach = 12;
          for (const p of this.points) {
            const d = distance(p);
            if (d < reach) {
              reach = d;
              point = p;
            }
          }
        }
        if (point) onPick(point.index);
      },
    });
    // Require focus before consuming wheel events so the page remains scrollable on entry.
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (document.activeElement !== canvas) return;
        event.preventDefault();
        this.state.zoom = clamp(
          this.state.zoom - event.deltaY * 0.001,
          Math.min(MIN_ZOOM, this.state.zoom),
          MAX_ZOOM,
        );
        onViewChange('zoom');
      },
      { passive: false },
    );
    canvas.addEventListener('keydown', (event) => {
      if (
        ![
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          '+',
          '-',
          '=',
          'Home',
        ].includes(event.key)
      )
        return;
      event.preventDefault();
      if (event.key === 'ArrowLeft') this.state.yaw += 0.12;
      if (event.key === 'ArrowRight') this.state.yaw -= 0.12;
      if (event.key === 'ArrowUp')
        this.state.pitch = clamp(
          this.state.pitch - 0.12,
          -Math.PI / 2,
          Math.PI / 2,
        );
      if (event.key === 'ArrowDown')
        this.state.pitch = clamp(
          this.state.pitch + 0.12,
          -Math.PI / 2,
          Math.PI / 2,
        );
      if (event.key === '+' || event.key === '=')
        this.state.zoom = clamp(this.state.zoom + 0.1, MIN_ZOOM, MAX_ZOOM);
      if (event.key === '-')
        this.state.zoom = clamp(
          this.state.zoom - 0.1,
          Math.min(MIN_ZOOM, this.state.zoom),
          MAX_ZOOM,
        );
      if (event.key === 'Home') {
        this.state.yaw = Math.PI / 4;
        this.state.pitch = 0.57;
        this.state.zoom = 1;
      }
      this.state.yaw %= 2 * Math.PI;
      onViewChange(event.key.startsWith('Arrow') ? 'rotate' : 'zoom');
    });
  }
  private get projectionScale() {
    return Math.min(this.width * 0.58, this.height * this.heightScale);
  }
  private projector(zoom = this.state.zoom): Project {
    const cy = Math.cos(this.state.yaw),
      sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch),
      sp = Math.sin(this.state.pitch);
    const scale = this.projectionScale * zoom;
    const centerX = this.width / 2;
    const centerY = this.height / 2;
    return ([x, y, z], point = { x: 0, y: 0, z: 0, index: 0 }) => {
      const horizontal = x * cy - z * sy;
      const depth = x * sy + z * cy;
      point.x = centerX + horizontal * scale;
      point.y = centerY - (y * cp - depth * sp) * scale - 4;
      point.z = y * sp + depth * cp;
      return point;
    };
  }
  private get unitRadius() {
    return (
      Math.max(2.2, (this.projectionScale / (this.state.density - 1)) * 0.19) *
      this.state.pointSize
    );
  }
  /** Zoom bound for this camera orientation. A paired view takes the smaller bound once for both panels. */
  fitZoom(data: VolumeData) {
    if (!this.width || !this.height) return MAX_ZOOM;
    const project = this.projector(1);
    let maxX = 0,
      maxY = 0;
    const include = (point: Vec3) => {
      const p = project(point);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      maxX = Math.max(maxX, Math.abs(p.x - this.width / 2));
      maxY = Math.max(maxY, Math.abs(p.y - (this.height / 2 - 4)));
    };
    const includeVisible = (point: Vec3, i: number) => {
      if (data.visible?.[i] !== false) include(point);
    };
    data.positions.forEach(includeVisible);
    data.lines?.forEach((line) => line.points.forEach(include));
    if (this.state.vectors) data.origins?.forEach(includeVisible);
    if (this.state.axes && data.cube) cubeCorners.forEach(include);
    if (this.state.axes && data.guides) {
      include(data.guides.origin);
      data.guides.ends.forEach(include);
    }
    const pad = 8 + (data.radius ?? 0);
    return Math.min(
      (this.width / 2 - pad) / (maxX + this.unitRadius),
      (this.height / 2 - 4 - pad) / (maxY + this.unitRadius),
    );
  }
  draw(
    data: VolumeData,
    selected: number | null,
    pinned: number | null = null,
  ) {
    if (!this.width || !this.height) return;
    if (data.guides || !data.axes) {
      let description = '坐标过渡示意，当前没有数值轴';
      if (data.guides)
        description = this.state.axes
          ? `坐标参考：原点 ${data.guides.originLabel}；${data.guides.labels.join('；')}`
          : '坐标参考已隐藏';
      if (this.canvas.getAttribute('aria-description') !== description)
        this.canvas.setAttribute('aria-description', description);
    }
    const ctx = this.context;
    const project = this.projector();
    const line = (start: Vec3, end: Vec3, color: string) => {
      const p = project(start);
      const q = project(end);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    // Resize and repaint atomically: changing the bitmap size clears it immediately.
    // Doing this in ResizeObserver would expose an empty frame before the next RAF.
    const ratio = this.observer ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const width = Math.round(this.width * ratio),
      height = Math.round(this.height * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#161616';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.lineWidth = 1;
    // Both views share camera and plot units; model-specific axis scaling is explicit in the inspector.
    if (data.axes) {
      for (let n = 0; n <= 8; n++) {
        line(
          [n / 8 - 0.5, -0.62, -0.5],
          [n / 8 - 0.5, -0.62, 0.5],
          '#ffffff07',
        );
        line(
          [-0.5, -0.62, n / 8 - 0.5],
          [0.5, -0.62, n / 8 - 0.5],
          '#ffffff07',
        );
      }
    }
    const axisLabels: { point: Vec3; text: string; color: string }[] = [];
    const axes = data.axes;
    if (this.state.axes && axes) {
      if (data.cube) {
        const edges = [
          [0, 1],
          [0, 2],
          [0, 3],
          [1, 4],
          [1, 5],
          [2, 4],
          [2, 6],
          [3, 5],
          [3, 6],
          [4, 7],
          [5, 7],
          [6, 7],
        ];
        ctx.setLineDash([3, 5]);
        edges.forEach(([a, b]) =>
          line(cubeCorners[a], cubeCorners[b], '#ffffff18'),
        );
        ctx.setLineDash([]);
      }
      const origin: Vec3 =
        data.guides?.origin ?? (data.cube ? [-0.5, -0.5, -0.5] : [0, -0.55, 0]);
      const ends: Vec3[] =
        data.guides?.ends ??
        (data.cube
          ? [
              [0.66, -0.5, -0.5],
              [-0.5, 0.66, -0.5],
              [-0.5, -0.5, 0.66],
            ]
          : [
              [0.6, -0.55, 0],
              [0, 0.66, 0],
              [0, -0.55, 0.6],
            ]);
      ends.forEach((end, i) => {
        line(origin, end, ['#c96e6c80', '#7fb59080', '#7b94d080'][i]);
        axisLabels.push({
          point: end,
          text: data.guides?.labels[i] ?? axes[i],
          color: ['#d99191', '#9bc7a7', '#99ade1'][i],
        });
      });
      if (data.guides) {
        axisLabels.push({
          point: origin,
          text: data.guides.originLabel,
          color: '#a3a3a3',
        });
      }
    }
    if (this.state.vectors && data.origins) {
      ctx.lineWidth = 0.6;
      data.origins.forEach((point, i) => {
        if (data.visible?.[i] !== false)
          line(point, data.positions[i], '#b9a5fa35');
      });
    }
    const lines = data.lines ?? [];
    if (data.linesBehind)
      this.drawLines(
        lines.filter((l) => !l.front),
        project,
      );
    // Refill in lattice order before the stable sort, including after a mask
    // change. Equal-depth points then keep their drawing and picking order.
    let count = 0;
    data.positions.forEach((point, index) => {
      if (data.visible?.[index] === false) return;
      const projected = project(point, this.points[count]);
      projected.index = index;
      this.points[count++] = projected;
    });
    this.points.length = count;
    this.points.sort((a, b) => a.z - b.z);
    const radius =
      data.radius ?? Math.max(1, this.unitRadius * this.state.zoom);
    this.radius = radius;
    if (this.colors !== data.colors || this.flat !== this.state.flatColors) {
      this.colors = data.colors;
      this.flat = this.state.flatColors;
      this.styles = [];
      if (this.sprites.size > 6000) this.sprites.clear();
    }
    for (const p of this.points) {
      // Index by the original sample, not its position in the sorted view.
      const style = (this.styles[p.index] ??= this.flat
        ? cssColor(data.colors[p.index])
        : this.sprite(data.colors[p.index]));
      if (typeof style === 'string') {
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.drawImage(style, p.x - radius, p.y - radius, radius * 2, radius * 2);
    }
    this.drawLines(
      data.linesBehind ? lines.filter((l) => l.front) : lines,
      project,
    );
    for (const [index, tag] of [
      [pinned, 'A'],
      [selected, pinned === null ? '' : 'B'],
    ] as const) {
      if (index === null) continue;
      const point = this.points.find((p) => p.index === index);
      if (!point) continue;
      // A square and a circle remain distinguishable even on coincident samples.
      const x = Math.round(point.x * ratio) / ratio;
      const y = Math.round(point.y * ratio) / ratio;
      const r = Math.round((radius + 4) * ratio) / ratio;
      ctx.beginPath();
      if (tag === 'A') ctx.rect(x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4);
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#161616c0';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = '#f3edff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (tag) {
        const left = clamp(
          x + (tag === 'A' ? -r - 18 : r + 4),
          0,
          this.width - 14,
        );
        const top = clamp(y - 8, 0, this.height - 16);
        if (x < -r || x > this.width + r || y < -r || y > this.height + r)
          continue;
        ctx.fillStyle = '#161616';
        ctx.fillRect(left, top, 14, 16);
        ctx.fillStyle = '#efefef';
        ctx.font = '600 12px ui-monospace, monospace';
        ctx.fillText(tag, left + 3, top + 12);
      }
    }
    // Numeric endpoints often coincide with sampled black, white or primaries.
    // Draw labels last with a backing so points cannot hide the actual scale.
    ctx.font = '12px ui-monospace, monospace';
    for (const label of axisLabels) {
      const point = project(label.point);
      if (
        point.x < 0 ||
        point.x > this.width ||
        point.y < 0 ||
        point.y > this.height
      )
        continue;
      // Snap annotation backing to device pixels; keep the plotted data unrounded.
      const textWidth = Math.ceil(ctx.measureText(label.text).width);
      const x = clamp(
        Math.round((point.x + 6) * ratio) / ratio,
        2,
        this.width - textWidth - 2,
      );
      const y = clamp(
        Math.round((point.y - 6) * ratio) / ratio,
        12,
        this.height - 3,
      );
      ctx.fillStyle = '#161616';
      ctx.fillRect(x - 2, y - 11, textWidth + 4, 14);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, x, y);
    }
    if (this.canvas.dataset.points !== String(count))
      this.canvas.dataset.points = String(count);
    const camera = `${this.state.yaw.toFixed(3)},${this.state.pitch.toFixed(3)},${this.state.zoom.toFixed(3)}`;
    if (this.canvas.dataset.camera !== camera)
      this.canvas.dataset.camera = camera;
  }
  private sprite(rgb: Vec3) {
    const channels = displayChannels(rgb);
    const key = channels.join(',');
    const cached = this.sprites.get(key);
    if (cached) return cached;
    const sprite = document.createElement('canvas');
    sprite.width = 32;
    sprite.height = 32;
    const sphere = sprite.getContext('2d', canvasSettings)!;
    const gradient = sphere.createRadialGradient(11, 9, 1, 16, 16, 15);
    gradient.addColorStop(
      0,
      channelsCss(channels.map((v) => Math.round(v + (255 - v) * 0.27))),
    );
    gradient.addColorStop(0.4, channelsCss(channels));
    gradient.addColorStop(
      1,
      channelsCss(channels.map((v) => Math.round(v * 0.38 + 3))),
    );
    sphere.fillStyle = gradient;
    sphere.beginPath();
    sphere.arc(16, 16, 15, 0, Math.PI * 2);
    sphere.fill();
    sphere.strokeStyle = '#ffffff22';
    sphere.lineWidth = 0.7;
    sphere.stroke();
    this.sprites.set(key, sprite);
    return sprite;
  }
  private drawLines(lines: NonNullable<VolumeData['lines']>, project: Project) {
    const ctx = this.context;
    for (const line of lines) {
      if (line.points.length < 2) continue;
      const projected = line.points.map((point) => project(point));
      ctx.lineWidth = line.width;
      ctx.lineJoin = 'round';
      if (line.segmentColors) {
        for (let i = 0; i + 1 < projected.length; i++) {
          ctx.strokeStyle = line.segmentColors[i] ?? line.color;
          ctx.beginPath();
          ctx.moveTo(projected[i].x, projected[i].y);
          ctx.lineTo(projected[i + 1].x, projected[i + 1].y);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = line.color;
        ctx.beginPath();
        projected.forEach((p, i) =>
          i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
        );
        if (line.closed) ctx.closePath();
        ctx.stroke();
      }
      if (line.dots) {
        projected.forEach((p, i) => {
          const rgb = line.dots![i];
          if (!rgb) return;
          ctx.fillStyle = cssColor(rgb);
          ctx.beginPath();
          ctx.arc(p.x, p.y, line.dotRadius ?? 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = line.color;
          ctx.lineWidth = 1;
          ctx.stroke();
        });
      }
    }
  }
  destroy() {
    this.observer?.disconnect();
    this.unbindPointer?.();
  }
}
