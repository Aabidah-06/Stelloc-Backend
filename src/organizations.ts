export const memberRoles = [
  "organization_admin",
  "allocation_owner",
  "approver",
  "requester",
  "auditor",
] as const;

export type MemberRole = (typeof memberRoles)[number];

export interface Organization {
  id: string;
  name: string;
}

export interface Member {
  id: string;
  organizationId: string;
  stellarAddress: string;
  displayName: string;
}

export interface ApprovalAuthority {
  id: string;
  organizationId: string;
  memberId: string;
  vaultContractId: string;
  allocationId: string;
  active: boolean;
}

export class OrganizationRepository {
  private readonly organizations = new Map<string, Organization>();
  private readonly members = new Map<string, Member>();
  private readonly roles = new Map<string, Set<MemberRole>>();
  private readonly approvalAuthorities = new Map<string, ApprovalAuthority>();

  public addOrganization(organization: Organization): void {
    this.organizations.set(organization.id, organization);
  }

  public addMember(member: Member): void {
    if (!this.organizations.has(member.organizationId)) {
      throw new OrganizationError(
        "ORGANIZATION_NOT_FOUND",
        "Organization does not exist",
      );
    }
    this.members.set(member.id, member);
  }

  public grantRole(memberId: string, role: MemberRole): void {
    this.requireMember(memberId);
    const roles = this.roles.get(memberId) ?? new Set<MemberRole>();
    roles.add(role);
    this.roles.set(memberId, roles);
  }

  public addApprovalAuthority(authority: ApprovalAuthority): void {
    const member = this.requireMember(authority.memberId);
    if (member.organizationId !== authority.organizationId) {
      throw new OrganizationError(
        "MEMBER_ORGANIZATION_MISMATCH",
        "Approval authority must belong to the member's organization",
      );
    }
    this.approvalAuthorities.set(authority.id, authority);
  }

  public getMember(memberId: string): Member | undefined {
    return this.members.get(memberId);
  }

  public hasRole(memberId: string, role: MemberRole): boolean {
    return this.roles.get(memberId)?.has(role) ?? false;
  }

  public hasActiveApprovalAuthority(input: {
    organizationId: string;
    memberId: string;
    vaultContractId: string;
    allocationId: string;
  }): boolean {
    return [...this.approvalAuthorities.values()].some(
      (authority) =>
        authority.active &&
        authority.organizationId === input.organizationId &&
        authority.memberId === input.memberId &&
        authority.vaultContractId === input.vaultContractId &&
        authority.allocationId === input.allocationId,
    );
  }

  private requireMember(memberId: string): Member {
    const member = this.members.get(memberId);
    if (!member) {
      throw new OrganizationError("MEMBER_NOT_FOUND", "Member does not exist");
    }
    return member;
  }
}

export class OrganizationError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrganizationError";
  }
}
