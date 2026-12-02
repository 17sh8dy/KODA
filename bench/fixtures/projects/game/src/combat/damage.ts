export function calculateDamage(base: number, armor: number): number {
  return Math.max(0, base - armor);
}
