import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';

import { AppIconDef, getResourceIcon } from 'src/app/modules/icons';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import { WaypointDetails } from './waypoint-details';

export interface WaypointInfoDialogData {
  waypoint: SKWaypoint;
}

/** What the dialog closed with: `edit` asks for the edit dialog. */
export type WaypointInfoDialogResult = 'edit' | undefined;

/**
 * A waypoint's details, read only, for when Freeboard shows resource info
 * in a dialog rather than the info panel (narrow screens, or the info
 * panel turned off). It shows what the panel shows, and Edit hands over to
 * the edit dialog.
 */
@Component({
  selector: 'ap-waypoint-info-dialog',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatToolbarModule,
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
      <span class="wpt-info-title">{{ typeLabel }}</span>
      <button mat-icon-button aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </mat-toolbar>
    <mat-dialog-content class="wpt-info-content">
      <waypoint-details [waypoint]="data.waypoint" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!readOnly) {
        <button mat-button (click)="close('edit')">
          <mat-icon>edit</mat-icon>
          EDIT
        </button>
      }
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

      /* Most of a phone's height: the toolbar and the actions take the rest. */
      .wpt-info-content {
        max-height: calc(100vh - 140px);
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

  protected icon: AppIconDef = getResourceIcon('waypoints', this.data.waypoint);
  protected readOnly = !!this.data.waypoint.feature.properties?.readOnly;
  protected typeLabel = this.label();

  private label(): string {
    const t = this.templates.waypointTemplate(this.data.waypoint.type);
    return t && !t.builtin ? t.name : this.data.waypoint.type || 'Waypoint';
  }

  protected close(result?: WaypointInfoDialogResult) {
    this.dialogRef.close(result);
  }
}
