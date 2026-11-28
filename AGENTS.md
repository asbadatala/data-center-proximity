<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Testing

- For a small change, run typecheck, lint and unit tests (`npm run typecheck`, `npm run lint`, `npm test`), and add only the e2e spec for the area you touched, run once (for example `npx playwright test e2e/streams.spec.ts`).
- `npm run test:e2e:changed` runs the e2e specs changed against `main`. It does not pick up a spec whose component changed but whose spec file didn't, so name that spec yourself.
- Run the full Playwright suite (`npm run test:e2e`) only for larger changes, or when asked.
- Don't use `--repeat-each` or raise `--workers`. Each test opens a WebGL map, and many at once cause timeouts that look like failures.
- CI runs typecheck, lint, unit tests and the build. It does not run Playwright.
