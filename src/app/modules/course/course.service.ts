import { effect, Injectable, signal } from '@angular/core';

import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { SKResourceService, SKVessel } from '../skresources';
import { CourseData, FBRoute, SKCourseApi, SKPosition } from 'src/app/types';
import type { PointDestination } from '@signalk/server-api';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { followedPointIndex } from '../map/route-point-pick';

/** A course value from the server, or null when it is missing. */
function siNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** When the server moves a followed route on to its next point. */
export const AUTO_ADVANCE_MODES = [
  'either',
  'arrivalCircle',
  'perpendicular',
  'off'
] as const;
export type AutoAdvance = (typeof AUTO_ADVANCE_MODES)[number];

/** A route advance write the server never answers fails, so later ones go out. */
const AUTO_ADVANCE_WRITE_TIMEOUT_MS = 10000;

// ** Signal K course operations
@Injectable({ providedIn: 'root' })
export class CourseService {
  private autoAdvanceTurn = 0;
  private autoAdvanceWrite: Promise<unknown> = Promise.resolve();
  private _courseData = signal<CourseData>({
    dtg: null,
    ttg: null,
    eta: null,
    route: {
      dtg: null,
      ttg: null,
      eta: null
    },
    bearing: { value: null, type: null },
    bearingTrue: null,
    bearingMagnetic: null,
    xte: null,
    vmg: null,
    position: null,
    pointIndex: -1,
    pointTotal: 0,
    arrivalCircle: null,
    startPosition: null,
    pointNames: [],
    activeRoutePoints: [],
    destPointName: ''
  });
  readonly courseData = this._courseData.asReadonly();

  constructor(
    private signalk: SignalKClient,
    private app: AppFacade,
    private skres: SKResourceService
  ) {
    // routes signal handler
    effect(() => {
      if (this.skres.routes()) {
        this.handleRoutesSignal();
      }
    });
  }

