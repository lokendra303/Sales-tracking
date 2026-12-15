import type { RoleCode } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { badRequest, forbidden, notFound } from "../../lib/errors.js";
import { notifyLeadAssigned } from "../../lib/lead-push.js";
import { assignedToUser, isManager } from "../crm/crm.helpers.js";
import {
  calendarIso,
  calendarToDate,
  cycleDayIndex,
  isoDay,
  movePlannedTo,
  parseDay,
  plannedAtFor,
  publicStop,
  weekStartSunday,
} from "./beat.helpers.js";

const stopInclude = { lead: true, customer: true };

async function requireSalesUser(tenantId: number, userId: number) {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, status: "ACTIVE" },
    include: { roles: { include: { role: true } } },
  });
  if (!user) throw notFound("Salesperson not found.");
  const roles = user.roles.map((item) => item.role.code);
  if (!roles.includes("SALES_EXECUTIVE") || roles.includes("ADMIN") || roles.includes("MANAGER")) {
    throw badRequest("Beat planning is only for sales executives.");
  }
  return user;
}

function parseRepeat(value: string | null | undefined) {
  if (!value) return [];
  const days = value
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 29);
  return [...new Set(days)].sort((a, b) => a - b);
}

function formatRepeat(days: number[]) {
  const clean = [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 29))].sort((a, b) => a - b);
  return clean.length ? clean.join(",") : null;
}

function cleanOffsets(days: number[], every: number) {
  return [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day < every))].sort((a, b) => a - b);
}

function storedEvery(row: { repeatEvery?: number | null; repeatDays?: string | null }) {
  if (row.repeatEvery != null && row.repeatEvery >= 2 && row.repeatEvery <= 30) return row.repeatEvery;
  if (row.repeatDays) return 7;
  return null;
}

async function resolveHq(tenantId: number, hqId?: number, hqName?: string) {
  if (hqId) {
    const hq = await prisma.hq.findFirst({ where: { id: hqId, tenantId } });
    if (!hq) throw notFound("HQ not found.");
    return hq;
  }
  const name = hqName?.trim() ?? "";
  if (!name) throw badRequest("Select an HQ or add one.");
  if (name.length > 160) throw badRequest("HQ name is too long.");
  const rows = await prisma.hq.findMany({ where: { tenantId } });
  const match = rows.find((row) => row.name.toLowerCase() === name.toLowerCase());
  if (match) return match;
  try {
    return await prisma.hq.create({ data: { tenantId, name } });
  } catch {
    const again = await prisma.hq.findMany({ where: { tenantId } });
    const created = again.find((row) => row.name.toLowerCase() === name.toLowerCase());
    if (created) return created;
    throw badRequest("Could not add that HQ.");
  }
}

/** Write a 2–30 day cycle so the beat repeats without a daily assignment. */
async function applyCyclePlan(input: {
  tenantId: number;
  roles: RoleCode[];
  userId: number;
  beatId: number;
  every: number;
  days: number[];
}) {
  const every = input.every;
  const offsets = cleanOffsets(input.days, every);
  const siblings = await prisma.beat.findMany({
    where: { tenantId: input.tenantId, assigneeId: input.userId, id: { not: input.beatId } },
    select: { id: true, repeatDays: true, repeatEvery: true },
  });
  const siblingPlan = siblings.map((row) => {
    const rowEvery = storedEvery(row);
    const before = rowEvery === every ? cleanOffsets(parseRepeat(row.repeatDays), every) : [];
    return {
      id: row.id,
      rowEvery,
      before,
      days: before.filter((day) => !offsets.includes(day)),
    };
  });
  for (const row of siblingPlan) {
    if (row.rowEvery !== every || row.days.length === row.before.length) continue;
    await prisma.beat.update({
      where: { id: row.id },
      data: { repeatDays: formatRepeat(row.days) },
    });
  }

  const today = isoDay();
  const existing = await getSchedule(input.tenantId, input.userId, today);
  const owned = await prisma.beat.findMany({
    where: { tenantId: input.tenantId, assigneeId: input.userId },
    select: { id: true },
  });
  const ownedIds = new Set(owned.map((row) => row.id));
  const sameCycle = existing.cycleLength === every;
  const start = every === 7 ? weekStartSunday(today) : sameCycle ? existing.startDate : today;
  const days: Record<string, number | null> = {};
  for (let day = 0; day < every; day++) {
    if (offsets.includes(day)) {
      days[String(day)] = input.beatId;
      continue;
    }
    const prev = sameCycle ? (existing.days[day]?.beatId ?? null) : null;
    const prevSibling = siblingPlan.find((row) => row.id === prev);
    if (
      prev &&
      prev !== input.beatId &&
      ownedIds.has(prev) &&
      prevSibling?.rowEvery === every &&
      prevSibling.days.includes(day)
    ) {
      days[String(day)] = prev;
      continue;
    }
    const other = siblingPlan.find((row) => row.rowEvery === every && row.days.includes(day));
    days[String(day)] = other && ownedIds.has(other.id) ? other.id : null;
  }

  await putSchedule({
    tenantId: input.tenantId,
    roles: input.roles,
    userId: input.userId,
    cycleLength: every,
    startDate: start,
    days,
  });
  await ensureScheduledDayStops(input.tenantId, input.userId, today);

  const dayIndex = cycleDayIndex(start, every, today);
  const scheduledId = dayIndex == null ? null : (days[String(dayIndex)] ?? null);
  const { start: dayStart, end: dayEnd } = parseDay(today);
  const todayStops = await prisma.beatStop.findMany({
    where: { tenantId: input.tenantId, userId: input.userId, plannedAt: { gte: dayStart, lte: dayEnd } },
    select: { id: true, beatId: true, visits: { select: { id: true } } },
  });
  const extras = todayStops.filter((stop) => stop.visits.length === 0 && stop.beatId !== scheduledId);
  if (extras.length) {
    await prisma.beatStop.deleteMany({ where: { id: { in: extras.map((stop) => stop.id) } } });
  }
}

function targetUserId(roles: RoleCode[], selfId: number, requested?: number) {
  if (isManager(roles)) {
    if (!requested) throw badRequest("Pick a salesperson.");
    return requested;
  }
  return selfId;
}

async function stopsForDay(tenantId: number, userId: number, date: string) {
  const { start, end } = parseDay(date);
  return prisma.beatStop.findMany({
    where: { tenantId, userId, plannedAt: { gte: start, lte: end } },
    include: stopInclude,
    orderBy: { sequence: "asc" },
  });
}

