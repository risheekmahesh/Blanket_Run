
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import "./App.css";
import CollectionCentreDashboard from "./components/CollectionCentreDashboard.jsx";
import CollectionCentreMap from "./components/CollectionCentreMap.jsx";
import LocationPicker from "./components/LocationPicker.jsx";
import RecipientDashboard from "./components/RecipientDashboard.jsx";
import VolunteerDashboard from "./components/VolunteerDashboard.jsx";
import {
  cognitoClientId,
  cognitoHostedUiLogoutEndpoint,
} from "./authConfig.js";
import {
  createCollectionCentreApplication,
  getUserProfile,
  saveUserProfileRole,
} from "./services/api.js";
import { getCollectionCentres } from "./services/collectionCentres.js";
import { sortCentresByDistance } from "./utils/geo.js";

function App() {
  const auth = useAuth();
  const accessToken = auth.user?.access_token;
  const profileSubject = auth.user?.profile?.sub;

  const [location, setLocation] = useState(null);
  const [centreReloadKey, setCentreReloadKey] = useState(0);
  const [centreData, setCentreData] = useState({
    status: "loading",
    centres: [],
    error: "",
  });
  const [userProfile, setUserProfile] = useState({
    status: "loading",
    role: null,
    error: "",
    subject: null,
  });
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [roleEnrollmentPending, setRoleEnrollmentPending] = useState(false);
  const [roleEnrollmentMessage, setRoleEnrollmentMessage] = useState("");

  useEffect(() => {
    if (!auth.isAuthenticated || !accessToken || !profileSubject) {
      return undefined;
    }

    const controller = new AbortController();
    getUserProfile(accessToken, { signal: controller.signal })
      .then(({ role: savedRole }) => {
        setUserProfile({
          status: "ready",
          role: savedRole,
          error: "",
          subject: profileSubject,
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) {
          return;
        }
        setUserProfile({
          status: "error",
          role: null,
          error: error.message,
          subject: profileSubject,
        });
      });

    return () => controller.abort();
  }, [accessToken, auth.isAuthenticated, profileReloadKey, profileSubject]);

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

  const role = userProfile.role || "unknown";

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

  function retryProfileLoad() {
    setUserProfile({
      status: "loading",
      role: null,
      error: "",
      subject: auth.user.profile.sub,
    });
    setProfileReloadKey((key) => key + 1);
  }

  async function handleInitialRoleSelection(selectedRole) {
    setRoleEnrollmentPending(true);
    setRoleEnrollmentMessage("");

    try {
      const savedProfile = await saveUserProfileRole(
        auth.user.access_token,
        selectedRole
      );
      setUserProfile({
        status: "ready",
        role: savedProfile.role,
        error: "",
        subject: auth.user.profile.sub,
      });
    } catch (error) {
      setRoleEnrollmentMessage(error.message);
    } finally {
      setRoleEnrollmentPending(false);
    }
  }

  async function handleCollectionCentreApplication() {
    const name = window.prompt("Collection centre name:");
    if (!name?.trim()) return;
    const address = window.prompt("Full collection centre address:");
    if (!address?.trim()) return;
    const phone = window.prompt("Contact phone (optional):") || "";
    const email = window.prompt("Contact email (optional):") || "";

    setRoleEnrollmentPending(true);
    setRoleEnrollmentMessage("");
    try {
      if (!userProfile.role) {
        await saveUserProfileRole(auth.user.access_token, "recipient");
      }
      await createCollectionCentreApplication(auth.user.access_token, {
        name,
        address,
        phone,
        email,
        OpeningHours: "",
      });
      setRoleEnrollmentMessage(
        "Your centre application is pending administrator approval."
      );
    } catch (error) {
      setRoleEnrollmentMessage(error.message);
    } finally {
      setRoleEnrollmentPending(false);
    }
  }

  async function handleLogin() {
    await auth.signinRedirect();
  }

  async function handleLogout() {
    await auth.removeUser();

    const logoutUrl = new URL(cognitoHostedUiLogoutEndpoint);
    logoutUrl.searchParams.set("client_id", cognitoClientId);
    logoutUrl.searchParams.set("logout_uri", window.location.origin);
    window.location.assign(logoutUrl.toString());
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

  if (
    userProfile.status === "loading" ||
    userProfile.subject !== auth.user?.profile?.sub
  ) {
    return (
      <div className="login-page">
        <section className="login-card role-selection-card" role="status">
          <div className="brand-logo">
            <span className="brand-icon">B</span>
            <span>Blanket Run</span>
          </div>
          <h1>Checking your account</h1>
          <p className="muted">
            We’re loading your saved role before opening your dashboard.
          </p>
        </section>
      </div>
    );
  }

  if (userProfile.status === "error") {
    return (
      <div className="login-page">
        <section className="login-card role-selection-card">
          <div className="brand-logo">
            <span className="brand-icon">B</span>
            <span>Blanket Run</span>
          </div>
          <h1>We couldn’t load your profile</h1>
          <p className="location-error" role="alert">
            {userProfile.error}
          </p>
          <button
            className="primary-btn"
            type="button"
            onClick={retryProfileLoad}
          >
            Try again
          </button>
          <button
            className="logout-btn role-logout-btn"
            type="button"
            onClick={handleLogout}
          >
            Log out
          </button>
        </section>
      </div>
    );
  }

  if (!userProfile.role) {
    return (
      <div className="login-page">
        <section className="login-card role-selection-card">
          <div className="brand-logo">
            <span className="brand-icon">B</span>
            <span>Blanket Run</span>
          </div>
          <p className="login-subtitle">A little warmth goes a long way.</p>
          <h1>How would you like to help?</h1>
          <p className="muted">
            Choose the role that best describes how you’ll use Blanket Run.
            You’ll only need to do this once.
          </p>
          {roleEnrollmentMessage && (
            <p className="location-error" role="alert">
              {roleEnrollmentMessage}
            </p>
          )}
          <div className="role-options">
            <button
              className="role-option-btn"
              type="button"
              disabled={roleEnrollmentPending}
              onClick={() => handleInitialRoleSelection("recipient")}
            >
              <strong>Recipient</strong>
              <span>Find support and request essential items.</span>
            </button>
            <button
              className="role-option-btn"
              type="button"
              disabled={roleEnrollmentPending}
              onClick={() => handleInitialRoleSelection("volunteer")}
            >
              <strong>Volunteer</strong>
              <span>Help deliver blankets and jackets to people in need.</span>
            </button>
            <button
              className="role-option-btn"
              type="button"
              disabled={roleEnrollmentPending}
              onClick={handleCollectionCentreApplication}
            >
              <strong>Collection Centre</strong>
              <span>
                Request verification for a collection centre. Administrator
                approval is required.
              </span>
            </button>
          </div>
          {roleEnrollmentPending && (
            <p className="location-status" role="status">
              Saving your role...
            </p>
          )}
          <button
            className="logout-btn role-logout-btn"
            type="button"
            onClick={handleLogout}
          >
            Log out
          </button>
        </section>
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
            <span className="role-label">
              {user.role === "collection-centre"
                ? "Collection Centre"
                : user.role === "volunteer"
                  ? "Volunteer"
                  : user.role === "recipient"
                    ? "Recipient"
                    : "Role not configured"}
            </span>
          </div>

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
              : user.role === "recipient"
                ? `Welcome, ${user.name}!`
                : "Account role required"}
          </h1>

          <p>
            {user.role === "volunteer"
              ? "Find people who need help, claim a delivery and make a difference."
              : user.role === "collection-centre"
                ? "Manage your centre profile and available blanket and jacket inventory."
                : user.role === "recipient"
                  ? "Find nearby collection centres and get the warmth you need."
                  : "Your account needs a configured Blanket Run role."}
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
                    {centre.phone && <p className="muted">Phone: {centre.phone}</p>}
                    {centre.email && <p className="muted">Email: {centre.email}</p>}
                    {centre.OpeningHours && (
                      <p className="muted">Hours: {centre.OpeningHours}</p>
                    )}
                    <span className="status sample">
                      Registered centre inventory
                    </span>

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
                    <a
                      className="directions-link"
                      href={`https://www.google.com/maps/dir/?api=1&destination=${centre.latitude},${centre.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Get directions
                    </a>
                  </article>
                ))}
              </div>
            )}
            <RecipientDashboard
              accessToken={auth.user.access_token}
              profile={{
                name:
                  auth.user.profile.email?.split("@")[0] || "Recipient",
              }}
            />
          </>
        ) : user.role === "volunteer" ? (
          <VolunteerDashboard accessToken={auth.user.access_token} />
        ) : user.role === "collection-centre" ? (
          <CollectionCentreDashboard accessToken={auth.user.access_token} />
        ) : (
          <section className="empty-state error-state" role="alert">
            <h3>Role not configured</h3>
            <p>
              Your Cognito account does not include a recognized Recipient,
              Volunteer, or Collection Centre role.
            </p>
          </section>
        )}
      </main>

      <footer className="footer">
        <p>Blanket Run © 2026 | Every blanket makes a difference.</p>
      </footer>
    </div>
  );
}

export default App;
