import { randomUUID } from "node:crypto";
import { type AuthenticatedPrincipal } from "./access-control.js";
import {
  type ApprovalAuthority,
  type Member,
  memberRoles,
  type MemberRole,
  OrganizationError,
  type OrganizationAdministrationStore,
} from "./organizations.js";

export class OrganizationAdministrationService {
  public constructor(private readonly store: OrganizationAdministrationStore) {}
  public async addMember(
    principal: AuthenticatedPrincipal,
    input: Omit<Member, "organizationId">,
  ) {
    await this.requireAdmin(principal);
    await this.store.createMember({
      ...input,
      organizationId: principal.organizationId,
    });
  }
  public async grantRole(
    principal: AuthenticatedPrincipal,
    memberId: string,
    role: MemberRole,
  ) {
    await this.requireAdmin(principal);
    const member = await this.store.getMember(memberId);
    if (!member || member.organizationId !== principal.organizationId)
      throw new OrganizationError(
        "MEMBER_NOT_FOUND",
        "Member does not exist in this organization",
      );
    await this.store.grantMemberRole(memberId, role);
  }
  public async createAuthority(
    principal: AuthenticatedPrincipal,
    input: Omit<ApprovalAuthority, "id" | "organizationId" | "active">,
  ) {
    await this.requireAdmin(principal);
    const member = await this.store.getMember(input.memberId);
    if (!member || member.organizationId !== principal.organizationId)
      throw new OrganizationError(
        "MEMBER_NOT_FOUND",
        "Member does not exist in this organization",
      );
    await this.store.createApprovalAuthority({
      ...input,
      id: randomUUID(),
      organizationId: principal.organizationId,
      active: true,
    });
  }
  public async revokeAuthority(principal: AuthenticatedPrincipal, id: string) {
    await this.requireAdmin(principal);
    await this.store.revokeApprovalAuthority(id, principal.organizationId);
  }
  private async requireAdmin(principal: AuthenticatedPrincipal) {
    if (!(await this.store.hasRole(principal.memberId, "organization_admin")))
      throw new OrganizationError(
        "ORGANIZATION_ADMIN_REQUIRED",
        "Only organization administrators can manage this organization",
      );
  }
}
export const memberRoleSchema = memberRoles;