export async function overview(tenantId: number, date: string) {
  const { start, end } = parseDay(date);
  const people = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      roles: { some: { role: { code: "SALES_EXECUTIVE" } } },
      NOT: { roles: { some: { role: { code: { in: ["ADMIN", "MANAGER"] } } } } },
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!people.length) return { date, people: [] };
  const counts = await prisma.beatStop.groupBy({
    by: ["userId"],
    where: { tenantId, plannedAt: { gte: start, lte: end }, userId: { in: people.map((item) => item.id) } },
    _count: { id: true },
  });
  const byUser = new Map(counts.map((row) => [row.userId, row._count.id]));
  return {
    date,
    people: people.map((person) => ({
      userId: person.id,
      name: person.name,
      stopCount: byUser.get(person.id) ?? 0,
    })),
  };
}

export async function listBeat(input: {
  tenantId: number;
  userId: number;
  roles: RoleCode[];
  date?: string;
  forUserId?: number;
}) {
  const { date } = parseDay(input.date);
  if (isManager(input.roles) && !input.forUserId) {
    return overview(input.tenantId, date);
  }

  const userId = targetUserId(input.roles, input.userId, input.forUserId);
  const user = await requireSalesUser(input.tenantId, userId);
  const ensured = await ensureScheduledDayStops(input.tenantId, userId, date);
  const loaded = ensured.stops.length ? ensured.stops : await stopsForDay(input.tenantId, userId, date);
  const stops = loaded.filter((stop) => assignedToUser(stop, userId));
  return {
    date,
    userId,
    userName: user.name,
    planned: stops.length > 0,
    beatId: ensured.beat?.id ?? null,
    beatName: ensured.beat?.name ?? null,
    stops: stops.map(publicStop),
  };
}

export async function addStop(input: {
  tenantId: number;
  roles: RoleCode[];
  userId: number;
  date: string;
  leadId?: number;
  customerId?: number;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can plan the beat.");
  if (!input.leadId && !input.customerId) throw badRequest("Pick a lead or a customer.");
  if (input.leadId && input.customerId) throw badRequest("A stop is one lead or one customer, not both.");

  const user = await requireSalesUser(input.tenantId, input.userId);
  const { date, start, end } = parseDay(input.date);
  const existing = await prisma.beatStop.findFirst({
    where: {
      tenantId: input.tenantId,
      userId: user.id,
      plannedAt: { gte: start, lte: end },
      ...(input.leadId ? { leadId: input.leadId } : { customerId: input.customerId }),
    },
  });
  if (existing) throw badRequest("That stop is already on this beat.");

  if (input.leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: input.leadId, tenantId: input.tenantId } });
    if (!lead) throw notFound("Lead not found.");
    if (lead.approvalStatus !== "APPROVED") {
      throw badRequest("Approve this lead before adding it to the beat.");
    }
    if (lead.status === "LOST") throw badRequest("Do not put a lost lead on the beat.");
    if (!lead.assigneeId) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { assigneeId: user.id, status: lead.status === "NEW" ? "ASSIGNED" : lead.status },
      });
      notifyLeadAssigned(user.id, { id: lead.id, name: lead.name });
    }
  }
  if (input.customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: input.customerId, tenantId: input.tenantId } });
    if (!customer) throw notFound("Customer not found.");
  }

  const last = await prisma.beatStop.findFirst({
    where: { tenantId: input.tenantId, userId: user.id, plannedAt: { gte: start, lte: end } },
    orderBy: { sequence: "desc" },
  });
  const sequence = (last?.sequence ?? 0) + 1;
  const stop = await prisma.beatStop.create({
    data: {
      tenantId: input.tenantId,
      userId: user.id,
      leadId: input.leadId ?? null,
      customerId: input.customerId ?? null,
      sequence,
      plannedAt: plannedAtFor(date, sequence),
    },
    include: stopInclude,
  });
  return publicStop(stop);
}

export async function removeStop(tenantId: number, roles: RoleCode[], id: number) {
  if (!isManager(roles)) throw forbidden("Only a manager can change the beat.");
  const stop = await prisma.beatStop.findFirst({ where: { id, tenantId } });
  if (!stop) throw notFound("Stop not found.");
  await prisma.beatStop.delete({ where: { id } });
  if (stop.plannedAt) {
    const { start, end } = parseDay(isoDay(stop.plannedAt));
    const rest = await prisma.beatStop.findMany({
      where: { tenantId, userId: stop.userId, plannedAt: { gte: start, lte: end } },
      orderBy: { sequence: "asc" },
    });
    await Promise.all(rest.map((item, index) => prisma.beatStop.update({ where: { id: item.id }, data: { sequence: index + 1 } })));
  }
  return { ok: true };
}

export async function reorderStops(input: {
  tenantId: number;
  roles: RoleCode[];
  userId: number;
  date: string;
  stopIds: number[];
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can change the beat.");
  const user = await requireSalesUser(input.tenantId, input.userId);
  const { date, start, end } = parseDay(input.date);
  const current = await prisma.beatStop.findMany({
    where: { tenantId: input.tenantId, userId: user.id, plannedAt: { gte: start, lte: end } },
  });
  if (current.length !== input.stopIds.length || current.some((item) => !input.stopIds.includes(item.id))) {
    throw badRequest("Send every stop on this day, in the new order.");
  }
  await Promise.all(
    input.stopIds.map((id, index) =>
      prisma.beatStop.update({
        where: { id },
        data: { sequence: index + 1, plannedAt: plannedAtFor(date, index + 1) },
      }),
    ),
  );
  return listBeat({
    tenantId: input.tenantId,
    userId: user.id,
    roles: input.roles,
    date,
    forUserId: user.id,
  });
}

export async function copyBeat(input: {
  tenantId: number;
  roles: RoleCode[];
  fromUserId: number;
  fromDate: string;
  toUserId?: number;
  toDate: string;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can copy a beat.");
  if (input.fromDate === input.toDate && (input.toUserId ?? input.fromUserId) === input.fromUserId) {
    throw badRequest("Pick a different day to copy to.");
  }
  const fromUser = await requireSalesUser(input.tenantId, input.fromUserId);
  const toUser = await requireSalesUser(input.tenantId, input.toUserId ?? input.fromUserId);
  const source = await stopsForDay(input.tenantId, fromUser.id, input.fromDate);
  if (!source.length) throw badRequest("There is nothing to copy on that day.");

  const { start, end } = parseDay(input.toDate);
  const existing = await prisma.beatStop.findMany({
    where: { tenantId: input.tenantId, userId: toUser.id, plannedAt: { gte: start, lte: end } },
  });
  const taken = new Set(existing.map((item) => `${item.leadId ?? ""}:${item.customerId ?? ""}`));
  let sequence = existing.length;
  for (const stop of source) {
    const key = `${stop.leadId ?? ""}:${stop.customerId ?? ""}`;
    if (taken.has(key)) continue;
    sequence += 1;
    await prisma.beatStop.create({
      data: {
        tenantId: input.tenantId,
        userId: toUser.id,
        leadId: stop.leadId,
        customerId: stop.customerId,
        sequence,
        plannedAt: movePlannedTo(input.toDate, stop.plannedAt, sequence),
      },
    });
    taken.add(key);
  }

  return listBeat({
    tenantId: input.tenantId,
    userId: toUser.id,
    roles: input.roles,
    date: input.toDate,
    forUserId: toUser.id,
  });
}

const memberInclude = { lead: true, customer: true };

function parsePlanDates(raw?: string | null) {
  if (!raw) return [] as string[];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const day = part.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) seen.add(day);
  }
  return [...seen].sort();
}

