import fs from "node:fs";
import path from "node:path";
import type { RoleCode } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { badRequest, forbidden, notFound } from "../../lib/errors.js";
import { passwordRecord, verifyPassword } from "../../lib/hash.js";
import { assertPhoneAvailable } from "./auth.service.js";
import { isManager } from "../crm/crm.helpers.js";

function isField(roles: RoleCode[]) {
  return roles.includes("SALES_EXECUTIVE") && !isManager(roles);
}

function clean(value?: string | null) {
  const text = value?.trim() ?? "";
  return text || null;
}

export type ProfileInput = {
  name: string;
  phone: string;
  email?: string | null;
  designation?: string | null;
  city?: string | null;
  address?: string | null;
  photoPath?: string | null;
  oldPassword?: string | null;
  newPassword?: string | null;
};

function present(row: {
  id: number;
  userId: number;
  name: string;
  phone: string;
  email: string | null;
  designation: string | null;
  city: string | null;
  address: string | null;
  photoPath: string | null;
  passwordHash?: string | null;
  status: string;
  createdAt: Date;
  user?: { name: string };
}) {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.user?.name ?? row.name,
    name: row.name,
    phone: row.phone,
    email: row.email,
    designation: row.designation,
    city: row.city,
    address: row.address,
    hasPhoto: Boolean(row.photoPath),
    hasPassword: Boolean(row.passwordHash),
    status: row.status,
    createdAt: row.createdAt,
  };
}

export async function ownProfileRequest(userId: number) {
  const row = await prisma.profileChange.findFirst({
    where: { userId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
  });
  return row ? present(row) : null;
}

export async function submitProfileRequest(userId: number, roles: RoleCode[], input: ProfileInput) {
  if (!isField(roles)) throw forbidden("Ask your manager to update your profile.");
  const current = await prisma.user.findUnique({ where: { id: userId } });
  if (!current || current.status !== "ACTIVE") throw notFound("Account not found.");

  const email = clean(input.email);
  const designation = clean(input.designation);
  const city = clean(input.city);
  const address = clean(input.address);
  const name = input.name.trim();
  if (name.length < 2) throw badRequest("Enter your name.");

  if (input.phone !== current.phone) await assertPhoneAvailable(input.phone, current.id);
  if (email && email.toLowerCase() !== (current.email ?? "").toLowerCase()) {
    const taken = await prisma.user.findFirst({ where: { email, id: { not: current.id } } });
    if (taken) throw badRequest("This email is already registered.");
  }

  let nextPassword: { passwordHash: string; loginPassword: string } | null = null;
  if (input.newPassword) {
    if (!input.oldPassword) throw badRequest("Enter your current password.");
    if (!(await verifyPassword(input.oldPassword, current.passwordHash))) {
      throw badRequest("Current password not matched.");
    }
    nextPassword = await passwordRecord(input.newPassword);
  }

  const same =
    name === current.name &&
    input.phone === current.phone &&
    (email ?? "") === (current.email ?? "") &&
    (designation ?? "") === (current.designation ?? "") &&
    (city ?? "") === (current.city ?? "") &&
    (address ?? "") === (current.address ?? "") &&
    !input.photoPath &&
    !nextPassword;
  if (same) throw badRequest("Nothing is different from the profile your manager already approved.");

  const previous = await prisma.profileChange.findMany({
    where: { userId, status: "PENDING" },
  });
  for (const row of previous) {
    if (row.photoPath && row.photoPath !== current.photoPath) {
      fs.unlink(row.photoPath, () => undefined);
    }
  }
  if (previous.length) {
    await prisma.profileChange.deleteMany({ where: { id: { in: previous.map((row) => row.id) } } });
  }

  const created = await prisma.profileChange.create({
    data: {
      tenantId: current.tenantId,
      userId,
      name,
      phone: input.phone,
      email,
      designation,
      city,
      address,
      photoPath: input.photoPath ?? null,
      passwordHash: nextPassword?.passwordHash ?? null,
      loginPassword: nextPassword?.loginPassword ?? null,
      status: "PENDING",
    },
  });
  return present(created);
}

export async function listProfileRequests(tenantId: number, roles: RoleCode[]) {
  if (!isManager(roles)) throw forbidden("Only a manager can review profile updates.");
  const rows = await prisma.profileChange.findMany({
    where: { tenantId, status: "PENDING" },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(present);
}

export async function decideProfileRequest(
  tenantId: number,
  reviewerId: number,
  roles: RoleCode[],
  id: number,
  decision: "APPROVED" | "REJECTED",
) {
  if (!isManager(roles)) throw forbidden("Only a manager can review profile updates.");
  const row = await prisma.profileChange.findFirst({ where: { id, tenantId, status: "PENDING" } });
  if (!row) throw notFound("That profile update is no longer waiting.");

  if (decision === "REJECTED") {
    if (row.photoPath) {
      const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { photoPath: true } });
      if (row.photoPath !== user?.photoPath) fs.unlink(row.photoPath, () => undefined);
    }
    await prisma.profileChange.update({
      where: { id: row.id },
      data: { status: "REJECTED", reviewedById: reviewerId, reviewedAt: new Date(), loginPassword: null },
    });
    return { id: row.id, status: "REJECTED" };
  }

  if (row.phone) await assertPhoneAvailable(row.phone, row.userId);
  if (row.email) {
    const taken = await prisma.user.findFirst({ where: { email: row.email, id: { not: row.userId } } });
    if (taken) throw badRequest("This email is already registered.");
  }

  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user) throw notFound("Account not found.");
  if (row.photoPath && user.photoPath && user.photoPath !== row.photoPath) {
    fs.unlink(user.photoPath, () => undefined);
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: row.userId },
      data: {
        name: row.name,
        phone: row.phone,
        email: row.email,
        designation: row.designation,
        city: row.city,
        address: row.address,
        ...(row.photoPath ? { photoPath: row.photoPath } : {}),
        ...(row.passwordHash
          ? { passwordHash: row.passwordHash, loginPassword: row.loginPassword }
          : {}),
      },
    }),
    prisma.profileChange.update({
      where: { id: row.id },
      data: { status: "APPROVED", reviewedById: reviewerId, reviewedAt: new Date(), loginPassword: null },
    }),
  ]);
  return { id: row.id, status: "APPROVED" };
}

export async function ownPhotoPath(userId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { photoPath: true } });
  if (!user?.photoPath || !fs.existsSync(user.photoPath)) throw notFound("No profile photo yet.");
  return path.resolve(user.photoPath);
}

export async function requestPhotoPath(tenantId: number, roles: RoleCode[], id: number, actorId: number) {
  const row = await prisma.profileChange.findFirst({ where: { id, status: "PENDING" } });
  if (!row?.photoPath || !fs.existsSync(row.photoPath)) throw notFound("No profile photo yet.");
  const own = row.userId === actorId;
  const manager = isManager(roles) && row.tenantId === tenantId;
  if (!own && !manager) throw forbidden();
  return path.resolve(row.photoPath);
}
