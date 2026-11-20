# Characters are fully physics-driven active ragdolls

Every character is a jointed rigid-body ragdoll whose joints are motor-driven toward target poses, with balance kept by torques — there is no kinematic capsule controller moving the character and no animation-driven body. We chose this over a hybrid (kinematic capsule + visual/on-knockdown ragdoll) because the wobbly, emergent physics of grabs, punches and throws is the core of the game; looser control is accepted and tuned (motor stiffness, balance assist) rather than faked.

## Consequences

"Fully physics-driven" still allows balance assistance: a spring force holds the pelvis at standing height and upright torques keep the torso vertical, while the legs are physical bodies following a procedural stepping pattern. The assist is a force on physical bodies, not a kinematic override — and switching it off is what makes a stunned character go limp. Don't "fix" this into purely leg-supported walking without revisiting this ADR.