function formatPlanDates(days: string[]) {
  return days.length ? days.join(",") : null;
}

function publicBeat(row: {
  id: number;
  name: string;
  territory?: string | null;
  hqId?: number | null;
  repeatDays?: string | null;
  repeatEvery?: number | null;
  planDates?: string | null;
  assigneeId: number | null;
  notes: string | null;
  assignee?: { name: string } | null;
  members?: {
    id: number;
    sequence: number;
    leadId: number | null;
    customerId: number | null;
    lead: { name: string; phone: string; city: string | null; address?: string | null } | null;
    customer: { name: string; phone: string; city: string | null; address?: string | null } | null;
  }[];
  _count?: { members: number };
}) {
  return {
    id: row.id,
    name: row.name,
    territory: row.territory ?? null,
    hqId: row.hqId ?? null,
    repeatEvery: storedEvery(row),
    repeatDays: row.repeatDays ? cleanOffsets(parseRepeat(row.repeatDays), storedEvery(row) ?? 7) : null,
    planDates: parsePlanDates(row.planDates),
    assigneeId: row.assigneeId,
    assigneeName: row.assignee?.name ?? null,
    notes: row.notes,
    size: row._count?.members ?? row.members?.length ?? 0,
    members: (row.members ?? []).map((item) => {
      const place = item.lead ?? item.customer;
      return {
        id: item.id,
        sequence: item.sequence,
        leadId: item.leadId,
        customerId: item.customerId,
        name: place?.name ?? "Stop",
        phone: place?.phone ?? null,
        city: place?.city ?? null,
        address: place?.address?.trim() || null,
      };
    }),
  };
}

export async function listBeats(tenantId: number, assigneeId?: number) {
  // Older builds used `active: false` as “archive”. Bring those back — archive is removed.
  await prisma.beat.updateMany({ where: { tenantId, active: false }, data: { active: true } });

  const rows = await prisma.beat.findMany({
    where: {
      tenantId,
      ...(assigneeId ? { assigneeId } : {}),
    },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map(publicBeat);
}

export async function listHqs(tenantId: number) {
  const rows = await prisma.hq.findMany({
    where: { tenantId },
    include: { _count: { select: { beats: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((row) => ({ id: row.id, name: row.name, beatCount: row._count.beats }));
}

export async function createHq(input: { tenantId: number; roles: RoleCode[]; name: string }) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can add an HQ.");
  const hq = await resolveHq(input.tenantId, undefined, input.name);
  const beatCount = await prisma.beat.count({ where: { hqId: hq.id } });
  return { id: hq.id, name: hq.name, beatCount };
}

export async function deleteHqs(tenantId: number, roles: RoleCode[], ids: number[]) {
  if (!isManager(roles)) throw forbidden("Only a manager can delete an HQ.");
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 50);
  if (!unique.length) throw badRequest("Select at least one HQ.");
  const found = await prisma.hq.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, name: true, _count: { select: { beats: true } } },
  });
  if (!found.length) throw notFound("Those headquarters were not found.");
  const occupied = found.filter((hq) => hq._count.beats > 0);
  if (occupied.length) {
    const names = occupied.map((hq) => hq.name).join(", ");
    throw badRequest(`Remove the beats in ${names} before deleting ${occupied.length === 1 ? "that HQ" : "those HQs"}.`);
  }
  const hqIds = found.map((hq) => hq.id);
  await prisma.hq.deleteMany({ where: { tenantId, id: { in: hqIds } } });
  return { deleted: hqIds.length };
}

export async function createBeat(input: {
  tenantId: number;
  roles: RoleCode[];
  name: string;
  assigneeId?: number;
  territory?: string;
  hqId?: number;
  hqName?: string;
  leadIds?: number[];
  notes?: string;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can create a beat.");
  const name = input.name.trim();
  if (name.length < 2) throw badRequest("Give the beat a name.");
  const hq = await resolveHq(input.tenantId, input.hqId, input.hqName ?? input.territory);
  const user = input.assigneeId ? await requireSalesUser(input.tenantId, input.assigneeId) : null;
  const leadIds = [...new Set(input.leadIds ?? [])];
  if (leadIds.length) {
    const leads = await prisma.lead.findMany({ where: { id: { in: leadIds }, tenantId: input.tenantId } });
    if (leads.length !== leadIds.length) throw badRequest("One of the selected leads was not found.");
    const blocked = leads.find((lead) => lead.approvalStatus !== "APPROVED" || lead.status === "LOST");
    if (blocked) throw badRequest(`“${blocked.name}” must be an approved lead before it can go on a beat.`);
  }

  const beat = await prisma.beat.create({
    data: {
      tenantId: input.tenantId,
      name,
      hqId: hq.id,
      territory: hq.name,
      assigneeId: user?.id ?? null,
      notes: input.notes?.trim() || null,
    },
  });

  try {
    for (const leadId of leadIds) {
      await addBeatMember({
        tenantId: input.tenantId,
        roles: input.roles,
        beatId: beat.id,
        leadId,
      });
    }
  } catch (error) {
    await prisma.beat.delete({ where: { id: beat.id } }).catch(() => undefined);
    throw error;
  }

  const fresh = await prisma.beat.findFirst({
    where: { id: beat.id },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });
  return publicBeat(fresh!);
}

export async function deleteBeat(tenantId: number, roles: RoleCode[], id: number) {
  if (!isManager(roles)) throw forbidden("Only a manager can delete a beat.");
  const existing = await prisma.beat.findFirst({
    where: { id, tenantId },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });
  if (!existing) throw notFound("Beat not found.");
  if (existing._count.members > 0) {
    throw badRequest(`Remove the shops from “${existing.name}” before deleting that beat.`);
  }
  // Delete stops (visits keep working via beatStopId SetNull). Do not leave beatId-null ghosts — they double Visit plan counts.
  await prisma.$transaction([
    prisma.beatMember.deleteMany({ where: { beatId: existing.id } }),
    prisma.beatSchedule.deleteMany({ where: { beatId: existing.id } }),
    prisma.beatStop.deleteMany({ where: { beatId: existing.id } }),
    prisma.beat.delete({ where: { id: existing.id } }),
  ]);
  return { deleted: true, name: existing.name };
}

export async function deleteBeats(tenantId: number, roles: RoleCode[], ids: number[]) {
  if (!isManager(roles)) throw forbidden("Only a manager can delete a beat.");
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 100);
  if (!unique.length) throw badRequest("Select at least one beat.");
  const found = await prisma.beat.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });
  if (!found.length) throw notFound("Those beats were not found.");
  const occupied = found.filter((beat) => beat._count.members > 0);
  if (occupied.length) {
    const names = occupied.map((beat) => beat.name).join(", ");
    throw badRequest(`Remove the shops from ${names} before deleting ${occupied.length === 1 ? "that beat" : "those beats"}.`);
  }
  const beatIds = found.map((beat) => beat.id);
  await prisma.$transaction([
    prisma.beatMember.deleteMany({ where: { beatId: { in: beatIds } } }),
    prisma.beatSchedule.deleteMany({ where: { beatId: { in: beatIds } } }),
    prisma.beatStop.deleteMany({ where: { beatId: { in: beatIds } } }),
    prisma.beat.deleteMany({ where: { tenantId, id: { in: beatIds } } }),
  ]);
  return { deleted: beatIds.length };
}

