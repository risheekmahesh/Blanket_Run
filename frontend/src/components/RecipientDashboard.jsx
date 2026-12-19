import { useEffect, useState } from "react";
import {
  createAssistanceRequest,
  getAssistanceRequests,
} from "../services/api.js";

export default function RecipientDashboard({ accessToken, profile }) {
  const [form, setForm] = useState({
    name: "",
    contact: "",
    location: "",
    blanketsRequired: "",
    jacketsRequired: "",
    additionalInformation: "",
  });
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(Boolean(accessToken));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [clientRequestId, setClientRequestId] = useState(() =>
    globalThis.crypto?.randomUUID
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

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

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!form.contact.trim() || !form.location.trim()) {
      setError("Contact information and location are required.");
      return;
    }
    const contact = form.contact.trim();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const validPhone = /^\+?[0-9][0-9\s().-]{7,19}$/.test(contact);
    if (!validEmail && !validPhone) {
      setError("Enter a valid phone number or email address.");
      return;
    }

    const blanketsRequired = Number(form.blanketsRequired);
    const jacketsRequired =
      form.jacketsRequired.trim() === ""
        ? 0
        : Number(form.jacketsRequired);

    if (
      !Number.isInteger(blanketsRequired) ||
      blanketsRequired < 0 ||
      !Number.isInteger(jacketsRequired) ||
      jacketsRequired < 0 ||
      blanketsRequired > 1000 ||
      jacketsRequired > 1000 ||
      blanketsRequired + jacketsRequired < 1
    ) {
      setError(
        "Enter non-negative whole numbers and request at least one blanket or jacket."
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await createAssistanceRequest(accessToken, {
        clientRequestId,
        name: form.name.trim(),
        contact: form.contact.trim(),
        location: form.location.trim(),
        blanketsRequired,
        jacketsRequired,
        additionalInformation: form.additionalInformation.trim(),
      });
      setRequests((current) => [created, ...current]);
      setForm({
        name: "",
        contact: "",
        location: "",
        blanketsRequired: "",
        jacketsRequired: "",
        additionalInformation: "",
      });
      setClientRequestId(
        globalThis.crypto?.randomUUID
          ? globalThis.crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      );
      setMessage("Your assistance request was submitted.");
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="recipient-request-section">
      <div className="request-section">
        <div>
          <p className="eyebrow">REQUEST ASSISTANCE</p>
          <h2>Need blankets or jackets?</h2>
          <p className="muted">
            Submit a request for a registered volunteer to review.
          </p>
        </div>

        <form className="request-form" onSubmit={handleSubmit}>
          {error && <p className="location-error" role="alert">{error}</p>}
          {message && (
            <p className="location-status" role="status">{message}</p>
          )}
          <label>
            Recipient name
            <input
              placeholder={
                profile?.name || "Name or family description"
              }
              value={form.name}
              onChange={(event) => updateField("name", event.target.value)}
            />
          </label>
          <label>
            Contact information
            <input
              value={form.contact}
              onChange={(event) => updateField("contact", event.target.value)}
              placeholder="Phone number or email"
              required
            />
          </label>
          <label>
            Location/address
            <input
              value={form.location}
              onChange={(event) => updateField("location", event.target.value)}
              placeholder="Enter the delivery address"
              required
            />
          </label>
          <label>
            Blankets required
            <input
              type="number"
              min="0"
              step="1"
              value={form.blanketsRequired}
              onChange={(event) =>
                updateField("blanketsRequired", event.target.value)
              }
              required
            />
          </label>
          <label>
            Jackets required
            <input
              type="number"
              min="0"
              step="1"
              value={form.jacketsRequired}
              onChange={(event) =>
                updateField("jacketsRequired", event.target.value)
              }
            />
          </label>
          <label>
            Additional information
            <textarea
              value={form.additionalInformation}
              onChange={(event) =>
                updateField("additionalInformation", event.target.value)
              }
              placeholder="Accessibility needs or other details"
            />
          </label>
          <button
            className="primary-btn"
            type="submit"
            disabled={submitting}
          >
            {submitting ? "Submitting..." : "Submit request"}
          </button>
        </form>
      </div>

      <section className="request-history">
        <div className="section-heading">
          <div>
            <h2>My assistance requests</h2>
            <p>Track requests submitted by this authenticated account.</p>
          </div>
        </div>
        {loading ? (
          <p className="centre-message" role="status">
            Loading your requests...
          </p>
        ) : requests.length === 0 ? (
          <div className="empty-state">
            <h3>No assistance requests yet.</h3>
            <p>Your submitted requests will appear here.</p>
          </div>
        ) : (
          <div className="request-grid">
            {requests.map((request) => (
              <article className="request-card" key={request.requestId}>
                <div className="request-card-top">
                  <span className="request-id">
                    {request.requestId}
                  </span>
                  <span
                    className={`status ${String(request.status).toLowerCase()}`}
                  >
                    {request.status}
                  </span>
                </div>
                <h3>{request.recipientName}</h3>
                <p className="muted">{request.location}</p>
                <div className="need-box">
                  <span>Requirements</span>
                  <strong>
                    {request.blanketsRequired} blankets,{" "}
                    {request.jacketsRequired} jackets
                  </strong>
                </div>
                <p className="muted">
                  Submitted{" "}
                  {request.createdAt
                    ? new Date(request.createdAt).toLocaleString()
                    : "at an unknown time"}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
