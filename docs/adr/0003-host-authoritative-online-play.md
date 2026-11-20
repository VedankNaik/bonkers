# Online play starts host-authoritative over WebRTC, not on dedicated servers

Online play is first aimed at friends joining a room by code or invite link, so one player's browser (the host) runs the authoritative simulation and the others connect peer-to-peer over WebRTC; the only server is a small signalling/room-code service (plus a TURN relay where networks need it). We chose this over dedicated authoritative Node servers (the original plan, with Colyseus) because a party brawler for 2–4 friends doesn't need anti-cheat, and running a dozen ragdolls per room at 60 Hz on paid servers is real cost for no gain at this stage.

## Considered Options

- **Dedicated authoritative server**: fair and cheat-resistant; needed if public matchmaking with strangers is added later. Not rejected forever: ADR 0002 keeps the same simulation module runnable in Node, so it can be added later by moving where the sim runs.
- **Deterministic lockstep / rollback**: tiny bandwidth, but rolling back many ragdolls is expensive and relies on cross-machine Rapier determinism. Rejected as too risky.

## Consequences

The host has zero latency and a room ends if the host leaves. Accepted for friends-only play.
