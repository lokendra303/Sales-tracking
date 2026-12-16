import type { RoleCode, SessionEndReason } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { badRequest, forbidden, notFound } from "../../lib/errors.js";
import { isManager } from "../crm/crm.helpers.js";
import { asNumber, haversineMeters } from "../visits/visits.helpers.js";

function ageSeconds(at: Date | null) {
  if (!at) return null;
  return Math.max(0, Math.round((Date.now() - at.getTime()) / 1000));
}

function durationMinutes(startedAt: Date, endedAt?: Date | null) {
  return Math.max(0, Math.round(((endedAt?.getTime() ?? Date.now()) - startedAt.getTime()) / 60000));
}

function acceptFix(
  current: { lat: number; lng: number; accuracy: number | null } | null,
  point: { lat: number; lng: number; accuracy?: number },
) {
  if (!current) return true;
  const distance = haversineMeters(current, { lat: point.lat, lng: point.lng });
  const next = point.accuracy ?? null;
  if (next != null && (current.accuracy == null || next + 8 < current.accuracy)) return true;
  const tight = next != null && next <= 40;
  if (tight && distance >= 8) return true;
  if (!tight && distance >= 200 && (next == null || current.accuracy == null || next <= current.accuracy + 20)) {
    return true;
  }
  return false;
}

async function settingsFor(tenantId: number) {
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  return {
    liveLocationEnabled: settings?.liveLocationEnabled ?? false,
    intervalSeconds: settings?.trackingIntervalSeconds ?? 300,
    moveMeters: settings?.trackingSignificantMovementMeters ?? 100,
    autoCloseHours: settings?.autoCloseFieldSessionHours ?? 12,
  };
}

export function publicSession(
  row: {
    id: number;
    status: string;
    startedAt: Date;
    endedAt: Date | null;
    endedReason: SessionEndReason | null;
    lastLat: unknown;
    lastLng: unknown;
    lastAccuracy: unknown;
    lastSeenAt: Date | null;
    pointCount: number;
  },
  settings: { liveLocationEnabled: boolean; intervalSeconds: number; autoCloseHours: number },
) {
  const liveStreaming = settings.liveLocationEnabled && row.status === "ACTIVE";
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    endedReason: row.endedReason,
    liveLocationEnabled: settings.liveLocationEnabled,
    liveStreaming,
    lastLat: settings.liveLocationEnabled ? asNumber(row.lastLat) : null,
    lastLng: settings.liveLocationEnabled ? asNumber(row.lastLng) : null,
    lastAccuracy: asNumber(row.lastAccuracy),
    lastSeenAt: row.lastSeenAt,
    lastSeenAgeSeconds: ageSeconds(row.lastSeenAt),
    pointCount: row.pointCount,
    intervalSeconds: settings.intervalSeconds,
    autoCloseHours: settings.autoCloseHours,
    durationMinutes: durationMinutes(row.startedAt, row.endedAt),
  };
}

async function maybeAutoClose(tenantId: number, userId: number) {
  const settings = await settingsFor(tenantId);
  const open = await prisma.locationSession.findFirst({
    where: { tenantId, userId, status: "ACTIVE" },
  });
  if (!open) return { session: null, settings, autoClosed: false };
  const hours = (Date.now() - open.startedAt.getTime()) / 3600000;
  if (hours < settings.autoCloseHours) {
    return { session: open, settings, autoClosed: false };
  }
  const session = await prisma.locationSession.update({
    where: { id: open.id },
    data: { status: "ENDED", endedAt: new Date(), endedReason: "AUTO_CLOSE" },
  });
  return { session, settings, autoClosed: true };
}

export async function startSession(tenantId: number, userId: number, roles: RoleCode[]) {
  if (isManager(roles)) throw forbidden("Managers do not start field work.");
  const current = await maybeAutoClose(tenantId, userId);
  if (current.session && current.session.status === "ACTIVE") {
    return publicSession(current.session, current.settings);
  }
  const session = await prisma.locationSession.create({
    data: { tenantId, userId },
  });
  return publicSession(session, current.settings);
}

export async function endSession(tenantId: number, userId: number, roles: RoleCode[], reason: SessionEndReason = "USER") {
  if (isManager(roles)) throw forbidden("Managers do not end field work.");
  const open = await prisma.locationSession.findFirst({
    where: { tenantId, userId, status: "ACTIVE" },
  });
  if (!open) throw notFound("No field work is running.");
  const settings = await settingsFor(tenantId);
  const session = await prisma.locationSession.update({
    where: { id: open.id },
    data: { status: "ENDED", endedAt: new Date(), endedReason: reason },
  });
  return publicSession(session, settings);
}

