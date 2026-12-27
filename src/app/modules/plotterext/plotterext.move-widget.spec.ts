import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';

import { PlotterExtensionService } from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';
import {
  HOST_API_VERSION,
  PlacedWidget,
  PlotterExtensionManifest
} from './types';

// Moving a placed widget: drop targets follow the add-widget packing rules,
// the widget's own cells count as free, and a drop rewrites only the
// placement's anchor/col/row (the stored shape is unchanged).
describe('PlotterExtensionService moving a widget', () => {
  const ext = 'ext';
  const manifest: PlotterExtensionManifest = {
    name: ext,
    apiVersion: HOST_API_VERSION,
    widgets: [
      {
        id: 'strip',
        title: 'Strip',
        type: 'iframe',
        url: 'w.html',
        size: '1x2'
      },
      {
        id: 'wide',
        title: 'Wide',
        type: 'iframe',
        url: 'w.html',
        size: '2x1'
      }
    ]
  };
  const strip = (
    instanceId: string,
    anchor: PlacedWidget['anchor'],
    col: number
  ): PlacedWidget => ({
    instanceId,
    extension: ext,
    widget: 'strip',
    anchor,
    col,
    row: 0
  });

  let service: PlotterExtensionService;
  let widgets: PlacedWidget[];
  let config: {
    plotterExtensions: {
      widgets: PlacedWidget[];
      panel: { pages: []; widgets: PlacedWidget[] };
      state?: Record<string, unknown>;
    };
  };
  let saves: number;

  // Wide enough that no two areas lie over each other; plotterext.area-overlap
  // .spec.ts covers narrower screens.
  const windowWidth = window.innerWidth;
  const setWindowWidth = (value: number) =>
    Object.defineProperty(window, 'innerWidth', { configurable: true, value });
  afterEach(() => setWindowWidth(windowWidth));

  beforeEach(() => {
    setWindowWidth(1920);
    // The layout from the field report: four strips fill bottom-right, one
    // sits alone bottom-center.
    widgets = [
      strip('br0', 'br', 0),
      strip('br1', 'br', 1),
      strip('br2', 'br', 2),
      strip('br3', 'br', 3),
      strip('sog', 'cb', 0)
    ];
    saves = 0;
    config = {
      plotterExtensions: { widgets, panel: { pages: [], widgets: [] } }
    };
    const appStub = {
      config,
      debug: () => {},
      saveConfig: () => saves++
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
    (
      service as unknown as { refreshActiveWidgets(): void }
    ).refreshActiveWidgets();
  });

  it('offers every free cell the widget fits, but not its own spot', () => {
    service.startMove('sog');
    const targets = service.moveTargets();
    // its own column resolves to where it already is
    expect(targets.cb).toEqual([
      { col: 1, row: 0 },
      { col: 1, row: 1 }
    ]);
    expect(targets.br).toEqual([]);
    expect(targets.bl).toHaveLength(8);
  });

  it('moves the widget and saves the same placement shape', () => {
    const state = { [ext]: { instances: { sog: { saved: true } } } };
    config.plotterExtensions.state = structuredClone(state);
    service.startMove('sog');
    expect(service.dropMovingWidget('bl', { col: 2, row: 1 })).toBe(true);
    expect(widgets.find((w) => w.instanceId === 'sog')).toEqual(
      strip('sog', 'bl', 2)
    );
    expect(Object.keys(widgets[4]).sort()).toEqual([
      'anchor',
      'col',
      'extension',
      'instanceId',
      'row',
      'widget'
    ]);
    expect(saves).toBe(1);
    expect(service.movingWidget()).toBeNull();
    expect(service.cellOccupied('cb', { col: 0, row: 0 })).toBe(false);
    expect(service.cellOccupied('bl', { col: 2, row: 0 })).toBe(true);
    // the widget's own settings stay with it
    expect(config.plotterExtensions.state).toEqual(state);
  });

  it('refuses a drop on an occupied cell and keeps the move going', () => {
    service.startMove('sog');
    expect(service.dropMovingWidget('br', { col: 0, row: 0 })).toBe(false);
    expect(widgets[4].anchor).toBe('cb');
    expect(saves).toBe(0);
    expect(service.movingWidget()?.instanceId).toBe('sog');
  });

  it('lets a widget move onto cells it partly covers now', () => {
    // bottom-right is full, so the overlap case uses the empty bottom-left
    widgets.push({
      instanceId: 'wide',
      extension: ext,
      widget: 'wide',
      anchor: 'bl',
      col: 0,
      row: 1
    });
    (
      service as unknown as { refreshActiveWidgets(): void }
    ).refreshActiveWidgets();
    service.startMove('wide');
    // col 1 is covered by the widget now; dropping there shifts it right
    expect(service.dropMovingWidget('bl', { col: 1, row: 1 })).toBe(true);
    const wide = widgets.find((w) => w.instanceId === 'wide');
    expect([wide?.anchor, wide?.col, wide?.row]).toEqual(['bl', 1, 1]);
  });

  it('keeps the move going when another widget is removed', () => {
    service.startMove('br0');
    expect(service.moveTargets().br).toEqual([]);
    service.removeWidget('br1');
    expect(service.movingWidget()?.instanceId).toBe('br0');
    expect(service.dropMovingWidget('br', { col: 1, row: 1 })).toBe(true);
    expect(widgets.find((w) => w.instanceId === 'br0')?.col).toBe(1);
  });

  it('ends the move when the moving widget is removed', () => {
    service.startMove('sog');
    service.removeWidget('sog');
    expect(service.movingWidget()).toBeNull();
    expect(service.moveTargets().cb).toEqual([]);
  });

  it('ends a move when a widget is picked to edit', () => {
    service.startMove('sog');
    service.startMapWidgetPick();
    expect(service.movingWidget()).toBeNull();
    expect(service.pickingMapWidget()).toBe(true);
  });

  it('opens the dialog of the widget picked and ends the pick', () => {
    const open = vi
      .spyOn(service, 'openConfigPanel')
      .mockImplementation(() => undefined);
    service.startMapWidgetPick();
    const sog = service.shownWidgets().find((w) => w.instanceId === 'sog');
    service.pickMapWidget(sog as PlacedWidget);
    expect(open).toHaveBeenCalledWith(sog);
    expect(service.pickingMapWidget()).toBe(false);
  });
});
