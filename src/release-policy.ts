import { z } from "zod";

export const organizationTypes = [
  "ngo",
  "government",
  "corporate",
  "community",
] as const;

export const requiredApprovalRoles = [
  "qualified_counsel",
  "product_owner",
  "security_lead",
  "compliance_owner",
  "treasury_owner",
] as const;

const stellarContractId = z
  .string()
  .regex(/^C[A-Z2-7]{55}$/, "must be a Stellar contract ID");

const approvalSchema = z
  .object({
    role: z.enum(requiredApprovalRoles),
    approver: z.string().min(2).max(160),
    approvedAt: z.string().datetime({ offset: true }),
    evidenceUrl: z.string().url(),
    evidenceSha256: z.string().regex(/^[a-f0-9]{64}$/i),
  })
  .strict();

const releasePolicySchema = z
  .object({
    schemaVersion: z.literal(1),
    status: z.enum(["draft", "approved"]),
    jurisdictions: z
      .array(z.string().regex(/^[A-Z]{2}$/, "must be ISO 3166-1 alpha-2"))
      .min(1)
      .max(32),
    organizationTypes: z.array(z.enum(organizationTypes)).min(1),
    custodyModel: z.literal("non-custodial"),
    supportedTokenContractIds: z.array(stellarContractId).min(1).max(32),
    recordRetentionDays: z.number().int().min(30).max(3_650),
    termsUrl: z.string().url(),
    privacyUrl: z.string().url(),
    approvals: z.array(approvalSchema).max(requiredApprovalRoles.length),
  })
  .strict()
  .superRefine((policy, context) => {
    const uniqueJurisdictions = new Set(policy.jurisdictions);
    if (uniqueJurisdictions.size !== policy.jurisdictions.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["jurisdictions"],
        message: "must not contain duplicates",
      });
    const uniqueTokens = new Set(policy.supportedTokenContractIds);
    if (uniqueTokens.size !== policy.supportedTokenContractIds.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["supportedTokenContractIds"],
        message: "must not contain duplicates",
      });
    const approvedRoles = new Set(policy.approvals.map(({ role }) => role));
    if (approvedRoles.size !== policy.approvals.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approvals"],
        message: "must contain at most one approval per role",
      });
    if (policy.status === "approved")
      for (const role of requiredApprovalRoles)
        if (!approvedRoles.has(role))
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["approvals"],
            message: `approved policy is missing ${role}`,
          });
  });

export type ReleasePolicy = z.infer<typeof releasePolicySchema>;

export class ReleasePolicyError extends Error {
  public constructor(public readonly issues: string[]) {
    super("Invalid legal and treasury release policy");
    this.name = "ReleasePolicyError";
  }
}

export function parseReleasePolicy(value: string): ReleasePolicy {
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    throw new ReleasePolicyError(["must be valid JSON"]);
  }
  const parsed = releasePolicySchema.safeParse(json);
  if (!parsed.success)
    throw new ReleasePolicyError(
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    );
  return parsed.data;
}

export function publicReleasePolicy(
  networkMode: "testnet" | "mainnet",
  value?: string,
) {
  if (!value)
    return {
      networkMode,
      mainnetEnabled: false,
      status: "unapproved",
      custodyModel: "non-custodial",
      jurisdictions: [],
      organizationTypes: [],
      supportedTokenContractIds: [],
      recordRetentionDays: null,
      termsUrl: null,
      privacyUrl: null,
    } as const;
  const policy = parseReleasePolicy(value);
  return {
    networkMode,
    mainnetEnabled: networkMode === "mainnet" && policy.status === "approved",
    status: policy.status,
    custodyModel: policy.custodyModel,
    jurisdictions: policy.jurisdictions,
    organizationTypes: policy.organizationTypes,
    supportedTokenContractIds: policy.supportedTokenContractIds,
    recordRetentionDays: policy.recordRetentionDays,
    termsUrl: policy.termsUrl,
    privacyUrl: policy.privacyUrl,
  };
}
