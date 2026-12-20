import type {MarkerGroup} from './globe-clusters';
import type {Style} from './globe-style';

type Offset = {dx: number; dy: number};
type Slot = Offset & {goal: Offset; from: Offset; start: number};
type Point = {x: number; y: number};
const candidates = Array.from({length: 89}, (_, i) => ({
  x: Math.cos(i * 2.4) * Math.sqrt(i),
  y: Math.sin(i * 2.4) * Math.sqrt(i),
}));

// Scope all placement history to one globe. Only label offsets are smoothed;
// the geographic anchor always follows the camera on the very same frame.
export class GlobePlacement {
  private slots = new Map<string, Slot>();
  private layout = '';
  private previousTime = 0;
  animating = false;

  clear() {
    this.slots.clear();
    this.animating = false;
  }

  has(id: string) {
    return this.slots.has(id);
  }

  arrange(groups: MarkerGroup[], w: number, h: number, style: Style, level: number,
          moving: boolean, now: number, reduced: boolean) {
    const kind = style.kind, size = style.size / 100;
    const photo = kind === 'photo', compact = w < 560;
    const gapX = (kind === 'label' ? 102 : photo ? 74 : kind === 'live' || kind === 'weather' ? 68 : 50) * size;
    const gapY = (photo ? 87 : kind === 'bar' ? 80 : kind === 'orbit' ? 62 : 48) * size;
    // Scale user density with the available area. Let more posts through on zoom.
    const density = Math.round(style.density * (compact ? .56 : 1) * (photo ? .8 : 1));
    const cap = Math.min(style.density, Math.max(5, density + level * 2), Math.max(5, Math.round(w * h / 12800)));
    const layout = [kind, level, compact, style.size, style.elevation].join('/');
    if (layout !== this.layout) this.clear();
    this.layout = layout;

    const previous = this.slots;
    const next = new Map<string, Slot>();
    const occupied: Point[] = [];
    this.animating = false;
    const dt = Math.max(0, Math.min(60, now - this.previousTime));
    this.previousTime = now;
    const inBounds = (x: number, y: number) =>
      x >= gapX / 2 && x <= w - gapX / 2 && y >= (kind === 'bar' ? 92 : gapY * .6) && y <= h - gapY * .6 &&
      !(y < 72 && x > w - 188) && !(x > w - 65 && y < 205);
    const fits = (x: number, y: number, clearance: number) => inBounds(x, y) &&
      occupied.every(p => Math.abs(p.x - x) >= gapX * clearance || Math.abs(p.y - y) >= gapY * clearance);

    // Stable sort: keep visible posts ahead of incoming ones, preserving their
    // relative priority even as new groups come over the horizon.
    const order = new Map([...previous.keys()].map((id, index) => [id, index]));
    groups.sort((a, b) => (order.get(a.id) ?? cap + previous.size) - (order.get(b.id) ?? cap + previous.size) ||
      b.items.length - a.items.length);
    for (const m of groups) {
      if (next.size >= cap) break;
      const old = previous.get(m.id);
      const ay = m.y - style.elevation;
      let goal: Offset | undefined;
      if (old) {
        const x = m.x + old.goal.dx, y = m.y + old.goal.dy;
        // Smaller exclusion zone to keep a slot, larger one to return home.
        if (fits(x, y, .88)) {
          goal = old.goal;
          if (!moving && (goal.dx || goal.dy) && fits(m.x, ay, 1.14)) goal = {dx: 0, dy: 0};
        }
      }
      if (!goal) {
        let best = Infinity;
        for (const v of candidates) {
          const dx = v.x * 13 * size, dy = v.y * 13 * size;
          const cost = old ? Math.hypot(dx - old.dx, dy - old.dy) + .22 * Math.hypot(dx, dy) : Math.hypot(dx, dy);
          if (cost >= best || !fits(m.x + dx, ay + dy, 1)) continue;
          best = cost;
          goal = {dx, dy};
          if (!old) break;
        }
      }
      if (!goal) continue;
      occupied.push({x: m.x + goal.dx, y: ay + goal.dy});
      const slot = old ?? {...goal, goal, from: goal, start: now};
      if (slot.goal.dx !== goal.dx || slot.goal.dy !== goal.dy) {
        slot.start = now;
        slot.from = {dx: slot.dx, dy: slot.dy};
        slot.goal = goal;
      }
      if (slot.dx !== goal.dx || slot.dy !== goal.dy) {
        const t = reduced ? 1 : Math.min(1, (now - slot.start) / 350);
        const ease = t * t * (3 - 2 * t);
        const dx = slot.from.dx + (goal.dx - slot.from.dx) * ease - slot.dx;
        const dy = slot.from.dy + (goal.dy - slot.from.dy) * ease - slot.dy;
        const step = reduced ? 1 : Math.min(1, Math.min(12, dt * .55) / Math.max(.001, Math.hypot(dx, dy)));
        slot.dx += dx * step;
        slot.dy += dy * step;
        if (Math.hypot(goal.dx - slot.dx, goal.dy - slot.dy) < .05) {
          slot.dx = goal.dx;
          slot.dy = goal.dy;
        } else this.animating = true;
      }
      next.set(m.id, slot);
    }
    this.slots = next;
    return next;
  }
}

