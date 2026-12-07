/**
 * THE LOCATION SYSTEM — two places, one list, a movable pin.
 *
 * The rules these specs protect, each of which is easy to break quietly:
 *
 *   · **The device fix is not the search location.** Recording where someone
 *     is never moves what they see. "Use my location" moves the search because
 *     the button says so, and "Look around there" does the same with a fix that
 *     was already recorded.
 *   · **A place field offers a list.** A person chooses; the app does not guess
 *     for them. With nothing to choose from, the typed text is still searched.
 *   · **The pin can be moved.** A town name lands in the middle of town; the
 *     pin is for the stage, the corner, the place a map has no name for.
 *   · **A vendor's place is parts.** County, town and estate are what
 *     customers search by, the pin travels only when it was chosen, and a
 *     radius of zero means "I have not said".
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.setConfig({ testTimeout: 20000 });

const ok = (data) => Promise.resolve({ data });

const CBD = { latitude: -1.2867, longitude: 36.8172 };
const KITENGELA = { latitude: -1.476, longitude: 36.961 };
// Ruiru bypass, on the Thika superhighway: the place this whole defect is about.
const RUIRU = { latitude: -1.158, longitude: 36.947 };
const WEEKS_AGO = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toISOString();
const JUST_NOW = new Date(Date.now() - 60 * 1000).toISOString();

/** A browser that has (or has not) already been given the location permission. */
const permission = (state) => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: vi.fn().mockResolvedValue({ state }) },
  });
};
const noPermissionApi = () => {
  Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
};

const mocks = vi.hoisted(() => ({
  getLocation: vi.fn(),
  setLocation: vi.fn(),
  geocode: vi.fn(),
  places: vi.fn(),
  reverse: vi.fn(),
  nearest: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  outsideAPI: {
    location: mocks.getLocation,
    setLocation: mocks.setLocation,
    feed: vi.fn(() => ok({ items: [], next_cursor: null, center: {}, location: {} })),
    search: vi.fn(() => ok({ items: [], next_cursor: null, center: {}, location: {} })),
  },
  geoAPI: {
    geocode: mocks.geocode, places: mocks.places, reverse: mocks.reverse, nearest: mocks.nearest,
  },
  apiError: (_e, fallback) => fallback,
}));

// Leaflet is real in the map's own spec. Here it is a stand-in, so a drag can
// be produced on demand instead of simulated through a canvas jsdom does not
// paint.
const leaflet = vi.hoisted(() => {
  // Leaflet accepts [lat, lng] and answers with a LatLng object. The stand-in
  // does the same, so the component is written against the real contract.
  const asLatLng = (p) => (Array.isArray(p) ? { lat: p[0], lng: p[1] } : p);
  const marker = {
    handlers: {},
    latlng: { lat: -1.2867, lng: 36.8172 },
    on(name, fn) { marker.handlers[name] = fn; return marker; },
    setLatLng(latlng) { marker.latlng = asLatLng(latlng); return marker; },
    getLatLng() { return marker.latlng; },
    addTo() { return marker; },
  };
  const map = {
    handlers: {},
    on(name, fn) { map.handlers[name] = fn; return map; },
    setView: vi.fn(),
    getZoom: () => 12,
    getCenter: () => ({ lat: -1.2867, lng: 36.8172 }),
    invalidateSize: vi.fn(),
    remove: vi.fn(),
  };
  return {
    map: vi.fn(() => map),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    marker: vi.fn((position) => { marker.setLatLng(position); return marker; }),
    divIcon: vi.fn(() => ({})),
    __map: map,
    __marker: marker,
  };
});
vi.mock("leaflet", () => ({ default: leaflet }));

const LOCATION = {
  lat: KITENGELA.latitude, lng: KITENGELA.longitude, label: "Kitengela", radius_km: 15,
  search_radius_km: 15, layer: "town", source: "manual", interests: [], share_location: false,
  explainable: true,
  selected_latitude: KITENGELA.latitude, selected_longitude: KITENGELA.longitude,
  selected_label: "Kitengela", selected_source: "manual",
  current_latitude: null, current_longitude: null, current_accuracy_m: null,
  current_label: null, current_at: null,
};

