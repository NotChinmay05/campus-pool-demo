import { describe, expect, it } from 'vitest';
import {
  boundingBoxAround,
  cellIndicesForPoint,
  cellKeyForPoint,
  cellKeysForRadius,
  cellRangeForBoundingBox,
  haversineDistanceM,
  projectToLocalM,
} from '../src/geo.js';

const CENTER = { lat: 12.901, lng: 77.501 };

describe('haversineDistanceM', () => {
  it('returns zero for the same point', () => {
    expect(haversineDistanceM(CENTER, CENTER)).toBe(0);
  });

  it('approximates one thousandth of a degree of latitude', () => {
    const north = { lat: CENTER.lat + 0.001, lng: CENTER.lng };
    expect(haversineDistanceM(CENTER, north)).toBeCloseTo(111.2, 1);
  });

  it('is symmetric', () => {
    const a = { lat: 12.9, lng: 77.5 };
    const b = { lat: 12.93, lng: 77.54 };
    expect(haversineDistanceM(a, b)).toBeCloseTo(haversineDistanceM(b, a), 6);
  });
});

describe('local projection', () => {
  it('puts a point east of the centre on the positive x axis', () => {
    const local = projectToLocalM({ lat: CENTER.lat, lng: CENTER.lng + 0.001 }, CENTER);
    expect(local.x).toBeCloseTo(108.0, 0);
    expect(local.y).toBeCloseTo(0, 6);
  });

  it('puts a point north of the centre on the positive y axis', () => {
    const local = projectToLocalM({ lat: CENTER.lat + 0.001, lng: CENTER.lng }, CENTER);
    expect(local.x).toBeCloseTo(0, 6);
    expect(local.y).toBeCloseTo(111.2, 1);
  });
});

describe('cell keys', () => {
  it('uses the documented floor formula', () => {
    const point = { lat: CENTER.lat, lng: CENTER.lng + 75 / 108_000 };
    const indices = cellIndicesForPoint(point, CENTER, 50);
    expect(indices).toEqual({ ix: 1, iy: 0 });
    expect(cellKeyForPoint(point, CENTER, 50)).toBe('1:0');
  });

  it('changes key when a point crosses a cell boundary', () => {
    const west = projectToLocalM({ lat: CENTER.lat, lng: CENTER.lng + 49 / 108_000 }, CENTER);
    const east = projectToLocalM({ lat: CENTER.lat, lng: CENTER.lng + 51 / 108_000 }, CENTER);
    expect(cellKeyForPoint({ lat: CENTER.lat, lng: CENTER.lng + 49 / 108_000 }, CENTER, 50)).toBe(
      '0:0',
    );
    expect(cellKeyForPoint({ lat: CENTER.lat, lng: CENTER.lng + 51 / 108_000 }, CENTER, 50)).toBe(
      '1:0',
    );
    expect(west.x).toBeLessThan(east.x);
  });

  it('rejects a non-positive cell size', () => {
    expect(() => cellKeyForPoint(CENTER, CENTER, 0)).toThrow(/positive/);
  });
});

describe('bounding box to cell range', () => {
  it('covers a 400 m radius with 17 x 17 cells of 50 m', () => {
    const bbox = boundingBoxAround(CENTER, 400);
    const range = cellRangeForBoundingBox(bbox, CENTER, 50);
    expect(range).toEqual({ ixMin: -8, ixMax: 8, iyMin: -8, iyMax: 8 });
    expect(cellKeysForRadius(CENTER, 400, CENTER, 50)).toHaveLength(17 * 17);
  });

  it('contains the cell of every point inside the box', () => {
    const bbox = boundingBoxAround(CENTER, 250);
    const range = cellRangeForBoundingBox(bbox, CENTER, 50);
    const samples = [
      { lat: bbox.minLat, lng: bbox.minLng },
      { lat: bbox.maxLat, lng: bbox.maxLng },
      { lat: CENTER.lat, lng: CENTER.lng },
      { lat: bbox.minLat, lng: bbox.maxLng },
      { lat: bbox.maxLat, lng: bbox.minLng },
    ];
    for (const point of samples) {
      const { ix, iy } = cellIndicesForPoint(point, CENTER, 50);
      expect(ix).toBeGreaterThanOrEqual(range.ixMin);
      expect(ix).toBeLessThanOrEqual(range.ixMax);
      expect(iy).toBeGreaterThanOrEqual(range.iyMin);
      expect(iy).toBeLessThanOrEqual(range.iyMax);
    }
  });
});
