import { useEffect } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import "leaflet/dist/leaflet.css";

const centreIcon = L.icon({
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const userLocationIcon = L.divIcon({
  className: "user-location-marker",
  html: "<span></span>",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

function FitMapToLocations({ location, centres }) {
  const map = useMap();

  useEffect(() => {
    const points = centres.map((centre) => [
      centre.latitude,
      centre.longitude,
    ]);

    if (location) {
      points.push([location.latitude, location.longitude]);
    }

    if (points.length === 0) {
      map.setView([20, 0], 2);
    } else if (points.length === 1) {
      map.setView(points[0], 13);
    } else {
      map.fitBounds(points, { padding: [36, 36], maxZoom: 13 });
    }
  }, [centres, location, map]);

  return null;
}

export default function CollectionCentreMap({ centres, location }) {
  const initialPosition = location
    ? [location.latitude, location.longitude]
    : centres.length > 0
      ? [centres[0].latitude, centres[0].longitude]
      : [20, 0];

  return (
    <div className="map-frame" aria-label="Map of collection centres">
      <MapContainer
        center={initialPosition}
        zoom={location || centres.length > 0 ? 11 : 2}
        scrollWheelZoom
        className="collection-centre-map"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitMapToLocations centres={centres} location={location} />
        {location && (
          <Marker
            position={[location.latitude, location.longitude]}
            icon={userLocationIcon}
          >
            <Popup>Your location</Popup>
          </Marker>
        )}
        {centres.map((centre) => (
          <Marker
            key={centre.id}
            position={[centre.latitude, centre.longitude]}
            icon={centreIcon}
          >
            <Popup>
              <div className="map-centre-popup">
                <strong>{centre.name}</strong>
                <span>{centre.address}</span>
                <span>{centre.blanketQuantity} blankets available</span>
                <span>{centre.jacketQuantity} jackets available</span>
                {centre.phone && <span>Phone: {centre.phone}</span>}
                {centre.email && <span>Email: {centre.email}</span>}
                {centre.OpeningHours && (
                  <span>Hours: {centre.OpeningHours}</span>
                )}
                <span>Registered centre inventory</span>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${centre.latitude},${centre.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Get directions
                </a>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
