
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import "./App.css";
import CollectionCentreDashboard from "./components/CollectionCentreDashboard.jsx";
import CollectionCentreMap from "./components/CollectionCentreMap.jsx";
import LocationPicker from "./components/LocationPicker.jsx";
import { getCollectionCentres } from "./services/collectionCentres.js";
import { sortCentresByDistance } from "./utils/geo.js";

const initialRequests = [
  {
    id: 101,
    person: "Family of four",
    location: "Madhapur, Hyderabad",
    need: "3 blankets and 2 jackets",
    bundles: 1,
    status: "Available",
    volunteer: null,
  },
  {
    id: 102,
    person: "Elderly person",
    location: "Gachibowli, Hyderabad",
    need: "2 blankets",
    bundles: 1,
    status: "Available",
    volunteer: null,
  },
  {
    id: 103,
    person: "Family of three",
    location: "Kondapur, Hyderabad",
    need: "2 blankets and 3 jackets",
    bundles: 1,
    status: "Available",
    volunteer: null,
  },
];

function App() {
  const auth = useAuth();

  const [role, setRole] = useState("recipient");
  const [requests, setRequests] = useState(initialRequests);
  const [location, setLocation] = useState(null);
  const [centreReloadKey, setCentreReloadKey] = useState(0);
  const [centreData, setCentreData] = useState({
    status: "loading",
    centres: [],
    error: "",
  });

  const [newRequest, setNewRequest] = useState({
    person: "",
    location: "",
    need: "",
  });

  useEffect(() => {
    if (!auth.isAuthenticated) {
      return undefined;
    }

    const controller = new AbortController();

    getCollectionCentres({ signal: controller.signal })
      .then(({ configured, centres: loadedCentres }) => {
        setCentreData({
          status: configured ? "ready" : "not-configured",
          centres: loadedCentres,
          error: "",
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) {
          return;
        }

        setCentreData({
          status: "error",
          centres: [],
          error: error.message,
        });
      });

    return () => controller.abort();
  }, [auth.isAuthenticated, centreReloadKey]);

  const nearbyCentres = useMemo(
    () => sortCentresByDistance(centreData.centres, location),
    [centreData.centres, location]
  );

  const user = auth.user
    ? {
        id: auth.user.profile.sub,
        name: auth.user.profile.email?.split("@")[0] || "User",
        role,
      }
    : null;

  function retryCentreLoad() {
      setCentreData({
        status: "loading",
        centres: [],
        error: "",
      });
      setCentreReloadKey((key) => key + 1);
  }

    async function handleLogin() {
    await auth.signinRedirect();
  }

  async function handleLogout() {
    await auth.signoutRedirect({
      post_logout_redirect_uri: window.location.origin,
    });
  }

  function submitRequest(e) {
    e.preventDefault();

    if (
      !newRequest.person.trim() ||
      !newRequest.location.trim() ||
      !newRequest.need.trim()
    ) {
      alert("Please fill in all the fields.");
      return;
    }

    const request = {
      id: Date.now(),
      person: newRequest.person,
      location: newRequest.location,
      need: newRequest.need,
      bundles: 1,
      status: "Available",
      volunteer: null,
    };

    setRequests((previous) => [...previous, request]);

    setNewRequest({
      person: "",
      location: "",
      need: "",
    });

    alert("Your request has been submitted!");
  }

  function claimBundle(requestId) {
    setRequests((previous) =>
      previous.map((request) =>
        request.id === requestId &&
        request.status === "Available"
          ? {
              ...request,
              status: "Claimed",
              volunteer: user.name,
              volunteerId: user.id,
            }
          : request
      )
    );
  }

  function completeDelivery(requestId) {
    setRequests((previous) =>
      previous.map((request) =>
        request.id === requestId &&
        request.volunteerId === user.id
          ? {
              ...request,
              status: "Delivered",
            }
          : request
      )
    );
  }

  if (auth.isLoading) {
    return <h2>Loading authentication...</h2>;
  }

  if (auth.error) {
    return <h2>Authentication error: {auth.error.message}</h2>;
  }

    if (!auth.isAuthenticated) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="brand-logo">
            <span className="brand-icon">B</span>
            <span>Blanket Run</span>
          </div>

          <p className="login-subtitle">
            Bringing warmth to those who need it.
          </p>

          <h1>Welcome back</h1>

          <p className="muted">
            Sign in or create an account to continue.
          </p>

          <button className="primary-btn" onClick={handleLogin}>
            Sign in / Sign up
          </button>

          <p className="login-footer">
            Together, we make every blanket count.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <header className="navbar">
        <div className="brand-logo">
          <span className="brand-icon">B</span>
          <span>Blanket Run</span>
        </div>

        <div className="nav-user">
          <div>
            <strong>{user.name}</strong>
            <label className="role-label" htmlFor="dashboard-role">
              Dashboard
            </label>
          </div>

          <select
            id="dashboard-role"
            className="role-select"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            aria-label="Select dashboard role"
          >
            <option value="recipient">Recipient / Person in Need</option>
            <option value="volunteer">Volunteer</option>
            <option value="collection-centre">Collection Centre</option>
          </select>

          <button className="logout-btn" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className="dashboard">
        <section className="welcome-section">
          <p className="eyebrow">BLANKET RUN COMMUNITY</p>

          <h1>
            {user.role === "volunteer"
              ? `Hello, ${user.name}!`
              : user.role === "collection-centre"
                ? "Collection Centre Dashboard"
              : `Welcome, ${user.name}!`}
          </h1>

          <p>
            {user.role === "volunteer"
              ? "Find people who need help, claim a delivery and make a difference."
              : user.role === "collection-centre"
                ? "Manage your centre profile and available blanket and jacket inventory."
                : "Find nearby collection centres and get the warmth you need."}
          </p>
        </section>

        {user.role === "recipient" ? (
          <>
            <section className="section-heading">
              <div>
                <h2>Nearby collection centres</h2>
                <p>Find registered centres and check their available inventory.</p>
              </div>
            </section>

            <LocationPicker
              location={location}
              onLocationChange={setLocation}
            />

            <section className="map-section">
              <div className="section-heading">
                <div>
                  <h2>Collection centre map</h2>
                  <p>
                    {location
                      ? "Centres are ordered by distance from your selected location."
                      : "Set a location to see centres sorted by distance."}
                  </p>
                </div>
              </div>
              <CollectionCentreMap
                centres={nearbyCentres}
                location={location}
              />
            </section>

            {centreData.status === "loading" && (
              <p className="centre-message" role="status">
                Loading registered collection centres...
              </p>
            )}
            {centreData.status === "not-configured" && (
              <div className="empty-state" role="status">
                <h3>No registered collection centres are available yet.</h3>
                <p>
                  Centre listings will appear when the collection centre API is
                  connected. No demo centre data is being shown.
                </p>
              </div>
            )}
            {centreData.status === "ready" && nearbyCentres.length === 0 && (
              <div className="empty-state" role="status">
                <h3>No registered collection centres are available yet.</h3>
                <p>Please check back after a centre has been registered.</p>
              </div>
            )}
            {centreData.status === "error" && (
              <div className="empty-state error-state" role="alert">
                <h3>Collection centres couldn't be loaded.</h3>
                <p>{centreData.error}</p>
                <button
                  className="secondary-btn"
                  type="button"
                  onClick={retryCentreLoad}
                >
                  Try again
                </button>
              </div>
            )}

            {nearbyCentres.length > 0 && (
              <div className="centre-grid">
                {nearbyCentres.map((centre) => (
                  <article className="centre-card" key={centre.id}>
                    <div className="centre-top">
                      <span className="centre-symbol">B</span>
                      {typeof centre.distanceKm === "number" && (
                        <span className="distance">
                          {centre.distanceKm.toFixed(1)} km away
                        </span>
                      )}
                    </div>

                    <h3>{centre.name}</h3>
                    <p className="muted">{centre.address}</p>

                    <div className="stock-info">
                      <div>
                        <strong>{centre.blanketQuantity}</strong>
                        <span>Blankets</span>
                      </div>
                      <div>
                        <strong>{centre.jacketQuantity}</strong>
                        <span>Jackets</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <section className="request-section">
              <div>
                <p className="eyebrow">REQUEST ASSISTANCE</p>
                <h2>Need blankets or jackets?</h2>
                <p className="muted">
                  Submit your requirements so volunteers can arrange a delivery.
                </p>
              </div>

              <form className="request-form" onSubmit={submitRequest}>
                <label>Name or family description</label>
                <input
                  placeholder="E.g. Family of four"
                  value={newRequest.person}
                  onChange={(e) =>
                    setNewRequest({
                      ...newRequest,
                      person: e.target.value,
                    })
                  }
                />

                <label>Location</label>
                <input
                  placeholder="Enter your area"
                  value={newRequest.location}
                  onChange={(e) =>
                    setNewRequest({
                      ...newRequest,
                      location: e.target.value,
                    })
                  }
                />

                <label>What do you need?</label>
                <input
                  placeholder="E.g. 3 blankets and 2 jackets"
                  value={newRequest.need}
                  onChange={(e) =>
                    setNewRequest({
                      ...newRequest,
                      need: e.target.value,
                    })
                  }
                />

                <button className="primary-btn" type="submit">
                  Submit request
                </button>
              </form>
            </section>
          </>
        ) : user.role === "volunteer" ? (
          <>
            <p className="backend-notice">
              Delivery claims are currently held in this browser session.
              Backend conditional writes are still required to prevent
              conflicting claims across users.
            </p>
            <section className="stats-grid">
              <div className="stat-card">
                <span>Available requests</span>
                <strong>
                  {requests.filter((r) => r.status === "Available").length}
                </strong>
              </div>

              <div className="stat-card">
                <span>My deliveries</span>
                <strong>
                  {requests.filter((r) => r.volunteerId === user.id).length}
                </strong>
              </div>

              <div className="stat-card">
                <span>Delivered</span>
                <strong>
                  {
                    requests.filter(
                      (r) =>
                        r.volunteerId === user.id &&
                        r.status === "Delivered"
                    ).length
                  }
                </strong>
              </div>
            </section>

            <section className="section-heading">
              <div>
                <h2>Delivery requests</h2>
                <p>
                  Claim an available request to take responsibility for it.
                </p>
              </div>
            </section>

            <div className="request-grid">
              {requests.map((request) => (
                <article className="request-card" key={request.id}>
                  <div className="request-card-top">
                    <span className="request-id">
                      REQUEST #{request.id}
                    </span>

                    <span
                      className={`status ${request.status.toLowerCase()}`}
                    >
                      {request.status}
                    </span>
                  </div>

                  <h3>{request.person}</h3>
                  <p className="muted">{request.location}</p>

                  <div className="need-box">
                    <span>Requirements</span>
                    <strong>{request.need}</strong>
                  </div>

                  {request.status === "Available" ? (
                    <button
                      className="primary-btn"
                      onClick={() => claimBundle(request.id)}
                    >
                      Claim delivery
                    </button>
                  ) : request.volunteerId === user.id &&
                    request.status === "Claimed" ? (
                    <button
                      className="complete-btn"
                      onClick={() => completeDelivery(request.id)}
                    >
                      Mark as delivered
                    </button>
                  ) : (
                    <p className="claimed-message">
                      {request.status === "Delivered"
                        ? `Delivered by ${request.volunteer}`
                        : `Claimed by ${request.volunteer}`}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </>
        ) : (
          <CollectionCentreDashboard
            status={centreData.status}
            centres={centreData.centres}
          />
        )}
      </main>

      <footer className="footer">
        <p>Blanket Run © 2026 | Every blanket makes a difference.</p>
      </footer>
    </div>
  );
}

export default App;
