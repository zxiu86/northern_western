import {
  BRIDGE_ZONES,
  BridgeZoneDefinition,
  Point2D,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  RoadTier,
  RoundaboutDef,
  getTerrainGroundHeight,
} from '../data/worldConfig';

export const ROAD_POINT_SPACING_METERS = 10;

export interface RoadPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Primary road identifier for this point */
  readonly roadId: string;
  /** All road identifiers passing through this point (length > 1 at intersections) */
  readonly roadIds: readonly string[];
  readonly tier: RoadTier | 'roundabout' | 'bridge';
  /** True when multiple roads meet/cross at this single shared point */
  readonly isIntersection: boolean;
  /** Backward-connected point IDs ("النقطة اللي وراها") */
  readonly prevIds: readonly string[];
  /** Forward-connected point IDs ("النقطة اللي كدامها") */
  readonly nextIds: readonly string[];
  /** All directly connected neighbor point IDs (prev + next across all joined roads) */
  readonly neighborIds: readonly string[];
}

interface RawPolyChain {
  roadId: string;
  subIndex: number;
  tier: RoadTier | 'roundabout' | 'bridge';
  closed: boolean;
  points: Point2D[];
  bridge?: BridgeZoneDefinition;
  exitRoundaboutId?: string;
  enterRoundaboutId?: string;
}

interface MutableNode {
  id: string;
  x: number;
  y: number;
  z: number;
  roadId: string;
  roadIds: string[];
  tier: RoadTier | 'roundabout' | 'bridge';
  prevSet: Set<string>;
  nextSet: Set<string>;
  neighborSet: Set<string>;
}

const ANCHOR_MERGE_RADIUS = 1.25;
const GRID_CELL_SIZE = 40;

function roundCoord(v: number): number {
  return Number(v.toFixed(2));
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function getTierYOffset(tier: RoadTier | 'roundabout' | 'bridge'): number {
  if (tier === 'roundabout') return 0.27;
  if (tier === 'highway') return 0.26;
  if (tier === 'arterial') return 0.24;
  if (tier === 'secondary') return 0.21;
  if (tier === 'local') return 0.17;
  return 0.24;
}

function getSurfaceElevationAt(
  x: number,
  z: number,
  tier: RoadTier | 'roundabout' | 'bridge',
  bridge?: BridgeZoneDefinition
): number {
  if (bridge) {
    // Level horizontal bridge deck matches MainCentralBridgeElement (y = deckElevation + 0.24)
    return Number((bridge.deckElevation + 0.24).toFixed(3));
  }

  return Number((getTerrainGroundHeight(x, z) + getTierYOffset(tier)).toFixed(3));
}

function trimEndpointToRoundaboutRing(
  hubPt: Point2D,
  otherPt: Point2D,
  rb: RoundaboutDef
): Point2D {
  const dx = otherPt.x - hubPt.x;
  const dz = otherPt.z - hubPt.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: roundCoord(rb.center.x + (dx / len) * rb.radius),
    z: roundCoord(rb.center.z + (dz / len) * rb.radius),
  };
}

function findRoundaboutAtPoint(pt: Point2D): RoundaboutDef | undefined {
  for (const rb of ROAD_ROUNDABOUTS) {
    if (dist2D(pt.x, pt.z, rb.center.x, rb.center.z) < 1.0) {
      return rb;
    }
  }
  return undefined;
}

function segmentIntersection2D(
  a0: Point2D,
  a1: Point2D,
  b0: Point2D,
  b1: Point2D
): { t: number; u: number; x: number; z: number } | null {
  const rdx = a1.x - a0.x;
  const rdz = a1.z - a0.z;
  const sdx = b1.x - b0.x;
  const sdz = b1.z - b0.z;
  const denom = rdx * sdz - rdz * sdx;
  if (Math.abs(denom) < 1e-6) return null;

  const qpx = b0.x - a0.x;
  const qpz = b0.z - a0.z;
  const t = (qpx * sdz - qpz * sdx) / denom;
  const u = (qpx * rdz - qpz * rdx) / denom;

  if (t > 0.002 && t < 0.998 && u > 0.002 && u < 0.998) {
    return {
      t,
      u,
      x: roundCoord(a0.x + t * rdx),
      z: roundCoord(a0.z + t * rdz),
    };
  }
  return null;
}

