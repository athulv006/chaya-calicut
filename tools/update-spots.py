#!/usr/bin/env python3
"""
Download tea spots in Kozhikode from OpenStreetMap and save them to
data/spots.json.

Run it from the chaya-calicut folder:
    python3 tools/update-spots.py

It is free: it uses the public Overpass API (OpenStreetMap's data search).
OpenStreetMap data is open (ODbL licence) as long as we credit
"© OpenStreetMap contributors", which the app does.
"""

import json
import os
import subprocess
import sys
import urllib.parse
from datetime import date

# Box around Kozhikode city and nearby towns: south, west, north, east
BBOX = "11.10,75.70,11.45,75.98"

# What counts as a tea spot: cafes, tea shops, and places whose
# cuisine or name mentions tea / chaya / chai / sulaimani.
QUERY = f"""
[out:json][timeout:90];
(
  nwr["amenity"="cafe"]({BBOX});
  nwr["shop"="tea"]({BBOX});
  nwr["cuisine"~"tea|chai",i]({BBOX});
  nwr["name"~"tea|chaya|chaaya|chai|sulaimani",i]["amenity"~"restaurant|fast_food|cafe"]({BBOX});
);
out center tags;
"""

# Public, free Overpass servers. We try them one by one.
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

# Overpass servers ask apps to say who they are.
USER_AGENT = "ChayaCalicut/1.0 (tea spot finder, personal project)"

HERE = os.path.dirname(os.path.abspath(__file__))
OUTPUT = os.path.join(HERE, "..", "data", "spots.json")


def download():
    body = "data=" + urllib.parse.quote(QUERY)
    for url in SERVERS:
        print(f"Asking {url} ...")
        # curl comes with every Mac and handles certificates for us.
        # The last line of output is the HTTP status code.
        result = subprocess.run(
            [
                "curl", "-sS", "-m", "150",
                "-A", USER_AGENT,
                "-H", "Accept: application/json",
                "-X", "POST", "--data", body,
                "-w", "\n%{http_code}",
                url,
            ],
            capture_output=True,
        )
        text = result.stdout.decode("utf-8", "replace")
        content, _, status = text.rpartition("\n")
        if result.returncode == 0 and status == "200":
            try:
                return json.loads(content)
            except json.JSONDecodeError:
                print("  It answered, but not with map data.")
                continue
        error = result.stderr.decode("utf-8", "replace").strip()
        if error:
            print(f"  Failed: {error}")
        else:
            print(f"  Failed: the server answered with code {status}. {content.strip()[:150]}")
        print("  Trying the next one.")
    sys.exit("Could not reach any OpenStreetMap server. Copy everything above and send it to Claude.")


def area_of(tags):
    for key in ("addr:suburb", "addr:place", "addr:street", "addr:city"):
        if tags.get(key):
            return tags[key]
    return ""


def specialty_of(tags):
    if tags.get("shop") == "tea":
        return "Tea shop"
    cuisine = tags.get("cuisine", "")
    if cuisine:
        return cuisine.replace(";", ", ").replace("_", " ").capitalize()
    return "Cafe" if tags.get("amenity") == "cafe" else ""


def to_spots(data):
    spots = []
    seen = set()
    for el in data.get("elements", []):
        tags = el.get("tags", {})
        name = tags.get("name:en") or tags.get("name")
        if not name:
            continue  # skip places with no name
        lat = el.get("lat", el.get("center", {}).get("lat"))
        lng = el.get("lon", el.get("center", {}).get("lon"))
        if lat is None or lng is None:
            continue
        spot_id = f"osm-{el['type']}-{el['id']}"
        if spot_id in seen:
            continue
        seen.add(spot_id)
        spot = {
            "id": spot_id,
            "name": name,
            "area": area_of(tags),
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "specialty": specialty_of(tags),
            "hours": tags.get("opening_hours", ""),
            "source": "OpenStreetMap",
        }
        # Drop empty fields to keep the file tidy
        spots.append({k: v for k, v in spot.items() if v != ""})
    spots.sort(key=lambda s: s["name"].lower())
    return spots


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--from-file":
        with open(sys.argv[2], encoding="utf-8") as f:
            data = json.load(f)
    else:
        data = download()

    spots = to_spots(data)
    out = {
        "_source": "OpenStreetMap, via the Overpass API. © OpenStreetMap contributors, ODbL licence.",
        "_updated": date.today().isoformat(),
        "spots": spots,
    }
    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"Saved {len(spots)} tea spots to data/spots.json")


if __name__ == "__main__":
    main()
