export {};
function parse(input: unknown): number {
  return input.length; // @expect 18046
}
const key = "a" as string;
const obj = { a: 1 };
obj[key]; // @expect 7053
console.log(parse);
