/// <reference lib="webworker" />
// Reads S-102 datasets and runs the S-102 portrayal catalogue off the main
// thread: HDF5 parsing and the Lua rules both take a while.
import { readS102 } from '@dirkwa/s-100/s102';
import { Portrayer, type ContextParameter } from '@dirkwa/s-100/portray';
import { coverageDatasetToLua } from '@dirkwa/s-100/lua-data';
import { parseInstructions } from '@dirkwa/s-100/instructions';

import { LatestByKey, TaskQueue } from './portrayal-queue';

/** What the catalogue's rules need to run. */
export interface S102Rules {
  /** Names the catalogue: the rules are loaded again only when it changes. */
  key: string;
  rules: Record<string, string>;
  hostLua: string;
  fcLua: string;
  wasmUri: string;
}

export type S102Request =
  | { id: number; read: Uint8Array }
  | { id: number; portray: S102Rules; params: ContextParameter[] };

const DATASET = coverageDatasetToLua([{ id: '1', code: 'BathymetryCoverage' }]);

const portrayers = new LatestByKey<Portrayer>();
const portrayals = new TaskQueue();

function portray(rules: S102Rules, params: ContextParameter[]) {
  return portrayals.run(() => portrayLookups(rules, params));
}

async function portrayLookups(rules: S102Rules, params: ContextParameter[]) {
  const p = await portrayers.get(rules.key, async () => {
    const made = new Portrayer(
      { rules: rules.rules, host: rules.hostLua },
      rules.wasmUri
    );
    await made.init();
    return made;
  });
  const r = await p.portray(DATASET, rules.fcLua, params);
  if (r.errors.length) {
    console.warn('S-102 portrayal errors', r.errors);
  }
  const coverage = parseInstructions(r.instructions.get('1') ?? '').find(
    (item) => item.kind === 'coverage'
  );
  return coverage?.lookups ?? [];
}

addEventListener('message', (e: MessageEvent<S102Request>) => {
  const msg = e.data;
  if ('read' in msg) {
    readS102(msg.read).then(
      (ds) => {
        // Only the depths are drawn: the uncertainty grids, as large, stay
        // here to be collected.
        const grids = ds.grids.map((g) => ({
          ...g,
          uncertainty: new Float32Array(0)
        }));
        postMessage(
          { id: msg.id, dataset: { ...ds, grids } },
          grids.map((g) => g.depth.buffer)
        );
      },
      (err: unknown) => postMessage({ id: msg.id, error: String(err) })
    );
  } else {
    portray(msg.portray, msg.params).then(
      (lookups) => postMessage({ id: msg.id, lookups }),
      (err: unknown) => postMessage({ id: msg.id, error: String(err) })
    );
  }
});
