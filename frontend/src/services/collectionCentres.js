const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "");

function validateCentre(centre, index) {
  const prefix = `Collection centre at index ${index}`;
  const centreId = centre?.id ?? centre?.centreId;

  if (
  !centre ||
  (typeof centreId !== "string" && typeof centreId !== "number") ||
  String(centreId).trim() === "" ||
  typeof centre.name !== "string" ||
  !centre.name.trim() ||
  typeof centre.address !== "string" ||
  !centre.address.trim() ||
  typeof centre.latitude !== "number" ||
  !Number.isFinite(centre.latitude) ||
  centre.latitude < -90 ||
  centre.latitude > 90 ||
  typeof centre.longitude !== "number" ||
  !Number.isFinite(centre.longitude) ||
  centre.longitude < -180 ||
  centre.longitude > 180 ||
  !Number.isInteger(centre.blanketQuantity) ||
  centre.blanketQuantity < 0 ||
  !Number.isInteger(centre.jacketQuantity) ||
  centre.jacketQuantity < 0
) {
    throw new Error(`${prefix} is missing valid required fields.`);
  }

  return {
    id: String(centre.id ?? centre.centreId),
    name: centre.name.trim(),
    address: centre.address.trim(),
    latitude: centre.latitude,
    longitude: centre.longitude,
    blanketQuantity: centre.blanketQuantity,
    jacketQuantity: centre.jacketQuantity,
    phone: typeof centre.phone === "string" ? centre.phone : "",
    email: typeof centre.email === "string" ? centre.email : "",
    OpeningHours:
      typeof centre.OpeningHours === "string" ? centre.OpeningHours : "",
    inventoryStatus:
      typeof centre.inventoryStatus === "string"
        ? centre.inventoryStatus
        : "unknown",
    verificationStatus:
      typeof centre.verificationStatus === "string"
        ? centre.verificationStatus
        : "unknown",
    inventoryUpdatedAt:
      typeof centre.inventoryUpdatedAt === "string"
        ? centre.inventoryUpdatedAt
        : "",
    inventoryIsDemonstration:
      centre.inventoryIsDemonstration === true ||
      centre.verificationStatus === "demo" ||
      centre.inventoryStatus === "sample",
  };
}

export async function getCollectionCentres({ signal } = {}) {
  if (!apiBaseUrl) {
    return { configured: false, centres: [] };
  }

  const response = await fetch(apiBaseUrl, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(
      `Could not load collection centres (HTTP ${response.status}).`
    );
  }

  const payload = await response.json();

  if (!Array.isArray(payload)) {
    throw new Error("The collection centre service returned an invalid response.");
  }

  const centres = payload.map(validateCentre);
  const ids = new Set(centres.map((centre) => centre.id));

  if (ids.size !== centres.length) {
    throw new Error("The collection centre service returned duplicate centre IDs.");
  }

  return { configured: true, centres };
}
