AirNow current-observation responses for `aqi/route` and `lib/airnow.ts` tests. All are for `GET /aq/observation/current/ziplatlong/`, which replaced the retired `/aq/observation/latLong/current/`.

- `current-ok.json` is a real response recorded with a valid key for lat 39.04, lon -77.49, saved verbatim.
- `invalid-key.json` was recorded from the live API with a deliberately invalid key (HTTP 401).
- `retired.json` is the error body the retired endpoint returns (HTTP 410), as reported by someone with a valid key. The message is abbreviated.
- `no-value.json` is hand-written: `current-ok.json`'s shape with `nowcastAQI` -1, a defensive case. I haven't seen the new API send it.
- `empty.json` is an empty list, the no-station case. Also hand-written.

`hourly-sample.dat` is for `lib/airnow-files.ts`, the keyless fallback. It is the header and 14 rows of AirNow's real `HourlyAQObs_2026112416.dat` (https://files.airnowtech.org/airnow/2026/20261124/), saved verbatim with the file's CRLF line endings and UTF-8 text: six Phoenix sites (one inactive, one with no values), Ashburn VA, Anchorage and Hilo (one with a value), Honolulu (no values), Cataño PR, and a Canadian, a Mexican and a Japanese site that the parser must skip. `ValidDate`/`ValidTime` are UTC. The full file is about 1 MB and 4,367 sites; tests never download it.

The Phoenix, Alaska and Hawaii time-zone cases for the API parser (`MST`, `AKST`, `HST` and so on) are hand-written variants of `current-ok.json`: I have no key to record real responses from those areas.
