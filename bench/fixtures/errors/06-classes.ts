export {};
class Animal {
  constructor(public name: string) {}
}
class Dog extends Animal {
  constructor() {} // @expect 2377
}
class Counter {
  private value = 0;
}
new Counter().value; // @expect 2341
class Box {
  size: number; // @expect 2564
}
interface Shape {
  area(): number;
}
class Square implements Shape {} // @expect 2420
console.log(Dog, Box, Square);