  /**
   * @description Set route as active destintation
   * @param id Route identifier
   * @param startPoint Index of point in route to set as the active destination
   * @param reverse Follow route in reverse point order
   * @returns Whether the server accepted the route; a rejection has already
   * been reported to the user.
   */
  public async activateRoute(
    id: string,
    startPoint = 0,
    reverse = false
  ): Promise<boolean> {
    try {
      await firstValueFrom(
        this.signalk.api.putWithContext(
          this.app.skApiVersion,
          'self',
          'navigation/course/activeRoute',
          {
            href: `/resources/routes/${id}`,
            reverse: reverse,
            pointIndex: startPoint,
            arrivalCircle: this.app.config.course.arrivalCircle
          }
        )
      );
      return true;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
  }

  /**
   * @description Set waypoint as nextPoint
   * @param id Waypoint identifier to set as destination.
   */
  public navigateToWaypoint(id: string) {
    this.setDestination(`/resources/waypoints/${id}`);
  }

  /**
   * @description Clear / Cancel destintation
   */
  public clearCourse() {
    this.signalk.api
      .delete(this.app.skApiVersion, `vessels/self/navigation/course`)
      .subscribe(
        (): void => undefined,
        (err: HttpErrorResponse) => {
          this.app.parseHttpErrorResponse(err);
        }
      );
  }

  /**
   * @description Set active destintation
   * @param value resource HREF or Signal K position object
   * @param arrivalCircle radius in metres; the setting when left out
   * @returns Whether the server accepted it; a rejection has already been
   * reported to the user.
   */
  public async setDestination(
    value: SKPosition | string,
    arrivalCircle = this.app.config.course.arrivalCircle
  ): Promise<boolean> {
    let v: PointDestination;
    if (typeof value === 'string') {
      //href
      v = { href: value };
    } else {
      // position
      v = { position: value };
    }
    try {
      await firstValueFrom(
        this.signalk.api.putWithContext(
          this.app.skApiVersion,
          'self',
          'navigation/course/destination',
          Object.assign(v, { arrivalCircle })
        )
      );
      return true;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
  }

  /**
   * @description Restart course
   */
  public courseRestart() {
    this.signalk.api
      .putWithContext(
        this.app.skApiVersion,
        'self',
        'navigation/course/restart',
        null
      )
      .subscribe(
        (): void => undefined,
        (err: HttpErrorResponse) => {
          this.app.parseHttpErrorResponse(err);
        }
      );
  }

  /**
   * @description Refresh route
   */
  public courseRefresh() {
    this.signalk.api
      .putWithContext(
        this.app.skApiVersion,
        'self',
        'navigation/course/activeRoute/refresh',
        null
      )
      .subscribe(
        (): void => undefined,
        (err: HttpErrorResponse) => {
          this.app.parseHttpErrorResponse(err);
        }
      );
  }

  /**
   * @description Reverse course direction
   */
  public courseReverse() {
    this.signalk.api
      .putWithContext(
        this.app.skApiVersion,
        'self',
        'navigation/course/activeRoute/reverse',
        null
      )
      .subscribe(
        (): void => undefined,
        (err: HttpErrorResponse) => {
          this.app.parseHttpErrorResponse(err);
        }
      );
  }

  /**
   * @description Set the arrival circle of the course being followed.
   * @param radius Radius in metres.
   * @returns Whether the server accepted it; a rejection has already been
   * reported to the user.
   */
  public async setArrivalCircle(radius: number): Promise<boolean> {
    try {
      await firstValueFrom(
        this.signalk.api.putWithContext(
          this.app.skApiVersion,
          'self',
          'navigation/course/arrivalCircle',
          { value: radius }
        )
      );
      return true;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
  }

  /**
   * @description Set destination to the route point with the supplied index,
   * along the route's legs: the leg into it starts at the point before it. That
   * keeps an arrival advance on the planned track, even when the vessel passed
   * the point off to one side; to head straight from the vessel, use
   * rejoinRouteAt.
   * @param pointIndex 0 based index of route point.
   */
  public coursePointIndex(pointIndex: number) {
    this.signalk.api
      .putWithContext(
        this.app.skApiVersion,
        'self',
        `navigation/course/activeRoute/pointIndex`,
        {
          value: pointIndex
        }
      )
      .subscribe(
        (): void => undefined,
        (err: HttpErrorResponse) => {
          this.app.parseHttpErrorResponse(err);
        }
      );
  }

  /**
   * @description Rejoin the active route at its point `pointIndex`: head
   * straight there from the vessel, then follow the route on. Setting the point
   * alone measures cross-track error along the route's leg into it; the
   * restart starts that leg at the vessel instead.
   * @param pointIndex 0 based index of the route point, in the order the
   * route is being followed.
   * @returns Whether the server accepted both steps; a rejection has already
   * been reported to the user.
   */
  public async rejoinRouteAt(pointIndex: number): Promise<boolean> {
    try {
      await firstValueFrom(
        this.signalk.api.putWithContext(
          this.app.skApiVersion,
          'self',
          'navigation/course/activeRoute/pointIndex',
          { value: pointIndex }
        )
      );
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
    return this.restartLeg();
  }

  /**
   * @description Start the leg into the point being headed for at the
   * vessel's current position, so cross-track error is measured from there.
   * @returns Whether the server accepted it; a rejection has already been
   * reported to the user.
   */
  public async restartLeg(): Promise<boolean> {
    try {
      await firstValueFrom(
        this.signalk.api.putWithContext(
          this.app.skApiVersion,
          'self',
          'navigation/course/restart',
          null
        )
      );
      return true;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
  }

  /**
   * @description Skip route point `pointIndex`, the one being headed for as
   * the user saw it: head straight for the one after it. Taking the index from
   * the screen rather than the live course means a skip that crosses an
   * arrival re-targets the new point instead of skipping it too.
   */
  public skipRoutePoint(pointIndex: number): Promise<boolean> {
    return this.rejoinRouteAt(pointIndex + 1);
  }

  /**
   * @description Process self vessel course data and update signal(s)
   * @param self vessel
   */
  public parseSelf(self: SKVessel) {
    if (typeof self.courseApi !== 'undefined') {
      this.processCourseData(self.courseApi);
    }
    this.processCourseCalcs(self);
  }

  /** Initialise courseData Signal */
  public initCourseData() {
    this._courseData.update((current) => {
      return {
        dtg: null,
        ttg: null,
        eta: null,
        route: {
          dtg: null,
          ttg: null,
          eta: null
        },
        bearing: { value: null, type: null },
        bearingTrue: null,
        bearingMagnetic: null,
        xte: null,
        vmg: null,
        position: null,
        pointIndex: current.pointIndex,
        pointTotal: 0,
        arrivalCircle: null,
        startPosition: null,
        pointNames: [],
        activeRoutePoints: null,
        destPointName: ''
      };
    });
  }

  /** Update CourseData Signal */
  private processCourseData(value: SKCourseApi) {
    const followed = this.app.data.activeRoute;
    this.processCourseApi(value);
    this.dropHiddenRoute(followed);
  }

  /**
   * The server's route advance setting, or undefined when the server has
   * none or cannot be read.
   */
  async getAutoAdvance(): Promise<AutoAdvance | undefined> {
    try {
      const course = (await firstValueFrom(
        this.signalk.api.get(
          this.app.skApiVersion,
          'vessels/self/navigation/course'
        )
      )) as { autoAdvance?: unknown } | null;
      return AUTO_ADVANCE_MODES.find((m) => m === course?.autoAdvance);
    } catch {
      return undefined;
    }
  }

  /**
   * Sets the server's route advance. Choices go out one at a time, from every
   * Settings dialog alike, and a choice still waiting when a newer one is made
   * is never sent, so the server ends on the newest. Resolves to whether the
   * server took the choice, or undefined for one a newer choice replaced.
   */
  setAutoAdvance(mode: AutoAdvance): Promise<boolean | undefined> {
    const turn = ++this.autoAdvanceTurn;
    const write = this.autoAdvanceWrite.then(() =>
      turn === this.autoAdvanceTurn ? this.putAutoAdvance(mode) : undefined
    );
    this.autoAdvanceWrite = write;
    return write;
  }

  private async putAutoAdvance(mode: AutoAdvance): Promise<boolean> {
    try {
      await firstValueFrom(
        this.signalk.api
          .putWithContext(
            this.app.skApiVersion,
            'self',
            'navigation/course/autoAdvance',
            { value: mode }
          )
          .pipe(timeout(AUTO_ADVANCE_WRITE_TIMEOUT_MS))
      );
      return true;
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return false;
    }
  }

  /**
   * A route hidden while it was followed leaves the map once another route,
   * or none, is followed.
   */
  private dropHiddenRoute(followed: string | null) {
    if (
      followed &&
      followed !== this.app.data.activeRoute &&
      this.skres.selectionIsFiltered('routes') &&
      !this.skres.selectionHas('routes', followed)
    ) {
      this.skres.routeRemove([followed]);
    }
  }

  private processCourseApi(value: SKCourseApi) {
    const clearCourse = (value: CourseData) => {
      value.position = null;
      value.startPosition = null;
      this.app.data.activeWaypoint = null;
      return clearRoute(value);
    };

    const clearRoute = (value: CourseData) => {
      value.pointIndex = -1;
      value.pointTotal = 0;
      value.pointNames = [];
      value.destPointName = '';
      this.app.data.activeRoute = null;
      this.app.data.activeRouteReversed = false;
      return value;
    };

    if (!value) {
      // clear course data signal
      this._courseData.update((current: CourseData) => {
        return Object.assign({}, clearCourse(current));
      });
      return;
    }

    let c = Object.assign({}, this._courseData());

    // navData.arrivalCircle
    if (typeof value.arrivalCircle !== 'undefined') {
      c.arrivalCircle = value.arrivalCircle;
    }

    if (!value.nextPoint || !value.previousPoint) {
      // no destination or source location
      c = clearCourse(c);
    }

    if (value.nextPoint && value.previousPoint) {
      // navData.startPosition
      c.startPosition = value?.previousPoint?.position
        ? [
            value.previousPoint.position.longitude,
            value.previousPoint.position.latitude
          ]
        : null;

      // navData.position
      c.position = value?.nextPoint?.position
        ? [
            value.nextPoint.position.longitude,
            value.nextPoint.position.latitude
          ]
        : null;

      // wpt / route hrefs
      if (value?.nextPoint.href) {
        const wptHref = value.nextPoint.href.split('/');
        this.app.data.activeWaypoint = wptHref[wptHref.length - 1];
        const wpt = this.skres.fromCache(
          'waypoints',
          this.app.data.activeWaypoint
        );
        // The cache holds hidden waypoints too: show one that is hidden.
        if (!wpt?.[2]) {
          this.skres.waypointAddFromServer([this.app.data.activeWaypoint]);
        }
      } else {
        this.app.data.activeWaypoint = null;
      }
    }

    // navData.activeRoute
    if (!value.activeRoute) {
      c = clearRoute(c);
    } else {
      if (value?.activeRoute.href) {
        c.destPointName = '';
        const rteHref = value.activeRoute.href.split('/');
        this.app.data.activeRoute = rteHref[rteHref.length - 1];

        this.app.data.activeWaypoint = null;
        c.pointIndex = value.activeRoute.pointIndex ?? -1;
        c.pointTotal = value.activeRoute.pointTotal ?? 0;
        this.app.data.activeRouteReversed = !value?.activeRoute.reverse
          ? false
          : value?.activeRoute.reverse;

        const rte = this.skres.fromCache('routes', this.app.data.activeRoute);
        if (!rte) {
          // The refresh shows the followed route even when it is hidden, and
          // leaves the selection alone, so a hide still holds once following
          // ends.
          this.skres.refreshRoutes();
          // handleRouteSignal() updates activeRoute point details from cache
        } else {
          this.updateActiveRoutePointDetails(c, rte);
        }
      } else {
        this.app.data.activeRoute = null;
      }
    }
    this._courseData.update(() => c);
  }

  /**
   * @description Process course calcValues into navData
   * @param v self vessel
   */
  private processCourseCalcs(v: SKVessel) {
    const c = Object.assign({}, this._courseData());

    // ** process preferred course data **
    // Distances and bearings stay in SI units (m, rad); the route bar formats
    // them through formatValueForDisplay() for the user's unit preferences.
    if (typeof v.courseCalcs.crossTrackError !== 'undefined') {
      c.xte = siNumber(v.courseCalcs.crossTrackError);
    }

    if (typeof v.courseCalcs.bearingTrue !== 'undefined') {
      c.bearingTrue = siNumber(v.courseCalcs.bearingTrue);
      if (!this.app.useMagnetic) {
        c.bearing.value = c.bearingTrue;
        c.bearing.type = 'T';
      }
    }

    if (typeof v.courseCalcs.bearingMagnetic !== 'undefined') {
      c.bearingMagnetic = siNumber(v.courseCalcs.bearingMagnetic);
      if (this.app.useMagnetic) {
        c.bearing.value = c.bearingMagnetic;
        c.bearing.type = 'M';
      }
    }

    if (typeof v.courseCalcs.velocityMadeGood !== 'undefined') {
      c.vmg = v.courseCalcs.velocityMadeGood;
    }

    if (typeof v.courseCalcs.distance !== 'undefined') {
      c.dtg = siNumber(v.courseCalcs.distance);
    }

    if (typeof v.courseCalcs['route.distance'] !== 'undefined') {
      c.route.dtg = siNumber(v.courseCalcs['route.distance']);
    }

    // The server sends null while the vessel isn't closing on the point
    // (VMG <= 0), which is no time to go rather than 0 minutes.
    if (typeof v.courseCalcs.timeToGo !== 'undefined') {
      const ttg = v.courseCalcs.timeToGo;
      c.ttg = typeof ttg === 'number' ? ttg / 60 : null;
    }

    if (typeof v.courseCalcs['route.timeToGo'] !== 'undefined') {
      const ttg = v.courseCalcs['route.timeToGo'];
      c.route.ttg = typeof ttg === 'number' ? ttg / 60 : null;
    }

    if (typeof v.courseCalcs.estimatedTimeOfArrival !== 'undefined') {
      if (v.courseCalcs.estimatedTimeOfArrival !== null) {
        const d: Date | null = new Date(v.courseCalcs.estimatedTimeOfArrival);
        c.eta = d instanceof Date && !isNaN(d.valueOf()) ? d : null;
      } else {
        c.eta = null;
      }
    }

    if (typeof v.courseCalcs['route.estimatedTimeOfArrival'] !== 'undefined') {
      if (v.courseCalcs['route.estimatedTimeOfArrival'] !== null) {
        const d: Date | null = new Date(
          v.courseCalcs['route.estimatedTimeOfArrival']
        );
        c.route.eta = d instanceof Date && !isNaN(d.valueOf()) ? d : null;
      } else {
        c.route.eta = null;
      }
    }

    this._courseData.update(() => c);
  }

  /**
   * @description Update NavData with active route point details
   * @param rte Active Route
   */
  private updateActiveRoutePointDetails(c: CourseData, rte: FBRoute) {
    c.activeRoutePoints = rte[1].feature.geometry.coordinates;

    const coordinatesMeta = rte[1].feature.properties?.coordinatesMeta;
    if (Array.isArray(coordinatesMeta)) {
      c.pointNames = coordinatesMeta.map((pt) => {
        return pt?.name ?? '';
      });
      if (c.pointIndex !== -1 && c.pointIndex < c.pointNames.length) {
        // Point names are in the order the route is stored.
        c.destPointName =
          c.pointNames[
            followedPointIndex(
              c.pointIndex,
              c.activeRoutePoints.length,
              this.app.data.activeRouteReversed
            )
          ];
      }
    }
    // is route circular?
    const coords = rte[1].feature.geometry.coordinates;
    this.app.data.activeRouteCircular =
      coords[0][0] === coords[coords.length - 1][0] &&
      coords[0][1] === coords[coords.length - 1][1]
        ? true
        : false;
  }

  /**
   * @description Handle routes() signal to update activeRoute point details
   */
  private handleRoutesSignal() {
    if (!this.app.data.activeRoute) {
      return;
    }
    const rte = this.skres.fromCache('routes', this.app.data.activeRoute);
    if (rte) {
      const c = this._courseData();
      this.updateActiveRoutePointDetails(c, rte);
      this._courseData.update(() => c);
    }
  }
}
