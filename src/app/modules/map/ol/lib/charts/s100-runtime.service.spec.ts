import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Feature from 'ol/Feature';

import { AppFacade } from 'src/app/app.facade';
import {
  runtimeBase,
  S100RuntimeError,
  S100RuntimeService
} from './s100-runtime.service';

const ORIGIN = 'http://boat.local:3000';
const LIST = '/signalk/v1/api/resources/charts/noumea/cells';
const RUNTIME = {
  api: 1,
  version: '1.6.0',
  url: '/signalk-charts-provider-simple/s100-runtime/1.6.0/'
};
const BASE = `${ORIGIN}${RUNTIME.url}`;
const BUILT_IN = `${ORIGIN}/assets/s100-runtime/`;

describe('runtimeBase', () => {
  it("resolves the runtime's folder against the list", () => {
    expect(runtimeBase(LIST, RUNTIME, ORIGIN, BUILT_IN)).toBe(BASE);
    expect(
      runtimeBase(
        `${ORIGIN}${LIST}`,
        { ...RUNTIME, url: '../../rt/' },
        ORIGIN,
        BUILT_IN
      )
    ).toBe(`${ORIGIN}/signalk/v1/api/resources/rt/`);
  });

  it("draws with Freeboard's own copy when the list names no runtime", () => {
    expect(runtimeBase(LIST, undefined, ORIGIN, BUILT_IN)).toBe(BUILT_IN);
  });

  it('asks for a newer chart provider when the runtime is of an older API', () => {
    expect(() =>
      runtimeBase(LIST, { ...RUNTIME, api: 0 }, ORIGIN, BUILT_IN)
    ).toThrow(/newer chart provider/);
  });

  it('asks for a newer Freeboard when the runtime is of a newer API', () => {
    expect(() =>
      runtimeBase(LIST, { ...RUNTIME, api: 2 }, ORIGIN, BUILT_IN)
    ).toThrow(/newer Freeboard/);
  });

  it("refuses a list on another origin, which could name any of this server's paths", () => {
    expect(() =>
      runtimeBase('http://elsewhere/cells', RUNTIME, ORIGIN, BUILT_IN)
    ).toThrow(S100RuntimeError);
  });

  it('refuses a runtime on another origin', () => {
    expect(() =>
      runtimeBase(
        LIST,
        { ...RUNTIME, url: 'http://elsewhere/s100-runtime/1.6.0/' },
        ORIGIN,
        BUILT_IN
      )
    ).toThrow(S100RuntimeError);
  });
});

