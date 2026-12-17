import {
  DestroyRef,
  effect,
  inject,
  Injectable,
  untracked
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SignalKClient } from 'signalk-client-angular';
import type { CourseInfo } from '@signalk/server-api';
import type { Position } from 'src/app/types';

import { AppFacade } from 'src/app/app.facade';
import { FBRoute } from 'src/app/types';
import { InfoPanelFacade } from 'src/app/modules/info-panel/info-panel.facade';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import { RouteBufferRegistry } from 'src/app/modules/plotterext/route-buffer.registry';
import { SKResourceService } from 'src/app/modules/skresources/resources.service';
import { SKRoute } from 'src/app/modules/skresources/resource-classes';
import { CourseService } from './course.service';
import {
  canEndRouteAt,
  followedRouteUpTo,
  isTemporaryRoute,
  routeIdFromHref,
  samePoints,
  TEMPORARY_ROUTE_NAME,
  TemporaryRouteMarker,
  temporaryRouteMarker,
  temporaryRoutesToDelete,
  withLegStart
} from './temporary-route';

/** Where the leg being steered starts, when a rejoin or skip started it at
 *  the vessel rather than at a route point. */
function vesselLegStart(course: CourseInfo): Position | null {
  const previous = course.previousPoint;
  return previous?.type === 'VesselPosition'
    ? [previous.position.longitude, previous.position.latitude]
    : null;
}

function samePosition(a: Position | null, b: Position | null): boolean {
  return a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);
}

/** Shown when the leg was started anew while End here stored its copy, so the
 *  route was not shortened and the course followed is the one set since. */
export const LEG_MOVED_MESSAGE =
  'The route was not shortened: the leg changed meanwhile. Check the active route, then try End here again.';

/** How often temporary routes are checked for expiry during a session. */
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Starts a drawn route without the user saving it first, and deletes stored
 * temporary routes again as `temporaryRoutesToDelete` decides (see
 * `temporary-route.ts`).
 */
@Injectable({ providedIn: 'root' })
export class TemporaryRouteService {
  private app = inject(AppFacade);
  private signalk = inject(SignalKClient);
  private skres = inject(SKResourceService);
  private course = inject(CourseService);
  private plotterExt = inject(PlotterExtensionService);
  private routeBuffers = inject(RouteBufferRegistry);
  private infoPanel = inject(InfoPanelFacade);

  private activeRoute: string | null = null;
  /** Deletes in flight, so overlapping triggers don't repeat one. */
  private readonly deleting = new Set<string>();
  /** Routes the server would not let this user delete. Such a refusal
   *  repeats every time, so it is not retried this session; any other failure
   *  is retried by the next sweep. */
  private readonly refused = new Set<string>();