export async function updateBeat(input: {
  tenantId: number;
  roles: RoleCode[];
  id: number;
  name?: string;
  assigneeId?: number | null;
  hqId?: number | null;
  territory?: string | null;
  notes?: string | null;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can edit a beat.");
  const existing = await prisma.beat.findFirst({ where: { id: input.id, tenantId: input.tenantId } });
  if (!existing) throw notFound("Beat not found.");
  if (input.assigneeId) await requireSalesUser(input.tenantId, input.assigneeId);
  const hq = input.hqId ? await resolveHq(input.tenantId, input.hqId) : null;

  const assigneeChanging = input.assigneeId !== undefined && input.assigneeId !== existing.assigneeId;
  const beat = await prisma.beat.update({
    where: { id: existing.id },
    data: {
      ...(input.name != null ? { name: input.name.trim() } : {}),
      ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
      ...(input.hqId === null ? { hqId: null, territory: null } : {}),
      ...(hq ? { hqId: hq.id, territory: hq.name } : {}),
      ...(input.territory !== undefined && input.hqId === undefined ? { territory: input.territory?.trim() || null } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      // Clearing the salesperson also clears the date plan so Visit plan does not keep empty days.
      ...(input.assigneeId === null ? { planDates: null } : {}),
      active: true,
    },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });

  // Beat owner changed → member leads must belong to the new executive, and leave other people's beats.
  if (assigneeChanging && beat.assigneeId) {
    const leadIds = beat.members.map((m) => m.leadId).filter((id): id is number => id != null);
    for (const leadId of leadIds) {
      const otherSeats = await prisma.beatMember.findMany({
        where: { leadId, beatId: { not: beat.id }, beat: { tenantId: input.tenantId } },
        include: { beat: { select: { id: true, assigneeId: true } } },
      });
      const drop = otherSeats.filter((row) => row.beat.assigneeId !== beat.assigneeId);
      if (drop.length) {
        const beatIds = [...new Set(drop.map((row) => row.beat.id))];
        await prisma.beatMember.deleteMany({ where: { id: { in: drop.map((row) => row.id) } } });
        for (const beatId of beatIds) {
          const rest = await prisma.beatMember.findMany({ where: { beatId }, orderBy: { sequence: "asc" } });
          await Promise.all(
            rest.map((item, index) => prisma.beatMember.update({ where: { id: item.id }, data: { sequence: index + 1 } })),
          );
        }
      }
      await prisma.lead.updateMany({
        where: { id: leadId, tenantId: input.tenantId },
        data: { assigneeId: beat.assigneeId },
      });
      notifyLeadAssigned(beat.assigneeId, {
        id: leadId,
        name: beat.members.find((m) => m.leadId === leadId)?.lead?.name ?? "Lead",
      });
    }
  }

  if (assigneeChanging && existing.assigneeId) {
    await prisma.beatSchedule.deleteMany({
      where: { tenantId: input.tenantId, userId: existing.assigneeId, beatId: beat.id },
    });
    // Drop unused day stops for the old assignee so Visit plan does not keep deleted/unassigned shops.
    const oldStops = await prisma.beatStop.findMany({
      where: { tenantId: input.tenantId, userId: existing.assigneeId, beatId: beat.id },
      select: { id: true, visits: { select: { id: true } } },
    });
    const unused = oldStops.filter((stop) => !stop.visits.length).map((stop) => stop.id);
    if (unused.length) {
      await prisma.beatStop.deleteMany({ where: { id: { in: unused } } });
    }
  }
  if (assigneeChanging && beat.assigneeId && beat.repeatDays) {
    const every = storedEvery(beat) ?? 7;
    await applyCyclePlan({
      tenantId: input.tenantId,
      roles: input.roles,
      userId: beat.assigneeId,
      beatId: beat.id,
      every,
      days: cleanOffsets(parseRepeat(beat.repeatDays), every),
    });
  }

  return publicBeat(beat);
}

export async function setBeatRepeat(input: {
  tenantId: number;
  roles: RoleCode[];
  beatId: number;
  weekdays: number[];
  every?: number;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can set the daily plan.");
  const beat = await prisma.beat.findFirst({
    where: { id: input.beatId, tenantId: input.tenantId },
    include: { _count: { select: { members: true } } },
  });
  if (!beat) throw notFound("Beat not found.");
  if (!beat.assigneeId) throw badRequest("Assign this beat to a salesperson before the daily plan.");
  const every = input.every ?? 7;
  if (!Number.isInteger(every) || every < 2 || every > 30) {
    throw badRequest("Repeat every 2 to 30 days.");
  }
  const offsets = cleanOffsets(input.weekdays, every);
  if (input.weekdays.length && !offsets.length) throw badRequest("Pick a day inside the cycle.");
  if (offsets.length && !beat._count.members) {
    throw badRequest("Add at least one lead before the daily plan.");
  }
  await prisma.beat.update({
    where: { id: beat.id },
    data: { repeatDays: formatRepeat(offsets), repeatEvery: offsets.length ? every : null },
  });
  await applyCyclePlan({
    tenantId: input.tenantId,
    roles: input.roles,
    userId: beat.assigneeId,
    beatId: beat.id,
    every,
    days: offsets,
  });
  const fresh = await prisma.beat.findFirst({
    where: { id: beat.id },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });
  return publicBeat(fresh!);
}

export async function setBeatDates(input: {
  tenantId: number;
  roles: RoleCode[];
  beatId: number;
  dates: string[];
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can set the daily plan.");
  const beat = await prisma.beat.findFirst({
    where: { id: input.beatId, tenantId: input.tenantId },
    include: { _count: { select: { members: true } } },
  });
  if (!beat) throw notFound("Beat not found.");
  const dates = parsePlanDates(input.dates.join(",")).slice(0, 366);
  if (dates.length && !beat.assigneeId) {
    throw badRequest("Assign this beat to a salesperson before the date plan.");
  }
  if (dates.length && !beat._count.members) {
    throw badRequest("Add at least one shop before the date plan.");
  }
  // Multiple beats may share the same calendar day for one salesperson.
  await prisma.beat.update({
    where: { id: beat.id },
    data: { planDates: formatPlanDates(dates) },
  });
  if (beat.assigneeId && dates.includes(isoDay())) {
    await ensureScheduledDayStops(input.tenantId, beat.assigneeId, isoDay());
  }
  const fresh = await prisma.beat.findFirst({
    where: { id: beat.id },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });
  return publicBeat(fresh!);
}

export async function addBeatMember(input: {
  tenantId: number;
  roles: RoleCode[];
  beatId: number;
  leadId?: number;
  customerId?: number;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can edit a beat.");
  if (!input.leadId && !input.customerId) throw badRequest("Pick a lead or a customer.");
  if (input.leadId && input.customerId) throw badRequest("One stop is one lead or one customer.");
  const beat = await prisma.beat.findFirst({ where: { id: input.beatId, tenantId: input.tenantId } });
  if (!beat) throw notFound("Beat not found.");

  const dup = await prisma.beatMember.findFirst({
    where: {
      beatId: beat.id,
      ...(input.leadId ? { leadId: input.leadId } : { customerId: input.customerId }),
    },
  });
  if (dup) throw badRequest("That stop is already on this beat.");

  if (input.leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: input.leadId, tenantId: input.tenantId } });
    if (!lead) throw notFound("Lead not found.");
    if (lead.approvalStatus !== "APPROVED") throw badRequest("Approve this lead before adding it to the beat.");
    if (lead.status === "LOST") throw badRequest("Do not put a lost lead on the beat.");
    if (beat.assigneeId && (!lead.assigneeId || lead.assigneeId !== beat.assigneeId)) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { assigneeId: beat.assigneeId, status: lead.status === "NEW" ? "ASSIGNED" : lead.status },
      });
      notifyLeadAssigned(beat.assigneeId, { id: lead.id, name: lead.name });
    }
  }
  if (input.customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: input.customerId, tenantId: input.tenantId } });
    if (!customer) throw notFound("Customer not found.");
  }

  const last = await prisma.beatMember.findFirst({ where: { beatId: beat.id }, orderBy: { sequence: "desc" } });
  const sequence = (last?.sequence ?? 0) + 1;
  await prisma.beatMember.create({
    data: {
      beatId: beat.id,
      leadId: input.leadId ?? null,
      customerId: input.customerId ?? null,
      sequence,
    },
  });
  const fresh = await prisma.beat.findFirst({
    where: { id: beat.id },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });
  return publicBeat(fresh!);
}

