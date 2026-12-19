// The clock starts after the opening move. Background and study time are paused.
class GameClock {
  constructor(control, saved, plies = 0) {
    const [base, bonus] = control.split('+').map(Number);
    this.enabled = base > 0;
    this.increment = bonus * 1000 || 0;
    this.initial = { w: base * 1000 || 0, b: base * 1000 || 0 };
    const valid = (t) => t && [t.w, t.b].every((v) => Number.isFinite(v) && v >= 0);
    this.remaining = { ...(valid(saved?.remaining) ? saved.remaining : this.initial) };
    this.snapshots = Array.from({ length: plies + 1 }, (_, i) => {
      const t = saved?.snapshots?.[i];
      return { ...(valid(t) ? t : this.initial) };
    });
    this.since = null;
  }
  start(now = performance.now()) {
    if (this.enabled && this.since === null) this.since = now;
  }
  settle(side, now = performance.now()) {
    if (!this.enabled || this.since === null) return false;
    this.remaining[side] = Math.max(0, this.remaining[side] - Math.max(0, now - this.since));
    this.since = now;
    return this.remaining[side] === 0;
  }
  pause() {
    this.since = null;
  }
  moved(side) {
    if (this.enabled) this.remaining[side] += this.increment;
    this.snapshots.push({ ...this.remaining });
  }
  rollback() {
    this.pause();
    const previous = { ...this.remaining };
    this.snapshots.pop();
    this.remaining = { ...this.snapshots.at(-1) };
    return previous;
  }
  replay(snapshot) {
    this.remaining = { ...snapshot };
    this.snapshots.push(snapshot);
  }
  serialize() {
    return { remaining: this.remaining, snapshots: this.snapshots };
  }
  display(side) {
    const seconds = Math.ceil(this.remaining[side] / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
}