  constructor() {
    effect(() => {
      this.course.courseData();
      const current = this.app.data.activeRoute ?? null;
      untracked(() => {
        const previous = this.activeRoute;
        this.activeRoute = current;
        if (previous && previous !== current) {
          this.release(previous);
        }
      });
    });
    // The most recent temporary route expires a day after it stops being
    // followed, which can fall in the middle of a long session.
    const timer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /**
   * Delete the temporary routes that are due, including ones left behind
   * while no Freeboard was open. Call on connecting to the server.
   */
  async sweep() {
    const state = await this.serverState();
    if (state) {
      await this.deleteRoutes(
        temporaryRoutesToDelete(state.routes, state.active, Date.now())
      );
    }
  }

  /** Whether `id` is a drawn route that has never been saved. */
  isDraft(id: string): boolean {
    const buffer = this.routeBuffers.get(id);
    return !!buffer && !buffer.saved;
  }

  /**
   * Store the drawn route `bufferId` as a temporary route and follow it from
   * `pointIndex`. Resolves with the stored route's id, or null if it could not
   * be stored or the server would not follow it.
   */
  async start(bufferId: string, pointIndex = 0): Promise<string | null> {
    const buffer = this.routeBuffers.get(bufferId);
    if (!buffer || buffer.saved) {
      return null;
    }
    let saved: { href: string } | null;
    try {
      saved = await this.plotterExt.saveBuffer(bufferId, {
        name: buffer.name || TEMPORARY_ROUTE_NAME,
        temporary: true
      });
    } catch {
      // saveBuffer has already reported the server error.
      return null;
    }
    if (!saved) {
      return null;
    }
    if (!(await this.course.activateRoute(saved.href, pointIndex))) {
      // Not followed after all: remove the stored copy and hand the drawing
      // back as a draft, so it can be started again or saved. If the copy
      // stays, it is the drawing: START on it retries, a sweep removes it.
      const deleted = await this.deleteUnlessActive([saved.href]);
      if (deleted.includes(saved.href)) {
        this.routeBuffers.create({
          name: buffer.name ?? undefined,
          description: buffer.description ?? undefined,
          points: buffer.points
        });
        if (this.infoPanelShows(bufferId)) {
          this.infoPanel.close();
        }
      }
      return null;
    }
    if (this.infoPanelShows(bufferId)) {
      // Point the panel at the stored route so it offers STOP, not START.
      this.infoPanel.open('routes', saved.href);
    }
    // The new route replaces the previous temporary route.
    this.sweep();
    return saved.href;
  }

  /**
   * Follow active route `routeId` only up to its point `endIndex`, counted in
   * the order it is followed like `nextIndex`, the point being headed for as
   * the user saw it. The Course API always follows a route to its last point,
   * so a temporary copy that ends there is followed instead, from that point;
   * the stored route is left as it is. Nothing is followed if the route or
   * the course is no longer the one the user saw: another client, or an
   * arrival, may change them meanwhile. Both are checked against the server,
   * the route before it is copied and the course again just before the copy
   * is followed. A leg that a rejoin or skip started at the vessel keeps its
   * start: the copy gets that position as a point of its own and is followed
   * from there, since following a route from a point starts the leg at the
   * point before it. Resolves with the copy's id, or null if it was not
   * followed.
   */
  async endActiveRouteAt(
    routeId: string,
    nextIndex: number,
    endIndex: number
  ): Promise<string | null> {
    const reversed = this.app.data.activeRouteReversed;
    const unchanged = () =>
      this.app.data.activeRoute === routeId &&
      this.app.data.activeRouteReversed === reversed &&
      this.course.courseData().pointIndex === nextIndex;
    const shown = this.skres.fromCache('routes', routeId)?.[1];
    if (!shown || !unchanged()) {
      return null;
    }
    let route: SKRoute;
    try {
      route = await this.skres.fromServer('routes', routeId);
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return null;
    }
    const coordinates = route.feature.geometry.coordinates;
    if (
      !samePoints(coordinates, shown.feature.geometry.coordinates) ||
      !canEndRouteAt(endIndex, nextIndex, coordinates.length)
    ) {
      return null;
    }
    const course = await this.followedCourse(routeId, nextIndex, reversed);
    if (!course) {
      return null;
    }
    let points = followedRouteUpTo(coordinates, endIndex, reversed);
    const meta = route.feature.properties?.coordinatesMeta;
    let pointsMeta =
      Array.isArray(meta) && meta.length === coordinates.length
        ? followedRouteUpTo(meta, endIndex, reversed)
        : undefined;
    const endName = pointsMeta?.[endIndex]?.name || `point ${endIndex + 1}`;
    const legStart = vesselLegStart(course);
    let startIndex = nextIndex;
    if (legStart) {
      ({ coordinates: points, meta: pointsMeta } = withLegStart(
        points,
        pointsMeta,
        nextIndex,
        legStart
      ));
      startIndex = nextIndex + 1;
    }
    const [, copy] = this.skres.buildRoute(points);
    const properties = (copy.feature.properties ??= {});
    if (pointsMeta) {
      properties.coordinatesMeta = pointsMeta;
    }
    properties.temporary = {
      ...temporaryRouteMarker(new Date()),
      // A temporary source would otherwise be swept as soon as the copy,
      // the newer temporary route, is stored.
      ...(isTemporaryRoute(route) ? { source: routeId } : {})
    };
    copy.name = `${route.name || TEMPORARY_ROUTE_NAME} → ${endName}`;
    copy.description = route.description ?? '';

    let copyId: string | null;
    try {
      copyId = (await this.skres.postToServer('routes', copy)).id ?? null;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return null;
    }
    if (!copyId) {
      return null;
    }
    this.skres.selectionAdd('routes', copyId);
    const current = unchanged()
      ? await this.followedCourse(routeId, nextIndex, reversed)
      : null;
    const legMoved =
      !!current && !samePosition(vesselLegStart(current), legStart);
    if (
      !current ||
      legMoved ||
      !(await this.course.activateRoute(copyId, startIndex))
    ) {
      if (legMoved) {
        this.app.showMessage(LEG_MOVED_MESSAGE);
      }
      await this.deleteUnlessActive([copyId]);
      return null;
    }
    if (this.infoPanelShows(routeId)) {
      this.infoPanel.open('routes', copyId);
    }
    this.sweep();
    return copyId;
  }

  /**
   * `id` stopped being this client's active route. A temporary route that is
   * kept is stamped with when it stopped; one that is due is deleted along
   * with any other temporary route that is due.
   */
  private async release(id: string) {
    let route = this.skres.fromCache('routes', id)?.[1];
    if (!route) {
      try {
        route = await this.skres.fromServer('routes', id);
      } catch {
        return;
      }
    }
    if (!isTemporaryRoute(route)) {
      return;
    }
    const state = await this.serverState();
    const stored = state?.routes.find(([rid]) => rid === id);
    if (!state || !stored || id === state.active) {
      return;
    }
    // Stamping it before deciding also lifts the grace period, which only
    // protects routes that have never been followed.
    const marker = stored[1].feature.properties?.['temporary'] as
      TemporaryRouteMarker | undefined;
    if (!marker) {
      return;
    }
    marker.released = new Date().toISOString();
    const due = temporaryRoutesToDelete(state.routes, state.active, Date.now());
    if (!due.includes(id)) {
      try {
        await this.skres.putToServer('routes', id, stored[1]);
      } catch (err) {
        this.app.debug(`temporary route ${id} not stamped`, err);
      }
    }
    await this.deleteRoutes(due);
  }

  /**
   * Every stored route and the route the server is following. The local
   * course state can be reset while the course is unchanged (a reconnect,
   * switching the active vessel), so the server decides what is active. The
   * full list is read because routes the user has not selected are not among
   * the displayed routes.
   */
  private async serverState(): Promise<{
    routes: FBRoute[];
    active: string | null;
  } | null> {
    try {
      const [routes, active] = await Promise.all([
        this.skres.listFromServer<FBRoute>('routes'),
        this.serverActiveRoute()
      ]);
      return { routes, active };
    } catch (err) {
      this.app.debug('temporary routes: server state unavailable', err);
      return null;
    }
  }

  private infoPanelShows(id: string): boolean {
    return this.infoPanel.item()?.id === id;
  }

  /** Delete `ids` unless the server reports one as the active route. */
  private async deleteUnlessActive(ids: string[]): Promise<string[]> {
    let active: string | null;
    try {
      active = await this.serverActiveRoute();
    } catch (err) {
      this.app.debug('temporary routes: course unavailable', err);
      return [];
    }
    return this.deleteRoutes(ids.filter((id) => id !== active));
  }

  /** Delete routes; resolves with the ids that were deleted. */
  private async deleteRoutes(ids: string[]): Promise<string[]> {
    const deleted: string[] = [];
    const pending = ids.filter(
      (id) => !this.deleting.has(id) && !this.refused.has(id)
    );
    pending.forEach((id) => this.deleting.add(id));
    for (const id of pending) {
      try {
        await this.skres.deleteFromServer('routes', id);
        deleted.push(id);
        this.skres.selectionRemove('routes', id);
        if (this.infoPanelShows(id)) {
          this.infoPanel.close();
        }
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403) {
          this.refused.add(id);
        }
        this.app.debug(`temporary route ${id} not deleted`, err);
      } finally {
        this.deleting.delete(id);
      }
    }
    return deleted;
  }

  /** The server's course while it follows `routeId` from `nextIndex` in
   *  that direction, otherwise null, also when it cannot be read. */
  private async followedCourse(
    routeId: string,
    nextIndex: number,
    reversed: boolean
  ): Promise<CourseInfo | null> {
    try {
      const course = await this.serverCourse();
      const active = course?.activeRoute;
      return routeIdFromHref(active?.href) === routeId &&
        active?.pointIndex === nextIndex &&
        !!active?.reverse === reversed
        ? course
        : null;
    } catch (err) {
      this.app.debug('end route: course unavailable', err);
      return null;
    }
  }

  private async serverCourse(): Promise<CourseInfo | null> {
    return (await firstValueFrom(
      this.signalk.api.get(
        this.app.skApiVersion,
        'vessels/self/navigation/course'
      )
    )) as CourseInfo | null;
  }

  private async serverActiveRoute(): Promise<string | null> {
    return routeIdFromHref((await this.serverCourse())?.activeRoute?.href);
  }
}