export async function removeBeatMember(tenantId: number, roles: RoleCode[], memberId: number) {
  if (!isManager(roles)) throw forbidden("Only a manager can edit a beat.");
  const member = await prisma.beatMember.findFirst({
    where: { id: memberId, beat: { tenantId } },
  });
  if (!member) throw notFound("Stop not found on this beat.");
  await prisma.beatMember.delete({ where: { id: member.id } });
  const rest = await prisma.beatMember.findMany({ where: { beatId: member.beatId }, orderBy: { sequence: "asc" } });
  await Promise.all(rest.map((item, index) => prisma.beatMember.update({ where: { id: item.id }, data: { sequence: index + 1 } })));
  return { ok: true };
}

export async function reorderBeatMembers(input: {
  tenantId: number;
  roles: RoleCode[];
  beatId: number;
  memberIds: number[];
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can edit a beat.");
  const beat = await prisma.beat.findFirst({ where: { id: input.beatId, tenantId: input.tenantId } });
  if (!beat) throw notFound("Beat not found.");
  const current = await prisma.beatMember.findMany({ where: { beatId: beat.id } });
  if (current.length !== input.memberIds.length || current.some((item) => !input.memberIds.includes(item.id))) {
    throw badRequest("Send every stop on this beat, in the new order.");
  }
  await Promise.all(
    input.memberIds.map((id, index) => prisma.beatMember.update({ where: { id }, data: { sequence: index + 1 } })),
  );
  const fresh = await prisma.beat.findFirst({
    where: { id: beat.id },
    include: {
      assignee: { select: { name: true } },
      members: { include: memberInclude, orderBy: { sequence: "asc" } },
      _count: { select: { members: true } },
    },
  });
  return publicBeat(fresh!);
}

/** Future planned beats for the phone — read-only, does not create BeatStop rows. */
export async function listUpcoming(tenantId: number, userId: number, horizonDays = 30) {
  await requireSalesUser(tenantId, userId);
  const today = isoDay();
  const horizon = Math.min(90, Math.max(1, horizonDays));
  const byDate = new Map<
    string,
    { date: string; beatId: number; beatName: string; territory: string | null; shops: number }
  >();

  const datedBeats = await prisma.beat.findMany({
    where: { tenantId, assigneeId: userId, active: true, planDates: { not: null } },
    select: {
      id: true,
      name: true,
      territory: true,
      planDates: true,
      members: {
        select: {
          lead: { select: { assigneeId: true } },
          customer: { select: { ownerId: true } },
        },
      },
    },
  });
  for (const beat of datedBeats) {
    const shops = beat.members.filter((member) => assignedToUser(member, userId)).length;
    for (const date of parsePlanDates(beat.planDates)) {
      if (date <= today) continue;
      byDate.set(date, {
        date,
        beatId: beat.id,
        beatName: beat.name,
        territory: beat.territory,
        shops,
      });
    }
  }

  const plan = await prisma.beatPlan.findFirst({ where: { tenantId, userId } });
  if (plan) {
    const startIso = calendarIso(plan.startDate);
    const slots = await prisma.beatSchedule.findMany({
      where: { tenantId, userId },
      include: {
        beat: {
          select: {
            id: true,
            name: true,
            territory: true,
            members: {
              select: {
                lead: { select: { assigneeId: true } },
                customer: { select: { ownerId: true } },
              },
            },
          },
        },
      },
    });
    const slotByDay = new Map(slots.map((row) => [row.dayIndex, row]));
    for (let offset = 1; offset <= horizon; offset++) {
      const cursor = parseDay(today).start;
      cursor.setDate(cursor.getDate() + offset);
      const date = isoDay(cursor);
      if (byDate.has(date)) continue;
      const dayIndex = cycleDayIndex(startIso, plan.cycleLength, date);
      if (dayIndex == null) continue;
      const slot = slotByDay.get(dayIndex);
      if (!slot?.beat) continue;
      byDate.set(date, {
        date,
        beatId: slot.beat.id,
        beatName: slot.beat.name,
        territory: slot.beat.territory,
        shops: slot.beat.members.filter((member) => assignedToUser(member, userId)).length,
      });
    }
  }

  return {
    today,
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function getSchedule(tenantId: number, userId: number, forDate = isoDay()) {
  await requireSalesUser(tenantId, userId);
  let plan = await prisma.beatPlan.findFirst({ where: { tenantId, userId } });
  if (!plan) {
    plan = await prisma.beatPlan.create({
      data: {
        tenantId,
        userId,
        cycleLength: 7,
        startDate: calendarToDate(forDate),
      },
    });
  }
  const startIso = calendarIso(plan.startDate);
  const rows = await prisma.beatSchedule.findMany({
    where: { tenantId, userId },
    include: { beat: { select: { id: true, name: true } } },
  });
  const days: Record<number, { beatId: number; beatName: string } | null> = {};
  for (let d = 0; d < plan.cycleLength; d++) days[d] = null;
  for (const row of rows) {
    if (row.dayIndex >= 0 && row.dayIndex < plan.cycleLength) {
      days[row.dayIndex] = { beatId: row.beatId, beatName: row.beat.name };
    }
  }
  const todayIndex = cycleDayIndex(startIso, plan.cycleLength, forDate);
  return {
    userId,
    cycleLength: plan.cycleLength,
    startDate: startIso,
    todayIndex,
    todayDate: forDate,
    /** dayIndex → beat (legacy alias `week` kept for older clients) */
    days,
    week: days,
  };
}

export async function putSchedule(input: {
  tenantId: number;
  roles: RoleCode[];
  userId: number;
  cycleLength?: number;
  startDate?: string;
  /** dayIndex → beatId or null to clear */
  days?: Record<string, number | null>;
  /** @deprecated use days */
  week?: Record<string, number | null>;
}) {
  if (!isManager(input.roles)) throw forbidden("Only a manager can set the schedule.");
  const user = await requireSalesUser(input.tenantId, input.userId);
  const cycleLength = input.cycleLength ?? 7;
  if (!Number.isInteger(cycleLength) || cycleLength < 1 || cycleLength > 90) {
    throw badRequest("Cycle length must be between 1 and 90 days.");
  }
  const startIso = input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate) ? input.startDate : isoDay();
  const startDate = calendarToDate(startIso);

  await prisma.beatPlan.upsert({
    where: { tenantId_userId: { tenantId: input.tenantId, userId: user.id } },
    create: {
      tenantId: input.tenantId,
      userId: user.id,
      cycleLength,
      startDate,
    },
    update: { cycleLength, startDate },
  });

  // Drop slots past the new cycle length
  await prisma.beatSchedule.deleteMany({
    where: { tenantId: input.tenantId, userId: user.id, dayIndex: { gte: cycleLength } },
  });

  const map = input.days ?? input.week ?? {};
  for (const [dayRaw, beatId] of Object.entries(map)) {
    const dayIndex = Number(dayRaw);
    if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= cycleLength) continue;
    if (beatId == null) {
      await prisma.beatSchedule.deleteMany({
        where: { tenantId: input.tenantId, userId: user.id, dayIndex },
      });
      continue;
    }
    const beat = await prisma.beat.findFirst({
      where: { id: beatId, tenantId: input.tenantId, assigneeId: user.id },
    });
    if (!beat) throw badRequest(`Beat ${beatId} is not assigned to this salesperson.`);
    if (!beat.active) {
      await prisma.beat.update({ where: { id: beat.id }, data: { active: true } });
    }
    await prisma.beatSchedule.upsert({
      where: { tenantId_userId_dayIndex: { tenantId: input.tenantId, userId: user.id, dayIndex } },
      create: { tenantId: input.tenantId, userId: user.id, dayIndex, beatId: beat.id },
      update: { beatId: beat.id },
    });
  }
  return getSchedule(input.tenantId, user.id);
}

type DayBeat = {
  id: number;
  name: string;
  territory: string | null;
  active: boolean;
  members: { leadId: number | null; customerId: number | null }[];
};

function stopShopKey(stop: { leadId?: number | null; customerId?: number | null }) {
  if (stop.leadId != null) return `l:${stop.leadId}`;
  if (stop.customerId != null) return `c:${stop.customerId}`;
  return null;
}

/** Unique shops on the beat (skip empty / duplicate member rows). */
function uniqueBeatMembers<T extends { leadId: number | null; customerId: number | null }>(members: T[]) {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const member of members) {
    const key = stopShopKey(member);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(member);
  }
  return out;
}

