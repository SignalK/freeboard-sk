import type { ContextParameter, Portrayer } from '@dirkwa/s-100/portray';

import { RUNTIME_LOAD_TIMEOUT_MS, within } from './deadline';
import { LatestByKey, TaskQueue } from './portrayal-queue';
import type { S102WorkerLib } from './s100-worker-lib';
import type { S102Rules } from './s102.worker';

const COVERAGES = [{ id: '1', code: 'BathymetryCoverage' }];

const noAnswer = (what: string) => () =>
  new Error(`${what}: no answer in ${RUNTIME_LOAD_TIMEOUT_MS / 1000} s`);

/**
 * The S-102 catalogue's colour lookups, from the Lua engine of each chart's
 * runtime. One portrayal runs at a time; an engine that never answers is
 * given up on, so it does not hold up the other charts' portrayals.
 */
export class S102Lookups {
  private portrayers = new LatestByKey<Portrayer>();
  private portrayals = new TaskQueue();

  /**
   * Portrays once `l` has loaded, outside the queue: a runtime that does not
   * load must not hold up the other runtimes' portrayals.
   */
  portrayWith(
    l: Promise<S102WorkerLib>,
    runtime: string,
    rules: S102Rules,
    params: ContextParameter[]
  ) {
    return l.then((lib) => this.portray(lib, runtime, rules, params));
  }

  portray(
    l: S102WorkerLib,
    runtime: string,
    rules: S102Rules,
    params: ContextParameter[]
  ) {
    return this.portrayals.run(() => this.lookups(l, runtime, rules, params));
  }

  private async lookups(
    l: S102WorkerLib,
    runtime: string,
    rules: S102Rules,
    params: ContextParameter[]
  ) {
    const key = `${runtime}|${rules.key}`;
    const p = await this.portrayers.get(key, async () => {
      const made = new l.Portrayer(
        { rules: rules.rules, host: rules.hostLua },
        rules.wasmUri
      );
      await within(
        made.init(),
        RUNTIME_LOAD_TIMEOUT_MS,
        noAnswer('S-102 Lua engine')
      );
      return made;
    });
    const r = await within(
      p.portray(l.coverageDatasetToLua(COVERAGES), rules.fcLua, params),
      RUNTIME_LOAD_TIMEOUT_MS,
      noAnswer('S-102 portrayal')
    ).catch((err: unknown) => {
      // An engine stuck in a portrayal answers no later one either.
      this.portrayers.forget(key);
      throw err;
    });
    if (r.errors.length) {
      console.warn('S-102 portrayal errors', r.errors);
    }
    const coverage = l
      .parseInstructions(r.instructions.get('1') ?? '')
      .find((item) => item.kind === 'coverage');
    return coverage?.lookups ?? [];
  }
}
