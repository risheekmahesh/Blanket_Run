import { useEffect, useMemo, useState } from "react";
import {
  claimAssistanceRequest,
  completeAssistanceRequest,
  getAssistanceRequests,
} from "../services/api.js";

export default function VolunteerDashboard({ accessToken }) {
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [locationFilter, setLocationFilter] = useState("");
  const [loading, setLoading] = useState(Boolean(accessToken));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [activeRequestId, setActiveRequestId] = useState("");

  useEffect(() => {
    if (!accessToken) {
      return undefined;
    }

    const controller = new AbortController();
    getAssistanceRequests(accessToken, null, {
      signal: controller.signal,
    })
      .then(setRequests)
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

  const visibleRequests = useMemo(() => {
    const location = locationFilter.trim().toLowerCase();
    return requests.filter((request) => {
      const matchesStatus =
        statusFilter === "ALL" || request.status === statusFilter;
      const matchesLocation =
        !location ||
        String(request.location || "").toLowerCase().includes(location);
      return matchesStatus && matchesLocation;
    });
  }, [locationFilter, requests, statusFilter]);

  async function claimRequest(requestId) {
    if (!window.confirm("Claim this assistance request?")) {
      return;
    }

    setError("");
    setMessage("");
    setActiveRequestId(requestId);
    try {
      const updated = await claimAssistanceRequest(
        accessToken,
        requestId
      );
      setRequests((current) =>
        current.map((request) =>
          request.requestId === requestId ? updated : request
        )
      );
      setMessage("Request claimed.");
    } catch (claimError) {
      setError(claimError.message);
    } finally {
      setActiveRequestId("");
    }
  }

  async function completeRequest(requestId) {
    if (
      !window.confirm(
        "Mark this delivery as completed? This action cannot be undone."
      )
    ) {
      return;
    }

    setError("");
    setMessage("");
    setActiveRequestId(requestId);
    try {
      const updated = await completeAssistanceRequest(
        accessToken,
        requestId
      );
      setRequests((current) =>
        current.map((request) =>
          request.requestId === requestId ? updated : request
        )
      );
      setMessage("Delivery marked as completed.");
    } catch (completionError) {
      setError(completionError.message);
    } finally {
      setActiveRequestId("");
    }
  }

  const pendingCount = requests.filter(
    (request) => request.status === "PENDING"
  ).length;
  const claimedCount = requests.filter(
    (request) => request.status === "CLAIMED"
  ).length;
  const completedCount = requests.filter(
    (request) => request.status === "COMPLETED"
  ).length;

  return (
    <>
      {error && <p className="location-error" role="alert">{error}</p>}
      {message && <p className="location-status" role="status">{message}</p>}

      <section className="stats-grid">
        <div className="stat-card">
          <span>Available requests</span>
          <strong>{pendingCount}</strong>
        </div>
        <div className="stat-card">
          <span>My claimed requests</span>
          <strong>{claimedCount}</strong>
        </div>
        <div className="stat-card">
          <span>Completed deliveries</span>
          <strong>{completedCount}</strong>
        </div>
      </section>

      <section className="section-heading volunteer-heading">
        <div>
          <h2>Delivery requests</h2>
          <p>Claim pending requests or complete your current deliveries.</p>
        </div>
        <div className="request-filters">
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="ALL">All visible statuses</option>
              <option value="PENDING">Pending</option>
              <option value="CLAIMED">Claimed</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </label>
          <label>
            Location
            <input
              value={locationFilter}
              onChange={(event) => setLocationFilter(event.target.value)}
              placeholder="Filter by address"
            />
          </label>
        </div>
      </section>

      {loading ? (
        <p className="centre-message" role="status">
          Loading assistance requests...
        </p>
      ) : visibleRequests.length === 0 ? (
        <div className="empty-state">
          <h3>No requests match these filters.</h3>
          <p>New pending requests will appear here.</p>
        </div>
      ) : (
        <div className="request-grid">
          {visibleRequests.map((request) => (
            <article className="request-card" key={request.requestId}>
              <div className="request-card-top">
                <span className="request-id">{request.requestId}</span>
                <span
                  className={`status ${String(request.status).toLowerCase()}`}
                >
                  {request.status}
                </span>
              </div>
              <h3>{request.recipientName}</h3>
              <p className="muted">{request.location}</p>
              <p className="muted">
                Contact: {request.contact}
              </p>
              <div className="need-box">
                <span>Requirements</span>
                <strong>
                  {request.blanketsRequired} blankets,{" "}
                  {request.jacketsRequired} jackets
                </strong>
              </div>
              {request.additionalInformation && (
                <p className="claimed-message">
                  {request.additionalInformation}
                </p>
              )}
              <p className="muted">
                Submitted{" "}
                {request.createdAt
                  ? new Date(request.createdAt).toLocaleString()
                  : "at an unknown time"}
              </p>

              {request.status === "PENDING" && (
                <button
                  className="primary-btn"
                  type="button"
                  disabled={activeRequestId === request.requestId}
                  onClick={() => claimRequest(request.requestId)}
                >
                  {activeRequestId === request.requestId
                    ? "Claiming..."
                    : "Claim delivery"}
                </button>
              )}
              {request.status === "CLAIMED" && (
                <button
                  className="complete-btn"
                  type="button"
                  disabled={activeRequestId === request.requestId}
                  onClick={() => completeRequest(request.requestId)}
                >
                  {activeRequestId === request.requestId
                    ? "Completing..."
                    : "Mark delivery completed"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