/**
 * One stop per shop for this beat on `date`. Pulls back stops that drifted to
 * tomorrow when plannedAt used hour+=sequence (shop 15 became next-day midnight).
 */
async function materializeBeatDay(tenantId: number, userId: number, date: string, beat: DayBeat) {
  if (!beat.active) {
    await prisma.beat.update({ where: { id: beat.id }, data: { active: true } });
  }
  const members = uniqueBeatMembers(beat.members);
  const { start, end } = parseDay(date);
  const wideStart = new Date(start);
  wideStart.setDate(wideStart.getDate() - 1);
  const wideEnd = new Date(end);
  wideEnd.setDate(wideEnd.getDate() + 2);

  const near = await prisma.beatStop.findMany({
    where: {
      tenantId,
      userId,
      beatId: beat.id,
      plannedAt: { gte: wideStart, lte: wideEnd },
    },
    select: {
      id: true,
      leadId: true,
      customerId: true,
      sequence: true,
      plannedAt: true,
      visits: { select: { id: true } },
    },
    orderBy: { id: "asc" },
  });

  const byShop = new Map<string, typeof near>();
  for (const stop of near) {
    const key = stopShopKey(stop);
    if (!key) continue;
    const list = byShop.get(key) ?? [];
    list.push(stop);
    byShop.set(key, list);
  }

  const dayExisting = await stopsForDay(tenantId, userId, date);
  let sequence = dayExisting
    .filter((stop) => stop.beatId !== beat.id)
    .reduce((max, stop) => Math.max(max, stop.sequence), 0);

  const removeIds: number[] = [];
  for (const member of members) {
    const key = stopShopKey(member)!;
    const candidates = byShop.get(key) ?? [];
    sequence += 1;
    const onToday = candidates.filter((stop) => {
      if (!stop.plannedAt) return false;
      return stop.plannedAt >= start && stop.plannedAt <= end;
    });
    const prefer =
      onToday.find((stop) => stop.visits.length > 0) ??
      onToday[0] ??
      candidates.find((stop) => stop.visits.length > 0) ??
      candidates[0] ??
      null;

    if (prefer) {
      for (const stop of candidates) {
        if (stop.id !== prefer.id) removeIds.push(stop.id);
      }
      await prisma.beatStop.update({
        where: { id: prefer.id },
        data: { sequence, plannedAt: plannedAtFor(date, sequence) },
      });
      continue;
    }

    await prisma.beatStop.create({
      data: {
        tenantId,
        userId,
        beatId: beat.id,
        leadId: member.leadId,
        customerId: member.customerId,
        sequence,
        plannedAt: plannedAtFor(date, sequence),
      },
    });
  }

  // Extra stops for shops no longer on the beat (and no visit yet).
  const memberKeys = new Set(members.map((member) => stopShopKey(member)!));
  for (const [key, candidates] of byShop) {
    if (memberKeys.has(key)) continue;
    for (const stop of candidates) {
      if (!stop.visits.length) removeIds.push(stop.id);
    }
  }
  if (removeIds.length) {
    await prisma.beatStop.deleteMany({ where: { id: { in: [...new Set(removeIds)] } } });
  }

  const stops = await stopsForDay(tenantId, userId, date);
  return {
    beat: {
      id: beat.id,
      name: beat.name,
      territory: beat.territory,
      size: members.length,
    },
    stops,
    planned: stops.length > 0,
  };
}