describe('S100RuntimeService', () => {
  let service: S100RuntimeService;
  let messages: string[];
  let imported: string[];
  let given: Record<string, unknown> | undefined;

  beforeEach(() => {
    messages = [];
    imported = [];
    given = undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: URL) =>
        Promise.resolve(
          url.href.endsWith('runtime.json')
            ? new Response(
                JSON.stringify({
                  api: 1,
                  version: '1.6.0',
                  modules: [],
                  luaWasm: 'glue.wasm'
                })
              )
            : new Response('', { status: 404 })
        )
      )
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: { showMessage: (text: string) => messages.push(text) }
        }
      ]
    });
    service = TestBed.inject(S100RuntimeService);
    service.importModule = (url) => {
      imported.push(url);
      const name = url.slice(url.lastIndexOf('/') + 1);
      return Promise.resolve(
        name === 'ol.js'
          ? {
              useOpenLayers: (parts: Record<string, unknown>) => (given = parts)
            }
          : { name }
      );
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it("loads the runtime's modules once, after giving it the page's OpenLayers", async () => {
    const list = `${location.origin}${LIST}`;
    const [a, b] = await Promise.all([
      service.lib(list, RUNTIME),
      service.lib(list, RUNTIME)
    ]);
    expect(a).toBe(b);
    const base = `${location.origin}${RUNTIME.url}`;
    expect(imported[0]).toBe(`${base}ol.js`);
    expect(imported).toHaveLength(7);
    expect(given?.['Feature']).toBe(Feature);
    expect(a.base).toBe(base);
    expect(a.workerUrl).toBe(`${base}worker.js`);
    expect(a.luaWasm).toBe(`${base}glue.wasm`);
    expect(a.render).toEqual({ name: 'render.js' });
  });

  it('tells the user once why charts are not drawn', async () => {
    const list = `${location.origin}${LIST}`;
    const older = { ...RUNTIME, api: 0 };
    await expect(service.lib(list, older)).rejects.toThrow();
    await expect(service.lib(list, older)).rejects.toThrow();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/your chart provider plugin/);
  });

  it("loads Freeboard's own copy for a list that names no runtime", async () => {
    const list = `${location.origin}${LIST}`;
    const lib = await service.lib(list, undefined);
    expect(lib.base).toBe(
      new URL('assets/s100-runtime/', document.baseURI).href
    );
    expect(imported[0]).toBe(`${lib.base}ol.js`);
    expect(messages).toEqual([]);
  });

  it('loads a runtime again after a failed load', async () => {
    const list = `${location.origin}${LIST}`;
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(/HTTP 404/);
    await expect(service.lib(list, RUNTIME)).resolves.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(messages).toHaveLength(1);
    expect(messages[0]).not.toMatch(/reload/);
  });

  it('refuses a runtime.json that was sent on to another server', async () => {
    const list = `${location.origin}${LIST}`;
    const moved = new Response(
      JSON.stringify({
        api: 1,
        version: '1.6.0',
        modules: [],
        luaWasm: 'glue.wasm'
      })
    );
    Object.defineProperty(moved, 'url', {
      value: 'http://elsewhere/s100-runtime/1.6.0/runtime.json'
    });
    vi.mocked(fetch).mockResolvedValueOnce(moved);
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(/elsewhere/);
    expect(imported).toEqual([]);
  });

  it('does not ask for a reload when the runtime cannot be reached', async () => {
    const list = `${location.origin}${LIST}`;
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(S100RuntimeError);
    expect(messages).toEqual([
      "S-100 charts: the chart provider's library could not be reached."
    ]);
    await expect(service.lib(list, RUNTIME)).resolves.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reports an invalid runtime.json without asking for a reload', async () => {
    const list = `${location.origin}${LIST}`;
    vi.mocked(fetch).mockResolvedValueOnce(new Response('not json'));
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(S100RuntimeError);
    expect(messages).toEqual([
      "S-100 charts: the chart provider's library has an invalid runtime.json."
    ]);
    await expect(service.lib(list, RUNTIME)).resolves.toBeDefined();
  });

  it('gives up on a runtime that never loads, and asks again later', async () => {
    const list = `${location.origin}${LIST}`;
    const importModule = service.importModule;
    service.importModule = () => new Promise(() => undefined);
    service.loadTimeoutMs = 10;
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(S100RuntimeError);
    expect(messages).toEqual([
      "S-100 charts: the chart provider's library did not answer."
    ]);
    service.importModule = importModule;
    await expect(service.lib(list, RUNTIME)).resolves.toBeDefined();
  });

  it('starts no module of a load it gave up on', async () => {
    const list = `${location.origin}${LIST}`;
    const imported: string[] = [];
    service.importModule = (url) => {
      imported.push(url);
      return new Promise(() => undefined);
    };
    let answer: (res: Response) => void = () => undefined;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    service.loadTimeoutMs = 10;
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(S100RuntimeError);
    answer(
      new Response(
        JSON.stringify({
          api: 1,
          version: '1.6.0',
          modules: [],
          luaWasm: 'glue.wasm'
        })
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(imported).toEqual([]);
  });

  it('tells the user to reload the page when a module does not load', async () => {
    const list = `${location.origin}${LIST}`;
    service.importModule = () => Promise.reject(new TypeError('import failed'));
    await expect(service.lib(list, RUNTIME)).rejects.toThrow('import failed');
    expect(messages).toEqual([
      "S-100 charts could not load the chart provider's library: reload the page."
    ]);
  });

  it('refuses a Lua engine on another origin', async () => {
    const list = `${location.origin}${LIST}`;
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          api: 1,
          version: '1.6.0',
          modules: [],
          luaWasm: 'http://elsewhere/glue.wasm'
        })
      )
    );
    await expect(service.lib(list, RUNTIME)).rejects.toThrow(S100RuntimeError);
    expect(imported).toEqual([]);
    expect(messages[0]).toMatch(/elsewhere/);
  });
});
