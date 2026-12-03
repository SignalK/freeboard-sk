import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  signal,
  output,
  inject,
  DestroyRef,
  effect,
  untracked
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { AppFacade } from 'src/app/app.facade';
import {
  CdkDragDrop,
  moveItemInArray,
  copyArrayItem,
  CdkDrag,
  CdkDragHandle,
  CdkDropList
} from '@angular/cdk/drag-drop';
import { SKResourceService } from '../../resources.service';
import { FBWaypoint, LineString, Position } from 'src/app/types';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  coordinatesMetaFromPoints,
  type PointMeta
} from '../route-reorder.util';

/** A waypoint offered for, or placed in, the route being built. */
interface RouteWaypointItem {
  id: string;
  name: string;
  description: string;
  position: Position;
  href: string;
}

@Component({
  selector: 'route-builder',
  imports: [
    MatTooltipModule,
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    FormsModule
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./build-route.component.css'],
  template: `
    <mat-card>
      <div class="rte-builder mat-app-background" cdkDrag>
        <div class="title" cdkDragHandle>
          <div>
            <button
              mat-icon-button
              matTooltip="Refresh Waypoint list"
              (click)="reload()"
            >
              <mat-icon>refresh</mat-icon>
            </button>
          </div>
          <div
            style="flex: 1 1 auto;
            font-size: 14pt;
            line-height: 2.5em;
            text-align: center;
            cursor: grab;"
          >
            Build Route:
          </div>
          <div>
            <button mat-icon-button (click)="handleClose()">
              <mat-icon>close</mat-icon>
            </button>
          </div>
        </div>

        <div class="content">
          <div style="display:flex;">
            <div class="wptlist-container">Waypoints</div>
            <div class="wptlist-container">Route</div>
          </div>

          <div class="wptlists">
            <div class="wptlist-container">
              <div
                class="wpt-list"
                id="wpt-list"
                cdkDropList
                #wptList="cdkDropList"
                [cdkDropListData]="wpts()"
                [cdkDropListConnectedTo]="[rteptList]"
                (cdkDropListDropped)="dropEventHandler($event)"
              >
                @for (item of wpts(); track item) {
                  <div class="wpt-box" cdkDrag>
                    <div
                      class="wpt-handle"
                      cdkDragHandle
                      matTooltip="Drag to add to the route"
                      matTooltipTouchGestures="off"
                    >
                      <mat-icon>drag_indicator</mat-icon>
                    </div>
                    <div
                      class="wpt-text"
                      [matTooltip]="item.name"
                      matTooltipTouchGestures="off"
                      #nameTip="matTooltip"
                      (click)="nameTip.toggle()"
                    >
                      {{ item.name }}
                    </div>
                  </div>
                }
              </div>
            </div>

            <div class="wptlist-container">
              <div
                class="wpt-list"
                id="rte-list"
                cdkDropList
                #rteptList="cdkDropList"
                [cdkDropListData]="rtepts"
                (cdkDropListDropped)="dropEventHandler($event)"
              >
                @for (item of rtepts; track item; let idx = $index) {
                  <div class="wpt-box" mat-background cdkDrag>
                    <div
                      class="wpt-handle"
                      cdkDragHandle
                      matTooltip="Drag to re-order points"
                      matTooltipTouchGestures="off"
                    >
                      <mat-icon>drag_indicator</mat-icon>
                    </div>
                    <div
                      class="wpt-text"
                      [matTooltip]="item.name"
                      matTooltipTouchGestures="off"
                      #nameTip="matTooltip"
                      (click)="nameTip.toggle()"
                    >
                      {{ item.name }}
                    </div>
                    <div style="width:40px;">
                      <button mat-icon-button (click)="deleteFromRoute(idx)">
                        <mat-icon>delete</mat-icon>
                      </button>
                    </div>
                  </div>
                }
              </div>
            </div>
          </div>
        </div>

        <div style="text-align:center;padding: 5px;">
          <button
            mat-raised-button
            [disabled]="rtepts.length < 2"
            (click)="doSave()"
          >
            <mat-icon>save</mat-icon>&nbsp;Save
          </button>
        </div>
      </div>
    </mat-card>
  `
})
export class BuildRouteComponent {
  wpts = signal<RouteWaypointItem[]>([]);
  rtepts: RouteWaypointItem[] = [];

  save = output<{
    coordinates: LineString;
    meta?: PointMeta[];
  }>();
  close = output<void>();

  protected app = inject(AppFacade);
  private skres = inject(SKResourceService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  constructor() {
    // The candidates follow the waypoint cache as it loads; the route being
    // built is kept apart and left alone.
    effect(() => {
      this.skres.waypoints();
      untracked(() => this.getWaypoints());
    });
  }

  ngAfterViewInit() {
    this.cdr.detectChanges();
  }

  /**
   * @description List the loaded waypoints
   */
  protected getWaypoints() {
    const wmap = this.skres
      .waypoints()
      .map((w: FBWaypoint) => {
        return {
          id: w[0],
          name: w[1].name,
          description: w[1].description,
          position: w[1].feature.geometry.coordinates,
          href: `/resources/waypoints/${w[0]}`
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    this.wpts.set(wmap);
  }

  /** Load the waypoints again from the server, then list them. */
  protected async reload() {
    await this.skres.refreshWaypoints();
    this.getWaypoints();
  }

  deleteFromRoute(index: number) {
    this.rtepts.splice(index, 1);
  }

  dropEventHandler(event: CdkDragDrop<RouteWaypointItem[]>) {
    if (event.previousContainer === event.container) {
      moveItemInArray(
        event.container.data,
        event.previousIndex,
        event.currentIndex
      );
    } else {
      copyArrayItem(
        event.previousContainer.data,
        event.container.data,
        event.previousIndex,
        event.currentIndex
      );
    }
  }

  handleClose() {
    if (this.rtepts.length !== 0) {
      this.app
        .showConfirm(
          'Changes have not been saved.\nDo you want to save?',
          'Unsaved Changes'
        )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((res: boolean) => {
          if (res) {
            this.doSave();
          } else {
            this.close.emit();
          }
        });
    } else {
      this.close.emit();
    }
  }

  doSave() {
    // Store each point's name and description alongside its waypoint link, so
    // readers that look only at `name` (course point names, extensions, other
    // apps) still have one (#880).
    this.save.emit({
      coordinates: this.rtepts.map((pt) => pt.position) as LineString,
      meta: coordinatesMetaFromPoints(this.rtepts)
    });
    this.close.emit();
  }
}
