// 验收线留出探针：句柄表销毁期协议（S-18）的边角——直接调 Runtime（与 jrt_tests 同法，J5：只在测试里调用）
// 运行：node docs/tests/2026-11-16_s2_2_3_batch3_acceptance_probes/c03_destroy.ts
import assert from "node:assert/strict";
import { Runtime } from "../../../compiler/runtime/jrt.ts";

const S = "c03";
type V = any;
let n = 0;
function t(name: string, fn: () => void): void {
  try { fn(); n++; console.log(`ok - ${name}`); } catch (e) { console.log(`NOT OK - ${name}: ${(e as Error).message}`); }
}
function mk(opts?: { strict?: boolean }) {
  const rt = new Runtime(1_000_000, opts ?? {}) as V;
  const order: number[] = [];
  const extra = new Map<number, () => void>();
  rt.defineType("H", { fields: ["id", "next"], hook: (self: V) => { const id = Number(self.f.id.v); order.push(id); extra.get(id)?.(); } });
  const mkH = (id: number, next: V = null) => rt.newHandle("H", rt.rec("H", { id: rt.int(BigInt(id), "i64"), next }, S), S);
  const objOf = (h: V) => rt.htab.entries[h.idx].cell.value;
  return { rt, order, extra, mkH, objOf };
}

t("c03-1 主柄循环持有（a.next = 主柄 b，b.next = 主柄 a）：外部没有主柄，销毁期每个钩子恰好一次、无 DOUBLE_DROP、无泄漏", () => {
  const { rt, order, mkH, objOf } = mk();
  rt.enter();
  const a = mkH(10); const b = mkH(11);
  objOf(a).f.next = b; objOf(b).f.next = a; // 循环：两个主柄都只在对方对象里
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 11]);
  assert.equal(rt.leaks().length, 0, JSON.stringify(rt.leaks().map((l: V) => l.message)));
  assert.equal(rt.htab.state, "Drained");
});

t("c03-2 写 guard（计数 -1）的表项同样跳过：记事件、不析构；guard 之后归还不补做", () => {
  const { rt, order, mkH } = mk();
  rt.enter();
  const b = mkH(11);
  const bl = rt.loc(rt.decl("b", b, true, S), [], S);
  const r = rt.call(bl, "get_mut", [], S); assert.ok(r.ok);
  rt.decl("g", r.v, true, S);
  rt.destroyHandleTable(S);
  assert.deepEqual(order, []);
  assert.equal(rt.minorEvents.length, 1);
  rt.exit(S);
  assert.deepEqual(order, [], "归还不补做析构");
});

t("c03-3 钩子里对未处理表项取 guard 并在钩子内归还：该项轮到时计数已回 0，照常析构", () => {
  const { rt, order, extra, mkH } = mk();
  rt.enter();
  const a = mkH(10); const b = mkH(11);
  rt.decl("a", a, true, S);
  const wb = rt.call(rt.loc(rt.decl("b", b, true, S), [], S), "weak", [], S);
  extra.set(10, () => {
    rt.enter();
    const r = rt.call(rt.loc(rt.decl("w", wb, true, S), [], S), "get", [], S);
    assert.ok(r.ok, "未处理表项照常返回");
    rt.decl("g", r.v, true, S);
    rt.exit(S); // guard 归还
  });
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 11]);
  assert.equal(rt.minorEvents.length, 0);
  assert.equal(rt.leaks().length, 0);
});

t("c03-4 钩子里对已处理表项 get 得 Invalid，弱柄槽位规范化为 null", () => {
  const { rt, order, extra, mkH } = mk();
  rt.enter();
  const a = mkH(10); const b = mkH(11);
  const wa = rt.call(rt.loc(rt.decl("a", a, true, S), [], S), "weak", [], S);
  rt.decl("b", b, true, S);
  let res: V = undefined; let slot: V = undefined;
  extra.set(11, () => {
    rt.enter();
    const c = rt.decl("w", wa, true, S);
    res = rt.call(rt.loc(c, [], S), "get", [], S);
    slot = c.value;
    rt.exit(S);
  });
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10, 11]);
  assert.equal(res.ok, false);
  assert.equal(res.v.v, "Invalid");
  assert.equal(slot, null, "C15 规范化");
});

t("c03-5 destroyHandleTable 调两次：第二次无动作", () => {
  const { rt, order, mkH } = mk();
  rt.enter();
  rt.decl("a", mkH(10), true, S);
  rt.destroyHandleTable(S);
  rt.destroyHandleTable(S);
  assert.deepEqual(order, [10]);
});

t("c03-6 Drained 之后：弱柄与 null 的 == 为真（全部弱柄视为相等），两个不同对象的弱柄 == 为真", () => {
  const { rt, mkH } = mk();
  rt.enter();
  const a = mkH(10); const b = mkH(11);
  const wa = rt.call(rt.loc(rt.decl("a", a, true, S), [], S), "weak", [], S);
  const wb = rt.call(rt.loc(rt.decl("b", b, true, S), [], S), "weak", [], S);
  assert.equal(rt.call(wa, "eq", [wb], S), false, "Open 时不同对象不等");
  rt.destroyHandleTable(S);
  assert.equal(rt.call(wa, "eq", [wb], S), true);
  assert.equal(rt.call(wa, "eq", [null], S), true);
});

t("c03-7 严格模式：销毁中途抛故障后表停在 Destroying；再调一次不会继续处理剩下的表项（观察，不判对错）", () => {
  const { rt, order, mkH } = mk({ strict: true });
  rt.enter();
  const a = mkH(10); const b = mkH(11);
  rt.decl("a", a, true, S);
  const r = rt.call(rt.loc(rt.decl("b", b, true, S), [], S), "get", [], S); // idx 1 有 guard
  rt.decl("g", r.v, true, S);
  const c = mkH(12); rt.decl("c", c, true, S);
  try { rt.destroyHandleTable(S); } catch (e) { console.log(`   抛出：${(e as Error).message}`); }
  console.log(`   state=${rt.htab.state} order=${JSON.stringify(order)} pending=${JSON.stringify([...rt.htab.pending])}`);
  rt.destroyHandleTable(S);
  console.log(`   再调一次：state=${rt.htab.state} order=${JSON.stringify(order)}`);
});
console.log(`${n} passed`);
