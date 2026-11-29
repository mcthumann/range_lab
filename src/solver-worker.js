// Runs the WebAssembly postflop solver off the main thread (one solve at a time, in arrival order).
// Copyright (C) 2026 RangeLab contributors. AGPL-3.0-or-later.
import { wasmRunner } from './real-solver.js';

let wasmUrl = new URL('../solver/rangelab_solver.wasm', import.meta.url);
let runner = null;

async function load() {
  if (runner) return runner;
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`Solver file missing (${response.status})`);
  // Plain byte instantiation: works whatever Content-Type the static server sends for .wasm.
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  runner = wasmRunner(instance);
  return runner;
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.type === 'init') { wasmUrl = new URL(data.wasmUrl, self.location.href); return; }
  if (data.type !== 'solve') return;
  queue = queue.then(async () => {
    let response;
    try {
      const run = await load();
      const started = performance.now();
      response = run(data.request);
      response.ms = Math.round(performance.now() - started);
    } catch (error) {
      // A trap (out of memory, abort) leaves the instance unusable: start fresh next time.
      runner = null;
      response = { ok: false, error: String(error?.message ?? error) };
    }
    self.postMessage({ id: data.id, response });
  });
};
