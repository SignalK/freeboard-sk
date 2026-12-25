// The library modules Freeboard's own workers use, loaded from the chart
// provider's S-100 runtime (see `S100RuntimeService`), whose folder each
// request names.
import type { DrawingLib } from './s102-drawing';
import { RUNTIME_LOAD_TIMEOUT_MS, within } from './deadline';

type Module<T> = Promise<T>;

/** One module of the runtime, given up on once the deadline passes. */
export function loadModule<T>(
  runtime: string,
  name: string,
  importUrl: (url: string) => Promise<unknown> = (url) =>
    import(/* @vite-ignore */ url)
): Module<T> {
  const url = new URL(`${name}.js`, runtime).href;
  return within(
    importUrl(url) as Module<T>,
    RUNTIME_LOAD_TIMEOUT_MS,
    () => new Error(`${url}: no answer in ${RUNTIME_LOAD_TIMEOUT_MS / 1000} s`)
  );
}

const load = <T>(runtime: string, name: string): Module<T> =>
  loadModule<T>(runtime, name);

export interface S102WorkerLib extends DrawingLib {
  readS102: typeof import('@dirkwa/s-100/s102').readS102;
  Portrayer: typeof import('@dirkwa/s-100/portray').Portrayer;
  coverageDatasetToLua: typeof import('@dirkwa/s-100/lua-data').coverageDatasetToLua;
  parseInstructions: typeof import('@dirkwa/s-100/instructions').parseInstructions;
}

export async function workerLib(runtime: string): Promise<S102WorkerLib> {
  const [s102, portray, luaData, instructions, coverageFill, depth] =
    await Promise.all([
      load<typeof import('@dirkwa/s-100/s102')>(runtime, 's102'),
      load<typeof import('@dirkwa/s-100/portray')>(runtime, 'portray'),
      load<typeof import('@dirkwa/s-100/lua-data')>(runtime, 'lua-data'),
      load<typeof import('@dirkwa/s-100/instructions')>(
        runtime,
        'instructions'
      ),
      load<typeof import('@dirkwa/s-100/coverage-fill')>(
        runtime,
        'coverage-fill'
      ),
      load<typeof import('@dirkwa/s-100/depth')>(runtime, 'depth')
    ]);
  return {
    readS102: s102.readS102,
    Portrayer: portray.Portrayer,
    coverageDatasetToLua: luaData.coverageDatasetToLua,
    parseInstructions: instructions.parseInstructions,
    coverageImage: coverageFill.coverageImage,
    depthContour: depth.depthContour,
    gridExtent: depth.gridExtent
  };
}

export interface ForecastWorkerLib {
  openS104: typeof import('@dirkwa/s-100/s104').openS104;
  openS111: typeof import('@dirkwa/s-100/s111').openS111;
  XsltPortrayer: typeof import('@dirkwa/s-100/xslt').XsltPortrayer;
}

export async function forecastLib(runtime: string): Promise<ForecastWorkerLib> {
  const [s104, s111, xslt] = await Promise.all([
    load<typeof import('@dirkwa/s-100/s104')>(runtime, 's104'),
    load<typeof import('@dirkwa/s-100/s111')>(runtime, 's111'),
    load<typeof import('@dirkwa/s-100/xslt')>(runtime, 'xslt')
  ]);
  return {
    openS104: s104.openS104,
    openS111: s111.openS111,
    XsltPortrayer: xslt.XsltPortrayer
  };
}
