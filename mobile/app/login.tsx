import { useState } from "react";
import { Redirect, router, type Href } from "expo-router";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, Field, PasswordField, Screen } from "@/components/ui";
import { isOfflineError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { colors, radius, shadow, typo } from "@/lib/theme";

export default function LoginScreen() {
  const { user, login } = useAuth();
  const { width } = useWindowDimensions();
  const split = width >= 900;
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adminMode, setAdminMode] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  if (user) {
    return <Redirect href="/(tabs)" />;
  }

  async function onSubmit() {
    setError("");
    setLoading(true);
    try {
      await login(phone.trim(), password, remember, adminMode ? email.trim() : undefined);
      router.replace("/(tabs)");
    } catch (err) {
      setError(
        isOfflineError(err)
          ? "Cannot reach the server. Put this phone on the same Wi-Fi as the computer running the API."
          : err instanceof Error
            ? err.message
            : "Could not log in.",
      );
    } finally {
      setLoading(false);
    }
  }

  const form = (
    <View style={[styles.sheet, split && styles.sheetSplit]}>
      <Text style={styles.sheetTitle}>Welcome back</Text>
      <Text style={styles.sheetSub}>Sign in to continue your day on the beat.</Text>

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: adminMode }}
        onPress={() => setAdminMode((value) => !value)}
        style={[styles.toggle, adminMode && styles.toggleOn]}
      >
        <Ionicons name={adminMode ? "checkbox" : "square-outline"} size={22} color={adminMode ? colors.cyan : colors.muted} />
        <View style={styles.toggleCopy}>
          <Text style={styles.toggleTitle}>System admin</Text>
          <Text style={styles.toggleHint}>Needs email + mobile + password</Text>
        </View>
      </Pressable>

      {adminMode ? (
        <Field
          label="Admin email"
          placeholder="you@company.com"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          autoComplete="email"
          autoCapitalize="none"
        />
      ) : null}
      <Field
        label="Mobile number"
        placeholder="10-digit mobile"
        keyboardType="number-pad"
        digitsOnly
        value={phone}
        onChangeText={setPhone}
        autoComplete="tel"
      />
      <PasswordField label="Password" value={password} onChangeText={setPassword} />

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: remember }}
        onPress={() => setRemember((value) => !value)}
        style={styles.toggle}
      >
        <Ionicons name={remember ? "checkbox" : "square-outline"} size={22} color={remember ? colors.cyan : colors.muted} />
        <View style={styles.toggleCopy}>
          <Text style={styles.toggleTitle}>Save on this phone</Text>
          <Text style={styles.toggleHint}>Stay signed in, even offline.</Text>
        </View>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title="Log in" onPress={onSubmit} loading={loading} />
      <Pressable onPress={() => router.push("/forgot-password" as Href)} hitSlop={8}>
        <Text style={styles.help}>Forgot password? Managers can reset by email OTP.</Text>
      </Pressable>
    </View>
  );

  const hero = (
    <View style={[styles.hero, split && styles.heroSplit]}>
      <View style={styles.orbCyan} pointerEvents="none" />
      <View style={styles.orbCoral} pointerEvents="none" />
      <View style={styles.logoShell}>
        <Image
          source={require("@/assets/images/salesorbit-logo.jpg")}
          style={[styles.logo, split && styles.logoSplit]}
          resizeMode="contain"
          accessibilityLabel="SalesOrbit"
          accessibilityIgnoresInvertColors
        />
      </View>
      <Text style={styles.tagline}>Field work that stays in orbit</Text>
      {split ? <Text style={styles.heroNote}>Open on phone for field visits · desk stays on PC</Text> : null}
    </View>
  );

  return (
    <Screen keyboard padded={false}>
      <View style={[styles.frame, split && styles.frameSplit]}>
        {hero}
        <View style={[styles.formCol, split && styles.formColSplit]}>{form}</View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", flexGrow: 1 },
  frameSplit: {
    flexDirection: "row",
    flexGrow: 1,
    alignItems: "stretch",
    minHeight: 640,
  },
  hero: {
    backgroundColor: colors.ink,
    paddingTop: 36,
    paddingBottom: 48,
    paddingHorizontal: 24,
    alignItems: "center",
    overflow: "hidden",
    minHeight: 260,
    justifyContent: "center",
  },
  heroSplit: {
    flex: 1.1,
    minHeight: 640,
    paddingVertical: 48,
  },
  formCol: { width: "100%" },
  formColSplit: {
    flex: 1,
    maxWidth: 520,
    justifyContent: "center",
    backgroundColor: colors.bg,
    paddingVertical: 32,
    paddingHorizontal: 28,
  },
  orbCyan: {
    position: "absolute",
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: "rgba(0, 180, 216, 0.22)",
    top: -40,
    right: -50,
  },
  orbCoral: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: "rgba(255, 107, 74, 0.18)",
    bottom: 10,
    left: -40,
  },
  logoShell: {
    backgroundColor: "#fff",
    borderRadius: radius.xl,
    padding: 14,
    ...shadow,
  },
  logo: { width: 168, height: 168 },
  logoSplit: { width: 220, height: 220 },
  tagline: {
    marginTop: 18,
    color: "rgba(255,255,255,0.82)",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.2,
    textAlign: "center",
  },
  heroNote: {
    marginTop: 10,
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    fontWeight: "500",
    textAlign: "center",
    maxWidth: 280,
  },
  sheet: {
    marginTop: -28,
    marginHorizontal: 16,
    marginBottom: 24,
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow,
  },
  sheetSplit: {
    marginTop: 0,
    marginHorizontal: 0,
    marginBottom: 0,
    maxWidth: 440,
    width: "100%",
    alignSelf: "center",
  },
  sheetTitle: { fontSize: 22, fontWeight: "800", color: colors.text, letterSpacing: -0.3 },
  sheetSub: { ...typo.muted, marginTop: -6, marginBottom: 4 },
  toggle: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  toggleOn: {
    backgroundColor: colors.cyanSoft,
    borderColor: "rgba(0, 180, 216, 0.35)",
  },
  toggleCopy: { flex: 1, gap: 2 },
  toggleTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
  toggleHint: { ...typo.muted },
  error: { color: colors.red, textAlign: "center", fontWeight: "700" },
  help: { ...typo.muted, textAlign: "center", marginTop: 2 },
});
