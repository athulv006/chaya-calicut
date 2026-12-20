// Chaya Calicut
// Shows tea spots from data/spots.json on an OpenStreetMap map, with a
// searchable list, a "Nearby" filter, spot details and directions.
// On phones the list lives in a bottom sheet you can drag up and down.
//
// Your own changes (verified spots, fixed pins, hidden spots, spots you
// added) live in data/my-spots.json and are applied on top of spots.json.
// Edit mode only appears when you run "python3 tools/serve.py" on your Mac.

// ---------- Settings ----------
const KOZHIKODE_CENTER = [11.2588, 75.7804]; // around Mananchira
const DEFAULT_ZOOM = 13;
const SPOT_ZOOM = 16;
const DEFAULT_RADIUS_KM = 2;
const MAX_RADIUS_KM = 10;
const MAX_SUGGESTIONS = 6;

// ---------- Small icons (inline SVG, so no extra files) ----------
const ICONS = {
  cup: (size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm12 1h1.5a2.5 2.5 0 0 1 0 5H16v-1.6h1.5a.9.9 0 0 0 0-1.8H16V10ZM3 20.2h14v1.3H3v-1.3Z"/></svg>`,
  directions: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M21.7 11.3 12.7 2.3a1 1 0 0 0-1.4 0l-9 9a1 1 0 0 0 0 1.4l9 9a1 1 0 0 0 1.4 0l9-9a1 1 0 0 0 0-1.4ZM14 14.5V12h-4v3H8v-4a1 1 0 0 1 1-1h5V7.5l3.5 3.5-3.5 3.5Z"/></svg>',
  check: (size = 14) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7 9.5 16.2Z"/></svg>`,
  share: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l.1.8-6.7 3.4a3 3 0 1 0 0 3.6l6.7 3.4L15 19a3 3 0 1 0 3-3Z"/></svg>',
};

// ---------- Page elements ----------
const $ = (id) => document.getElementById(id);
const panelEl = $("panel");
const handleEl = $("sheet-handle");
const listView = $("list-view");
const detailView = $("detail-view");
const detailBody = $("detail-body");
const statusEl = $("status");
const listEl = $("spot-list");
const emptyEl = $("empty");
const searchEl = $("search");
const clearBtn = $("search-clear");
const suggestionsEl = $("suggestions");
const radiusWrap = $("radius-wrap");
const radiusEl = $("radius");
const radiusValueEl = $("radius-value");
const locateBtn = $("locate-btn");
const segEls = document.querySelectorAll(".seg");
const nearbySeg = document.querySelector('.seg[data-mode="nearby"]');

const isPhoneLayout = () => window.matchMedia("(max-width: 859px)").matches;
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const canHover = window.matchMedia("(hover: hover)").matches;

// ---------- App state ----------
let allSpots = []; // each item: { key, spot, marker }
let mode = "all"; // "all" or "nearby"
let radiusKm = DEFAULT_RADIUS_KM;
let userLocation = null; // [lat, lng] once we know it
let userMarker = null;
let radiusCircle = null;
let selected = null; // the item whose details are open
let sheetState = "peek"; // phones only: "peek" or "full"

// Your own changes, from data/my-spots.json
let baseSpots = []; // spots from spots.json (OpenStreetMap)
let mySpots = { edits: {}, added: [] };
let category = localStorage.getItem("chaya-category") === "cafe" ? "cafe" : "tea"; // which tab
let editorOn = false; // true only with tools/serve.py on your Mac
let showHidden = false; // edit mode: also list spots you hid
let checking = false; // edit mode: walking through unchecked spots one by one
let moving = null; // edit mode: the item whose pin is being moved
let adding = false; // edit mode: waiting for a tap on the map
let suggestionsOn = false; // edit mode: Supabase is set up in tools/supabase.json
let suggesting = false; // public: the "Suggest a spot" form is open
let suggestMarker = null;

// "Suggest a spot" settings from config.js (empty = feature hidden)
const CONFIG = window.CHAYA_CONFIG || {};
const SUPABASE_URL = String(CONFIG.supabaseUrl || "").replace(/\/+$/, "");
const SUPABASE_KEY = String(CONFIG.supabaseKey || "");
const canSuggest = SUPABASE_URL.startsWith("https://") && SUPABASE_KEY.length > 20;

// ---------- Map ----------
const map = L.map("map", { zoomControl: false }).setView(KOZHIKODE_CENTER, DEFAULT_ZOOM);
L.control.zoom({ position: "bottomright" }).addTo(map);

L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

const pinIcon = L.divIcon({
  className: "tea-pin",
  html: `<span class="pin">${ICONS.cup(15)}</span>`,
  iconSize: [32, 32],
  iconAnchor: [16, 38],
});

// Cafes get their own pin colour
const cafePinIcon = L.divIcon({
  className: "tea-pin cafe",
  html: `<span class="pin">${ICONS.cup(15)}</span>`,
  iconSize: [32, 32],
  iconAnchor: [16, 38],
});

const cafeVerifiedPinIcon = L.divIcon({
  className: "tea-pin cafe verified",
  html: `<span class="pin">${ICONS.cup(15)}</span><span class="pin-check">${ICONS.check(10)}</span>`,
  iconSize: [32, 32],
  iconAnchor: [16, 38],
});

const verifiedPinIcon = L.divIcon({
  className: "tea-pin verified",
  html: `<span class="pin">${ICONS.cup(15)}</span><span class="pin-check">${ICONS.check(10)}</span>`,
  iconSize: [32, 32],
  iconAnchor: [16, 38],
});

const youIcon = L.divIcon({
  className: "you-dot",
  html: "<span></span>",
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

// ---------- Helpers ----------

// Escape text before putting it into HTML, so data can't break the page.
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

// Distance between two points on Earth in km (haversine formula).
function distanceKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatDistance(km) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// A free link to Google Maps for getting there. No API key needed, and
// nothing is copied from Google: we only open it.
// - A spot with a Google Maps link (pasted by you) opens that exact shop in
//   Google Maps; tap Directions there.
// - Every other spot gets one-tap directions straight to our pin (no name
//   search, so Google can't pick a different shop with the same name).
// - Spots without a link that you haven't verified show an "approximate"
//   note, because OpenStreetMap pins can be a little off.
function directionsUrl(spot) {
  const link = cleanMapsLink(spot.gmaps);
  if (link) return link;
  let url =
    "https://www.google.com/maps/dir/?api=1" +
    `&destination=${spot.lat},${spot.lng}` +
    "&travelmode=driving";
  if (userLocation) url += `&origin=${userLocation[0]},${userLocation[1]}`;
  return url;
}

// Accepts what Google Maps' Share button gives you (it may include the shop's
// name before the link) and returns just the link, or "" if it isn't a
// Google Maps link. Only https Google Maps addresses are allowed.
function cleanMapsLink(text) {
  if (!text || typeof text !== "string") return "";
  const found = text.match(/https:\/\/[^\s<>"']+/);
  if (!found) return "";
  let url;
  try {
    url = new URL(found[0]);
  } catch {
    return "";
  }
  const host = url.hostname.toLowerCase();
  const ok =
    host === "maps.app.goo.gl" ||
    (host === "goo.gl" && url.pathname.startsWith("/maps")) ||
    host === "maps.google.com" ||
    (/^(www\.)?google\.[a-z.]{2,6}$/.test(host) && url.pathname.startsWith("/maps"));
  return ok ? url.href : "";
}

// For spots that came from OpenStreetMap, a link to the original entry
function osmUrl(spot) {
  const m = /^osm-(node|way|relation)-(\d+)$/.exec(String(spot.id || ""));
  return m ? `https://www.openstreetmap.org/${m[1]}/${m[2]}` : null;
}

function spotKey(spot, index) {
  if (spot.id) return String(spot.id);
  const slug = String(spot.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "spot"}-${index}`;
}

function distanceTo(item) {
  return userLocation ? distanceKm(userLocation, [item.spot.lat, item.spot.lng]) : null;
}

let toastTimer = null;
function toast(message) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3000);
}

// ---------- Bottom sheet (phones) ----------
const TOPBAR_SPACE = 70; // room the floating search bar takes at the top

function sheetPositions() {
  const fullH = panelEl.offsetHeight;
  const peekH = Math.min(fullH, Math.max(240, Math.round(window.innerHeight * 0.42)));
  return { full: 0, peek: fullH - peekH, max: fullH - 110 };
}

function applySheetY(y) {
  const fullH = panelEl.offsetHeight;
  panelEl.style.transform = `translateY(${y}px)`;
  panelEl.style.setProperty("--sheet-hidden", `${y}px`);
  document.documentElement.style.setProperty("--sheet-visible", `${fullH - y}px`);
}

function setSheet(state) {
  if (!isPhoneLayout()) {
    document.documentElement.style.setProperty("--sheet-visible", "0px");
    return;
  }
  sheetState = state;
  applySheetY(sheetPositions()[state]);
  panelEl.classList.toggle("full", state === "full");
  handleEl.setAttribute("aria-expanded", String(state === "full"));
  handleEl.setAttribute("aria-label", state === "full" ? "Show more of the map" : "Show more of the list");
}

// How much of the screen bottom the sheet covers right now (phones)
function sheetVisiblePx() {
  if (!isPhoneLayout()) return 0;
  return panelEl.offsetHeight - sheetPositions()[sheetState];
}

// Drag the handle to move the sheet; a tap toggles it.
(function setupSheetDrag() {
  let startY = 0;
  let startPos = 0;
  let lastY = 0;
  let dragging = false;

  handleEl.addEventListener("pointerdown", (e) => {
    if (!isPhoneLayout()) return;
    dragging = true;
    startY = lastY = e.clientY;
    startPos = sheetPositions()[sheetState];
    panelEl.classList.add("dragging");
    handleEl.setPointerCapture(e.pointerId);
  });

  handleEl.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    lastY = e.clientY;
    const pos = sheetPositions();
    const y = Math.min(pos.max, Math.max(0, startPos + (lastY - startY)));
    applySheetY(y);
  });

  function finish() {
    if (!dragging) return;
    dragging = false;
    panelEl.classList.remove("dragging");
    const moved = lastY - startY;
    if (Math.abs(moved) < 6) {
      setSheet(sheetState === "full" ? "peek" : "full"); // a tap
    } else if (moved < -40) {
      setSheet("full");
    } else if (moved > 40) {
      setSheet("peek");
    } else {
      setSheet(sheetState);
    }
  }
  handleEl.addEventListener("pointerup", finish);
  handleEl.addEventListener("pointercancel", finish);

  // Keyboard: the handle is a button, so Enter / Space toggle it
  handleEl.addEventListener("click", (e) => {
    if (e.detail === 0) setSheet(sheetState === "full" ? "peek" : "full");
  });
})();

// Scrolling the list while the sheet is low pulls it up
listView.addEventListener("scroll", () => {
  if (isPhoneLayout() && sheetState === "peek" && listView.scrollTop > 24) setSheet("full");
});

// ---------- Moving the map ----------

// Fly to a point, keeping it in the part of the map you can actually see
// (not hidden under the search bar or the sheet).
function flyToPoint(latlng, zoom) {
  let target = L.latLng(latlng);
  if (isPhoneLayout()) {
    const h = map.getSize().y;
    const visibleCenter = (TOPBAR_SPACE + (h - sheetVisiblePx())) / 2;
    const shift = h / 2 - visibleCenter;
    const p = map.project(target, zoom).add([0, shift]);
    target = map.unproject(p, zoom);
  }
  if (reduceMotion()) map.setView(target, zoom);
  else map.flyTo(target, zoom, { duration: 0.6 });
}

function fitPadding() {
  if (!isPhoneLayout()) return { padding: [40, 40] };
  return {
    paddingTopLeft: [20, TOPBAR_SPACE + 10],
    paddingBottomRight: [20, sheetVisiblePx() + 10],
  };
}

function fitRadius() {
  if (!radiusCircle) return;
  if (isPhoneLayout() && sheetState === "full") setSheet("peek"); // so you can see the circle
  map.fitBounds(radiusCircle.getBounds(), fitPadding());
}

// ---------- Location ----------
function getLocation() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("This browser can't share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve([pos.coords.latitude, pos.coords.longitude]),
      (err) => {
        if (err.code === 1) {
          reject(new Error("Location is turned off for this site. Allow it in your browser settings, then tap Nearby again."));
        } else {
          reject(new Error("Couldn't find your location. Check that GPS is on and try again."));
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  });
}

function setLocating(busy) {
  nearbySeg.classList.toggle("busy", busy);
  locateBtn.classList.toggle("busy", busy);
  locateBtn.setAttribute("aria-busy", String(busy));
}

async function updateLocation() {
  userLocation = await getLocation();
  if (userMarker) userMarker.setLatLng(userLocation);
  else {
    userMarker = L.marker(userLocation, {
      icon: youIcon,
      keyboard: false,
      interactive: false,
      zIndexOffset: -100,
    }).addTo(map);
  }
  locateBtn.classList.add("active");
}

// ---------- Nearby radius circle ----------
function drawRadius() {
  if (radiusCircle) map.removeLayer(radiusCircle);
  radiusCircle = null;
  if (mode !== "nearby" || !userLocation) return;
  radiusCircle = L.circle(userLocation, {
    radius: radiusKm * 1000,
    color: "#5c3317",
    weight: 1.5,
    dashArray: "6 6",
    fillColor: "#d48a2c",
    fillOpacity: 0.08,
    interactive: false,
  }).addTo(map);
}

// ---------- Tea spot or cafe? ----------
// Spots downloaded with the newest tools/update-spots.py have a "category".
// For older data (or spots without one) we guess from the name.
const TEA_WORDS = /\btea\b|tea ?sho|tea ?stall|chaya|chaaya|chayakkada|\bchai\b|sulaimani|thattukada|\bt kada\b|canteen/i;

function categoryOf(spot) {
  if (spot.category === "tea" || spot.category === "cafe") return spot.category;
  if (TEA_WORDS.test(spot.name || "")) return "tea";
  if (/^tea shop$/i.test(spot.specialty || "")) return "tea";
  return "cafe";
}

const CATEGORY_WORDS = { tea: ["tea spot", "Tea spot"], cafe: ["cafe", "Cafe"] };

function setCategory(cat, { keepSearch = false } = {}) {
  if (cat !== "tea" && cat !== "cafe") return;
  category = cat;
  localStorage.setItem("chaya-category", cat);
  document.querySelectorAll(".cat-tab").forEach((t) => {
    const on = t.dataset.cat === cat;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", String(on));
  });
  if (!keepSearch && selected) closeDetail();
}

function updateCounts() {
  const n = { tea: 0, cafe: 0 };
  allSpots.forEach((i) => n[categoryOf(i.spot)]++);
  $("count-tea").textContent = n.tea;
  $("count-cafe").textContent = n.cafe;
}

document.querySelectorAll(".cat-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    setCategory(tab.dataset.cat);
    render();
    if (searchEl.value) updateSuggestions();
  });
});

// ---------- Filtering ----------
function searchQuery() {
  return searchEl.value.trim().toLowerCase();
}

function matchesSearch(spot, query) {
  if (!query) return true;
  const text = [spot.name, spot.area, spot.specialty].filter(Boolean).join(" ").toLowerCase();
  return text.includes(query);
}

function visibleSpots() {
  const query = searchQuery();
  let items = allSpots
    .map((item) => ({ ...item, distance: distanceTo(item) }))
    .filter((item) => categoryOf(item.spot) === category)
    .filter((item) => matchesSearch(item.spot, query));

  if (mode === "nearby" && userLocation) {
    items = items.filter((item) => item.distance <= radiusKm);
  }

  // Closest first when we know where you are; otherwise A to Z.
  // In "All spots", spots you've verified come first.
  const verifiedFirst = (a, b) =>
    mode === "all" ? Number(Boolean(b.spot.verified)) - Number(Boolean(a.spot.verified)) : 0;
  if (userLocation) items.sort((a, b) => verifiedFirst(a, b) || a.distance - b.distance);
  else items.sort((a, b) => verifiedFirst(a, b) || String(a.spot.name).localeCompare(String(b.spot.name)));
  return items;
}

// ---------- Empty and error messages ----------
function showEmpty({ icon, title, text, actions = [] }) {
  emptyEl.innerHTML =
    `<div class="empty-icon" aria-hidden="true">${icon}</div>` +
    `<h2>${escapeHtml(title)}</h2>` +
    (text ? `<p>${escapeHtml(text)}</p>` : "") +
    `<div class="empty-actions"></div>`;
  const box = emptyEl.querySelector(".empty-actions");
  actions.forEach((a) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = a.primary ? "btn btn-primary" : "btn";
    b.textContent = a.label;
    b.addEventListener("click", a.onClick);
    box.appendChild(b);
  });
  emptyEl.hidden = false;
  statusEl.classList.add("visually-hidden"); // the message above says it already
}

function hideEmpty() {
  emptyEl.hidden = true;
  emptyEl.innerHTML = "";
  statusEl.classList.remove("visually-hidden");
}

// ---------- The list ----------
function render() {
  const items = visibleSpots();
  const shown = new Set(items.map((i) => i.marker));

  // Show only the markers that are in the list (plus the open one)
  allSpots.forEach(({ marker }) => {
    const keep = shown.has(marker) || (selected && selected.marker === marker);
    if (keep && !map.hasLayer(marker)) marker.addTo(map);
    else if (!keep && map.hasLayer(marker)) map.removeLayer(marker);
  });

  listEl.innerHTML = "";
  statusEl.classList.remove("error");
  const query = searchEl.value.trim();

  items.forEach((item) => {
    const { spot } = item;
    const meta = [spot.area, spot.specialty].filter(Boolean).join(" · ");
    const li = document.createElement("li");
    li.className = "spot-item" + (spot.hidden ? " is-hidden" : "");
    li.dataset.key = item.key;
    if (selected && selected.key === item.key) li.classList.add("selected");
    li.innerHTML =
      `<button type="button" class="spot-main">` +
      `<span class="spot-badge" aria-hidden="true">${ICONS.cup()}</span>` +
      `<span class="spot-info">` +
      `<span class="spot-name">${escapeHtml(spot.name)}${verifiedMark(spot)}</span>` +
      (spot.hidden ? `<span class="spot-meta hidden-tag">Hidden from the app</span>` : "") +
      (meta ? `<span class="spot-meta">${escapeHtml(meta)}</span>` : "") +
      `</span>` +
      (item.distance != null
        ? `<span class="spot-distance">${formatDistance(item.distance)}</span>`
        : "") +
      `</button>` +
      `<a class="spot-go" href="${directionsUrl(spot)}" target="_blank" rel="noopener" ` +
      `aria-label="Directions to ${escapeHtml(spot.name)}" title="Directions">${ICONS.directions}</a>`;

    li.querySelector(".spot-main").addEventListener("click", () => openDetail(item));
    if (canHover) {
      li.addEventListener("mouseenter", () => markerEl(item)?.classList.add("hover"));
      li.addEventListener("mouseleave", () => markerEl(item)?.classList.remove("hover"));
    }
    listEl.appendChild(li);
  });

  // Status line and empty states
  const [word, Word] = CATEGORY_WORDS[category];
  updateCounts();
  if (allSpots.length === 0) {
    statusEl.textContent = "";
    showEmpty({
      icon: "☕",
      title: "No tea spots yet",
      text: "Add spots to data/spots.json and they'll show up here.",
    });
  } else if (items.length === 0 && mode === "nearby") {
    statusEl.textContent = `No ${word}s within ${radiusKm} km`;
    const bigger = Math.min(MAX_RADIUS_KM, radiusKm < 5 ? 5 : MAX_RADIUS_KM);
    const actions = [];
    if (query) {
      actions.push({ label: "Clear search", primary: true, onClick: clearSearch });
    } else if (radiusKm < MAX_RADIUS_KM) {
      actions.push({ label: `Look within ${bigger} km`, primary: true, onClick: () => setRadius(bigger, true) });
    }
    actions.push({ label: `Show all ${word}s`, onClick: () => { setMode("all"); render(); } });
    showEmpty({
      icon: "📍",
      title: query ? `Nothing nearby matches “${query}”` : `No ${word}s this close`,
      text: query
        ? "Clear the search, or look at every spot in the city."
        : "Try a bigger distance, or look at every spot in the city.",
      actions,
    });
  } else if (items.length === 0) {
    statusEl.textContent = "No matches";
    showEmpty({
      icon: "🔍",
      title: `No spots match “${query}”`,
      text: `Check the spelling, or look in ${category === "tea" ? "Cafes" : "Tea spots"}.`,
      actions: [
        { label: "Clear search", primary: true, onClick: clearSearch },
        {
          label: `Look in ${category === "tea" ? "Cafes" : "Tea spots"}`,
          onClick: () => { setCategory(category === "tea" ? "cafe" : "tea"); render(); },
        },
      ],
    });
  } else {
    hideEmpty();
    let text = plural(items.length, word);
    const nVerified = items.filter((i) => i.spot.verified).length;
    if (nVerified && mode === "all" && !query) text += ` (${nVerified} verified)`;
    if (mode === "nearby") text += ` within ${radiusKm} km, closest first`;
    else if (query) text += ` matching “${query}”`;
    else if (userLocation) text += ", closest first";
    statusEl.textContent = text;
  }
}

function markerEl(item) {
  return item.marker.getElement && item.marker.getElement();
}

// ---------- Spot details ----------
function openDetail(item, { fly = true } = {}) {
  if (categoryOf(item.spot) !== category) {
    setCategory(categoryOf(item.spot), { keepSearch: true });
    render();
  }
  const prev = selected;
  selected = item;
  if (prev && prev !== item) {
    markerEl(prev)?.classList.remove("selected");
    prev.marker.setZIndexOffset(0);
  }
  if (!map.hasLayer(item.marker)) item.marker.addTo(map);
  markerEl(item)?.classList.add("selected");
  item.marker.setZIndexOffset(1000);

  const { spot } = item;
  const dist = distanceTo(item);
  const facts = [];
  if (spot.specialty) facts.push(["☕", "Known for", spot.specialty]);
  if (spot.hours) facts.push(["🕒", "Hours", spot.hours]);
  if (dist != null) facts.push(["📍", "Distance", `${formatDistance(dist)} from you`]);
  if (spot.notes) facts.push(["📝", "Notes", spot.notes]);

  const osm = osmUrl(spot);
  detailBody.innerHTML =
    `<h2 id="detail-name">${escapeHtml(spot.name)}</h2>` +
    (spot.area ? `<p class="detail-area">${escapeHtml(spot.area)}</p>` : "") +
    `<p class="detail-cat">${categoryOf(spot) === "tea" ? "☕ Tea spot" : "🥐 Cafe"}</p>` +
    (spot.verified
      ? `<p class="verified-pill">${ICONS.check(14)} Verified: we've checked this spot</p>`
      : "") +
    `<div class="detail-actions">` +
    `<a class="btn btn-primary" href="${directionsUrl(spot)}" target="_blank" rel="noopener">${ICONS.directions} Directions</a>` +
    `<button type="button" class="btn" id="share-btn">${ICONS.share} Share</button>` +
    `</div>` +
    (cleanMapsLink(spot.gmaps)
      ? `<p class="maps-note">Opens this shop in Google Maps. Tap Directions there.</p>`
      : spot.verified || spot.mine
        ? ""
        : `<p class="approx-note">Location is approximate: this spot hasn't been checked yet, so look for the shop when you get close.</p>`) +
    (facts.length
      ? `<ul class="facts">` +
        facts
          .map(
            ([icon, label, value]) =>
              `<li><span class="fact-icon" aria-hidden="true">${icon}</span>` +
              `<span><span class="fact-label">${label}</span>` +
              `<span class="fact-value">${escapeHtml(value)}</span></span></li>`
          )
          .join("") +
        `</ul>`
      : "") +
    (osm && !spot.verified
      ? `<p class="detail-source">From OpenStreetMap, not checked yet. Something wrong? <a href="${osm}" target="_blank" rel="noopener">Fix it there</a>.</p>`
      : "") +
    (editorOn ? editorPanelHtml(item) : "");

  $("share-btn").addEventListener("click", () => shareSpot(item));
  if (editorOn) wireEditorPanel(item);

  listView.hidden = true;
  detailView.hidden = false;
  detailView.scrollTop = 0;
  setSheet("peek");
  detailView.focus({ preventScroll: true });
  history.replaceState(null, "", `#spot=${encodeURIComponent(item.key)}`);

  if (fly) flyToPoint([spot.lat, spot.lng], Math.max(map.getZoom(), SPOT_ZOOM));
}

function closeDetail() {
  if (!selected) return;
  if (moving) stopMoving(false);
  const item = selected;
  selected = null;
  markerEl(item)?.classList.remove("selected");
  item.marker.setZIndexOffset(0);
  detailView.hidden = true;
  listView.hidden = false;
  history.replaceState(null, "", location.pathname + location.search);
  render();
  // Put keyboard focus back on the spot you came from
  const btn = listEl.querySelector(`li[data-key="${CSS.escape(item.key)}"] .spot-main`);
  if (btn) {
    btn.focus({ preventScroll: true });
    const li = btn.parentElement;
    if (li.offsetTop < listView.scrollTop || li.offsetTop > listView.scrollTop + listView.clientHeight - 80) {
      listView.scrollTop = li.offsetTop - 80;
    }
  }
}

async function shareSpot(item) {
  const url = `${location.origin}${location.pathname}#spot=${encodeURIComponent(item.key)}`;
  const title = `${item.spot.name} · Chaya Calicut`;
  try {
    if (navigator.share) {
      await navigator.share({ title, text: `Let's get chaya at ${item.spot.name}`, url });
    } else {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    }
  } catch (err) {
    if (err && err.name !== "AbortError") toast("Couldn't share this spot");
  }
}

$("detail-back").addEventListener("click", () => {
  if (suggesting) cancelSuggest();
  else if (newSpotMarker) cancelAdding();
  else {
    checking = false;
    closeDetail();
  }
});

function openFromHash() {
  const m = /^#spot=(.+)$/.exec(location.hash);
  if (!m) return;
  const key = decodeURIComponent(m[1]);
  const item = allSpots.find((i) => i.key === key);
  if (item) openDetail(item);
}

// ---------- Search suggestions ----------
let activeSuggestion = -1;
let currentSuggestions = [];

function highlight(text, query) {
  const i = query ? text.toLowerCase().indexOf(query) : -1;
  if (i === -1) return escapeHtml(text);
  return (
    escapeHtml(text.slice(0, i)) +
    `<mark>${escapeHtml(text.slice(i, i + query.length))}</mark>` +
    escapeHtml(text.slice(i + query.length))
  );
}

function updateSuggestions() {
  const query = searchQuery();
  activeSuggestion = -1;
  searchEl.removeAttribute("aria-activedescendant");

  if (!query) {
    currentSuggestions = [];
  } else {
    // Names that start with the text come first, then names with a word
    // starting with it, then names containing it, then area / tea matches.
    const scored = [];
    allSpots.forEach((item) => {
      const name = String(item.spot.name).toLowerCase();
      let score = null;
      if (name.startsWith(query)) score = 0;
      else if (name.split(/\s+/).some((w) => w.startsWith(query))) score = 1;
      else if (name.includes(query)) score = 2;
      else if (matchesSearch(item.spot, query)) score = 3;
      if (score !== null) scored.push({ item, score });
    });
    // Spots in the open tab come first, then the other tab
    const other = (i) => Number(categoryOf(i.spot) !== category);
    scored.sort(
      (a, b) =>
        other(a.item) - other(b.item) ||
        a.score - b.score ||
        String(a.item.spot.name).localeCompare(String(b.item.spot.name))
    );
    currentSuggestions = scored.slice(0, MAX_SUGGESTIONS).map((s) => s.item);
  }

  suggestionsEl.innerHTML = "";
  currentSuggestions.forEach((item, index) => {
    const li = document.createElement("li");
    li.id = `sugg-${index}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    const sub = [categoryOf(item.spot) === "tea" ? "Tea spot" : "Cafe", item.spot.area, item.spot.specialty]
      .filter(Boolean)
      .join(" · ");
    li.innerHTML =
      `<span class="sugg-icon" aria-hidden="true">${ICONS.cup()}</span>` +
      `<span class="sugg-text"><span class="sugg-name">${highlight(String(item.spot.name), query)}${verifiedMark(item.spot)}</span>` +
      (sub ? `<span class="sugg-area">${escapeHtml(sub)}</span>` : "") +
      `</span>`;
    // mousedown (not click) so it fires before the search box loses focus
    li.addEventListener("mousedown", (e) => {
      e.preventDefault();
      chooseSuggestion(index);
    });
    suggestionsEl.appendChild(li);
  });

  const open = currentSuggestions.length > 0;
  suggestionsEl.hidden = !open;
  searchEl.setAttribute("aria-expanded", String(open));
}

function hideSuggestions() {
  suggestionsEl.hidden = true;
  searchEl.setAttribute("aria-expanded", "false");
  searchEl.removeAttribute("aria-activedescendant");
}

function chooseSuggestion(index) {
  const item = currentSuggestions[index];
  if (!item) return;
  searchEl.value = item.spot.name;
  clearBtn.hidden = false;
  hideSuggestions();
  // Make sure the chosen spot is listed even if it's outside "Nearby"
  if (mode === "nearby" && userLocation && distanceTo(item) > radiusKm) setMode("all");
  if (categoryOf(item.spot) !== category) setCategory(categoryOf(item.spot), { keepSearch: true });
  render();
  searchEl.blur();
  openDetail(item);
}

function moveActive(step) {
  const options = suggestionsEl.querySelectorAll("li");
  if (options.length === 0) return;
  activeSuggestion = (activeSuggestion + step + options.length) % options.length;
  options.forEach((li, i) => {
    const on = i === activeSuggestion;
    li.classList.toggle("active", on);
    li.setAttribute("aria-selected", String(on));
    if (on) li.scrollIntoView({ block: "nearest" });
  });
  searchEl.setAttribute("aria-activedescendant", `sugg-${activeSuggestion}`);
}

function clearSearch() {
  searchEl.value = "";
  clearBtn.hidden = true;
  hideSuggestions();
  render();
  searchEl.focus();
}

searchEl.addEventListener("input", () => {
  clearBtn.hidden = searchEl.value === "";
  if (selected) closeDetail();
  updateSuggestions();
  render();
});

searchEl.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (suggestionsEl.hidden) updateSuggestions();
    moveActive(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    moveActive(-1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (!suggestionsEl.hidden && currentSuggestions.length) {
      chooseSuggestion(activeSuggestion >= 0 ? activeSuggestion : 0);
    } else {
      hideSuggestions();
      searchEl.blur(); // closes the phone keyboard so you can see results
    }
  } else if (e.key === "Escape") {
    if (!suggestionsEl.hidden) {
      e.stopPropagation();
      hideSuggestions();
    }
  }
});

searchEl.addEventListener("blur", hideSuggestions);
searchEl.addEventListener("focus", updateSuggestions);
clearBtn.addEventListener("click", clearSearch);

// ---------- All / Nearby ----------
function setMode(newMode) {
  mode = newMode;
  segEls.forEach((s) => {
    const on = s.dataset.mode === mode;
    s.classList.toggle("active", on);
    s.setAttribute("aria-checked", String(on));
  });
  radiusWrap.hidden = mode !== "nearby";
  drawRadius();
}

let locating = false;
async function showNearby() {
  if (locating) return;
  locating = true;
  setLocating(true);
  statusEl.classList.remove("error");
  statusEl.textContent = "Finding your location…";
  try {
    await updateLocation();
  } catch (err) {
    setLocating(false);
    locating = false;
    setMode("all");
    render();
    statusEl.textContent = err.message;
    statusEl.classList.add("error");
    return;
  }
  setLocating(false);
  locating = false;
  if (selected) closeDetail();
  setMode("nearby");
  render();
  setSheet("peek");
  fitRadius();
}

function setRadius(km, fit) {
  radiusKm = km;
  radiusEl.value = String(km);
  radiusValueEl.textContent = `${km} km`;
  radiusEl.setAttribute("aria-valuetext", `${km} kilometres`);
  drawRadius();
  render();
  if (fit) fitRadius();
}

segEls.forEach((seg) => {
  seg.addEventListener("click", () => {
    if (seg.dataset.mode === "nearby") showNearby();
    else {
      setMode("all");
      render();
    }
  });
});

// Arrow keys move between "All spots" and "Nearby" (like radio buttons)
document.querySelector(".segmented").addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  const next = mode === "all" ? nearbySeg : segEls[0];
  next.focus();
  next.click();
});

locateBtn.addEventListener("click", showNearby);
radiusEl.addEventListener("input", () => setRadius(Number(radiusEl.value), false));
radiusEl.addEventListener("change", fitRadius);

// Escape closes the open spot
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && selected) closeDetail();
});

// Tapping empty map closes the open spot (phones get more map back)
map.on("click", (e) => {
  if (suggesting && suggestMarker) {
    suggestMarker.setLatLng(e.latlng);
    return;
  }
  if (newSpotMarker && !adding) {
    newSpotMarker.setLatLng(e.latlng); // move the new pin while filling the form
    return;
  }
  if (adding) {
    placeNewSpot(e.latlng);
    return;
  }
  if (moving) return; // finish moving with Save or Cancel
  if (selected) closeDetail();
});

// ---------- Offline notice ----------
function updateOnline() {
  $("offline-banner").hidden = navigator.onLine;
}
window.addEventListener("online", updateOnline);
window.addEventListener("offline", updateOnline);
updateOnline();

// The page itself never scrolls (only the list does). If a browser nudges it,
// for example when moving focus with the Tab key, put it back.
window.addEventListener("scroll", () => {
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
});

// ---------- Screen size changes ----------
let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (isPhoneLayout()) setSheet(sheetState);
    else {
      panelEl.style.transform = "";
      setSheet(sheetState);
    }
    map.invalidateSize();
  }, 100);
});

// ---------- Verified badge ----------
function verifiedMark(spot) {
  return spot.verified
    ? ` <span class="verified-mark" title="Verified" aria-label="Verified">${ICONS.check(11)}</span>`
    : "";
}

// =========================================================
// Edit mode (only on your Mac, with "python3 tools/serve.py")
// =========================================================

// Save data/my-spots.json through tools/serve.py
async function saveMySpots(message) {
  try {
    const response = await fetch("api/my-spots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mySpots),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    if (message) toast(message);
    return true;
  } catch (err) {
    console.error("Save failed:", err);
    toast("Couldn't save. Is tools/serve.py still running?");
    return false;
  }
}

// Change one spot and save. Spots you added are changed in "added";
// OpenStreetMap spots get an entry in "edits" (by their id).
async function updateSpot(item, changes, message) {
  const spot = item.spot;
  if (spot.mine) {
    const own = mySpots.added.find((s) => s.id === spot.id);
    if (own) Object.assign(own, changes);
  } else if (spot.id) {
    mySpots.edits[spot.id] = { ...(mySpots.edits[spot.id] || {}), ...changes };
  } else {
    toast("This spot has no id, so it can't be changed here. Edit data/spots.json instead.");
    return;
  }
  const ok = await saveMySpots(message);
  if (!ok) return;
  refreshAfterEdit(spot.id);
  // While checking, a spot that's now verified or hidden is done: go to the next one
  if (checking && (changes.verified === true || changes.hidden === true)) {
    openNextToCheck(item.key, spot.name);
  }
}

// Rebuild pins and list, and reopen the spot you were looking at
function refreshAfterEdit(id) {
  const wasOpen = Boolean(selected);
  selected = null;
  buildSpots();
  render();
  const item = allSpots.find((i) => i.spot.id === id);
  if (wasOpen && item) openDetail(item, { fly: false });
  else if (wasOpen) {
    detailView.hidden = true;
    listView.hidden = false;
    history.replaceState(null, "", location.pathname + location.search);
  }
}

function editorPanelHtml(item) {
  const { spot } = item;
  return (
    `<section class="editor" aria-label="Edit this spot">` +
    `<h3>Edit mode <span>only you see this</span></h3>` +
    (checking ? checkBarHtml(item) : "") +
    `<div class="editor-actions">` +
    `<button type="button" class="btn ${spot.verified ? "" : "btn-verify"}" data-act="verify">` +
    (spot.verified ? "Remove verified" : `${ICONS.check(16)} ${checking ? "Looks right" : "Mark verified"}`) +
    `</button>` +
    `<button type="button" class="btn" data-act="move">Move pin</button>` +
    `<button type="button" class="btn" data-act="details">Edit details</button>` +
    (spot.mine
      ? `<button type="button" class="btn btn-danger" data-act="delete">Delete</button>`
      : spot.hidden
      ? `<button type="button" class="btn" data-act="unhide">Unhide</button>`
      : `<button type="button" class="btn btn-danger" data-act="hide">Hide</button>`) +
    `</div>` +
    `<div class="editor-slot"></div>` +
    `<p class="editor-hint">` +
    (spot.mine
      ? "You added this spot."
      : "Hide a spot that has closed or isn't a tea spot. Changes are saved to data/my-spots.json.") +
    `</p>` +
    `</section>`
  );
}

function wireEditorPanel(item) {
  const panel = detailBody.querySelector(".editor");
  if (!panel) return;
  const on = (act, fn) => panel.querySelector(`[data-act="${act}"]`)?.addEventListener("click", fn);
  on("verify", () =>
    updateSpot(item, { verified: !item.spot.verified }, item.spot.verified ? "Removed verified" : "Marked as verified ✓")
  );
  on("move", () => startMoving(item));
  on("skip", () => openNextToCheck(item.key, item.spot.name));
  on("stop-check", stopChecking);
  on("details", () => showDetailsForm(item));
  on("hide", () => {
    if (confirm(`Hide "${item.spot.name}" from the app?\nYou can unhide it later in edit mode.`)) {
      updateSpot(item, { hidden: true }, "Hidden. Tick “Show hidden” to see it again.");
    }
  });
  on("unhide", () => updateSpot(item, { hidden: false }, "Back in the app"));
  on("delete", async () => {
    if (!confirm(`Delete "${item.spot.name}"? This spot was added by you.`)) return;
    mySpots.added = mySpots.added.filter((s) => s.id !== item.spot.id);
    if (await saveMySpots("Deleted")) refreshAfterEdit(null);
  });
}

// ----- Check spots one by one -----
// Spots that still need checking, in the open tab, A to Z
function spotsToCheck() {
  return allSpots.filter((i) => !i.spot.verified && !i.spot.hidden && categoryOf(i.spot) === category);
}

// Google Maps search for the shop, to compare its name and place with ours.
// It's only a link: nothing is copied from Google.
function compareUrl(spot) {
  const q = [spot.name, spot.area, "Kozhikode"].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function checkBarHtml(item) {
  const list = spotsToCheck();
  const left = list.length;
  return (
    `<div class="check-bar">` +
    `<p><strong>Checking spots</strong> · ${left} left in ${category === "tea" ? "Tea spots" : "Cafes"}</p>` +
    `<p class="check-help">Is the name right, and is the pin on the shop? ` +
    `<a href="${compareUrl(item.spot)}" target="_blank" rel="noopener">Compare on Google Maps ↗</a></p>` +
    `<div class="editor-actions">` +
    `<button type="button" class="btn btn-small" data-act="skip">Skip →</button>` +
    `<button type="button" class="btn btn-small" data-act="stop-check">Stop checking</button>` +
    `</div></div>`
  );
}

function openNextToCheck(afterKey, afterName = "") {
  const list = spotsToCheck();
  if (list.length === 0) {
    checking = false;
    toast(`All ${category === "tea" ? "tea spots" : "cafes"} are checked 🎉`);
    if (selected) closeDetail();
    return;
  }
  // The next spot alphabetically after the one you were on (or the first one).
  // Same-named spots are kept in a fixed order by their id.
  let next = list[0];
  if (afterKey) {
    const byName = (a, b) =>
      String(a.spot.name).localeCompare(String(b.spot.name)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const order = allSpots.filter((i) => categoryOf(i.spot) === category).sort(byName);
    let pos = order.findIndex((i) => i.key === afterKey);
    if (pos === -1) {
      // The spot was just hidden, so it's no longer in the list: find where it was by name
      const fake = { key: afterKey, spot: { name: afterName } };
      pos = order.findIndex((i) => byName(i, fake) > 0) - 1;
      if (pos < -1) pos = order.length - 1;
    }
    const todo = new Set(list.map((i) => i.key));
    for (let n = 1; n <= order.length; n++) {
      const cand = order[(pos + n) % order.length];
      if (todo.has(cand.key) && cand.key !== afterKey) {
        next = cand;
        break;
      }
    }
  }
  if (selected) {
    // close quietly so the next one opens fresh
    markerEl(selected)?.classList.remove("selected");
    selected.marker.setZIndexOffset(0);
    selected = null;
  }
  openDetail(next, { fly: false });
  flyToPoint([next.spot.lat, next.spot.lng], 18);
}

function startChecking() {
  checking = true;
  if (mode === "nearby") setMode("all");
  openNextToCheck(null);
}

function stopChecking() {
  checking = false;
  if (selected) {
    const item = selected;
    openDetail(item, { fly: false }); // redraw without the checking bar
  }
}

// ----- Move a pin -----
function startMoving(item) {
  moving = item;
  item.marker.dragging.enable();
  markerEl(item)?.classList.add("moving");
  const slot = detailBody.querySelector(".editor-slot");
  slot.innerHTML =
    `<div class="editor-box">` +
    `<p><strong>Drag the pin</strong> to the right place on the map, then save.</p>` +
    `<div class="editor-actions">` +
    `<button type="button" class="btn btn-primary" data-move="save">Save position</button>` +
    `<button type="button" class="btn" data-move="cancel">Cancel</button>` +
    `</div></div>`;
  slot.querySelector('[data-move="save"]').addEventListener("click", () => stopMoving(true));
  slot.querySelector('[data-move="cancel"]').addEventListener("click", () => stopMoving(false));
  flyToPoint([item.spot.lat, item.spot.lng], Math.max(map.getZoom(), 17));
}

function stopMoving(save) {
  const item = moving;
  if (!item) return;
  moving = null;
  item.marker.dragging.disable();
  markerEl(item)?.classList.remove("moving");
  if (save) {
    const ll = item.marker.getLatLng();
    updateSpot(item, { lat: round6(ll.lat), lng: round6(ll.lng) }, "New position saved");
  } else {
    item.marker.setLatLng([item.spot.lat, item.spot.lng]);
    const slot = detailBody.querySelector(".editor-slot");
    if (slot) slot.innerHTML = "";
  }
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;

// ----- Edit details / add a new spot -----
const FIELDS = [
  ["name", "Name", "Name of the shop"],
  ["area", "Area", "e.g. Mananchira, Beach Road"],
  ["specialty", "Known for", "e.g. Sulaimani, ginger chaya"],
  ["hours", "Hours", "e.g. 6 AM to 10 PM"],
  ["notes", "Notes", "Anything worth knowing"],
  ["gmaps", "Google Maps link", "Paste the shop's Share link from Google Maps"],
];

function detailsFormHtml(spot, submitLabel) {
  const cat = spot.name ? categoryOf(spot) : category;
  return (
    `<form class="editor-box editor-form">` +
    `<label><span>Type</span><select name="category">` +
    `<option value="tea"${cat === "tea" ? " selected" : ""}>☕ Tea spot</option>` +
    `<option value="cafe"${cat === "cafe" ? " selected" : ""}>🥐 Cafe</option>` +
    `</select></label>` +
    FIELDS.map(
      ([key, label, hint]) =>
        `<label><span>${label}${key === "name" ? " *" : ""}</span>` +
        `<input name="${key}" value="${escapeHtml(spot[key] || "")}" placeholder="${escapeHtml(hint)}"` +
        `${key === "name" ? " required" : ""} autocomplete="off" /></label>`
    ).join("") +
    `<div class="editor-actions">` +
    `<button type="submit" class="btn btn-primary">${submitLabel}</button>` +
    `<button type="button" class="btn" data-form="cancel">Cancel</button>` +
    `</div></form>`
  );
}

// Returns null (and says why) if the Google Maps link isn't valid
function readForm(form) {
  const out = {};
  FIELDS.forEach(([key]) => (out[key] = form.elements[key].value.trim()));
  out.category = form.elements.category.value;
  if (out.gmaps) {
    out.gmaps = cleanMapsLink(out.gmaps);
    if (!out.gmaps) {
      toast("That isn't a Google Maps link. In Google Maps, open the shop, tap Share, then Copy link.");
      form.elements.gmaps.focus();
      return null;
    }
  }
  return out;
}

function showDetailsForm(item) {
  const slot = detailBody.querySelector(".editor-slot");
  slot.innerHTML = detailsFormHtml(item.spot, "Save details");
  const form = slot.querySelector("form");
  form.elements.name.focus();
  form.querySelector('[data-form="cancel"]').addEventListener("click", () => (slot.innerHTML = ""));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fields = readForm(form);
    if (fields) updateSpot(item, fields, "Details saved");
  });
}

let newSpotMarker = null;

function startAdding() {
  if (selected) closeDetail();
  adding = true;
  document.body.classList.add("adding");
  toast(`Tap the map where the ${category === "tea" ? "tea spot" : "cafe"} is`);
  if (isPhoneLayout()) setSheet("peek");
}

function cancelAdding() {
  adding = false;
  document.body.classList.remove("adding");
  if (newSpotMarker) map.removeLayer(newSpotMarker);
  newSpotMarker = null;
  detailView.hidden = true;
  listView.hidden = false;
}

// prefill: details from a suggestion you're reviewing (edit mode)
function placeNewSpot(latlng, prefill = null) {
  adding = false;
  document.body.classList.remove("adding");
  if (newSpotMarker) map.removeLayer(newSpotMarker);
  newSpotMarker = L.marker(latlng, { icon: verifiedPinIcon, draggable: true }).addTo(map);

  listView.hidden = true;
  detailView.hidden = false;
  detailBody.innerHTML =
    (prefill
      ? `<h2 id="detail-name">Review suggestion</h2>` +
        `<p class="detail-area">Check the name and drag the pin if needed, then add it to the app.</p>`
      : `<h2 id="detail-name">Add a ${category === "tea" ? "tea spot" : "cafe"}</h2>` +
        `<p class="detail-area">Drag the pin if it's not quite right. New spots are marked verified.</p>`) +
    `<section class="editor">${detailsFormHtml(prefill || {}, prefill ? "Approve and add" : "Add spot")}</section>`;
  const form = detailBody.querySelector("form");
  form.elements.name.focus();
  form.querySelector('[data-form="cancel"]').addEventListener("click", cancelAdding);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ll = newSpotMarker.getLatLng();
    const fields = readForm(form);
    if (!fields) return;
    const spot = prefill
      ? { id: `my-${Date.now()}`, ...fields, lat: round6(ll.lat), lng: round6(ll.lng), source: "suggestion" }
      : { id: `my-${Date.now()}`, ...fields, lat: round6(ll.lat), lng: round6(ll.lng), verified: true };
    Object.keys(spot).forEach((k) => spot[k] === "" && delete spot[k]);
    mySpots.added.push(spot);
    if (await saveMySpots(prefill ? "Approved and added ✓" : "Spot added ✓")) {
      if (prefill && prefill.suggestionId) await setSuggestionStatus(prefill.suggestionId, "approved");
      map.removeLayer(newSpotMarker);
      newSpotMarker = null;
      selected = null;
      buildSpots();
      render();
      const item = allSpots.find((i) => i.spot.id === spot.id);
      if (item) openDetail(item, { fly: false });
    } else {
      mySpots.added.pop();
    }
  });
}

// The bar at the top of the list in edit mode
function setupEditorBar() {
  if ($("editor-bar")) return;
  const bar = document.createElement("div");
  bar.id = "editor-bar";
  bar.className = "editor-bar";
  bar.innerHTML =
    `<span class="editor-bar-title">Edit mode</span>` +
    `<label class="editor-toggle"><input type="checkbox" id="show-hidden" /> Show hidden</label>` +
    (suggestionsOn
      ? `<button type="button" class="btn btn-small" id="review-btn">Suggestions <span class="cat-count" id="sugg-count"></span></button>`
      : "") +
    `<button type="button" class="btn btn-small" id="check-btn">Check spots</button>` +
    `<button type="button" class="btn btn-primary btn-small" id="add-spot">+ Add spot</button>`;
  listView.insertBefore(bar, listView.firstChild);
  $("check-btn").addEventListener("click", startChecking);
  if (suggestionsOn) {
    $("review-btn").addEventListener("click", showSuggestions);
    refreshSuggestionCount();
  }
  $("add-spot").addEventListener("click", startAdding);
  $("show-hidden").addEventListener("change", (e) => {
    showHidden = e.target.checked;
    selected = null;
    buildSpots();
    render();
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && adding) cancelAdding();
});

// ----- Reviewing suggestions (edit mode, needs tools/supabase.json) -----
let pendingSuggestions = [];

async function fetchSuggestions() {
  const r = await fetch("api/suggestions", { cache: "no-store" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "HTTP " + r.status);
  pendingSuggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
  return pendingSuggestions;
}

async function refreshSuggestionCount() {
  try {
    await fetchSuggestions();
    const el = $("sugg-count");
    if (el) el.textContent = pendingSuggestions.length || "";
  } catch (err) {
    console.error("Couldn't load suggestions:", err);
  }
}

async function setSuggestionStatus(id, status) {
  try {
    const r = await fetch(`api/suggestions/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    pendingSuggestions = pendingSuggestions.filter((x) => x.id !== id);
    const el = $("sugg-count");
    if (el) el.textContent = pendingSuggestions.length || "";
    return true;
  } catch (err) {
    console.error(err);
    toast("Couldn't update the suggestion. Is tools/serve.py still running?");
    return false;
  }
}

async function showSuggestions() {
  if (selected) closeDetail();
  listView.hidden = true;
  detailView.hidden = false;
  detailBody.innerHTML = `<h2 id="detail-name">Suggestions</h2><p class="detail-area">Loading…</p>`;
  try {
    await fetchSuggestions();
  } catch (err) {
    detailBody.innerHTML =
      `<h2 id="detail-name">Suggestions</h2>` +
      `<p class="detail-area">Couldn't load them: ${escapeHtml(err.message)}</p>`;
    return;
  }
  renderSuggestions();
}

function renderSuggestions() {
  if (pendingSuggestions.length === 0) {
    detailBody.innerHTML =
      `<h2 id="detail-name">Suggestions</h2>` +
      `<p class="detail-area">No new suggestions right now. 🎉</p>`;
    return;
  }
  detailBody.innerHTML =
    `<h2 id="detail-name">Suggestions</h2>` +
    `<p class="detail-area">${plural(pendingSuggestions.length, "spot")} waiting for you. ` +
    `Review opens it on the map so you can fix it before adding.</p>` +
    `<ul class="sugg-review">` +
    pendingSuggestions
      .map(
        (x) =>
          `<li data-id="${escapeHtml(x.id)}">` +
          `<span class="spot-name">${escapeHtml(x.name)}</span>` +
          `<span class="spot-meta">${x.category === "cafe" ? "🥐 Cafe" : "☕ Tea spot"}` +
          (x.area ? ` · ${escapeHtml(x.area)}` : "") +
          ` · ${escapeHtml(new Date(x.created_at).toLocaleDateString())}</span>` +
          (x.notes ? `<span class="spot-meta">“${escapeHtml(x.notes)}”</span>` : "") +
          `<span class="editor-actions">` +
          `<button type="button" class="btn btn-primary btn-small" data-sugg="review">Review</button>` +
          `<button type="button" class="btn btn-small btn-danger" data-sugg="reject">Reject</button>` +
          `</span></li>`
      )
      .join("") +
    `</ul>`;
  detailBody.querySelectorAll(".sugg-review li").forEach((li) => {
    const x = pendingSuggestions.find((s) => s.id === li.dataset.id);
    li.querySelector('[data-sugg="review"]').addEventListener("click", () => {
      setCategory(x.category === "cafe" ? "cafe" : "tea", { keepSearch: true });
      render();
      placeNewSpot(L.latLng(x.lat, x.lng), {
        suggestionId: x.id,
        name: x.name,
        area: x.area || "",
        notes: x.notes || "",
        gmaps: cleanMapsLink(x.gmaps || x.notes),
        category: x.category,
      });
      flyToPoint([x.lat, x.lng], 17);
    });
    li.querySelector('[data-sugg="reject"]').addEventListener("click", async () => {
      if (!confirm(`Reject "${x.name}"?`)) return;
      if (await setSuggestionStatus(x.id, "rejected")) {
        toast("Rejected");
        renderSuggestions();
      }
    });
  });
}

// =========================================================
// Suggest a spot (the public site, saved to Supabase)
// =========================================================
function setupSuggestButton() {
  if (!canSuggest || $("suggest-btn")) return;
  // Sits next to "All spots / Nearby", so it's easy to find
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "suggest-btn";
  btn.className = "btn btn-small suggest-btn";
  btn.textContent = "+ Suggest a spot";
  const seg = document.querySelector(".filters .segmented");
  seg.insertAdjacentElement("afterend", btn);
  btn.addEventListener("click", startSuggest);
}

// Kozhikode area (same limits as the database)
const inArea = (ll) => ll.lat >= 11.0 && ll.lat <= 11.6 && ll.lng >= 75.6 && ll.lng <= 76.1;

function startSuggest() {
  if (selected) closeDetail();
  suggesting = true;
  const start = userLocation ? L.latLng(userLocation) : map.getCenter();
  suggestMarker = L.marker(start, {
    icon: category === "cafe" ? cafePinIcon : pinIcon,
    draggable: true,
    zIndexOffset: 2000,
  }).addTo(map);

  listView.hidden = true;
  detailView.hidden = false;
  detailBody.innerHTML =
    `<h2 id="detail-name">Suggest a spot</h2>` +
    `<p class="detail-area">We'll check it and add it to the map.</p>` +
    `<form class="editor-box editor-form suggest-form" novalidate>` +
    `<div class="where">` +
    `<p><strong>Where is it?</strong> Use your location if you're there now, or drag the pin / tap the map.</p>` +
    `<button type="button" class="btn" id="use-location">📍 Use my location</button>` +
    `</div>` +
    `<label><span>Name *</span><input name="name" required maxlength="80" autocomplete="off" placeholder="Name of the shop" /></label>` +
    `<label><span>Type</span><select name="category">` +
    `<option value="tea"${category === "tea" ? " selected" : ""}>☕ Tea spot</option>` +
    `<option value="cafe"${category === "cafe" ? " selected" : ""}>🥐 Cafe</option>` +
    `</select></label>` +
    `<label><span>Area</span><input name="area" maxlength="80" autocomplete="off" placeholder="e.g. Beach Road" /></label>` +
    `<label><span>Why is it good?</span><input name="notes" maxlength="300" autocomplete="off" placeholder="e.g. Best sulaimani near the beach" /></label>` +
    `<label><span>Google Maps link (optional)</span><input name="gmaps" maxlength="500" autocomplete="off" inputmode="url" placeholder="In Google Maps: Share, then Copy link" /></label>` +
    // Hidden field that only spam bots fill in
    `<label class="hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off" /></label>` +
    `<p class="form-error" role="alert" hidden></p>` +
    `<div class="editor-actions">` +
    `<button type="submit" class="btn btn-primary">Send suggestion</button>` +
    `<button type="button" class="btn" data-form="cancel">Cancel</button>` +
    `</div></form>`;
  setSheet("peek");
  flyToPoint(start, Math.max(map.getZoom(), 16));

  const form = detailBody.querySelector("form");
  const errorEl = form.querySelector(".form-error");
  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  };
  form.elements.category.addEventListener("change", () =>
    suggestMarker.setIcon(form.elements.category.value === "cafe" ? cafePinIcon : pinIcon)
  );
  form.querySelector('[data-form="cancel"]').addEventListener("click", cancelSuggest);
  $("use-location").addEventListener("click", async () => {
    const btn = $("use-location");
    btn.disabled = true;
    btn.textContent = "Finding you…";
    try {
      await updateLocation();
      suggestMarker.setLatLng(userLocation);
      flyToPoint(userLocation, 17);
      btn.textContent = "📍 Pin moved to you";
    } catch (err) {
      showError(err.message);
      btn.textContent = "📍 Use my location";
    }
    btn.disabled = false;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    if (form.elements.website.value) return; // a bot
    const name = form.elements.name.value.trim();
    const ll = suggestMarker.getLatLng();
    if (name.length < 2) return showError("Please type the name of the shop.");
    if (!inArea(ll)) return showError("That pin is outside Kozhikode. Move it to the spot.");
    const gmapsRaw = form.elements.gmaps.value.trim();
    const gmaps = cleanMapsLink(gmapsRaw);
    if (gmapsRaw && !gmaps)
      return showError("That isn't a Google Maps link. In Google Maps, open the shop, tap Share, then Copy link.");
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Sending…";
    const ok = await sendSuggestion({
      name,
      category: form.elements.category.value,
      area: form.elements.area.value.trim() || null,
      notes: form.elements.notes.value.trim() || null,
      gmaps: gmaps || null,
      lat: round6(ll.lat),
      lng: round6(ll.lng),
    });
    if (ok) {
      detailBody.innerHTML =
        `<h2 id="detail-name">Thank you! ☕</h2>` +
        `<p class="detail-area">We got your suggestion for “${escapeHtml(name)}”. ` +
        `It'll show up on the map once we've checked it.</p>` +
        `<div class="detail-actions"><button type="button" class="btn btn-primary" id="suggest-done">Back to the map</button></div>`;
      $("suggest-done").addEventListener("click", cancelSuggest);
    } else {
      submit.disabled = false;
      submit.textContent = "Send suggestion";
      showError(navigator.onLine ? "Couldn't send it. Please try again in a moment." : "You're offline. Try again when you have internet.");
    }
  });
  form.elements.name.focus({ preventScroll: true });
}

async function sendSuggestion(row) {
  const headers = {
    apikey: SUPABASE_KEY,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };
  // Older "anon" keys also go in the Authorization header
  if (!SUPABASE_KEY.startsWith("sb_")) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  try {
    const send = (body) =>
      fetch(`${SUPABASE_URL}/rest/v1/suggestions`, { method: "POST", headers, body: JSON.stringify(body) });
    let r = await send(row);
    // If the database doesn't have the gmaps column yet, send without it
    // (the link goes into the notes instead, if it fits)
    if (!r.ok && row.gmaps && (r.status === 400 || r.status === 404)) {
      const { gmaps, ...rest } = row;
      const notes = [rest.notes, gmaps].filter(Boolean).join(" ");
      if (notes.length <= 300) rest.notes = notes;
      r = await send(rest);
    }
    return r.ok;
  } catch (err) {
    console.error("Suggestion failed:", err);
    return false;
  }
}

function cancelSuggest() {
  suggesting = false;
  if (suggestMarker) map.removeLayer(suggestMarker);
  suggestMarker = null;
  detailView.hidden = true;
  listView.hidden = false;
}

// ---------- Load the spots ----------
function showLoading() {
  hideEmpty();
  statusEl.classList.remove("error");
  statusEl.textContent = "Loading tea spots…";
  listEl.innerHTML =
    '<li class="skeleton" aria-hidden="true"><span></span><span></span></li>'.repeat(3);
}

// Fetch a JSON file; returns null if it isn't there (for optional files)
async function fetchJson(url, optional) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) {
    if (optional) return null;
    throw new Error("HTTP " + response.status);
  }
  return response.json();
}

const validSpot = (s) => s && s.name && typeof s.lat === "number" && typeof s.lng === "number";

// Apply your changes (my-spots.json) on top of the OpenStreetMap spots,
// then make a pin for each spot.
function buildSpots() {
  const edits = mySpots.edits || {};
  const merged = baseSpots
    .map((spot) => (spot.id && edits[spot.id] ? { ...spot, ...edits[spot.id] } : spot))
    .concat((mySpots.added || []).map((spot) => ({ ...spot, mine: true })))
    .filter(validSpot)
    .filter((spot) => !spot.hidden || (editorOn && showHidden));

  allSpots.forEach(({ marker }) => map.removeLayer(marker));
  allSpots = merged.map((spot, index) => {
    const marker = L.marker([spot.lat, spot.lng], {
      icon:
        categoryOf(spot) === "cafe"
          ? spot.verified ? cafeVerifiedPinIcon : cafePinIcon
          : spot.verified ? verifiedPinIcon : pinIcon,
      title: spot.name,
      alt: spot.name,
      riseOnHover: true,
      opacity: spot.hidden ? 0.45 : 1,
    });
    const item = { key: spotKey(spot, index), spot, marker };
    marker.on("click", () => {
      if (adding || moving) return;
      openDetail(item);
    });
    // Leaflet rebuilds the pin when it's re-added; keep it highlighted
    marker.on("add", () => {
      if (selected && selected.key === item.key) markerEl(item)?.classList.add("selected");
    });
    if (canHover) {
      marker.bindTooltip(escapeHtml(spot.name), { direction: "top", offset: [0, -36] });
    }
    return item;
  });
}

async function loadSpots() {
  showLoading();
  try {
    const [data, mine, editor] = await Promise.all([
      fetchJson("data/spots.json", false),
      fetchJson("data/my-spots.json", true).catch(() => null),
      // Edit mode only exists on your own computer (tools/serve.py)
      ["localhost", "127.0.0.1"].includes(location.hostname)
        ? fetch("api/editor", { cache: "no-store" })
            .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
            .catch(() => null)
        : null,
    ]);
    baseSpots = Array.isArray(data.spots) ? data.spots : [];
    if (mine && typeof mine === "object") {
      mySpots = {
        ...mine,
        edits: mine.edits && typeof mine.edits === "object" ? mine.edits : {},
        added: Array.isArray(mine.added) ? mine.added : [],
      };
    }
    editorOn = Boolean(editor && editor.editor);
    suggestionsOn = Boolean(editor && editor.suggestions);
    if (editorOn) setupEditorBar();
    else setupSuggestButton();

    buildSpots();
    render();
    openFromHash();
  } catch (err) {
    console.error("Could not load spots:", err);
    listEl.innerHTML = "";
    statusEl.textContent = "";
    showEmpty({
      icon: "⚠️",
      title: "Couldn't load tea spots",
      text: navigator.onLine
        ? "Something went wrong while loading. Please try again."
        : "You're offline and the spots aren't saved on this device yet.",
      actions: [{ label: "Try again", primary: true, onClick: loadSpots }],
    });
  }
}

window.addEventListener("hashchange", openFromHash);

setSheet("peek");
setCategory(category);
loadSpots();

// ---------- Service worker (installable, offline-friendly PWA) ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => console.error("Service worker failed:", err));
  });
}
