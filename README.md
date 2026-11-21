# Bonkers

Wobbly physics party brawler that runs in the browser. Grab, punch, and throw your friends out of the arena.

## Development

```sh
pnpm install
pnpm dev        # local dev server
pnpm test       # headless sim tests (Vitest)
pnpm lint       # includes the sim boundary rule (ADR 0002)
pnpm typecheck
pnpm build      # static site in dist/
```

Code lives in two areas: `src/sim` (headless simulation, no Three.js or DOM; enforced by ESLint and a DOM-free tsconfig) and `src/client` (rendering, input, fixed-tick loop). Every push and PR is checked by `.github/workflows/ci.yml`; Vercel's GitHub integration deploys `main` to production and each PR to a preview URL.

## Planned stack

- Three.js (rendering)
- Rapier WASM (physics, active ragdolls)
- TypeScript + Vite
- Online (later): host's browser runs the authoritative sim, peers connect over WebRTC, small signalling service for room codes (see docs/adr/0003)
