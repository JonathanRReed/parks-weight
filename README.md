# Parks and Scale

https://pw.jonathanrreed.com/

![Yellowstone and Arches at the same scale](docs/compare.png)

Put two U.S. parks, monuments, forests or state parks side by side at the same scale. Map the places you've been, browse the field guide, and print them as art.

## Run locally

Serve this directory with a static HTTP server, then open `index.html`:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. There is no package install or build step.

## Files

- `index.html` and `style.css` hold the markup and all styling. Sandstone (light) and forest (dark) are two token sets at the top of `style.css`. `js/prefs.js` drives the Aa menu.
- `js/` is plain ES modules. `main.js` boots the app and routes by URL hash. `data.js` loads and indexes places. `plate.js` draws the comparison plate and is shared by the compare view, place sheet and print art. `usmap.js` is the clustered US map, `guide.js` the field guide, `art.js` the posters.
- `fonts/` holds the self-hosted Instrument Serif, Hanken Grotesk and OpenDyslexic files (OpenDyslexic's license sits beside it). Nothing loads from a third-party host.
- `parks.json` and `shapes.json` hold the 64 national parks. `lands.json` and `land-shapes.json` hold monuments, recreation areas, national forests, state forests and state parks, and load after first paint. `us-states.json` holds state outlines for the map.
- `404.html` is the not-found page. Cloudflare Pages serves it with a 404 status for any unknown path. It reuses the inline script from `index.html` byte for byte, so the one hash in `_headers` covers both.
- `scripts/check.mjs` checks the data and deploy inputs. See Checks below.

## Display settings

The Aa button opens a menu for theme (system, sandstone, forest) and typeface. Both are saved on the device and applied by a small script in `<head>` before first paint, so there is no flash.

- **Field guide** is the default pairing, Instrument Serif with Hanken Grotesk.
- **Classic** is a conventional reading stack: a system book serif for names and system sans for text.
- **OpenDyslexic** loads only when chosen.

Classic and OpenDyslexic drop italics and shrink the display sizes through the `--ital` and `--ds` tokens, because Instrument Serif is far narrower than either. Posters and downloads keep the Field guide fonts whatever is chosen.

## Search and sharing

Metadata lives in the `<head>` of `index.html`: title, description, canonical URL, Open Graph and Twitter tags, and JSON-LD that ties the app to its author on [jonathanrreed.com](https://jonathanrreed.com/). The app is one URL (views use the hash), so `sitemap.xml` lists one page. Bump its `lastmod` when you ship. `robots.txt` allows search and refuses model-training crawlers, matching the personal site. Icons are `favicon.svg`, `favicon.ico`, `apple-touch-icon.png` and `icon-192.png`/`icon-512.png` for `site.webmanifest`. The canonical address is https://pw.jonathanrreed.com/. If it changes, update it in `index.html`, `robots.txt`, `sitemap.xml` and the JSON-LD. The old GitHub Pages address redirects there from a line in the inline script.

## Deploying

The site runs on Cloudflare Pages at pw.jonathanrreed.com. The project is `parks-and-scale`.

When Bun is available, staging minifies the CSS and bundles the JavaScript into `js/main.js`. Older cached pages can still load the individual modules. Without Bun, staging copies the source files unchanged.

```bash
scripts/deploy.sh   # stages only the served files, then runs wrangler pages deploy
```

`_headers` sets security headers, a Content Security Policy and font caching. The policy allows the one inline script in `index.html` by its SHA-256 hash, so if you edit that script, recompute the hash and replace it in `_headers`:

```bash
python3 - <<'PY'
import re, hashlib, base64
html = open("index.html").read()
script = re.findall(r"<script>(.*?)</script>", html, re.S)[0]
print("sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode())
PY
```

To test the headers locally, run `npx wrangler pages dev "$(scripts/stage.sh)"`.

## Checks

```bash
node scripts/check.mjs
```

It needs Node and nothing else, and it runs on every pull request and push to `main` (`.github/workflows/check.yml`). It fails when a JSON file doesn't parse, `parks.json` and `shapes.json` name different parks, `lands.json` and `land-shapes.json` don't line up row for row, an id repeats, ranks within a kind don't follow acreage, a park description doesn't end on a full sentence, a park's km² doesn't match its acres, a place has no outline with area, the drawn area of a park, monument or recreation area outline is more than 15% off its label, a state park or state forest is drawn whole or as its largest cluster when the other choice would match its label, a state park or state forest has pieces more than 150 km apart, an executable inline script in a top-level HTML file doesn't match a hash in the `script-src` directive of `_headers`, or `scripts/stage.sh` copies a file that doesn't exist. The drawn area is what the plates draw: the check runs `js/layout.js`, the same rule that decides whether a far-flung place is drawn whole or as its largest cluster. Short allowlists at the top of the script name the parks, monuments and recreation areas whose outlines are known to disagree with their acreage, each with its recorded ratio, and the state park and state forest systems whose pieces really are far apart. An allowlisted place fails if its ratio moves more than 0.03 from that record.

## Rebuilding data

`rebuild_lands.py` regenerates the land files from public boundary services.

```bash
python3 rebuild_lands.py             # national forests, state forests, state parks
python3 rebuild_lands.py --federal   # then add national monuments and NPS recreation areas
python3 rebuild_lands.py --states    # state outlines for the US map
python3 scripts/nps_unit.py          # redraw the NPS units listed in the script from NPS boundaries
```

The plain run replaces `lands.json`, so run `--federal` after it. The script writes next to itself. `--federal` takes its outlines from PAD-US, then runs `scripts/nps_unit.py`, so the NPS outlines survive a rebuild. You can also run that script on its own. It keeps each row's id, so saved places still resolve. `python3 scripts/nps_unit.py --show CODE` prints one unit's encoded shape. Chiricahua's park shape is `--show CHIR --eps 0.0005`. Run `node scripts/check.mjs` after any rebuild.

## Data and limits

National park acreage is gross area from the NPS acreage report for March 31, 2023 (Listing of Acreage, column K). Everglades adds the park and Everglades Expansion rows, as the report says to. Chiricahua, a national park since October 20, 2026, uses 12,024.73 acres, the same in that report and the current one. New River Gorge is the one exception to park-only acreage: its outline is the whole park and preserve, so it uses the unit's 72,390.91 acres. Only about 7,021 acres are national park.

Visit counts are NPS recreation visits for 2025. Denali, Gates of the Arctic, Glacier Bay, Katmai, Lake Clark, Wrangell–St. Elias and Great Sand Dunes report one visit total for the park and preserve together, while their acreage is park only, so the place sheet skips visits per acre for them.

Monument and recreation area outlines start from PAD-US. For 80 NPS units, PAD-US was partial or too coarse, so `scripts/nps_unit.py` draws them from the NPS boundary instead. The script lists them. 75 are labeled with NPS gross acreage from the acreage report for September 30, 2026, which agrees with the boundary within 10%. For the other five, the acreage shown is the area of the NPS boundary as drawn, because the report gives a different figure: George Washington Birthplace 717.59 acres (report 654.19), Statue of Liberty 68.81 (58.38), Castle Clinton 1.27 (1.00), Lake Roosevelt 80,144.38 (100,390.31) and Missouri National Recreational River 68,413.20 (48,456.55). Monuments run by other agencies, such as BLM, keep PAD-US outlines and acreage, and for a few of them the two disagree. The check script names those. PAD-US also files some National Natural Landmarks as monuments. They aren't monuments, so the atlas leaves them out. Forest and state-park outlines use USFS administrative boundaries and USGS PAD-US. State park and state forest outlines come from PAD-US and can differ from the listed acreage. PAD-US files some same-named state parks and state forests as one record, such as the Clear Lake State Parks in California and Michigan. `scripts/name_collisions.py` keeps one place in each such record and labels it with the area drawn. It changed 9 records, and the other places that shared those names are not in the atlas. The script also removed 33 small state parks and state forests whose outlines collapsed to a line when simplified, so there was nothing to draw. Small islands are omitted from rendered outlines. Marine national monuments and Buck Island Reef are left out, because PAD-US reports only their land area and the sizes would mislead. `og.png` is the social preview image. It is a 1200 × 630 screenshot of `scripts/og.html`, which draws the plate with the site's own code. Retake it if the default pair or the plate changes.

A few park outlines don't match their acreage, because the NPS boundary file and the NPS acreage report disagree: Acadia is drawn at about 0.71 of its label, Wrangell–St. Elias at 1.26, Indiana Dunes at 1.21 and American Samoa, with every island unit, at 1.35. Use the maps for comparison, not precise boundary work.

Visited and saved places stay on the current device. This is not an official NPS, USFS, or USGS site.