function combinedDayBeat(beats: DayBeat[]) {
  if (!beats.length) return null;
  if (beats.length === 1) {
    return {
      id: beats[0].id,
      name: beats[0].name,
      territory: beats[0].territory,
      size: beats[0].members.length,
    };
  }
  return {
    id: beats[0].id,
    name: beats.map((beat) => beat.name).join(" · "),
    territory: beats.map((beat) => beat.territory).filter(Boolean)[0] ?? null,
    size: beats.reduce((sum, beat) => sum + beat.members.length, 0),
  };
}

/** Materialize today’s BeatStop rows from picked dates (many beats OK), or the repeating plan. */
export async function ensureScheduledDayStops(tenantId: number, userId: number, date = isoDay()) {
  const datedBeats = await prisma.beat.findMany({
    where: { tenantId, assigneeId: userId, active: true, planDates: { not: null } },
    include: { members: { include: memberInclude, orderBy: { sequence: "asc" } } },
    orderBy: { name: "asc" },
  });
  const forDay = datedBeats.filter((beat) => parsePlanDates(beat.planDates).includes(date));
  if (forDay.length) {
    const allowed = new Set(forDay.map((beat) => beat.id));
    for (const beat of forDay) {
      await materializeBeatDay(tenantId, userId, date, beat);
    }
    const { start, end } = parseDay(date);
    const dayStops = await prisma.beatStop.findMany({
      where: { tenantId, userId, plannedAt: { gte: start, lte: end } },
      select: { id: true, beatId: true, leadId: true, customerId: true, visits: { select: { id: true } } },
    });
    // Ghosts from deleted beats (beatId null) and stops for beats not on today's plan.
    const orphanIds = dayStops
      .filter((stop) => stop.visits.length === 0 && (stop.beatId == null || !allowed.has(stop.beatId)))
      .map((stop) => stop.id);
    if (orphanIds.length) {
      await prisma.beatStop.deleteMany({ where: { id: { in: orphanIds } } });
    }
    // Same shop twice today (old ghost + new beat) — keep one with a visit, else the allowed-beat row.
    const afterOrphans = await prisma.beatStop.findMany({
      where: { tenantId, userId, plannedAt: { gte: start, lte: end } },
      select: { id: true, beatId: true, leadId: true, customerId: true, visits: { select: { id: true } } },
      orderBy: { id: "asc" },
    });
    const byShop = new Map<string, typeof afterOrphans>();
    for (const stop of afterOrphans) {
      const key = stopShopKey(stop);
      if (!key) continue;
      const list = byShop.get(key) ?? [];
      list.push(stop);
      byShop.set(key, list);
    }
    const dupIds: number[] = [];
    for (const list of byShop.values()) {
      if (list.length < 2) continue;
      const keep =
        list.find((stop) => stop.visits.length > 0 && stop.beatId != null && allowed.has(stop.beatId)) ??
        list.find((stop) => stop.beatId != null && allowed.has(stop.beatId)) ??
        list.find((stop) => stop.visits.length > 0) ??
        list[0];
      for (const stop of list) {
        if (stop.id !== keep.id && stop.visits.length === 0) dupIds.push(stop.id);
      }
    }
    if (dupIds.length) {
      await prisma.beatStop.deleteMany({ where: { id: { in: dupIds } } });
    }
    const fresh = await stopsForDay(tenantId, userId, date);
    return {
      beat: combinedDayBeat(forDay),
      stops: fresh,
      planned: fresh.length > 0,
    };
  }

  const plan = await prisma.beatPlan.findFirst({ where: { tenantId, userId } });
  if (!plan) {
    return { beat: null as null, stops: [] as Awaited<ReturnType<typeof stopsForDay>>, planned: false };
  }
  const dayIndex = cycleDayIndex(calendarIso(plan.startDate), plan.cycleLength, date);
  if (dayIndex == null) {
    return { beat: null as null, stops: [] as Awaited<ReturnType<typeof stopsForDay>>, planned: false };
  }
  const slot = await prisma.beatSchedule.findFirst({
    where: { tenantId, userId, dayIndex },
    include: {
      beat: {
        include: { members: { include: memberInclude, orderBy: { sequence: "asc" } } },
      },
    },
  });
  if (!slot?.beat) {
    return { beat: null as null, stops: [] as Awaited<ReturnType<typeof stopsForDay>>, planned: false };
  }
  return materializeBeatDay(tenantId, userId, date, slot.beat);
}

