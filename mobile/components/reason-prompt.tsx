import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Button, Field } from "@/components/ui";
import { colors, radius, shadow, typo } from "@/lib/theme";

export function ReasonPrompt({
  visible,
  title,
  message,
  value,
  onChangeText,
  onCancel,
  onSubmit,
  busy,
}: {
  visible: boolean;
  title: string;
  message: string;
  value: string;
  onChangeText: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  busy?: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={busy ? undefined : onCancel} accessibilityLabel="Close" />
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <Text style={typo.muted}>{message}</Text>
          <Field
            label="Reason"
            value={value}
            onChangeText={onChangeText}
            multiline
            placeholder="Shop closed, owner is out, come back later…"
            autoFocus
          />
          <Button
            title="Save"
            tone="green"
            onPress={onSubmit}
            disabled={busy || value.trim().length === 0}
            loading={busy}
          />
          <Button title="Cancel" tone="outline" onPress={onCancel} disabled={busy} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(6, 32, 56, 0.45)",
  },
  dismiss: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    gap: 12,
    ...shadow,
  },
  title: { ...typo.heading, fontSize: 18 },
});