export async function getSession(tenantId: number, userId: number) {
  const current = await maybeAutoClose(tenantId, userId);
  if (current.session) {
    return {
      ...publicSession(current.session, current.settings),
      autoClosed: current.autoClosed,
    };
  }
  return {
    id: null,
    status: "IDLE",
    startedAt: null,
    endedAt: null,
    endedReason: null,
    liveLocationEnabled: current.settings.liveLocationEnabled,
    liveStreaming: false,
    lastLat: null,
    lastLng: null,
    lastAccuracy: null,
    lastSeenAt: null,
    lastSeenAgeSeconds: null,
    pointCount: 0,
    intervalSeconds: current.settings.intervalSeconds,
    autoCloseHours: current.settings.autoCloseHours,
    durationMinutes: 0,
    autoClosed: false,
  };
}

export async function addPoints(input: {
  tenantId: number;
  userId: number;
  roles: RoleCode[];
  sessionId: number;
  points: {
    lat: number;
    lng: number;
    accuracy?: number;
    speed?: number;
    heading?: number;
    mocked?: boolean;
    battery?: number;
    capturedAt?: string;
    event?: string;
  }[];
}) {
  if (isManager(input.roles)) throw forbidden();
  const current = await maybeAutoClose(input.tenantId, input.userId);
  if (current.autoClosed || !current.session || current.session.status !== "ACTIVE") {
    throw badRequest("Field work is not running.", "NO_SESSION");
  }
  if (current.session.id !== input.sessionId) {
    throw badRequest("This field session is no longer active.", "NO_SESSION");
  }
  if (!current.settings.liveLocationEnabled) {
    throw badRequest("Live location is Off. Field work is only a clock.", "LIVE_OFF", {
      liveLocationEnabled: false,
    });
  }
  if (!input.points.length) {
    return { stored: 0, accepted: 0, warning: null, session: publicSession(current.session, current.settings) };
  }

  const receivedAt = new Date();
  let trackLat = asNumber(current.session.lastLat);
  let trackLng = asNumber(current.session.lastLng);
  let pinLat = trackLat;
  let pinLng = trackLng;
  let pinAcc = asNumber(current.session.lastAccuracy);
  let stored = 0;
  let weakest = 0;

  for (const point of input.points) {
    weakest = Math.max(weakest, point.accuracy ?? 0);
    const farEnough =
      trackLat == null ||
      trackLng == null ||
      haversineMeters({ lat: trackLat, lng: trackLng }, { lat: point.lat, lng: point.lng }) >= current.settings.moveMeters;
    trackLat = point.lat;
    trackLng = point.lng;
    if (
      acceptFix(
        pinLat == null || pinLng == null ? null : { lat: pinLat, lng: pinLng, accuracy: pinAcc },
        point,
      )
    ) {
      pinLat = point.lat;
      pinLng = point.lng;
      pinAcc = point.accuracy ?? pinAcc;
    }
    await writeLocationAudit({
      tenantId: input.tenantId,
      userId: input.userId,
      sessionId: current.session.id,
      event: point.event || "FIELD_START",
      lat: point.lat,
      lng: point.lng,
      accuracy: point.accuracy,
      capturedAt: point.capturedAt ? new Date(point.capturedAt) : receivedAt,
    });
    if (!farEnough) continue;
    await prisma.locationLog.create({
      data: {
        tenantId: input.tenantId,
        sessionId: current.session.id,
        userId: input.userId,
        lat: point.lat,
        lng: point.lng,
        accuracy: point.accuracy,
        speed: point.speed,
        heading: point.heading,
        mocked: point.mocked ?? false,
        battery: point.battery,
        capturedAt: point.capturedAt ? new Date(point.capturedAt) : receivedAt,
        receivedAt,
      },
    });
    stored += 1;
  }

  const session = await prisma.locationSession.update({
    where: { id: current.session.id },
    data: {
      lastLat: pinLat,
      lastLng: pinLng,
      lastAccuracy: pinAcc,
      lastSeenAt: receivedAt,
      pointCount: { increment: stored },
    },
  });

  return {
    stored,
    accepted: input.points.length,
    warning: weakest > 80 ? "WEAK_GPS" : null,
    session: publicSession(session, current.settings),
  };
}

export async function writeLocationAudit(input: {
  tenantId: number;
  userId: number;
  sessionId?: number | null;
  visitId?: number | null;
  event: string;
  note?: string | null;
  lat: number;
  lng: number;
  accuracy?: number | null;
  capturedAt?: Date;
}) {
  try {
    await prisma.locationAudit.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        sessionId: input.sessionId ?? null,
        visitId: input.visitId ?? null,
        event: input.event.slice(0, 32),
        note: input.note ? input.note.slice(0, 200) : null,
        lat: input.lat,
        lng: input.lng,
        accuracy: input.accuracy ?? null,
        capturedAt: input.capturedAt ?? new Date(),
      },
    });
  } catch {
    // A missed audit row must not block the visit or the GPS upload.
  }
}

