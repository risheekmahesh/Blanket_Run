import { useEffect, useState } from "react";
import {
  getMyCollectionCentre,
  updateCollectionCentreInventory,
  updateCollectionCentreProfile,
} from "../services/api.js";

function deriveStatus(blanketQuantity, jacketQuantity) {
  const total = blanketQuantity + jacketQuantity;
  const lowStockThreshold = Number(
    import.meta.env.VITE_INVENTORY_LOW_STOCK_THRESHOLD || 10
  );
  if (total === 0) {
    return "Out of stock";
  }
  if (
    Number.isFinite(lowStockThreshold) &&
    total <= lowStockThreshold
  ) {
    return "Low stock";
  }
  return "Available";
}

export default function CollectionCentreDashboard({
  accessToken,
}) {
  const [centre, setCentre] = useState(null);
  const [loading, setLoading] = useState(Boolean(accessToken));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingInventory, setSavingInventory] = useState(false);
  const [profile, setProfile] = useState({
    name: "",
    address: "",
    phone: "",
    email: "",
    OpeningHours: "",
  });
  const [blanketQuantity, setBlanketQuantity] = useState("");
  const [jacketQuantity, setJacketQuantity] = useState("");

  useEffect(() => {
    if (!accessToken) {
      return undefined;
    }

    const controller = new AbortController();

    getMyCollectionCentre(accessToken, {
      signal: controller.signal,
    })
      .then((loadedCentre) => {
        setCentre(loadedCentre);
        setProfile({
          name: loadedCentre.name || "",
          address: loadedCentre.address || "",
          phone: loadedCentre.phone || "",
          email: loadedCentre.email || "",
          OpeningHours: loadedCentre.OpeningHours || "",
        });
        setBlanketQuantity(String(loadedCentre.blanketQuantity ?? ""));
        setJacketQuantity(String(loadedCentre.jacketQuantity ?? ""));
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setError(loadError.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [accessToken]);

  async function saveProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setError("");
    setMessage("");

    try {
      const updated = await updateCollectionCentreProfile(
        accessToken,
        centre.id,
        profile
      );
      setCentre(updated);
      setMessage("Centre profile saved.");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveInventory(event) {
    event.preventDefault();

    if (
      blanketQuantity.trim() === "" ||
      jacketQuantity.trim() === "" ||
      !Number.isInteger(Number(blanketQuantity)) ||
      !Number.isInteger(Number(jacketQuantity)) ||
      Number(blanketQuantity) < 0 ||
      Number(jacketQuantity) < 0
    ) {
      setError("Both quantities must be non-negative integers.");
      setMessage("");
      return;
    }

    setSavingInventory(true);
    setError("");
    setMessage("");

    try {
      const updated = await updateCollectionCentreInventory(
        accessToken,
        centre.id,
        {
          blanketQuantity: Number(blanketQuantity),
          jacketQuantity: Number(jacketQuantity),
        }
      );
      setCentre(updated);
      setBlanketQuantity(String(updated.blanketQuantity));
      setJacketQuantity(String(updated.jacketQuantity));
      setMessage("Inventory updated.");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingInventory(false);
    }
  }

  if (loading) {
    return (
      <section className="centre-management-panel">
        <p role="status">Loading your collection centre...</p>
      </section>
    );
  }

  if (!centre) {
    return (
      <section className="centre-management-panel">
        <p className="eyebrow">COLLECTION CENTRE PORTAL</p>
        <h2>Centre information &amp; inventory</h2>
        <div className="empty-state error-state" role="alert">
          <h3>Collection centre could not be loaded.</h3>
          <p>{error}</p>
        </div>
      </section>
    );
  }

  const parsedBlankets = Number(blanketQuantity);
  const parsedJackets = Number(jacketQuantity);
  const previewStatus =
    Number.isInteger(parsedBlankets) &&
    parsedBlankets >= 0 &&
    Number.isInteger(parsedJackets) &&
    parsedJackets >= 0
      ? deriveStatus(parsedBlankets, parsedJackets)
      : "Invalid quantity";

  return (
    <section className="centre-management-panel">
      <div className="centre-management-heading">
        <div>
          <p className="eyebrow">COLLECTION CENTRE PORTAL</p>
          <h2>{centre.name}</h2>
          <span className="request-id">CENTRE ID: {centre.id}</span>
        </div>
        <div className="status-cluster">
          <span className={`status ${String(centre.verificationStatus).toLowerCase()}`}>
            {centre.verificationStatus === "demo"
              ? "Demonstration centre"
              : centre.verificationStatus}
          </span>
          <span className="status sample">
            Demonstration inventory
          </span>
        </div>
      </div>

      {error && <p className="location-error" role="alert">{error}</p>}
      {message && <p className="location-status" role="status">{message}</p>}

      <div className="centre-summary-grid">
        <div className="stat-card">
          <span>Blankets available</span>
          <strong>{centre.blanketQuantity}</strong>
        </div>
        <div className="stat-card">
          <span>Jackets available</span>
          <strong>{centre.jacketQuantity}</strong>
        </div>
        <div className="stat-card">
          <span>Inventory status</span>
          <strong className="summary-status">
            {deriveStatus(
              centre.blanketQuantity,
              centre.jacketQuantity
            )}
          </strong>
        </div>
      </div>

      <div className="centre-admin-grid">
        <form className="profile-form" onSubmit={saveProfile}>
          <h3>Centre profile</h3>
          <label>
            Centre name
            <input
              value={profile.name}
              onChange={(event) =>
                setProfile({ ...profile, name: event.target.value })
              }
              required
            />
          </label>
          <label>
            Full address
            <textarea
              value={profile.address}
              onChange={(event) =>
                setProfile({ ...profile, address: event.target.value })
              }
              required
            />
          </label>
          <label>
            Phone number
            <input
              value={profile.phone}
              onChange={(event) =>
                setProfile({ ...profile, phone: event.target.value })
              }
            />
          </label>
          <label>
            Email address
            <input
              type="email"
              value={profile.email}
              onChange={(event) =>
                setProfile({ ...profile, email: event.target.value })
              }
            />
          </label>
          <label>
            Opening hours
            <input
              value={profile.OpeningHours}
              onChange={(event) =>
                setProfile({
                  ...profile,
                  OpeningHours: event.target.value,
                })
              }
              required
            />
          </label>
          <button className="primary-btn" type="submit" disabled={savingProfile}>
            {savingProfile ? "Saving..." : "Save profile"}
          </button>
        </form>

        <form className="inventory-form" onSubmit={saveInventory}>
          <h3>Inventory management</h3>
          <div className="inventory-card">
            <span>Blankets</span>
            <strong>{centre.blanketQuantity}</strong>
            <p>
              Last updated:{" "}
              {centre.inventoryUpdatedAt
                ? new Date(centre.inventoryUpdatedAt).toLocaleString()
                : "Not recorded"}
            </p>
            <label>
              Available quantity
              <input
                type="number"
                min="0"
                step="1"
                value={blanketQuantity}
                onChange={(event) => setBlanketQuantity(event.target.value)}
              />
            </label>
          </div>
          <div className="inventory-card">
            <span>Jackets</span>
            <strong>{centre.jacketQuantity}</strong>
            <p>
              Last updated:{" "}
              {centre.inventoryUpdatedAt
                ? new Date(centre.inventoryUpdatedAt).toLocaleString()
                : "Not recorded"}
            </p>
            <label>
              Available quantity
              <input
                type="number"
                min="0"
                step="1"
                value={jacketQuantity}
                onChange={(event) => setJacketQuantity(event.target.value)}
              />
            </label>
          </div>
          <div className="inventory-status-preview">
            Status preview: <strong>{previewStatus}</strong>
          </div>
          <button
            className="primary-btn"
            type="submit"
            disabled={savingInventory}
          >
            {savingInventory ? "Saving..." : "Save inventory"}
          </button>
        </form>
      </div>
    </section>
  );
}
