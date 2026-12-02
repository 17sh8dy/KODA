export {};
function find(xs: string[]): string | undefined {
  return xs[0];
}
find([]).length; // @expect 2532
const el = null as string | null;
el.length; // @expect 18047
