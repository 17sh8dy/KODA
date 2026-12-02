export {};
interface User {
  name: string;
  age?: number;
}
const u: User = { name: "a" };
u.email; // @expect 2339
u.nme; // @expect 2551
const v: User = { name: "b", role: "x" }; // @expect 2353
const w: User = {}; // @expect 2741
u.age.toFixed(); // @expect 18048
console.log(v, w);
