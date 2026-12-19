import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { Alert, Image, Platform, Pressable, StyleSheet, Text } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Button, Field, PasswordField, Screen, ScreenHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api, apiUpload, loadPendingProfilePhoto, loadProfilePhoto, type ApiUser } from "@/lib/api";
import { compressPhoto } from "@/lib/photos";
import { isOffice } from "@/lib/roles";
import { colors, typo } from "@/lib/theme";

function savedProfile(source?: {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  designation?: string | null;
  city?: string | null;
  address?: string | null;
} | null) {
  return {
    name: source?.name ?? "",
    phone: source?.phone ?? "",
    email: source?.email ?? "",
    designation: source?.designation ?? "",
    city: source?.city ?? "",
    address: source?.address ?? "",
  };
}

export default function EditProfileScreen() {
  const { user, accessToken, refreshUser } = useAuth();
  const office = isOffice(user?.roles);
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [designation, setDesignation] = useState(user?.designation ?? "");
  const [city, setCity] = useState(user?.city ?? "");
  const [address, setAddress] = useState(user?.address ?? "");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoChanged, setPhotoChanged] = useState(false);
  const [baseline, setBaseline] = useState(savedProfile(user));
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeOk, setNoticeOk] = useState(false);
  const loaded = useRef(false);
  const passwordTouched = useRef(false);

  function showNotice(text: string, ok = false) {
    setNotice(text);
    setNoticeOk(ok);
    if (Platform.OS !== "web") Alert.alert(ok ? "Sent" : "Update profile", text);
  }

  useEffect(() => {
    const clearSaved = () => {
      if (passwordTouched.current) return;
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    };
    clearSaved();
    const timers = [80, 300, 900].map((ms) => setTimeout(clearSaved, ms));
    return () => timers.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!office) return;
    setName(user?.name ?? "");
    setPhone(user?.phone ?? "");
    setEmail(user?.email ?? "");
    setDesignation(user?.designation ?? "");
    setCity(user?.city ?? "");
    setAddress(user?.address ?? "");
  }, [office, user]);

  useEffect(() => {
    if (!accessToken || office || loaded.current) return;
    loaded.current = true;
    const show = (saved: ReturnType<typeof savedProfile>) => {
      setBaseline(saved);
      setName(saved.name);
      setPhone(saved.phone);
      setEmail(saved.email);
      setDesignation(saved.designation);
      setCity(saved.city);
      setAddress(saved.address);
      setReady(true);
    };
    api<{
      name: string;
      phone: string;
      email: string | null;
      designation: string | null;
      city: string | null;
      address: string | null;
      hasPhoto: boolean;
    } | null>("/auth/profile-request", { token: accessToken })
      .then(async (pending) => {
        show(savedProfile(pending ?? user));
        if (pending?.hasPhoto) setPhotoUri(await loadPendingProfilePhoto(accessToken, true));
        else if (user?.hasPhoto) setPhotoUri(await loadProfilePhoto(accessToken, user.updatedAt));
      })
      .catch(() => show(savedProfile(user)));
  }, [accessToken, office, user]);

  async function pickPhoto() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photos", "Allow photo access to choose a profile picture.");
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setPhotoUri(await compressPhoto(picked.assets[0].uri));
    setPhotoChanged(true);
  }

  const profileChanged =
    photoChanged ||
    name.trim() !== baseline.name.trim() ||
    phone.trim() !== baseline.phone.trim() ||
    email.trim() !== baseline.email.trim() ||
    designation.trim() !== baseline.designation.trim() ||
    city.trim() !== baseline.city.trim() ||
    address.trim() !== baseline.address.trim();
  const passwordStarted = Boolean(oldPassword || newPassword || confirmPassword);
  const passwordReady =
    oldPassword.length > 0 &&
    newPassword.length >= 6 &&
    newPassword === confirmPassword &&
    oldPassword !== newPassword;
  const canSend = ready && (profileChanged || passwordReady) && (!passwordStarted || passwordReady);

  useEffect(() => {
    if (canSend && noticeOk) {
      setNotice("");
      setNoticeOk(false);
    }
  }, [canSend, noticeOk]);

  async function sendForApproval() {
    if (!canSend) return;
    if (!accessToken) {
      showNotice("Please log in again.");
      return;
    }
    if (name.trim().length < 2) {
      showNotice("Enter your name.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      if (passwordReady) {
        try {
          await api("/auth/check-password", {
            method: "POST",
            token: accessToken,
            body: JSON.stringify({ password: oldPassword }),
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "";
          showNotice(/current password not matched/i.test(message) ? "Current password not matched" : message || "Could not check the current password.");
          return;
        }
      }
      const fields = {
        name: name.trim(),
        phone,
        email,
        designation,
        city,
        address,
        ...(passwordReady ? { oldPassword, newPassword, confirmPassword } : {}),
      };
      if (photoChanged && photoUri) {
        await apiUpload("/auth/profile-request", { token: accessToken, fileUri: photoUri, fields });
      } else {
        await api("/auth/profile-request", { method: "POST", token: accessToken, body: JSON.stringify(fields) });
      }
      setBaseline(savedProfile({ name, phone, email, designation, city, address }));
      setPhotoChanged(false);
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showNotice("Approval sent successfully. Your manager needs to approve this before the profile changes.", true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      showNotice(/current password not matched/i.test(message) ? "Current password not matched" : message || "Could not send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!office) {
    return (
      <Screen keyboard header={<ScreenHeader title="Update profile" back align="center" fallback="/more" />}>
        <Text style={typo.muted}>
          Name, phone, photo, and password are sent to your manager. Nothing changes until they approve it.
        </Text>
        <Pressable onPress={pickPhoto} style={styles.photoPick} accessibilityRole="button" accessibilityLabel="Set profile photo">
          {photoUri ? <Image source={{ uri: photoUri }} style={styles.photo} /> : <Text style={styles.photoLetter}>{(name || "?").slice(0, 1)}</Text>}
          <Text style={styles.photoHint}>Set profile photo</Text>
        </Pressable>
        <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Mobile" value={phone} onChangeText={setPhone} keyboardType="number-pad" digitsOnly />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <Field label="Designation" value={designation} onChangeText={setDesignation} autoCapitalize="words" />
        <Field label="City" value={city} onChangeText={setCity} autoCapitalize="words" />
        <Field label="Address" value={address} onChangeText={setAddress} multiline />
        <Text style={styles.section}>Change password</Text>
        <PasswordField label="Current password" value={oldPassword} onChangeText={(value) => { passwordTouched.current = true; setOldPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
        <PasswordField label="New password" value={newPassword} onChangeText={(value) => { passwordTouched.current = true; setNewPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
        <PasswordField label="Confirm new password" value={confirmPassword} onChangeText={(value) => { passwordTouched.current = true; setConfirmPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
        {confirmPassword ? (
          <Text style={newPassword === confirmPassword ? styles.matchOk : styles.matchBad}>
            {newPassword === confirmPassword ? "Password matched" : "Password not matched"}
          </Text>
        ) : null}
        {newPassword && newPassword.length < 6 ? (
          <Text style={styles.matchBad}>New password must be at least 6 characters.</Text>
        ) : null}
        {oldPassword && newPassword && oldPassword === newPassword ? (
          <Text style={styles.matchBad}>New password must be different from the current password.</Text>
        ) : null}
        {notice ? <Text style={noticeOk ? styles.matchOk : styles.matchBad}>{notice}</Text> : null}
        <Button title="Update and send approval" tone="green" onPress={sendForApproval} loading={busy} disabled={!canSend} />
      </Screen>
    );
  }

  async function saveProfile() {
    if (!accessToken) return;
    setBusy(true);
    try {
      await api<ApiUser>("/auth/me", {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({
          name,
          phone,
          email: email || undefined,
          designation: designation || undefined,
          city: city || undefined,
          address: address || null,
        }),
      });
      await refreshUser();
      Alert.alert("Saved", "Use the updated mobile number the next time you log in.");
      router.back();
    } catch (err) {
      Alert.alert("Could not save", err instanceof Error ? err.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function savePassword() {
    if (!accessToken) return;
    if (newPassword !== confirmPassword) {
      Alert.alert("Password", "New password and confirm password do not match.");
      return;
    }
    setBusy(true);
    try {
      await api("/auth/change-password", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ oldPassword, newPassword, confirmPassword }),
      });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      Alert.alert("Password updated", "Log in with the new password next time.");
    } catch (err) {
      Alert.alert("Could not update password", err instanceof Error ? err.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen keyboard header={<ScreenHeader title="Edit profile" back align="center" fallback="/more" />}>
      <Text style={typo.muted}>
        Login is not fixed in the app. It uses the mobile number and password saved in the database. Change them here anytime.
      </Text>
      <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Mobile (login)" value={phone} onChangeText={setPhone} keyboardType="number-pad" digitsOnly />
      <Field label="Email (password reset)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Designation" value={designation} onChangeText={setDesignation} autoCapitalize="words" />
      <Field label="City" value={city} onChangeText={setCity} autoCapitalize="words" />
      <Field label="Address" value={address} onChangeText={setAddress} multiline />
      <Button title="Save profile" tone="green" onPress={saveProfile} loading={busy} />

      <Text style={styles.section}>Change password</Text>
      <PasswordField label="Current password" value={oldPassword} onChangeText={(value) => { passwordTouched.current = true; setOldPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
      <PasswordField label="New password" value={newPassword} onChangeText={(value) => { passwordTouched.current = true; setNewPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
      <PasswordField label="Confirm new password" value={confirmPassword} onChangeText={(value) => { passwordTouched.current = true; setConfirmPassword(value); }} autoFill={false} onFocus={() => { passwordTouched.current = true; }} />
      {confirmPassword ? (
        <Text style={newPassword === confirmPassword ? styles.matchOk : styles.matchBad}>
          {newPassword === confirmPassword ? "Password matched" : "Password not matched"}
        </Text>
      ) : null}
      <Button title="Update password" onPress={savePassword} loading={busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { fontWeight: "500", color: colors.text, fontSize: 16, marginTop: 12 },
  matchOk: { color: colors.green, fontSize: 13, fontWeight: "500" },
  matchBad: { color: colors.red, fontSize: 13, fontWeight: "500" },
  photoPick: { alignItems: "center", gap: 8, paddingVertical: 8 },
  photo: { width: 88, height: 88, borderRadius: 44 },
  photoLetter: {
    width: 88,
    height: 88,
    borderRadius: 44,
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: 88,
    backgroundColor: colors.blue,
    color: "#fff",
    fontSize: 32,
    fontWeight: "500",
    overflow: "hidden",
  },
  photoHint: { color: colors.blue, fontWeight: "500" },
});
