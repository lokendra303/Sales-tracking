import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow } from "@/lib/theme";

type TabBarProps = {
  state: {
    index: number;
    routes: { key: string; name: string; params?: object }[];
  };
  descriptors: Record<string, { options: { title?: string; href?: string | null; tabBarShowLabel?: boolean } }>;
  navigation: {
    emit: (event: { type: string; target: string; canPreventDefault: boolean }) => { defaultPrevented: boolean };
    navigate: (name: string, params?: object) => void;
  };
};

const icons: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  index: ["home-outline", "home"],
  leads: ["briefcase-outline", "briefcase"],
  visits: ["map-outline", "map"],
  reports: ["bar-chart-outline", "bar-chart"],
  team: ["people-outline", "people"],
  settings: ["settings-outline", "settings"],
  more: ["person-outline", "person"],
};

export function AppTabBar({ state, descriptors, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const labelSize = width < 360 ? 10 : 11;
  const items = state.routes.filter((route) => {
    const options = descriptors[route.key].options;
    if (options.href === null || options.tabBarShowLabel === false) return false;
    return true;
  });

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {items.map((route) => {
        const index = state.routes.indexOf(route);
        const focused = state.index === index;
        const { options } = descriptors[route.key];
        const label = options.title ?? route.name;
        const pair = icons[route.name] ?? ["ellipse-outline", "ellipse"];
        const color = focused ? colors.ink : colors.muted;

        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={label}
            onPress={() => {
              const event = navigation.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params);
              }
            }}
            style={styles.item}
          >
            <View style={[styles.iconWrap, focused && styles.iconWrapOn]}>
              <Ionicons name={focused ? pair[1] : pair[0]} size={20} color={color} />
            </View>
            <Text style={[styles.label, { color, fontSize: labelSize }, focused && styles.labelOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 8,
    minHeight: 66,
    zIndex: 20,
    elevation: 16,
    ...shadow,
  },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minHeight: 48 },
  iconWrap: {
    width: 44,
    height: 30,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrapOn: {
    backgroundColor: colors.cyanSoft,
  },
  label: { fontSize: 11, fontWeight: "600" },
  labelOn: { fontWeight: "800", color: colors.ink },
});
