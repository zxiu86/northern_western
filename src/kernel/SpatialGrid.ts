/**
 * SpatialGrid (Kernel)
 * ---------------------------------------------------------------------------
 * Lightweight 2D XZ uniform spatial hash grid for fast O(1) element lookup
 * and camera-proximity / frustum culling without scanning every entity.
 *
 * ARCHITECTURAL INVARIANT:
 * - Zero Three.js imports. Pure coordinate math.
 */
export class SpatialGrid {
  private readonly cells = new Map<number, Set<string>>();
  private readonly elementCells = new Map<string, number[]>();
  private readonly queryVisited = new Set<string>();

  constructor(public readonly cellSize = 140) {}

  private cellCoord(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  public insert(id: string, x: number, z: number, radius = 0): void {
    this.remove(id);

    const r = Math.max(0, radius);
    const minCx = this.cellCoord(x - r);
    const maxCx = this.cellCoord(x + r);
    const minCz = this.cellCoord(z - r);
    const maxCz = this.cellCoord(z + r);

    const keys: number[] = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = this.key(cx, cz);
        let bucket = this.cells.get(k);
        if (!bucket) {
          bucket = new Set<string>();
          this.cells.set(k, bucket);
        }
        bucket.add(id);
        keys.push(k);
      }
    }
    this.elementCells.set(id, keys);
  }

  public remove(id: string): void {
    const keys = this.elementCells.get(id);
    if (!keys) return;

    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const bucket = this.cells.get(k);
      if (bucket) {
        bucket.delete(id);
        if (bucket.size === 0) {
          this.cells.delete(k);
        }
      }
    }
    this.elementCells.delete(id);
  }

  public clear(): void {
    this.cells.clear();
    this.elementCells.clear();
  }

  public size(): number {
    return this.elementCells.size;
  }

  /**
   * Populates `out` with unique element IDs intersecting the XZ radius square.
   * Reuses internal Set and caller's array to avoid per-frame allocations.
   */
  public queryRadius(x: number, z: number, radius: number, out: string[]): string[] {
    out.length = 0;
    this.queryVisited.clear();

    const r = Math.max(0, radius);
    const minCx = this.cellCoord(x - r);
    const maxCx = this.cellCoord(x + r);
    const minCz = this.cellCoord(z - r);
    const maxCz = this.cellCoord(z + r);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(this.key(cx, cz));
        if (!bucket) continue;
        for (const id of bucket) {
          if (!this.queryVisited.has(id)) {
            this.queryVisited.add(id);
            out.push(id);
          }
        }
      }
    }

    return out;
  }
}
