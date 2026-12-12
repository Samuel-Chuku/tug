// The parts of d3-shape and d3-hierarchy Tug uses (geometry only). Declared here instead of adding @types packages.
declare module 'd3-shape' {
  type Acc<T> = (d: T, i: number) => number;
  interface Gen<T> { (data: T[]): string | null; x(f: Acc<T>): Gen<T>; y(f: Acc<T>): Gen<T>; y0(v: number | Acc<T>): Gen<T>; y1(f: Acc<T>): Gen<T>; curve(c: unknown): Gen<T> }
  export function line<T>(): Gen<T>;
  export function area<T>(): Gen<T>;
  export const curveMonotoneX: unknown;
}
declare module 'd3-hierarchy' {
  export interface Node<T> { data: T; value?: number; x: number; y: number; r: number; children?: Node<T>[]; leaves(): Node<T>[]; sum(f: (d: T) => number): Node<T>; sort(f: (a: Node<T>, b: Node<T>) => number): Node<T> }
  export function hierarchy<T>(data: T, children?: (d: T) => T[] | undefined): Node<T>;
  export function pack<T>(): { size(s: [number, number]): ReturnType<typeof pack<T>>; padding(p: number): ReturnType<typeof pack<T>>; (root: Node<T>): Node<T> };
}
