import { along, length as turfLength, lineString } from '@turf/turf';
import { haversineM, quantisedNodeId, type LatLng } from '@campus-pool/shared';

export interface RouteNode {
  nodeId: string;
  order: number;
  lat: number;
  lng: number;
  cumDistM: number;
  cumTimeS: number;
}

export interface RouteGeometry {
  coordinates: LatLng[];
  distanceM: number;
  durationS: number;
}

/**
 * Densify a route into fixed-spacing nodes.
 *
 * Node ids are derived from a quantised coordinate with scale 4000 (~25 m
 * latitude). Two deliveries of the same road point from different offers
 * therefore produce the same node id, which is the key property that makes
 * the record-level inverted index work (SPEC 9.1 / 9.2).
 */
export function generateRouteNodes(
  coordinates: LatLng[],
  totalDurationS: number,
  spacingM = 75,
): RouteNode[] {
  if (coordinates.length === 0) return [];
  if (coordinates.length === 1) {
    const p = coordinates[0]!;
    return [
      {
        nodeId: quantisedNodeId(p.lat, p.lng),
        order: 1,
        lat: p.lat,
        lng: p.lng,
        cumDistM: 0,
        cumTimeS: 0,
      },
    ];
  }

  const line = lineString(coordinates.map((p) => [p.lng, p.lat]));
  const totalM = turfLength(line, { units: 'kilometers' }) * 1000;
  const spacing = Math.max(10, spacingM);
  const distances: number[] = [];
  for (let d = 0; d < totalM; d += spacing) distances.push(d);
  distances.push(totalM);

  const nodes: RouteNode[] = [];
  let order = 1;
  let lastNodeId = '';
  for (const d of distances) {
    let point: LatLng;
    if (d <= 0) {
      point = coordinates[0]!;
    } else if (d >= totalM) {
      point = coordinates[coordinates.length - 1]!;
    } else {
      const feature = along(line, d / 1000, { units: 'kilometers' });
      const [lng, lat] = feature.geometry.coordinates as [number, number];
      point = { lat, lng };
    }
    const nodeId = quantisedNodeId(point.lat, point.lng);
    // Avoid duplicate consecutive node ids (e.g. a densified straight segment
    // at the same 25 m quantum) while preserving loop visits later in a route.
    if (nodeId === lastNodeId) continue;
    const cumTimeS =
      totalM <= 0 ? 0 : Math.round((d / totalM) * Math.max(0, totalDurationS));
    nodes.push({
      nodeId,
      order: order++,
      lat: point.lat,
      lng: point.lng,
      cumDistM: Math.round(d),
      cumTimeS,
    });
    lastNodeId = nodeId;
  }
  return nodes;
}

export function nearestNode(nodes: RouteNode[], point: LatLng): { node: RouteNode; distanceM: number } | null {
  let best: RouteNode | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const d = haversineM(point, node);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best ? { node: best, distanceM: bestDist } : null;
}

/** Cheapest way to get cumulative distance along a node list. */
export function sharedDistanceM(nodes: RouteNode[], fromOrder: number, toOrder: number): number {
  const from = nodes.find((n) => n.order === fromOrder);
  const to = nodes.find((n) => n.order === toOrder);
  if (!from || !to) return 0;
  return Math.max(0, to.cumDistM - from.cumDistM);
}

export function sharedDurationS(nodes: RouteNode[], fromOrder: number, toOrder: number): number {
  const from = nodes.find((n) => n.order === fromOrder);
  const to = nodes.find((n) => n.order === toOrder);
  if (!from || !to) return 0;
  return Math.max(0, to.cumTimeS - from.cumTimeS);
}
