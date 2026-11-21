import type { ArenaPartKind, BodyPartName, CharacterSnapshot, HandSide, Vec3 } from '../sim';

/** Where one of a Character's body parts is, as its snapshot shows it. */
export function partOf(character: CharacterSnapshot, part: BodyPartName): Vec3 | undefined {
  return character.bodies.find((b) => b.part === part)?.position;
}

/** Whether one of a Character's Hands is Grabbing the Arena (only the given part of it, if one is given). */
export function grabbingTheArena(character: CharacterSnapshot, side: HandSide, part?: ArenaPartKind): boolean {
  const hand = character.hands[side];
  return hand.state === 'grabbing' && hand.grabbed.kind === 'arena' && (part === undefined || hand.grabbed.part === part);
}
