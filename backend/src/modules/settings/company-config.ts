import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { badRequest } from "../../lib/errors.js";

export const NAV_LABEL_KEYS = [
  "overview",
  "team",
  "beat",
  "visitPlan",
  "visits",
  "sales",
  "map",
  "leads",
  "newLeads",
  "reports",
  "company",
  "account",
  "plan",
  "review",
  "setup",
] as const;

export type NavLabelKey = (typeof NAV_LABEL_KEYS)[number];

export const DEFAULT_NAV_LABELS: Record<NavLabelKey, string> = {
  overview: "Overview",
  team: "Team",
  beat: "Beat desk",
  visitPlan: "Visit plan",
  visits: "Visit proof",
  sales: "Sales book",
  map: "Live map",
  leads: "Pipeline",
  newLeads: "New leads",
  reports: "Reports",
  company: "Company",
  account: "Account",
  plan: "Plan",
  review: "Review",
  setup: "Setup",
};

const KEY_SET = new Set<string>(NAV_LABEL_KEYS);

export function cleanNavLabels(input: Record<string, unknown>): Prisma.InputJsonObject | typeof Prisma.DbNull {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!KEY_SET.has(key) || typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value || value === DEFAULT_NAV_LABELS[key as NavLabelKey]) continue;
    if (value.length > 32) {
      throw badRequest(`${DEFAULT_NAV_LABELS[key as NavLabelKey]} must be 32 characters or fewer.`);
    }
    out[key] = value;
  }
  return Object.keys(out).length ? out : Prisma.DbNull;
}

export function readNavLabels(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!KEY_SET.has(key) || typeof raw !== "string") continue;
    const label = raw.trim();
    if (!label || label.length > 32) continue;
    out[key] = label;
  }
  return Object.keys(out).length ? out : null;
}

export async function visitRadii(tenantId: number) {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: { visitStartRadiusMeters: true, visitFinishRadiusMeters: true },
  });
  const start = settings?.visitStartRadiusMeters ?? null;
  const finish = settings?.visitFinishRadiusMeters ?? 300;
  return {
    startRadiusMeters: start != null && start > 0 ? start : null,
    finishRadiusMeters: finish > 0 ? finish : 300,
  };
}
