import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';
import { Subject } from 'rxjs';

import { PlotterExtensionService } from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';
import {
  HOST_API_VERSION,
  PlacedWidget,
  PlotterExtensionManifest,
  WidgetContribution,
  WidgetPanelPage
} from './types';

describe('PlotterExtensionService widget panel', () => {
  const ext = 'tanks-ext';
  const gauge: WidgetContribution = {
    id: 'gauge',
    title: 'Gauge',
    type: 'iframe',
    url: 'w.html',
    size: '1x1'
  };
  const manifest: PlotterExtensionManifest = {
    name: ext,
    apiVersion: HOST_API_VERSION,
    widgets: [gauge],
    panels: [{ id: 'tool', title: 'Tool', type: 'iframe', url: 'p.html' }]
  };

  let service: PlotterExtensionService;
  let config: {
    display: { widgetPanel: boolean };
    plotterExtensions: {
      widgets: PlacedWidget[];
      panel: { pages: WidgetPanelPage[]; widgets: PlacedWidget[] };
      state?: Record<
        string,
        { instances?: Record<string, Record<string, unknown>> }
      >;
    };
  };
  let saves: number;
  let saveFails: boolean;
  let configEvents: Subject<'ready' | 'saved'>;

  beforeEach(() => {
    saves = 0;
    saveFails = false;
    configEvents = new Subject();
    config = {
      display: { widgetPanel: true },
      plotterExtensions: { widgets: [], panel: { pages: [], widgets: [] } }
    };
    const appStub = {
      config,
      configReady: true,
      config$: configEvents,
      saveConfig: () => {
        saves++;
        if (saveFails) throw new Error('storage full');
      },
      debug: () => {}
    };
    TestBed.configureTestingModule({
      providers: [
        PlotterExtensionService,
        RouteBufferRegistry,
        { provide: AppFacade, useValue: appStub },
        { provide: SignalKClient, useValue: {} },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceService, useValue: { routes: signal([]) } },
        { provide: MapService, useValue: {} },
        {
          provide: SKStreamFacade,
          useValue: {
            selfNightMode: signal(false),
            refreshSelfNightMode: () => {}
          }
        }
      ]
    });
    service = TestBed.inject(PlotterExtensionService);
    service.manifests.set({ [ext]: manifest });
  });

  afterEach(() => TestBed.resetTestingModule());

  const placeOnBlank = () => {
    const blank = service.panelPages().at(-1)!;
    return {
      blank,
      placed: service.placePanelWidget(ext, gauge, blank, { col: 0, row: 0 })
    };
  };

  it('starts with one blank page', () => {
    expect(service.panelPages()).toHaveLength(1);
    expect(service.panelPages()[0].cols).toBe(3);
  });

  it('stores the blank page when a widget goes on it, and offers a new blank page', () => {
    const { blank, placed } = placeOnBlank();
    expect(config.plotterExtensions.panel.pages.map((p) => p.id)).toEqual([
      blank.id
    ]);
    expect(placed.anchor).toBe(blank.id);
    const pages = service.panelPages();
    expect(pages).toHaveLength(2);
    expect(pages[1].id).not.toBe(blank.id);
    expect(saves).toBeGreaterThan(0);
  });

  it('keeps panel widgets out of the map', () => {
    const { placed } = placeOnBlank();
    expect(config.plotterExtensions.widgets).toEqual([]);
    expect(service.isPanelWidget(placed.instanceId)).toBe(true);
    expect(service.activePanelWidgets()).toEqual([placed]);
  });

  it('removes a panel widget with its settings, and the page it left empty', () => {
    const { blank, placed } = placeOnBlank();
    config.plotterExtensions.state = {
      [ext]: { instances: { [placed.instanceId]: { tank: 'fresh' } } }
    };
    service.removeWidget(placed.instanceId);
    expect(config.plotterExtensions.panel.widgets).toEqual([]);
    expect(
      config.plotterExtensions.state[ext]?.instances?.[placed.instanceId]
    ).toBeUndefined();
    expect(service.panelPages().map((p) => p.id)).not.toContain(blank.id);
    expect(service.panelPages()).toHaveLength(1);
  });

  it('shows a change the config could not save', () => {
    saveFails = true;
    expect(() => placeOnBlank()).toThrow('storage full');
    expect(service.activePanelWidgets()).toHaveLength(1);
    expect(service.panelPages()).toHaveLength(2);
  });

  it('stores a page title and column count', () => {
    const blank = service.panelPages()[0];
    service.setPanelPage({ ...blank, title: 'Tanks', cols: 2 });
    expect(service.panelPages()).toEqual([
      { id: blank.id, title: 'Tanks', cols: 2 }
    ]);
  });

  const followSettings = () =>
    (service as unknown as { followPanelOnce(): void }).followPanelOnce();

  it('shows the panel of settings loaded from the server', () => {
    followSettings();
    config.plotterExtensions.panel = {
      pages: [{ id: 'loaded', title: 'Tanks', cols: 2 }],
      widgets: [
        {
          instanceId: 'w1',
          extension: ext,
          widget: 'gauge',
          anchor: 'loaded',
          col: 0,
          row: 0
        }
      ]
    };
    configEvents.next('ready');
    expect(service.panelPages()[0]).toEqual({
      id: 'loaded',
      title: 'Tanks',
      cols: 2
    });
    expect(service.activePanelWidgets().map((w) => w.instanceId)).toEqual([
      'w1'
    ]);
  });

  it('closes the panel when the user switches it off', () => {
    followSettings();
    service.setWidgetPanelOpen(true);
    config.display.widgetPanel = false;
    configEvents.next('saved');
    expect(service.widgetPanelOpen()).toBe(false);
  });

  it('shares the drawer with extension panels, one at a time', () => {
    service.openPanel(ext, 'tool');
    expect(service.visiblePanel()).not.toBeNull();

    service.setWidgetPanelOpen(true);
    expect(service.widgetPanelOpen()).toBe(true);
    expect(service.visiblePanel()).toBeNull();

    service.openPanel(ext, 'tool');
    expect(service.widgetPanelOpen()).toBe(false);
    expect(service.visiblePanel()).not.toBeNull();
  });
  describe('moving a panel widget', () => {
    const place = (page: WidgetPanelPage, col = 0, row = 0) =>
      service.placePanelWidget(ext, gauge, page, { col, row });

    it('moves a widget within its page', () => {
      const { blank, placed } = placeOnBlank();
      service.startMove(placed.instanceId);
      expect(service.movingPanelWidget()?.instanceId).toBe(placed.instanceId);
      expect(service.movingWidget()).toBeNull();

      service.dropPanelWidget(blank, { col: 2, row: 1 });
      const stored = config.plotterExtensions.panel.widgets[0];
      expect(stored).toMatchObject({ anchor: blank.id, col: 2, row: 1 });
      expect(service.movingPanelWidget()).toBeNull();
    });

    it('moves a widget to another page, keeping its settings', () => {
      const { blank: first, placed } = placeOnBlank();
      const second = service.panelPages().at(-1)!;
      place(second);
      config.plotterExtensions.state = {
        [ext]: { instances: { [placed.instanceId]: { tank: 'fresh' } } }
      };
      place(first, 1);

      service.startMove(placed.instanceId);
      service.dropPanelWidget(second, { col: 1, row: 0 });
      expect(
        config.plotterExtensions.panel.widgets.find(
          (w) => w.instanceId === placed.instanceId
        )
      ).toMatchObject({ anchor: second.id, col: 1, row: 0 });
      expect(
        config.plotterExtensions.state[ext]?.instances?.[placed.instanceId]
      ).toEqual({ tank: 'fresh' });
      expect(service.widgetPanelPage()).toBe(1);
    });

    it('stores the blank page a widget moves to, and offers a new one', () => {
      const { placed } = placeOnBlank();
      place(service.panelPages()[0], 1);
      const blank = service.panelPages().at(-1)!;

      service.startMove(placed.instanceId);
      service.dropPanelWidget(blank, { col: 0, row: 0 });
      const pages = service.panelPages();
      expect(pages).toHaveLength(3);
      expect(pages[1].id).toBe(blank.id);
      expect(pages[2].id).not.toBe(blank.id);
      expect(service.widgetPanelPage()).toBe(1);
    });

    it('shows the page a widget moved to even when saving fails', () => {
      const { blank: first, placed } = placeOnBlank();
      const second = service.panelPages().at(-1)!;
      place(second);
      service.widgetPanelPage.set(1);
      saveFails = true;

      service.startMove(placed.instanceId);
      expect(() =>
        service.dropPanelWidget(second, { col: 1, row: 0 })
      ).toThrow();
      // the emptied first page is gone, so the destination is now page 0
      expect(service.panelPages()[0].id).toBe(second.id);
      expect(service.panelPages().map((p) => p.id)).not.toContain(first.id);
      expect(service.widgetPanelPage()).toBe(0);
    });

    it('drops the page a moved widget leaves empty', () => {
      const { blank: first, placed } = placeOnBlank();
      const second = service.panelPages().at(-1)!;
      place(second);

      service.startMove(placed.instanceId);
      service.dropPanelWidget(second, { col: 1, row: 0 });
      const pages = service.panelPages();
      expect(pages.map((p) => p.id)).not.toContain(first.id);
      expect(pages[0].id).toBe(second.id);
      expect(service.widgetPanelPage()).toBe(0);
    });

    it('ends the move when the panel closes', () => {
      const { placed } = placeOnBlank();
      service.setWidgetPanelOpen(true);
      service.startMove(placed.instanceId);
      service.setWidgetPanelOpen(false);
      expect(service.movingPanelWidget()).toBeNull();
    });

    it('ends the move when the widget is removed', () => {
      const { placed } = placeOnBlank();
      service.startMove(placed.instanceId);
      service.removeWidget(placed.instanceId);
      expect(service.movingPanelWidget()).toBeNull();
    });

    it('ends the move when the panel is switched off in settings', () => {
      const { placed } = placeOnBlank();
      followSettings();
      service.setWidgetPanelOpen(true);
      service.startMove(placed.instanceId);
      config.display.widgetPanel = false;
      configEvents.next('saved');
      expect(service.movingPanelWidget()).toBeNull();
    });

    it('does not resume a move when the extension comes back', () => {
      const { placed } = placeOnBlank();
      const refresh = () =>
        (
          service as unknown as { refreshActiveWidgets(): void }
        ).refreshActiveWidgets();
      service.startMove(placed.instanceId);
      service.manifests.set({});
      refresh();
      expect(service.movingPanelWidget()).toBeNull();

      service.manifests.set({ [ext]: manifest });
      refresh();
      expect(service.movingPanelWidget()).toBeNull();
    });

    it('does not move a widget whose move was cancelled', () => {
      const { blank, placed } = placeOnBlank();
      service.startMove(placed.instanceId);
      service.cancelMove();
      service.dropPanelWidget(blank, { col: 2, row: 0 });
      expect(config.plotterExtensions.panel.widgets[0]).toMatchObject({
        col: 0,
        row: 0
      });
    });
  });
});
