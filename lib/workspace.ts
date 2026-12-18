// Dimensionless graphic envelopes, intentionally independent of file and anatomy.
export const defaults = { peak: 7, delay: 4 };
export type Settings = typeof defaults;
export const days = 28;
export function curves(day: number, { peak, delay }: Settings) {
  const pulse = (t: number, p: number, k: number) =>
    Math.pow(t / p, k) * Math.exp(k * (1 - t / p));
  return [
    0.93 * pulse(day, peak, 3.7),
    0.78 * pulse(Math.max(0, day - delay), peak + 3, 2.5),
  ];
}
