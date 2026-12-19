import { useCallback, useEffect, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";
import { Avatar, Badge, Button, Card, Screen, ScreenHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api, loadPendingProfilePhoto, loadProfilePhoto, type ApiUser } from "@/lib/api";
import { askBackgroundPermission, backgroundAllowed } from "@/lib/background-permission";
import { useOffline } from "@/lib/offline";
import { isManager, isOffice, isSales, roleLabel } from "@/lib/roles";
import { colors } from "@/lib/theme";
import { when } from "@/lib/format";

export default function MoreScreen() {
  const { user, logout, accessToken, refreshUser } = useAuth();
  const offline = useOffline();
  const roles = user?.roles ?? [];
  const office = isOffice(roles);
  const sales = isSales(roles);
  const [background, setBackground] = useState<boolean | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const checkBackground = useCallback(() => {
    backgroundAllowed().then(setBackground).catch(() => setBackground(null));
  }, []);

  useFocusEffect(
    useCallback(() => {
      checkBackground();
      if (!accessToken) return;
      let cancel = false;
      (async () => {
        const me = await api<ApiUser>("/auth/me", { token: accessToken }).catch(() => null);
        if (me && (me.hasPhoto !== user?.hasPhoto || me.updatedAt !== user?.updatedAt || me.name !== user?.name)) {
          void refreshUser();
        }
        if (sales) {
          const pending = await api<{ hasPhoto: boolean } | null>("/auth/profile-request", { token: accessToken }).catch(() => null);
          if (cancel) return;
          setPending(Boolean(pending));
          if (pending?.hasPhoto) {
            const uri = await loadPendingProfilePhoto(accessToken, true).catch(() => null);
            if (!cancel) setPhotoUri(uri);
            return;
          }
        }
        const version = me?.updatedAt ?? user?.updatedAt;
        if (me?.hasPhoto || user?.hasPhoto) {
          const uri = await loadProfilePhoto(accessToken, version, true).catch(() => null);
          if (!cancel) setPhotoUri(uri);
        } else if (!cancel) setPhotoUri(null);
      })();
      return () => {
        cancel = true;
      };
    }, [accessToken, checkBackground, refreshUser, sales, user?.hasPhoto, user?.name, user?.updatedAt]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkBackground();
    });
    return () => sub.remove();
  }, [checkBackground]);

  async function allowBackground() {
    setBackground(await askBackgroundPermission());
  }

  async function onLogout() {
    await logout();
    router.replace("/login");
  }

  const details = [
    user?.employeeId ? { label: "Employee ID", value: user.employeeId } : null,
    user?.designation ? { label: "Designation", value: user.designation } : null,
    user?.email ? { label: "Email", value: user.email } : null,
    user?.address ? { label: "Address", value: user.address } : null,
    user?.joiningDate ? { label: "Joined", value: when(user.joiningDate) } : null,
  ].filter((item): item is { label: string; value: string } => item != null);

  return (
    <Screen header={<ScreenHeader title="Profile" subtitle={user?.tenant.name ?? "Your account"} />}>
      <Card style={styles.hero}>
        <View style={styles.photoRing}>
          <Avatar name={user?.name ?? "?"} size={92} imageUri={photoUri} />
        </View>
        <Text style={styles.name}>{user?.name}</Text>
        <Badge label={roleLabel(roles)} tone="blue" />
        <Text style={styles.phone}>{user?.phone}</Text>
        {pending ? <Badge label="Waiting for your manager" tone="amber" /> : null}
      </Card>

      {details.length ? (
        <Card style={styles.details}>
          {details.map((item, index) => (
            <View key={item.label} style={[styles.fact, index > 0 && styles.factLine]}>
              <Text style={styles.factLabel}>{item.label}</Text>
              <Text style={styles.factValue}>{item.value}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {sales && (offline.pending > 0 || !offline.online) ? (
        <Card style={styles.details}>
          <View style={styles.fact}>
            <Text style={styles.factLabel}>Waiting to send</Text>
            <Text style={styles.factValue}>{offline.pending ? String(offline.pending) : "None"}</Text>
          </View>
          <View style={[styles.fact, styles.factLine]}>
            <Text style={styles.factLabel}>Last sync</Text>
            <Text style={styles.factValue}>{offline.lastSync ? when(offline.lastSync) : "Not yet"}</Text>
          </View>
          <Button
            title={offline.online ? `Send ${offline.pending} saved items` : "No internet · retry on Wi-Fi"}
            onPress={() => offline.flush()}
          />
        </Card>
      ) : null}

      <View style={styles.actions}>
        {office ? (
          <Button title="Edit profile" icon="create-outline" onPress={() => router.push("/profile/edit" as Href)} />
        ) : null}
        {sales ? (
          <Button title="Update profile" icon="create-outline" onPress={() => router.push("/profile/edit" as Href)} />
        ) : null}
        {isManager(roles) ? (
          <Button title="Visit proof" tone="outline" icon="camera-outline" onPress={() => router.push("/proof" as Href)} />
        ) : null}
        {background === false ? <Button title="Allow running in background" tone="outline" onPress={allowBackground} /> : null}
        <Button title="Log out" tone="ghost" onPress={onLogout} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", paddingTop: 22, paddingBottom: 20, gap: 8 },
  photoRing: {
    padding: 4,
    borderRadius: 999,
    backgroundColor: colors.cyanSoft,
    borderWidth: 2,
    borderColor: colors.cyan,
  },
  name: { fontSize: 24, fontWeight: "600", color: colors.text, marginTop: 4, letterSpacing: -0.3 },
  phone: { color: colors.text, fontSize: 16, fontWeight: "500", letterSpacing: 0.3 },
  details: { paddingVertical: 4, paddingHorizontal: 16 },
  fact: { paddingVertical: 12, gap: 2 },
  factLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  factLabel: { color: colors.muted, fontSize: 12, fontWeight: "500", letterSpacing: 0.3 },
  factValue: { color: colors.text, fontSize: 16, fontWeight: "500" },
  actions: { gap: 8, marginTop: 4 },
});
