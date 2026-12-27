// Right-side drawer hosting extension panels opened via toolbar buttons or
// ui.openPanel, and Freeboard's own widget panel. keepAlive panels stay loaded when hidden (their iframe
// element is preserved — reparenting an iframe would reload it); onOpen
// panels are removed from the registry and destroyed on close.

import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  input
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { PlotterExtensionService } from './plotterext.service';
import { PanelContribution } from './types';
import { WidgetPanelComponent } from './widget-panel.component';
import type { ActionInvocation } from './actions';

@Component({
  selector: 'fb-plotterext-panel-frame',
  imports: [],
  template: `
    <iframe
      #frame
      [src]="url"
      sandbox="allow-scripts allow-same-origin allow-forms"
      [title]="panel().title"
    ></iframe>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100%;
      }
      iframe {
        display: block;
        width: 100%;
        height: 100%;
        border: none;
      }
    `
  ]
})
export class PlotterPanelFrame implements OnInit, OnDestroy {
  panelKey = input.required<string>();
  extension = input.required<string>();
  panel = input.required<PanelContribution>();
  /** The action invocation that loaded the panel, if one did. */
  invocation = input<ActionInvocation>();

  @ViewChild('frame', { static: true })
  frame!: ElementRef<HTMLIFrameElement>;

  url?: SafeResourceUrl;
  private detach: (() => void) | null = null;
  private service = inject(PlotterExtensionService);
  private sanitizer = inject(DomSanitizer);

  ngOnInit() {
    const { url } = this.panel();
    this.url = this.sanitizer.bypassSecurityTrustResourceUrl(
      url ? this.service.resolveAssetUrl(url) : 'about:blank'
    );
    this.detach = this.service.attachPanel(this.frame.nativeElement, {
      extension: this.extension(),
      panel: this.panel(),
      invocation: this.invocation(),
      close: () => this.service.closePanel(this.panelKey())
    });
  }

  ngOnDestroy() {
    this.detach?.();
    this.detach = null;
  }
}

@Component({
  selector: 'fb-plotterext-panel-drawer',
  imports: [
    MatButtonModule,
    MatIconModule,
    PlotterPanelFrame,
    WidgetPanelComponent
  ],
  host: { '[class.pe-open]': 'isOpen()' },
  // The drawer is an in-flow flex sibling of the map container (not an
  // overlay): when open it widens and pushes the display to the left, so
  // the chart stays fully visible beside it. Panels are kept mounted
  // while hidden (keepAlive) — only the visible one is shown.
  template: `
    <div class="pe-drawer-inner" (transitionend)="onTransitionEnd($event)">
      @if (service.widgetPanelOpen()) {
        <div class="pe-drawer-head">
          <span>Widgets</span>
          <button
            mat-icon-button
            (click)="service.setWidgetPanelOpen(false)"
            aria-label="Close panel"
          >
            <mat-icon>close</mat-icon>
          </button>
        </div>
      } @else if (service.visiblePanel(); as v) {
        <div class="pe-drawer-head">
          <span>{{ v.panel.title }}</span>
          <button
            mat-icon-button
            (click)="service.closeVisiblePanel()"
            aria-label="Close panel"
          >
            <mat-icon>close</mat-icon>
          </button>
        </div>
      }
      <div class="pe-drawer-bodies">
        @if (service.widgetPanelOpen()) {
          <div class="pe-drawer-body">
            <fb-widget-panel></fb-widget-panel>
          </div>
        }
        @for (entry of service.openPanels(); track entry.key) {
          <div class="pe-drawer-body" [class.pe-body-hidden]="!entry.visible">
            <fb-plotterext-panel-frame
              [panelKey]="entry.key"
              [extension]="entry.extension"
              [panel]="entry.panel"
              [invocation]="entry.invocation"
            ></fb-plotterext-panel-frame>
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        flex: 0 0 auto;
        height: 100%;
        width: 0;
        max-width: 92vw;
        overflow: hidden;
        /* above the map's sidenav container (z-index 1): its zoom buttons are
           fixed to the window and reach under the drawer on a phone */
        position: relative;
        z-index: 2;
        background: #1d242b;
        color: #e8edf2;
        /* dark in both themes, so the theme's icon colour does not fit */
        --mat-icon-button-icon-color: currentColor;
      }
      :host.pe-open {
        width: 390px;
        box-shadow: -2px 0 8px rgba(0, 0, 0, 0.4);
      }
      .pe-drawer-inner {
        width: 390px;
        max-width: 92vw;
        height: 100%;
        display: flex;
        flex-direction: column;
      }
      .pe-drawer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 4px 4px 4px 14px;
        font-weight: 600;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        flex: 0 0 auto;
      }
      .pe-drawer-bodies {
        flex: 1;
        min-height: 0;
        position: relative;
      }
      .pe-drawer-body {
        position: absolute;
        inset: 0;
      }
      .pe-body-hidden {
        visibility: hidden;
        pointer-events: none;
      }
    `
  ]
})
export class PlotterPanelDrawer {
  protected service = inject(PlotterExtensionService);

  // host width follows the open state (see host binding above)
  protected isOpen = computed(
    () => !!this.service.visiblePanel() || this.service.widgetPanelOpen()
  );

  constructor() {
    // resize the OL map as the drawer width animates so the viewport tracks
    let first = true;
    effect(() => {
      this.isOpen();
      if (first) {
        first = false;
        return;
      }
      this.service.pulseMapResize();
    });
  }

  onTransitionEnd(ev: TransitionEvent) {
    if (ev.propertyName === 'width') this.service.pulseMapResize(80);
  }
}
