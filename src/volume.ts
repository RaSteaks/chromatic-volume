import { bindCanvasPointer } from './canvas-input';
import {
  canvasSettings,
  channelsCss,
  cssColor,
  displayChannels,
  displayGamut,
} from './display';
import { clamp, MAX_ZOOM, MIN_ZOOM, type LabState, type Vec3 } from './model';
import type { plotGuides } from './targets';

export interface VolumeData {
  guides?: ReturnType<typeof plotGuides>;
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
  /** Annotations are painted above the depth-sorted lattice. Hit test in
   * the same order, including when A and B share a projected position. */
  private markers: {
    index: number;
    x: number;
    y: number;
    radius: number;
    key?: DOMRect;
  }[] = [];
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
        for (let i = this.markers.length - 1; i >= 0; i--) {
          const marker = this.markers[i];
          const key = marker.key;
          if (
            (key &&
              x >= key.left &&
              x <= key.right &&
              y >= key.top &&
              y <= key.bottom) ||
            Math.hypot(marker.x - x, marker.y - y) <= marker.radius
          ) {
            onPick(marker.index);
            return;
          }
        }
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
    const axisLabels: { point: Projected; text: string; color: string }[] = [];
    const axes = data.axes;
    if (this.state.axes && axes) {
      if (data.guides) this.drawBase(project, data.guides, data.cube);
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
          line(cubeCorners[a], cubeCorners[b], '#ffffff36'),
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
      const rgb = axes.join('') === 'RGB';
      const base = project(origin);
      ends.forEach((end, i) => {
        const point = project(end);
        // Head-on and overhead projections can put an endpoint exactly on
        // the origin. Keep the full numeric axis in the canvas description.
        if (Math.hypot(point.x - base.x, point.y - base.y) < 1) return;
        line(
          origin,
          end,
          rgb ? ['#de8585a0', '#89cc9ca0', '#819edca0'][i] : '#ffffff70',
        );
        axisLabels.push({
          point,
          text: data.guides?.labels[i] ?? axes[i],
          color: rgb ? ['#f2a3a3', '#a7dab3', '#b1c7fc'][i] : '#e2e2e2',
        });
      });
      if (data.guides) {
        axisLabels.push({
          point: base,
          text: data.guides.originLabel,
          color: '#a3a3a3',
        });
      }
    }
    if (this.state.vectors && data.origins) {
      ctx.lineWidth = 0.6;
      data.origins.forEach((point, i) => {
        if (data.visible?.[i] !== false)
          line(point, data.positions[i], '#95d2fa36');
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
    const occupied: DOMRect[] = [];
    this.markers.length = 0;
    const annotations = [];
    for (const [index, tag] of [
      [pinned, 'A'],
      [selected, pinned === null ? '' : 'B'],
    ] as const) {
      if (index === null) continue;
      const order = this.points.findIndex((p) => p.index === index);
      if (order < 0) continue;
      const point = this.points[order];
      // A square and a circle remain distinguishable even on coincident samples.
      const x = Math.round(point.x * ratio) / ratio;
      const y = Math.round(point.y * ratio) / ratio;
      const r = Math.round((radius + 4) * ratio) / ratio;
      if (x < -r || x > this.width + r || y < -r || y > this.height + r)
        continue;
      // The nearest visible dot at this projection need not be the
      // inspected sample. Keep its true 3-D coordinates and depth order.
      let covered = false;
      for (let j = order + 1; j < count; j++) {
        const front = this.points[j];
        if ((front.x - x) ** 2 + (front.y - y) ** 2 <= (radius + 0.5) ** 2) {
          covered = true;
          break;
        }
      }
      annotations.push({ index, tag, x, y, r, covered });
      occupied.push(new DOMRect(x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4));
    }
    for (const { index, tag, x, y, r, covered } of annotations) {
      if (this.state.axes && data.guides) {
        // A plumb line is meaningful only at a defined coordinate endpoint.
        const [px, , pz] = data.positions[index];
        const foot = project([px, data.guides.origin[1], pz]);
        const length = Math.hypot(foot.x - x, foot.y - y);
        if (length > r + 5) {
          ctx.save();
          ctx.lineWidth = 1;
          ctx.strokeStyle = '#ffffffb0';
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(
            x + ((foot.x - x) * r) / length,
            y + ((foot.y - y) * r) / length,
          );
          ctx.lineTo(foot.x, foot.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.ellipse(
            foot.x,
            foot.y,
            4,
            4 * Math.abs(Math.sin(this.state.pitch)),
            0,
            0,
            2 * Math.PI,
          );
          ctx.stroke();
          ctx.restore();
        }
      }
      if (tag || covered) {
        const marker: (typeof this.markers)[number] = {
          index,
          x,
          y,
          radius: Math.max(2, radius),
        };
        this.markers.push(marker);
        const channels = displayChannels(data.colors[index]);
        marker.key = this.sampleKey(
          x,
          y,
          r,
          tag,
          index,
          channels,
          covered,
          occupied,
        );
        // An opaque, unshaded centre identifies the selected point even
        // through the foreground. The surrounding glyph denotes an overlay.
        ctx.fillStyle = channelsCss(channels);
        ctx.beginPath();
        ctx.arc(x, y, marker.radius, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.beginPath();
      if (tag === 'A') ctx.rect(x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4);
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#161616c0';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    // Numeric endpoints often coincide with sampled black, white or primaries.
    // Draw labels last with a backing so points cannot hide the actual scale.
    ctx.font = '12px ui-monospace, monospace';
    for (const label of axisLabels) {
      const point = label.point;
      if (
        point.x < 0 ||
        point.x > this.width ||
        point.y < 0 ||
        point.y > this.height
      )
        continue;
      // Place the backing near its endpoint without painting over a picked
      // point, an A/B marker or another axis value. Never move the samples.
      const textWidth = Math.ceil(ctx.measureText(label.text).width);
      for (const [dx, dy] of [
        [6, -6],
        [-textWidth - 6, -6],
        [6, 17],
        [-textWidth - 6, 17],
        [0, -radius - 11],
        [0, radius + 20],
      ]) {
        const x = clamp(
          Math.round((point.x + dx) * ratio) / ratio,
          2,
          this.width - textWidth - 2,
        );
        const y = clamp(
          Math.round((point.y + dy) * ratio) / ratio,
          12,
          this.height - 3,
        );
        const box = new DOMRect(x - 2, y - 11, textWidth + 4, 14);
        if (
          occupied.some(
            (other) =>
              box.left < other.right &&
              box.right > other.left &&
              box.top < other.bottom &&
              box.bottom > other.top,
          )
        )
          continue;
        occupied.push(box);
        ctx.fillStyle = '#161616';
        ctx.fillRect(box.x, box.y, box.width, box.height);
        ctx.fillStyle = label.color;
        ctx.fillText(label.text, x, y);
        break;
      }
    }
    if (this.canvas.dataset.points !== String(count))
      this.canvas.dataset.points = String(count);
    const camera = `${this.state.yaw.toFixed(3)},${this.state.pitch.toFixed(3)},${this.state.zoom.toFixed(3)}`;
    if (this.canvas.dataset.camera !== camera)
      this.canvas.dataset.camera = camera;
  }
  /** Put the numbered key in the least crowded nearby slot. The key
   * is still a separate target when two projections completely coincide. */
  private sampleKey(
    x: number,
    y: number,
    r: number,
    tag: string,
    index: number,
    channels: number[],
    covered: boolean,
    occupied: DOMRect[],
  ) {
    const ctx = this.context;
    const fontSize = this.width >= 550 ? 15 : 12;
    ctx.save();
    ctx.font = `600 ${fontSize}px ui-monospace, monospace`;
    // With extreme HDR extrapolations the shared fit can shrink a whole
    // unit cube below one swatch width. Keep the colour at the projection
    // and use neutral RGB codes in the key so it cannot look like a second cloud.
    const chip = this.projectionScale * this.state.zoom >= fontSize;
    const id = (tag ? tag + ' ' : '') + '#' + (index + 1);
    const text = chip ? id : id + '  ' + channels.join('/');
    const indent = chip ? fontSize + 10 : 6;
    const w = Math.ceil(ctx.measureText(text).width) + indent + 6;
    const h = fontSize + 10;
    const side = x < this.width / 2 ? -1 : 1;
    const vertical = y < this.height / 2 ? -1 : 1;
    let key: DOMRect | undefined;
    let best = Infinity;
    for (const dy of [vertical, 0, -vertical]) {
      for (const dx of [side, -side]) {
        const gap = r + Math.min(30, this.width * 0.065);
        const box = new DOMRect(
          clamp(
            Math.round(x + dx * gap - (dx < 0 ? w : 0)),
            3,
            this.width - w - 3,
          ),
          clamp(Math.round(y + dy * (r + h) - h / 2), 3, this.height - h - 3),
          w,
          h,
        );
        if (
          occupied.some(
            (other) =>
              box.left < other.right + 3 &&
              box.right > other.left - 3 &&
              box.top < other.bottom + 3 &&
              box.bottom > other.top - 3,
          )
        )
          continue;
        let hits = 0;
        for (const p of this.points)
          if (
            p.x > box.left - this.radius &&
            p.x < box.right + this.radius &&
            p.y > box.top - this.radius &&
            p.y < box.bottom + this.radius
          )
            hits++;
        if (hits < best) {
          best = hits;
          key = box;
        }
        if (!best) break;
      }
      if (!best) break;
    }
    if (key) {
      occupied.push(key);
      const endX = clamp(x, key.left, key.right);
      const endY = key.y + h / 2;
      const length = Math.hypot(endX - x, endY - y);
      ctx.beginPath();
      ctx.moveTo(x + ((endX - x) * r) / length, y + ((endY - y) * r) / length);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = '#161616';
      ctx.lineWidth = 3;
      ctx.stroke();
      if (covered) ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#f3f3f3';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#161616';
      ctx.fillRect(key.x, key.y, w, h);
      ctx.strokeStyle = '#727272';
      ctx.strokeRect(key.x + 0.5, key.y + 0.5, w - 1, h - 1);
      if (chip) {
        ctx.fillStyle = channelsCss(channels);
        ctx.fillRect(key.x + 5, key.y + 5, fontSize, fontSize);
        ctx.strokeStyle = '#ffffff80';
        ctx.strokeRect(key.x + 5.5, key.y + 5.5, fontSize - 1, fontSize - 1);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f3f3f3';
      ctx.fillText(text, key.x + indent, endY);
    }
    ctx.restore();
    return key;
  }
  /** Reference grid through the actual plotted origin. Cartesian grids
   * divide the positive axis in quarters. Cylindrical models use equal
   * radius steps, and HSL/HSV hexagons keep their six true vertices. */
  private drawBase(
    project: Project,
    guides: NonNullable<VolumeData['guides']>,
    cube: boolean,
  ) {
    const ctx = this.context;
    const [x, y, z] = guides.origin;
    const dx = guides.ends[0][0] - x;
    const dz = guides.ends[2][2] - z;
    const segment = (a: Vec3, b: Vec3) => {
      const p = project(a);
      const q = project(b);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    };
    ctx.beginPath();
    if (guides.grid === 'cartesian') {
      const min = cube ? 0 : -1;
      for (let v = min; v <= 1; v += 0.25) {
        segment([x + v * dx, y, z + min * dz], [x + v * dx, y, z + dz]);
        segment([x + min * dx, y, z + v * dz], [x + dx, y, z + v * dz]);
      }
    } else {
      const sides = guides.grid === 'hexagon' ? 6 : 72;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * 2 * Math.PI;
        const b = ((i + 1) / sides) * 2 * Math.PI;
        const point = (radius: number, angle: number): Vec3 => [
          x + radius * Math.cos(angle),
          y,
          z + radius * Math.sin(angle),
        ];
        if (i % (sides / 6) === 0) segment(guides.origin, point(dx, a));
        for (let n = 1; n <= 4; n++)
          segment(point((n * dx) / 4, a), point((n * dx) / 4, b));
      }
    }
    ctx.strokeStyle = '#ffffff21';
    ctx.stroke();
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
