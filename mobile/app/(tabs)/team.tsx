import { useCallback, useEffect, useState } from "react";
import { router, useFocusEffect, type Href } from "expo-router";
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, Badge, Button, Card, EmptyState, Screen, ScreenHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api, loadProfileRequestPhoto, type FieldTeammate } from "@/lib/api";
import { ageLabel, openCall, openNavigate } from "@/lib/format";
import { isAdmin, isManager, roleLabel } from "@/lib/roles";
import { colors, radius, shadow, typo } from "@/lib/theme";

type TeamUser = {
  id: number;
  name: string;
  phone: string;
  employeeId?: string | null;
  designation?: string | null;
  city?: string | null;
  status: string;
  roles: string[];
  isOwner?: boolean;
};

function RequestPhoto({ id, token }: { id: number; token: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadProfileRequestPhoto(id, token, true)
      .then((next) => {
        if (live) setUri(next);
      })
      .catch(() => {
        if (live) setUri(null);
      });
    return () => {
      live = false;
    };
  }, [id, token]);
  if (!uri) return null;
  return <Image source={{ uri }} style={styles.requestPhoto} accessibilityLabel="New profile photo" />;
}

export default function TeamScreen() {
  const { accessToken, user, refreshUser } = useAuth();
  const admin = isAdmin(user?.roles);
  const manager = isManager(user?.roles);
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [field, setField] = useState<FieldTeammate[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingLive, setSavingLive] = useState(false);
  const [requests, setRequests] = useState<{ id: number; userName: string; name: string; phone: string; hasPhoto: boolean; hasPassword?: boolean }[]>([]);
  const liveOn = Boolean(user?.liveLocationEnabled);

  const loadField = useCallback(() => {
    if (!accessToken || !manager) return;
    api<FieldTeammate[]>("/field/team", { token: accessToken }).then(setField).catch(() => undefined);
  }, [accessToken, manager]);

  useFocusEffect(
    useCallback(() => {
      if (!accessToken) return;
      api<TeamUser[]>("/users", { token: accessToken })
        .then(setUsers)
        .catch(() => undefined)
        .finally(() => setLoading(false));
      if (manager) {
        api<{ id: number; userName: string; name: string; phone: string; hasPhoto: boolean; hasPassword?: boolean }[]>("/users/profile-requests", {
          token: accessToken,
        })
          .then(setRequests)
          .catch(() => setRequests([]));
      }
      loadField();
      const tick = manager ? setInterval(loadField, 20000) : null;
      return () => {
        if (tick) clearInterval(tick);
      };
    }, [accessToken, loadField, manager]),
  );

  async function toggleLive(enabled: boolean) {
    if (!accessToken) return;
    setSavingLive(true);
    try {
      await api("/settings/live-location", {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ enabled }),
      });
      await refreshUser();
      loadField();
    } catch (err) {
      Alert.alert("Could not update", err instanceof Error ? err.message : "Try again.");
    } finally {
      setSavingLive(false);
    }
  }

  async function decide(id: number, decision: "APPROVED" | "REJECTED") {
    if (!accessToken) return;
    try {
      await api(`/users/profile-requests/${id}/decide`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ decision }),
      });
      setRequests((rows) => rows.filter((row) => row.id !== id));
    } catch (err) {
      Alert.alert("Could not update", err instanceof Error ? err.message : "Try again.");
    }
  }

  return (
    <Screen
      header={
        <ScreenHeader
          title={admin ? "Managers" : "Team"}
          subtitle={
            loading
              ? admin
                ? "System admin — managers only"
                : "Field executives and desk logins"
              : `${users.length} ${users.length === 1 ? "person" : "people"}`
          }
          right={
            <Pressable style={styles.add} onPress={() => router.push("/user/new")} accessibilityLabel={admin ? "Add manager" : "Add person"}>
              <Ionicons name="add" size={22} color="#fff" />
            </Pressable>
          }
        />
      }
    >
      {manager && users.length ? (
        <View style={styles.summary}>
          <SummaryCell value={field.filter((row) => row.liveStreaming).length} label="GPS on" color={colors.green} />
          <View style={styles.summaryDivider} />
          <SummaryCell value={field.filter((row) => row.fieldStatus === "ACTIVE").length} label="Working" color={colors.amber} />
          <View style={styles.summaryDivider} />
          <SummaryCell
            value={users.filter((row) => row.roles.includes("SALES_EXECUTIVE")).length}
            label="Sales"
            color={colors.blue}
          />
          <View style={styles.summaryDivider} />
          <SummaryCell
            value={users.filter((row) => row.roles.includes("MANAGER")).length}
            label="Desk"
            color={colors.blue}
          />
        </View>
      ) : null}
      {manager && users.length ? (
        <Text style={styles.summaryHint}>
          GPS on means their phone is sending location. Working means they started the day. Sales are field people. Desk are portal logins.
        </Text>
      ) : null}
      {manager ? (
        <Card>
          <View style={styles.liveRow}>
            <View style={[styles.liveIcon, { backgroundColor: liveOn ? colors.greenSoft : colors.bg }]}>
              <Ionicons name="location" size={18} color={liveOn ? colors.green : colors.muted} />
            </View>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.name}>See where they are</Text>
              <Text style={typo.muted}>
                {liveOn
                  ? "On. After Start Field Work, GPS from the phone shows here. Visit photos still prove each shop."
                  : "Off. Executives still check in and upload a shop photo. Turn On to watch live GPS."}
              </Text>
            </View>
            {savingLive ? (
              <ActivityIndicator color={colors.blue} />
            ) : (
              <Switch
                value={liveOn}
                onValueChange={toggleLive}
                trackColor={{ false: colors.line, true: "#86EFAC" }}
                thumbColor={liveOn ? colors.green : "#fff"}
              />
            )}
          </View>
        </Card>
      ) : null}
      {requests.map((item) => (
        <Card key={item.id}>
          <Text style={styles.name}>{item.userName} asked to update their profile</Text>
          <Text style={typo.muted}>
            {item.name} · {item.phone}
            {item.hasPassword ? " · new password" : ""}
          </Text>
          {item.hasPhoto && accessToken ? <RequestPhoto id={item.id} token={accessToken} /> : null}
          <View style={styles.requestActions}>
            <Button title="Approve" tone="green" flex onPress={() => decide(item.id, "APPROVED")} />
            <Button title="Reject" tone="red" flex onPress={() => decide(item.id, "REJECTED")} />
          </View>
        </Card>
      ))}
      {manager && !admin ? (
        <>
          <Card>
            <Text style={styles.name}>Shared desk access</Text>
            <Text style={typo.muted}>
              Add desk logins so other people manage the same company portal with their own mobile + password. Do not share
              your personal login.
            </Text>
          </Card>
          <Button
            title="Add desk login"
            tone="green"
            icon="key-outline"
            onPress={() => router.push({ pathname: "/user/new", params: { kind: "desk" } })}
          />
          <Button title="Add field employee" tone="outline" icon="person-add-outline" onPress={() => router.push("/user/new")} />
        </>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.blue} />
      ) : users.length === 0 ? (
        <>
          <EmptyState
            icon="people-outline"
            text={admin ? "No managers yet" : "No team yet. Add a field executive or a desk login."}
          />
          {!admin ? (
            <>
              <Button
                title="Add desk login"
                tone="green"
                onPress={() => router.push({ pathname: "/user/new", params: { kind: "desk" } })}
              />
              <Button title="Add field employee" tone="outline" onPress={() => router.push("/user/new")} />
            </>
          ) : null}
        </>
      ) : (
        users.map((item) => {
          const live = field.find((row) => row.userId === item.id);
          const streaming = Boolean(live?.liveStreaming && live.lastLat != null && live.lastLng != null);
          const inField = live?.fieldStatus === "ACTIVE";
          return (
            <Card key={item.id}>
              <View style={styles.row}>
                <View>
                  <Avatar name={item.name} tone={inField ? "green" : "blue"} />
                  {manager ? (
                    <View style={[styles.dot, { backgroundColor: streaming ? colors.green : inField ? colors.amber : "#CBD5E1" }]} />
                  ) : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={typo.muted} numberOfLines={1}>
                    {manager
                      ? [
                          item.isOwner ? "Main manager" : roleLabel(item.roles),
                          item.employeeId,
                          item.designation,
                          item.phone,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : `${roleLabel(item.roles)} · ${item.phone}`}
                  </Text>
                  {inField ? (
                    <Text style={styles.fieldLine} numberOfLines={1}>
                      Working · {live!.durationMinutes} min
                      {live!.liveStreaming ? ` · ${ageLabel(live!.lastSeenAgeSeconds)}` : ""}
                    </Text>
                  ) : null}
                </View>
                <Badge
                  label={streaming ? "GPS on" : inField ? "Working" : item.status === "ACTIVE" ? "Active" : "Off"}
                  tone={streaming || inField ? "green" : item.status === "ACTIVE" ? "slate" : "red"}
                />
              </View>
              {manager ? (
                <View style={styles.actions}>
                  <MiniAction
                    icon="create-outline"
                    label="Edit"
                    onPress={() => router.push(`/user/${item.id}` as Href)}
                  />
                  {item.roles.includes("SALES_EXECUTIVE") ? (
                    <>
                      <MiniAction
                        icon="briefcase-outline"
                        label="Leads"
                        onPress={() =>
                          router.push({
                            pathname: "/executive/leads",
                            params: { userId: String(item.id), name: item.name },
                          } as Href)
                        }
                      />
                      <MiniAction
                        icon="camera-outline"
                        label="Visits"
                        onPress={() =>
                          router.push({
                            pathname: "/executive/visits",
                            params: { userId: String(item.id), name: item.name },
                          } as Href)
                        }
                      />
                    </>
                  ) : null}
                  <MiniAction icon="call-outline" label="Call" onPress={() => openCall(item.phone)} />
                  {streaming ? (
                    <MiniAction
                      icon="location-outline"
                      label="Where"
                      tone="green"
                      onPress={() => openNavigate(live!.lastLat, live!.lastLng, item.name)}
                    />
                  ) : null}
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

function SummaryCell({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <View style={styles.summaryCell}>
      <Text style={[styles.summaryValue, { color }]}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function MiniAction({
  icon,
  label,
  onPress,
  tone = "blue",
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  tone?: "blue" | "green";
}) {
  const fg = tone === "green" ? colors.green : colors.blue;
  const bg = tone === "green" ? colors.greenSoft : colors.blueSoft;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.mini, { backgroundColor: bg }, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name={icon} size={16} color={fg} />
      <Text style={[styles.miniText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  liveRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  liveIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  name: { fontWeight: "800", color: colors.text, fontSize: 16 },
  fieldLine: { color: colors.green, fontWeight: "700", fontSize: 12, marginTop: 2 },
  add: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
  dot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#fff",
  },
  requestActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  requestPhoto: { width: 72, height: 72, borderRadius: 36, marginTop: 8 },
  actions: {
    flexDirection: "row",
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  mini: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 38,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
  },
  miniText: { fontWeight: "800", fontSize: 12 },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 14,
    ...shadow,
  },
  summaryCell: { flex: 1, alignItems: "center", gap: 2 },
  summaryValue: { fontSize: 22, fontWeight: "800" },
  summaryLabel: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  summaryHint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: -4 },
  summaryDivider: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", backgroundColor: colors.line },
});