/**
 * Splits any crossing chains at exact interior intersections so intersecting streets
 * always share one unified intersection node.
 */
function splitCrossingChains(chains: RawPolyChain[]): RawPolyChain[] {
  const result = chains.map((c) => ({
    ...c,
    points: c.points.map((p) => ({ x: roundCoord(p.x), z: roundCoord(p.z) })),
  }));

  for (let pass = 0; pass < 4; pass++) {
    let splitOccurred = false;
    for (let i = 0; i < result.length; i++) {
      const ci = result[i];
      if (ci.closed || ci.tier === 'roundabout' || ci.tier === 'bridge') continue;
      for (let j = i + 1; j < result.length; j++) {
        const cj = result[j];
        if (cj.closed || cj.tier === 'roundabout' || cj.tier === 'bridge') continue;

        for (let si = 0; si < ci.points.length - 1; si++) {
          for (let sj = 0; sj < cj.points.length - 1; sj++) {
            const hit = segmentIntersection2D(
              ci.points[si],
              ci.points[si + 1],
              cj.points[sj],
              cj.points[sj + 1]
            );
            if (!hit) continue;
            const pt = { x: hit.x, z: hit.z };
            if (
              dist2D(pt.x, pt.z, ci.points[si].x, ci.points[si].z) > 0.5 &&
              dist2D(pt.x, pt.z, ci.points[si + 1].x, ci.points[si + 1].z) > 0.5
            ) {
              ci.points.splice(si + 1, 0, pt);
              splitOccurred = true;
            }
            if (
              dist2D(pt.x, pt.z, cj.points[sj].x, cj.points[sj].z) > 0.5 &&
              dist2D(pt.x, pt.z, cj.points[sj + 1].x, cj.points[sj + 1].z) > 0.5
            ) {
              cj.points.splice(sj + 1, 0, pt);
              splitOccurred = true;
            }
          }
        }
      }
    }
    if (!splitOccurred) break;
  }

  return result;
}

/**
 * Computes exact intermediate sample distances every ~10m along a segment of length L.
 * Guarantees every step stays cleanly near 10m with zero micro-segments.
 */
function sampleSegmentDistances(segLen: number): number[] {
  if (segLen <= ROAD_POINT_SPACING_METERS + 2.5) return [];
  const steps = Math.max(2, Math.round(segLen / ROAD_POINT_SPACING_METERS));
  const out: number[] = [];
  for (let k = 1; k < steps; k++) {
    out.push((k / steps) * segLen);
  }
  return out;
}

function getShortestRingArc(
  ringOrder: string[],
  fromNodeId: string,
  toNodeId: string
): string[] {
  const n = ringOrder.length;
  if (n === 0 || fromNodeId === toNodeId) return [];
  const startIdx = ringOrder.indexOf(fromNodeId);
  const endIdx = ringOrder.indexOf(toNodeId);
  if (startIdx < 0 || endIdx < 0) return [];

  const fwdSteps = (endIdx - startIdx + n) % n;
  const bwdSteps = (startIdx - endIdx + n) % n;
  const arc: string[] = [];

  if (fwdSteps <= bwdSteps) {
    for (let s = 1; s < fwdSteps; s++) {
      arc.push(ringOrder[(startIdx + s) % n]);
    }
  } else {
    for (let s = 1; s < bwdSteps; s++) {
      arc.push(ringOrder[(startIdx - s + n) % n]);
    }
  }
  return arc;
}

interface RoadGraphData {
  points: readonly RoadPoint[];
  pointById: ReadonlyMap<string, RoadPoint>;
  pointsByRoadId: ReadonlyMap<string, readonly RoadPoint[]>;
  intersections: readonly RoadPoint[];
  roadIds: readonly string[];
  spatialGrid: ReadonlyMap<string, readonly RoadPoint[]>;
}

