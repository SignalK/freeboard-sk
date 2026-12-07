import { Component, computed, inject, signal } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';

import { AppFacade } from 'src/app/app.facade';
import { CoordsPipe } from 'src/app/lib/pipes';
import { CourseService } from 'src/app/modules/course';
import { AppIconDef, getResourceIcon } from 'src/app/modules/icons';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import { noteCountLabel } from '../../lazy-note-counts';
import { WaypointDetails } from './waypoint-details';

export interface WaypointInfoDialogData {
  id: string;
  waypoint: SKWaypoint;
  /** Move can start: the details came from a click on the map. */
  canMove?: boolean;
  /** How many notes link to the waypoint, for the badge on Notes. */
  noteCount?: Promise<number>;
}

/** What the dialog closed with: the action the user picked, which the
 * caller runs (`move` is the map's Modify interaction on the waypoint). */
export type WaypointInfoDialogResult =
  'edit' | 'move' | 'notes' | 'delete' | undefined;

/**
 * A waypoint's details, read only, for when Freeboard shows resource info
 * in a dialog rather than the info panel (narrow screens, or the info
 * panel turned off). It shows what the panel shows, and Edit hands over to
 * the edit dialog.
 */
@Component({
  selector: 'ap-waypoint-info-dialog',
  imports: [
    MatBadgeModule,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatToolbarModule,
    CoordsPipe,
    WaypointDetails
  ],
  template: `
    <mat-toolbar class="wpt-info-toolbar">
      <span class="wpt-info-icon">
        @if (icon.svgIcon) {
          <mat-icon [svgIcon]="icon.svgIcon"></mat-icon>
        } @else {
          <mat-icon [class]="icon.class">{{ icon.name }}</mat-icon>
        }
      </span>
      <span class="wpt-info-title">{{ typeLabel() }}</span>
      <button mat-icon-button aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </mat-toolbar>
    <mat-dialog-content class="wpt-info-content">
      <div class="wpt-info-position">
        <span
          ><b>Lat:</b>&nbsp;{{
            data.waypoint.feature.geometry.coordinates[1]
              | coords: app.config.units.positionFormat : true
          }}</span
        >
        <span
          ><b>Lon:</b>&nbsp;{{
            data.waypoint.feature.geometry.coordinates[0]
              | coords: app.config.units.positionFormat : false
          }}</span
        >
      </div>
      <waypoint-details [waypoint]="data.waypoint" />
    </mat-dialog-content>
    <mat-dialog-actions class="wpt-info-actions">
      @if (data.canMove && !readOnly) {
        <button mat-button (click)="close('move')">
          <mat-icon>touch_app</mat-icon>
          MOVE
        </button>
      }
      @if (app.data.activeWaypoint !== data.id) {
        <button mat-button (click)="goTo()">
          <mat-icon>near_me</mat-icon>
          GO TO
        </button>
      } @else {
        <button mat-button (click)="stop()">
          <mat-icon>stop</mat-icon>
          STOP
        </button>
      }
      <button
        mat-button
        (click)="close('notes')"
        [matBadge]="noteCount()"
        [matBadgeHidden]="!noteCount()"
        [matBadgeDescription]="noteCountLabel(noteCount())"
      >
        <mat-icon>local_offer</mat-icon>
        NOTES
      </button>
      @if (!readOnly) {
        <button mat-button (click)="close('edit')">
          <mat-icon>edit</mat-icon>
          EDIT
        </button>
        <button
          mat-button
          [disabled]="app.data.activeWaypoint === data.id"
          (click)="close('delete')"
        >
          <mat-icon>delete</mat-icon>
          DELETE
        </button>
      }
      <span class="wpt-info-spacer"></span>
      <button mat-button (click)="close()">CLOSE</button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .wpt-info-toolbar {
        background-color: transparent;
      }

      .wpt-info-icon {
        width: 40px;
      }

      .wpt-info-title {
        flex: 1 1 auto;
        font-size: 12pt;
        font-style: italic;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .wpt-info-actions {
        flex-wrap: wrap;
      }

      .wpt-info-spacer {
        flex: 1 1 auto;
      }

      .wpt-info-position {
        display: flex;
        flex-wrap: wrap;
        gap: 0 20px;
        font-size: 10pt;
      }

      /* Most of a phone's height: the toolbar and the actions take the rest.
         dvh, where supported, leaves out the area behind mobile browser
         bars. */
      .wpt-info-content {
        max-height: calc(100vh - 140px);
        max-height: calc(100dvh - 140px);
      }
    `
  ]
})
export class WaypointInfoDialog {
  protected data = inject<WaypointInfoDialogData>(MAT_DIALOG_DATA);
  private dialogRef =
    inject<MatDialogRef<WaypointInfoDialog, WaypointInfoDialogResult>>(
      MatDialogRef
    );
  private templates = inject(ResourceTemplatesService);
  private course = inject(CourseService);

  protected app = inject(AppFacade);
  protected icon: AppIconDef = getResourceIcon('waypoints', this.data.waypoint);
  protected readOnly = !!this.data.waypoint.feature.properties?.readOnly;
  protected noteCount = signal(0);
  protected readonly noteCountLabel = noteCountLabel;
  /** The template's name, as the info panel labels it. A computed, so it
   * follows the templates if they load after the dialog opens. */
  protected typeLabel = computed(() => {
    const t = this.templates.waypointTemplate(this.data.waypoint.type);
    return t && !t.builtin ? t.name : this.data.waypoint.type || 'waypoint';
  });

  constructor() {
    this.data.noteCount?.then((n) => this.noteCount.set(n));
  }

  /** Navigate to the waypoint, as the info panel's Go To does. */
  protected goTo() {
    this.course.navigateToWaypoint(this.data.id);
    this.close();
  }

  protected stop() {
    this.course.clearCourse();
    this.close();
  }

  protected close(result?: WaypointInfoDialogResult) {
    this.dialogRef.close(result);
  }
}
