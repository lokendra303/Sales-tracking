import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { ManagerHome } from "@/components/manager-home";
import { ProgressRing } from "@/components/progress-charts";
import { Avatar, Badge, Button, Card, Screen, ScreenHeader, Stat } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useField } from "@/lib/field";
import { useOffline } from "@/lib/offline";
import { api, type BeatPlan, type BeatToday, type FollowUp } from "@/lib/api";
import { ageLabel, money, openNavigate, tomorrowDay, when } from "@/lib/format";
import { isAdmin, isManager, isOffice, isSales, roleLabel } from "@/lib/roles";
import { colors, typo } from "@/lib/theme";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function HomeScreen() {
  const { user, accessToken } = useAuth();
  const field = useField();
  const offline = useOffline();
  const firstName = user?.name.split(" ")[0] ?? "there";
  const roles = user?.roles ?? [];
  const manager = isManager(roles);
  const today = new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const offlineMessage = !offline.online
    ? offline.pending
      ? `${offline.pending} saved on this phone · sends when the network is back`
      : "No internet · showing last saved work"
    : `${offline.pending} saved on this phone · sending now`;
  const [todayLeads, setTodayLeads] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [todayVisits, setTodayVisits] = useState(0);
  const [todaySales, setTodaySales] = useState(0);
  const [monthSales, setMonthSales] = useState(0);
  const [monthTarget, setMonthTarget] = useState(0);
  const [targetPercent, setTargetPercent] = useState(0);
  const [overdue, setOverdue] = useState(0);
  const [upcoming, setUpcoming] = useState<FollowUp[]>([]);
  const [teamCount, setTeamCount] = useState(0);
  const [nextStop, setNextStop] = useState<BeatToday["stops"][number] | null>(null);
  const [beatToday, setBeatToday] = useState<BeatToday | null>(null);
  const [tomorrow, setTomorrow] = useState<BeatPlan | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!accessToken) return;
      api<{
        todayLeads: number;
        pendingApprovals?: number;
        overdueFollowUps: number;
        todayVisits?: number;
        todaySalesAmount?: number;
        monthSalesAmount?: number;
        monthTarget?: number;
        targetPercent?: number;
        upcoming: FollowUp[];
      }>("/home", { token: accessToken })
        .then((data) => {
          setTodayLeads(data.todayLeads);
          setPendingApprovals(data.pendingApprovals ?? 0);
          setTodayVisits(data.todayVisits ?? 0);
          setTodaySales(data.todaySalesAmount ?? 0);
          setMonthSales(data.monthSalesAmount ?? 0);
          setMonthTarget(data.monthTarget ?? 0);
          setTargetPercent(data.targetPercent ?? 0);
          setOverdue(data.overdueFollowUps);
          setUpcoming(data.upcoming);
        })
        .catch(() => undefined);
      if (isSales(roles)) {
        api<BeatPlan>(`/beat?date=${tomorrowDay()}`, { token: accessToken })
          .then(setTomorrow)
          .catch(() => undefined);
        api<BeatToday>("/beat/today", { token: accessToken })
          .then((beat) => {
            setBeatToday(beat);
            if (beat.activeVisit) {
              setNextStop({
                id: beat.activeVisit.beatStopId,
                sequence: 0,
                leadId: beat.activeVisit.leadId,
                customerId: beat.activeVisit.customerId,
                name: beat.activeVisit.name,
                phone: beat.activeVisit.phone,
                address: beat.activeVisit.address,
                city: beat.activeVisit.city,
                placeLat: beat.activeVisit.placeLat,
                placeLng: beat.activeVisit.placeLng,
                visitId: beat.activeVisit.id,
                visitStatus: beat.activeVisit.status,
                visitOutcome: beat.activeVisit.outcome,
              });
              return;
            }
            setNextStop(
              beat.stops.find((item) => item.visitOutcome === "LATER" || item.visitStatus !== "COMPLETED") ?? null,
            );
          })
          .catch(() => undefined);
      }
      if (isOffice(roles)) {
        api<{ id: number }[]>("/users", { token: accessToken })
          .then((rows) => setTeamCount(rows.length))
          .catch(() => undefined);
      }
    }, [accessToken, roles.join(",")]),
  );

  return (
    <Screen
      header={
        <ScreenHeader
          title={`${greeting()}, ${firstName}`}
          subtitle={`${roleLabel(roles)} · ${today}`}
          right={
            <View style={styles.headerRight}>
              {!isAdmin(roles) ? (
                <Pressable style={styles.bell} onPress={() => router.push("/notifications")} accessibilityLabel="Reminders">
                  <Ionicons name="notifications-outline" size={20} color={colors.text} />
                </Pressable>
              ) : null}
              <Avatar name={firstName} size={40} />
            </View>
          }
        />
      }
    >
      {!offline.online || offline.pending ? (
        <Pressable style={styles.offline} onPress={() => offline.flush()}>
          <Text style={styles.offlineText}>{offlineMessage}</Text>
        </Pressable>
      ) : null}

      {isSales(roles) ? (
        <Card style={field.session?.status === "ACTIVE" ? styles.fieldOn : undefined}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.kicker}>Field work</Text>
              <Text style={styles.cardTitle}>
                {field.session?.status === "ACTIVE" ? "You're in the field" : "Ready when you leave"}
              </Text>
              <Text style={styles.quiet}>
                {field.session?.status === "ACTIVE"
                  ? `${field.session.durationMinutes} min today${field.session.liveStreaming ? " · live" : ""}`
                  : `Live location ${field.session?.liveLocationEnabled ?? user?.liveLocationEnabled ? "on" : "off"}`}
              </Text>
            </View>
            <Badge
              label={field.session?.status === "ACTIVE" ? (field.session.liveStreaming ? "Live" : "On") : "Off"}
              tone={field.session?.status === "ACTIVE" ? "green" : "amber"}
            />
          </View>
          {field.session?.lastSeenAt && field.session.liveStreaming ? (
            <Text style={styles.quiet}>Last point {ageLabel(field.session.lastSeenAgeSeconds)}</Text>
          ) : null}
          {field.queuedPoints > 0 ? (
            <Text style={styles.warn}>{field.queuedPoints} GPS points saved on this phone. They send when the network is back.</Text>
          ) : null}
          {field.weakGps ? <Text style={styles.warn}>GPS is weak. Keep the visit going.</Text> : null}
          {field.notice ? <Text style={styles.warn}>{field.notice}</Text> : null}
          {field.session?.status === "ACTIVE" ? (
            <Button title="End field work" tone="red" onPress={() => field.end()} />
          ) : (
            <Button title="Start field work" tone="green" onPress={() => field.start()} />
          )}
        </Card>
      ) : null}

      {isSales(roles) && beatToday ? (
        <Card>
          <Pressable onPress={() => router.push("/visits")} style={styles.beatTop}>
            <View style={styles.flex}>
              <Text style={styles.kicker}>Today</Text>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {beatToday.beatName || "Today’s beat"}
              </Text>
              <Text style={styles.quiet} numberOfLines={1}>
                {beatToday.territory?.trim() ? `HQ · ${beatToday.territory.trim()}` : "No HQ"}
                {" · "}
                {beatToday.visitedOnBeat ?? beatToday.completedToday}/{beatToday.beatSize ?? beatToday.stops.length} shops
              </Text>
            </View>
            <ProgressRing
              percent={
                beatToday.beatSize || beatToday.stops.length
                  ? Math.round(
                      ((beatToday.visitedOnBeat ?? beatToday.completedToday) /
                        (beatToday.beatSize || beatToday.stops.length || 1)) *
                        100,
                    )
                  : 0
              }
              size={64}
              thickness={6}
              color={colors.green}
              trackColor={colors.line}
              label={`${Math.min(
                100,
                Math.round(
                  ((beatToday.visitedOnBeat ?? beatToday.completedToday) /
                    Math.max(1, beatToday.beatSize || beatToday.stops.length)) *
                    100,
                ),
              )}%`}
            />
          </Pressable>
          {beatToday.message ? <Text style={styles.quiet}>{beatToday.message}</Text> : null}
          {nextStop ? (
            <View style={styles.next}>
              <Text style={styles.kicker}>{nextStop.visitStatus === "IN_PROGRESS" ? "In progress" : "Next shop"}</Text>
              <Text style={styles.shop} numberOfLines={1}>
                {nextStop.name}
              </Text>
              <Text style={styles.quiet} numberOfLines={1}>
                {[nextStop.address, nextStop.city].filter(Boolean).join(", ") || "Open the beat to check in"}
              </Text>
              <View style={styles.actions}>
                {nextStop.placeLat != null && nextStop.placeLng != null ? (
                  <Button
                    title="Map"
                    tone="outline"
                    flex
                    icon="navigate-outline"
                    onPress={() =>
                      openNavigate(
                        nextStop.placeLat,
                        nextStop.placeLng,
                        [nextStop.address, nextStop.city].filter(Boolean).join(", "),
                      )
                    }
                  />
                ) : null}
                <Button
                  title={nextStop.visitStatus === "IN_PROGRESS" ? "Continue" : "Check in"}
                  tone="green"
                  flex
                  onPress={() =>
                    nextStop.visitId
                      ? router.push(`/visit/${nextStop.visitId}`)
                      : router.push({
                          pathname: "/visit/check-in",
                          params: {
                            leadId: nextStop.leadId ? String(nextStop.leadId) : undefined,
                            customerId: nextStop.customerId ? String(nextStop.customerId) : undefined,
                            beatStopId: nextStop.id ? String(nextStop.id) : undefined,
                          },
                        })
                  }
                />
              </View>
            </View>
          ) : (
            <Button title="Open today’s beat" tone="green" onPress={() => router.push("/visits")} />
          )}
        </Card>
      ) : null}
      {isSales(roles) && !beatToday ? (
        <Card>
          <Text style={styles.kicker}>Today</Text>
          <Text style={styles.cardTitle}>No beat for today</Text>
          <Text style={styles.quiet}>Ask your manager to assign one.</Text>
          <View style={styles.actions}>
            <Button title="Beat" tone="outline" flex onPress={() => router.push("/visits")} />
            <Button title="Add lead" tone="green" flex onPress={() => router.push("/lead/new")} />
          </View>
        </Card>
      ) : null}

      {isSales(roles) ? (
        <Pressable style={styles.tomorrow} onPress={() => router.push("/visits")}>
          <Ionicons name="calendar-outline" size={18} color={colors.blue} />
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>Tomorrow</Text>
            <Text style={styles.quiet} numberOfLines={1}>
              {tomorrow?.stops.length
                ? `${tomorrow.stops.length} shop${tomorrow.stops.length === 1 ? "" : "s"} · ${tomorrow.stops
                    .slice(0, 2)
                    .map((stop) => stop.name)
                    .join(", ")}${tomorrow.stops.length > 2 ? ` +${tomorrow.stops.length - 2}` : ""}`
                : "Nothing planned yet"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
        </Pressable>
      ) : null}

      {isAdmin(roles) ? (
        <Card>
          <Text style={styles.cardTitle}>Company</Text>
          <Text style={styles.live}>{user?.tenant.name}</Text>
          <Text style={typo.muted}>
            You manage managers only. Same login on the web portal and this app. Live location is{" "}
            {user?.liveLocationEnabled ? "On" : "Off"} for their teams.
          </Text>
          <Button title="Open settings" onPress={() => router.push("/settings")} />
        </Card>
      ) : null}

      {manager ? (
        <ManagerHome
          teamCount={teamCount}
          todayLeads={todayLeads}
          todayVisits={todayVisits}
          todaySales={todaySales}
          monthSales={monthSales}
          monthTarget={monthTarget}
          targetPercent={targetPercent}
          overdue={overdue}
          pendingApprovals={pendingApprovals}
          upcoming={upcoming}
        />
      ) : null}

      {pendingApprovals > 0 && !manager ? (
        <Pressable
          style={styles.notice}
          onPress={() => router.push({ pathname: "/leads", params: { filter: "pending" } })}
        >
          <Ionicons name="hourglass-outline" size={18} color={colors.amber} />
          <Text style={styles.noticeText}>
            {pendingApprovals} lead{pendingApprovals === 1 ? "" : "s"} waiting for your manager
          </Text>
          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
        </Pressable>
      ) : null}

      {isAdmin(roles) ? (
        <Card>
          <Text style={styles.cardTitle}>Managers</Text>
          <View style={styles.stats}>
            <Stat label="Managers" value={String(teamCount)} />
          </View>
          <Button title="Manage managers" onPress={() => router.push("/team")} />
        </Card>
      ) : manager ? null : isSales(roles) ? (
        <View style={styles.metrics}>
          <View style={styles.metric}>
            <Text style={styles.metricValue}>{todayVisits}</Text>
            <Text style={styles.metricLabel}>Visits</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricValue}>{todayLeads}</Text>
            <Text style={styles.metricLabel}>Shops</Text>
          </View>
          <View style={styles.metric}>
            <Text style={[styles.metricValue, overdue > 0 && { color: colors.red }]}>{overdue}</Text>
            <Text style={styles.metricLabel}>Overdue</Text>
          </View>
        </View>
      ) : (
        <Card>
          <Text style={styles.cardTitle}>Company today</Text>
          <View style={styles.stats}>
            <Stat label="Leads" value={String(todayLeads)} />
            <Stat label="Overdue" value={String(overdue)} />
          </View>
        </Card>
      )}

      {isSales(roles) ? (
        <Card style={styles.monthCard}>
          <View style={styles.flex}>
            <Text style={styles.kicker}>This month</Text>
            <Text style={styles.monthValue}>{money(monthSales)}</Text>
            <Text style={styles.quiet}>
              {monthTarget ? `${Math.min(100, Math.round(targetPercent || 0))}% of ${money(monthTarget)}` : "No target set"}
              {todaySales ? ` · today ${money(todaySales)}` : ""}
            </Text>
          </View>
        </Card>
      ) : null}

      {isAdmin(roles) || manager ? null : (
        <Card>
          <Pressable onPress={() => router.push("/notifications")} style={styles.row}>
            <Text style={styles.cardTitle}>{isSales(roles) ? "Follow-ups" : "Team follow-ups"}</Text>
            <Text style={styles.link}>All</Text>
          </Pressable>
          {upcoming.length === 0 ? (
            <Text style={styles.quiet}>Nothing scheduled.</Text>
          ) : (
            upcoming.slice(0, 3).map((item) => (
              <Pressable key={item.id} onPress={() => item.leadId && router.push(`/lead/${item.leadId}`)} style={styles.follow}>
                <Text style={styles.shop} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.quiet} numberOfLines={1}>
                  {item.type} · {when(item.dueAt)}
                  {item.overdue ? " · Overdue" : ""}
                </Text>
              </Pressable>
            ))
          )}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  kicker: { color: colors.muted, fontWeight: "500", fontSize: 12, letterSpacing: 0.3 },
  cardTitle: { fontSize: 17, fontWeight: "500", color: colors.text, letterSpacing: -0.2 },
  shop: { color: colors.text, fontWeight: "500", fontSize: 15 },
  quiet: { color: colors.muted, fontSize: 13, fontWeight: "400", lineHeight: 18 },
  warn: { color: "#92400E", fontWeight: "500", lineHeight: 18, fontSize: 13 },
  fieldOn: { backgroundColor: colors.greenSoft, borderColor: "#86EFAC" },
  beatTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  next: { gap: 4, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  actions: { flexDirection: "row", gap: 8, marginTop: 6 },
  tomorrow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  metrics: { flexDirection: "row", gap: 8 },
  metric: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 2,
  },
  metricValue: { fontSize: 22, fontWeight: "500", color: colors.text, letterSpacing: -0.3 },
  metricLabel: { color: colors.muted, fontSize: 12, fontWeight: "400" },
  monthCard: { paddingVertical: 12 },
  monthValue: { fontSize: 22, fontWeight: "500", color: colors.text, letterSpacing: -0.3 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.amberSoft,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#F6C89A",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  noticeText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "500" },
  stats: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  follow: { paddingTop: 8, gap: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  link: { color: colors.blue, fontWeight: "500", fontSize: 13 },
  offline: { backgroundColor: colors.amberSoft, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: "#F59E0B" },
  offlineText: { color: "#92400E", fontWeight: "500" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  bell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
});
