/// <reference lib="webworker" />
// Keeps S-104 and S-111 datasets open off the main thread: a dataset holds
// days of values, read a time at a time as the chart's time moves.
import type { TimeSeriesDataset } from '@dirkwa/s-100/time-series';
import type { XsltPortrayer } from '@dirkwa/s-100/xslt';

import type { ForecastRequest } from './forecast.service';
import { forecastLib, type ForecastWorkerLib } from './s100-worker-lib';

const open = new Map<number, TimeSeriesDataset<object>>();
let nextHandle = 0;
let portrayer: { key: string; xslt: XsltPortrayer } | undefined;

const libs = new Map<string, Promise<ForecastWorkerLib>>();

function lib(runtime: string): Promise<ForecastWorkerLib> {
  let l = libs.get(runtime);
  if (!l) {
    l = forecastLib(runtime);
    libs.set(runtime, l);
    l.catch(() => libs.delete(runtime));
  }
  return l;
}

const failed = (id: number) => (err: unknown) =>
  postMessage({ id, error: String(err) });

addEventListener('message', (e: MessageEvent<ForecastRequest>) => {
  const msg = e.data;
  if (msg.op === 'close') {
    open.get(msg.handle)?.close();
    open.delete(msg.handle);
    return;
  }
  if (msg.op === 'portray') {
    const key = `${msg.runtime}|${msg.key}`;
    lib(msg.runtime)
      .then((l) => {
        if (portrayer?.key !== key) {
          portrayer = { key, xslt: new l.XsltPortrayer(msg.rules) };
        }
        return portrayer.xslt.portray(msg.xml);
      })
      .then(
        (items) => postMessage({ id: msg.id, items: [...items] }),
        failed(msg.id)
      );
    return;
  }
  if (msg.op === 'open') {
    lib(msg.runtime)
      .then((l): Promise<TimeSeriesDataset<object>> =>
        msg.product === 'S-104' ? l.openS104(msg.bytes) : l.openS111(msg.bytes)
      )
      .then((ds) => {
        const handle = nextHandle++;
        open.set(handle, ds);
        postMessage({
          id: msg.id,
          handle,
          series: ds.series.map(
            ({ bounds, geometry, verticalDatum, times }) => ({
              bounds,
              geometry,
              verticalDatum,
              times
            })
          )
        });
      }, failed(msg.id));
    return;
  }
  try {
    const ds = open.get(msg.handle);
    if (!ds) {
      throw new Error('dataset closed');
    }
    const values = ds.series[msg.series].read(msg.time);
    const buffers = Object.values(values).flatMap((v) =>
      ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : []
    );
    postMessage({ id: msg.id, values }, buffers);
  } catch (err) {
    postMessage({ id: msg.id, error: String(err) });
  }
});
