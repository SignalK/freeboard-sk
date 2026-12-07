/// <reference lib="webworker" />
// Reads S-102 datasets and runs the S-102 portrayal catalogue off the main
// thread: HDF5 parsing and the Lua rules both take a while.
import { readS102 } from '@dirkwa/s-100/s102';
import { Portrayer, type ContextParameter } from '@dirkwa/s-100/portray';
import { coverageDatasetToLua } from '@dirkwa/s-100/lua-data';
import { parseInstructions } from '@dirkwa/s-100/instructions';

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

let portrayer: { key: string; ready: Promise<Portrayer> } | undefined;

async function portray(rules: S102Rules, params: ContextParameter[]) {
  if (portrayer?.key !== rules.key) {
    const p = new Portrayer(
      { rules: rules.rules, host: rules.hostLua },
      rules.wasmUri
    );
    portrayer = { key: rules.key, ready: p.init().then(() => p) };
  }
  const p = await portrayer.ready;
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
        const buffers = ds.grids.flatMap((g) => [
          g.depth.buffer,
          g.uncertainty.buffer
        ]);
        postMessage({ id: msg.id, dataset: ds }, buffers);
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
