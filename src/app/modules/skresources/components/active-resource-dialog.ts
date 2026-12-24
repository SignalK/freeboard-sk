import { Component, HostListener, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  MatBottomSheetRef,
  MAT_BOTTOM_SHEET_DATA
} from '@angular/material/bottom-sheet';
import {
  CdkDragDrop,
  moveItemInArray,
  CdkDrag,
  CdkDragHandle,
  CdkDragPlaceholder,
  CdkDropList
} from '@angular/cdk/drag-drop';
import { FBRoute, Position } from 'src/app/types';
import { AppFacade } from 'src/app/app.facade';

import { GeoUtils } from 'src/app/lib/geoutils';
import { SKResourceService } from '../resources.service';
import { CourseService } from '../../course';
import { Convert } from 'src/app/lib/convert';
import { RouteBufferRegistry } from '../../plotterext/route-buffer.registry';
import {
  buildRoutePoints,
  editsRouteBuffer,
  PointMeta
} from './route-reorder.util';
import { isUndoKeyEvent } from 'src/app/lib/undo-keys';
import { routePointsMeta } from './route-points-meta.util';
import { followedPointIndex } from '../../map/route-point-pick';

/** A route's point order as the Points sheet shows it. */
interface PointOrder {
  points: Array<Position>;
  pointMeta: Array<{ name: string; description: string }>;
  coordsMeta?: Array<PointMeta>;
}

@Component({
  selector: 'ap-dest-modal',
  imports: [
    CommonModule,
    MatTooltipModule,
    MatIconModule,
    MatCardModule,
    MatButtonModule,
    MatToolbarModule,
    CdkDrag,
    CdkDragHandle,
    CdkDragPlaceholder,
    CdkDropList
  ],
  template: `
    <div class="_ap-dest" style="display:flex;flex-direction:column;">
      <div>
        <mat-toolbar style="background-color: transparent">
          <span>
            @if (!data.noButtons) {
              @if (showClearButton()) {
                <button
                  mat-button
                  (click)="deactivate()"
                  [matTooltip]="clearButtonText"
                >
                  <mat-icon>stop</mat-icon>
                  Stop Navigating
                </button>
              } @else {
                <button
                  mat-raised-button
                  (click)="startAt()"
                  [disabled]="saving()"
                  matTooltip="Start at nearest point."
                >
                  <mat-icon>near_me</mat-icon>
                  Start
                </button>
              }
            }
          </span>
          <span
            style="flex: 1 1 auto; padding-left:20px;text-align:center;text-overflow: ellipsis;white-space: nowrap; overflow: hidden;"
          >
            {{ data.title }}
          </span>
          <span>
            @if (!readOnly && canUndo()) {
              <button
                mat-icon-button
                (click)="undo()"
                [disabled]="saving()"
                matTooltip="Undo re-order"
                matTooltipPosition="below"
              >
                <mat-icon>undo</mat-icon>
              </button>
            }
            <button
              mat-icon-button
              (click)="close()"
              matTooltip="Close"
              matTooltipPosition="below"
            >
              <mat-icon>keyboard_arrow_down</mat-icon>
            </button>
          </span>
        </mat-toolbar>
      </div>

      <div
        style="flex: 1 1 auto;position:relative;overflow:hidden;min-height:200px;"
      >
        <div
          style="top:0;left:0;right:0;bottom:0;position:absolute;
                    overflow:auto;"
          cdkDropList
          (cdkDropListDropped)="drop($event)"
        >
          @for (pt of points; track pt; let i = $index) {
            <mat-card cdkDrag [cdkDragDisabled]="readOnly || saving()">
              <mat-card-content style="padding:3px;">
                <div class="point-drop-placeholder" *cdkDragPlaceholder></div>

                <div
                  style="display:flex;"
                  [style.cursor]="
                    points.length > 1 && selIndex() !== -1
                      ? 'pointer'
                      : 'initial'
                  "
                >
                  <div style="width:35px;">
                    @if (selIndex() === i) {
                      <mat-icon class="icon-warn"> flag </mat-icon>
                    } @else {
                      @if (!data.noButtons) {
                        <button
                          mat-icon-button
                          matTooltip="Go to"
                          (click)="startAt(i)"
                          [disabled]="saving()"
                        >
                          <mat-icon> near_me </mat-icon>
                        </button>
                      }
                    }
                  </div>
                  <div style="flex: 1 1 auto;">
                    <div style="display:flex;">
                      <div class="key-label"></div>
                      <div
                        style="flex: 1 1 auto;font-weight:bold;"
                        [innerText]="pointMeta[i].name"
                      ></div>
                    </div>

                    @if (pointMeta[i].description) {
                      <div style="display:flex;">
                        <div class="key-label">Desc:</div>
                        <div
                          style="flex: 1 1 auto;"
                          [innerText]="pointMeta[i].description"
                        ></div>
                      </div>
                    }

                    <div style="display:flex;">
                      <div class="key-label"></div>
                      <div style="flex: 1 1 auto;font-style:italic">
                        <span [innerText]="legs[i].bearing"></span>
                        &nbsp;
                        <span [innerText]="legs[i].distance"></span>
                      </div>
                    </div>
                  </div>
                  @if (!readOnly && data.type === 'route') {
                    <div
                      cdkDragHandle
                      matTooltip="Drag to re-order points"
                      style="cursor:grab"
                    >
                      <mat-icon>drag_indicator</mat-icon>
                    </div>
                  }
                </div>
              </mat-card-content>
            </mat-card>
          }
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      ._ap-dest {
        font-family: arial;
        min-width: 300px;
      }
      ._ap-dest .key-label {
        width: 20px;
        font-weight: bold;
      }
      ._ap-dest .selected {
        background-color: silver;
      }
      .point-drop-placeholder {
        background: #ccc;
        border: dotted 3px #999;
        min-height: 60px;
        transition: transform 250ms cubic-bezier(0, 0, 0.2, 1);
      }
      .cdk-drag-preview {
        box-sizing: border-box;
        border-radius: 4px;
        box-shadow:
          0 5px 5px -3px rgba(0, 0, 0, 0.2),
          0 8px 10px 1px rgba(0, 0, 0, 0.14),
          0 3px 14px 2px rgba(0, 0, 0, 0.12);
      }
    `
  ]
})
export class ActiveResourcePropertiesModal implements OnInit {
  protected points: Array<Position> = [];
  protected pointMeta: Array<{ name: string; description: string }> = [];
  protected legs: { bearing: string; distance: string }[] = [];
  protected selIndex = signal<number>(-1);
  protected clearButtonText = 'Stop Navigating';
  protected showClearButton = signal<boolean>(false);
  protected readOnly = false;
  protected closestPoint = signal<number>(-1);
  protected canUndo = signal<boolean>(false);
  /** The order before each re-order made in this sheet, newest last. */
  private reorderUndoStack: Array<PointOrder> = [];
  /**
   * The sheet's own copy of the route's `coordinatesMeta`. For a stored route
   * that array is the cached route's, and the save takes its rollback copy from
   * the cache, so the sheet must not change it before the save does.
   */
  private coordsMeta?: Array<PointMeta>;
  /**
   * True while a stored route's new order is being saved. Re-orders and Undo
   * wait for it, so a failed save has only its own change to put back. Start
   * and Go to wait too: they send the server a point number, which means a
   * different point until the server has the order shown.
   */
  protected saving = signal<boolean>(false);

