// The clock starts after the opening move. Background and study time are paused.
class GameClock {
  // Keep the existing seconds+increment save format, with millisecond precision.
  static control(base, increment) {
    const ms = [base, increment].map((sec) => Math.round(sec * 1000));
    if (!ms.every((n) => Number.isSafeInteger(n) && n >= 0) || !ms.some(Boolean)) return 'none';
    return ms[0] / 1000 + '+' + ms[1] / 1000;
  }
  static format(seconds) {
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round((seconds % 60) * 1000) / 1000;
    return minutes + ':' + (rest < 10 ? '0' : '') + rest;
  }
  constructor(control, saved, plies = 0) {
    this.control =
      typeof control === 'string' && /^\d+(?:\.\d{1,3})?\+\d+(?:\.\d{1,3})?$/.test(control)
        ? GameClock.control(...control.split('+').map(Number))
        : 'none';
    this.enabled = this.control !== 'none';
    const [base, bonus] = this.enabled ? this.control.split('+').map(Number) : [0, 0];
    this.base = Math.round(base * 1000);
    this.increment = Math.round(bonus * 1000);
    // In a 0+N game each player starts with one increment for the first turn.
    const initial = this.base || this.increment;
    this.initial = { w: initial, b: initial };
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
    if (this.base || this.snapshots.length > 1) this.remaining[side] += this.increment;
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
    const ms = this.remaining[side];
    return GameClock.format(ms < 10000 ? Math.ceil(ms / 100) / 10 : Math.ceil(ms / 1000));
  }
}
