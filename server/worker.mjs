/**
 * TradeFlow worker — heartbeat + scheduled Admin Command OS monitor checks.
 */
import { adminRunMonitor } from './adminCommand.mjs';

const INTERVAL_MS = 60_000;
const MONITOR_EVERY_MS = 5 * 60_000;
let lastMonitor = 0;

console.log(
  `tradeflow-worker idle · redis=${process.env.REDIS_URL || 'unset'} · prefix=${process.env.REDIS_PREFIX || 'tradeflow:'}`,
);

const tick = async () => {
  console.log(`tradeflow-worker heartbeat ${new Date().toISOString()}`);
  if (Date.now() - lastMonitor < MONITOR_EVERY_MS) return;
  lastMonitor = Date.now();
  try {
    const result = await adminRunMonitor({
      email: 'monitor@tradflow.online',
      mode: 'captain',
    });
    const open = (result.alerts || []).filter((a) => !a.acked).length;
    console.log(`tradeflow-worker monitor ok=${Boolean(result.ok)} open_alerts=${open}`);
  } catch (err) {
    console.log(`tradeflow-worker monitor_error ${err instanceof Error ? err.message : 'failed'}`);
  }
};

void tick();
setInterval(() => {
  void tick();
}, INTERVAL_MS);

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
