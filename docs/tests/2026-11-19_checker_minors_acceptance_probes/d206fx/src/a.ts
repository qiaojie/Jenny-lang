import type { ROExp, MutExp } from "./types.ts";
import * as T from "./types.ts";
type RO<T> = ReadonlyMap<string, T>;
type Paren = (ReadonlySet<string>);
type Cyc1 = Cyc2; type Cyc2 = Cyc1;
type Uni = ReadonlyMap<string, number> | Map<string, number>;
const g1: RO<number> = new Map([["a", 1]]);
const g2: ROExp<number> = new Map([["a", 1]]);
const g3: Paren = new Set(["x"]);
const g4: MutExp = new Map();
const g5: T.ROExp<number> = new Map([["a", 1]]);
const g6: Uni = new Map();
export function f(k: string): unknown { (g4 as Map<string, number>).set(k, 1); return [g1, g2, g3, g5, g6]; }
