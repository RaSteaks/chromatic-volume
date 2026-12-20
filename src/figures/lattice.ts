import { mixChannels, type Vec3 } from '../model';

export interface LatticeKeyframe {
  name: string;
  /** Button text for this state. */
  short: string;
  /** Readout text for a position at this state; three decimals otherwise. */
  format?: (position: Vec3) => string[];
  axes: [string, string, string];
  position: (u: Vec3) => Vec3;
  color: (u: Vec3) => Vec3;
}

/** Sample endpoints once; intermediate frames are geometric morphs, not model parameters. */
export function createLattice(keyframes: LatticeKeyframe[], nodes: Vec3[]) {
  const frames = keyframes.map((frame) => {
    const positions = nodes.map(frame.position);
    return {
      label: frame.name,
      axes: frame.axes,
      positions,
      // In a tone-map output the display codes are also the coordinates.
      colors:
        frame.color === frame.position ? positions : nodes.map(frame.color),
    };
  });
  return (t: number) => {
    // Endpoints are shared, read-only grids. Returning them directly also
    // avoids rounding small output channels via a + (b - a) at t = 1.
    if (Number.isInteger(t)) return frames[t];
    const k = Math.floor(t);
    const local = t - k;
    const s = local * local * (3 - 2 * local);
    const a = frames[k],
      b = frames[k + 1];
    return {
      // Keep physical coordinates here; centering belongs only to the renderer.
      positions: a.positions.map((p, i) => mixChannels(p, b.positions[i], s)),
      colors: a.colors.map((c, i) => mixChannels(c, b.colors[i], s)),
      label: `过渡示意：${a.label} → ${b.label}`,
      axes: a.axes.map((axis, i) =>
        axis === b.axes[i] ? axis : `${['R', 'G', 'B'][i]}（过渡）`,
      ) as [string, string, string],
    };
  };
}
