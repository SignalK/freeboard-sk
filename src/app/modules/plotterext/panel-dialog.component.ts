// Material dialog hosting an extension panel iframe (used for widget
// configuration panels in this phase; generic panels reuse it later).

import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  OnDestroy,
  OnInit,
  ViewChild,
  signal
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { PlotterExtensionService } from './plotterext.service';
import { PanelContribution, ScreenClass, minScreenOf } from './types';
import { ScreenClassPicker } from './screen-class-picker.component';

export interface PlotterPanelDialogData {
  extension: string;
  /** The configuration panel, or null for a widget with no settings. */
  panel: PanelContribution | null;
  /** Title shown when there is no panel (e.g. the widget name). */
  title?: string;
  targetInstance?: string | null;
  /** The target widget is on the map, so it can be moved and sized to screens. */
  onMap?: boolean;
  targetWidget?: string | null;
  /** The image overlay a configuration panel is opened for. */
  targetOverlay?: string | null;
}

@Component({
  selector: 'fb-plotterext-panel-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, ScreenClassPicker],
  template: `
    <div class="pe-panel-header" mat-dialog-title>
      <span>{{ data.panel ? data.panel.title : data.title }}</span>
      <button mat-icon-button (click)="dialogRef.close()" aria-label="Close">
        <mat-icon>close</mat-icon>
      </button>
    </div>
    @if (data.panel) {
      <mat-dialog-content class="pe-panel-content">
        <iframe
          #frame
          [src]="url"
          sandbox="allow-scripts allow-same-origin allow-forms"
          [title]="data.panel.title"
        ></iframe>
      </mat-dialog-content>
    } @else {
      <mat-dialog-content class="pe-panel-noconfig">
        This widget has no settings.
      </mat-dialog-content>
    }
    @if (data.targetInstance) {
      <!-- in dialog content for its themed text colour (see .pe-panel-noconfig) -->
      @if (data.onMap !== false) {
        <mat-dialog-content class="pe-panel-screen">
          <fb-screen-class-picker
            [value]="minScreen()"
            (changed)="setMinScreen($event)"
          />
        </mat-dialog-content>
      }
      <mat-dialog-actions class="pe-panel-actions">
        <button mat-button class="pe-remove" (click)="removeWidget()">
          <mat-icon>delete</mat-icon> Remove widget
        </button>
        @if (data.onMap !== false) {
          <button mat-button (click)="moveWidget()">
            <mat-icon>open_with</mat-icon> Move
          </button>
        }
      </mat-dialog-actions>
    }
  `,
  styles: [
    `
      .pe-panel-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-right: 8px;
      }
      .pe-panel-content {
        padding: 0;
        height: 60vh;
      }
      /* Declares no colour: mat-dialog-content already carries the themed
         supporting-text colour, which follows the dark theme. A colour pinned
         here overrides it and goes invisible against the dark surface. */
      .pe-panel-noconfig {
        padding: 16px 24px;
      }
      iframe {
        display: block;
        width: 100%;
        height: 100%;
        border: none;
      }
      .pe-panel-screen {
        padding: 12px 24px 0;
      }
      .pe-panel-actions {
        justify-content: flex-start;
      }
      .pe-remove {
        color: #d32f2f;
      }
    `
  ]
})
export class PlotterPanelDialog implements OnInit, AfterViewInit, OnDestroy {
  // non-static: the iframe lives inside an @if (data.panel) block, so it is
  // only available after view init
  @ViewChild('frame')
  frame?: ElementRef<HTMLIFrameElement>;

  url?: SafeResourceUrl;
  protected minScreen = signal<ScreenClass>('phone');
  private detach: (() => void) | null = null;

  constructor(
    public dialogRef: MatDialogRef<PlotterPanelDialog>,
    @Inject(MAT_DIALOG_DATA) public data: PlotterPanelDialogData,
    private service: PlotterExtensionService,
    private sanitizer: DomSanitizer
  ) {}

  ngOnInit() {
    const instance = this.data.targetInstance;
    const placed =
      instance &&
      this.service.placements().find((w) => w.instanceId === instance);
    if (placed) {
      this.minScreen.set(minScreenOf(placed));
    }
    // set the iframe src before first render so it loads with the dialog
    const panel = this.data.panel;
    if (!panel) return;
    this.url = this.sanitizer.bypassSecurityTrustResourceUrl(
      panel.url ? this.service.resolveAssetUrl(panel.url) : 'about:blank'
    );
  }

  ngAfterViewInit() {
    // No panel -> a settings-less widget; the dialog only offers Remove and
    // Move.
    const panel = this.data.panel;
    if (!panel || !this.frame) return;
    this.detach = this.service.attachPanel(this.frame.nativeElement, {
      extension: this.data.extension,
      panel,
      targetInstance: this.data.targetInstance,
      targetWidget: this.data.targetWidget,
      targetOverlay: this.data.targetOverlay,
      close: () => this.dialogRef.close()
    });
  }

  removeWidget() {
    if (this.data.targetInstance) {
      this.service.removeWidget(this.data.targetInstance);
    }
    this.dialogRef.close();
  }

  setMinScreen(min: ScreenClass) {
    this.minScreen.set(min);
    if (this.data.targetInstance) {
      this.service.setMinScreen(this.data.targetInstance, min);
    }
  }

  moveWidget() {
    if (this.data.targetInstance) {
      this.service.startMove(this.data.targetInstance);
    }
    this.dialogRef.close();
  }

  ngOnDestroy() {
    this.detach?.();
    this.detach = null;
  }
}
