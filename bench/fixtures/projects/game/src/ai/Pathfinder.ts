export class Pathfinder {
  /** Returns every step between two tiles. */
  findPath(from: number, to: number): number[] {
    const path: number[] = [];
    for (let i = from; i <= to; i++) path.push(i);
    return path;
  }
}
