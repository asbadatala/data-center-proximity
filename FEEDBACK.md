# Feedback

Running queue of Ankit's small requests. One line each.

## Queued

- 2026-11-28. Should the theme follow the system setting on a first visit?
- 2026-11-28. Sweep the remaining cancelled sites for denials that are still under appeal.
- 2026-11-28. Hint for people who blocked location on how to turn it back on.
- 2026-11-28. Markers that differ by more than color. Violet and gray are close for tritanopia.

## Planned

None.

## Shipped

- 2026-12-08. The welcome modal shows on every new visit; dismissal is in-memory for that load only (no localStorage). Share-preview OG dots use the map pin orange-red (`PIN_COLOR`) instead of blue distance-band colours.
- 2026-11-30. Three optional layers in Layers, off by default: Hazard risk (FEMA), Water stress (WRI), Transmission lines (345 kV+). Each has a compact legend and an info icon; only one shaded layer shows at a time.
- 2026-11-30. Coverage grows from 2,535 to 3,415 sites by merging Data Centers Near Me, Epoch AI and OpenStreetMap; approximate pins fall from 1,565 to 1,316. Each site's dialog names its point's precision and source, and lists its sources. The dataset is ODbL 1.0.
- 2026-11-29. The search answer is a list of the five nearest sites, each with a chevron; no distance dialog, no within-1-mile line. The box clears after a search, and typing hides the last result.
- 2026-11-29. Status filters, theme and an About link moved into Layers; the Settings and Filters buttons are gone. Data centers shows the count on the map, impaired waters EPA's nationwide count.
- 2026-11-29. Popups lead with "N miles away". The stream popup lists one problem per line, opens on hover, and goes back to a hover preview after Details closes.
- 2026-11-29. Approximate pins say "Map point is approximate"; "listed at city or county level" and "off by miles" are gone. North Slope Borough no longer reads "Borough County".
- 2026-11-29. Air quality lists one reading per row against a "Healthy limit"; its sources and caveats are behind an info icon.
- 2026-11-29. Stream modal: the approval paragraph, chip, uses heading and EPA category line are gone; the TMDL definition is a tooltip; headers are easier to scan.
- 2026-11-29. No tooltips on close buttons.
- 2026-11-28. Playwright stays out of CI; AGENTS.md says which e2e specs to run for a change (see DECISIONS.md).
- 2026-11-28. The map can't zoom out past the US and its territories.

- 2026-11-28. Cancelled or withdrawn sites stay on the map, and they count in the nearest ranking and the within-1-mile and within-3-mile counts only when no other status is showing (F7b).
- 2026-11-28. A bare visit that has not granted or blocked location shows a welcome choice to find data centers nearby or explore first, and that choice is remembered. Already-granted permission still locates quietly. A blocked permission skips the choice.
