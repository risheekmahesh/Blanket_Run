import { useState } from "react";

function getGeolocationErrorMessage(error) {
  switch (error.code) {
    case 1:
      return "Location permission was denied. Allow access in your browser or enter coordinates manually.";
    case 2:
      return "Your location is unavailable right now. Try again or enter coordinates manually.";
    case 3:
      return "Detecting your location timed out. Try again or enter coordinates manually.";
    default:
      return "We couldn't detect your location. Try again or enter coordinates manually.";
  }
}

function isValidCoordinate(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export default function LocationPicker({ location, onLocationChange }) {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [locating, setLocating] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  function detectLocation() {
    setErrorMessage("");

    if (!navigator.geolocation) {
      setErrorMessage(
        "Location detection isn't supported by this browser. Enter coordinates manually."
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        onLocationChange({
          latitude: coords.latitude,
          longitude: coords.longitude,
          source: "device",
        });
      },
      (error) => {
        setLocating(false);
        setErrorMessage(getGeolocationErrorMessage(error));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  function useManualLocation(event) {
    event.preventDefault();
    setErrorMessage("");

    if (!latitude.trim() || !longitude.trim()) {
      setErrorMessage("Enter both latitude and longitude.");
      return;
    }

    const parsedLatitude = Number(latitude);
    const parsedLongitude = Number(longitude);

    if (!isValidCoordinate(parsedLatitude, parsedLongitude)) {
      setErrorMessage(
        "Enter a valid latitude (-90 to 90) and longitude (-180 to 180)."
      );
      return;
    }

    onLocationChange({
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      source: "manual",
    });
  }

  return (
    <section className="location-panel" aria-labelledby="location-heading">
      <div className="location-panel-heading">
        <div>
          <p className="eyebrow">YOUR LOCATION</p>
          <h2 id="location-heading">Find centres near you</h2>
        </div>
        <button
          className="primary-btn location-button"
          type="button"
          onClick={detectLocation}
          disabled={locating}
        >
          {locating ? "Detecting location..." : "Use my current location"}
        </button>
      </div>

      {locating && (
        <p className="location-status" role="status" aria-live="polite">
          Requesting your location. This may take a few seconds.
        </p>
      )}
      {location && (
        <p className="location-status" role="status">
          {location.source === "device"
            ? "Showing results from your current location."
            : "Showing results from your manually entered coordinates."}
        </p>
      )}
      {errorMessage && (
        <p className="location-error" role="alert">
          {errorMessage}
        </p>
      )}

      <form className="manual-location-form" onSubmit={useManualLocation}>
        <span className="manual-location-label">Or enter coordinates</span>
        <label>
          <span className="visually-hidden">Latitude</span>
          <input
            type="number"
            min="-90"
            max="90"
            step="any"
            placeholder="Latitude"
            value={latitude}
            onChange={(event) => setLatitude(event.target.value)}
          />
        </label>
        <label>
          <span className="visually-hidden">Longitude</span>
          <input
            type="number"
            min="-180"
            max="180"
            step="any"
            placeholder="Longitude"
            value={longitude}
            onChange={(event) => setLongitude(event.target.value)}
          />
        </label>
        <button className="secondary-btn" type="submit">
          Use coordinates
        </button>
      </form>
    </section>
  );
}
