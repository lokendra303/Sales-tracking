import { useCallback, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Alert, Image, StyleSheet, Text } from "react-native";
import { LiveCamera } from "@/components/live-camera";
import { ReasonPrompt } from "@/components/reason-prompt";
import { loadLocation, quickFix } from "@/lib/device-location";
import { Button, Card, Field, Screen, ScreenHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { assertNearShop, finishReading } from "@/lib/finish-visit";
import { visitRules } from "@/lib/geo";
import { getLocalVisit, removeLocalVisit, saveLocalVisit, type LocalVisit } from "@/lib/local-visits";
import { useOffline } from "@/lib/offline";
import { keepPhoto } from "@/lib/photos";
import { openNavigate, when } from "@/lib/format";
import { goBack } from "@/lib/nav";
import { colors, typo } from "@/lib/theme";

export default function DraftVisitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const offline = useOffline();
  const { user } = useAuth();
  const rules = visitRules(user);
  const [visit, setVisit] = useState<LocalVisit | null>(null);
  const [notes, setNotes] = useState("");
  const [reasonFor, setReasonFor] = useState<null | "later" | "unavailable">(null);
  const [reason, setReason] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    const row = await getLocalVisit(id);
    setVisit(row);
    if (row) setNotes(row.notes);
    if (row && !offline.jobs.some((job) => job.id === row.checkInJobId || job.id === row.photoJobId || job.id === row.completeJobId)) {
      if (row.outcome) router.replace("/visits");
    }
  }, [id, offline.jobs]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function saveLivePhoto(fileUri: string) {
    if (!visit) return;
    setBusy(true);
    try {
      const keptPromise = keepPhoto(fileUri, `${visit.localId}-${Date.now()}`);
      const pointPromise = (async () => {
        const Location = await loadLocation();
        const permission = Location ? await Location.requestForegroundPermissionsAsync() : { granted: false };
        if (!permission.granted || !Location) return null;
        try {
          return await quickFix(Location, 2500);
        } catch {
          return null;
        }
      })();
      const [kept, point] = await Promise.all([keptPromise, pointPromise]);
      const capturedAt = new Date().toISOString();
      const fields = {
        lat: point?.lat ?? visit.checkinLat,
        lng: point?.lng ?? visit.checkinLng,
        accuracy: point?.accuracy ?? visit.checkinAccuracy,
        capturedAt,
      };
      const job = await offline.enqueue({
        kind: "visit-photo",
        label: `Place photo · ${visit.name}`,
        path: "/visits/{visitId}/photo",
        fileUri: kept,
        body: fields,
        afterId: visit.checkInJobId,
        bindFrom: visit.checkInJobId,
        bind: "visit",
      });
      const next: LocalVisit = {
        ...visit,
        photoUri: kept,
        photoLat: fields.lat,
        photoLng: fields.lng,
        photoAccuracy: fields.accuracy,
        photoCapturedAt: capturedAt,
        photoJobId: job.id,
      };
      await saveLocalVisit(next);
      setVisit(next);
      setCapturing(false);
      void offline.flush();
      Alert.alert("Photo saved on this phone", "It will upload with the GPS when the network is back.");
    } finally {
      setBusy(false);
    }
  }

  function askReason(kind: "later" | "unavailable") {
    if (busy) return;
    setReason(notes);
    setReasonFor(kind);
  }

  async function submitReason() {
    const text = reason.trim();
    if (!text || !reasonFor || !visit) return;
    const kind = reasonFor;
    const next = { ...visit, notes: text };
    await saveLocalVisit(next);
    setVisit(next);
    setNotes(text);
    setReasonFor(null);
    if (kind === "later") await doLater();
    else await complete("UNAVAILABLE", text);
  }

  async function doLater() {
    if (!visit || busy) return;
    setActionError("");
    setBusy(true);
    try {
      const ids = [visit.checkInJobId, visit.photoJobId, visit.completeJobId].filter((id): id is string => Boolean(id));
      await Promise.all([offline.drop(ids), removeLocalVisit(visit.localId)]);
      goBack("/visits");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save Do later.");
    } finally {
      setBusy(false);
    }
  }

  async function complete(outcome: "SUCCESS" | "UNAVAILABLE", reasonNote?: string) {
    if (!visit || busy) return;
    const note = (reasonNote ?? notes).trim();
    if (outcome === "SUCCESS" && !visit.photoUri) {
      setActionError("Shoot the shop now. A successful visit needs a live photo.");
      return;
    }
    setActionError("");
    setBusy(true);
    try {
      let point: { lat?: number; lng?: number; accuracy?: number } = {};
      if (outcome === "SUCCESS") {
        const reading = await finishReading(rules.finish);
        assertNearShop(reading, { lat: visit.placeLat, lng: visit.placeLng }, rules.finish);
        point = reading;
      } else {
        try {
          point = await finishReading();
        } catch {
          point = {};
        }
      }
      const checkedOutAt = new Date().toISOString();
      const afterId = outcome === "SUCCESS" && visit.photoJobId ? visit.photoJobId : visit.checkInJobId;
      const job = await offline.enqueue({
        kind: "visit-complete",
        label: `Complete visit · ${visit.name}`,
        path: "/visits/{visitId}/complete",
        body: { outcome, notes: note || undefined, checkedOutAt, ...point },
        afterId,
        bindFrom: visit.checkInJobId,
        bind: "visit",
      });
      const next: LocalVisit = { ...visit, notes: note, outcome, completeJobId: job.id };
      await saveLocalVisit(next);
      setVisit(next);
      void offline.flush();
      if (outcome !== "SUCCESS") router.replace("/visits");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not complete the visit.");
    } finally {
      setBusy(false);
    }
  }

  if (!visit) {
    return (
      <Screen header={<ScreenHeader title="Visit" back align="center" fallback="/visits" />}>
        <Text style={typo.muted}>This saved visit is already on its way to the server.</Text>
      </Screen>
    );
  }

  if (capturing) {
    return (
      <Screen scroll={false} header={<ScreenHeader title="Shop photo" back align="center" onBack={() => setCapturing(false)} />}>
        {busy ? <ActivityIndicator color={colors.blue} /> : null}
        <LiveCamera onCapture={saveLivePhoto} onCancel={() => setCapturing(false)} />
      </Screen>
    );
  }

  return (
    <Screen keyboard header={<ScreenHeader title="Visit" back align="center" fallback="/visits" />}>
      <Card>
        <Text style={styles.name}>{visit.name}</Text>
        <Text style={typo.muted}>{[visit.address, visit.city].filter(Boolean).join(", ")}</Text>
        <Text style={typo.muted}>Checked in {when(visit.checkedInAt)} · saved on this phone</Text>
        <Text style={visit.verified ? styles.ok : styles.warn}>
          {visit.distanceMeters != null ? `${visit.distanceMeters} m from shop pin` : "GPS saved"}
          {visit.verified ? " · Inside check-in area" : ""}
        </Text>
        <Text style={styles.ok}>{rules.finishLine} Photo and GPS upload when the network is back.</Text>
      </Card>

      <Button
        title="Open shop on map"
        tone="outline"
        onPress={() => openNavigate(visit.placeLat, visit.placeLng, [visit.address, visit.city].filter(Boolean).join(", "))}
      />
      <Button title="Open check-in GPS" tone="outline" onPress={() => openNavigate(visit.checkinLat, visit.checkinLng)} />

      <Card>
        <Text style={styles.cardTitle}>Place photo</Text>
        {visit.photoUri ? (
              <Image source={{ uri: visit.photoUri }} style={styles.photo} />
            ) : (
              <Text style={typo.muted}>Open the live camera at the shop. The picture stays on this phone until it uploads.</Text>
            )}
            {visit.photoCapturedAt ? <Text style={typo.muted}>Taken {when(visit.photoCapturedAt)}</Text> : null}
            {!visit.outcome ? (
              <Button
                title={visit.photoUri ? "Retake with live camera" : "Take live photo"}
                tone="green"
                onPress={() => setCapturing(true)}
                disabled={busy}
              />
            ) : null}
        </Card>

      {!visit.outcome ? (
        <>
          <Field label="Visit note" value={notes} onChangeText={setNotes} multiline placeholder="What happened" />
          {actionError ? <Text style={styles.warn}>{actionError}</Text> : null}
          <Button title="Complete visit" tone="green" onPress={() => complete("SUCCESS")} loading={busy} />
          <Button title="Customer not there" tone="red" onPress={() => { if (!busy) askReason("unavailable"); }} />
          <Button title="Do later" tone="outline" onPress={() => { if (!busy) askReason("later"); }} />
          <ReasonPrompt
            visible={reasonFor != null}
            title={reasonFor === "later" ? "Do later" : "Customer not there"}
            message="Add a reason. It is saved with this visit."
            value={reason}
            onChangeText={setReason}
            onCancel={() => setReasonFor(null)}
            onSubmit={submitReason}
            busy={busy}
          />
          <Text style={styles.hint}>
            {rules.startLine} {rules.finishLine} Do later clears this visit so you can work on other leads.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.ok}>Waiting to sync.</Text>
          {visit.outcome === "SUCCESS" ? (
            <>
              <Button
                title="Record sale"
                tone="green"
                onPress={() =>
                  router.push({
                    pathname: "/sale/new",
                    params: {
                      name: visit.name,
                      localId: visit.localId,
                      checkInJobId: visit.checkInJobId,
                      completeJobId: visit.completeJobId,
                    },
                  })
                }
              />
              <Button title="No sale, back to today’s beat" tone="outline" onPress={() => router.replace("/visits")} />
              <Text style={styles.hint}>A sale is optional. Skip it when this visit had no order.</Text>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 22, fontWeight: "800", color: colors.text },
  cardTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  ok: { color: colors.green, fontWeight: "800" },
  warn: { color: "#92400E", fontWeight: "800" },
  photo: { width: "100%", height: 220, borderRadius: 14, backgroundColor: colors.line },
  hint: { ...typo.muted, textAlign: "center" },
});
