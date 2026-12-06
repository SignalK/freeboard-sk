import { describe, expect, it } from 'vitest';
import type { CoverageGeometry } from '@dirkwa/s-100/coverage';

import {
  arrowPixels,
  chartInstant,
  drawnNodes,
  frameAt,
  nodeStride,
  waterLevelText
} from './forecast.service';

const times = [
  '2025-11-17T00:15:00Z',
  '2025-11-17T00:30:00Z',
  '2025-11-17T00:45:00Z'
];
const at = (iso: string) => Date.parse(iso);

const grid = (columns: number, rows: number): CoverageGeometry => ({
  kind: 'grid',
  origin: [0, 0],
  spacing: [0.01, 0.01],
  columns,
  rows
});

describe('forecast times', () => {
  it('shows the picked instant, else the present', () => {
    const dim = {
      current: true,
      forecast: true,
      from: times[0],
      to: times[2]
    };
    const now = at('2026-01-01T00:00:00Z');
    expect(chartInstant(dim, times[1], now)).toBe(at(times[1]));
    expect(chartInstant(dim, null, now)).toBe(now);
    expect(chartInstant(undefined, undefined, now)).toBe(now);
  });

  it('takes the nearest time step within half a step of the times', () => {
    expect(frameAt(times, at('2025-11-17T00:20:00Z'))).toBe(0);
    expect(frameAt(times, at('2025-11-17T00:40:00Z'))).toBe(2);
    expect(frameAt(times, at('2025-11-17T00:52:00Z'))).toBe(2);
  });

  it('shows nothing for an instant the forecast does not reach', () => {
    expect(frameAt(times, at('2025-11-17T00:00:00Z'))).toBe(-1);
    expect(frameAt(times, at('2025-11-17T01:00:00Z'))).toBe(-1);
    expect(frameAt([], at(times[0]))).toBe(-1);
  });

  it('shows a single time for an hour either side', () => {
    expect(frameAt([times[0]], at('2025-11-17T01:00:00Z'))).toBe(0);
    expect(frameAt([times[0]], at('2025-11-17T01:30:00Z'))).toBe(-1);
  });
});

describe('forecast nodes', () => {
  it('draws every listed point', () => {
    const points: CoverageGeometry = {
      kind: 'points',
      longitude: new Float64Array(3),
      latitude: new Float64Array(3)
    };
    expect(drawnNodes(points, 1)).toEqual([0, 1, 2]);
    expect(nodeStride(points, 1)).toBe(1);
  });

  it('thins a dense grid evenly to at most the given count', () => {
    expect(drawnNodes(grid(3, 2), 10)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(nodeStride(grid(100, 100), 2500)).toBe(2);
    const nodes = drawnNodes(grid(100, 100), 2500);
    expect(nodes.length).toBe(2500);
    expect(nodes.slice(0, 2)).toEqual([0, 2]);
    expect(nodes[50]).toBe(200);
  });

  it('draws arrows in whole CSS pixels, never too short to show direction', () => {
    expect(arrowPixels(10)).toBe(38);
    expect(arrowPixels(0.02)).toBe(6);
  });
});

describe('water level labels', () => {
  it('marks the trend where it is known', () => {
    expect(waterLevelText('2.6 m', 2)).toBe('2.6 m ↑');
    expect(waterLevelText('2.6 m', 1)).toBe('2.6 m ↓');
    expect(waterLevelText('2.6 m', 3)).toBe('2.6 m →');
    expect(waterLevelText('2.6 m', 0)).toBe('2.6 m');
  });
});
