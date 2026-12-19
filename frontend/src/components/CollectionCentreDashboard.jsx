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
  const [blanketOperation, setBlanketOperation] = useState("increase");
  const [jacketOperation, setJacketOperation] = useState("increase");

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

  async function saveInventory(event, itemType) {
    event.preventDefault();
    const quantity =
      itemType === "blanket"
        ? Number(blanketQuantity)
        : Number(jacketQuantity);
    const operation =
      itemType === "blanket" ? blanketOperation : jacketOperation;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      setError("Quantity must be a positive integer no greater than 100000.");
      setMessage("");
      return;
    }
    if (
      !window.confirm(
        `${operation === "increase" ? "Increase" : "Decrease"} ${itemType} inventory by ${quantity}?`
      )
    ) {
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
          itemType,
          operation,
          quantity,
          reason: `${operation} ${itemType} inventory`,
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
            Registered centre inventory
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

      <div className="centre-management-grid">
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

        <div className="inventory-form">
          <h3>Inventory management</h3>
          <form
            className="inventory-card"
            onSubmit={(event) => saveInventory(event, "blanket")}
          >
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
                min="1"
                max="100000"
                step="1"
                value={blanketQuantity}
                onChange={(event) => setBlanketQuantity(event.target.value)}
              />
            </label>
            <label>
              Action
              <select
                value={blanketOperation}
                onChange={(event) => setBlanketOperation(event.target.value)}
              >
                <option value="increase">Increase quantity</option>
                <option value="decrease">Decrease quantity</option>
              </select>
            </label>
            <button className="primary-btn" type="submit" disabled={savingInventory}>
              Apply blanket change
            </button>
          </form>
          <form
            className="inventory-card"
            onSubmit={(event) => saveInventory(event, "jacket")}
          >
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
                min="1"
                max="100000"
                step="1"
                value={jacketQuantity}
                onChange={(event) => setJacketQuantity(event.target.value)}
              />
            </label>
            <label>
              Action
              <select
                value={jacketOperation}
                onChange={(event) => setJacketOperation(event.target.value)}
              >
                <option value="increase">Increase quantity</option>
                <option value="decrease">Decrease quantity</option>
              </select>
            </label>
            <button className="primary-btn" type="submit" disabled={savingInventory}>
              Apply jacket change
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
