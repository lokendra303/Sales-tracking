import { type ReactNode } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSegments } from "expo-router";
import { colors, radius, shadow } from "@/lib/theme";

/**
 * On PC/web, center the app in a phone-sized stage so screens don’t stretch edge-to-edge.
 * Login / forgot-password stay full-bleed so they can use a split desktop layout.
 */
export function DesktopShell({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const segments = useSegments();
  const authScreen = segments[0] === "login" || segments[0] === "forgot-password";

  if (Platform.OS !== "web" || width < 768 || authScreen) {
    return <>{children}</>;
  }

  const stageWidth = Math.min(width >= 1200 ? 480 : 440, width - 48);

  return (
    <View style={[styles.outer, { minHeight: height }]}>
      <View style={styles.glowCyan} pointerEvents="none" />
      <View style={styles.glowCoral} pointerEvents="none" />
      <View style={[styles.stage, { width: stageWidth, maxHeight: height - 32 }, shadow]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: "#071A2E",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    overflow: "hidden",
  },
  glowCyan: {
    position: "absolute",
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: "rgba(0, 180, 216, 0.16)",
    top: "12%",
    right: "8%",
  },
  glowCoral: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: "rgba(255, 107, 74, 0.12)",
    bottom: "8%",
    left: "6%",
  },
  stage: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: radius.xl,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
});
