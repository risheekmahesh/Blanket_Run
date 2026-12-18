export default function CollectionCentreDashboard({ status, centres }) {
  let message;

  if (status === "loading") {
    message = "Checking the collection centre service...";
  } else if (status === "not-configured") {
    message =
      "No collection centre service is connected yet. Centre profiles and inventory cannot be managed until the backend API is configured.";
  } else if (status === "error") {
    message =
      "The collection centre service is unavailable. Centre information has not been changed.";
  } else {
    message = `The read-only centre service returned ${centres.length} registered centre${centres.length === 1 ? "" : "s"}. Authenticated backend endpoints are still required to edit centre details or inventory.`;
  }

  return (
    <section className="centre-management-panel">
      <p className="eyebrow">COLLECTION CENTRE PORTAL</p>
      <h2>Centre information &amp; inventory</h2>
      <p className="muted">
        Centre profiles and stock updates will be connected to the backend
        service. This dashboard does not present unsaved changes as live data.
      </p>
      <div className="backend-notice" role="status">
        {message}
      </div>
    </section>
  );
}
