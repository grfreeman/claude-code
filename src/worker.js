// worker.js — Web Worker for batch simulation (keeps the UI thread responsive)
import { runBatch } from './engine.js';
import { buildStrategyMap } from './strategies.js';

self.onmessage = function (e) {
  const { config, numSims } = e.data;

  const strategies = buildStrategyMap(config.playerConfigs);

  const result = runBatch(config, strategies, numSims, (progress) => {
    self.postMessage({ type: 'progress', progress });
  });

  self.postMessage({ type: 'done', result });
};