  protected app = inject(AppFacade);
  protected modalRef = inject(MatBottomSheetRef<ActiveResourcePropertiesModal>);
  protected course = inject(CourseService);
  protected skres = inject(SKResourceService);
  protected routeBuffers = inject(RouteBufferRegistry);
  protected data = inject<{
    title: string;
    type: string;
    resource: FBRoute;
    noButtons: boolean;
  }>(MAT_BOTTOM_SHEET_DATA);

  constructor() {}

  ngOnInit() {
    if (
      this.data.resource[1].feature &&
      this.data.resource[1].feature.geometry.coordinates
    ) {
      if (this.data.type === 'route') {
        this.points =
          this.data.resource[1].feature.geometry.coordinates.slice();
        this.legs = this.getLegs();

        this.data.title = this.data.resource[1].name
          ? `${this.data.resource[1].name} Points`
          : 'Route Points';

        if (this.data.resource[0] === this.app.data.activeRoute) {
          // The points are listed in the order the route is stored.
          const { pointIndex } = this.course.courseData();
          this.selIndex.set(
            pointIndex < 0
              ? -1
              : followedPointIndex(
                  pointIndex,
                  this.points.length,
                  this.app.data.activeRouteReversed
                )
          );
          this.showClearButton.set(true);
        }
        this.readOnly =
          this.data.resource[1].feature.properties?.readOnly ?? false;
        this.coordsMeta =
          this.data.resource[1].feature.properties?.coordinatesMeta?.slice();
        this.pointMeta = this.getPointsMeta();
      }
    }
  }

  getLegs() {
    const pos = this.app.data.vessels.self.position;
    return GeoUtils.routeLegs(this.points, pos ?? undefined).map((l) => {
      return {
        bearing: this.app.formatValueForDisplay(l.bearing, 'deg'),
        distance: this.app.formatValueForDisplay(l.distance, 'm')
      };
    });
  }

  getPointsMeta() {
    return routePointsMeta(
      this.points.length,
      this.coordsMeta,
      (id) => this.skres.fromCache('waypoints', id)?.[1]
    );
  }

