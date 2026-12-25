import * as coverage from '@dirkwa/s-100/coverage';
import * as coverageFill from '@dirkwa/s-100/coverage-fill';
import * as instructions from '@dirkwa/s-100/instructions';
import * as portrayClient from '@dirkwa/s-100/portray-client';
import * as render from '@dirkwa/s-100/render';
import * as xslt from '@dirkwa/s-100/xslt';

import type { S100Lib } from './s100-runtime.service';

/** The library as a chart provider's runtime would give it, for specs. */
export const TEST_S100_BASE = 'http://localhost/s100-runtime/test/';

export const testS100Lib: S100Lib = {
  base: TEST_S100_BASE,
  workerUrl: `${TEST_S100_BASE}worker.js`,
  luaWasm: `${TEST_S100_BASE}glue.wasm`,
  render,
  instructions,
  coverage,
  coverageFill,
  xslt,
  portrayClient
};
