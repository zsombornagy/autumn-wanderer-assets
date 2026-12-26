// How strong the look is: 0 as it was, 1 about like the pictures we compare with, more is too much. Turned while playing in src/tune.ts
export const START = { darks: 1.6, colour: 1.6, green: 1.6, blue: 1.6, mist: 1.8 };
export type Look = keyof typeof START;
export const LOOK: Record<Look, number> = { ...START };