function buildWorldRoadGraph(): RoadGraphData {
  // 1. Collect road chains, trimming & splitting cleanly around roundabout perimeters
  const rawChains: RawPolyChain[] = [];
  const roundaboutEntryPoints = new Map<string, Point2D[]>();
  for (const rb of ROAD_ROUNDABOUTS) {
    roundaboutEntryPoints.set(rb.id, []);
  }

  for (const def of ROAD_POLYLINES) {
    const pts = def.points.map((p) => ({ x: p.x, z: p.z }));
    if (pts.length < 2) continue;

    let currentPts: Point2D[] = [];
    let currentEnterRbId: string | undefined;
    let subIndex = 0;

    for (let k = 0; k < pts.length; k++) {
      const pt = pts[k];
      const rb = findRoundaboutAtPoint(pt);

      if (!rb) {
        currentPts.push(pt);
        continue;
      }

      if (k === 0) {
        const rimStart = trimEndpointToRoundaboutRing(pt, pts[1], rb);
        roundaboutEntryPoints.get(rb.id)!.push(rimStart);
        currentPts.push(rimStart);
      } else if (k === pts.length - 1) {
        const rimEnd = trimEndpointToRoundaboutRing(pt, pts[k - 1], rb);
        roundaboutEntryPoints.get(rb.id)!.push(rimEnd);
        currentPts.push(rimEnd);
        rawChains.push({
          roadId: def.id,
          subIndex: subIndex++,
          tier: def.tier,
          closed: false,
          points: currentPts,
          enterRoundaboutId: currentEnterRbId,
          exitRoundaboutId: rb.id,
        });
        currentPts = [];
        currentEnterRbId = undefined;
      } else {
        // Interior vertex passes through a roundabout center: split cleanly at incoming & outgoing rim points
        const rimIn = trimEndpointToRoundaboutRing(pt, pts[k - 1], rb);
        const rimOut = trimEndpointToRoundaboutRing(pt, pts[k + 1], rb);
        roundaboutEntryPoints.get(rb.id)!.push(rimIn, rimOut);

        currentPts.push(rimIn);
        rawChains.push({
          roadId: def.id,
          subIndex: subIndex++,
          tier: def.tier,
          closed: false,
          points: currentPts,
          enterRoundaboutId: currentEnterRbId,
          exitRoundaboutId: rb.id,
        });

        currentPts = [rimOut];
        currentEnterRbId = rb.id;
      }
    }

    if (currentPts.length >= 2) {
      rawChains.push({
        roadId: def.id,
        subIndex: subIndex++,
        tier: def.tier,
        closed: Boolean(def.closed),
        points: currentPts,
        enterRoundaboutId: currentEnterRbId,
      });
    }
  }

  // Split any remaining crossing polyline segments at exact intersection points
  const chains = splitCrossingChains(rawChains);

  // Add bridge roadway spans connecting North & South road networks
  for (const bridge of BRIDGE_ZONES) {
    chains.push({
      roadId: bridge.id,
      subIndex: 0,
      tier: 'bridge',
      closed: false,
      points: [
        { x: roundCoord(bridge.northEnd.x), z: roundCoord(bridge.northEnd.z) },
        { x: roundCoord(bridge.southEnd.x), z: roundCoord(bridge.southEnd.z) },
      ],
      bridge,
    });
  }

  // 2. Materialize unified anchor nodes & 10m sampled nodes
  const nodes: MutableNode[] = [];
  const nodeById = new Map<string, MutableNode>();
  const roadOrderIds = new Map<string, string[]>();
  const chainSamples: Array<{ chain: RawPolyChain; ids: string[] }> = [];
  let nextPointNum = 1;

  const createNode = (
    x: number,
    y: number,
    z: number,
    roadId: string,
    tier: RoadTier | 'roundabout' | 'bridge'
  ): MutableNode => {
    const id = `rp-${String(nextPointNum++).padStart(4, '0')}`;
    const node: MutableNode = {
      id,
      x: roundCoord(x),
      y,
      z: roundCoord(z),
      roadId,
      roadIds: [roadId],
      tier,
      prevSet: new Set<string>(),
      nextSet: new Set<string>(),
      neighborSet: new Set<string>(),
    };
    nodes.push(node);
    nodeById.set(id, node);
    return node;
  };

  // Anchors (junctions, endpoints, corners, roundabout entry junctions) can merge within ANCHOR_MERGE_RADIUS
  const anchorNodes: MutableNode[] = [];

  const getOrCreateAnchorNode = (
    pt: Point2D,
    roadId: string,
    tier: RoadTier | 'roundabout' | 'bridge',
    bridge?: BridgeZoneDefinition
  ): MutableNode => {
    for (const existing of anchorNodes) {
      if (dist2D(pt.x, pt.z, existing.x, existing.z) <= ANCHOR_MERGE_RADIUS) {
        if (!existing.roadIds.includes(roadId)) {
          existing.roadIds.push(roadId);
        }
        return existing;
      }
    }
    const y = getSurfaceElevationAt(pt.x, pt.z, tier, bridge);
    const created = createNode(pt.x, y, pt.z, roadId, tier);
    anchorNodes.push(created);
    return created;
  };

  const linkSequential = (a: MutableNode, b: MutableNode): void => {
    if (a.id === b.id) return;
    a.nextSet.add(b.id);
    b.prevSet.add(a.id);
    a.neighborSet.add(b.id);
    b.neighborSet.add(a.id);
  };

  // Sample every chain (roads + bridges) every ~10m between anchor nodes
  for (const chain of chains) {
    const ordered: string[] = [];
    if (chain.points.length === 0) continue;

    let prevNode = getOrCreateAnchorNode(
      chain.points[0],
      chain.roadId,
      chain.tier,
      chain.bridge
    );
    ordered.push(prevNode.id);

    for (let i = 0; i < chain.points.length - 1; i++) {
      const a = chain.points[i];
      const b = chain.points[i + 1];
      const segLen = dist2D(a.x, a.z, b.x, b.z);
      if (segLen < 0.2) continue;

      const endAnchor = getOrCreateAnchorNode(b, chain.roadId, chain.tier, chain.bridge);
      const dists = sampleSegmentDistances(segLen);
      for (const d of dists) {
        const t = d / segLen;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        const sy = getSurfaceElevationAt(sx, sz, chain.tier, chain.bridge);
        const sampleNode = createNode(sx, sy, sz, chain.roadId, chain.tier);
        linkSequential(prevNode, sampleNode);
        ordered.push(sampleNode.id);
        prevNode = sampleNode;
      }

      if (endAnchor.id !== prevNode.id) {
        linkSequential(prevNode, endAnchor);
        ordered.push(endAnchor.id);
        prevNode = endAnchor;
      }
    }

    if (chain.closed && ordered.length > 2) {
      const first = nodeById.get(ordered[0])!;
      linkSequential(prevNode, first);
    }

    chainSamples.push({ chain, ids: ordered });
  }

  // 3. Build Roundabout Ring Points every ~10m around each roundabout circle,
  //    passing seamlessly through all entering road anchor points on the ring!
  for (const rb of ROAD_ROUNDABOUTS) {
    const entries = roundaboutEntryPoints.get(rb.id) ?? [];
    const sortedEntries = entries
      .map((pt) => {
        let angle = Math.atan2(pt.z - rb.center.z, pt.x - rb.center.x);
        if (angle < 0) angle += Math.PI * 2;
        return { pt, angle };
      })
      .sort((a, b) => a.angle - b.angle);

    const uniqueEntries: Array<{ node: MutableNode; angle: number }> = [];
    for (const item of sortedEntries) {
      const node = getOrCreateAnchorNode(item.pt, rb.id, 'roundabout');
      const prev = uniqueEntries[uniqueEntries.length - 1];
      if (prev && prev.node.id === node.id) continue;
      uniqueEntries.push({ node, angle: item.angle });
    }

    const ordered: string[] = [];
    if (uniqueEntries.length > 0) {
      let prevNode = uniqueEntries[0].node;
      ordered.push(prevNode.id);

      for (let i = 0; i < uniqueEntries.length; i++) {
        const cur = uniqueEntries[i];
        const next = uniqueEntries[(i + 1) % uniqueEntries.length];
        let deltaAngle = next.angle - cur.angle;
        if (i === uniqueEntries.length - 1) {
          deltaAngle += Math.PI * 2;
        }
        if (deltaAngle <= 0.001) continue;

        const arcLen = rb.radius * deltaAngle;
        const arcDists = sampleSegmentDistances(arcLen);
        for (const d of arcDists) {
          const theta = cur.angle + d / rb.radius;
          const sx = rb.center.x + Math.cos(theta) * rb.radius;
          const sz = rb.center.z + Math.sin(theta) * rb.radius;
          const sy = getSurfaceElevationAt(sx, sz, 'roundabout');
          const arcNode = createNode(sx, sy, sz, rb.id, 'roundabout');
          linkSequential(prevNode, arcNode);
          ordered.push(arcNode.id);
          prevNode = arcNode;
        }

        linkSequential(prevNode, next.node);
        if (i < uniqueEntries.length - 1) {
          ordered.push(next.node.id);
        }
        prevNode = next.node;
      }
    }

    roadOrderIds.set(rb.id, ordered);
  }

  // Assemble continuous ordered point sequences per roadId (bridging split chains across roundabout ring arcs)
  const chainsByRoadId = new Map<string, Array<{ chain: RawPolyChain; ids: string[] }>>();
  for (const item of chainSamples) {
    let list = chainsByRoadId.get(item.chain.roadId);
    if (!list) {
      list = [];
      chainsByRoadId.set(item.chain.roadId, list);
    }
    list.push(item);
  }

  for (const [roadId, subChains] of chainsByRoadId.entries()) {
    subChains.sort((a, b) => a.chain.subIndex - b.chain.subIndex);
    const combined: string[] = [];
    for (let i = 0; i < subChains.length; i++) {
      const part = subChains[i];
      if (i > 0 && part.chain.enterRoundaboutId) {
        const ringOrder = roadOrderIds.get(part.chain.enterRoundaboutId) ?? [];
        const prevEndId = combined[combined.length - 1];
        const nextStartId = part.ids[0];
        const arcIds = getShortestRingArc(ringOrder, prevEndId, nextStartId);
        combined.push(...arcIds);
      }
      for (const id of part.ids) {
        if (combined[combined.length - 1] !== id) {
          combined.push(id);
        }
      }
    }
    roadOrderIds.set(roadId, combined);
  }

  // 4. Freeze final immutable RoadPoint objects
  const finalPointById = new Map<string, RoadPoint>();
  const finalPoints: RoadPoint[] = [];
  const intersections: RoadPoint[] = [];
  const spatialGrid = new Map<string, RoadPoint[]>();

  for (const n of nodes) {
    const isIntersection = n.roadIds.length > 1 || n.neighborSet.size > 2;
    const pt: RoadPoint = Object.freeze({
      id: n.id,
      x: n.x,
      y: n.y,
      z: n.z,
      roadId: n.roadId,
      roadIds: Object.freeze([...n.roadIds]),
      tier: n.tier,
      isIntersection,
      prevIds: Object.freeze([...n.prevSet]),
      nextIds: Object.freeze([...n.nextSet]),
      neighborIds: Object.freeze([...n.neighborSet]),
    });

    finalPoints.push(pt);
    finalPointById.set(pt.id, pt);
    if (isIntersection) {
      intersections.push(pt);
    }

    const gx = Math.floor(pt.x / GRID_CELL_SIZE);
    const gz = Math.floor(pt.z / GRID_CELL_SIZE);
    const cellKey = `${gx},${gz}`;
    let bucket = spatialGrid.get(cellKey);
    if (!bucket) {
      bucket = [];
      spatialGrid.set(cellKey, bucket);
    }
    bucket.push(pt);
  }

  const pointsByRoadId = new Map<string, readonly RoadPoint[]>();
  const roadIds: string[] = [];
  for (const [roadId, ids] of roadOrderIds.entries()) {
    const pts: RoadPoint[] = [];
    for (const id of ids) {
      const p = finalPointById.get(id);
      if (p) pts.push(p);
    }
    pointsByRoadId.set(roadId, Object.freeze(pts));
    roadIds.push(roadId);
  }

  return {
    points: Object.freeze(finalPoints),
    pointById: finalPointById,
    pointsByRoadId,
    intersections: Object.freeze(intersections),
    roadIds: Object.freeze(roadIds),
    spatialGrid,
  };
}

