import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';
import { type BusPort } from 'signalk-plotterext-bus/host';
import {
  connectExtension,
  ExtensionClient,
  RpcError
} from 'signalk-plotterext-bus/extension';

import { PlotterExtensionService } from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';
import type { PlotterExtensionWidget } from '../../types';

// Each iframe context kind (widget, panel, background) gets the shared host API
// plus its own handshake context, state scope and kind-specific methods. These
// drive a real extension client through the public attach* methods. The
// embedding-host kind is covered by plotterext.embedding-host.spec.ts.
describe('PlotterExtensionService iframe contexts', () => {
  let service: PlotterExtensionService;
  let config: {
    plotterExtensions: {
      widgets: [];
      panel: { pages: []; widgets: [] };
      state?: object;
    };
  };
  let saveConfig: ReturnType<typeof vi.fn>;
  const detachers: Array<() => void> = [];
  const clients: ExtensionClient[] = [];
  const frames: HTMLIFrameElement[] = [];

  beforeEach(() => {
    localStorage.clear();
    config = {
      plotterExtensions: { widgets: [], panel: { pages: [], widgets: [] } }
    };
    saveConfig = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        PlotterExtensionService,
        RouteBufferRegistry,
        {
          provide: AppFacade,
          useValue: {
            config: Object.assign(config, {
              display: { nightMode: false },
              map: { center: [0, 0], zoomLevel: 10 }
            }),
            saveConfig,
            configReady: true,
            mapExtent: signal([]),
            mapViewRotation: signal(0),
            debug: () => {},
            isTopWindow: () => true,
            uiCtrl: signal({ forceNightMode: false })
          }
        },
        { provide: SignalKClient, useValue: {} },
        { provide: MatDialog, useValue: {} },
        {
          provide: SKResourceService,
          useValue: { routes: signal([]), charts: signal([]) }
        },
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
  });

  afterEach(() => {
    while (clients.length) clients.pop()!.close();
    while (detachers.length) detachers.pop()!();
    while (frames.length) frames.pop()!.remove();
  });

  function frame(): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    frames.push(iframe);
    return iframe;
  }

  // The extension end of an iframe connection: the host's windowPort accepts
  // only messages whose source is the iframe's window, so post as that window.
  function extensionPort(iframe: HTMLIFrameElement): BusPort {
    const win = iframe.contentWindow as Window;
    return {
      post(data) {
        window.dispatchEvent(
          new MessageEvent('message', {
            data,
            origin: window.location.origin,
            source: win
          })
        );
      },
      listen(handler) {
        const fn = (ev: MessageEvent) => handler(ev.data);
        win.addEventListener('message', fn);
        return () => win.removeEventListener('message', fn);
      }
    };
  }

  async function connect(
    attach: (iframe: HTMLIFrameElement) => () => void
  ): Promise<ExtensionClient> {
    const iframe = frame();
    detachers.push(attach(iframe));
    const client = await connectExtension({
      port: extensionPort(iframe),
      timeoutMs: 2000,
      onError: () => {}
    });
    clients.push(client);
    return client;
  }

  async function reason(p: Promise<unknown>): Promise<unknown> {
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RpcError);
    return (err as RpcError).code;
  }

  const METHOD_NOT_FOUND = -32601;

  function stored(): object | undefined {
    return config.plotterExtensions.state;
  }

  function attachGauge(iframe: HTMLIFrameElement): () => void {
    return service.attachWidget(iframe, {
      extension: 'ext-a',
      widget: 'gauge',
      instanceId: 'inst-1'
    } as Parameters<PlotterExtensionService['attachWidget']>[1]);
  }

  it('keeps widget state in the app config and saves it', async () => {
    const client = await connect(attachGauge);
    await client.state.set({ v: 1 });
    expect(stored()).toEqual({
      'ext-a': { instances: { 'inst-1': { v: 1 } } }
    });
    expect(saveConfig).toHaveBeenCalled();
  });

  it('hands a widget the state preset in the app config', async () => {
    config.plotterExtensions.state = {
      'ext-a': {
        instances: { 'inst-1': { path: 'navigation.speedOverGround' } }
      }
    };
    const client = await connect(attachGauge);
    await expect(client.state.get()).resolves.toEqual({
      path: 'navigation.speedOverGround'
    });
  });

  it("moves this browser's earlier widget state into the app config", async () => {
    localStorage.setItem(
      'fb-plotterext-state',
      JSON.stringify({ 'ext-a': { instances: { 'inst-1': { v: 1 } } } })
    );
    const client = await connect(attachGauge);
    await expect(client.state.get()).resolves.toEqual({ v: 1 });
    await client.state.set({ w: 2 });
    expect(stored()).toEqual({
      'ext-a': { instances: { 'inst-1': { v: 1, w: 2 } } }
    });
    expect(localStorage.getItem('fb-plotterext-state')).toBeNull();
  });

  it("keeps this browser's earlier state of widgets the config has no state for", async () => {
    localStorage.setItem(
      'fb-plotterext-state',
      JSON.stringify({
        'ext-a': { instances: { 'inst-1': { v: 1 }, 'inst-2': { v: 2 } } }
      })
    );
    config.plotterExtensions.state = {
      'ext-a': { instances: { 'inst-1': { v: 3 } } }
    };
    const client = await connect(attachGauge);
    await expect(client.state.get()).resolves.toEqual({ v: 3 });
    await client.state.set({ w: 4 });
    expect(stored()).toMatchObject({
      'ext-a': { instances: { 'inst-1': { v: 3, w: 4 }, 'inst-2': { v: 2 } } }
    });
  });

  it("keeps this browser's earlier state when the config cannot be saved", async () => {
    const earlier = JSON.stringify({ 'ext-a': { extension: { v: 1 } } });
    localStorage.setItem('fb-plotterext-state', earlier);
    saveConfig.mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const client = await connect(attachGauge);
    await expect(client.state.set({ w: 2 })).rejects.toBeDefined();
    expect(localStorage.getItem('fb-plotterext-state')).toBe(earlier);
  });

  it("ignores this browser's earlier state when it is not an object", async () => {
    localStorage.setItem('fb-plotterext-state', 'null');
    const client = await connect(attachGauge);
    await client.state.set({ v: 1 });
    expect(stored()).toEqual({
      'ext-a': { instances: { 'inst-1': { v: 1 } } }
    });
    expect(localStorage.getItem('fb-plotterext-state')).toBeNull();
  });

  it('refuses state values JSON cannot hold', async () => {
    const client = await connect(attachGauge);
    expect(await reason(client.state.set({ n: BigInt(1) }))).toBe(-32602);
    expect(stored()).toBeUndefined();
  });

  describe("storage: 'device'", () => {
    const DEVICE_KEY = 'fb-plotterext-device-state';

    function deviceStored(): object {
      return JSON.parse(localStorage.getItem(DEVICE_KEY) ?? '{}');
    }

    function place(...instanceIds: string[]) {
      (config.plotterExtensions.widgets as unknown[]).push(
        ...instanceIds.map((instanceId) => ({
          instanceId,
          extension: 'ext-a',
          widget: 'gauge',
          anchor: 'bottom-right',
          col: 0,
          row: 0
        }))
      );
    }

    it('keeps device state in this browser, apart from the user state', async () => {
      place('inst-1');
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 });
      await client.state.set({ v: 2 }, { storage: 'device' });
      await client.state.set(
        { open: ['a'] },
        {
          scope: 'extension',
          storage: 'device'
        }
      );
      expect(stored()).toEqual({
        'ext-a': { instances: { 'inst-1': { v: 1 } } }
      });
      expect(deviceStored()).toEqual({
        'ext-a': {
          instances: { 'inst-1': { v: 2 } },
          extension: { open: ['a'] }
        }
      });
      await expect(client.state.get()).resolves.toEqual({ v: 1 });
      await expect(
        client.state.get(undefined, { storage: 'device' })
      ).resolves.toEqual({ v: 2 });
      await expect(
        client.state.get(['open'], { scope: 'extension', storage: 'device' })
      ).resolves.toEqual({ open: ['a'] });
    });

    it('never falls back from one store to the other', async () => {
      place('inst-1');
      config.plotterExtensions.state = {
        'ext-a': { instances: { 'inst-1': { only: 'user' } } }
      };
      const client = await connect(attachGauge);
      await expect(
        client.state.get(undefined, { storage: 'device' })
      ).resolves.toEqual({});
      await client.state.set({ only: 'device' }, { storage: 'device' });
      await expect(client.state.get()).resolves.toEqual({ only: 'user' });
    });

    it('does not take device state from the app config or the earlier browser store', async () => {
      place('inst-1');
      localStorage.setItem(
        'fb-plotterext-state',
        JSON.stringify({ 'ext-a': { instances: { 'inst-1': { old: 1 } } } })
      );
      const client = await connect(attachGauge);
      await expect(
        client.state.get(undefined, { storage: 'device' })
      ).resolves.toEqual({});
    });

    it('names the store in state.changed', async () => {
      place('inst-1');
      const client = await connect(attachGauge);
      const seen: unknown[] = [];
      await client.subscribe(['state.changed'], (_n, p) => seen.push(p));
      await client.state.set({ v: 1 });
      await client.state.set({ v: 2 }, { storage: 'device' });
      await vi.waitFor(() => expect(seen).toHaveLength(2));
      expect(seen).toEqual([
        {
          scope: 'instance',
          storage: 'user',
          instanceId: 'inst-1',
          keys: ['v']
        },
        {
          scope: 'instance',
          storage: 'device',
          instanceId: 'inst-1',
          keys: ['v']
        }
      ]);
    });

    it('refuses a storage it does not know', async () => {
      const client = await connect(attachGauge);
      expect(
        await reason(
          client.call('state.set', { storage: 'session', values: { v: 1 } })
        )
      ).toBe(-32602);
      expect(
        await reason(client.call('state.get', { storage: 'session' }))
      ).toBe(-32602);
      expect(stored()).toBeUndefined();
      expect(localStorage.getItem(DEVICE_KEY)).toBeNull();
    });

    it("removes a widget's instance state from both stores", async () => {
      place('inst-1', 'inst-2');
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 });
      await client.state.set({ v: 2 }, { storage: 'device' });
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({
          'ext-a': { instances: { 'inst-1': { v: 2 }, 'inst-2': { w: 3 } } }
        })
      );
      service.removeWidget('inst-1');
      expect(
        (stored() as Record<string, { instances?: object }>)['ext-a'].instances
      ).toEqual({});
      expect(deviceStored()).toEqual({
        'ext-a': { instances: { 'inst-2': { w: 3 } } }
      });
    });

    it('drops device state of widgets no longer placed when it saves', async () => {
      place('inst-1');
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({
          'ext-a': { instances: { gone: { v: 9 } }, extension: { keep: 1 } },
          'ext-b': { instances: { 'also-gone': { v: 8 } } }
        })
      );
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 }, { storage: 'device' });
      expect(deviceStored()).toEqual({
        'ext-a': { instances: { 'inst-1': { v: 1 } }, extension: { keep: 1 } }
      });
    });

    it('keeps device state of widgets on the widget panel', async () => {
      place('inst-1');
      (config.plotterExtensions.panel.widgets as unknown[]).push({
        instanceId: 'on-panel',
        extension: 'ext-a',
        widget: 'gauge',
        anchor: 'page-1',
        col: 0,
        row: 0
      });
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({
          'ext-a': { instances: { 'on-panel': { v: 6 }, gone: { v: 9 } } }
        })
      );
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 }, { storage: 'device' });
      expect(deviceStored()).toEqual({
        'ext-a': { instances: { 'on-panel': { v: 6 }, 'inst-1': { v: 1 } } }
      });
    });

    it('keeps device state of widgets in other saved layouts', async () => {
      place('inst-1');
      service.retainInstances(() => ['other-layout']);
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({
          'ext-a': { instances: { 'other-layout': { v: 7 }, gone: { v: 9 } } }
        })
      );
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 }, { storage: 'device' });
      expect(deviceStored()).toEqual({
        'ext-a': {
          instances: { 'other-layout': { v: 7 }, 'inst-1': { v: 1 } }
        }
      });
    });

    it('tells only a widget still placed that a layout changed its settings', async () => {
      place('inst-1');
      const client = await connect(attachGauge);
      await client.state.set({ path: 'a', size: 1 });
      const seen: unknown[] = [];
      await client.subscribe(['state.changed'], (_n, p) => seen.push(p));

      const placed = config.plotterExtensions
        .widgets as PlotterExtensionWidget[];
      const publish = vi.spyOn(
        service as unknown as {
          publishToExtension: (ext: string, event: string, p: unknown) => void;
        },
        'publishToExtension'
      );
      service.applyLayout({
        widgets: [...placed, { ...placed[0], instanceId: 'inst-new' }],
        instances: {
          'ext-a': { 'inst-1': { path: 'b', size: 1 }, 'inst-new': { x: 1 } }
        }
      });

      // a widget the layout newly places reads its settings when it starts
      expect(
        publish.mock.calls.filter(([, event]) => event === 'state.changed')
      ).toHaveLength(1);
      await vi.waitFor(() => expect(seen).toHaveLength(1));
      expect(seen[0]).toEqual({
        scope: 'instance',
        storage: 'user',
        instanceId: 'inst-1',
        keys: ['path']
      });
      await expect(client.state.get()).resolves.toEqual({
        path: 'b',
        size: 1
      });
    });

    it('drops corrupt entries of the device store instead of failing', async () => {
      place('inst-1');
      localStorage.setItem(
        DEVICE_KEY,
        JSON.stringify({ 'ext-b': null, 'ext-c': 'x', 'ext-d': [1] })
      );
      const client = await connect(attachGauge);
      await client.state.set({ v: 1 }, { storage: 'device' });
      expect(deviceStored()).toEqual({
        'ext-a': { instances: { 'inst-1': { v: 1 } } }
      });
    });

    it('reports a device store this browser cannot write', async () => {
      place('inst-1');
      const client = await connect(attachGauge);
      const setItem = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new DOMException('full', 'QuotaExceededError');
        });
      try {
        const err = await client.state
          .set({ v: 1 }, { storage: 'device' })
          .catch((e: unknown) => e);
        expect(err).toBeInstanceOf(RpcError);
        expect((err as RpcError).data).toMatchObject({
          reason: 'STORAGE_UNAVAILABLE'
        });
      } finally {
        setItem.mockRestore();
      }
    });

    it('keeps device state of unplaced widgets while the settings load', async () => {
      const app = TestBed.inject(AppFacade) as unknown as {
        configReady: boolean;
      };
      app.configReady = false;
      const earlier = { 'ext-b': { instances: { later: { v: 8 } } } };
      localStorage.setItem(DEVICE_KEY, JSON.stringify(earlier));
      const client = await connect(attachGauge);
      await client.state.set(
        { v: 1 },
        { scope: 'extension', storage: 'device' }
      );
      expect(deviceStored()).toEqual({
        ...earlier,
        'ext-a': { extension: { v: 1 } }
      });
    });
  });

  it('gives a widget its instance context, instance state and config-panel methods', async () => {
    const client = await connect((iframe) =>
      service.attachWidget(iframe, {
        extension: 'ext-a',
        widget: 'gauge',
        instanceId: 'inst-1'
      } as Parameters<PlotterExtensionService['attachWidget']>[1])
    );
    expect(client.context).toMatchObject({
      kind: 'widget',
      id: 'gauge',
      instanceId: 'inst-1',
      targetInstance: null
    });
    await client.state.set({ v: 1 });
    expect(stored()).toMatchObject({
      'ext-a': { instances: { 'inst-1': { v: 1 } } }
    });
    expect(await reason(client.call('ui.closePanel'))).toBe(METHOD_NOT_FOUND);
  });

  it('gives a panel its target context, target-instance state and ui.closePanel', async () => {
    const close = vi.fn();
    const client = await connect((iframe) =>
      service.attachPanel(iframe, {
        extension: 'ext-a',
        panel: { id: 'cfg', title: 'Config', type: 'iframe', url: '' },
        targetInstance: 'inst-1',
        targetWidget: 'gauge',
        close
      })
    );
    expect(client.context).toMatchObject({
      kind: 'panel',
      id: 'cfg',
      instanceId: null,
      targetInstance: 'inst-1',
      targetWidget: 'gauge'
    });
    await client.state.set({ w: 2 });
    expect(stored()).toMatchObject({
      'ext-a': { instances: { 'inst-1': { w: 2 } } }
    });
    await client.call('ui.closePanel');
    expect(close).toHaveBeenCalledTimes(1);
    expect(await reason(client.call('ui.openConfigPanel'))).toBe(
      METHOD_NOT_FOUND
    );
  });

  it('gives an overlay config panel its target overlay and extension-scoped state', async () => {
    const client = await connect((iframe) =>
      service.attachPanel(iframe, {
        extension: 'ext-a',
        panel: { id: 'cfg', title: 'Config', type: 'iframe', url: '' },
        targetOverlay: 'depth',
        close: () => {}
      })
    );
    expect(client.context).toMatchObject({
      kind: 'panel',
      id: 'cfg',
      instanceId: null,
      targetInstance: null,
      targetWidget: null,
      targetOverlay: 'depth'
    });
    await client.state.set({ palette: 'blue' });
    expect(stored()).toMatchObject({
      'ext-a': { extension: { palette: 'blue' } }
    });
  });

  it('gives a background runtime extension-scoped state and no panel methods', async () => {
    const client = await connect((iframe) =>
      service.attachBackground(iframe, {
        extension: 'ext-a',
        runtime: { id: 'svc', title: 'Service', type: 'iframe', url: '' }
      })
    );
    expect(client.context).toMatchObject({
      kind: 'background',
      id: 'svc',
      instanceId: null
    });
    await client.state.set({ x: 3 });
    expect(stored()).toMatchObject({ 'ext-a': { extension: { x: 3 } } });
    expect(await reason(client.call('ui.closePanel'))).toBe(METHOD_NOT_FOUND);
    expect(await reason(client.call('ui.openConfigPanel'))).toBe(
      METHOD_NOT_FOUND
    );
  });

  it.each([
    [
      'widget',
      (iframe: HTMLIFrameElement) =>
        service.attachWidget(iframe, {
          extension: 'ext-a',
          widget: 'gauge',
          instanceId: 'inst-1'
        } as Parameters<PlotterExtensionService['attachWidget']>[1])
    ],
    [
      'panel',
      (iframe: HTMLIFrameElement) =>
        service.attachPanel(iframe, {
          extension: 'ext-a',
          panel: { id: 'cfg', title: 'Config', type: 'iframe', url: '' },
          close: () => {}
        })
    ],
    [
      'background',
      (iframe: HTMLIFrameElement) =>
        service.attachBackground(iframe, {
          extension: 'ext-a',
          runtime: { id: 'svc', title: 'Service', type: 'iframe', url: '' }
        })
    ]
  ])('serves the shared host API to a %s', async (_kind, attach) => {
    const client = await connect(attach);
    await expect(client.call('nightMode.get')).resolves.toEqual({
      enabled: false,
      auto: expect.any(Boolean)
    });
    await expect(
      client.call('ui.openPanel', { panel: 'nope' })
    ).rejects.toMatchObject({
      reason: 'UNKNOWN_PANEL'
    });
  });

  describe('events.publish and publish buttons', () => {
    const background = (extension: string) => (iframe: HTMLIFrameElement) =>
      service.attachBackground(iframe, {
        extension,
        runtime: { id: 'svc', title: 'Service', type: 'iframe', url: '' }
      });
    const settle = () => new Promise((r) => setTimeout(r, 20));

    // Three live contexts across two extensions, each subscribed to `topic`.
    async function family(topic: string) {
      const seen: string[] = [];
      const panel = await connect((iframe) =>
        service.attachPanel(iframe, {
          extension: 'ext-a',
          panel: { id: 'p', title: 'P', type: 'iframe', url: '' },
          close: () => {}
        })
      );
      const runtimeA = await connect(background('ext-a'));
      const runtimeB = await connect(background('ext-b'));
      for (const [label, c] of [
        ['a-panel', panel],
        ['a-runtime', runtimeA],
        ['b-runtime', runtimeB]
      ] as const) {
        await c.subscribe([topic], (_name, params) =>
          seen.push(`${label}:${JSON.stringify(params)}`)
        );
      }
      return { panel, seen };
    }

    it('advertises the events.publish capability', async () => {
      const client = await connect(background('ext-a'));
      expect(client.hasCapability('events.publish')).toBe(true);
    });

    it('scope all reaches every extension, the publisher included', async () => {
      const { panel, seen } = await family('ext-a.refresh');
      await panel.publish('ext-a.refresh', { n: 1 });
      await settle();
      expect(seen.sort()).toEqual([
        'a-panel:{"n":1}',
        'a-runtime:{"n":1}',
        'b-runtime:{"n":1}'
      ]);
    });

    it("scope extension stays within the publisher's extension", async () => {
      const { panel, seen } = await family('ext-a.refresh');
      await panel.publish('ext-a.refresh', { n: 2 }, 'extension');
      await settle();
      expect(seen.sort()).toEqual(['a-panel:{"n":2}', 'a-runtime:{"n":2}']);
    });

    it('rejects a wildcard topic with events.badRequest', async () => {
      const client = await connect(background('ext-a'));
      await expect(client.publish('ext-a.*')).rejects.toMatchObject({
        reason: 'events.badRequest'
      });
    });

    it('a publish button with scope extension reaches only its extension', async () => {
      const { seen } = await family('ext-a.refresh');
      service.handleButtonAction('ext-a', {
        id: 'b',
        title: 'B',
        action: { type: 'publish', topic: 'ext-a.refresh', scope: 'extension' }
      });
      await settle();
      expect(seen.sort()).toEqual(['a-panel:undefined', 'a-runtime:undefined']);
    });

    it('a publish button with no scope reaches every extension', async () => {
      const { seen } = await family('ext-a.refresh');
      service.handleButtonAction('ext-a', {
        id: 'b',
        title: 'B',
        action: { type: 'publish', topic: 'ext-a.refresh', params: 5 }
      });
      await settle();
      expect(seen.sort()).toEqual(['a-panel:5', 'a-runtime:5', 'b-runtime:5']);
    });

    it('sendMessage is an alias of publish and defaults to every extension', async () => {
      const { seen } = await family('ext-a.refresh');
      service.handleButtonAction('ext-a', {
        id: 'b',
        title: 'B',
        action: { type: 'sendMessage', topic: 'ext-a.refresh', params: 7 }
      });
      await settle();
      expect(seen.sort()).toEqual(['a-panel:7', 'a-runtime:7', 'b-runtime:7']);
    });

    it('warns instead of throwing for a button with an invalid topic', async () => {
      const { seen } = await family('ext-a.refresh');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(() =>
        service.handleButtonAction('ext-a', {
          id: 'b',
          title: 'B',
          action: { type: 'publish' }
        })
      ).not.toThrow();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
      await settle();
      expect(seen).toEqual([]);
    });
  });

  it('closes the connection on detach', async () => {
    const client = await connect((iframe) =>
      service.attachBackground(iframe, {
        extension: 'ext-a',
        runtime: { id: 'svc', title: 'Service', type: 'iframe', url: '' }
      })
    );
    detachers.pop()!();
    const err = await client
      .call('nightMode.get', undefined, { timeoutMs: 200 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RpcError);
  });
});