const PLACE = (over = {}) => ({
  label: "Kawangware, Nairobi", detail: "Nairobi County, Kenya", kind: "estate",
  latitude: -1.2785, longitude: 36.7516, county: "Nairobi", town: "Nairobi",
  estate: "Kawangware", street: null, country: "Kenya", source: "osm", ...over,
});

/** A server that answers the way the real one does: what was sent changes,
 *  what was not sent stays. */
const server = (body) => {
  const next = { ...LOCATION, ...body };
  if ("search_radius_km" in body) next.radius_km = body.search_radius_km;
  if ("selected_latitude" in body) {
    const chosen = body.selected_latitude != null;
    next.lat = chosen ? body.selected_latitude : null;
    next.lng = chosen ? body.selected_longitude : null;
    next.label = chosen ? body.selected_label : null;
    next.source = chosen ? body.selected_source : "unset";
  } else if ("selected_label" in body) {
    // A new name for the point that is already there.
    next.label = body.selected_label;
  }
  return ok(next);
};

const grantDevice = (coords = { latitude: CBD.latitude, longitude: CBD.longitude, accuracy: 18 }) => {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: (done) => done({ coords }) },
  });
};
const refuseDevice = (code = 1) => {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: (_done, fail) => fail({ code }) },
  });
};

let store;

beforeEach(async () => {
  mocks.getLocation.mockReset().mockImplementation(() => ok(LOCATION));
  mocks.setLocation.mockReset().mockImplementation(server);
  mocks.geocode.mockReset().mockImplementation(() => ok({ lat: -0.095, lng: 34.77 }));
  mocks.places.mockReset().mockImplementation(() => ok({ places: [], remote: "unavailable" }));
  mocks.reverse.mockReset().mockImplementation(() => ok({
    label: "Nairobi Central, Nairobi", county: "Nairobi", town: "Nairobi",
    estate: "Nairobi Central", street: null, country: "Kenya",
  }));
  // The bundled gazetteer answers the same question with no network at all.
  mocks.nearest.mockReset().mockImplementation(() => ok({
    label: "Nairobi Central, Nairobi", county: "Nairobi", town: "Nairobi",
    estate: "Nairobi Central", street: null, country: "Kenya",
    source: "gazetteer", distance_km: 0.4,
  }));
  leaflet.__marker.handlers = {};
  leaflet.__map.handlers = {};
  grantDevice();
  noPermissionApi();
  store = (await import("@/stores/outsideStore")).useOutsideStore;
  store.setState({
    location: { ...LOCATION }, locationStatus: "ready", items: [], cursor: null,
    deviceSync: "idle", syncNote: null,
  });
});

afterEach(() => {
  try { localStorage.clear(); } catch { /* no storage in this env */ }
});

const renderBar = async () => {
  const { default: LocationBar } = await import("@/components/outside/LocationBar");
  return render(<MemoryRouter><LocationBar /></MemoryRouter>);
};

/* ── the store ─────────────────────────────────────────────────────────────── */

