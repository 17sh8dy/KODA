export {};
function f(x): number { // @expect 7006
  return x ? 1 : 0;
}
function g(): number { // @expect 2366
  if (Math.random() > 0.5) return 1;
}
function h() {
  await Promise.resolve(); // @expect 1308
}
console.log(f, g, h);