export async function recordLivePoint(input: {
  tenantId: number;
  userId: number;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  capturedAt?: Date;
  event: string;
  note?: string | null;
  visitId?: number | null;
}) {
  if (input.lat == null || input.lng == null || !Number.isFinite(input.lat) || !Number.isFinite(input.lng)) return;
  await writeLocationAudit({
    tenantId: input.tenantId,
    userId: input.userId,
    visitId: input.visitId,
    event: input.event,
    note: input.note,
    lat: input.lat,
    lng: input.lng,
    accuracy: input.accuracy,
    capturedAt: input.capturedAt,
  });
  try {
    const current = await maybeAutoClose(input.tenantId, input.userId);
    if (!current.settings.liveLocationEnabled || !current.session || current.session.status !== "ACTIVE") return;
    const receivedAt = new Date();
    await prisma.locationLog.create({
      data: {
        tenantId: input.tenantId,
        sessionId: current.session.id,
        userId: input.userId,
        lat: input.lat,
        lng: input.lng,
        accuracy: input.accuracy ?? undefined,
        capturedAt: input.capturedAt ?? receivedAt,
        receivedAt,
      },
    });
    await prisma.locationSession.update({
      where: { id: current.session.id },
      data: {
        lastLat: input.lat,
        lastLng: input.lng,
        lastAccuracy: input.accuracy ?? null,
        lastSeenAt: receivedAt,
        pointCount: { increment: 1 },
      },
    });
  } catch {
    // The visit still stands if the map pin cannot be saved.
  }
}

export async function teamLocations(tenantId: number, roles: RoleCode[]) {
  if (!isManager(roles)) throw forbidden();
  const settings = await settingsFor(tenantId);
  const people = await prisma.user.findMany({
    where: { tenantId, roles: { some: { role: { code: "SALES_EXECUTIVE" } } } },
    include: {
      locationSessions: {
        orderBy: { startedAt: "desc" },
        take: 1,
      },
    },
    orderBy: { name: "asc" },
  });

  const cutoff = Date.now() - settings.autoCloseHours * 3600000;
  const staleIds = people.flatMap((user) => {
    const session = user.locationSessions[0];
    if (!session || session.status !== "ACTIVE" || session.startedAt.getTime() >= cutoff) return [];
    return [session.id];
  });
  if (staleIds.length) {
    await prisma.locationSession.updateMany({
      where: { id: { in: staleIds } },
      data: { status: "ENDED", endedAt: new Date(), endedReason: "AUTO_CLOSE" },
    });
  }

  return people
    .map((user) => {
      const session = user.locationSessions[0];
      const closed = session ? staleIds.includes(session.id) : false;
      const active = Boolean(session && session.status === "ACTIVE" && !closed);
      const lat = asNumber(session?.lastLat);
      const lng = asNumber(session?.lastLng);
      const seen = session?.lastSeenAt ?? null;
      const hasFix = active && settings.liveLocationEnabled && lat != null && lng != null;
      return {
        userId: user.id,
        name: user.name,
        phone: user.phone,
        fieldStatus: closed ? "ENDED" : session ? session.status : "IDLE",
        startedAt: session?.startedAt ?? null,
        lastSeenAt: seen,
        lastSeenAgeSeconds: ageSeconds(seen),
        liveStreaming: hasFix,
        lastLat: hasFix ? lat : null,
        lastLng: hasFix ? lng : null,
        lastAccuracy: hasFix ? asNumber(session?.lastAccuracy) : null,
        durationMinutes: active && session ? durationMinutes(session.startedAt, null) : 0,
      };
    })
    .sort((a, b) => {
      const rank = (row: { liveStreaming: boolean; fieldStatus: string }) =>
        row.liveStreaming ? 0 : row.fieldStatus === "ACTIVE" ? 1 : 2;
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });
}

export async function listActivity(tenantId: number, roles: RoleCode[], userId: number, from: string, to: string) {
  if (!isManager(roles)) throw forbidden();
  const start = new Date(`${from}T00:00:00.000+05:30`);
  const end = new Date(`${to}T23:59:59.999+05:30`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw badRequest("Choose a valid date.");
  if (end < start) throw badRequest("The end date is before the start date.");
  if (end.getTime() - start.getTime() > 92 * 24 * 60 * 60 * 1000) {
    throw badRequest("Choose a range of 90 days or less.");
  }
  const person = await prisma.user.findFirst({
    where: { id: userId, tenantId },
    select: { id: true, name: true },
  });
  if (!person) throw notFound("Person not found.");
  const rows = await prisma.locationAudit.findMany({
    where: { tenantId, userId, capturedAt: { gte: start, lte: end } },
    orderBy: { capturedAt: "desc" },
    take: 1000,
  });
  return {
    userId: person.id,
    name: person.name,
    items: rows.map((row) => ({
      id: row.id,
      event: row.event,
      note: row.note,
      lat: asNumber(row.lat),
      lng: asNumber(row.lng),
      accuracy: asNumber(row.accuracy),
      capturedAt: row.capturedAt,
      visitId: row.visitId,
    })),
  };
}
