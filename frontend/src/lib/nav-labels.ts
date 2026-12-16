import { useAuth } from "./auth";

export const NAV_LABELS = {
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
} as const;

export type NavLabelKey = keyof typeof NAV_LABELS;

export const NAV_PURPOSE: Record<NavLabelKey, string> = {
  overview: "Opening page",
  team: "Salespeople",
  beat: "Routes and shops",
  visitPlan: "Who visits which day",
  visits: "Completed visits",
  sales: "Recorded sales",
  map: "Live positions",
  leads: "Shop list",
  newLeads: "Leads from the phone",
  reports: "Targets and funnel",
  company: "This settings page",
  account: "Profile and password",
  plan: "Sidebar group",
  review: "Sidebar group",
  setup: "Sidebar group",
};

export const NAV_LABEL_GROUPS: { title: string; keys: NavLabelKey[] }[] = [
  { title: "Pages", keys: ["overview", "team", "beat", "visitPlan", "visits", "sales", "map", "leads", "newLeads", "reports", "company", "account"] },
  { title: "Groups", keys: ["plan", "review", "setup"] },
];

export function navLabel(labels: Record<string, string> | null | undefined, key: NavLabelKey) {
  const custom = labels?.[key]?.trim();
  return custom || NAV_LABELS[key];
}

export function useNavLabel(key: NavLabelKey) {
  const { user } = useAuth();
  return navLabel(user?.navLabels, key);
}

export function visitDistanceCopy(user: { visitStartRadiusMeters?: number | null; visitFinishRadiusMeters?: number | null } | null | undefined) {
  const start = user?.visitStartRadiusMeters && user.visitStartRadiusMeters > 0 ? user.visitStartRadiusMeters : null;
  const finish = user?.visitFinishRadiusMeters && user.visitFinishRadiusMeters > 0 ? user.visitFinishRadiusMeters : 300;
  return {
    start,
    finish,
    startLine: start ? `Start within ${start} m of the shop pin.` : "A visit can start from anywhere.",
    finishLine: `Finishing it needs the phone within ${finish} m of the shop pin.`,
  };
}