// Pre-built eagerly so all road points, intersections & routes are ready immediately at any time
const GRAPH: RoadGraphData = buildWorldRoadGraph();

/**
 * 1) "انطيني أقرب نقطة لمكاني"
 * Returns the nearest RoadPoint in the world to coordinates (x, z).
 */
export function getNearestPoint(x: number, z: number): RoadPoint {
  const gx = Math.floor(x / GRID_CELL_SIZE);
  const gz = Math.floor(z / GRID_CELL_SIZE);

  let best: RoadPoint | null = null;
  let bestDistSq = Infinity;

  // Expanding grid ring search (fast O(1) average lookup)
  for (let radius = 0; radius <= 8; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (radius > 0 && Math.abs(dx) < radius && Math.abs(dz) < radius) continue;
        const bucket = GRAPH.spatialGrid.get(`${gx + dx},${gz + dz}`);
        if (!bucket) continue;
        for (const pt of bucket) {
          const dSq = (pt.x - x) * (pt.x - x) + (pt.z - z) * (pt.z - z);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = pt;
          }
        }
      }
    }
    // Once a ring is completely outside bestDist, we can stop safely
    if (best && (radius * GRID_CELL_SIZE) ** 2 > bestDistSq) {
      return best;
    }
  }

  // Fallback full scan if position is far outside urban bounds
  for (const pt of GRAPH.points) {
    const dSq = (pt.x - x) * (pt.x - x) + (pt.z - z) * (pt.z - z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = pt;
    }
  }

  return best!;
}

