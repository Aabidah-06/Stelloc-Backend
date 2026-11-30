import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "./app.js";
import { ApprovalAuthorizationService } from "./approval-authorization.js";
import type { AppConfig } from "./config.js";
import { OrganizationRepository } from "./organizations.js";

const config: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3000,
  LOG_LEVEL: "fatal",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
};

test("reports service health", async (t) => {
  const app = buildApp(config);
  t.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    status: "ok",
    service: "stelloc-backend",
    environment: "test",
  });
});

test("returns a structured error for an unknown route", async (t) => {
  const app = buildApp(config);
  t.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/unknown" });
  assert.equal(response.statusCode, 404);
  assert.equal(response.json().error.code, "NOT_FOUND");
  assert.equal(typeof response.json().error.requestId, "string");
});

test("the API forbids a requester from authorizing their own payment", async (t) => {
  const organizationId = "9a86f1b9-71b8-4e1f-b50d-3fd2d7310c54";
  const requesterMemberId = "5e84b3b3-7345-49d2-bd65-4712e0f165aa";
  const repository = new OrganizationRepository();
  repository.addOrganization({
    id: organizationId,
    name: "Example Foundation",
  });
  repository.addMember({
    id: requesterMemberId,
    organizationId,
    stellarAddress: "GREQUESTER",
    displayName: "Requester",
  });
  repository.grantRole(requesterMemberId, "requester");
  const app = buildApp(config, {
    approvalAuthorization: new ApprovalAuthorizationService(repository),
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/v1/payment-approvals/authorize",
    payload: {
      organizationId,
      vaultContractId:
        "CDCBXLMB3SEFBLAOVKCFTLXV53A2MAUDD2WQ2SHLLN5WMAY4ARRPBPRF",
      allocationId: "1",
      requesterMemberId,
      approverMemberId: requesterMemberId,
    },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error.code, "SELF_APPROVAL_FORBIDDEN");
});
