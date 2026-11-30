import assert from "node:assert/strict";
import test from "node:test";

import { ConfigurationError, readConfig } from "./config.js";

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
