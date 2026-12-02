import { bboxForRadius, haversineM, type LatLng } from '@campus-pool/shared';
import type { NodeRef, RouteIndex } from './invertedIndex.js';

/**
 * SPEC 9.4:
 *  1. radius selection is performed by the matcher;
 *  2. bounding-box query through the grid buckets;
 *  3. exact circular refinement for the small returned set.
 */
export function nodesAround(index: RouteIndex, point: LatLng, radiusM: number): NodeRef[] {
  if (radiusM <= 0) return [];
  const box = bboxForRadius(point, radiusM);
  const inBox = index.nodesInBox(box);
  return inBox.filter((ref) => haversineM(point, { lat: ref.lat, lng: ref.lng }) <= radiusM);
}

export function groupByOffer(refs: NodeRef[]): Map<string, NodeRef[]> {
  const map = new Map<string, NodeRef[]>();
  for (const ref of refs) {
    const list = map.get(ref.offerId);
    if (list) list.push(ref);
    else map.set(ref.offerId, [ref]);
  }
  return map;
}
