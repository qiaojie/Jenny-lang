// H11：gcAlloc 触发的收集抛首次可恢复故障时，在途操作数 v 必须被析构（不泄漏、不多留 rc）
import assert from "node:assert/strict";
const ROOT = process.env.ACC_ROOT ?? new URL("../../../compiler", import.meta.url).pathname;
const { Runtime, Fault } = await import(`${ROOT}/runtime/jrt.ts`);
const S = "acc_h11:1:1";
const rt = new Runtime(200_000, { gcAuditMode: "off", gcCollectThreshold: Number.POSITIVE_INFINITY });
rt.enter();
const hooks: string[] = [];
rt.defineType("Hk", { fields: ["label"], hook: (sv: any) => { const l = sv.f.label?.sb?.text ?? "?"; hooks.push(l); if (l === "boom") throw new Fault("DIVIDE_BY_ZERO", "probe", S); } });
rt.defineType("Nd", { fields: ["h", "a"], hook: null });
rt.defineGcType(1, { kind: "gc_ref", nullable: true });
rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }] });
const mk = (lbl: string, a: any) => rt.gcAlloc("Nd", rt.rec("Nd", { h: rt.rec("Hk", { label: rt.literal(lbl) }, S), a }, S), S, null, 2);
const sf = rt.gcShadowPush("drv", 1, ["anchor"], S);
const anchor = mk("anchor", null);
const ac = rt.decl("anchor", anchor, true, S); rt.gcShadowSet(sf, 0, anchor, S); rt.gcShadowBindCell(sf, 0, ac, S);
rt.enter();
const sf2 = rt.gcShadowPush("mk", 1, ["c"], S);
const c = mk("boom", null);
const cc = rt.decl("c", c, true, S); rt.gcShadowSet(sf2, 0, c, S); rt.gcShadowBindCell(sf2, 0, cc, S);
(c.obj.cell.value as any).f.a = rt.gcRetain(c, S); // 自环
rt.gcShadowPop(sf2, S);
rt.exit(S);
// 打开阈值：下一次分配触发收集，收集里 boom 钩子抛首次可恢复故障
rt.gcDomain.collectThreshold = 1;
const rcBefore = anchor.obj.rc;
let caught: any = null;
try { mk("inflight", rt.gcRetain(anchor, S)); } catch (e) { caught = e; }
assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO", `应抛首次故障，实得 ${caught}`);
assert.ok(hooks.includes("inflight"), `在途操作数的钩子须运行（已析构），hooks=${hooks.join(",")}`);
assert.equal(anchor.obj.rc, rcBefore, "在途操作数持有的 anchor 引用须归还");
console.log(`H11 pass hooks=${hooks.join(",")} anchor.rc=${anchor.obj.rc}`);
