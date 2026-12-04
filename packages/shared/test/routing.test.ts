import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NODE_SPACING_M,
  densifyRoute,
  indexRouteNodes,
  type RouteNode,
} from '../src/routing.js';
import { EARTH_RADIUS_M, projectToLocalM } from '../src/geo.js';

const CENTER = { lat: 12.901, lng: 77.501 };

function nodesAt(nodes: RouteNode[], field: 'cumDistM' | 'cumTimeS'): number[] {
  return nodes.map((node) => Number(node[field].toFixed(6)));
}

/** A point `eastM` metres east of the centre, using the shared projection. */
function eastOf(center: { lat: number; lng: number }, eastM: number) {
  const lng = center.lng + (eastM / (EARTH_RADIUS_M * Math.cos((center.lat * Math.PI) / 180))) *
    (180 / Math.PI);
  return { lat: center.lat, lng };
}

describe('densifyRoute', () => {
  it('uses 50 m spacing by default and always includes the last point', () => {
    const geometry = [
      { lat: 12.9, lng: 77.5 },
      { lat: 12.901, lng: 77.5 },
    ];
    const nodes = densifyRoute(geometry, {
      segmentDistancesM: [111.2],
      segmentDurationsS: [10],
    });

    expect(DEFAULT_NODE_SPACING_M).toBe(50);
    expect(nodes.map((node) => node.seq)).toEqual([1, 2, 3, 4]);
    expect(nodesAt(nodes, 'cumDistM')).toEqual([0, 50, 100, 111.2]);
    expect(nodesAt(nodes, 'cumTimeS')).toEqual([0, 4.496403, 8.992806, 10]);
  });

  it('does not duplicate the last point when it falls exactly on the spacing', () => {
    const geometry = [
      { lat: 12.9, lng: 77.5 },
      { lat: 12.9, lng: 77.501 },
    ];
    const nodes = densifyRoute(geometry, {
      segmentDistancesM: [100],
      segmentDurationsS: [10],
    });

    expect(nodesAt(nodes, 'cumDistM')).toEqual([0, 50, 100]);
    expect(nodes).toHaveLength(3);
  });

  it('interpolates position and time across segments with annotations', () => {
    const geometry = [
      { lat: 12.9, lng: 77.5 },
      { lat: 12.901, lng: 77.5 },
      { lat: 12.902, lng: 77.5 },
    ];
    const nodes = densifyRoute(geometry, {
      segmentDistancesM: [30, 70],
      segmentDurationsS: [3, 7],
    });

    expect(nodesAt(nodes, 'cumDistM')).toEqual([0, 50, 100]);
    // 50 m lies 20 m into the 70 m second segment.
    expect(nodes[1]!.lat).toBeCloseTo(12.901 + 0.001 * (20 / 70), 9);
    expect(nodes[1]!.cumTimeS).toBeCloseTo(3 + 7 * (20 / 70), 9);
    expect(nodes[2]!.cumTimeS).toBe(10);
  });

  it('falls back to haversine and spreads total duration by distance', () => {
    const geometry = [
      { lat: 12.9, lng: 77.5 },
      { lat: 12.901, lng: 77.5 },
    ];
    const nodes = densifyRoute(geometry, { totalDurationS: 20 });

    expect(nodes).toHaveLength(4);
    expect(nodes[0]!.cumTimeS).toBe(0);
    expect(nodes[nodes.length - 1]!.cumTimeS).toBe(20);
    expect(nodes[1]!.cumTimeS).toBeGreaterThan(0);
    expect(nodes[1]!.cumTimeS).toBeLessThan(20);
  });

  it('rejects invalid input and handles a zero-length route', () => {
    expect(() => densifyRoute([{ lat: 12.9, lng: 77.5 }])).toThrow(/at least two/);
    expect(() =>
      densifyRoute(
        [
          { lat: 12.9, lng: 77.5 },
          { lat: 12.901, lng: 77.5 },
        ],
        { spacingM: 0 },
      ),
    ).toThrow(/positive/);

    const same = { lat: 12.9, lng: 77.5 };
    expect(densifyRoute([same, { ...same }])).toEqual([
      { seq: 1, lat: same.lat, lng: same.lng, cumDistM: 0, cumTimeS: 0 },
    ]);
  });
});

describe('indexRouteNodes', () => {
  it('gives each node the same cell key as the query formula', () => {
    const geometry = [eastOf(CENTER, 0), eastOf(CENTER, 60)];
    const nodes = densifyRoute(geometry, {
      segmentDistancesM: [60],
      segmentDurationsS: [6],
    });
    const indexed = indexRouteNodes(nodes, CENTER, 50);

    expect(indexed.map((node) => Number(node.cumDistM.toFixed(6)))).toEqual([0, 50, 60]);
    expect(indexed.map((node) => node.cellKey)).toEqual(['0:0', '1:0', '1:0']);
  });

  it('matches the projection of the first node', () => {
    const point = eastOf(CENTER, 125);
    const nodes = densifyRoute([eastOf(CENTER, 0), point], {
      segmentDistancesM: [125],
      segmentDurationsS: [12],
    });
    const indexed = indexRouteNodes(nodes, CENTER, 50);
    const last = indexed[indexed.length - 1]!;

    expect(projectToLocalM({ lat: last.lat, lng: last.lng }, CENTER).x).toBeCloseTo(125, 6);
    expect(last.cellKey).toBe('2:0');
  });
});
