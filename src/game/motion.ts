// How the characters move: gait, jumping, gliding and rolling. Shared by the movement (character.ts) and the animation (pose.ts)

/** Walking and running speed of the wanderer, m/s */
export const WALK = 2.1,
  RUN = 6.8;
/** Jumping: gravity (a little more than real, so that jumps feel quick), take-off speed standing and running, crouch before take-off */
export const GRAVITY = 17,
  LIFT = 4.7,
  LIFT_RUN = 4.4,
  CROUCH = 0.15,
  CROUCH_RUN = 0.04;
/** From the feet to the top of the head (with the hat), m: how close a jump can come to a ceiling */
export const HEAD = 1.75;
/** Gliding on the cape: steady sink rate and forward speed, m/s, and how far the body tips forward, radians */
export const SINK = 1.7,
  GLIDE = 7.5,
  GLIDE_TILT = 1.2;
/** Rolling: how long a forward roll takes, s, and its speed, m/s */
export const ROLL = 0.72,
  ROLL_SPEED = 5.2;
