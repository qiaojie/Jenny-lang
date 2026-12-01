// H10：gcAlloc 触发收集时在途操作数 v 内的 gc 子对象必须保活（FC-S271-2）
import assert from "node:assert/strict";
const ROOT = process.env.ACC_ROOT ?? new URL("../../../compiler", import.meta.url).pathname;
const { Runtime, JN_GC_FLAG_DEAD } = await import(`${ROOT}/runtime/jrt.ts`);
const S = "acc_h10:1:1";
const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 });
rt.enter();
rt.defineType("Nd", { fields: ["a"], hook: null });
rt.defineGcType(1, { kind: "gc_ref", nullable: true });
rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
const sf = rt.gcShadowPush("drv", 1, ["anchor"], S);
const anchor = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
const ac = rt.decl("anchor", anchor, true, S); rt.gcShadowSet(sf, 0, anchor, S); rt.gcShadowBindCell(sf, 0, ac, S);
// child：只被在途操作数持有（无栈根）
const child = rt.gcAlloc("Nd", rt.rec("Nd", { a: null }, S), S, null, 2);
const parent = rt.gcAlloc("Nd", rt.rec("Nd", { a: child }, S), S, null, 2);
const st = rt.gcDomain.sweepStats;
assert.ok(st.collections >= 1, `应触发过收集，实得 ${st.collections}`);
assert.equal(child.obj.flags & JN_GC_FLAG_DEAD, 0, "H10：在途操作数内的 child 不得被清扫");
assert.equal((parent.obj.cell.value as any).f.a, child);
console.log(`H10 pass collections=${st.collections} nonEmpty=${st.nonEmptyCollections}`);
