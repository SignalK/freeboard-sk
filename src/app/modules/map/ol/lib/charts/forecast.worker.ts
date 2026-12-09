/// <reference lib="webworker" />
// Keeps S-104 and S-111 datasets open off the main thread: a dataset holds
// days of values, read a time at a time as the chart's time moves.
import { openS104 } from '@dirkwa/s-100/s104';
import { openS111 } from '@dirkwa/s-100/s111';
import type { TimeSeriesDataset } from '@dirkwa/s-100/time-series';
import { XsltPortrayer } from '@dirkwa/s-100/xslt';

import type { ForecastProduct, ForecastRequest } from './forecast.service';

const open = new Map<number, TimeSeriesDataset<object>>();
let nextHandle = 0;
let portrayer: { key: string; xslt: XsltPortrayer } | undefined;

const openers: Record<
  ForecastProduct,
  (bytes: Uint8Array) => Promise<TimeSeriesDataset<object>>
> = { 'S-104': openS104, 'S-111': openS111 };

addEventListener('message', (e: MessageEvent<ForecastRequest>) => {
  const msg = e.data;
  if (msg.op === 'close') {
    open.get(msg.handle)?.close();
    open.delete(msg.handle);
    return;
  }
  if (msg.op === 'portray') {
    try {
      if (portrayer?.key !== msg.key) {
        portrayer = { key: msg.key, xslt: new XsltPortrayer(msg.rules) };
      }
    } catch (err) {
      postMessage({ id: msg.id, error: String(err) });
      return;
    }
    portrayer.xslt.portray(msg.xml).then(
      (items) => postMessage({ id: msg.id, items: [...items] }),
      (err: unknown) => postMessage({ id: msg.id, error: String(err) })
    );
    return;
  }
  if (msg.op === 'open') {
    openers[msg.product](msg.bytes).then(
      (ds) => {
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
      },
      (err: unknown) => postMessage({ id: msg.id, error: String(err) })
    );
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
