import { useCallback, useEffect, useRef, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams, type Href } from "expo-router";
import { ActivityIndicator, Alert, Image, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ExecPicker, useExecutives } from "@/components/exec-filter";
import { leadStage, stageColors } from "@/lib/lead-stage";
import { ActionRow, Badge, Button, Card, Chip, EmptyState, Field, Screen, ScreenHeader } from "@/components/ui";
import { mobileDigits } from "@/lib/phone";
import { useAuth } from "@/lib/auth";
import { api, type Lead, type PermanentBeat } from "@/lib/api";
import { bestFix, loadLocation } from "@/lib/device-location";
import { useReminders } from "@/lib/reminders-context";
import { leadIsOpen, leadStateLabel, money, openCall, openMapPin, openNavigate, openWhatsApp, tempColor, when } from "@/lib/format";
import { looksLikeMapsLink, parseMapsLink } from "@/lib/maps-link";
import { visitRules } from "@/lib/geo";
import { isOffice, isSales } from "@/lib/roles";
import { colors, typo } from "@/lib/theme";

export default function LeadDetailScreen() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const editLocation = (Array.isArray(edit) ? edit[0] : edit) === "location";
  const openedLocation = useRef(false);
  const { accessToken, user } = useAuth();
  const rules = visitRules(user);
  const reminders = useReminders();
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const office = isOffice(user?.roles);
  const sales = isSales(user?.roles);
  const { people } = useExecutives();
  const [assigning, setAssigning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState("");
  const [mapsLink, setMapsLink] = useState("");
  const [city, setCity] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [matches, setMatches] = useState<{ lat: number; lng: number; label: string }[]>([]);
  const [locating, setLocating] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [beats, setBeats] = useState<PermanentBeat[]>([]);
  const [beatId, setBeatId] = useState<number | null>(null);
  const [savingDetails, setSavingDetails] = useState(false);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    contactPerson: "",
    businessType: "",
    productInterest: "",
    potential: "",
    temperature: "WARM",
    notes: "",
  });

  const load = useCallback(async () => {
    if (!accessToken || !id) return;
    setLoading(true);
    setMissing(false);
    try {
      const next = await api<Lead>(`/leads/${id}`, { token: accessToken });
      setLead(next);
      setForm({
        name: next.name,
        phone: next.phone,
        contactPerson: next.contactPerson ?? "",
        businessType: next.businessType ?? "",
        productInterest: next.productInterest ?? "",
        potential: next.potential != null ? String(next.potential) : "",
        temperature: next.temperature ?? "WARM",
        notes: next.notes ?? "",
      });
      setAddress(next.address ?? "");
      setMapsLink(next.mapsLink ?? "");
      setCity(next.city ?? "");
      setPin(next.latitude != null && next.longitude != null ? { lat: next.latitude, lng: next.longitude } : null);
      setBeatId(next.beats?.[0]?.id ?? null);
      if (editLocation && !openedLocation.current) {
        openedLocation.current = true;
        setEditing(true);
      }
    } catch {
      setLead(null);
      setMissing(true);
    } finally {
      setLoading(false);
    }
  }, [accessToken, id, editLocation]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (!accessToken || !office) return;
    api<PermanentBeat[]>("/beats", { token: accessToken })
      .then(setBeats)
      .catch(() => undefined);
  }, [accessToken, office]);

  async function decide(decision: "APPROVED" | "REJECTED") {
    if (!accessToken || !id) return;
    try {
      await api(`/leads/${id}/approval`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ decision }),
      });
      Alert.alert(decision === "APPROVED" ? "Approved" : "Rejected", decision === "APPROVED" ? "The executive can visit this lead now." : "The salesperson will see that this lead was rejected.");
      load();
    } catch (err) {
      Alert.alert("Could not update", err instanceof Error ? err.message : "Try again.");
    }
  }

  async function convert() {
    if (!accessToken || !id) return;
    try {
      await api(`/leads/${id}/convert`, { method: "POST", token: accessToken });
      Alert.alert("Converted", "This lead is now a customer.");
      load();
    } catch (err) {
      Alert.alert("Could not convert", err instanceof Error ? err.message : "Try again.");
    }
  }

  async function assignTo(userId: number | null) {
    if (!accessToken || !id) return;
    if (userId === lead?.assigneeId) return;
    setAssigning(true);
    try {
      const data = await api<{ beatNotice?: string }>(`/leads/${id}/assign`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ userId }),
      });
      await load();
      if (data.beatNotice) Alert.alert("Beat updated", data.beatNotice);
    } catch (err) {
      Alert.alert("Could not assign", err instanceof Error ? err.message : "Try again.");
    } finally {
      setAssigning(false);
    }
  }

  async function saveDetails() {
    if (!accessToken || !id) return;
    if (form.name.trim().length < 2) {
      Alert.alert("Name needed", "Enter the business name.");
      return;
    }
    if (form.phone.length !== 10) {
      Alert.alert("Phone needed", "Enter a 10-digit mobile number.");
      return;
    }
    setSavingDetails(true);
    try {
      await api(`/leads/${id}`, {
        method: "PUT",
        token: accessToken,
        body: JSON.stringify({
          name: form.name.trim(),
          phone: form.phone,
          contactPerson: form.contactPerson.trim(),
          businessType: form.businessType.trim(),
          productInterest: form.productInterest.trim() || null,
          potential: form.potential ? Number(form.potential) : null,
          temperature: form.temperature,
          notes: form.notes.trim(),
          address: address.trim(),
          mapsLink: mapsLink.trim(),
          city: city.trim(),
          ...(pin
            ? { latitude: pin.lat, longitude: pin.lng }
            : lead?.latitude != null && lead?.longitude != null
              ? { latitude: lead.latitude, longitude: lead.longitude }
              : {}),
        }),
      });
      const currentBeat = lead?.beats?.[0];
      if ((currentBeat?.id ?? null) !== beatId) {
        if (beatId) {
          await api(`/beats/${beatId}/members`, {
            method: "POST",
            token: accessToken,
            body: JSON.stringify({ leadId: Number(id) }),
          });
        }
        if (currentBeat?.memberId) {
          await api(`/beats/members/${currentBeat.memberId}`, { method: "DELETE", token: accessToken });
        }
      }
      setEditingDetails(false);
      await load();
      Alert.alert("Saved", "Lead details updated.");
    } catch (err) {
      Alert.alert("Could not save", err instanceof Error ? err.message : "Try again.");
    } finally {
      setSavingDetails(false);
    }
  }

  async function findAddress(override?: string, quiet = false) {
    if (!accessToken) return;
    const typed = [address, city].filter(Boolean).join(", ").trim();
    const query = (override ?? (typed || mapsLink)).trim();
    if (query.length < 3) {
      if (!quiet) Alert.alert("Address needed", "Type the shop address, or paste a Google Maps link.");
      return;
    }
    const local = parseMapsLink(query);
    if (local) {
      setPin({ lat: local.lat, lng: local.lng });
      setMatches([{ lat: local.lat, lng: local.lng, label: local.label }]);
      if (!quiet) Alert.alert("Pin set", "From the map link. Tap Save location to keep it.");
      return;
    }
    setLocating(true);
    try {
      const hits = await api<{ lat: number; lng: number; label: string }[]>(`/geo?q=${encodeURIComponent(query)}`, {
        token: accessToken,
      });
      setMatches(hits);
      if (!hits.length) {
        if (!quiet) {
          Alert.alert(
            "No match",
            looksLikeMapsLink(query)
              ? "Could not read that Google Maps link. Paste the full link from the browser, or use GPS at the shop."
              : "Stand at the shop and tap Use my GPS here.",
          );
        }
      } else {
        setPin({ lat: hits[0]!.lat, lng: hits[0]!.lng });
        if (!quiet && looksLikeMapsLink(query)) {
          Alert.alert("Pin set", "From the map link. Tap Save location to keep it.");
        }
      }
    } catch (err) {
      if (!quiet) Alert.alert("Could not search", err instanceof Error ? err.message : "Try again.");
    } finally {
      setLocating(false);
    }
  }

  async function pinHere() {
    setLocating(true);
    try {
      const Location = await loadLocation();
      const permission = Location ? await Location.requestForegroundPermissionsAsync() : { granted: false };
      if (!Location || !permission.granted) {
        Alert.alert("Location needed", "Allow location to pin the shop from where you stand.");
        return;
      }
      const fix = await bestFix(Location);
      setPin({ lat: fix.lat, lng: fix.lng });
      setMatches([]);
      if ((fix.accuracy ?? 0) > 50) {
        Alert.alert("Weak GPS", `This pin may be off by about ${Math.round(fix.accuracy!)} m. Step outside and try again.`);
      }
    } catch (err) {
      Alert.alert("Could not read GPS", err instanceof Error ? err.message : "Try again.");
    } finally {
      setLocating(false);
    }
  }

  async function saveLocation() {
    if (!accessToken || !id) return;
    if (!pin && !address.trim() && !mapsLink.trim()) {
      Alert.alert("Add a place", "Enter the street address or a Google Maps link.");
      return;
    }
    setLocating(true);
    try {
      await api(`/leads/${id}`, {
        method: "PUT",
        token: accessToken,
        body: JSON.stringify({
          address: address.trim(),
          mapsLink: mapsLink.trim(),
          city: city.trim(),
          // Always keep an existing map pin unless the user set a new GPS pin.
          ...(pin
            ? { latitude: pin.lat, longitude: pin.lng }
            : lead?.latitude != null && lead?.longitude != null
              ? { latitude: lead.latitude, longitude: lead.longitude }
              : {}),
        }),
      });
      setEditing(false);
      setMatches([]);
      await load();
      Alert.alert("Saved", "Address and Google Maps link are updated.");
    } catch (err) {
      Alert.alert("Could not save", err instanceof Error ? err.message : "Try again.");
    } finally {
      setLocating(false);
    }
  }

  async function markLost() {
    if (!accessToken || !id) return;
    await api(`/leads/${id}`, {
      method: "PUT",
      token: accessToken,
      body: JSON.stringify({ status: "LOST" }),
    });
    load();
  }

  if (loading) {
    return (
      <Screen header={<ScreenHeader title="Lead" back align="center" fallback="/leads" />}>
        <ActivityIndicator color={colors.blue} />
      </Screen>
    );
  }

  if (!lead) {
    return (
      <Screen header={<ScreenHeader title="Lead" back align="center" fallback="/leads" />}>
        <EmptyState
          icon="location-outline"
          text={
            missing
              ? "This shop could not be opened. It may no longer be assigned to you."
              : "This shop could not be opened."
          }
        />
      </Screen>
    );
  }

  const temp = tempColor(lead.temperature);
  const stage = leadStage(lead);
  const stageTone = stageColors[stage.tone];

  return (
    <Screen header={<ScreenHeader title="Lead" back align="center" fallback="/leads" />}>
      <Card style={styles.hero}>
        <View style={styles.chipRow}>
          <View style={[styles.stage, { backgroundColor: stageTone.bg }]}>
            <Ionicons name={stage.icon} size={16} color={stageTone.fg} />
            <Text style={[styles.stageText, { color: stageTone.fg }]}>{stage.label}</Text>
          </View>
          <Badge label={temp.label} tone={lead.temperature === "HOT" ? "red" : lead.temperature === "COLD" ? "blue" : "amber"} />
          {lead.customerId ? <Badge label="Customer" tone="green" /> : null}
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {lead.name}
        </Text>
        <View style={styles.facts}>
          <Fact label="Phone" value={lead.phone || "No phone"} />
          <Fact label="Contact" value={lead.contactPerson || "No contact"} />
          <Fact
            label="Beat"
            value={
              (lead.beats ?? []).length
                ? (lead.beats ?? []).map((b) => `${b.name}${b.hq ? ` · ${b.hq}` : ""}`).join(" · ")
                : "No beat"
            }
          />
          <Fact label="Assigned" value={lead.assigneeName || "Unassigned"} />
        </View>
        <Text style={styles.address} numberOfLines={2}>
          {[lead.address, lead.city].filter(Boolean).join(", ") || "No address"}
          {lead.latitude != null && lead.longitude != null ? " · Pin saved" : ""}
        </Text>
        {lead.mapsLink ? (
          <Pressable onPress={() => Linking.openURL(lead.mapsLink!).catch(() => undefined)}>
            <Text style={styles.link}>Google Maps link</Text>
          </Pressable>
        ) : null}
        <Text style={styles.meta} numberOfLines={2}>
          {money(lead.potential)} · {leadStateLabel(lead)}
          {lead.createdByName ? ` · Added by ${lead.createdByName}` : ""}
        </Text>
        {lead.approvalStatus === "PENDING" ? (
          <Text style={typo.body}>
            {office ? "Approve this lead before the executive can visit it." : "Your manager still needs to approve this lead."}
          </Text>
        ) : null}
        {lead.approvalStatus === "REJECTED" ? (
          <Text style={typo.body}>{lead.rejectionNote || "Your manager rejected this lead."}</Text>
        ) : null}
        {lead.notes ? <Text style={typo.body}>{lead.notes}</Text> : null}
      </Card>

      {office && lead.approvalStatus === "PENDING" ? (
        <ActionRow>
          <Button title="Approve" tone="green" flex onPress={() => decide("APPROVED")} />
          <Button
            title="Reject"
            tone="red"
            flex
            onPress={() =>
              Alert.alert("Reject this lead?", "The salesperson will see that you rejected it.", [
                { text: "Cancel", style: "cancel" },
                { text: "Reject", style: "destructive", onPress: () => decide("REJECTED") },
              ])
            }
          />
        </ActionRow>
      ) : null}

      <ActionRow>
        <Button
          title="Call"
          flex
          onPress={() => {
            openCall(lead.phone);
            if (leadIsOpen(lead)) {
              api(`/leads/${lead.id}/contacted`, { method: "POST", token: accessToken }).catch(() => undefined);
            }
          }}
        />
        <Button title="WhatsApp" tone="green" flex onPress={() => openWhatsApp(lead.phone)} />
      </ActionRow>
      {lead.latitude != null && lead.longitude != null ? (
        <Pressable
          onPress={() => openNavigate(lead.latitude, lead.longitude, [lead.address, lead.city].filter(Boolean).join(", "))}
        >
          <Image
            source={{
              uri: `https://staticmap.openstreetmap.de/staticmap.php?center=${lead.latitude},${lead.longitude}&zoom=16&size=560x240&markers=${lead.latitude},${lead.longitude},red-pushpin`,
            }}
            style={styles.mapPreview}
            accessibilityLabel="Shop location map"
          />
        </Pressable>
      ) : null}
      {lead.latitude != null || lead.address || lead.city || lead.mapsLink ? (
        <Button
          title="Follow map to shop"
          tone="green"
          onPress={() => {
            if (lead.latitude == null && lead.mapsLink) {
              Linking.openURL(lead.mapsLink).catch(() => undefined);
              return;
            }
            openNavigate(lead.latitude, lead.longitude, [lead.address, lead.city].filter(Boolean).join(", "));
          }}
        />
      ) : null}
      {sales && lead.lastVisit?.status === "IN_PROGRESS" && lead.lastVisit.id ? (
        <Button title="Continue" tone="green" onPress={() => router.push(`/visit/${lead.lastVisit!.id}`)} />
      ) : null}
      {office && lead.approvalStatus === "APPROVED" && lead.status !== "LOST" ? (
        <Button
          title="Add to a beat (multi-lead target)"
          tone="outline"
          onPress={() => router.push("/beats" as Href)}
        />
      ) : null}

      {office ? (
        <Card>
          <Text style={styles.section}>Lead details</Text>
          {editingDetails ? (
            <>
              <Field label="Business name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
              <Field
                label="Phone"
                value={form.phone}
                onChangeText={(phone) => setForm({ ...form, phone: mobileDigits(phone) })}
                keyboardType="number-pad"
                maxLength={10}
              />
              <Field
                label="Contact person"
                value={form.contactPerson}
                onChangeText={(contactPerson) => setForm({ ...form, contactPerson })}
              />
              <Field
                label="Business type"
                value={form.businessType}
                onChangeText={(businessType) => setForm({ ...form, businessType })}
                placeholder="Retail, distributor…"
              />
              <Field
                label="Product / service interest"
                value={form.productInterest}
                onChangeText={(productInterest) => setForm({ ...form, productInterest })}
                placeholder="What they may buy"
              />
              <Field label="Address" value={address} onChangeText={setAddress} placeholder="Street, area, landmark" />
              <Field
                label="Google Maps link"
                value={mapsLink}
                onChangeText={(text) => {
                  setMapsLink(text);
                  if (looksLikeMapsLink(text.trim())) void findAddress(text.trim(), true);
                }}
                placeholder="https://maps.app.goo.gl/…"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Field label="City" value={city} onChangeText={setCity} placeholder="City" />
              <Text style={typo.muted}>{pin ? `Pin ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : "No pin yet."}</Text>
              <ActionRow>
                <Button title="Find on map" tone="outline" flex onPress={() => findAddress()} disabled={locating} />
                <Button title="Use my GPS" tone="outline" flex onPress={pinHere} disabled={locating} />
              </ActionRow>
              {office ? (
                <View style={styles.field}>
                  <Text style={styles.label}>Beat</Text>
                  <Text style={typo.muted}>Every beat is listed. The shop stays with that beat’s salesperson.</Text>
                  {beats.map((beat) => {
                    const on = beat.id === beatId;
                    const label = `${beat.name} · ${beat.territory?.trim() || "No HQ"} · ${beat.assigneeName || "No salesperson yet"}`;
                    return (
                      <Pressable key={beat.id} onPress={() => setBeatId(on ? null : beat.id)}>
                        <Text style={on ? styles.picked : styles.option}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              <Field
                label="Potential (₹)"
                value={form.potential}
                onChangeText={(potential) => setForm({ ...form, potential: potential.replace(/[^\d.]/g, "") })}
                keyboardType="decimal-pad"
              />
              <Text style={typo.muted}>How soon they may buy. Hot: visit soon. Warm: follow up. Cold: not ready yet.</Text>
              <View style={styles.chips}>
                {(["HOT", "WARM", "COLD"] as const).map((temp) => (
                  <Chip key={temp} label={tempColor(temp).label} on={form.temperature === temp} onPress={() => setForm({ ...form, temperature: temp })} />
                ))}
              </View>
              <Field label="Notes" value={form.notes} onChangeText={(notes) => setForm({ ...form, notes })} multiline />
              <ActionRow>
                <Button title="Save details" tone="green" flex onPress={saveDetails} disabled={savingDetails} />
                <Button title="Cancel" tone="ghost" flex onPress={() => { setEditingDetails(false); load(); }} />
              </ActionRow>
            </>
          ) : (
            <Button title="Edit lead" tone="outline" onPress={() => setEditingDetails(true)} />
          )}
        </Card>
      ) : null}

      {(office || sales) && !editingDetails ? (
        <Card>
          <Text style={styles.section}>Shop location</Text>
          <Text style={typo.muted}>
            {office
              ? lead.latitude != null
                ? `Executives finish the visit within ${rules.finish} m of this pin.`
                : "No pin yet. Executives cannot finish a visit until you set it."
              : "Update the street address and the Google Maps link. A map link moves the shop pin."}
          </Text>
          {editing ? (
            <>
              <Field
                label="Address"
                value={address}
                onChangeText={setAddress}
                placeholder="Street, area, landmark"
              />
              <Field
                label="Google Maps link"
                value={mapsLink}
                onChangeText={(text) => {
                  setMapsLink(text);
                  if (looksLikeMapsLink(text.trim())) void findAddress(text.trim(), true);
                }}
                placeholder="https://maps.app.goo.gl/…"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Field label="City" value={city} onChangeText={setCity} placeholder="City" />
              <Text style={typo.muted}>
                Address and the Google Maps link are saved separately. Pasting a link moves the pin. “Use my GPS” is only
                your live location.
              </Text>
              <ActionRow>
                <Button title="Find on map" tone="outline" flex onPress={() => findAddress()} disabled={locating} />
                <Button title="Use my GPS here" tone="outline" flex onPress={pinHere} disabled={locating} />
              </ActionRow>
              {matches.length > 1
                ? matches.map((hit) => (
                    <Pressable key={`${hit.lat},${hit.lng}`} onPress={() => setPin({ lat: hit.lat, lng: hit.lng })}>
                      <Text style={pin?.lat === hit.lat && pin?.lng === hit.lng ? styles.picked : styles.option}>{hit.label}</Text>
                    </Pressable>
                  ))
                : null}
              {locating ? <ActivityIndicator color={colors.blue} /> : null}
              <Text style={typo.muted}>{pin ? `Pin ${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}` : "No pin chosen yet."}</Text>
              {pin ? (
                <Button title="Check pin on map" tone="ghost" onPress={() => openMapPin(pin.lat, pin.lng)} />
              ) : null}
              <ActionRow>
                <Button
                  title="Save location"
                  tone="green"
                  flex
                  onPress={saveLocation}
                  disabled={locating || (!pin && !address.trim() && !mapsLink.trim())}
                />
                <Button title="Cancel" tone="ghost" flex onPress={() => { setEditing(false); load(); }} />
              </ActionRow>
            </>
          ) : (
            <Button
              title={sales && !office ? "Update address and map link" : lead.latitude != null ? "Correct location" : "Set location"}
              tone="outline"
              onPress={() => setEditing(true)}
            />
          )}
        </Card>
      ) : null}

      {office ? (
        <Card>
          <Text style={styles.section}>Assigned executive</Text>
          <Text style={typo.muted}>
            {lead.assigneeName
              ? `${lead.assigneeName} sees this lead on the phone. Moving or unassigning also removes it from beats that no longer match.`
              : "Nobody yet. Pick an executive — only that person will see this lead."}
          </Text>
          {assigning ? (
            <ActivityIndicator color={colors.blue} />
          ) : people.length ? (
            <ExecPicker people={people} value={lead.assigneeId} onChange={assignTo} allowUnassign={Boolean(lead.assigneeId)} />
          ) : (
            <Text style={typo.muted}>Add a sales executive on Team first.</Text>
          )}
        </Card>
      ) : null}

      <Card style={styles.followCard}>
        {leadIsOpen(lead) ? (
          <Button
            title="Add follow-up"
            tone="outline"
            onPress={() => router.push({ pathname: "/follow-up/new", params: { leadId: String(lead.id) } })}
          />
        ) : null}
        {leadIsOpen(lead) && !lead.customerId && lead.status !== "LOST" ? (
          <Button title="Convert to customer" tone="outline" onPress={convert} />
        ) : null}
        {leadIsOpen(lead) && lead.status !== "LOST" && !lead.customerId ? (
          <Button title="Mark lost" tone="red" onPress={markLost} />
        ) : null}
        <Text style={styles.followHead}>Follow-ups</Text>
        {(lead.followUps ?? []).length === 0 ? (
          <Text style={styles.followEmpty}>None yet. Add one so this lead does not disappear.</Text>
        ) : (
          (lead.followUps ?? []).map((item) => (
            <View key={item.id} style={styles.followItem}>
              <Text style={styles.followTitle}>
                {item.type} · {when(item.dueAt)}
              </Text>
              <Text style={typo.muted}>{item.doneAt ? "Done" : item.overdue ? "Overdue" : "Upcoming"}</Text>
              {item.notes ? <Text style={typo.muted}>{item.notes}</Text> : null}
              {!item.doneAt ? (
                <Pressable
                  onPress={async () => {
                    await api(`/follow-ups/${item.id}/done`, { method: "POST", token: accessToken });
                    await reminders.refresh();
                    load();
                  }}
                >
                  <Text style={styles.link}>Mark done</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fact: {
    flexGrow: 1,
    flexBasis: "46%",
    backgroundColor: colors.bg,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  factLabel: { fontSize: 11, fontWeight: "500", letterSpacing: 0.6, textTransform: "uppercase", color: colors.muted },
  factValue: { fontSize: 14, fontWeight: "500", color: colors.text },
  address: { fontSize: 14, fontWeight: "400", lineHeight: 20, color: colors.text },
  meta: { ...typo.muted, marginTop: 0 },
  stage: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  stageText: { fontWeight: "500", fontSize: 13, flexShrink: 1 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  name: { fontSize: 22, fontWeight: "500", letterSpacing: -0.2, color: colors.text },
  section: { fontSize: 16, fontWeight: "500", letterSpacing: -0.2, color: colors.text, marginTop: 8 },
  followCard: { gap: 8 },
  followHead: { fontSize: 16, fontWeight: "500", letterSpacing: -0.2, color: colors.text, marginTop: 4 },
  followEmpty: { ...typo.muted, textAlign: "left" },
  followItem: { gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line },
  followTitle: { fontWeight: "500", color: colors.text },
  link: { color: colors.blue, fontWeight: "500" },
  field: { gap: 6 },
  label: { fontWeight: "500", color: colors.text },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { ...typo.muted, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  picked: { color: colors.green, fontWeight: "500", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  map: { width: "100%", height: 180, borderRadius: 16, backgroundColor: "#E2E8F0" },
  mapPreview: { width: "100%", height: 120, borderRadius: 14, backgroundColor: "#E2E8F0" },
});
