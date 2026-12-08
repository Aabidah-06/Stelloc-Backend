export type OperationalDependency = "database" | "stellar_rpc" | "security";

export interface OperationalAlert {
  service: "stelloc-backend";
  severity: "critical";
  dependency: OperationalDependency;
  operation: string;
  occurredAt: string;
  message: string;
}

export type AlertSink = (alert: OperationalAlert) => Promise<void>;

interface OperationalMonitorOptions {
  alertSink?: AlertSink;
  alertCooldownMs?: number;
  now?: () => Date;
}

function metricLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return "";
  return `{${entries
    .map(
      ([key, value]) =>
        `${key}="${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`,
    )
    .join(",")}}`;
}

export class OperationalMonitor {
  private readonly counters = new Map<string, number>();
  private readonly lastAlertAt = new Map<string, number>();
  private readonly alertCooldownMs: number;
  private readonly now: () => Date;
  private readonly alertSink?: AlertSink;

  public constructor(options: OperationalMonitorOptions = {}) {
    this.alertSink = options.alertSink;
    this.alertCooldownMs = options.alertCooldownMs ?? 300_000;
    this.now = options.now ?? (() => new Date());
  }

  public recordHttpResponse(method: string, route: string, statusCode: number) {
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    this.increment(`http|${method.toUpperCase()}|${route}|${statusClass}`);
  }

  public recordHttpLatency(method: string, route: string, elapsedMs: number) {
    const seconds = Math.max(0, elapsedMs / 1_000);
    const key = method.toUpperCase() + "|" + route;
    this.increment("latency_count|" + key);
    this.counters.set("latency_sum|" + key, (this.counters.get("latency_sum|" + key) ?? 0) + seconds);
    for (const bucket of [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]) {
      if (seconds <= bucket) this.increment("latency_bucket|" + key + "|" + bucket);
    }
  }

  public recordTransactionState(state: "pending" | "success" | "failed") {
    this.increment("transaction|" + state);
  }

  public recordIndexerLagSeconds(seconds: number) {
    if (Number.isFinite(seconds) && seconds >= 0) this.counters.set("indexer_lag", seconds);
  }

  public async recordAbuse(kind: "rate_limit" | "blocked_origin"): Promise<void> {
    this.increment("abuse|" + kind);
    await this.recordDependencyFailure("security", kind, "Abusive request blocked");
  }

  public async recordDependencyFailure(
    dependency: OperationalDependency,
    operation: string,
    error: unknown,
  ): Promise<void> {
    this.increment(`dependency|${dependency}|${operation}`);
    if (!this.alertSink) return;

    const key = `${dependency}|${operation}`;
    const now = this.now();
    const previous = this.lastAlertAt.get(key);
    if (
      previous !== undefined &&
      now.getTime() - previous < this.alertCooldownMs
    )
      return;

    this.lastAlertAt.set(key, now.getTime());
    // Never relay vendor error text: it can contain credentials or URLs.
    void error;
    const message = "Operational dependency or security control reported a failure";
    try {
      await this.alertSink({
        service: "stelloc-backend",
        severity: "critical",
        dependency,
        operation,
        occurredAt: now.toISOString(),
        message,
      });
      this.increment(`alert|${dependency}|delivered`);
    } catch {
      this.increment(`alert|${dependency}|failed`);
    }
  }

  public renderPrometheus(): string {
    const lines = [
      "# HELP stelloc_http_responses_total HTTP responses grouped by method, route and status class.",
      "# TYPE stelloc_http_responses_total counter",
    ];
    for (const [key, value] of [...this.counters.entries()].sort()) {
      const [kind, first, second, third] = key.split("|");
      if (kind !== "http") continue;
      lines.push(
        `stelloc_http_responses_total${metricLabels({ method: first!, route: second!, status_class: third! })} ${value}`,
      );
    }
    lines.push(
      "# HELP stelloc_dependency_failures_total Database and Stellar RPC operation failures.",
      "# TYPE stelloc_dependency_failures_total counter",
    );
    for (const [key, value] of [...this.counters.entries()].sort()) {
      const [kind, dependency, operation] = key.split("|");
      if (kind !== "dependency") continue;
      lines.push(
        `stelloc_dependency_failures_total${metricLabels({ dependency: dependency!, operation: operation! })} ${value}`,
      );
    }
    lines.push(
      "# HELP stelloc_alert_delivery_total Operational alert delivery outcomes.",
      "# TYPE stelloc_alert_delivery_total counter",
    );
    for (const [key, value] of [...this.counters.entries()].sort()) {
      const [kind, dependency, outcome] = key.split("|");
      if (kind !== "alert") continue;
      lines.push(
        `stelloc_alert_delivery_total${metricLabels({ dependency: dependency!, outcome: outcome! })} ${value}`,
      );
    }
    lines.push("# HELP stelloc_http_duration_seconds HTTP response time.");
    lines.push("# TYPE stelloc_http_duration_seconds histogram");
    lines.push("# HELP stelloc_transaction_states_total Transaction states observed.");
    lines.push("# TYPE stelloc_transaction_states_total counter");
    lines.push("# HELP stelloc_abuse_events_total Blocked potentially abusive requests.");
    lines.push("# TYPE stelloc_abuse_events_total counter");
    for (const [key, value] of [...this.counters.entries()].sort()) {
      const [kind, first, second, third] = key.split("|");
      // Emit complete, cumulative bucket series including +Inf for every route.
      if (kind === "latency_count") {
        for (const limit of [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]) {
          const count = this.counters.get("latency_bucket|" + first + "|" + second + "|" + limit) ?? 0;
          lines.push("stelloc_http_duration_seconds_bucket" + metricLabels({ method: first!, route: second!, le: String(limit) }) + " " + count);
        }
        lines.push("stelloc_http_duration_seconds_bucket" + metricLabels({ method: first!, route: second!, le: "+Inf" }) + " " + value);
      }
      if (kind === "latency_count") lines.push("stelloc_http_duration_seconds_count" + metricLabels({ method: first!, route: second! }) + " " + value);
      if (kind === "latency_sum") lines.push("stelloc_http_duration_seconds_sum" + metricLabels({ method: first!, route: second! }) + " " + value);
      if (kind === "transaction") lines.push("stelloc_transaction_states_total" + metricLabels({ state: first! }) + " " + value);
      if (kind === "abuse") lines.push("stelloc_abuse_events_total" + metricLabels({ kind: first! }) + " " + value);
    }
    lines.push("# HELP stelloc_indexer_lag_seconds Age of latest indexed ledger event.");
    lines.push("# TYPE stelloc_indexer_lag_seconds gauge");
    if (this.counters.has("indexer_lag")) lines.push("stelloc_indexer_lag_seconds " + this.counters.get("indexer_lag"));
    return `${lines.join("\n")}\n`;
  }

  private increment(key: string) {
    this.counters.set(key, (this.counters.get(key) ?? 0) + 1);
  }
}

export function createWebhookAlertSink(webhookUrl: string): AlertSink {
  return async (alert) => {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(alert),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok)
      throw new Error(`Alert webhook returned HTTP ${response.status}`);
  };
}
