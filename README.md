# apps-home

One front door for every app in the house. Each app lives in this repo under
`apps/<name>/`, and an always-on Mac deploys it to `https://<name>.apps.home`.
The portal at `https://apps.home` lists everything, and `https://admin.apps.home`
shows deploy status. One of the apps, the **App Builder**, turns a plain-English
description into a new app with Gemini and puts it live.

```
phone / laptop / TV
   │  DNS: router hands out the Mac as DNS server
   ▼
appshome dns ── *.apps.home → Mac's LAN IP, everything else → router / 1.1.1.1
   │
   ▼
Caddy :443 (HTTPS with its own local CA)
   ├── apps.home, admin.apps.home ─────► appshome serve (portal, admin, APIs)
   ├── <name>.apps.home (static) ──────► live/<name>/ files  (+ /_api/* → appshome)
   ├── <name>.apps.home (proxied) ─────► your own backend somewhere on the LAN
   └── <name>.apps.home (link) ────────► redirect to the URL
```

`appshome serve` checks the repo every minute. Each app folder is hashed;
changed apps are built (if they have a build step) into a new release and
swapped in atomically. If a build fails, the previous version keeps running.

## Adding an app

Make a folder under `apps/` with an `app.yaml` and push to `main`. The folder
name is the subdomain (lowercase letters, digits and dashes).

```yaml
title: Groceries                 # portal card title (required)
description: One shared shopping list for the whole house.
kind: static                     # static | hybrid | proxied | link
icon: /icon.svg                  # path inside the app, or an https URL
tags: [family, food]
private: false                   # true: requires the admin password
hidden: false                    # true: works but isn't listed on the portal

# static / hybrid
build: npm ci && npm run build   # optional; runs in a copy of the folder
output: dist                     # folder to serve (default: the app folder)

# hybrid (static files + your API) and proxied (your backend serves everything)
upstream: http://192.168.0.20:8000
api_prefix: /api                 # hybrid only
health_path: /healthz
upstream_insecure: false         # accept a self-signed upstream certificate

# link (portal card + redirect, e.g. a router or NAS admin page)
url: http://192.168.0.1/
```

Folders starting with `.` or `_` are ignored. `apps/groceries` is a
hand-written example, `apps/router` is a link, and `apps/builder` is the builder.

### The house theme

Every app host, the portal and the admin page serve a shared look at
`/_hearth/`, so apps match each other and switch between light and dark
together:

```html
<script src="/_hearth/hearth.js"></script>        <!-- first in <head> -->
<link rel="stylesheet" href="/_hearth/theme.css">   <!-- colours, type, base -->
<link rel="stylesheet" href="/_hearth/kit.css">     <!-- optional components -->
...
<button class="theme-toggle" data-hearth-theme-toggle></button>
```

- `theme.css` defines the tokens (`--bg`, `--card`, `--fg`, `--muted`,
  `--line`, `--accent`, `--ok`/`--warn`/`--danger`, radii, shadows, fonts) for
  light and dark. An app picks its colour with `--accent-light` and
  `--accent-dark`, and uses the variables for everything else.
- `kit.css` has ready-made header bar, cards, buttons, inputs, tabs, chips
  and notices. Both files are in CSS cascade layers, so an app's own CSS
  always wins.
- The toggle cycles Auto → Light → Dark. The choice is one cookie on the apps
  domain, so it applies to every app; `hearth.js` reads it from the server, so
  apps never touch cookies.
- `hearth.js` also reports uncaught errors and failed script loads to
  `/_hearth/errors` (rate limited, kept in memory). The App Builder shows them
  per app.

### Feedback

`hearth.js` puts a Feedback button beside the theme toggle in every app and on
the portal (floating in the corner if an app has no toggle). It opens a short
form: what's working or not, an optional name (remembered on the device, with
names the family has used offered as chips), and an optional screenshot or
photo, shrunk to a JPEG on the device. It also sends the page address,
light or dark mode, window size and browser, and says so on the form.

Feedback is posted to `/_hearth/feedback` and kept in
`<data>/feedback/` on the server (never in the repo, at most 500 items).
Read it at `admin.<domain>/feedback`, where items can be marked done or
deleted. The portal shows a "new feedback" badge until the inbox is opened.
An app can open the form itself with `hearth.feedback("optional text")`, or
leave the button out with `<html data-hearth-feedback="off">`.

### Installing an app on a phone

Every app that loads `/_hearth/hearth.js` is installable: the script links a
web app manifest that the platform builds from `app.yaml` (title,
description, icon), with PNG icons rendered from the app's SVG icon. On
Android, open the app in Chrome and use ⋮ → Install app; on iOS, Share → Add
to Home Screen. The device must trust the house certificate first. An app
that ships its own `<link rel="manifest">` keeps it.

### Shared data for static apps

Every static or hybrid app gets a tiny key-value store at `/_api/data/<key>`
(JSON values up to 256 KB, 200 keys per app, scoped to that app). Copy
`templates/static-web/lib/data.js` into your app and use:

```js
import { load, save, remove, keys } from "./lib/data.js";
const items = await load("items", []);
await save("items", [...items, { text: "milk" }]);
```

Writes are last-write-wins, so reload right before saving. Data lives in
`<data>/appdata/<app>/` on the Mac.

### Asking Gemini from a static app

A hand-written app can opt in to the house's Gemini with `capabilities: [llm]`
in its `app.yaml`. It can then call its own `/_api/llm`:

```js
const res = await fetch("/_api/llm", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ system: "Reply with JSON only ...", prompt: text }),
});
const { text, model } = await res.json(); // text is the model's JSON reply
```

