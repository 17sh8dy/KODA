export class Matrix {
  multiply(a: number[][], b: number[][]): number[][] {
    return a.map((row) => (b[0] ?? []).map((_, j) => row.reduce((sum, value, k) => sum + value * (b[k]?.[j] ?? 0), 0)));
  }

  transpose(m: number[][]): number[][] {
    return (m[0] ?? []).map((_, i) => m.map((row) => row[i] ?? 0));
  }
}