describe("where you are is not where you are looking", () => {
  it("records a device fix without moving the search", async () => {
    const result = await store.getState().requestGps();

    expect(result.ok).toBe(true);
    expect(result.device).toMatchObject({ lat: CBD.latitude, lng: CBD.longitude, accuracy_m: 18 });
    // One write, and it is the device fix. No `selected_*` in it at all.
    expect(mocks.setLocation).toHaveBeenCalledTimes(1);
    expect(mocks.setLocation.mock.calls[0][0]).toEqual({
      current_latitude: CBD.latitude, current_longitude: CBD.longitude,
      current_accuracy_m: 18, current_label: "Nairobi Central, Nairobi",
    });
    // The search location is still Kitengela, and the feed still looks there.
    const { location } = store.getState();
    expect(location.lat).toBe(KITENGELA.latitude);
    expect(location.selected_label).toBe("Kitengela");
    expect(location.current_latitude).toBe(CBD.latitude);
  });

  it("moves the search to the device only when asked to", async () => {
    const result = await store.getState().searchFromDevice();

    expect(result.ok).toBe(true);
    expect(mocks.setLocation).toHaveBeenCalledTimes(2);
    expect(mocks.setLocation.mock.calls[1][0]).toEqual({
      selected_latitude: CBD.latitude, selected_longitude: CBD.longitude,
      selected_label: "Nairobi Central, Nairobi", selected_source: "gps",
    });
    expect(store.getState().location.source).toBe("gps");
  });

  it("keeps the chosen area when the device refuses", async () => {
    refuseDevice(1);
    const result = await store.getState().searchFromDevice();

    expect(result).toEqual({ ok: false, reason: "denied" });
    expect(mocks.setLocation).not.toHaveBeenCalled();
    expect(store.getState().locationStatus).toBe("denied");
    expect(store.getState().location.selected_label).toBe("Kitengela");
  });

  it("names a device fix from the offline list when the geocoder cannot be reached", async () => {
    // This is the production failure: the street-level geocoder took longer
    // than the cap, so the fix used to be saved with no name at all and the
    // screen said "your device puts you somewhere".
    mocks.reverse.mockRejectedValue(new Error("offline"));
    const result = await store.getState().requestGps();

    expect(result.ok).toBe(true);
    expect(mocks.nearest).toHaveBeenCalledWith(CBD.latitude, CBD.longitude);
    expect(result.device.label).toBe("Nairobi Central, Nairobi");
    expect(mocks.setLocation.mock.calls[0][0].current_label).toBe("Nairobi Central, Nairobi");
  });

  it("lets the street-level geocoder improve on the offline name", async () => {
    mocks.reverse.mockImplementation(() => ok({ label: "Mama Ngina Street, Nairobi" }));
    const result = await store.getState().requestGps();

    expect(result.device.label).toBe("Mama Ngina Street, Nairobi");
  });

  it("keeps an unnamed point when neither source can name it", async () => {
    mocks.nearest.mockRejectedValue(new Error("offline"));
    mocks.reverse.mockRejectedValue(new Error("offline"));
    const result = await store.getState().requestGps();

    expect(result.ok).toBe(true);
    expect(result.device.label).toBeNull();
    expect(mocks.setLocation.mock.calls[0][0].current_label).toBeNull();
  });

  it("does not call a weeks-old fix your current location", async () => {
    const { locationLabel, locationExplain, locationStale } = await import("@/stores/outsideStore");
    const old = {
      ...LOCATION, source: "gps", label: null, lat: RUIRU.latitude, lng: RUIRU.longitude,
      selected_latitude: RUIRU.latitude, selected_longitude: RUIRU.longitude,
      selected_label: null, selected_source: "gps",
      current_latitude: RUIRU.latitude, current_longitude: RUIRU.longitude, current_at: WEEKS_AGO,
    };
    expect(locationStale(old)).toBe(true);
    expect(locationLabel(old)).toBe("Your last known location");
    expect(locationExplain(old)).toMatch(/from your device .* ago/i);

    const fresh = { ...old, current_at: JUST_NOW };
    expect(locationStale(fresh)).toBe(false);
    expect(locationLabel(fresh)).toBe("Your current location");
    // An area someone chose is never "stale" — it is a choice, not a fix.
    expect(locationStale({ ...LOCATION, current_at: WEEKS_AGO })).toBe(false);
  });

  it("changes the radius without sending either point", async () => {
    await store.getState().setLocation({ search_radius_km: 50 });
    expect(mocks.setLocation).toHaveBeenCalledWith({ search_radius_km: 50 });
    expect(store.getState().location.radius_km).toBe(50);
  });

  it("forgets the chosen area and keeps the device fix", async () => {
    store.setState({
      location: {
        ...LOCATION, current_latitude: CBD.latitude, current_longitude: CBD.longitude,
        current_label: "Nairobi Central, Nairobi",
      },
    });
    await store.getState().clearSelectedArea();
    expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: null, selected_longitude: null,
    });
    expect(store.getState().location.source).toBe("unset");
  });

  it("shows the new area at once, before the server answers", async () => {
    let release;
    mocks.setLocation.mockImplementation(() => new Promise((resolve) => { release = () => resolve(server({
      selected_latitude: CBD.latitude, selected_longitude: CBD.longitude,
      selected_label: "Nairobi Central", selected_source: "manual",
    })); }));
    const pending = store.getState().selectArea({
      latitude: CBD.latitude, longitude: CBD.longitude, label: "Nairobi Central",
    });
    expect(store.getState().location.label).toBe("Nairobi Central");
    expect(store.getState().locationStatus).toBe("saving");
    release();
    await pending;
    expect(store.getState().locationStatus).toBe("ready");
  });

  it("puts the previous area back when a save fails", async () => {
    mocks.setLocation.mockRejectedValue(new Error("500"));
    const saved = await store.getState().selectArea({
      latitude: CBD.latitude, longitude: CBD.longitude, label: "Nairobi Central",
    });
    expect(saved).toBeNull();
    expect(store.getState().location.label).toBe("Kitengela");
    expect(store.getState().locationStatus).toBe("error");
  });

  it("reads the two places out of one payload", async () => {
    const { selectedArea, deviceFix } = await import("@/stores/outsideStore");
    expect(selectedArea(LOCATION)).toMatchObject({ lat: KITENGELA.latitude, label: "Kitengela" });
    expect(deviceFix(LOCATION)).toBeNull();
    expect(deviceFix({ ...LOCATION, current_latitude: CBD.latitude, current_longitude: CBD.longitude }))
      .toMatchObject({ lat: CBD.latitude, lng: CBD.longitude });
    expect(selectedArea({ ...LOCATION, selected_latitude: null, selected_longitude: null })).toBeNull();
  });
});