  drop(e: CdkDragDrop<{ previousIndex: number; currentIndex: number }>) {
    if (this.data.type === 'route') {
      if (e.previousIndex === e.currentIndex || this.saving()) {
        return;
      }
      const before = this.currentOrder();
      this.reorderUndoStack.push(before);
      this.canUndo.set(true);
      const selPosition = this.points[this.selIndex()];
      moveItemInArray(this.points, e.previousIndex, e.currentIndex);
      this.legs = this.getLegs();
      if (this.coordsMeta) {
        moveItemInArray(this.coordsMeta, e.previousIndex, e.currentIndex);
      }
      moveItemInArray(this.pointMeta, e.previousIndex, e.currentIndex);
      this.updateFlag(selPosition);

      // A failed save leaves the route as it was, so the sheet shows that
      // order again and this re-order has nothing left to undo.
      this.persistOrder(() => {
        this.showOrder(before);
        if (this.reorderUndoStack.at(-1) === before) {
          this.reorderUndoStack.pop();
        }
        this.canUndo.set(this.reorderUndoStack.length > 0);
      });
    }
  }

  /** Put back the order from before the last re-order made in this sheet. */
  undo() {
    if (this.saving()) {
      return;
    }
    const snapshot = this.reorderUndoStack.pop();
    this.canUndo.set(this.reorderUndoStack.length > 0);
    if (!snapshot) {
      return;
    }
    const current = this.currentOrder();
    this.showOrder(snapshot);
    // A failed save leaves the route re-ordered, so the sheet shows that
    // order again and keeps the undo step for another try.
    this.persistOrder(() => {
      this.showOrder(current);
      this.reorderUndoStack.push(snapshot);
      this.canUndo.set(true);
    });
  }

  private currentOrder(): PointOrder {
    return {
      points: this.points.slice(),
      pointMeta: this.pointMeta.slice(),
      coordsMeta: this.coordsMeta?.slice()
    };
  }

  private showOrder(order: PointOrder) {
    const selPosition = this.points[this.selIndex()];
    this.points = order.points.slice();
    this.pointMeta = order.pointMeta.slice();
    this.coordsMeta = order.coordsMeta?.slice();
    this.legs = this.getLegs();
    this.updateFlag(selPosition);
  }

  /** Ctrl-Z / Cmd-Z undoes the last re-order while this sheet is open. */
  @HostListener('document:keydown', ['$event'])
  protected onDocumentKeydown(e: KeyboardEvent) {
    if (this.readOnly || !this.canUndo() || !isUndoKeyEvent(e)) {
      return;
    }
    e.preventDefault();
    this.undo();
  }

  /**
   * Save the current point order the same way for a re-order and an undo.
   * `onFailed` runs if the save fails.
   */
  private persistOrder(onFailed: () => void) {
    const id = this.data.resource[0];
    if (editsRouteBuffer(this.routeBuffers.get(id))) {
      // Unsaved draft / dirty route: reorder the edit buffer (emits
      // route.dirty). Persistence stays deferred to an explicit Save, matching
      // how draft geometry edits already work (#583). Nothing is written, so
      // the route's own metadata can follow the sheet straight away.
      const meta = this.data.resource[1].feature.properties?.coordinatesMeta;
      if (meta && this.coordsMeta) {
        meta.splice(0, meta.length, ...this.coordsMeta);
      }
      this.routeBuffers.replace(
        id,
        buildRoutePoints(this.points, this.coordsMeta)
      );
      return;
    }
    this.saving.set(true);
    this.skres
      .updateRouteCoords(id, this.points, this.coordsMeta)
      .then((saved) => {
        if (!saved) {
          onFailed();
        }
      })
      .finally(() => this.saving.set(false));
  }

  updateFlag(selPosition: Position) {
    if (!selPosition) {
      return;
    }
    let idx = 0;
    this.points.forEach((p: Position) => {
      if (p[0] === selPosition[0] && p[1] === selPosition[1]) {
        this.selIndex.set(idx);
      }
      idx++;
    });
  }

  close() {
    this.modalRef.dismiss();
  }

  /** Activate route starting at nearest point */
  startAt(idx: number = -1) {
    if (this.points.length < 2) {
      return;
    }
    if (idx === -1) {
      const position = this.app.data.vessels.self.position;
      if (!position) {
        return;
      }
      const cpi = GeoUtils.closestForwardPoint(
        this.data.resource[1].feature.geometry.coordinates,
        position,
        Convert.radiansToDegrees(this.app.data.vessels.self.heading ?? 0)
      );
      if (cpi === -1) {
        this.app.showAlert('Start Route', 'Closest point is behind vessel!');
        return;
      }
      idx = cpi;
    }
    this.selIndex.update(() => idx);
    this.showClearButton.set(true);
    this.course.activateRoute(this.data.resource[0], idx);
  }

  /** deactivate route / clear destination */
  deactivate() {
    this.selIndex.set(-1);
    this.showClearButton.set(false);
    this.course.clearCourse();
  }
}
