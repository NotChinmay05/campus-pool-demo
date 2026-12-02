import type { BBox } from '@campus-pool/shared';
import type { RouteNode } from './nodeGeneration.js';

export interface OfferMeta {
  offerId: string;
  riderId: string;
  vehicleId: string;
  vehicleType: string;
  seatsFree: number;
  totalSeats: number;
  state: string;
  maxDetourM: number;
  progressOrder: number;
  departTimeMs: number;
  womenOnly: boolean;
  sameDepartment: boolean;
  mustBeOnRoute: boolean;
  maxWalkM: number;
  routeDistanceM: number;
  routeDurationS: number;
  startLat: number;
  startLng: number;
  destLat: number;
  destLng: number;
  riderRating: number;
  riderReliability: number;
  riderDepartment?: string | null;
  riderGender?: string | null;
}

export interface NodeRef {
  nodeId: string;
  offerId: string;
  order: number;
  lat: number;
  lng: number;
  cumDistM: number;
  cumTimeS: number;
}

const CELL_DEG = 0.002; // ~220 m in latitude; ~215 m in longitude at Bengaluru.

function cellKey(lat: number, lng: number): string {
  return `${Math.floor(lat / CELL_DEG)}_${Math.floor(lng / CELL_DEG)}`;
}

/**
 * Record-level inverted index: nodeId -> [(offerId, order)] plus a grid of
 * cell -> nodeIds for bounding-box retrieval (SPEC 9.2 / 9.4).
 *
 * This class is intentionally free of DB or network access so it can be
 * tested in isolation.
 */
export class RouteIndex {
  private postings = new Map<string, NodeRef[]>();
  private offerNodes = new Map<string, RouteNode[]>();
  private offerMeta = new Map<string, OfferMeta>();
  private grid = new Map<string, Set<string>>();

  insertOffer(offerId: string, nodes: RouteNode[], meta: OfferMeta): void {
    this.removeOffer(offerId);
    this.offerNodes.set(offerId, nodes);
    this.offerMeta.set(offerId, { ...meta });
    for (const node of nodes) {
      const ref: NodeRef = {
        nodeId: node.nodeId,
        offerId,
        order: node.order,
        lat: node.lat,
        lng: node.lng,
        cumDistM: node.cumDistM,
        cumTimeS: node.cumTimeS,
      };
      const list = this.postings.get(node.nodeId);
      if (list) list.push(ref);
      else this.postings.set(node.nodeId, [ref]);

      const key = cellKey(node.lat, node.lng);
      const bucket = this.grid.get(key);
      if (bucket) bucket.add(node.nodeId);
      else this.grid.set(key, new Set([node.nodeId]));
    }
  }

  removeOffer(offerId: string): void {
    const nodes = this.offerNodes.get(offerId);
    if (nodes) {
      for (const node of nodes) {
        const list = this.postings.get(node.nodeId);
        if (!list) continue;
        const filtered = list.filter((ref) => ref.offerId !== offerId);
        if (filtered.length === 0) {
          this.postings.delete(node.nodeId);
          const key = cellKey(node.lat, node.lng);
          const bucket = this.grid.get(key);
          if (bucket) {
            bucket.delete(node.nodeId);
            if (bucket.size === 0) this.grid.delete(key);
          }
        } else {
          this.postings.set(node.nodeId, filtered);
        }
      }
    }
    this.offerNodes.delete(offerId);
    this.offerMeta.delete(offerId);
  }

  updateProgress(offerId: string, progressOrder: number): void {
    const meta = this.offerMeta.get(offerId);
    if (meta) meta.progressOrder = progressOrder;
  }

  updateSeats(offerId: string, seatsFree: number): void {
    const meta = this.offerMeta.get(offerId);
    if (meta) meta.seatsFree = seatsFree;
  }

  updateState(offerId: string, state: string): void {
    const meta = this.offerMeta.get(offerId);
    if (meta) meta.state = state;
  }

  lookup(nodeId: string): Array<{ offerId: string; order: number }> {
    return (this.postings.get(nodeId) ?? []).map((ref) => ({ offerId: ref.offerId, order: ref.order }));
  }

  lookupRefs(nodeId: string): NodeRef[] {
    return this.postings.get(nodeId) ?? [];
  }

  /** All route nodes whose quantised coordinate falls in the bbox. */
  nodesInBox(bbox: BBox): NodeRef[] {
    const minLatCell = Math.floor(bbox.minLat / CELL_DEG);
    const maxLatCell = Math.floor(bbox.maxLat / CELL_DEG);
    const minLngCell = Math.floor(bbox.minLng / CELL_DEG);
    const maxLngCell = Math.floor(bbox.maxLng / CELL_DEG);
    const seenNodes = new Set<string>();
    const refs: NodeRef[] = [];
    for (let latCell = minLatCell; latCell <= maxLatCell; latCell++) {
      for (let lngCell = minLngCell; lngCell <= maxLngCell; lngCell++) {
        const bucket = this.grid.get(`${latCell}_${lngCell}`);
        if (!bucket) continue;
        for (const nodeId of bucket) {
          if (seenNodes.has(nodeId)) continue;
          seenNodes.add(nodeId);
          for (const ref of this.postings.get(nodeId) ?? []) {
            if (
              ref.lat >= bbox.minLat &&
              ref.lat <= bbox.maxLat &&
              ref.lng >= bbox.minLng &&
              ref.lng <= bbox.maxLng
            ) {
              refs.push(ref);
            }
          }
        }
      }
    }
    return refs;
  }

  getOfferMeta(offerId: string): OfferMeta | undefined {
    return this.offerMeta.get(offerId);
  }

  getNodes(offerId: string): RouteNode[] {
    return this.offerNodes.get(offerId) ?? [];
  }

  getNode(offerId: string, order: number): RouteNode | undefined {
    return this.offerNodes.get(offerId)?.find((n) => n.order === order);
  }

  allOfferIds(): string[] {
    return [...this.offerMeta.keys()];
  }

  hasOffer(offerId: string): boolean {
    return this.offerMeta.has(offerId);
  }

  /** Debug endpoint helper. */
  stats(): { offers: number; nodes: number; distinctNodeIds: number; cells: number } {
    let nodes = 0;
    for (const list of this.offerNodes.values()) nodes += list.length;
    return {
      offers: this.offerNodes.size,
      nodes,
      distinctNodeIds: this.postings.size,
      cells: this.grid.size,
    };
  }

  /** Inspect one node's postings in a readable way (debug + tests). */
  inspectNode(nodeId: string): Array<{ offerId: string; order: number }> {
    return this.lookup(nodeId);
  }
}