/* ── a stale fix, brought up to date without asking ────────────────────────── */

describe("a fix from weeks ago is not where anyone is", () => {
  /** An "around me" search at `point`, last fixed at `at`. */
  const gpsAt = (point, at, label = "Nairobi Central, Nairobi") => ({
    ...LOCATION,
    source: "gps", lat: point.latitude, lng: point.longitude, label,
    selected_latitude: point.latitude, selected_longitude: point.longitude,
    selected_label: label, selected_source: "gps",
    current_latitude: point.latitude, current_longitude: point.longitude,
    current_accuracy_m: 30, current_label: label, current_at: at,
  });

  it("leaves a fresh fix alone", async () => {
    permission("granted");
    store.setState({ location: gpsAt(CBD, JUST_NOW) });
    const result = await store.getState().syncDeviceIfStale();

    expect(result).toEqual({ ok: false, reason: "fresh" });
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });

  it("never asks when the permission has not been given", async () => {
    permission("prompt");
    store.setState({ location: gpsAt(CBD, WEEKS_AGO) });
    const result = await store.getState().syncDeviceIfStale();

    expect(result).toEqual({ ok: false, reason: "not_granted" });
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });

  it("does nothing in a browser with no permissions API", async () => {
    noPermissionApi();
    store.setState({ location: gpsAt(CBD, WEEKS_AGO) });
    const result = await store.getState().syncDeviceIfStale();

    expect(result).toEqual({ ok: false, reason: "unavailable" });
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });

  it("follows the device when 'around me' was the search and the device has moved", async () => {
    permission("granted");
    grantDevice({ latitude: RUIRU.latitude, longitude: RUIRU.longitude, accuracy: 52 });
    store.setState({ location: gpsAt(CBD, WEEKS_AGO) });

    const result = await store.getState().syncDeviceIfStale();

    expect(result.ok).toBe(true);
    expect(result.moved).toBe(true);
    // The fix first, then the search — and the search is the device point.
    expect(mocks.setLocation.mock.calls[0][0]).toMatchObject({
      current_latitude: RUIRU.latitude, current_longitude: RUIRU.longitude,
    });
    expect(mocks.setLocation.mock.calls[1][0]).toEqual({
      selected_latitude: RUIRU.latitude, selected_longitude: RUIRU.longitude,
      selected_label: "Nairobi Central, Nairobi", selected_source: "gps",
    });
    expect(store.getState().location.lat).toBe(RUIRU.latitude);
    expect(store.getState().syncNote).toMatchObject({ label: "Nairobi Central, Nairobi" });
  });

  it("records the fix but leaves the search when the device is still in the same place", async () => {
    permission("granted");
    grantDevice({ latitude: CBD.latitude + 0.0002, longitude: CBD.longitude, accuracy: 20 });
    store.setState({ location: gpsAt(CBD, WEEKS_AGO) });

    const result = await store.getState().syncDeviceIfStale();

    expect(result).toMatchObject({ ok: true, moved: false });
    expect(mocks.setLocation).toHaveBeenCalledTimes(1);
    expect(store.getState().syncNote).toBeNull();
  });

  it("never moves a search someone chose by hand", async () => {
    permission("granted");
    grantDevice({ latitude: RUIRU.latitude, longitude: RUIRU.longitude, accuracy: 52 });
    // Kitengela was typed, and the device has not been heard from in weeks.
    store.setState({
      location: {
        ...LOCATION, current_latitude: CBD.latitude, current_longitude: CBD.longitude,
        current_at: WEEKS_AGO,
      },
    });

    const result = await store.getState().syncDeviceIfStale();

    expect(result).toMatchObject({ ok: true, moved: false });
    expect(mocks.setLocation).toHaveBeenCalledTimes(1);
    expect(store.getState().location.selected_label).toBe("Kitengela");
  });

  it("checks once per page load, however many screens ask", async () => {
    permission("granted");
    store.setState({ location: gpsAt(CBD, WEEKS_AGO) });
    await store.getState().syncDeviceIfStale();
    const second = await store.getState().syncDeviceIfStale();

    expect(second).toEqual({ ok: false, reason: "already_checked" });
  });

  it("names an unnamed 'around me' point from the offline list", async () => {
    // No permissions API at all: naming a point must not need the device.
    noPermissionApi();
    store.setState({ location: gpsAt(CBD, JUST_NOW, null) });

    await store.getState().syncDeviceIfStale();

    expect(mocks.nearest).toHaveBeenCalledWith(CBD.latitude, CBD.longitude);
    expect(mocks.setLocation).toHaveBeenCalledWith({ selected_label: "Nairobi Central, Nairobi" });
    expect(store.getState().location.label).toBe("Nairobi Central, Nairobi");
  });

  it("keeps the words someone chose for a point they chose", async () => {
    noPermissionApi();
    store.setState({ location: { ...LOCATION, label: null, selected_label: null } });

    await store.getState().syncDeviceIfStale();

    expect(mocks.nearest).not.toHaveBeenCalled();
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });

  it("drops a name that arrives after the point has moved", async () => {
    let release;
    mocks.nearest.mockImplementationOnce(() => new Promise((resolve) => {
      release = () => resolve(ok({ label: "Nairobi Central, Nairobi" }));
    }));
    noPermissionApi();
    store.setState({ location: gpsAt(CBD, JUST_NOW, null) });
    const running = store.getState().syncDeviceIfStale();
    // The list is slow, and meanwhile the person picks another area.
    store.setState({ location: { ...LOCATION } });
    release();
    await running;

    expect(mocks.setLocation).not.toHaveBeenCalled();
    expect(store.getState().location.label).toBe("Kitengela");
  });

  it("says nothing when the offline list does not know the point", async () => {
    mocks.nearest.mockImplementation(() => ok({ label: null, source: "gazetteer" }));
    noPermissionApi();
    store.setState({ location: gpsAt(CBD, JUST_NOW, null) });

    await store.getState().syncDeviceIfStale();

    expect(mocks.setLocation).not.toHaveBeenCalled();
  });
});

