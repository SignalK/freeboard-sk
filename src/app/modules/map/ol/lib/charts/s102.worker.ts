/// <reference lib="webworker" />
// Reads S-102 datasets off the main thread: HDF5 parsing takes a while.
import { readS102 } from '@dirkwa/s-100/s102';

addEventListener(
  'message',
  (e: MessageEvent<{ id: number; bytes: Uint8Array }>) => {
    const { id, bytes } = e.data;
    readS102(bytes).then(
      (ds) => {
        const buffers = ds.grids.flatMap((g) => [
          g.depth.buffer,
          g.uncertainty.buffer
        ]);
        postMessage({ id, grids: ds.grids }, buffers);
      },
      (err: unknown) => postMessage({ id, error: String(err) })
    );
  }
);
