import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * A MOVABLE PIN — the search point, chosen by hand.
 *
 * A place name gives you the middle of a town. That is the right answer for
 * "Kisumu"; it is the wrong answer for "the stage at Kondele", or for a
 * neighbourhood a map has no name for. So the pin can be dragged, or the map
 * tapped, and the point that comes back is the search location.
 *
 * Plain Leaflet and the public OSM tiles, the same stack the market map uses,
 * with the ODbL credit attached to the tiles themselves. The marker is a
 * `divIcon` rather than Leaflet's default PNG, which bundlers famously break.
 */

const TILES = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (ODbL)',
};

// Terracotta from the brand ramp, with a white collar so it reads on any tile.
const pinIcon = L.divIcon({
  className: "",
  html:
    '<span style="display:block;width:22px;height:22px;border-radius:9999px;background:#B84C35;' +
    'border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.45)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const DEFAULT_CENTER = [-1.2867, 36.8172]; // Nairobi, when nothing is known yet

export default function PinPickerMap({ center, onMove, height = 220, testId = "pin-picker" }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || mapRef.current) return undefined;
    let map;
    try {
      map = L.map(host, {
        center: center || DEFAULT_CENTER,
        zoom: center ? 15 : 6,
        zoomControl: true,
        attributionControl: true,
      });
      L.tileLayer(TILES.url, { attribution: TILES.attribution, maxZoom: 19 }).addTo(map);
      const marker = L.marker(center || map.getCenter(), { draggable: true, icon: pinIcon }).addTo(map);
      const moved = (latlng) => onMoveRef.current?.({ latitude: latlng.lat, longitude: latlng.lng });
      marker.on("dragend", () => moved(marker.getLatLng()));
      map.on("click", (event) => {
        marker.setLatLng(event.latlng);
        moved(event.latlng);
      });
      mapRef.current = map;
      markerRef.current = marker;
      // A map created inside a panel that is still laying out measures itself
      // as zero and never loads tiles. One resize after paint fixes that.
      const timer = setTimeout(() => { try { map.invalidateSize(); } catch { /* unmounted */ } }, 0);
      return () => {
        clearTimeout(timer);
        try { map.remove(); } catch { /* already gone */ }
        mapRef.current = null;
        markerRef.current = null;
      };
    } catch {
      // No map in this environment (a test DOM, a blocked tile host). The typed
      // search still works, so the control is simply absent rather than fatal.
      mapRef.current = null;
      return undefined;
    }
    // Mount once. A new centre moves the pin through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lat = center?.[0];
  const lng = center?.[1];
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || lat == null || lng == null) return;
    marker.setLatLng([lat, lng]);
    map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }, [lat, lng]);

  return (
    <div
      ref={hostRef}
      data-testid={testId}
      style={{ height }}
      className="w-full overflow-hidden rounded-xl border border-edge-2"
      aria-label="Map for choosing the search point"
    />
  );
}
