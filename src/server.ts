import "dotenv/config";

import { Pool } from "pg";

import { ApprovalAuthorizationService } from "./approval-authorization.js";
import { AccessControl } from "./access-control.js";
import { buildApp } from "./app.js";
import { ConfigurationError, readConfig } from "./config.js";
import {
  OrganizationRepository,
  PostgresOrganizationRepository,
} from "./organizations.js";
import { OrganizationAdministrationService } from "./organization-administration.js";
import { verifyMigrations } from "./migrations.js";
import { createWebhookAlertSink, OperationalMonitor } from "./operations.js";
import { VaultTransactionService } from "./vault-transaction-service.js";
import { ResilientRpc } from "./resilient-rpc.js";
import {
  InMemoryTransactionLifecycleStore, PostgresTransactionLifecycleStore, TransactionLifecycleService,
} from "./transaction-lifecycle.js";
import { InMemoryNotificationStore, PostgresNotificationStore, NotificationService } from "./notifications.js";
import { InMemoryImmutableAuditStore, PostgresImmutableAuditStore, ImmutableAuditService } from "./immutable-audit.js";
import {
  InMemoryVaultAuditStore,
  PostgresVaultAuditStore,
  VaultAuditIndexer,
} from "./vault-audit.js";
import {
  InMemoryWalletTransactionSubmissionStore,
  PostgresWalletTransactionSubmissionStore,
  WalletTransactionSubmissionService,
} from "./wallet-transaction-submission.js";

async function start(): Promise<void> {
  try {
    const config = readConfig();
    const databasePool = config.DATABASE_URL
      ? new Pool({ connectionString: config.DATABASE_URL })
      : undefined;
    if (databasePool && config.NODE_ENV === "production")
      await verifyMigrations(databasePool);
    const auditStore = databasePool
      ? new PostgresVaultAuditStore(databasePool)
      : new InMemoryVaultAuditStore();
    const submissionStore = databasePool
      ? new PostgresWalletTransactionSubmissionStore(databasePool)
      : new InMemoryWalletTransactionSubmissionStore();
    const organizations = databasePool
      ? new PostgresOrganizationRepository(databasePool)
      : new OrganizationRepository();
    const operationalMonitor = new OperationalMonitor({
      alertSink: config.STELLOC_ALERT_WEBHOOK_URL
        ? createWebhookAlertSink(config.STELLOC_ALERT_WEBHOOK_URL)
        : undefined,
    });
    const rpc = new ResilientRpc(
      config.STELLAR_RPC_URL,
      (config.STELLAR_RPC_FALLBACK_URLS ?? "").split(",").map(value => value.trim()).filter(Boolean),
      { timeoutMs: config.STELLAR_RPC_TIMEOUT_MS, expectedNetworkPassphrase: config.STELLAR_NETWORK_PASSPHRASE, monitor: operationalMonitor },
    );
    const lifecycle = new TransactionLifecycleService(
      databasePool ? new PostgresTransactionLifecycleStore(databasePool)
        : new InMemoryTransactionLifecycleStore(), config.STELLOC_NETWORK_MODE,
    );
    const notifications = new NotificationService(
      databasePool ? new PostgresNotificationStore(databasePool)
        : new InMemoryNotificationStore(),
      { email: config.STELLOC_NOTIFICATION_EMAIL_WEBHOOK_URL,
        sms: config.STELLOC_NOTIFICATION_SMS_WEBHOOK_URL },
      operationalMonitor,
    );
    const immutableAudit = new ImmutableAuditService(
      databasePool ? new PostgresImmutableAuditStore(databasePool)
        : new InMemoryImmutableAuditStore(),
      config.STELLOC_AUDIT_SIGNING_KEY ?? "development-audit-signing-key-not-for-production",
    );
    const app = buildApp(config, {
      organizations,
      transactionLifecycle: lifecycle,
      notifications,
      immutableAudit,
      operationalMonitor,
      readiness: async () => {
        if (databasePool) await databasePool.query("SELECT 1");
        // Degraded RPC is reflected in readiness. Never broadcast a transaction to probe.
        await rpc.getLatestLedger();
      },
      accessControl: config.STELLOC_ACCESS_TOKENS
        ? new AccessControl(config)
        : undefined,
      approvalAuthorization: new ApprovalAuthorizationService(organizations),
      organizationAdministration: new OrganizationAdministrationService(
        organizations, immutableAudit,
      ),
      vaultTransactions: new VaultTransactionService(config, rpc, lifecycle),
      walletTransactionSubmission: new WalletTransactionSubmissionService(
        config, submissionStore, rpc, lifecycle,
      ),
      vaultAuditIndexer: new VaultAuditIndexer(
        config, auditStore, undefined, operationalMonitor, notifications,
        config.STELLOC_VAULT_ORGANIZATION_ID,
      ),
      vaultAuditStore: auditStore,
    });
    const notificationWorker = setInterval(() => {
      void notifications.dispatch().catch(error =>
        operationalMonitor.recordDependencyFailure("database", "notification_dispatch", error));
    }, 30_000);
    notificationWorker.unref();
    app.addHook("onClose", async () => {
      clearInterval(notificationWorker);
      if (databasePool) await databasePool.end();
    });
    await app.listen({ host: config.HOST, port: config.PORT });
  } catch (error) {
    if (error instanceof ConfigurationError) {
      console.error(
        JSON.stringify({
          error: {
            code: "INVALID_CONFIGURATION",
            message: error.message,
            issues: error.issues,
          },
        }),
      );
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  }
}

void start();
