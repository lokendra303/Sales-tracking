import { Platform, StyleSheet } from "react-native";

/** SalesOrbit brand — navy pin, cyan orbit, coral growth. */
export const colors = {
  bg: "#EEF4F8",
  card: "#FFFFFF",
  text: "#0B2A4A",
  muted: "#5B6B7C",
  line: "#D7E3EE",
  blue: "#0B2A4A",
  blueSoft: "#E6F7FC",
  cyan: "#00B4D8",
  cyanSoft: "#E0F7FC",
  green: "#0F9F6E",
  greenSoft: "#E8F8F1",
  red: "#E11D48",
  redSoft: "#FFF1F2",
  amber: "#E85D04",
  amberSoft: "#FFF4ED",
  chip: "#E6F7FC",
  ink: "#062038",
  coral: "#FF6B4A",
};

export const space = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 20,
  xl: 28,
};

export const radius = {
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
};

export const typo = {
  title: { fontSize: 26, fontWeight: "800" as const, color: colors.text, letterSpacing: -0.4 },
  heading: { fontSize: 17, fontWeight: "800" as const, color: colors.text, letterSpacing: -0.2 },
  body: { fontSize: 15, fontWeight: "500" as const, color: colors.text, lineHeight: 22, letterSpacing: 0.1 },
  muted: { fontSize: 13, fontWeight: "500" as const, color: colors.muted, lineHeight: 20, letterSpacing: 0.1 },
  label: { fontSize: 13, fontWeight: "700" as const, color: colors.muted, letterSpacing: 0.15 },
};

export const shadow = Platform.select({
  ios: {
    shadowColor: "#0B2A4A",
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  android: { elevation: 3 },
  default: { boxShadow: "0 12px 32px rgba(11, 42, 74, 0.1)" },
}) as object;

export const hairline = StyleSheet.hairlineWidth;
