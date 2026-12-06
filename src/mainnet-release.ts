import { z } from "zod";

export const requiredReleaseGates = [
  "contract_security",
  "transaction_integrity",
  "tenant_access_control",
  "audit_and_migrations",
  "testnet_end_to_end",
  "secrets_and_rotation",
  "backup_restore",
  "monitoring_and_incident",
  "legal_custody_treasury",
] as const;

export const requiredReleaseApprovalRoles = [
  "security_owner",
  "platform_owner",
  "product_treasury_owner",
] as const;

const sha256 = z.string().regex(/^[a-f0-9]{64}$/i, "must be a SHA-256 hash");
const sourceRevision = z
  .string()
  .regex(/^[a-f0-9]{40}$/i, "must be a full Git commit SHA");
const contractId = z
  .string()
  .regex(/^C[A-Z2-7]{55}$/, "must be a Stellar contract ID");
const evidenceReference = z
  .object({
    id: z.string().min(3).max(120),
    gate: z.enum(requiredReleaseGates),
    owner: z.string().min(2).max(160),
    approvedAt: z.string().datetime({ offset: true }),
    url: z.string().url(),
    sha256,
  })
  .strict();
const approval = z
  .object({
    role: z.enum(requiredReleaseApprovalRoles),
    approver: z.string().min(2).max(160),
    approvedAt: z.string().datetime({ offset: true }),
    evidenceUrl: z.string().url(),
    evidenceSha256: sha256,
  })
  .strict();
const escalationContact = z
  .object({
    role: z.enum([
      "security",
      "platform_on_call",
      "incident_commander",
      "treasury",
    ]),
    owner: z.string().min(2).max(160),
    privateContactReference: z.string().url(),
  })
  .strict();
const budget = z
  .object({
    quotedAt: z.string().datetime({ offset: true }),
    validUntil: z.string().datetime({ offset: true }),
    currency: z.literal("USD"),
    xlmUsdRate: z.number().positive(),
    stellarBaseReserveXlm: z.number().nonnegative(),
    estimatedOneTimeReserveXlm: z.number().nonnegative(),
    estimatedMonthlyFeesXlm: z.number().nonnegative(),
    rpcMonthlyUsd: z.number().nonnegative(),
    databaseMonthlyUsd: z.number().nonnegative(),
    backendHostingMonthlyUsd: z.number().nonnegative(),
    frontendHostingMonthlyUsd: z.number().nonnegative(),
    monitoringMonthlyUsd: z.number().nonnegative(),
    contingencyMonthlyUsd: z.number().nonnegative(),
    approvedMonthlyUsdCap: z.number().positive(),
    approvedOneTimeXlmCap: z.number().positive(),
    assumptionsUrl: z.string().url(),
  })
  .strict()
  .superRefine((value, context) => {
    const vendorTotal =
      value.rpcMonthlyUsd +
      value.databaseMonthlyUsd +
      value.backendHostingMonthlyUsd +
      value.frontendHostingMonthlyUsd +
      value.monitoringMonthlyUsd +
      value.contingencyMonthlyUsd;
    if (vendorTotal > value.approvedMonthlyUsdCap)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approvedMonthlyUsdCap"],
        message: `is below the estimated monthly vendor total ${vendorTotal}`,
      });
    if (value.estimatedOneTimeReserveXlm > value.approvedOneTimeXlmCap)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approvedOneTimeXlmCap"],
        message: "is below the estimated one-time Stellar reserve",
      });
  });

const mainnetReleaseSchema = z
  .object({
    schemaVersion: z.literal(1),
    releaseId: z.string().regex(/^stelloc-[a-z0-9][a-z0-9-]{2,80}$/),
    status: z.enum(["NO_GO", "APPROVED_FOR_MAINNET"]),
    backendRevision: sourceRevision,
    vaultContractId: contractId,
    contractWasmSha256: sha256,
    legalPolicySha256: sha256,
    frontendOrigins: z.array(z.string().url()).min(1).max(10),
    budget,
    rollback: z
      .object({
        planUrl: z.string().url(),
        planSha256: sha256,
        testedAt: z.string().datetime({ offset: true }),
      })
      .strict(),
    evidence: z.array(evidenceReference).max(requiredReleaseGates.length),
    approvals: z.array(approval).max(requiredReleaseApprovalRoles.length),
    escalationContacts: z.array(escalationContact).max(4),
  })
  .strict()
  .superRefine((release, context) => {
    const gateIds = new Set(release.evidence.map(({ gate }) => gate));
    if (gateIds.size !== release.evidence.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["evidence"],
        message: "must contain at most one record per gate",
      });
    const approvalRoles = new Set(release.approvals.map(({ role }) => role));
    if (approvalRoles.size !== release.approvals.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approvals"],
        message: "must contain at most one approval per role",
      });
    const contactRoles = new Set(
      release.escalationContacts.map(({ role }) => role),
    );
    if (contactRoles.size !== release.escalationContacts.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["escalationContacts"],
        message: "must contain at most one contact per role",
      });
    if (release.status !== "APPROVED_FOR_MAINNET") return;
    for (const gate of requiredReleaseGates)
      if (!gateIds.has(gate))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["evidence"],
          message: `approved release is missing ${gate}`,
        });
    for (const role of requiredReleaseApprovalRoles)
      if (!approvalRoles.has(role))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["approvals"],
          message: `approved release is missing ${role}`,
        });
    for (const role of [
      "security",
      "platform_on_call",
      "incident_commander",
      "treasury",
    ] as const)
      if (!contactRoles.has(role))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["escalationContacts"],
          message: `approved release is missing ${role}`,
        });
  });

export type MainnetRelease = z.infer<typeof mainnetReleaseSchema>;

export class MainnetReleaseError extends Error {
  public constructor(public readonly issues: string[]) {
    super("Invalid Mainnet release record");
    this.name = "MainnetReleaseError";
  }
}

export function parseMainnetRelease(
  value: string,
  now: Date = new Date(),
): MainnetRelease {
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    throw new MainnetReleaseError(["must be valid JSON"]);
  }
  const parsed = mainnetReleaseSchema.safeParse(json);
  if (!parsed.success)
    throw new MainnetReleaseError(
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    );
  if (
    parsed.data.status === "APPROVED_FOR_MAINNET" &&
    new Date(parsed.data.budget.validUntil).getTime() <= now.getTime()
  )
    throw new MainnetReleaseError([
      "budget.validUntil: approved Mainnet cost authorization has expired",
    ]);
  return parsed.data;
}

export function publicMainnetRelease(value?: string) {
  if (!value)
    return { status: "NO_GO", releaseId: null, approved: false } as const;
  const release = parseMainnetRelease(value);
  return {
    status: release.status,
    releaseId: release.releaseId,
    approved: release.status === "APPROVED_FOR_MAINNET",
    backendRevision: release.backendRevision,
    vaultContractId: release.vaultContractId,
    contractWasmSha256: release.contractWasmSha256,
    budgetValidUntil: release.budget.validUntil,
    approvedMonthlyUsdCap: release.budget.approvedMonthlyUsdCap,
    approvedOneTimeXlmCap: release.budget.approvedOneTimeXlmCap,
  };
}
