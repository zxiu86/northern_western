export interface GopFrameRange {
  startFrame: number;
  endFrame: number;
}

export interface CompletedGopSummary {
  startFrame: number;
  endFrame: number;
  encodedBytes: number;
}

/**
 * Deterministically partitions `[0, totalFrames)` into bounded GOP checkpoint segments.
 * Works identically for 1-worker Zero-Copy and N-worker Parallel GOP execution so
 * progress persists across screen-off pauses and accidental page reloads.
 */
export function buildCheckpointGopRanges(
  totalFrames: number,
  gopFrames: number
): GopFrameRange[] {
  const safeTotal = Math.max(1, Math.floor(totalFrames));
  const safeGop = Math.max(1, Math.floor(gopFrames));
  const ranges: GopFrameRange[] = [];
  for (let start = 0; start < safeTotal; start += safeGop) {
    ranges.push({
      startFrame: start,
      endFrame: Math.min(safeTotal, start + safeGop),
    });
  }
  return ranges;
}

/**
 * Computes which GOP ranges still need rendering and counts already-saved frames
 * when resuming an interrupted or reloaded job.
 */
export function computeRemainingGopPlan(
  allRanges: readonly GopFrameRange[],
  completedGops: readonly CompletedGopSummary[]
): {
  remainingRanges: GopFrameRange[];
  completedMap: Map<number, CompletedGopSummary>;
  savedFrames: number;
  savedBytes: number;
  initialMuxStartFrame: number;
} {
  const completedMap = new Map<number, CompletedGopSummary>();
  for (const gop of completedGops) {
    if (
      Number.isInteger(gop.startFrame) &&
      Number.isInteger(gop.endFrame) &&
      gop.endFrame > gop.startFrame
    ) {
      completedMap.set(gop.startFrame, gop);
    }
  }

  const remainingRanges: GopFrameRange[] = [];
  let savedFrames = 0;
  let savedBytes = 0;
  let initialMuxStartFrame = 0;
  let contiguous = true;

  for (const range of allRanges) {
    const match = completedMap.get(range.startFrame);
    if (match && match.endFrame === range.endFrame) {
      savedFrames += range.endFrame - range.startFrame;
      savedBytes += Math.max(0, match.encodedBytes);
      if (contiguous && range.startFrame === initialMuxStartFrame) {
        initialMuxStartFrame = range.endFrame;
      }
    } else {
      contiguous = false;
      // Drop partial or mismatched entry so we cleanly re-render exact range bounds
      completedMap.delete(range.startFrame);
      remainingRanges.push(range);
    }
  }

  return {
    remainingRanges,
    completedMap,
    savedFrames,
    savedBytes,
    initialMuxStartFrame,
  };
}

/**
 * Merges and deduplicates persisted completed GOP intervals sorted by startFrame.
 */
export function normalizeCompletedGops(
  gops: readonly CompletedGopSummary[]
): CompletedGopSummary[] {
  const byStart = new Map<number, CompletedGopSummary>();
  for (const g of gops) {
    if (
      Number.isInteger(g.startFrame) &&
      Number.isInteger(g.endFrame) &&
      g.endFrame > g.startFrame
    ) {
      byStart.set(g.startFrame, {
        startFrame: g.startFrame,
        endFrame: g.endFrame,
        encodedBytes: Math.max(0, Math.round(g.encodedBytes)),
      });
    }
  }
  return Array.from(byStart.values()).sort((a, b) => a.startFrame - b.startFrame);
}
