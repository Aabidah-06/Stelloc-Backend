import assert from "node:assert/strict";
import test from "node:test";

import { Account, Transaction } from "@stellar/stellar-sdk";

import type { AppConfig } from "./config.js";
import {
  VaultTransactionError,
  VaultTransactionService,
  type VaultTransactionRequest,
} from "./vault-transaction-service.js";

const sourceAccount =
  "GB6EJKARUFK3MOVF76LFGPM26TZVH5T5AAXK6Q2PHTZADLHRCB74D5HJ";
const otherAccount = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const config: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3000,
  LOG_LEVEL: "fatal",
  STELLOC_NETWORK_MODE: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  STELLOC_VAULT_CONTRACT_ID:
    "CDCBXLMB3SEFBLAOVKCFTLXV53A2MAUDD2WQ2SHLLN5WMAY4ARRPBPRF",
  STELLOC_EVENT_START_LEDGER: 1,
};

const requests: VaultTransactionRequest[] = [
  {
    action: "create-allocation",
    sourceAccount,
    allocationId: "1",
    owner: sourceAccount,
    approver: otherAccount,
    token: config.STELLOC_VAULT_CONTRACT_ID,
    perPaymentLimit: "100",
    expiresAtLedger: 99_999,
    allowedRecipients: [otherAccount],
  },
  {
    action: "deposit",
    sourceAccount,
    allocationId: "1",
    from: sourceAccount,
    amount: "50",
  },
  {
    action: "request-payment",
    sourceAccount,
    allocationId: "1",
    recipient: otherAccount,
    amount: "10",
    referenceHex: "ab".repeat(32),
  },
  { action: "approve-payment", sourceAccount, paymentId: "1" },
  { action: "execute-payment", sourceAccount, paymentId: "1" },
];

test("prepares unsigned transactions for every supported vault action", async () => {
  let preparedCount = 0;
  const service = new VaultTransactionService(config, {
    getAccount: async () => new Account(sourceAccount, "1"),
    prepareTransaction: async (transaction) => {
      preparedCount += 1;
      return transaction as Transaction;
    },
  });

  for (const request of requests) {
    const prepared = await service.prepare(request);
    assert.equal(prepared.action, request.action);
    assert.equal(prepared.contractId, config.STELLOC_VAULT_CONTRACT_ID);
    assert.ok(prepared.transactionXdr.length > 0);
  }
  assert.equal(preparedCount, requests.length);
});

test("maps known contract failures to actionable API errors", async () => {
  const service = new VaultTransactionService(config, {
    getAccount: async () => new Account(sourceAccount, "1"),
    prepareTransaction: async () => {
      throw new Error("HostError: Error(Contract, #8)");
    },
  });

  await assert.rejects(service.prepare(requests[2]!), (error: unknown) => {
    assert.ok(error instanceof VaultTransactionError);
    assert.equal(error.code, "RECIPIENT_NOT_ALLOWED");
    assert.equal(error.statusCode, 422);
    return true;
  });
});

test("rejects allocation assets outside the configured release policy", async () => {
  const service = new VaultTransactionService({
    ...config,
    STELLOC_RELEASE_POLICY_JSON: JSON.stringify({
      schemaVersion: 1,
      status: "draft",
      jurisdictions: ["NG"],
      organizationTypes: ["ngo"],
      custodyModel: "non-custodial",
      supportedTokenContractIds: [config.STELLOC_VAULT_CONTRACT_ID],
      recordRetentionDays: 365,
      termsUrl: "https://stelloc.example/terms",
      privacyUrl: "https://stelloc.example/privacy",
      approvals: [],
    }),
  });
  const create = requests[0]!;
  assert.equal(create.action, "create-allocation");
  await assert.rejects(
    service.prepare({ ...create, token: "CUNAPPROVED" }),
    (error: unknown) => {
      assert.ok(error instanceof VaultTransactionError);
      assert.equal(error.code, "TOKEN_NOT_SUPPORTED");
      assert.equal(error.statusCode, 403);
      return true;
    },
  );
});
