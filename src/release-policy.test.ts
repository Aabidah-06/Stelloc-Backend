import assert from "node:assert/strict";
import test from "node:test";

import {
  parseReleasePolicy,
  publicReleasePolicy,
  ReleasePolicyError,
  requiredApprovalRoles,
} from "./release-policy.js";

export const approvedPolicy = {
  schemaVersion: 1,
  status: "approved",
  jurisdictions: ["NG"],
  organizationTypes: ["ngo", "government"],
  custodyModel: "non-custodial",
  supportedTokenContractIds: [
    "CDCBXLMB3SEFBLAOVKCFTLXV53A2MAUDD2WQ2SHLLN5WMAY4ARRPBPRF",
  ],
  recordRetentionDays: 365,
  termsUrl: "https://stelloc.example/terms",
  privacyUrl: "https://stelloc.example/privacy",
  approvals: requiredApprovalRoles.map((role) => ({
    role,
    approver: `Test ${role}`,
    approvedAt: "2026-12-06T12:00:00.000Z",
    evidenceUrl: `https://records.example/${role}`,
    evidenceSha256: "a".repeat(64),
  })),
} as const;

test("accepts a complete approved non-custodial release policy", () => {
  const policy = parseReleasePolicy(JSON.stringify(approvedPolicy));
  assert.equal(policy.status, "approved");
  assert.deepEqual(policy.jurisdictions, ["NG"]);
});

test("rejects approved policies with a missing accountable approval", () => {
  const incomplete = {
    ...approvedPolicy,
    approvals: approvedPolicy.approvals.slice(1),
  };
  assert.throws(
    () => parseReleasePolicy(JSON.stringify(incomplete)),
    (error: unknown) => {
      assert.ok(error instanceof ReleasePolicyError);
      assert.match(error.issues.join("\n"), /qualified_counsel/);
      return true;
    },
  );
});

test("public policy output excludes signatory and evidence details", () => {
  const summary = publicReleasePolicy(
    "mainnet",
    JSON.stringify(approvedPolicy),
  );
  assert.equal(summary.mainnetEnabled, true);
  assert.equal("approvals" in summary, false);
  assert.equal(JSON.stringify(summary).includes("records.example"), false);
});
