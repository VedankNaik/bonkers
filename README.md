# Bonkers

Wobbly physics party brawler that runs in the browser. Grab, punch, and throw your friends out of the arena.

## Planned stack

- Three.js (rendering)
- Rapier WASM (physics, active ragdolls)
- TypeScript + Vite
- Online (later): host's browser runs the authoritative sim, peers connect over WebRTC, small signalling service for room codes (see docs/adr/0003)
