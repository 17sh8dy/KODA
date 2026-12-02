import { missing } from "./does-not-exist"; // @expect 2307
import { nothing } from "./01-names"; // @expect 2305
console.log(missing, nothing);
