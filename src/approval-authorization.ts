import { OrganizationError, OrganizationRepository } from "./organizations.js";

export interface PaymentApprovalAuthorizationInput {
  organizationId: string;
  vaultContractId: string;
  allocationId: string;
  requesterMemberId: string;
  approverMemberId: string;
}

export class ApprovalAuthorizationService {
  public constructor(private readonly organizations: OrganizationRepository) {}

  public authorizePaymentApproval(
    input: PaymentApprovalAuthorizationInput,
  ): void {
    if (input.requesterMemberId === input.approverMemberId) {
      throw new ApprovalAuthorizationError(
        "SELF_APPROVAL_FORBIDDEN",
        "A requester cannot approve their own payment",
      );
    }

    const requester = this.requireMemberInOrganization(
      input.requesterMemberId,
      input.organizationId,
    );
    const approver = this.requireMemberInOrganization(
      input.approverMemberId,
      input.organizationId,
    );

    if (!this.organizations.hasRole(requester.id, "requester")) {
      throw new ApprovalAuthorizationError(
        "REQUESTER_ROLE_REQUIRED",
        "The payment requester does not have the requester role",
      );
    }
    if (!this.organizations.hasRole(approver.id, "approver")) {
      throw new ApprovalAuthorizationError(
        "APPROVER_ROLE_REQUIRED",
        "The approving member does not have the approver role",
      );
    }
    if (
      !this.organizations.hasActiveApprovalAuthority({
        organizationId: input.organizationId,
        memberId: approver.id,
        vaultContractId: input.vaultContractId,
        allocationId: input.allocationId,
      })
    ) {
      throw new ApprovalAuthorizationError(
        "APPROVAL_AUTHORITY_REQUIRED",
        "The approver has no active authority for this allocation",
      );
    }
  }

  private requireMemberInOrganization(
    memberId: string,
    organizationId: string,
  ) {
    const member = this.organizations.getMember(memberId);
    if (!member) {
      throw new ApprovalAuthorizationError(
        "MEMBER_NOT_FOUND",
        "Member does not exist",
      );
    }
    if (member.organizationId !== organizationId) {
      throw new ApprovalAuthorizationError(
        "MEMBER_ORGANIZATION_MISMATCH",
        "Member does not belong to this organization",
      );
    }
    return member;
  }
}

export class ApprovalAuthorizationError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApprovalAuthorizationError";
  }
}

export function isApprovalAuthorizationError(
  error: unknown,
): error is ApprovalAuthorizationError {
  return (
    error instanceof ApprovalAuthorizationError ||
    error instanceof OrganizationError
  );
}
