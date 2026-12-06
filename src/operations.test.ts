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
    message: "connection refused",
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
