import { useEffect, useRef, useState } from "react";
import { geoAPI } from "@/lib/api";

/**
 * CANDIDATES FOR A PLACE FIELD.
 *
 * A place field must never answer "where is this?" with one guess: "Kajiado"
 * is a county, a town and a road, and the guess decides what the person sees.
 * So typing asks `/api/geo/places` for a list they can choose from.
 *
 * The server answers from its offline county-and-town list first, so those
 * need no network; streets, landmarks and most estates come from
 * OpenStreetMap on top. `remote` is what the geocoder did — `ok`, `throttled`
 * (its one-a-second slot was taken) or `unavailable` — so the screen can say
 * why a street is missing instead of quietly offering fewer places.
 *
 * `throttled` is retried once, a second later: the slot has usually cleared,
 * and a search box that silently gives up looks broken.
 */
export function usePlaceSuggestions(query, { enabled = true, limit = 8, delay = 260 } = {}) {
  const [places, setPlaces] = useState([]);
  // idle | searching | ok | throttled | unavailable
  const [remote, setRemote] = useState("idle");
  const latest = useRef(0);
  const text = (query || "").trim();

  useEffect(() => {
    if (!enabled || text.length < 2) {
      latest.current += 1;
      setPlaces([]);
      setRemote("idle");
      return undefined;
    }
    const ticket = (latest.current += 1);
    setRemote("searching");
    const timer = setTimeout(async () => {
      try {
        const { data } = await geoAPI.places(text, limit);
        if (latest.current !== ticket) return;
        setPlaces(Array.isArray(data?.places) ? data.places : []);
        setRemote(data?.remote || "ok");
      } catch {
        if (latest.current !== ticket) return;
        setPlaces([]);
        setRemote("unavailable");
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [text, enabled, limit, delay]);

  useEffect(() => {
    if (remote !== "throttled" || !enabled || text.length < 2) return undefined;
    const ticket = (latest.current += 1);
    const timer = setTimeout(async () => {
      try {
        const { data } = await geoAPI.places(text, limit);
        if (latest.current !== ticket) return;
        setPlaces(Array.isArray(data?.places) ? data.places : []);
        setRemote(data?.remote || "ok");
      } catch {
        if (latest.current !== ticket) return;
        setPlaces([]);
        setRemote("unavailable");
      }
    }, 1100);
    return () => clearTimeout(timer);
  }, [remote, text, enabled, limit]);

  return {
    places,
    remote,
    /** Drop the list — after a pick, or when the field is closed. */
    clear: () => {
      latest.current += 1;
      setPlaces([]);
      setRemote("idle");
    },
  };
}

export default usePlaceSuggestions;
