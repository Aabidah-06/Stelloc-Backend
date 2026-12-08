import assert from "node:assert/strict";
import test from "node:test";

import { OperationalMonitor, type OperationalAlert } from "./operations.js";

test("records dependency failures and delivers a redacted operational alert", async () => {
  const alerts: OperationalAlert[] = [];
  const monitor = new OperationalMonitor({
    alertSink: async (alert) => {
      alerts.push(alert);
    },
    now: () => new Date("2026-12-06T12:00:00.000Z"),
  });

  await monitor.recordDependencyFailure(
    "database",
    "readiness",
    new Error("connection refused"),
  );

  assert.equal(alerts.length, 1);
  assert.deepEqual(alerts[0], {
    service: "stelloc-backend",
    severity: "critical",
    dependency: "database",
    operation: "readiness",
    occurredAt: "2026-12-06T12:00:00.000Z",
    message: "Operational dependency or security control reported a failure",
  });
  assert.match(
    monitor.renderPrometheus(),
    /stelloc_dependency_failures_total\{dependency="database",operation="readiness"\} 1/,
  );
  assert.match(
    monitor.renderPrometheus(),
    /stelloc_alert_delivery_total\{dependency="database",outcome="delivered"\} 1/,
  );
});

test("deduplicates repeated alerts during the cooldown while retaining metrics", async () => {
  let deliveries = 0;
  const monitor = new OperationalMonitor({
    alertSink: async () => {
      deliveries += 1;
    },
    alertCooldownMs: 60_000,
    now: () => new Date("2026-12-06T12:00:00.000Z"),
  });

  await monitor.recordDependencyFailure("stellar_rpc", "event_index", "down");
  await monitor.recordDependencyFailure("stellar_rpc", "event_index", "down");

  assert.equal(deliveries, 1);
  assert.match(
    monitor.renderPrometheus(),
    /stelloc_dependency_failures_total\{dependency="stellar_rpc",operation="event_index"\} 2/,
  );
});

test("exports operational latency, transaction state, indexer lag and abuse metrics", async () => {
  const alerts: OperationalAlert[] = [];
  const monitor = new OperationalMonitor({
    alertSink: async (alert) => { alerts.push(alert); },
  });
  monitor.recordHttpLatency("POST", "/v1/vault/transactions", 83);
  monitor.recordTransactionState("pending");
  monitor.recordIndexerLagSeconds(7);
  await monitor.recordAbuse("rate_limit");
  const metrics = monitor.renderPrometheus();
  assert.match(metrics, /stelloc_http_duration_seconds_count.* 1/);
  assert.match(metrics, /stelloc_transaction_states_total.*pending.* 1/);
  assert.match(metrics, /stelloc_indexer_lag_seconds 7/);
  assert.match(metrics, /stelloc_abuse_events_total.*rate_limit.* 1/);
  assert.equal(alerts[0]?.dependency, "security");
  assert.doesNotMatch(JSON.stringify(alerts), /connection refused|Bearer /);
});
