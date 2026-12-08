import "dotenv/config";

import { Pool } from "pg";

import { ApprovalAuthorizationService } from "./approval-authorization.js";
import { AccessControl } from "./access-control.js";
import {
  InMemoryWalletAuthStore,
  PostgresWalletAuthStore,
  WalletAuthService,
} from "./wallet-auth.js";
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
    const walletAuth = new WalletAuthService(
      config,
      organizations,
      databasePool
        ? new PostgresWalletAuthStore(databasePool)
        : new InMemoryWalletAuthStore(),
    );
    const operationalMonitor = new OperationalMonitor({
      alertSink: config.STELLOC_ALERT_WEBHOOK_URL
        ? createWebhookAlertSink(config.STELLOC_ALERT_WEBHOOK_URL)
        : undefined,
    });
    const app = buildApp(config, {
      operationalMonitor,
      readiness: databasePool
        ? async () => {
            await databasePool.query("SELECT 1");
          }
        : undefined,
      accessControl: new AccessControl(config, walletAuth),
      walletAuth,
      organizationStore: organizations,
      vaultTenantAccess: async (organizationId, contractId) => {
        if (!databasePool) return false;
        const result = await databasePool.query(
          "SELECT 1 FROM organization_vaults WHERE organization_id = $1 AND vault_contract_id = $2",
          [organizationId, contractId],
        );
        return (result.rowCount ?? 0) > 0;
      },
      approvalAuthorization: new ApprovalAuthorizationService(organizations),
      organizationAdministration: new OrganizationAdministrationService(
        organizations,
      ),
      vaultTransactions: new VaultTransactionService(config),
      walletTransactionSubmission: new WalletTransactionSubmissionService(
        config,
        submissionStore,
      ),
      vaultAuditIndexer: new VaultAuditIndexer(config, auditStore),
      vaultAuditStore: auditStore,
    });
    if (databasePool) app.addHook("onClose", () => databasePool.end());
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
