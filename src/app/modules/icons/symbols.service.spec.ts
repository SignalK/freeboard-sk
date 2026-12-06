import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { MapImageRegistry } from 'src/app/modules/map/ol/lib/map-image-registry.service';
import { SymbolService } from './symbols.service';

/**
 * load() runs at start-up and again after a login. On a server that refuses
 * anonymous reads the first load fails and only the second returns the
 * provider symbols, so consumers that cache an override (the own-vessel layer,
 * #1202) need a signal that changes on every load, not just the first.
 */
describe('SymbolService reloads', () => {
  const vesselSelf = {
    uuid: 'kip-vessel-self',
    name: 'Own Vessel',
    url: '/plugin/self.svg',
    mediaType: 'image/svg+xml',
    alias: ['fsk:vessel-self']
  };

  const service = (responses: Array<() => Observable<unknown>>) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AppFacade, useValue: { skApiVersion: 2 } },
        {
          provide: SignalKClient,
          useValue: {
            api: {
              get: () => (responses.shift() as () => Observable<unknown>)()
            }
          }
        }
      ]
    });
    return TestBed.inject(SymbolService);
  };

  it('signals each load, so a login that brings an override is seen', async () => {
    const symbols = service([
      () => throwError(() => ({ status: 401 })),
      () => of({ [vesselSelf.uuid]: vesselSelf })
    ]);

    await symbols.load();
    expect(symbols.revision()).toBe(1);
    expect(symbols.hasExternalVersion('vessel-self')).toBe(false);

    await symbols.load();
    expect(symbols.revision()).toBe(2);
    expect(symbols.hasExternalVersion('vessel-self')).toBe(true);
  });

  it('draws the latest provider symbol after a reload, or none once removed', async () => {
    const moved = { ...vesselSelf, url: '/plugin/self-v2.svg' };
    const symbols = service([
      () => of({ [vesselSelf.uuid]: vesselSelf }),
      () => of({ [moved.uuid]: moved }),
      () => of({})
    ]);
    const mapImages = TestBed.inject(MapImageRegistry);
    const drawn = () => mapImages.getExternalSymbol('vessel-self')?.getSrc();

    await symbols.load();
    expect(drawn()).toBe('/plugin/self.svg');

    await symbols.load();
    expect(drawn()).toBe('/plugin/self-v2.svg');

    await symbols.load();
    expect(drawn()).toBeUndefined();
  });

  it('keeps the last good symbols when a reload fails', async () => {
    const symbols = service([
      () => of({ [vesselSelf.uuid]: vesselSelf }),
      () => throwError(() => ({ status: 503 }))
    ]);
    const mapImages = TestBed.inject(MapImageRegistry);

    await symbols.load();
    await symbols.load();

    expect(symbols.revision()).toBe(2);
    expect(symbols.hasExternalVersion('vessel-self')).toBe(true);
    expect(mapImages.getExternalSymbol('vessel-self')?.getSrc()).toBe(
      '/plugin/self.svg'
    );
  });
});

/**
 * A plotter extension names its own button or action art with `symbol`, a
 * Symbols API reference. It is drawn only when it names a provider symbol;
 * otherwise the extension's Material `icon` stands in.
 */
describe('SymbolService extension art', () => {
  const sextant = {
    uuid: 'sights-sextant',
    name: 'Sextant',
    url: '/plotterext/my-sights/sextant.svg',
    mediaType: 'image/svg+xml',
    alias: ['my-sights:sextant']
  };

  const service = (responses: Array<() => Observable<unknown>>) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AppFacade, useValue: { skApiVersion: 2 } },
        {
          provide: SignalKClient,
          useValue: {
            api: {
              get: () => (responses.shift() as () => Observable<unknown>)()
            }
          }
        }
      ]
    });
    return TestBed.inject(SymbolService);
  };

  it('names a provider symbol by its exact reference, and nothing else', async () => {
    const symbols = service([() => of({ [sextant.uuid]: sextant })]);
    await symbols.load();

    expect(symbols.extensionIcon('my-sights:sextant')).toBe(
      'my-sights:sextant'
    );
    expect(symbols.extensionIcon('my-sights:astrolabe')).toBeUndefined();
    // a bare id or default: is a stored skIcon's way to a built-in, not this
    expect(symbols.extensionIcon('sextant')).toBeUndefined();
    expect(symbols.extensionIcon('default:waypoint')).toBeUndefined();
    expect(symbols.extensionIcon(undefined)).toBeUndefined();
    expect(symbols.extensionIcon(42)).toBeUndefined();
  });

  it('draws the art once the symbols load, and stops when they go', async () => {
    const symbols = service([
      () => of({ [sextant.uuid]: sextant }),
      () => of({})
    ]);
    const drawn = computed(() => symbols.extensionIcon('my-sights:sextant'));

    expect(drawn()).toBeUndefined();
    await symbols.load();
    expect(drawn()).toBe('my-sights:sextant');
    await symbols.load();
    expect(drawn()).toBeUndefined();
  });
});
