# Chaya Calicut

A free PWA for finding tea spots and cafes in Kozhikode.
Plain HTML, CSS and JavaScript, with Leaflet + OpenStreetMap for the map.

## Files
- index.html: the page
- style.css: the look. Colours are at the top, under ":root"
- app.js: the map, the spot list, search suggestions, the Nearby filter
  (2 km by default, slider from 0.5 to 10 km), spot details with
  Directions and Share, and the drag-up list on phones
- vendor/leaflet/: the Leaflet map library, saved in the app so it
  works offline (version 1.9.4, unchanged)
- manifest.json: app name and icons, so it can be installed
- sw.js: service worker, so it opens fast and works offline
- data/spots.json: tea spots downloaded from OpenStreetMap
- data/my-spots.json: your own changes (verified, moved, hidden, added)
- tools/serve.py: runs the app on your Mac with edit mode
- tools/update-spots.py: downloads fresh OpenStreetMap data
- icons/: app icons
- config.js: Supabase settings for "Suggest a spot" (public key only)
- tools/supabase-setup.sql: creates the suggestions table
- vercel.json: tells Vercel not to cache sw.js, so updates reach phones

## Run it on your Mac (with edit mode)
1. Open Terminal (Cmd + Space, type Terminal, press Enter).
2. Go to the folder:
   cd ~/Downloads/chaya-calicut
3. Start the app with edit mode:
   python3 tools/serve.py
4. Open http://localhost:8000 in Chrome or Safari.
5. Press Ctrl + C in Terminal to stop it.

(The plain "python3 -m http.server 8000" still works too, but without
the edit buttons. That's also how the public Vercel site looks.)

## Verify, fix and add spots (edit mode)
With tools/serve.py running you'll see an "Edit mode" bar above the list,
and edit buttons on every spot:
- Mark verified: you've checked the spot in person. It gets a green
  pin and a tick, and verified spots are listed first.
- Move pin: drag the pin to the right place, then Save position.
- Edit details: name, area, what it's known for, hours, notes.
- Hide: for places that closed or aren't tea spots. Tick "Show hidden"
  to see them again and Unhide.
- + Add spot: tap the map where the spot is, fill in the name, save.

Every change is saved to data/my-spots.json (with a backup in
data/my-spots.json.bak). Downloading fresh OpenStreetMap data never
touches that file, so your work is safe. Deploy it with the rest of
the app so everyone sees your verified spots.

## Get real tea spots from OpenStreetMap
In Terminal, inside the chaya-calicut folder, run:

    python3 tools/update-spots.py

It downloads cafes and tea shops in Kozhikode from OpenStreetMap (free)
and replaces data/spots.json. Run it again any time to refresh.
Then refresh the browser with Cmd + Shift + R.

## Add a tea spot by hand (without edit mode)
Easiest is "+ Add spot" in edit mode. To do it by hand, add an entry
to the "added" list in data/my-spots.json:

    {
      "id": "my-spot-1",
      "name": "Name of the shop",
      "area": "Area name",
      "lat": 11.2588,
      "lng": 75.7804,
      "specialty": "What tea they're known for",
      "hours": "Opening hours",
      "notes": "Anything else"
    }

To get lat/lng: open openstreetmap.org, right-click the spot,
choose "Show address", and copy the two numbers.

## Tea spots and Cafes
The list has two tabs: Tea spots and Cafes. Each place has a "category"
("tea" or "cafe"). The download script picks it from the OpenStreetMap
tags and the name (chaya, chai, tea shop, sulaimani... means tea).
If a place is in the wrong tab, open it in edit mode, choose
Edit details, and change Type.

## Suggestions from visitors (Supabase, free)
On the live site, people can tap "+ Suggest a spot", put a pin where the
spot is (or use their location), and send its name. Suggestions wait in
a free Supabase database until you approve them on your Mac.

One-time setup:
1. Create a free account at supabase.com and a new project
   (region: Mumbai).
2. In the project, open SQL Editor, paste everything from
   tools/supabase-setup.sql, and click Run.
3. Open Settings > API Keys. Put the Project URL and the PUBLISHABLE
   key into config.js. These two are safe to be public.
4. Put the URL and the SECRET key into tools/supabase.json on your Mac:
       {"url": "https://xxxx.supabase.co", "secret_key": "sb_secret_..."}
   Never share the secret key or put it in config.js. tools/supabase.json
   is in .gitignore, so it never goes to GitHub.
5. Restart python3 tools/serve.py. The edit bar now shows a
   "Suggestions" button: Review opens a suggestion on the map so you can
   fix it and add it, or Reject it.

## How the app works for people
- Phones: the map fills the screen. The list sits in a sheet at the
  bottom: drag the little bar up for more list, down for more map.
- Laptops: the list is on the left, the map on the right.
- Tap a pin or a spot to see its details, Directions and Share.
- Share gives a link like yoursite/#spot=osm-node-123 that opens
  straight to that spot.
- Nearby (or the round target button) finds spots around you.

## After changing any file
Open sw.js and raise the number in CACHE_NAME (for example
chaya-v7 to chaya-v8), so phones that installed the app get the update.
