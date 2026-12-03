import { Platform, useWindowDimensions } from "react-native";

export function useLayout() {
  const { width, height } = useWindowDimensions();
  const compact = width < 360;
  const short = height < 700;
  const wide = width >= 720;
  const desktop = Platform.OS === "web" && width >= 900;
  const tablet = Platform.OS === "web" && width >= 768 && width < 900;
  /** Main column width: phone on web desktop, fuller on real devices. */
  const contentMax = desktop ? 560 : wide ? 640 : 560;
  const pagePad = compact ? 14 : desktop ? 22 : 20;
  const shellMax = desktop ? 480 : tablet ? 440 : undefined;
  return { width, height, compact, short, wide, desktop, tablet, contentMax, pagePad, shellMax };
}
