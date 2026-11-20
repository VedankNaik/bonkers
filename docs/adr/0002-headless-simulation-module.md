# Simulation is a headless module, separate from rendering

All game and physics simulation lives in a standalone TypeScript module with no Three.js or DOM imports. It advances on a fixed tick, consumes per-tick input commands, and emits state that the renderer only reads. This is in place from the first commit, even though the first slice is single-player in the browser, so the same simulation can later run unchanged on the authoritative Node server.
