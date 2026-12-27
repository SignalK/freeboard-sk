import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, describe, expect, it } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';

import { PlotterExtensionService } from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';
import {
  ANCHORS,
  AnchorId,
  HOST_API_VERSION,
  PlacedWidget,
  PlotterExtensionManifest
} from './types';

// The map's widget areas have a fixed number of columns, so on a screen
// narrower than about 1540 px they lie over each other (#1649). A widget must
// not be offered a place under another area's widget or drop target.
describe('PlotterExtensionService where widget areas overlap', () => {
  const ext = 'ext';
  const contribution = (id: string, size: '1x1' | '2x1') => ({
    id,
    title: id,
    type: 'iframe' as const,
    url: 'w.html',
    size
  });
  const manifest: PlotterExtensionManifest = {
    name: ext,
    apiVersion: HOST_API_VERSION,
    widgets: [contribution('one', '1x1'), contribution('wide', '2x1')]
  };
  const at = (
    instanceId: string,
    anchor: AnchorId,
    col: number,
    row: number,
    widget = 'one'
  ): PlacedWidget => ({ instanceId, extension: ext, widget, anchor, col, row });

  const windowSize = { width: window.innerWidth, height: window.innerHeight };
  const setWindow = (width: number, height: number) => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: height
    });
  };
  afterEach(() => setWindow(windowSize.width, windowSize.height));

  let service: PlotterExtensionService;
  const setUp = (width: number, height: number, widgets: PlacedWidget[]) => {
    setWindow(width, height);
    TestBed.configureTestingModule({
      providers: [
        PlotterExtensionService,
        RouteBufferRegistry,
        {
          provide: AppFacade,
          useValue: {
            config: {
              plotterExtensions: { widgets, panel: { pages: [], widgets: [] } }
            },
            debug: () => {},
            saveConfig: () => {}
          }
        },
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
  };

  /** The targets as `anchor:col` for one row, in anchor order. */
  const row = (anchors: AnchorId[], r: number) => {
    const targets = service.moveTargets();
    return anchors.flatMap((a) =>
      targets[a].filter((c) => c.row === r).map((c) => `${a}:${c.col}`)
    );
  };

  describe('on a phone in portrait', () => {
    it('offers one row of separate targets along the bottom', () => {
      setUp(375, 812, [at('m', 'tr', 3, 0)]);
      service.startMove('m');
      expect(row(['bl', 'cb', 'br'], 1)).toEqual([
        'bl:0',
        'cb:0',
        'cb:1',
        'br:3'
      ]);
    });

    it('leaves out a cell reaching past the edge of the screen', () => {
      setUp(375, 812, [at('m', 'bl', 0, 1)]);
      service.startMove('m');
      expect(row(['tr'], 0)).not.toContain('tr:0');
    });

    it('leaves out a cell under a widget placed in another area', () => {
      setUp(375, 812, [at('m', 'tr', 3, 0), at('left', 'bl', 1, 1)]);
      service.startMove('m');
      // bl:1 covers 102-198 px, over most of cb:0 (88-185 px)
      expect(row(['cb'], 1)).not.toContain('cb:0');
      expect(service.dropMovingWidget('cb', { col: 0, row: 1 })).toBe(false);
      expect(service.movingWidget()?.instanceId).toBe('m');
    });

    it('checks every cell a wide widget would cover', () => {
      setUp(375, 812, [at('m', 'tr', 2, 0, 'wide'), at('right', 'br', 2, 1)]);
      // bl:0 (0-96 px) is clear of br:2 (177-273 px), but a wide widget there
      // reaches 198 px
      expect(
        service.addableWidgets('bl', { col: 0, row: 1 }).map((c) => c.widget.id)
      ).toEqual(['one']);
      service.startMove('m');
      expect(row(['bl'], 1)).toEqual([]);
    });

    it('does not add a widget under one placed in another area', () => {
      setUp(375, 812, [at('left', 'bl', 1, 1)]);
      expect(service.addableWidgets('cb', { col: 0, row: 1 })).toEqual([]);
      expect(
        service.addableWidgets('bl', { col: 0, row: 1 }).map((c) => c.widget.id)
      ).toEqual(['one']);
    });

    it('ignores a widget this screen hides in another area', () => {
      setUp(375, 812, [
        at('m', 'tr', 3, 0),
        { ...at('left', 'bl', 1, 1), minScreen: 'monitor' }
      ]);
      service.startMove('m');
      expect(row(['cb'], 1)).toContain('cb:0');
    });
  });

  // A lone center widget is centered, half a column over. A second one ends
  // that, so a place beside it counts where the pair would be.
  it.each([375, 441])(
    'offers the place beside a lone center widget at %i px',
    (width) => {
      setUp(width, 812, [at('m', 'tr', 3, 0), at('lone', 'cb', 0, 1)]);
      service.startMove('m');
      expect(row(['cb'], 1)).toEqual(['cb:1']);
      expect(service.dropMovingWidget('cb', { col: 1, row: 1 })).toBe(true);
    }
  );

  // The moving widget is drawn on top, and a tap on it cancels the move, so a
  // place under it could be seen but not tapped.
  it.each([375, 441])(
    'offers no place under the moving widget at %i px',
    (width) => {
      setUp(width, 812, [at('m', 'cb', 0, 1)]);
      service.startMove('m');
      expect(row(['bl', 'br'], 1)).toEqual(['bl:0', 'br:3']);
    }
  );

  it('offers no center place under a moving corner widget', () => {
    setUp(375, 812, [at('stays', 'bl', 0, 1), at('m', 'bl', 1, 1)]);
    service.startMove('m');
    expect(row(['cb'], 1)).not.toContain('cb:0');
  });

  it('keeps both corners beside a lone center widget on a very narrow phone', () => {
    setUp(344, 812, [at('m', 'tr', 3, 0), at('lone', 'cb', 0, 1)]);
    service.startMove('m');
    expect(row(['bl', 'cb', 'br'], 1)).toEqual(['bl:0', 'br:3']);
  });

  it('offers a lone center widget no place that leaves it where it is', () => {
    setUp(375, 812, [at('m', 'cb', 0, 1)]);
    service.startMove('m');
    expect(service.moveTargets().cb).toEqual([]);
  });

  it('holds a center area unshifted during a move only on a phone', () => {
    setUp(375, 812, [at('m', 'tr', 3, 0), at('lone', 'cb', 0, 1)]);
    expect(service.areaShift('cb')).toBe(0.5);
    service.startMove('m');
    expect(service.areaShift('cb')).toBe(0);
    service.cancelMove();
    expect(service.areaShift('cb')).toBe(0.5);

    service.overlaySize.set({ width: 768, height: 812 });
    service.startMove('m');
    expect(service.areaShift('cb')).toBe(0.5);
  });

  it('offers no place across the widget left behind by one of a center pair', () => {
    setUp(1024, 768, [at('m', 'cb', 1, 1), at('stays', 'cb', 0, 1)]);
    service.startMove('m');
    // bl:3 is at 356-469 px, over the widget drawn at 396-509 px
    expect(row(['bl'], 1)).toEqual(['bl:0', 'bl:1', 'bl:2']);
  });

  it('offers a clear place in a center area whose widget is already covered', () => {
    setUp(441, 812, [at('covered', 'cb', 0, 1), at('over', 'br', 2, 1)]);
    expect(
      service.addableWidgets('cb', { col: 0, row: 0 }).map((c) => c.widget.id)
    ).toContain('one');
  });

  it('follows the overlay when a drawer makes it narrower than the window', () => {
    setUp(1920, 1080, [at('m', 'tr', 3, 0)]);
    service.overlaySize.set({ width: 1000, height: 1080 });
    service.startMove('m');
    expect(row(['bl', 'cb', 'br'], 1)).toEqual([
      'bl:0',
      'bl:1',
      'cb:0',
      'cb:1',
      'br:2',
      'br:3'
    ]);
  });

  it('keeps bottom center on a tablet, giving up the far corner columns', () => {
    setUp(1024, 768, [at('m', 'tr', 3, 0)]);
    service.startMove('m');
    expect(row(['bl', 'cb', 'br'], 1)).toEqual([
      'bl:0',
      'bl:1',
      'bl:2',
      'cb:0',
      'cb:1',
      'br:1',
      'br:2',
      'br:3'
    ]);
  });

  it('offers every free cell where the areas lie side by side', () => {
    setUp(1920, 1080, [at('m', 'tr', 3, 0)]);
    service.startMove('m');
    expect(ANCHORS.map((a) => service.moveTargets()[a].length)).toEqual([
      // the edge row of each area; top right less the widget's own cell
      3, 2, 2, 4, 4
    ]);
  });
});
