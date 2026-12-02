export {};
type Id = string;
const x = Id; // @expect 2693
const product = "a" * 2; // @expect 2362
if (1 === "1") { // @expect 2367
  console.log(x, product);
}
function needs(s: string, n: number): string {
  return s + n;
}
const parts = ["a", "b"];
needs(...parts); // @expect 2556
const fn = () => 1;
if (fn) { // @expect 2774
  console.log("defined");
}
