AirNow current-observation responses for `aqi/route` and `lib/airnow.ts` tests. All are for `GET /aq/observation/current/ziplatlong/`, which replaced the retired `/aq/observation/latLong/current/`.

- `current-ok.json` is a real response recorded with a valid key for lat 39.04, lon -77.49, saved verbatim.
- `invalid-key.json` was recorded from the live API with a deliberately invalid key (HTTP 401).
- `retired.json` is the error body the retired endpoint returns (HTTP 410), as reported by someone with a valid key. The message is abbreviated.
- `no-value.json` is hand-written: `current-ok.json`'s shape with `nowcastAQI` -1, a defensive case. I haven't seen the new API send it.
- `empty.json` is an empty list, the no-station case. Also hand-written.
