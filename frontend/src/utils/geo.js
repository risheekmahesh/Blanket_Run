const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(origin, destination) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(destination.latitude - origin.latitude);
  const longitudeDelta = toRadians(destination.longitude - origin.longitude);
  const originLatitude = toRadians(origin.latitude);
  const destinationLatitude = toRadians(destination.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(originLatitude) *
      Math.cos(destinationLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  const clampedHaversine = Math.min(1, Math.max(0, haversine));
  const centralAngle =
    2 *
    Math.atan2(
      Math.sqrt(clampedHaversine),
      Math.sqrt(1 - clampedHaversine)
    );

  return EARTH_RADIUS_KM * centralAngle;
}

export function sortCentresByDistance(centres, origin) {
  if (!origin) {
    return centres;
  }

  return centres
    .map((centre) => ({
      ...centre,
      distanceKm: haversineDistanceKm(origin, centre),
    }))
    .sort((left, right) => left.distanceKm - right.distanceKm);
}
