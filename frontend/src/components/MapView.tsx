import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type MapPin = {
  lat: number;
  lng: number;
  label: string;
  extra?: string;
  accuracy?: number | null;
  named?: boolean;
};

function metersApart(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = (a.lat - b.lat) * 111320;
  const dLng = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

export function MapView({
  pins,
  height = 460,
  onPick,
}: {
  pins: MapPin[];
  height?: number;
  onPick?: (lat: number, lng: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const marks = useRef<L.Layer[]>([]);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const key = pins
    .map((pin) => `${pin.lat},${pin.lng},${pin.label},${pin.accuracy ?? ""},${pin.named ? 1 : 0}`)
    .join("|");

  useEffect(() => {
    if (!el.current) return;
    if (!mapRef.current) {
      mapRef.current = L.map(el.current).setView([28.6139, 77.209], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
      }).addTo(mapRef.current);
      mapRef.current.on("click", (event: L.LeafletMouseEvent) => {
        pickRef.current?.(event.latlng.lat, event.latlng.lng);
      });
    }
    const map = mapRef.current;
    marks.current.forEach((marker) => marker.remove());
    marks.current = [];
    const valid = pins.flatMap((pin) => {
      const lat = Number(pin.lat);
      const lng = Number(pin.lng);
      return Number.isFinite(lat) && Number.isFinite(lng) ? [{ ...pin, lat, lng }] : [];
    });
    const namedSpots: { lat: number; lng: number }[] = [];
    for (const pin of valid) {
      const stack = pin.named
        ? namedSpots.filter((spot) => metersApart(spot, pin) < 40).length
        : 0;
      if (pin.named) namedSpots.push(pin);
      const accuracy = pin.accuracy != null && pin.accuracy > 0 && pin.accuracy < 500 ? pin.accuracy : null;
      if (accuracy && stack === 0) {
        marks.current.push(
          L.circle([pin.lat, pin.lng], {
            radius: accuracy,
            color: "#2563eb",
            weight: 1,
            fillColor: "#2563eb",
            fillOpacity: 0.12,
          }).addTo(map),
        );
      }
      const popup = `<strong>${escapeHtml(pin.label)}</strong><br/>${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}${pin.extra ? `<br/>${escapeHtml(pin.extra)}` : ""}`;
      const marker = pin.named
        ? L.marker([pin.lat, pin.lng], {
            zIndexOffset: stack * 10,
            icon: L.divIcon({
              className: "live-pin",
              html: `<span class="live-dot"${stack ? ' style="visibility:hidden"' : ""}></span><span class="live-name" style="top:${stack * 28 - 2}px">${escapeHtml(pin.label)}</span>`,
              iconSize: [28, 28],
              iconAnchor: [8, 8],
            }),
          })
        : L.circleMarker([pin.lat, pin.lng], {
            radius: 10,
            color: "#2563eb",
            fillColor: "#2563eb",
            fillOpacity: 0.9,
          });
      marker.bindPopup(popup).addTo(map);
      marks.current.push(marker);
    }
    const show = () => {
      const spread =
        valid.length > 1 &&
        valid.some((pin, index) => valid.some((other, otherIndex) => otherIndex > index && metersApart(pin, other) > 80));
      if (valid.length === 1 || (valid.length > 1 && !spread)) map.flyTo([valid[0].lat, valid[0].lng], 16, { duration: 0.45 });
      else if (valid.length > 1) {
        map.fitBounds(
          L.latLngBounds(valid.map((pin) => [pin.lat, pin.lng])),
          { padding: [36, 36] },
        );
      } else {
        map.setView([28.6139, 77.209], 11);
      }
    };
    show();
    const timer = window.setTimeout(() => {
      map.invalidateSize();
      show();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [key]);

  return <div ref={el} className="map" style={{ height }} />;
}
