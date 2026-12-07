import type { RoleCode } from "@prisma/client";

export function isAdmin(roles: RoleCode[]) {
  return roles.includes("ADMIN");
}

export function isManager(roles: RoleCode[]) {
  return roles.includes("MANAGER");
}

export function leadScope(tenantId: number, userId: number, roles: RoleCode[]) {
  if (isManager(roles)) {
    return { tenantId };
  }
  return { tenantId, assigneeId: userId };
}

/** Field view: a lead only if it is assigned to this person. A customer-only stop only if they own it. */
export function assignedToUser(
  place: {
    lead?: { assigneeId: number | null } | null;
    customer?: { ownerId: number | null } | null;
  },
  userId: number,
) {
  if (place.lead) return place.lead.assigneeId === userId;
  if (place.customer) return place.customer.ownerId === userId;
  return false;
}

export function customerScope(tenantId: number, userId: number, roles: RoleCode[]) {
  if (isManager(roles)) {
    return { tenantId };
  }
  return {
    tenantId,
    OR: [{ ownerId: userId }, { leads: { some: { assigneeId: userId } } }],
  };
}

export function publicLead(lead: {
  id: number;
  name: string;
  phone: string;
  contactPerson: string | null;
  businessType: string | null;
  productInterest?: string | null;
  address: string | null;
  mapsLink?: string | null;
  city: string | null;
  latitude?: unknown;
  longitude?: unknown;
  notes: string | null;
  source: string;
  status: string;
  approvalStatus?: string;
  rejectionNote?: string | null;
  temperature: string;
  potential: unknown;
  assigneeId: number | null;
  customerId: number | null;
  createdAt: Date;
  assignee?: { id: number; name: string } | null;
  createdBy?: { id: number; name: string } | null;
  followUps?: { id: number; type: string; dueAt: Date; doneAt: Date | null; notes: string | null }[];
  visits?: { id: number; status: string; outcome: string | null; checkedInAt: Date }[];
  beatMembers?: {
    beat: { id: number; name: string; territory: string | null; active: boolean } | null;
  }[];
}) {
  const lastVisit = lead.visits?.[0];
  const nextFollowUp = lead.followUps
    ?.filter((item) => !item.doneAt)
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())[0];

  const beats = (lead.beatMembers ?? [])
    .map((row) => row.beat)
    .filter((beat): beat is { id: number; name: string; territory: string | null; active: boolean } => Boolean(beat?.active))
    .map((beat) => ({
      id: beat.id,
      name: beat.name,
      hq: beat.territory?.trim() || null,
    }));

  return {
    id: lead.id,
    kind: "lead" as const,
    name: lead.name,
    phone: lead.phone,
    contactPerson: lead.contactPerson,
    businessType: lead.businessType,
    productInterest: lead.productInterest ?? null,
    address: lead.address,
    mapsLink: lead.mapsLink ?? null,
    city: lead.city,
    latitude: lead.latitude != null ? Number(lead.latitude) : null,
    longitude: lead.longitude != null ? Number(lead.longitude) : null,
    notes: lead.notes,
    source: lead.source,
    status: lead.status,
    approvalStatus: lead.approvalStatus ?? "APPROVED",
    rejectionNote: lead.rejectionNote ?? null,
    createdById: lead.createdBy?.id ?? null,
    createdByName: lead.createdBy?.name ?? null,
    temperature: lead.temperature,
    potential: lead.potential ? Number(lead.potential) : null,
    assigneeId: lead.assigneeId,
    assigneeName: lead.assignee?.name ?? null,
    customerId: lead.customerId,
    createdAt: lead.createdAt,
    beats,
    nextFollowUp: nextFollowUp
      ? { id: nextFollowUp.id, type: nextFollowUp.type, dueAt: nextFollowUp.dueAt, notes: nextFollowUp.notes }
      : null,
    lastVisit: lastVisit
      ? { id: lastVisit.id, status: lastVisit.status, outcome: lastVisit.outcome, checkedInAt: lastVisit.checkedInAt }
      : null,
  };
}
