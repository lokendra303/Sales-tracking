export const FINISH_RADIUS_METERS = 300;

export function visitRules(user?: { visitStartRadiusMeters?: number | null; visitFinishRadiusMeters?: number | null } | null) {
  const startRaw = user?.visitStartRadiusMeters;
  const finishRaw = user?.visitFinishRadiusMeters;
  const start = startRaw != null && startRaw > 0 ? startRaw : null;
  const finish = finishRaw != null && finishRaw > 0 ? finishRaw : FINISH_RADIUS_METERS;
  return {
    start,
    finish,
    startLine: start ? `Start within ${start} m of the shop pin.` : "You can start a visit from anywhere.",
    finishLine: `Finish within ${finish} m of the shop pin.`,
  };
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earth = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * earth * Math.asin(Math.min(1, Math.sqrt(h))));
}