/* ── the place field ───────────────────────────────────────────────────────── */

describe("a place field offers a list", () => {
  const renderField = async (props = {}) => {
    const { default: PlaceField } = await import("@/components/location/PlaceField");
    const onPick = vi.fn();
    const onEnterText = vi.fn();
    // A controlled field: the parent holds what was typed, as every caller does.
    const Field = () => {
      const [value, setValue] = useState("");
      return (
        <PlaceField
          label="Your area"
          value={value}
          onChange={setValue}
          onPick={onPick}
          onEnterText={onEnterText}
          {...props}
        />
      );
    };
    const utils = render(<MemoryRouter><Field /></MemoryRouter>);
    return { ...utils, onPick, onEnterText };
  };

  it("lets the person choose, instead of guessing for them", async () => {
    mocks.places.mockImplementation(() => ok({
      places: [PLACE(), PLACE({ label: "Kawangware Stage, Nairobi", kind: "landmark", latitude: -1.279, longitude: 36.752 })],
      remote: "ok",
    }));
    const { onPick } = await renderField();
    fireEvent.change(screen.getByLabelText("Your area"), { target: { value: "Kawangware" } });

    const list = await screen.findByTestId("place-suggestions");
    expect(within(list).getAllByRole("option")).toHaveLength(2);
    expect(within(list).getByText("Kawangware, Nairobi")).toBeInTheDocument();
    expect(within(list).getByText("Estate")).toBeInTheDocument();
    expect(within(list).getByText("Landmark")).toBeInTheDocument();

    fireEvent.click(within(list).getByText("Kawangware, Nairobi"));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({
      label: "Kawangware, Nairobi", latitude: -1.2785, longitude: 36.7516, kind: "estate",
    }));
    expect(mocks.geocode).not.toHaveBeenCalled();
  });

  it("moves with the arrow keys and picks with Enter", async () => {
    mocks.places.mockImplementation(() => ok({
      places: [PLACE(), PLACE({ label: "Kawangware Stage, Nairobi", kind: "landmark" })], remote: "ok",
    }));
    const { onPick, onEnterText } = await renderField();
    const input = screen.getByLabelText("Your area");
    fireEvent.change(input, { target: { value: "Kawangware" } });
    await screen.findByTestId("place-suggestions");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ label: "Kawangware Stage, Nairobi" }));
    expect(onEnterText).not.toHaveBeenCalled();
  });

  it("hands over the raw text when nothing is highlighted", async () => {
    const { onPick, onEnterText } = await renderField();
    const input = screen.getByLabelText("Your area");
    fireEvent.change(input, { target: { value: "Kondele" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onEnterText).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("closes on Escape without choosing", async () => {
    mocks.places.mockImplementation(() => ok({ places: [PLACE()], remote: "ok" }));
    const { onPick } = await renderField();
    const input = screen.getByLabelText("Your area");
    fireEvent.change(input, { target: { value: "Kawangware" } });
    await screen.findByTestId("place-suggestions");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("place-suggestions")).not.toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("says why a street is missing when the geocoder cannot be reached", async () => {
    const { onEnterText } = await renderField();
    fireEvent.change(screen.getByLabelText("Your area"), { target: { value: "Mama Ngina" } });
    await waitFor(() => expect(screen.getByTestId("place-suggestions-empty"))
      .toHaveTextContent(/streets and landmarks need a connection/i));
    fireEvent.keyDown(screen.getByLabelText("Your area"), { key: "Enter" });
    expect(onEnterText).toHaveBeenCalled();
  });

  it("asks again a second later when the geocoder's slot was taken", async () => {
    mocks.places
      .mockImplementationOnce(() => ok({ places: [], remote: "throttled" }))
      .mockImplementation(() => ok({ places: [PLACE()], remote: "ok" }));
    await renderField();
    fireEvent.change(screen.getByLabelText("Your area"), { target: { value: "Kawangware" } });
    await waitFor(() => expect(screen.getByTestId("place-suggestions-empty"))
      .toHaveTextContent(/no match yet/i));
    expect(mocks.places).toHaveBeenCalledTimes(1);
    // The slot is taken, so the server answered from its offline list only. A
    // second later the field asks again, and this time the street is there.
    expect(await screen.findByTestId("place-suggestions", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(mocks.places).toHaveBeenCalledTimes(2);
  });
});

/* ── the location bar ──────────────────────────────────────────────────────── */

describe("the location bar", () => {
  it("saves the place a person picked as the search location", async () => {
    mocks.places.mockImplementation(() => ok({ places: [PLACE()], remote: "ok" }));
    await renderBar();
    fireEvent.change(screen.getByTestId("location-input"), { target: { value: "Kawangware" } });
    fireEvent.click(await screen.findByText("Kawangware, Nairobi"));

    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: -1.2785, selected_longitude: 36.7516,
      selected_label: "Kawangware, Nairobi", selected_source: "manual",
    }));
    expect(mocks.geocode).not.toHaveBeenCalled();
  });

  it("offers the recorded device fix without applying it", async () => {
    store.setState({
      location: {
        ...LOCATION, current_latitude: CBD.latitude, current_longitude: CBD.longitude,
        current_accuracy_m: 18, current_label: "Nairobi Central, Nairobi",
      },
    });
    await renderBar();

    const line = screen.getByTestId("device-fix");
    expect(line).toHaveTextContent("Your device puts you in Nairobi Central, Nairobi (±18 m)");
    // Nothing has moved yet: the search is still Kitengela.
    expect(mocks.setLocation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /look around there/i }));
    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: CBD.latitude, selected_longitude: CBD.longitude,
      selected_label: "Nairobi Central, Nairobi", selected_source: "gps",
    }));
  });

  it("says nothing about a device it has not heard from", async () => {
    await renderBar();
    expect(screen.queryByTestId("device-fix")).not.toBeInTheDocument();
  });

  it("names a moved pin and makes it the search point", async () => {
    await renderBar();
    fireEvent.click(screen.getByRole("button", { name: /^options$/i }));
    fireEvent.click(screen.getByTestId("pin-toggle"));
    // The map is fetched only when it is opened.
    expect(await screen.findByTestId("pin-picker")).toBeInTheDocument();

    // It opens on the chosen area, and the pin is where that area is.
    await waitFor(() => expect(leaflet.map).toHaveBeenCalled());
    expect(leaflet.__marker.latlng).toEqual({ lat: KITENGELA.latitude, lng: KITENGELA.longitude });

    // Drag it somewhere else.
    leaflet.__marker.setLatLng({ lat: -1.3, lng: 36.8 });
    leaflet.__marker.handlers.dragend();

    // The point is saved at once, under an honest name…
    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: -1.3, selected_longitude: 36.8,
      selected_label: "Dropped pin", selected_source: "manual",
    }));
    // …and the readable one follows when the geocoder answers.
    await waitFor(() => expect(mocks.reverse).toHaveBeenCalledWith(-1.3, 36.8));
    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_label: "Nairobi Central, Nairobi",
    }));
  });

  it("keeps a pin that could not be named", async () => {
    mocks.reverse.mockRejectedValue(new Error("offline"));
    await renderBar();
    fireEvent.click(screen.getByRole("button", { name: /^options$/i }));
    fireEvent.click(screen.getByTestId("pin-toggle"));
    await screen.findByTestId("pin-picker");
    await waitFor(() => expect(leaflet.__marker.handlers.dragend).toBeTypeOf("function"));
    leaflet.__marker.setLatLng({ lat: -1.3, lng: 36.8 });
    leaflet.__marker.handlers.dragend();

    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: -1.3, selected_longitude: 36.8,
      selected_label: "Dropped pin", selected_source: "manual",
    }));
    expect(mocks.setLocation).toHaveBeenCalledTimes(1);
  });

  it("does not let a late name rename a point the pin has already left", async () => {
    let release;
    mocks.reverse.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(ok({
      label: "First place", county: null, town: null, estate: null, street: null, country: "Kenya",
    })); }));
    await renderBar();
    fireEvent.click(screen.getByRole("button", { name: /^options$/i }));
    fireEvent.click(screen.getByTestId("pin-toggle"));
    await screen.findByTestId("pin-picker");
    await waitFor(() => expect(leaflet.__marker.handlers.dragend).toBeTypeOf("function"));

    leaflet.__marker.setLatLng({ lat: -1.3, lng: 36.8 });
    leaflet.__marker.handlers.dragend();
    await waitFor(() => expect(mocks.reverse).toHaveBeenCalledTimes(1));
    leaflet.__marker.setLatLng({ lat: -1.4, lng: 36.9 });
    leaflet.__marker.handlers.dragend();
    await waitFor(() => expect(mocks.setLocation).toHaveBeenCalledWith({
      selected_latitude: -1.4, selected_longitude: 36.9,
      selected_label: "Dropped pin", selected_source: "manual",
    }));

    release();
    await waitFor(() => expect(mocks.reverse).toHaveBeenCalledTimes(2));
    expect(mocks.setLocation).not.toHaveBeenCalledWith({ selected_label: "First place" });
  });
});

