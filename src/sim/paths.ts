import { HEX_COUNT, neighbours } from './hex.ts';

/** Cheapest path costs from one hex. `cost[i]` is `Infinity` where `i` cannot be reached. */
export interface CostField {
  readonly source: number;
  readonly cost: readonly number[];
  /** The hex before `i` on a cheapest path, or −1. */
  readonly prev: readonly number[];
}

/**
 * Dijkstra with a bucket queue (entry costs are small integers). `entryCost(i)` is the cost of
 * entering hex `i`, or `null` where it is blocked. The source costs nothing.
 */
export function costField(source: number, entryCost: (i: number) => number | null): CostField {
  const cost = new Array<number>(HEX_COUNT).fill(Infinity);
  const prev = new Array<number>(HEX_COUNT).fill(-1);
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  const buckets: number[][] = [[source]];
  cost[source] = 0;
  for (let c = 0; c < buckets.length; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length; k++) {
      const i = bucket[k] as number;
      if (done[i] || cost[i] !== c) continue;
      done[i] = true;
      for (const n of neighbours(i)) {
        if (done[n]) continue;
        const step = entryCost(n);
        if (step === null) continue;
        const next = c + step;
        if (next < (cost[n] as number)) {
          cost[n] = next;
          prev[n] = i;
          (buckets[next] ??= []).push(n);
        }
      }
    }
  }
  return { source, cost, prev };
}

/** The hexes of a cheapest path from the field's source to `target` (both included), or `null`. */
export function pathFrom(field: CostField, target: number): number[] | null {
  if (!Number.isFinite(field.cost[target])) return null;
  const path: number[] = [];
  let i = target;
  while (i !== -1) {
    path.push(i);
    if (i === field.source) break;
    i = field.prev[i] as number;
  }
  return path.reverse();
}
