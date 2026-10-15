class BoundedRateMap extends Map {
  constructor(max = 10000) {
    super(); this.max = max;
    this.timer = setInterval(() => this.prune(), 60000); this.timer.unref();
  }
  prune(now = Date.now()) { for (const [key, value] of this) if (value.resetAt <= now) this.delete(key); }
  set(key, value) {
    if (this.size >= this.max && !this.has(key)) { this.prune(); if (this.size >= this.max) this.delete(this.keys().next().value); }
    return super.set(key, value);
  }
}
module.exports = { BoundedRateMap };
