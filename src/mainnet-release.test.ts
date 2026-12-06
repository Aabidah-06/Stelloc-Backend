import assert from "node:assert/strict";
import test from "node:test";

import {
  MainnetReleaseError,
  parseMainnetRelease,
  publicMainnetRelease,
  requiredReleaseApprovalRoles,
  requiredReleaseGates,
} from "./mainnet-release.js";

const approvedRelease = {
  schemaVersion: 1,
  releaseId: "stelloc-2026-12-mainnet",
  status: "APPROVED_FOR_MAINNET",
  backendRevision: "b".repeat(40),
  vaultContractId: "CDCBXLMB3SEFBLAOVKCFTLXV53A2MAUDD2WQ2SHLLN5WMAY4ARRPBPRF",
  contractWasmSha256: "c".repeat(64),
  legalPolicySha256: "d".repeat(64),
  frontendOrigins: ["https://stelloc.example"],
  budget: {
    quotedAt: "2026-12-06T12:00:00.000Z",
    validUntil: "2027-01-06T12:00:00.000Z",
    currency: "USD",
    xlmUsdRate: 0.25,
    stellarBaseReserveXlm: 0.5,
    estimatedOneTimeReserveXlm: 10,
    estimatedMonthlyFeesXlm: 2,
    rpcMonthlyUsd: 25,
    databaseMonthlyUsd: 20,
    backendHostingMonthlyUsd: 10,
    frontendHostingMonthlyUsd: 0,
    monitoringMonthlyUsd: 10,
    contingencyMonthlyUsd: 15,
    approvedMonthlyUsdCap: 100,
    approvedOneTimeXlmCap: 25,
    assumptionsUrl: "https://records.example/budget",
  },
  rollback: {
    planUrl: "https://records.example/rollback",
    planSha256: "e".repeat(64),
    testedAt: "2026-12-06T12:00:00.000Z",
  },
  evidence: requiredReleaseGates.map((gate) => ({
    id: `evidence-${gate}`,
    gate,
    owner: `Test ${gate}`,
    approvedAt: "2026-12-06T12:00:00.000Z",
    url: `https://records.example/gates/${gate}`,
    sha256: "f".repeat(64),
  })),
  approvals: requiredReleaseApprovalRoles.map((role) => ({
    role,
    approver: `Test ${role}`,
    approvedAt: "2026-12-06T12:00:00.000Z",
    evidenceUrl: `https://records.example/approvals/${role}`,
    evidenceSha256: "1".repeat(64),
  })),
  escalationContacts: [
    "security",
    "platform_on_call",
    "incident_commander",
    "treasury",
  ].map((role) => ({
    role,
    owner: `Test ${role}`,
    privateContactReference: `https://records.example/contacts/${role}`,
  })),
} as const;

test("accepts a complete, funded and unexpired Mainnet release", () => {
  const release = parseMainnetRelease(
    JSON.stringify(approvedRelease),
    new Date("2026-12-07T00:00:00.000Z"),
  );
  assert.equal(release.status, "APPROVED_FOR_MAINNET");
  assert.equal(release.evidence.length, requiredReleaseGates.length);
});

test("rejects an approved release with missing gate evidence", () => {
  const incomplete = {
    ...approvedRelease,
    evidence: approvedRelease.evidence.slice(1),
  };
  assert.throws(
    () => parseMainnetRelease(JSON.stringify(incomplete)),
    (error: unknown) => {
      assert.ok(error instanceof MainnetReleaseError);
      assert.match(error.issues.join("\n"), /contract_security/);
      return true;
    },
  );
});

test("rejects expired cost authorization and underfunded budgets", () => {
  assert.throws(
    () =>
      parseMainnetRelease(
        JSON.stringify(approvedRelease),
        new Date("2027-02-01T00:00:00.000Z"),
      ),
    /Invalid Mainnet release record/,
  );
  const underfunded = {
    ...approvedRelease,
    budget: { ...approvedRelease.budget, approvedMonthlyUsdCap: 1 },
  };
  assert.throws(() => parseMainnetRelease(JSON.stringify(underfunded)));
});

test("public release output excludes owners, contacts and evidence links", () => {
  const summary = publicMainnetRelease(JSON.stringify(approvedRelease));
  const serialized = JSON.stringify(summary);
  assert.equal(summary.approved, true);
  assert.equal(serialized.includes("Test"), false);
  assert.equal(serialized.includes("records.example"), false);
});