export async function teamCoverageToday(tenantId: number) {
  const date = isoDay();
  const people = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      roles: { some: { role: { code: "SALES_EXECUTIVE" } } },
      NOT: { roles: { some: { role: { code: { in: ["ADMIN", "MANAGER"] } } } } },
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const { start, end } = parseDay(date);
  const rows = [];
  for (const person of people) {
    const ensured = await ensureScheduledDayStops(tenantId, person.id, date);
    const done = await prisma.visit.count({
      where: {
        tenantId,
        userId: person.id,
        status: "COMPLETED",
        checkedInAt: { gte: start, lte: end },
      },
    });
    const planned = ensured.stops.length;
    rows.push({
      userId: person.id,
      name: person.name,
      beatId: ensured.beat?.id ?? null,
      beatName: ensured.beat?.name ?? null,
      territory: ensured.beat?.territory ?? null,
      stops: planned,
      planned,
      completed: done,
      visited: done,
      missed: Math.max(0, planned - done),
    });
  }
  return { date, people: rows };
}

function planHorizonDays(startIso: string, count: number) {
  const days: string[] = [];
  const cursor = parseDay(startIso).start;
  for (let i = 0; i < count; i += 1) {
    days.push(isoDay(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

export async function visitPlan(tenantId: number) {
  const date = isoDay();
  const days = planHorizonDays(date, 7);
  const people = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      roles: { some: { role: { code: "SALES_EXECUTIVE" } } },
      NOT: { roles: { some: { role: { code: { in: ["ADMIN", "MANAGER"] } } } } },
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!people.length) return { date, days, people: [] };

  const ids = people.map((person) => person.id);
  const { start, end } = parseDay(date);
  const [ownedBeats, visits] = await Promise.all([
    prisma.beat.findMany({
      where: { tenantId, active: true, assigneeId: { in: ids } },
      select: {
        id: true,
        name: true,
        territory: true,
        assigneeId: true,
        planDates: true,
        members: {
          orderBy: { sequence: "asc" },
          select: {
            sequence: true,
            leadId: true,
            customerId: true,
            lead: { select: { name: true, phone: true, city: true } },
            customer: { select: { name: true, phone: true, city: true } },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.visit.findMany({
      where: { tenantId, userId: { in: ids }, checkedInAt: { gte: start, lte: end } },
      select: { userId: true, leadId: true, customerId: true, status: true, outcome: true, checkedInAt: true },
      orderBy: { checkedInAt: "desc" },
    }),
  ]);

  const rows = [];
  for (const person of people) {
    const ensured = await ensureScheduledDayStops(tenantId, person.id, date);
    const mine = visits.filter((visit) => visit.userId === person.id);
    const leads = ensured.stops.map((stop) => {
      const place = stop.lead ?? stop.customer;
      const matches = mine.filter(
        (visit) =>
          Boolean(stop.leadId && visit.leadId === stop.leadId) ||
          Boolean(stop.customerId && visit.customerId === stop.customerId),
      );
      const working = matches.some((visit) => visit.status === "IN_PROGRESS");
      const done = matches.some((visit) => visit.status === "COMPLETED" && visit.outcome !== "LATER");
      return {
        sequence: stop.sequence,
        leadId: stop.leadId,
        customerId: stop.customerId,
        beatId: stop.beatId,
        name: place?.name ?? "Stop",
        phone: place?.phone ?? null,
        city: place?.city ?? null,
        state: done ? "done" : working ? "working" : "left",
      };
    });
    const done = leads.filter((lead) => lead.state === "done").length;
    const mineBeats = ownedBeats.filter((beat) => beat.assigneeId === person.id);
    const fromDates = mineBeats.filter((beat) => parsePlanDates(beat.planDates).includes(date)).map((beat) => beat.id);
    const fromStops = ensured.stops
      .map((stop) => stop.beatId)
      .filter((id): id is number => typeof id === "number" && id > 0);
    const todayBeatIds = [...new Set([...fromDates, ...fromStops])];
    const beatCards = mineBeats.map((beat) => {
      const shops = uniqueBeatMembers(beat.members);
      return {
        id: beat.id,
        name: beat.name,
        territory: beat.territory,
        shops: shops.length,
        forToday: todayBeatIds.includes(beat.id),
        planDates: parsePlanDates(beat.planDates),
        leads: shops.map((member, index) => {
          const place = member.lead ?? member.customer;
          return {
            sequence: member.sequence ?? index + 1,
            leadId: member.leadId,
            customerId: member.customerId,
            name: place?.name ?? "Stop",
            phone: place?.phone ?? null,
            city: place?.city ?? null,
          };
        }),
      };
    });
    const week = days.map((day) => {
      const planned = beatCards.filter((beat) =>
        day === date ? todayBeatIds.includes(beat.id) || beat.planDates.includes(day) : beat.planDates.includes(day),
      );
      const seen = new Set<number>();
      const beats = planned
        .filter((beat) => {
          if (seen.has(beat.id)) return false;
          seen.add(beat.id);
          return true;
        })
        .map((beat) => ({ id: beat.id, name: beat.name, shops: beat.shops, territory: beat.territory }));
      return { date: day, beats };
    });
    rows.push({
      userId: person.id,
      name: person.name,
      beatId: ensured.beat?.id ?? null,
      beatName: ensured.beat?.name ?? null,
      territory: ensured.beat?.territory ?? null,
      todayBeatIds,
      week,
      beats: beatCards.map(({ planDates: _planDates, ...beat }) => beat),
      leads,
      total: leads.length,
      done,
      left: leads.length - done,
    });
  }
  return { date, days, people: rows };
}
