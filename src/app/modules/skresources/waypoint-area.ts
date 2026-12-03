// Loading waypoints by area. A waypoint source can hold tens of thousands of
// waypoints, or answer only queries by position, so Freeboard reads such a
// "large" provider one area at a time around the map centre, and every other
// provider in full. What has been loaded stays in the cache for the session.

import { GeoUtils } from 'src/app/lib/geoutils';
import type { Position, WaypointResource } from 'src/app/types';
import type { FBRoute } from 'src/app/types/resources/freeboard';

/**
 * A provider holding more waypoints than this is large. The probe asks for
 * one more, so a small provider's probe is its whole store.
 */
export const LARGE_PROVIDER_COUNT = 500;

/**
 * The least distance (m) asked for around the centre. At a high zoom the view
 * is small, and an area this size saves a request on every short pan.
 */
export const MIN_AREA_RADIUS = 10000;

/**
 * The most distance (m) asked for around the centre. A view zoomed out near
 * the minimum zoom is wider than this, and covering it would read a dense
 * provider's whole region in one request; the centre is covered instead.
 */
export const MAX_AREA_RADIUS = 100000;

/** How long (ms) before a provider whose area request failed is asked again. */
export const AREA_RETRY_MS = 30000;

/** Waypoints asked for by id at once; the rest wait for these. */
export const BY_ID_BATCH = 8;

/** How a provider's waypoints are loaded. */
export type WaypointLoadMode = 'full' | 'area';

/** A provider's setting: detected automatically, or set by the user. */
export type WaypointLoadOverride = 'auto' | WaypointLoadMode;

/** A waypoint provider, as the settings show it. */
export interface WaypointProviderInfo {
  id: string;
  /** What a probe detected, when the provider has been probed. */
  detected?: WaypointLoadMode;
  /** How its waypoints are loaded now. */
  mode: WaypointLoadMode;
  /** How many waypoints it holds, when loaded in full. */
  count?: number;
  /** Its last load failed. */
  failed?: boolean;
}

/** When a waypoint read started: the delta count, and its read number. */
export interface WaypointRead {
  since: number;
  read: number;
}

/** The outcome of a waypoint refresh. */
export interface WaypointRefresh {
  /** Every provider answered. */
  ok: boolean;
  /** The cache holds every stored waypoint: each provider read in full. */
  complete: boolean;
}

/**
 * A probe's answer: how many waypoints a `limit=N+1` list returned, or
 * `'rejected'` when the provider refused a list with no area.
 */
export type ProbeResult = number | 'rejected';

/** The mode a probe detects: large by count or by refusal, else full. */
export function classifyProbe(
  probe: ProbeResult,
  limit = LARGE_PROVIDER_COUNT
): WaypointLoadMode {
  return probe === 'rejected' || probe > limit ? 'area' : 'full';
}

/** The mode a provider is loaded in: the user's override, else the detected. */
export function loadModeOf(
  detected: WaypointLoadMode | undefined,
  override: WaypointLoadOverride | undefined
): WaypointLoadMode {
  return override === 'full' || override === 'area'
    ? override
    : (detected ?? 'full');
}

/** The query that probes a provider and, for a small one, loads it. */
export function probeQuery(
  provider: string,
  limit = LARGE_PROVIDER_COUNT
): string {
  return `provider=${encodeURIComponent(provider)}&limit=${limit + 1}`;
}

/** The area loaded around `center`: a square of half-width `radius` (m). */
export interface WaypointArea {
  center: Position;
  radius: number;
}

/** The query that loads one area of a provider. */
export function areaQuery(provider: string, area: WaypointArea): string {
  const [lon, lat] = area.center;
  return (
    `provider=${encodeURIComponent(provider)}` +
    `&position=[${lon},${lat}]&distance=${Math.ceil(area.radius)}`
  );
}

/** The map view an area is loaded for. */
export interface WaypointView {
  center: Position;
  zoom: number;
  /** Distance (m) from the centre to a corner of the view. */
  halfDiagonal: number;
}

/**
 * The area to load for a view, or null when nothing needs loading.
 *
 * - Below `minZoom` nothing is loaded, so a world view never asks a large
 *   provider for everything. What is loaded already stays.
 * - The radius is twice the view's half-diagonal, within MIN_AREA_RADIUS
 *   and MAX_AREA_RADIUS, so the loaded area still covers the view until the
 *   centre has moved half the radius. That move, or a zoom out that needs a
 *   larger area than the one loaded, loads again around the new centre.
 */
export function areaToLoad(
  view: WaypointView,
  loaded: WaypointArea | null,
  minZoom: number
): WaypointArea | null {
  if (view.zoom < minZoom) {
    return null;
  }
  const area = {
    center: view.center,
    radius: Math.min(
      MAX_AREA_RADIUS,
      Math.max(MIN_AREA_RADIUS, 2 * view.halfDiagonal)
    )
  };
  if (!loaded || area.radius > loaded.radius) {
    return area;
  }
  const moved = GeoUtils.distanceTo(loaded.center, view.center);
  return moved >= loaded.radius / 2 ? area : null;
}

/**
 * Whether a delta value is a whole waypoint, rather than part of one (a
 * position alone, say): a GeoJSON Feature with a Point geometry.
 */
export function isWaypointValue(value: unknown): value is WaypointResource {
  const feature = (
    value as {
      feature?: {
        type?: unknown;
        geometry?: { type?: unknown; coordinates?: unknown };
      };
    } | null
  )?.feature;
  const coords = feature?.geometry?.coordinates;
  return (
    feature?.type === 'Feature' &&
    feature.geometry?.type === 'Point' &&
    Array.isArray(coords) &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  );
}

/** The waypoint id an href such as `/resources/waypoints/<id>` points at. */
export function waypointIdOf(href: unknown): string | undefined {
  if (typeof href !== 'string') {
    return undefined;
  }
  const m = href.match(/\/resources\/waypoints\/([^/?#]+)\/?$/);
  return m ? m[1] : undefined;
}

/**
 * The waypoints loaded whatever their provider, distance or zoom: the active
 * waypoint (the destination), and the waypoints that a displayed route links
 * to by `href`. Both are drawn, or named, wherever the map is.
 */
export function alwaysLoadedWaypointIds(
  activeWaypoint: string | null | undefined,
  routes: readonly FBRoute[]
): Set<string> {
  const ids = new Set<string>();
  if (activeWaypoint) {
    ids.add(activeWaypoint);
  }
  for (const [, route, shown] of routes) {
    if (!shown) {
      continue;
    }
    const meta = route.feature?.properties?.coordinatesMeta;
    if (!Array.isArray(meta)) {
      continue;
    }
    for (const point of meta) {
      const id = waypointIdOf((point as { href?: unknown })?.href);
      if (id) {
        ids.add(id);
      }
    }
  }
  return ids;
}