/**
 * 2) "انطيني طريق من هاي النقطة لهاي النقطة بأقل نقاط"
 * Finds the shortest path from fromPointId to toPointId with the fewest points (BFS,
 * breaking equal-hop ties by minimum physical distance).
 */
export function findShortestPointPath(fromPointId: string, toPointId: string): RoadPoint[] {
  const start = GRAPH.pointById.get(fromPointId);
  const goal = GRAPH.pointById.get(toPointId);
  if (!start || !goal) return [];
  if (fromPointId === toPointId) return [start];

  const hops = new Map<string, number>();
  const dist = new Map<string, number>();
  const parent = new Map<string, string>();

  hops.set(fromPointId, 0);
  dist.set(fromPointId, 0);

  const queue: string[] = [fromPointId];
  let head = 0;
  let goalHops = Infinity;

  while (head < queue.length) {
    const curId = queue[head++];
    const curHops = hops.get(curId)!;
    if (curHops >= goalHops) continue;

    const cur = GRAPH.pointById.get(curId)!;
    const curDist = dist.get(curId)!;
    const nextHops = curHops + 1;

    for (const nbId of cur.neighborIds) {
      const nb = GRAPH.pointById.get(nbId)!;
      const stepDist = dist2D(cur.x, cur.z, nb.x, nb.z);
      const nextDist = curDist + stepDist;
      const prevBestHops = hops.get(nbId);

      if (prevBestHops === undefined) {
        hops.set(nbId, nextHops);
        dist.set(nbId, nextDist);
        parent.set(nbId, curId);
        if (nbId === toPointId) {
          goalHops = nextHops;
        } else {
          queue.push(nbId);
        }
      } else if (prevBestHops === nextHops && nextDist < (dist.get(nbId) ?? Infinity)) {
        dist.set(nbId, nextDist);
        parent.set(nbId, curId);
      }
    }
  }

  if (!parent.has(toPointId)) return [];

  const path: RoadPoint[] = [];
  let trace: string | undefined = toPointId;
  while (trace) {
    const pt = GRAPH.pointById.get(trace);
    if (pt) path.push(pt);
    trace = parent.get(trace);
  }
  path.reverse();
  return path;
}

/**
 * 3) "انطيني كل النقاط مال هذا الشارع"
 * Returns the ordered array of RoadPoints for the requested roadId.
 */
export function getRoadPoints(roadId: string): RoadPoint[] {
  const list = GRAPH.pointsByRoadId.get(roadId);
  return list ? [...list] : [];
}

/**
 * Pre-computed Road Network Facade:
 * - Builds 10m waypoints across all roads, bridges, and roundabouts
 * - Links every point forward & backward and unifies intersections
 * - Exposes the 3 callable query methods ready at all times
 * - Does NOT move vehicles, compute vehicle steering, choose destinations, or build 3D meshes
 */
export const RoadNetwork = {
  spacingMeters: ROAD_POINT_SPACING_METERS,
  points: GRAPH.points,
  intersections: GRAPH.intersections,
  roadIds: GRAPH.roadIds,
  getPointById: (id: string): RoadPoint | undefined => GRAPH.pointById.get(id),
  getNearestPoint,
  findShortestPointPath,
  getRoadPoints,
} as const;
