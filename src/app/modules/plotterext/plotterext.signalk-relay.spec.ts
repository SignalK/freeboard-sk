import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';
import { messagePort } from 'signalk-plotterext-bus/host';
import {
  connectExtension,
  ExtensionClient
} from 'signalk-plotterext-bus/extension';

import { PlotterExtensionService } from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';

const SOG = 'navigation.speedOverGround';
const DEPTH = 'environment.depth.belowKeel';
const UNSUBSCRIBE_BY_ID = '2.39.0';
const OLDER_SERVER = '2.38.0';

class FakeWebSocket {
  static readonly OPEN = 1;
  static sockets: FakeWebSocket[] = [];
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.sockets.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = 3;
  }

  open(version: string, name = 'signalk-server') {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
    this.onmessage?.({
      data: JSON.stringify({ name, version })
    });
  }
}

describe('PlotterExtensionService Signal K relay', () => {
  let service: PlotterExtensionService;
  const detachers: Array<() => void> = [];
  const clients: ExtensionClient[] = [];

  beforeEach(() => {
    FakeWebSocket.sockets = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        PlotterExtensionService,
        RouteBufferRegistry,
        {
          provide: AppFacade,
          useValue: {
            config: {
              plotterExtensions: { widgets: [] },
              display: { nightMode: false },
              map: { center: [0, 0], zoomLevel: 10 }
            },
            data: { server: {} },
            getFBToken: () => null,
            mapExtent: signal([]),
            mapViewRotation: signal(0),
            saveConfig: () => {},
            debug: () => {},
            isTopWindow: () => false,
            uiCtrl: signal({ forceNightMode: false })
          }
        },
        {
          provide: SignalKClient,
          useValue: {
            server: {
              endpoints: { v1: { 'signalk-ws': 'ws://sk/signalk/v1/stream' } }
            }
          }
        },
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
    vi.unstubAllGlobals();
  });

  async function connect(): Promise<ExtensionClient> {
    const channel = new MessageChannel();
    detachers.push(service.attachEmbeddingHost(messagePort(channel.port1)));
    const client = await connectExtension({
      port: messagePort(channel.port2),
      id: 'widget',
      timeoutMs: 2000,
      onError: () => {}
    });
    clients.push(client);
    return client;
  }

  async function subscribe(client: ExtensionClient, paths: string[]) {
    const { subscriptionId } = (await client.call('signalk.subscribe', {
      paths
    })) as { subscriptionId: string };
    return subscriptionId;
  }

  const unsubscribe = (client: ExtensionClient, subscriptionId: string) =>
    client.call('signalk.unsubscribe', { subscriptionId });

  const subscribedPaths = (socket: FakeWebSocket) =>
    socket.sent
      .filter((msg) => msg['subscribe'])
      .map((msg) => msg['subscriptionId']);

  it('subscribes each path under its own subscriptionId', async () => {
    const client = await connect();
    await subscribe(client, [SOG]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    await subscribe(client, [DEPTH]);

    expect(socket.sent).toEqual([
      {
        context: 'vessels.self',
        subscriptionId: SOG,
        subscribe: [
          { path: SOG, period: 1000, policy: 'instant', minPeriod: 200 }
        ]
      },
      {
        context: 'vessels.self',
        subscriptionId: DEPTH,
        subscribe: [
          { path: DEPTH, period: 1000, policy: 'instant', minPeriod: 200 }
        ]
      }
    ]);
  });

  it('ends a released path by its subscriptionId and keeps the socket', async () => {
    const client = await connect();
    const sog = await subscribe(client, [SOG]);
    await subscribe(client, [DEPTH]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);

    await unsubscribe(client, sog);

    expect(socket.sent.at(-1)).toEqual({ unsubscribe: [SOG] });
    expect(socket.readyState).toBe(FakeWebSocket.OPEN);
    expect(FakeWebSocket.sockets).toHaveLength(1);
  });

  it('subscribes a released path again after its unsubscribe', async () => {
    const client = await connect();
    const sog = await subscribe(client, [SOG]);
    await subscribe(client, [DEPTH]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    await unsubscribe(client, sog);

    await subscribe(client, [SOG]);

    expect(subscribedPaths(socket)).toEqual([SOG, DEPTH, SOG]);
  });

  it('sends no unsubscribe to a server older than subscription ids', async () => {
    const client = await connect();
    const sog = await subscribe(client, [SOG]);
    await subscribe(client, [DEPTH]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(OLDER_SERVER);

    await unsubscribe(client, sog);
    await subscribe(client, [SOG]);

    expect(socket.sent.some((msg) => msg['unsubscribe'])).toBe(false);
    expect(subscribedPaths(socket)).toEqual([SOG, DEPTH]);
  });

  for (const [server, name, version] of [
    ['a beta of the release', 'signalk-server', `${UNSUBSCRIBE_BY_ID}-beta.1`],
    ['another server implementation', 'other-server', UNSUBSCRIBE_BY_ID]
  ]) {
    it(`sends no unsubscribe to ${server}`, async () => {
      const client = await connect();
      const sog = await subscribe(client, [SOG]);
      await subscribe(client, [DEPTH]);
      const socket = FakeWebSocket.sockets[0];
      socket.open(version, name);

      await unsubscribe(client, sog);

      expect(socket.sent.some((msg) => msg['unsubscribe'])).toBe(false);
    });
  }

  const deliver = (
    socket: FakeWebSocket,
    path: string,
    value: unknown,
    $source = 'test'
  ) =>
    socket.onmessage?.({
      data: JSON.stringify({
        updates: [
          {
            timestamp: '2026-12-01T00:00:00Z',
            $source,
            values: [{ path, value }]
          }
        ]
      })
    });

  // The current value is sent before the subscribe call returns, so nothing
  // arriving within a short wait after it means nothing was sent.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('sends the current value to a context subscribing to a path already subscribed', async () => {
    const first = await connect();
    await first.signalk.subscribe([SOG], () => {});
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    deliver(socket, SOG, 3.2);

    const second = await connect();
    const received: unknown[] = [];
    await second.signalk.subscribe([SOG], (ev) => received.push(ev));

    await vi.waitFor(() =>
      expect(received).toEqual([
        {
          path: SOG,
          value: 3.2,
          timestamp: '2026-12-01T00:00:00Z',
          $source: 'test'
        }
      ])
    );
  });

  it('sends a value from every source of the path', async () => {
    const first = await connect();
    await first.signalk.subscribe([DEPTH], () => {});
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    deliver(socket, DEPTH, 4.1, 'sounder.a');
    deliver(socket, DEPTH, 4.3, 'sounder.b');
    deliver(socket, DEPTH, 4.2, 'sounder.a');

    const second = await connect();
    const received: Array<{ $source?: string; value: unknown }> = [];
    await second.signalk.subscribe([DEPTH], (ev) => received.push(ev));

    await vi.waitFor(() =>
      // the source that sent last comes last, as other contexts saw it
      expect(received.map((ev) => [ev.$source, ev.value])).toEqual([
        ['sounder.b', 4.3],
        ['sounder.a', 4.2]
      ])
    );
  });

  it('sends the value to a new handler in a context already holding the path', async () => {
    const client = await connect();
    const first: unknown[] = [];
    await client.signalk.subscribe([SOG], (ev) => first.push(ev));
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    deliver(socket, SOG, 3.2);
    await vi.waitFor(() => expect(first).toHaveLength(1));

    const second: Array<{ value: unknown }> = [];
    await client.signalk.subscribe([SOG], (ev) => second.push(ev));

    await vi.waitFor(() => expect(second.map((ev) => ev.value)).toEqual([3.2]));
  });

  it('sends no value from a connection closed when the last path was released', async () => {
    const client = await connect();
    const unsubscribeSog = await client.signalk.subscribe([SOG], () => {});
    // without subscription ids, only closing the socket ends the path
    FakeWebSocket.sockets[0].open(OLDER_SERVER);
    deliver(FakeWebSocket.sockets[0], SOG, 3.2);
    await unsubscribeSog();

    const other = await connect();
    const received: unknown[] = [];
    await other.signalk.subscribe([SOG], (ev) => received.push(ev));
    await settle();

    expect(FakeWebSocket.sockets).toHaveLength(2);
    expect(received).toEqual([]);
  });

  it('sends the latest value of a path released on a server without subscription ids', async () => {
    // Such a server can't end one subscription, so the path stays streamed
    // and is never subscribed again: the value has to come from the host.
    const client = await connect();
    const unsubscribeSog = await client.signalk.subscribe([SOG], () => {});
    await subscribe(client, [DEPTH]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(OLDER_SERVER);
    deliver(socket, SOG, 3.2);
    await unsubscribeSog();
    deliver(socket, SOG, 3.4);

    const received: Array<{ value: unknown }> = [];
    await client.signalk.subscribe([SOG], (ev) => received.push(ev));

    await vi.waitFor(() =>
      expect(received.map((ev) => ev.value)).toEqual([3.4])
    );
    expect(subscribedPaths(socket)).toEqual([SOG, DEPTH]);
  });

  it('sends no value left from before a path was released', async () => {
    const client = await connect();
    const unsubscribeSog = await client.signalk.subscribe([SOG], () => {});
    await subscribe(client, [DEPTH]);
    const socket = FakeWebSocket.sockets[0];
    socket.open(UNSUBSCRIBE_BY_ID);
    deliver(socket, SOG, 3.2);
    await unsubscribeSog();

    const received: unknown[] = [];
    await client.signalk.subscribe([SOG], (ev) => received.push(ev));
    await settle();

    expect(received).toEqual([]);
  });
});
