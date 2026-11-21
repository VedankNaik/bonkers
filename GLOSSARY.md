# Bonkers

A wobbly physics party brawler: players control floppy physics-driven bodies and try to knock each other out of the arena.

## Match flow

**Sandbox**:
A mode with no rounds or score, where characters simply respawn after a ring-out.
_Avoid_: Practice, free play, training

**Match**:
A full contest between players, won by the first to win a set number of rounds.
_Avoid_: Game, session

**Round**:
One fight within a match that ends when only one character is left in the arena.
_Avoid_: Bout, life

**Ring-out**:
A character falling below the arena's kill height; the only way to be eliminated. Hanging off the edge is not a ring-out.
_Avoid_: Death, KO, kill

**Kill height**:
The height below the arena at which a falling character counts as rung out.
_Avoid_: Death plane, kill zone

**Respawn**:
A character being put back standing on the arena, clear of other characters: in the Sandbox, after a ring-out delay or when its player asks.
_Avoid_: Revive, reset, resurrect

**Simulation mode**:
A Sandbox setting in which every Dummy fights as an NPC; the player either keeps control of their own character or hands it over too and watches.
_Avoid_: Bot mode, demo mode, auto mode

## Actors

**Player**:
A human taking part, who controls exactly one character.
_Avoid_: User, client

**Character**:
A floppy, physics-driven body that fights in the arena, controlled by a player, by the computer as an NPC, or left as a dummy.
_Avoid_: Brawler, avatar, ragdoll, pawn

**NPC**:
A character controlled by the computer that fights like a player would, knowing only what a player could see.
_Avoid_: Bot, AI, CPU

**Host**:
The player whose browser runs the authoritative simulation for a room.
_Avoid_: Server, owner, leader

**Room**:
A group of players joined together by a shared room code to play online.
_Avoid_: Lobby, server, session

## Control

**Aim point**:
The world-space point a player's hands reach toward, regardless of which camera they use.
_Avoid_: Target, crosshair, look direction

**Orbit camera**:
A camera that follows the player's character and is turned with the mouse; the aim point is screen centre.
_Avoid_: Third-person camera, follow cam

**Arena camera**:
A fixed, angled camera over the whole arena; the aim point is under the mouse cursor.
_Avoid_: Fixed camera, overview, top-down

## Combat

**Hand**:
One of a character's two independently controlled grippers, each able to reach, grab, hold and release.
_Avoid_: Arm (when meaning the controllable unit)

**Grab**:
A hand holding onto something (a character or the arena itself), so the character is physically attached to it until release.
_Avoid_: Grip, hold, latch

**Punch**:
A fast swing of a hand that is not holding anything.
_Avoid_: Hit, attack

**Stun**:
A temporary state where a character goes limp and cannot act, triggered when its stun meter fills.
_Avoid_: Knockdown, KO, daze

**Stun meter**:
A per-character gauge filled by hard impacts to the head (from any source) and draining over time.
_Avoid_: Health, HP, damage

## Places

**Arena**:
The platform a round is fought on, floating above its kill height.
_Avoid_: Map, level, stage

**Dummy**:
A character not controlled by any player or by the computer; it only stands and balances, and exists as a target for testing.
_Avoid_: Punching bag, training dummy
