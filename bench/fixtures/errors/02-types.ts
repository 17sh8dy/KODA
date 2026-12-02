export {};
let count: number = "3"; // @expect 2322
function add(a: number, b: number): number {
  return a + b;
}
add(1, "2"); // @expect 2345
add(1); // @expect 2554
count = add(count, 1);
