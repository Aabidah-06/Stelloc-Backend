import assert from "node:assert/strict";
import test from "node:test";

import {
  ConfigurationError,
  readConfig,
  STELLAR_MAINNET_PASSPHRASE,
} from "./config.js";

const validEnvironment = {
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  STELLOC_VAULT_CONTRACT_ID:
    "CDCBXLMB3SEFBLAOVKCFTLXV53A2MAUDD2WQ2SHLLN5WMAY4ARRPBPRF",
};

test("reads a valid configuration and applies safe local defaults", () => {
  assert.deepEqual(readConfig(validEnvironment), {
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: 3000,
    LOG_LEVEL: "info",
    STELLOC_EVENT_START_LEDGER: 1,
    ...validEnvironment,
  });
});

test("reports missing Stellar configuration", () => {
  assert.throws(
    () => readConfig({}),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationError);
      assert.match(error.issues.join("\n"), /STELLAR_RPC_URL/);
      assert.match(error.issues.join("\n"), /STELLAR_NETWORK_PASSPHRASE/);
      assert.match(error.issues.join("\n"), /STELLOC_VAULT_CONTRACT_ID/);
      return true;
    },
  );
});

test("rejects Testnet configuration in production", () => {
  assert.throws(
    () =>
      readConfig({
        ...validEnvironment,
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:password@db.example/stelloc",
        STELLOC_ACCESS_TOKENS:
          '[{"token":"not-a-real-secret","organizationId":"org","memberId":"member"}]',
        STELLOC_ALLOWED_ORIGINS: "https://app.example.org",
        STELLOC_METRICS_TOKEN: "a-secure-monitoring-token-with-32-characters",
        STELLOC_ALERT_WEBHOOK_URL: "https://alerts.example.org/stelloc",
      }),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationError);
      assert.match(error.issues.join("\n"), /Mainnet passphrase/);
      assert.match(error.issues.join("\n"), /Testnet RPC/);
      return true;
    },
  );
});

test("accepts explicit Mainnet production configuration", () => {
  const config = readConfig({
    ...validEnvironment,
    NODE_ENV: "production",
    STELLAR_RPC_URL: "https://soroban-rpc.mainnet.example",
    STELLAR_NETWORK_PASSPHRASE: STELLAR_MAINNET_PASSPHRASE,
    DATABASE_URL: "postgresql://user:password@db.example/stelloc",
    STELLOC_ACCESS_TOKENS:
      '[{"token":"not-a-real-secret","organizationId":"org","memberId":"member"}]',
    STELLOC_ALLOWED_ORIGINS: "https://app.example.org",
    STELLOC_METRICS_TOKEN: "a-secure-monitoring-token-with-32-characters",
    STELLOC_ALERT_WEBHOOK_URL: "https://alerts.example.org/stelloc",
  });
  assert.equal(config.NODE_ENV, "production");
});

test("requires an explicit browser origin allowlist in production", () => {
  assert.throws(() =>
    readConfig({
      ...validEnvironment,
      NODE_ENV: "production",
      STELLAR_RPC_URL: "https://soroban-rpc.mainnet.example",
      STELLAR_NETWORK_PASSPHRASE: STELLAR_MAINNET_PASSPHRASE,
      DATABASE_URL: "postgresql://user:password@db.example/stelloc",
      STELLOC_ACCESS_TOKENS: "[]",
      STELLOC_METRICS_TOKEN: "a-secure-monitoring-token-with-32-characters",
      STELLOC_ALERT_WEBHOOK_URL: "https://alerts.example.org/stelloc",
    }),
  );
});
