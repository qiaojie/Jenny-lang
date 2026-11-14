// ============================================================================
// S2.2-2 第 1 项：`new handle T { … }` 产生 `AllocHandle` 推导事实（core/04 §5.1、next/05 §8 第 3 条、台账 H-1）
//
// 推导事实只在推导集里（不进签名）：函数体里的构造点产生，经调用图与闭包构造点并入调用方，`AllocGC` 与 `AllocHandle` 分开记。
// 这里不经检查器，直接对解析出的模块跑效应推导（`inferSingle`），逐函数断言集合——`WorkStealing` 投递入口据这两项拦截（`E0704`，
// 随 S3 的并发库放开），所以事实本身的有无要有断言守着，不能等并发卷回归时才发现推导链断了。
// 运行：node tests/sema/handle_effect_tests.ts（也由 tests/sema/run_tests.ts 引入）
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { coreOf } from "../../src/core/lower.ts";
import { inferSingle } from "../../src/verify/effect_inferencer.ts";

function setsOf(src: string): Map<string, string[]> {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  assert.ok(pr.file !== null, "解析失败");
  const rep = inferSingle(coreOf(pr.file));
  const out = new Map<string, string[]>();
  for (const [fn, set] of rep.sets) out.set(fn.name, [...set].sort());
  return out;
}

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const HEAD = "struct T { v: i64 }\n";

test("new handle 的构造点产生 AllocHandle，不是 AllocGC", () => {
  const s = setsOf(HEAD + "fn mk() -> handle(own) T { return new handle T { v: 1 } }\n");
  assert.deepEqual(s.get("mk"), ["AllocHandle"]);
});

test("AllocHandle 经调用图并入调用方（直接与间接）", () => {
  const s = setsOf(
    HEAD +
      "fn mk() -> handle(own) T { return new handle T { v: 1 } }\n" +
      "fn user() -> void { val o: handle(own) T = mk() }\n" +
      "fn outer() -> void { user() }\n",
  );
  assert.deepEqual(s.get("user"), ["AllocHandle"]);
  assert.deepEqual(s.get("outer"), ["AllocHandle"]);
});

test("闭包构造点：体里的 new handle 并入外围函数（M-K5-06）", () => {
  const s = setsOf(
    HEAD +
      "fn wrap() -> void {\n" +
      "  val f: fn() -> void = fn() -> void { val o: handle(own) T = new handle T { v: 2 } }\n" +
      "}\n",
  );
  assert.deepEqual(s.get("wrap"), ["AllocHandle"]);
});

test("只用句柄不分配的函数没有 AllocHandle：get / get_mut / weak / is_borrowed 都不产生", () => {
  const s = setsOf(
    HEAD +
      "fn use(h: handle T, o: handle(own) T) -> i64 ! HandleError {\n" +
      "  val g: borrow T = h.get()?\n" +
      "  val w: handle T = o.weak()\n" +
      "  val b: bool = o.is_borrowed()\n" +
      "  return g.v\n" +
      "}\n",
  );
  assert.deepEqual(s.get("use"), []);
});

test("同一函数里 new handle 与 new gc 各记各的", () => {
  const s = setsOf(
    HEAD +
      "fn both() -> void {\n" +
      "  val o: handle(own) T = new handle T { v: 1 }\n" +
      "  val g: gc T = new gc T { v: 2 }\n" +
      "}\n",
  );
  assert.deepEqual(s.get("both"), ["AllocGC", "AllocHandle"]);
});

test("新增位置调用 / rcheck 围栏体里的 new handle 同样产生（语句体不被跳过）", () => {
  const s = setsOf(
    HEAD +
      "struct S { slot: handle(own) T }\n" +
      "fn place(h: handle S) -> void ! HandleError {\n" +
      "  h.get_mut()?.slot = new handle T { v: 3 }\n" +
      "}\n" +
      "fn fence(v: Vec<T>) -> void {\n" +
      "  rcheck(v) {\n" +
      "    val o: handle(own) T = new handle T { v: 4 }\n" +
      "  }\n" +
      "}\n",
  );
  assert.deepEqual(s.get("place"), ["AllocHandle"]);
  assert.deepEqual(s.get("fence"), ["AllocHandle"]);
});

if (process.exitCode === undefined || process.exitCode === 0) console.log("handle_effect_tests 全部通过");