Optional `maxTokens` (up to 32768, default 8192) and `temperature` (0 to 1.5,
default 0.3) go in the same body. `fast: true` asks for a quick answer: the
`fast_model` from `config.json` (or `gemini_model` if that's unset) with as
little thinking as the model allows, which suits chat.

The model can also hear, see and look things up:

```js
body: JSON.stringify({
  system, prompt,
  media: [{ mime: "image/jpeg", data: base64Photo }, { mime: "audio/wav", data: base64Clip }],
  search: true,
});
const { text, sources } = await res.json(); // sources: [{title, url}] when it searched
```

`media` holds up to 8 pictures (JPEG, PNG, WebP, HEIC) or audio clips (WAV,
MP3, AAC, OGG, FLAC, WebM, MP4), 12 MB together, sent with the prompt.
`search: true` lets Gemini use Google Search when it helps. With search on
the reply isn't forced to be JSON, so ask for JSON in the system prompt and
parse leniently (strip code fences); `apps/chandramouli` does both.
`maps: true` (instead of `search`) lets it look places up on Google Maps,
star ratings and review counts included. The reply adds `places: [{name,
url}]`, the Maps pages it used; `apps/payanam` only shows a rating when the
place is among them.

`stream: true` sends the reply as it's written, as newline-delimited JSON
(`application/x-ndjson`): `{"text": piece}` lines, then `{"done": true,
"sources", "places", "model"}`, or `{"error"}` if the model fails part way. Join the
pieces for the full reply. Chandramouli shows his answer filling in this way.

It uses the same Vertex AI setup as the App Builder (below). Limits: prompt
32 KB, system prompt 24 KB, 180 s timeout, and 20 calls per 10 minutes per app
unless its `app.yaml` sets `llm_per_10_minutes` (up to 120) for a chattier app.
Calls from other apps or other sites get 403, and generated apps can't ask
for the capability. Apps should treat a failure (403/429/502/503) as "no
model today" and fall back; `apps/astroscience` does.

### Reading text aloud

An app with `capabilities: [speech]` can have text read aloud by Gemini's
text-to-speech model (`tts_model` in `config.json`, default
`gemini-2.5-flash-tts`). The answer is WAV audio:

```js
const res = await fetch("/_api/speech", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: "Hi Adi!", voice: "Puck", style: "warmly, for a young child" }),
});
audio.src = URL.createObjectURL(await res.blob());
```

`voice` is one of Gemini's prebuilt voices (Puck, Kore, Achird, Sulafat, ...)
and `style` is spoken direction. Limits: 2000 characters per call and twice
the app's prompt rate. Short pieces start playing sooner; `apps/chandramouli`
reads a reply a sentence or two at a time and falls back to the device's own
voice if the call fails.

### Working while nobody has the app open

Long model calls shouldn't depend on a page staying open. An app with the
`llm` capability can have the server make them:

```yaml
background:
  module: js/worker.js          # in the published site
  data: [settings, p-*]         # the keys it's given, and all it may write
```

The module exports two functions, run on the server like API actions (no
network, files or timers; see `internal/jsmod`):

```js
// What to ask the model now, worked out from what's stored.
export function next(data, { now, running }) {
  return { asks: [{ id: "plan:kyoto", note: { p: "kyoto" }, ask: { system, prompt, search: true } }],   // as for /_api/llm
           paint: [{ key: "poster-kyoto", prompt, aspect: "3:4" }] };                                    // painted if missing
}
// What to save once an answer is in. data is read afresh, under the app's lock.
export function finish(job, reply, data, { now }) {      // reply: {text, sources, places} or {error}
  return { save: { "p-kyoto": { ...data["p-kyoto"], plan: read(reply.text) } } };
}
```

`next` runs whenever the app's data changes and every minute. The server keeps
no list of its own: a job is wanted until what `finish` saves says otherwise,
so work cut short by a restart starts again. `finish` should note failures and
`next` wait before trying again; whatever they do, a job starts at most 8 times
an hour, an app's jobs 150 times a day, and 3 run at once.
`GET /_api/background` tells the page what's running, with the text so far.

Pages and the server then change the same values, so `GET /_api/data/<key>`
gives a `Data-Version` header; send it back as `If-Data-Version` when saving
and the answer is 412 if something else saved it in between. `apps/payanam`
works this way.

### Watching flight and hotel prices from a static app

An app with `capabilities: [fares]` can have the prices of a trip watched:
Google Flights and Google Hotels for the exact dates and travellers, through
[SerpApi](https://serpapi.com). It stores what it wants as `watch-<id>` in its
own data, and the server stores what it finds as `fares-<id>` next to it
(`fares.Report` in `internal/fares`), whether or not a page is open:

```js
await fetch("/_api/data/watch-peru", { method: "PUT", body: JSON.stringify({
  flights: { from: ["SFO", "SJC"], to: ["CUZ"], out: "2027-06-12", back: "2027-06-19" },   // or null
  stays: [{ id: "a", name: "Casa Andina", area: "Cusco", in: "2027-06-13", out: "2027-06-19" }],
  adults: 2, ages: [6, 4], currency: "USD" }) });
await fetch("/_api/fares");                    // {ready}: whether this host has a key
await fetch("/_api/fares/check", {             // look now; answers with the report
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "peru" }) });
```

Prices are for everyone together. Flights take one search and each stay two.
Flights are looked up daily within 120 days of leaving and every 3 days before
that, stays every 3 days within 60 days and weekly before that, and nothing
more than 330 days out, when airlines haven't started selling. The timer uses at
most 20 searches a day and leaves the month's last 40 for people pressing the
button, which can't repeat a question within an hour. A lookup that fails keeps
the prices it had and says why.

The key is typed in on **admin.apps.home → API access → Travel prices**, tried
once, and kept in `<data>/fares.json`; no page, app or API key can read it.
Without one, apps are told prices aren't `ready`. Nothing here books or pays.
`apps/payanam` uses this once a trip is locked.

### Painting pictures from a static app

An app with `capabilities: [image]` can have pictures painted by Gemini's
image models on Vertex AI (the same setup as the builder). Painting costs
money, so starting it needs the admin password, sent as basic auth (user
`admin`); anyone can look at the results. An app whose `app.yaml` sets
`image_per_day` (up to 100) needs no password: anyone using it may paint that
many pictures a day, and add or delete pictures (`apps/chandramouli` sets 20). Jobs run on the server, so a picture
finishes even if the page that asked for it closes.

```js
const auth = { Authorization: "Basic " + btoa("admin:" + password) };
await fetch("/_api/editor", { headers: auth });             // 200 if the password is right
await fetch("/_api/image/jobs", {                           // up to 40 at a time
  method: "POST", headers: { "Content-Type": "application/json", ...auth },
  body: JSON.stringify({ jobs: [{ key: "hero-sheet", prompt: "...", aspect: "16:9", high: true },
                                { key: "scene-1", prompt: "...", refs: ["hero-sheet"] }] }),
});
await fetch("/_api/image/jobs?keys=hero-sheet,scene-1");    // {images: {key: {state, version, error}}}
// <img src="/_api/image/files/scene-1.jpg?v=VERSION">      // DELETE the same URL (with auth) to remove
await fetch("/_api/image/files/photo-1.jpg", { method: "PUT", headers: auth, body: jpegBlob }); // add a picture
```

`refs` are earlier pictures passed to the model as references (up to 6), which
keeps characters looking the same from picture to picture; a picture added
with PUT (a photo, a child's drawing, up to 8 MB) can be a reference too. `high` uses
`image_model_high` (default `gemini-3-pro-image`, about 13 cents a picture)
instead of `image_model` (default `gemini-3.1-flash-image`, about 4 cents);
both are settings in `config.json`. Pictures are stored as JPEG in
`<data>/appdata/<app>/images/`. Limits: two painted at a time, 400 per app
per day, 8 KB prompts. When Vertex says the model is busy (429), a picture
waits and tries again for up to about ten minutes; a `high` picture that stays
limited is painted with the regular model instead.

### Moving pictures and recordings

An app with `capabilities: [image, video]` can bring one of its pictures to
life as a short silent loop, made by Veo on Vertex AI, and keep recordings
(video or sound, up to 80 MB each). As with pictures, `video_per_day` (up to
20) lets anyone using the app do both without the admin password.

```js
await fetch("/_api/video/jobs", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ key: "loop-1", still: "photo-1", prompt: "They smile a little ...", aspect: "9:16", seconds: 8 }) });
await fetch("/_api/video/jobs?keys=loop-1");               // {videos: {key: {state, version, error}}}
// <video src="/_api/video/files/loop-1?v=VERSION" muted loop playsinline>
await fetch("/_api/video/files/voice-1", { method: "PUT", headers: { "Content-Type": "audio/wav" }, body: wavBlob });
```

The clip starts and ends on the same picture, so it loops without a jump. It
takes a minute or two and carries on if the page closes. An 8-second loop
costs about 64 cents with the default model (`video_model` and
`video_location` in `config.json`). Veo doesn't animate pictures of children.
Clips are stored in `<data>/appdata/<app>/clips/`.

### Files from a link

An app with the `image` or `video` capability can take a link in place of a
file. The server fetches it, since a page may not read other sites:

```js
const res = await fetch("/_api/link", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ url, want: "picture" }) });       // or "recording": video or sound
// The file itself, or for an album JSON to choose from: {title, items: [{url, video}]}.
// <img src="/_api/link/thumb?url=ITEM_URL">               // then send that item's url to /_api/link
```

It takes links to a file, things shared from Google Photos, Drive or Dropbox,
and for pictures a page that names its picture (`og:image`). Videos in Google
Photos come as its 720p copy. Nothing is kept until the app saves it. The
server connects only to addresses on the internet, checked after the name is
looked up and on every redirect, so a link can't reach the router or anything
else at home. Limits: 25 MB pictures, 80 MB recordings, 300 links per app per
day; the admin password is needed where adding a file needs it.

### Speaking in someone's own voice

`capabilities: [image, video, voice]` adds voices made from the app's
recordings by [ElevenLabs](https://elevenlabs.io). On a Mac, put the key
in the login keychain of the account Hearth runs as, under
`hearth-elevenlabs`; it's read from there and never written to Hearth's files:

```sh
security add-generic-password -U -s hearth-elevenlabs -a hearth -w   # asks for the key
```

The login keychain only opens once someone has logged in at the screen, so
after a restart voices wait for that. Or type the key in on **admin.apps.home
→ API access → Family voices**: it's tried once, kept in `<data>/voice.json`,
and used instead of the keychain's. Either way no page, app or API key can
read it. The key needs ElevenLabs' **Text to Speech** and **Voices: Write**
permissions.

```js
await fetch("/_api/voice");                                 // {ready, setup, voices: {key: ...}}
await fetch("/_api/voice/gran", { method: "PUT", headers, body: JSON.stringify({ clips: ["voice-1"], consent: "..." }) });
const mp3 = await fetch("/_api/voice/gran/say", { method: "POST", headers, body: JSON.stringify({ text: "Come, sit." }) });
// With timings: true, JSON instead: {audio (base64 MP3), chars, starts, ends}, when each letter is said.
await fetch("/_api/voice/gran", { method: "DELETE" });      // at ElevenLabs too
```

`consent` is required and kept with the voice: who agreed, in words. A
recording needs at least 10 seconds of speech; a minute or two is better. The
model is `voice_model` in `config.json`. Apps should fall back to
`/_api/speech` when there's no key or voice.

### Apps that never leave the house

`home_only: true` in `app.yaml` keeps an app out of the API gateway: it can't
be granted to a key and can't have an `api:` section, so nothing outside the
house can read its data.

### Game rooms for playing together

An app with `capabilities: [rooms]` can host shared rooms that anyone on the
home network joins from their own device. The server keeps each room's state
and orders the moves; the game rules live in the app. Every browser keeps a
random player token (sent as `X-Player`), so a reload or a dropped Wi-Fi
connection puts you back in your seat.

```js
const H = { "X-Player": token, "Content-Type": "application/json" };
const room = await (await fetch("/_api/rooms", { method: "POST", headers: H,
  body: JSON.stringify({ game: "chess", name: "🦁 Adi", max: 2 }) })).json();  // {id: "KMPX", me: "p1", ...}
await fetch(`/_api/rooms/${id}/players`, { method: "POST", headers: H, body: '{"name":"🐼 Daddy"}' });
await fetch(`/_api/rooms/${id}?since=${version}`, { headers: H });  // waits up to 25 s for a change
await fetch(`/_api/rooms/${id}`, { method: "PUT", headers: H,      // 409 + the room if someone moved first
  body: JSON.stringify({ version, state, status: "playing", private: { p1: secret } }) });
// GET /_api/rooms lists rooms; DELETE /_api/rooms/{id}/players/{pid} leaves; DELETE /_api/rooms/{id} closes
```

`private` values (a hidden fleet, a spymaster's key) go only to the player
they belong to; the host also gets its computer players' values, because the
host's device plays for them. The host adds computer players with
`{"name": "🤖 Robo", "bot": true}`. Rooms are saved under
`<data>/appdata/<app>/rooms/` and close after three idle days. Limits: 40 rooms
per app, 8 players, 128 KB of state.

Cricket’s custom field placements are shared across the household’s devices. Open the Field editor to copy existing presets from this browser to the home server. The original browser copy is kept.

### Playing music on speakers and TVs (Hearth Connect)

An app with `capabilities: [connect]` can find the Cast devices at home
(Nest/Google Home speakers, Chromecasts, TVs with Chromecast built in) and play
YouTube songs on them, the way Spotify's "Connect to a device" works. The home
server does the playing: it looks the device up over Bonjour (`dns-sd`), gets
the song's audio link with [yt-dlp](https://github.com/yt-dlp/yt-dlp), and
hands it to the device's built-in media player. Music keeps going when the
phone that started it locks or leaves, and anyone can open the app to pause or
skip. When a song finishes, the server plays the next one in the queue.

```js
await fetch("/_api/connect/devices?fresh=1");          // {devices:[{id,name,model,audioOnly,status}], ready}
await fetch(`/_api/connect/devices/${id}/play`, {      // replaces the device's queue
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ queue: [{ id: "AzTnnAfiqMg", title: "Lingashtakam", by: "SPB" }], index: 0 }),
});
await fetch(`/_api/connect/devices/${id}`);            // {state, song, index, queue, position, duration, volume, error}
// POST .../{id}/pause | resume | next | prev | stop, and .../{id}/volume with {level: 0..1}
// <audio src="/_api/connect/audio/AzTnnAfiqMg">         // the song's audio, relayed for the page itself
```

The audio relay is for playing on the phone or laptop itself: phones keep a
plain `<audio>` element playing with the screen locked or another app open
(and over Bluetooth), which they don't do for embedded YouTube videos. It
passes `Range` requests through, so seeking works, and looks the song up again
when YouTube's link has expired.

`appshome serve` downloads yt-dlp from its official GitHub release into
`<data>/tools`, checks the published SHA-256 sum, and updates it daily. It runs
without a JavaScript runtime on purpose: with one (Deno), yt-dlp picks
YouTube's TV client, and Cast speakers can't fetch those links. `appshome doctor` lists the
devices it can see. `apps/naal` uses this for its "Connect to a device"
button. It is for family listening at home; YouTube's terms don't cover
playing videos outside its own players.

### Letting AI agents use apps from outside the house (API gateway)

Everything above trusts the home network. The API gateway is a separate way
in for programs outside the house, such as an AI agent, through a tunnel like
[ngrok](https://ngrok.com). Every request needs an API key, and each key
reaches only the apps you granted it, at the access level you chose.

The gateway is its own listener (`gateway_listen` in config, default
`127.0.0.1:7080`), and the tunnel points at it and nothing else. It serves its
own `/v1` routes and nothing more: **no admin console (including key
management), builder, portal, `/_internal` or app pages**, whatever Host header
or app header a request carries. It never accepts the admin password, and it
doesn't send CORS headers, so web pages on other sites can't call it. From
inside the house the same gateway is at `https://api.apps.home`.

Every deployed app can be granted to a key except private apps (the builder)
and links, so new apps show up on the admin page by themselves. By default a
grant reads all of the app's stored data (its `/_api/data` keys). An app with
game rooms also offers them, as a spectator sees them: players and board, never
anyone's private values. An optional `api:` section in `app.yaml` describes
the app for agents, narrows which data keys are offered, and can add computed
answers:

```yaml
api:
  summary: The house's shared shopping list.
  data:                       # leave out to offer all stored data
    items:                    # a /_api/data key, or a prefix like story-*
      name: list              # operation name: groceries_getList
      description: Everything on the shopping list ...
      schema: {type: array, items: {type: object, properties: {text: {type: string}}}}
  rooms:                      # needs capabilities: [rooms]; only adds a description
    description: Games in progress.
  compute:
    today:                    # GET /v1/apps/naal/compute/today?date=2026-01-14
      module: js/api.js       # in the published site; exports function today(params)
      description: The panchangam for a day at home ...
      params:
        date: {description: "A day, YYYY-MM-DD.", pattern: '\d{4}-\d{2}-\d{2}'}
  actions:
    addReceipt:               # POST /v1/apps/selavu/actions/addReceipt
      does: add receipts      # shown on the admin page
      module: js/api.js       # exports function addReceipt(body, data, {key})
      data: [stores, settings, r-*]   # the keys it's given, and all it may write
      description: Adds one receipt to the household's books ...
      body: {type: object, required: [store, date], properties: {...}}
```

A computed answer runs the app's own JavaScript modules on the server
(`internal/jsmod`, an embedded interpreter): relative `import { … }` only, no
network, files, timers or storage, in the server's time zone, for at most 5
seconds. `Intl.DateTimeFormat` works for any zone, from Go's time zone
database. Query parameters must match their patterns, and `required: true`
ones must be given. `data: <key>` hands the function one of the app's stored
data entries as its second argument, so it can work on saved data without
reading anything itself. An answer that needs several gives
`reads: [settings, story-*]` instead, all of them among the data the app
offers, and gets an object by key. Code can refuse with a status, as in
`throw Object.assign(new Error("no profile x"), { status: 404 })` (400 or 404).
Naal answers `today` and Astroscience answers `chart` for a saved profile
(its chart, dasha periods and reading) with the same code their pages run.
Builder-made apps can't add computed answers or actions.

An action runs the same way, with the request's JSON body, the stored values
its `data` list covers, and the name of the API key. It returns
`{ save: { key: value }, answer }`; the gateway checks that every key in `save`
is on the list, writes them, and sends `answer` back. The app's data is locked
from reading to writing. An action can't delete keys or touch other data.

**Access levels.** A key's grant for an app is one of:

- **read**: look at what the app offers (its data, game rooms and computed
  answers). Nothing changes.
- **read + action**: also take the app's actions. Two kinds exist: playing
  songs on the home's speakers and TVs (Hearth Connect), for apps with the
  `connect` capability, such as Naal; and the app's own, declared under
  `actions:`, such as adding a receipt to Selavu. Those are the only ways a key
  can change an app's stored data; there's no general write or delete.

Everything a key can reach is one entry in the gateway's resource table
(`internal/web/gwops.go`): a platform service with the permission it needs and
the apps that offer it. One check (grant, app, resource offered, permission)
runs before every handler, and the same table produces the OpenAPI spec and
what the admin page says each level gives, so apps never carry authorization
code of their own. Actions are the only POST routes and all live under
`/v1/apps/{app}/actions/`, so the gateway, and the tunnel's edge policy if you
like, allow POST there and nowhere else.

```sh
curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/apps/naal/actions/speakers
curl -X POST -H "Authorization: Bearer hth_..." -H "Content-Type: application/json" \
  -d '{"songs":[{"id":"AzTnnAfiqMg","title":"Lingashtakam"}]}' \
  "https://hearth-xyz.ngrok.app/v1/apps/naal/actions/speakers/Living%20Room%20speaker/play"
```

Speakers can be named by id or by name; besides `play` there are `pause`,
`resume`, `next`, `prev`, `stop` and `volume` (`{"level": 0.4}`).

Keys live on **admin.apps.home → API access**: switch the gateway on, enter
the tunnel's public URL, create a key (name, expiry, and its apps, one row each: the app from a list of
every grantable app, and read or read + action), change an existing key's
apps later,
copy it (it's shown once; only a hash is stored in `<data>/apikeys.json`),
and download the key's **OpenAPI spec** to give the agent. The spec lists only
that key's apps, with each app's descriptions and schemas. Revoking a key or
switching the gateway off takes effect at once. The page also shows recent
requests, which are logged to `<data>/logs/api.log`.

```sh
ngrok http 127.0.0.1:7080 --url=hearth-xyz.ngrok.app      # on the home Mac

curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/apps/groceries/data
curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/apps/groceries/data/items
curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/apps/games/rooms
curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/apps/naal/compute/today
curl -H "Authorization: Bearer hth_..." "https://hearth-xyz.ngrok.app/v1/apps/astroscience/compute/chart?profile=modi"
curl -H "Authorization: Bearer hth_..." https://hearth-xyz.ngrok.app/v1/openapi.json
```

Limits: 60 requests a minute per key. An address that sends 10 bad keys in
10 minutes is locked out for 15. Keys are never accepted in the URL.
`GET /v1/health` needs no key, so you can check the tunnel is up.

### The apps in this repo

| App | What it is |
| --- | --- |
| `groceries` | Shared shopping list; the hand-written example of `/_api/data`. |
| `naal` | Today in a Tamil home: panchangam computed in the browser, festivals, weekday prayers and music, played in the page or on a speaker or TV at home (Hearth Connect). |
| `astroscience` | Learn Tamil astrology with a live chart. Opens on a step-by-step reading (each takeaway with its evidence and a link to the rule behind it), life areas ranked by support, the current dasha period, and an optional Gemini retelling. Once a chart is entered or a profile opened, a chat button at the bottom right opens the jothidar, an AI Vedic astrologer that gets the whole chart (placements, houses, yogas, dasha and bhukti dates, today's transits, the reading) and answers questions with the reasoning shown, including traditional pariharams (remedies) for the grahas and periods that need them, with honest caveats; conversations stay on the device, per chart. Then the mechanics (grahas, houses, aspects, yogas), a cheat sheet and a reverse search ("find a moment"). Up to 20 saved birth profiles live in the app's data on the server (`<data>/appdata/astroscience/profiles.json`), never in this repository; famous example charts (Rama, Krishna, Modi, Vivekananda) ship with the app. |
| `storyboard` | Graphic novels from a gist: Gemini writes the story bible, each chapter as comic pages, and a screenplay; the image model paints character sheets, a cover and every panel, with the sheets as references so characters stay consistent. Read it as a comic, a screenplay or a production shot list. Writing and painting happen in the Studio, which needs the admin password. Stories live in the app's data on the server, not in this repository. |
| `games` | Game Room: Chess, Codenames, Imposter, Battleship, Tic-Tac-Toe, Snakes & Ladders and Ludo, played together from everyone's own phone or tablet. Start a game, others see it in the lobby (or type its four-letter code) and join; the host can fill empty seats with computer players. In Chess each side picks an army (classic, English court, Indian Chaturanga, Plains Nations, Hawaiian, jungle animals or outer space) when the game is set up, and can switch during the game. Codenames computers give clues and guess using the house's Gemini (the app has the llm capability), with built-in word groups when no model answers; the host chooses whether computers or people are the spymasters. Battleship fleets and the Codenames key stay on their owners' devices, which answer shots and guesses on their own. In Imposter (3–8 players) everyone but one gets the secret word; players give clues, vote, and a caught imposter gets one guess at the word. Each card is its owner's private value, the host picks the category, and the host's device counts the votes. Cricket (`site/cricket/`) is a single-player 3D game with its own page, a port of the Unity game in `cricket-game`: a deterministic ball-by-ball simulation (ball physics with swing, seam and spin, every shot and delivery type, umpiring and LBW, AI captains) drawn with three.js (vendored, no build step), broadcast cameras, T20/ODI/Test quick matches, practice nets, franchise league and World Cup tournaments, a squad portal, synthesised crowd and effects, and spoken commentary through the browser's speech engine. Settings, squads and tournaments stay on the device. Redline (`site/racing/`) is a 3D road racing game with 21 cars, eight tracks, computer drivers, and online races for up to eight people. Hardwood (`site/hoops/`) is five-on-five basketball with a league of 30 teams: quick games, a season with playoffs, shooting practice, a roster editor, and touch, keyboard, gamepad and TV-remote controls; its rules, physics and computer players run without graphics in `site/hoops/sim/`, and the tools that built its players and teams are in `tools/hoops/`. It comes with made-up teams; to play with a league of your own, save one in the shape of `site/hoops/data/made-up.json` as the app's data (`curl -T league.json https://games.apps.home/_api/data/hoops-league`), where it stays on the Mac. Keep the file in `tools/hoops/private/`, which git ignores. Strike Force (`site/strike/`) is a tactical team shooter played like Counter-Strike, in the browser with keyboard and mouse, or with thumbs on a tablet or phone (move stick, drag to look, buttons, aim assist that can be turned off, lighter graphics). Counter-terrorists are a real special forces unit from the country you pick (15 countries: Navy SEALs, SAS, NSG Black Cats, GIGN, GSG 9, Alpha Group…) against made-up insurgent groups. Six original maps: Sandstorm (bomb defusal), Embassy (hostage rescue), and Harbor, Jungle, Hospital and Cargo Ship (both), in day, dusk, night, snow, storm or blackout depending on the map. Each comes full size (about 130 × 110 m, for up to 32 players, the two sides any size from 1 to 24, so 3v10 works too) or small (for 5v5 or less); hostages are ordinary people who fit the place — office staff, doctors, dock workers. The host picks the starting money. Counter-Strike's rules and numbers: movement and jumping, 26 weapons with their damage, armour penetration, spread and recoil patterns, wallbangs through crates, the economy, buy time and menu, a 40-second bomb with kits, hostages to lead out, grenades (HE, flash, smoke), halftime, and picking up a dead player's gun. M (or tapping the radar) opens the whole map. Reloads take half Counter-Strike's time, spare ammo is for sale at the spawn all round, and walking over a gun of the same kind takes its ammo. Bots (easy, normal, hard) fill the teams, each name with a character of its own (`site/strike/js/sim/characters.js`: rusher, sniper, lurker, wingman…, shown on the scoreboard); to play together one person hosts from the lobby and others in the house join over the rooms live channel (the host's browser runs the match; everyone else predicts their own movement). Free assets: three.js, Poly Haven textures and skies, a Mixamo-rigged soldier dressed per unit, Microsoft Rocketbox civilians; guns are built from parts, sounds are synthesized. |
| `chandramouli` | Adi's AI friend and tutor: an open-ended chat tuned for a 6 to 8 year old (the one rule), using the fast model, with replies streaming in as they're written. Type, or tap Talk and speak: the recording goes to Gemini, which hears it (accents and Tamil too) and answers in one call. Show a photo or drawing with 📷; he looks things up with Google Search (sources shown) and draws pictures when asked or when it helps, including from Adi's own drawing (20 a day, no password). Replies can be read aloud in a Gemini voice, and a spoken question gets a spoken answer and listens again for the next one. Chats are threads kept in the app's data on the server, listed by topic, with a new chat as the default screen. |
| `selavu` | The house's spending from receipt photos. Gemini reads each receipt (store, date, every item with quantity, unit and price, placing the store with Google Search) and it's checked on an editable review screen before saving. Tracks each item's price per store over the last year (older receipts and photos are removed automatically), with price-watch cards for rises and cheaper stores, spending by month and category, a map of where the money went (OpenStreetMap, with hover cards for spend, visits and average visit), and an assistant that finds the cheapest store for things and plans shopping trips from a list. Receipt photos need no password, up to 60 a day. |
| `fly` | Fly like a Bird: pick one of 54 world cities (or search anywhere, with suggestions, even mid-flight); each card shows the live weather and snowy cities get their own section; and fly over it in Google's photoreal 3D (through a free Cesium ion token saved once for the house; a flat map until then). Hold Space or the Flap button to climb, glide down when you stop, bank to turn and dive for speed; perch on rooftops and bump into towers. Where Google only has photos on flat ground (Indian cities, Istanbul, Giza) OpenStreetMap's 3D buildings are added. The sky is painted for the city's real local time (sun position, golden hour, night) with a time-of-day picker, and live Open-Meteo weather adds clouds, rain, snow, haze and wind. Optional markers show famous places and neighbourhoods (Wikidata, decluttered like a map app), a mini-map and where you're flying over. On phones, 🥽 Headset splits the view per eye (with lens correction) for a phone VR viewer: look around to steer, nod to flap, hold a finger on the screen to leave. |
| `payanam` | Our travel journal and planner. Add a place in plain words ("Kyoto in cherry blossom season") and Gemini, with Google Search, writes a plan kept under three themes: things to do (with food and stays), when to go and for how long, and a rough budget by line; the image model paints it a travel poster. How the family travels (food, stays, pace, who's coming) is described once in their own words and shapes every plan; when it changes, plans can be rewritten, and the last three versions of each are kept. Each of the two of them hearts what they want most. The Years page sets trips against US public holidays, school breaks (typical ones until the real calendar is looked up or typed in) and dates they need to be home. It suggests dates from the season, days of leave and school missed, within a yearly number of trips, leave and budget, and works out what to put aside each month so every trip is paid for in time. **Fill our year** matches places to the holiday weekends and school breaks of one year (`js/fill.js`), counting the flights, within their leave and budget; each break can be swapped or left at home, and it lists the days to ask for at work. **Tell us what to change** rearranges that year in plain words ("only 2 international trips", "Sydney at Christmas", "nothing in October"): Gemini turns what they say into rules (`js/assist.js`), code works the year out again and says what moved or why something can't be done, and each rule stays as a tag that can be taken back. Nothing reaches the calendar until they press the button. The dates and sums are plain code (`js/calendar.js`, `js/money.js`), not the model. Locking a plan turns it into a trip sheet: airports to compare, somewhere to sleep every night, a dated plan for each day and a checklist with deadlines, checked in code (`js/sheet.js`). From then on Hearth watches flight and room prices for the exact dates and family (see `fares` above), and the page says whether to book or wait, shows the cheapest flight next to an easier one, and swaps real prices into the budget (`js/lock.js`). It never books or pays: they book through the links and note what they paid. API keys can read the journal and, with action access, add places, set dates, ask for changes, lock a trip, tick tasks and record bookings. Plans, travel times, Maps ratings, posters and trip sheets are written by the server (`js/worker.js`, see `background` above), so nobody has to keep the app open. Places, preferences and journal notes live in the app's data on the server, never in this repository; like every app here, anyone on the home network can open it. |
| `swara` | Learn music by call and response, for ages 4 to 99: a guru sings or plays a phrase, you answer by voice, on a real keyboard (through the microphone, or MIDI where the browser has it) or on the screen's keys, and it hears what you did and makes the next one. Every phrase is shown as sheet music (the Bravura font) and as South Indian swaras. A path of 18 lessons and tunes goes from Sa Ri Ga through Twinkle Twinkle and Ode to Joy to Sarali Varisai, a geetham, seven ragas and gamakas. Everyone has a profile with their own stage, weak spots, Sa and way of answering; small children get colours, animals and spoken help instead of reading, and their grown-up gets turns too. Pitch tracking, marking and the adapting all run in the browser (`js/pitch.js`, `js/judge.js`, `js/guru.js`), so lessons work without the AI; Gemini writes phrases and comments from the measurements, answers made-up phrases, and takes questions with examples to hear. The singing voice is seven recorded syllables moved to pitch (`js/singer.js`). **Bhajans** has sixteen traditional songs to sing along with (the staff, the swaras and the words in Latin letters, Devanagari or Tamil light up together, over a drum and tanpura) or learn a line at a time; the voice sings their words from recorded syllables, which `tools/make-words.mjs` makes from the notation in `js/songs.js`. **Explore** has 955 ragas, searchable by name however it's spelled, notes, composer, song or mood: each has its way up and down, how to play it (one note at a time, waiting for you), where it comes from, who made it if anyone's known, songs and relatives. Scales and songs come from Wikipedia through `tools/ragas.py`; the stories of the 117 best known are written in `js/stories.js`. **Songs** is for singing or playing along from the staff, swaras and words: step by step (it waits for each note) or with the beat, by voice, instrument (transposing ones too) or the screen's keys, marked in the browser and then summed up by Gemini. It has 22 songs (`js/tunes.js`) and the bhajans, and finds others: Gemini works out which song is meant, asking if it must, and writes the tune twice so lines the two disagree on can be marked (`js/seek.js`); those are kept for the whole house and can be corrected. |
| `vamsam` | The family tree, alive. Everyone stands in the air as a framed portrait, generation above generation, joined by threads of light (three.js on WebGPU, or WebGL 2), with a slider that grows the family year by year. Add people with a tap and a name, or by telling it about them in any language, aloud or from a photo of a written tree; Gemini works out who's who and you check it. Everyone starts with one profile and can keep several trees; when the same person turns up in two trees it offers to join them, and both sides can then add to the whole (they can be parted again). Photos, videos and recordings can be files or pasted links (Google Photos albums too). A photo is enough, but a portrait can also move (Veo), be painted in oils, and be talked with, using only what the family has said about them. They can answer in a voice made from a recording (ElevenLabs, with consent; the recording is deleted once the voice is made). For a speaking portrait, choose **Lip sync** on a still photo or **Motion portrait** to play the existing video. Lip sync runs on the device (`js/face.js`, `js/lips.js`). In the tree, loops play only for the few people you're close to. **Map** shows the cities everyone lives in, no closer than that, with threads from parents to children (`js/map.js`; outlines and cities come with the app). Gemini with Google Search looks ancestors up; nothing is kept until someone says it's them, and children are never looked up. **Names, photos and recordings are never in this repo:** they stay in `<data>/appdata/vamsam/`, its `.gitignore` lets in only code, and `test/private.test.mjs` checks. An API key you grant it can read the family and, with read + action, add people, details and memories; it can't remove anyone or reach photos, recordings and voices. |
| `builder` | The App Builder: build, change, preview, troubleshoot and roll back apps. |
| `router` | A link to the router's admin page. |

## The App Builder

`https://builder.apps.home` (admin password) asks for a name and a description,
or for a change to an app it built earlier. It then:

1. prompts Gemini on Vertex AI with `guardrails/BUILDER_RULES.md` and the
   starter template in `templates/static-web/`,
2. checks the result in code (`internal/builder/guard.go`): no external
   resources, no inline scripts, allowed file types and sizes only, and asks
   the model to fix any problems (up to 3 attempts),
3. writes `apps/<name>/` with the platform's own `lib/data.js` and an
   `app.yaml` marked `generated: true`,
4. commits and pushes to `main`, and deploys right away.

Generated apps are static only and are served with a strict
Content-Security-Policy, so even code that slipped past the checks can't load
or send anything off the box. The builder only revises apps it generated;
hand-written apps are never touched. To change how the builder writes apps,
edit the rules file or the template and push.

The builder is also where you look after apps. It lists every app (hand-written
ones read-only) with its deploy status and browser errors, and for each one:

- **Preview**: the live app in a phone, tablet or desktop frame. Generated
  apps allow only the builder to frame them.
- **Health**: checks that run without the model (deploy status, errors seen
  in browsers, guardrails, files that are linked but missing, house theme
  use), an optional Gemini code review, and a ready-made fix request you can
  edit and send as a change.
- **Change**: describe a change in plain words.
- **History**: every commit that touched the app, with the request that
  produced it. Restore any earlier version of a generated app; the restore is
  itself a new commit, so it can be undone.
- **Files** and **Logs**: the source as deployed, builder jobs, and the
  deploy build log.

Setup on the home Mac (once, as the user the service runs as):

```sh
brew install --cask google-cloud-sdk
gcloud auth login
gcloud config set project YOUR_PROJECT
gcloud services enable aiplatform.googleapis.com
gcloud auth application-default login
```

The model is set in config (`gemini_model`, default `gemini-4-argon`; use
`gemini-3.8-flash` to save money): `appshome init --gemini-model ...`.

## Developing on a laptop

```sh
make test        # unit tests, including a builder run against a fake Gemini
make check       # what CI checks about apps/, guardrails/ and templates/
make dev         # whole stack on ports 8080/8443, data in .dev-data/
```

`make dev` serves `apps/` straight from this checkout and rescans every
5 seconds, so edits show up immediately. It prints curl commands for each
host. For a browser, add `127.0.0.1 apps.home admin.apps.home groceries.apps.home`
to `/etc/hosts` and open `https://apps.home:8443` (admin password
`devpassword`). The builder in dev mode commits into your checkout.

## Installing on the home Mac

```sh
curl -fsSL https://github.com/keshy/hearth/releases/latest/download/install.sh | bash
```

That installs the latest release; no Go or checkout needed. Re-run it to
update the platform (apps update on their own). `HEARTH_VERSION=v0.1.0` pins
a release. From a checkout, `scripts/install.sh` builds from source instead
and deploys from that checkout's `origin` remote. The installer:

- installs Caddy with Homebrew (and Go, when building from source),
- points the service at `git@github.com:keshy/hearth.git` (override with
  `APPS_HOME_REPO_URL`; later runs keep whatever the config says) and
  records your gcloud project,
- asks for an admin password,
- installs LaunchDaemons for Caddy, `appshome serve` and the DNS server,
- offers to keep the Mac awake and restart it after power failures,
- runs `appshome doctor`.

The service pulls and the builder pushes without a prompt, so the Mac needs
an SSH key without a passphrase that can push to the repo, set up in
`~/.ssh/config` for the user the service runs as:

```
Host github.com
  IdentityFile ~/.ssh/p_github
  IdentitiesOnly yes
```

Nothing machine-specific is in config: the LAN IP, interface and router are
detected at runtime, and the DNS server restarts itself if the IP changes.

### Router (TP-Link: Advanced → Network → DHCP Server)

1. Address Reservation: reserve the Mac's IP for its MAC address. Turn off
   *Private Wi-Fi Address* on the Mac for this network, or use Ethernet.
2. Primary DNS: the Mac's IP. Secondary DNS: leave empty (devices would skip
   the Mac and `apps.home` would stop resolving at random).
3. On each device, open `http://apps.home/trust` once and install the
   certificate, then bookmark `https://apps.home`.

`appshome doctor` prints these steps with the real IP and MAC filled in.

## Commands

| Command | What it does |
| --- | --- |
| `appshome doctor` | Checks network, DNS, Caddy, repo, builder; prints router steps |
| `appshome deploy [--force]` | Deploy now instead of waiting for the next poll |
| `appshome set-password` | Change the admin password |
| `appshome init --flag value` | Change config (see `appshome init -h`) |
| `appshome caddyfile` | Print the generated Caddy config |
| `appshome check [--repo DIR]` | Validate app manifests and re-check generated apps against the guardrails |

Admin password hint (user `admin`): the first, primordial power, as one
lowercase word. Forgot it anyway? On the mini, run
`appshome set-password --data /opt/homebrew/var/apps-home`.

## CI and releases

Every push and pull request runs `.github/workflows/ci.yml`: formatting,
`go vet`, tests, `appshome check` (which also catches a builder commit that
breaks the guardrails), a macOS build and a shell syntax check.

To release the platform, push a tag:

```sh
git tag v0.1.0 && git push origin v0.1.0
```

`.github/workflows/release.yml` tests again, runs `scripts/release.sh`
(bundles for Apple Silicon and Intel Macs plus `install.sh` and
`checksums.txt`), and publishes a GitHub Release. Tags with a dash
(`v0.2.0-rc1`) become pre-releases, which `latest` installs skip. App changes
never need a release; they deploy from `main`.

Data lives in `/opt/homebrew/var/apps-home` (`config.json`, `state.json`,
`releases/`, `live/`, `appdata/`, `caddy/`, `logs/`). Build logs are in
`logs/builds/<app>.log` and on the admin page. For nightly backups to Cloud
Storage, run the installer with `APPS_HOME_BACKUP_BUCKET=your-bucket`. They
include every app's data, so also the photos and recordings in `vamsam`.

## Troubleshooting

- **`apps.home` doesn't resolve on a device:** check the router's DNS settings,
  then reconnect the device's Wi-Fi to pick up the new DHCP lease.
- **Certificate warning:** install the root certificate from `/trust` on that device.
- **An app didn't update:** check its status and build log on the admin page;
  `appshome deploy --force` retries.
- **Builder errors:** `appshome doctor` checks the GCP project and credentials.

## License

[Apache License 2.0](LICENSE)
