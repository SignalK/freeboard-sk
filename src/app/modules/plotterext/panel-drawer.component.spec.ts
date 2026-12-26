import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  PlotterPanelDrawer,
  PlotterPanelFrame
} from './panel-drawer.component';
import { PlotterExtensionService } from './plotterext.service';

@Component({ selector: 'fb-plotterext-panel-frame', template: '' })
class PanelFrameStub {
  panelKey = input<string>();
  extension = input<string>();
  panel = input<unknown>();
  invocation = input<unknown>();
}

describe('PlotterPanelDrawer', () => {
  let fixture: ComponentFixture<PlotterPanelDrawer>;
  let drawer: HTMLElement;

  beforeEach(() => {
    const entry = {
      key: 'ext:panel',
      extension: 'ext',
      panel: { id: 'panel', title: 'Probe', type: 'iframe', url: 'p.html' },
      visible: true
    };
    TestBed.configureTestingModule({
      imports: [PlotterPanelDrawer],
      providers: [
        {
          provide: PlotterExtensionService,
          useValue: {
            widgetPanelOpen: signal(false),
            openPanels: signal([entry]),
            visiblePanel: signal(entry),
            closeVisiblePanel: (): void => undefined,
            pulseMapResize: (): void => undefined
          }
        }
      ]
    });
    TestBed.overrideComponent(PlotterPanelDrawer, {
      remove: { imports: [PlotterPanelFrame] },
      add: { imports: [PanelFrameStub] }
    });
    fixture = TestBed.createComponent(PlotterPanelDrawer);
    fixture.detectChanges();
    drawer = fixture.nativeElement;
  });

  // The drawer is dark in both themes, so the theme's icon colour (dark in the
  // light theme) must not reach its buttons. jsdom does not resolve var(), so
  // this checks the token Material takes the colour from.
  it('draws its icon buttons in its own text colour, not the theme one', () => {
    const token = getComputedStyle(drawer).getPropertyValue(
      '--mat-icon-button-icon-color'
    );
    expect(token.toLowerCase()).toBe('currentcolor');
  });

  // mat-sidenav-container, its sibling, has z-index 1 and holds the zoom
  // buttons, which are fixed to the window and reach under a wide drawer.
  it('is stacked above the map and its controls', () => {
    const { position, zIndex } = getComputedStyle(drawer);
    expect(position).toBe('relative');
    expect(Number(zIndex)).toBeGreaterThan(1);
  });
});
