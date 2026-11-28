# Decisions

Choices already visible in git history. The date is the day of the commit or pull request that made the choice.

## 2026-11-21. Static JSON registry

`0199f45` fetches the Sue CSV, validates it, and commits the JSON the site serves. The rows change about once a month, so the files in git are the dataset and a pull request is the history (`7593e23`).

## 2026-11-23. Modals over a sidebar

PR #5 removes the left sidebar and the phone list sheet. The map is full-bleed. Search, the answer card, the pin preview, and the detail dialog sit on top of it.

## 2026-11-24. National scope

PR #17 maps the Sue US registry instead of Northern Virginia alone. Search takes a US address. Virginia air permits still attach only where a Northern Virginia site matches.

## 2026-11-24. Uniform pins

PR #7 draws every data center as one disc and keeps status in text. PR #17, the same day, sets that shared color to `#E4572E`.

## 2026-11-25. The name is How Close

PR #29 changes the user-facing name to How Close. The repository and the npm package stay `data-center-proximity`.

## 2026-11-25. Light is the default theme

PR #29 leaves a first visit light, including when the operating system prefers dark, so the first paint does not flash dark. System, Light, and Dark stay in Settings, and a saved choice wins.

## 2026-11-25. "What does this mean" is one button

Unmerged PR #31 adds a single button, "What does this mean for me?", after a location is resolved. There is no text box. That branch removes the free-text Ask mode. The button is not in the shipped app.

## 2026-11-28. A welcome choice before asking for location

A bare page whose location permission is still a prompt, or unknown, shows a short choice. One button asks the browser for the device location. The other, the close button, and Escape close the dialog and do not ask. The choice is saved on the device, so the next visit does not ask again. A permission that is already granted still locates quietly, as PR #48 does. A permission that is denied skips the choice and keeps the default map. Use my location still explains that access is off. A shared link still opens that place and does not ask.

## 2026-11-28. Denied (under appeal) counts in nearest

A local denial that is still in court is not a withdrawn project. Cancelled sites stay out of the default nearest ranking and the within-1-mile and within-3-mile counts. Denied (under appeal) is its own status, with its own label and marker, and it counts. Two registry rows that Sue still marks cancelled are corrected in `data/status-overrides.json`, with the source and the date. The monthly refresh reapplies that file and flags a row when the registry status is no longer the one the correction replaced. The other cancelled sites are unchanged.

## 2026-11-27. Cancelled sites are gray

PR #47 keeps the same dot and paints cancelled or withdrawn sites `#78716c`, lighter than a site still in play. Those pins were reading as operating sites. Nearest-site ranking was left unchanged.
