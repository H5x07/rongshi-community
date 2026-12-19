type Item = { id: number; title: string; nodeCount: number; createdAt: Date; lastTouchedAt: Date };
export function fermentLayout(items: Item[], now: number) {
  const width = Math.max(900, 360 + Math.ceil(Math.sqrt(items.length)) * 220);
  let height = Math.max(430, 200 + Math.ceil(Math.sqrt(items.length)) * 160);
  const anchorHeight = height;
  const earliest = Math.min(now, ...items.map((i) => i.createdAt.getTime()));
  const span = Math.max(86400000, now - earliest);
  const maturity = (i: Item) => i.nodeCount * Math.exp(-(now - i.lastTouchedAt.getTime()) / (30 * 86400000));
  const max = Math.max(1, ...items.map(maturity));
  const placed: { id: number; x: number; y: number; r: number; anchorX: number; anchorY: number; bounds: { left: number; right: number; top: number; bottom: number } }[] = [];
  for (const i of [...items].sort((a, b) => a.id - b.id)) {
    const r = Math.min(40, Math.max(6, i.nodeCount / 2));
    const anchorX = 140 + (i.createdAt.getTime() - earliest) / span * (width - 280);
    const anchorY = anchorHeight - 140 - maturity(i) / max * (anchorHeight - 280);
    const half = Math.max(r, 100);
    let found = false;
    search: for (let ring = 0; ring <= 20; ring++) {
      for (let slot = 0; slot < Math.max(1, ring * 12); slot++) {
        const angle = slot * Math.PI * 2 / Math.max(1, ring * 12);
        const x = Math.round(anchorX + Math.cos(angle) * ring * 32), y = Math.round(anchorY + Math.sin(angle) * ring * 32);
        const bounds = { left: x - half, right: x + half, top: y - r, bottom: y + r + 24 };
        if (bounds.left < 75 || bounds.right > width - 20 || bounds.top < 40 || bounds.bottom > height - 90) continue;
        if (placed.some((p) => bounds.left < p.bounds.right + 12 && bounds.right + 12 > p.bounds.left && bounds.top < p.bounds.bottom + 12 && bounds.bottom + 12 > p.bounds.top)) continue;
        placed.push({ id: i.id, x, y, r, anchorX, anchorY, bounds }); found = true; break search;
      }
    }
    if (!found) {
      // A fresh row below every occupied rectangle always fits after expansion.
      // Unlike a fixed-canvas ring search this terminates even at high density.
      const x = Math.round(Math.max(75 + half, Math.min(width - 20 - half, anchorX)));
      const top = Math.max(40, ...placed.map((p) => p.bounds.bottom + 12));
      const y = top + r;
      const bounds = { left: x - half, right: x + half, top, bottom: y + r + 24 };
      height = Math.max(height, bounds.bottom + 90);
      placed.push({ id: i.id, x, y, r, anchorX, anchorY, bounds });
    }
  }
  return { width, height, earliest, placed };
}