/* ── where a business is ───────────────────────────────────────────────────── */

describe("a vendor's place is parts", () => {
  const renderFields = async (initial) => {
    const { default: VendorLocationFields } = await import("@/components/vendor/VendorLocationFields");
    const patches = [];
    const Harness = () => {
      const [value, setValue] = useState(initial);
      return (
        <VendorLocationFields
          value={value}
          onChange={(patch) => {
            patches.push(patch);
            setValue((current) => ({ ...current, ...patch }));
          }}
        />
      );
    };
    const utils = render(<MemoryRouter><Harness /></MemoryRouter>);
    // `patches` is what the drawer would have been told; the last one wins.
    return { ...utils, state: { patches, get value() { return patches.reduce((v, p) => ({ ...v, ...p }), initial); } } };
  };

  it("fills county, town, estate and the pin from one picked place", async () => {
    mocks.places.mockImplementation(() => ok({ places: [PLACE()], remote: "ok" }));
    const { state } = await renderFields({
      place_query: "", county: "", town: "", estate: "", service_radius_km: "",
      physical_location: "", pin_lat: null, pin_lng: null, pin_changed: false,
    });
    fireEvent.change(screen.getByTestId("business-place"), { target: { value: "Kawangware" } });
    fireEvent.click(await screen.findByText("Kawangware, Nairobi"));

    expect(state.value).toMatchObject({
      county: "Nairobi", town: "Nairobi", estate: "Kawangware",
      pin_lat: -1.2785, pin_lng: 36.7516, pin_changed: true,
    });
  });

  it("sends the pin only when it was chosen here", async () => {
    const { vendorLocationPayload } = await import("@/components/vendor/VendorLocationFields");
    const typed = {
      county: " Kisumu ", town: "Kisumu", estate: "", service_radius_km: "15",
      physical_location: "", pin_lat: 1, pin_lng: 2, pin_changed: false,
    };
    expect(vendorLocationPayload(typed)).toEqual({
      physical_location: "", county: "Kisumu", town: "Kisumu", estate: "",
      service_radius_km: 15,
    });
    expect(vendorLocationPayload({ ...typed, pin_changed: true })).toMatchObject({
      geo_lat: 1, geo_lng: 2,
    });
    // 0 says "I have not said how far I serve"; an empty field clears it.
    expect(vendorLocationPayload({ ...typed, service_radius_km: "" }).service_radius_km).toBe(0);
  });
});
