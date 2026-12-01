// H06-H09：Runtime API 逐步驱动独立探针
import assert from "node:assert/strict";
const ROOT = process.env.ACC_ROOT ?? new URL("../../../compiler", import.meta.url).pathname;
const J = await import(`${ROOT}/runtime/jrt.ts`);
const { Runtime, JN_GC_FLAG_DEAD, JN_GC_FLAG_MARKED, Fault } = J;
const S = "acc_probe:1:1";
function setup(hookFault: (lbl: string) => boolean) {
  const rt = new Runtime(200_000, { gcAuditMode: "stress", gcCollectThreshold: Number.POSITIVE_INFINITY });
  rt.enter();
  const hooks: string[] = [];
  rt.defineType("Hk", { fields: ["label"], hook: (sv: any) => { const l = sv.f.label?.sb?.text ?? "?"; hooks.push(l); if (hookFault(l)) throw new Fault("DIVIDE_BY_ZERO", "probe", S); } });
  rt.defineType("Nd", { fields: ["h", "a", "b"], hook: null });
  rt.defineGcType(1, { kind: "gc_ref", nullable: true });
  rt.defineGcType(2, { kind: "struct", typeKey: "Nd", fields: [{ name: "a", descIdx: 1 }, { name: "b", descIdx: 1 }] });
  const mkNd = (lbl: string, a: any, b: any) => rt.gcAlloc("Nd", rt.rec("Nd", { h: rt.rec("Hk", { label: rt.literal(lbl) }, S), a, b }, S), S, null, 2);
  // live：栈根 + 另一个存活持有者 other（other.a -> live）
  const sf = rt.gcShadowPush("drv", 2, ["live", "other"], S);
  const live = mkNd("live", null, null);
  const liveCell = rt.decl("live", live, true, S);
  rt.gcShadowSet(sf, 0, live, S); rt.gcShadowBindCell(sf, 0, liveCell, S);
  const other = mkNd("other", rt.gcRetain(live, S), null);
  const otherCell = rt.decl("other", other, true, S);
  rt.gcShadowSet(sf, 1, other, S); rt.gcShadowBindCell(sf, 1, otherCell, S);
  rt.enter();
  const sf2 = rt.gcShadowPush("mk", 3, ["x", "y", "z"], S);
  // 三对象环 x -> y -> z -> x，x.b -> live，z.b -> live
  const x = mkNd("x", null, rt.gcRetain(live, S));
  const xc = rt.decl("x", x, true, S); rt.gcShadowSet(sf2, 0, x, S); rt.gcShadowBindCell(sf2, 0, xc, S);
  const y = mkNd("y", null, null);
  const yc = rt.decl("y", y, true, S); rt.gcShadowSet(sf2, 1, y, S); rt.gcShadowBindCell(sf2, 1, yc, S);
  const z = mkNd("z", rt.gcRetain(x, S), rt.gcRetain(live, S));
  const zc = rt.decl("z", z, true, S); rt.gcShadowSet(sf2, 2, z, S); rt.gcShadowBindCell(sf2, 2, zc, S);
  x.obj.cell.value.f.a = rt.gcRetain(y, S);
  y.obj.cell.value.f.a = rt.gcRetain(z, S);
  const wx = rt.gcWeakCreate(x, S);
  rt.gcShadowPop(sf2, S);
  rt.exit(S);
  return { rt, live, other, x, y, z, wx, hooks, sf };
}
// H06：拆边遍中途逐拍观察 DEAD 位与 rc
{
  const { rt, live, x, y, z, wx } = setup(() => false);
  assert.equal(live.obj.rc, 4, "live 初始 rc = 栈根 + other + x + z");
  rt.gcSweepBegin(S);
  for (const o of [x, y, z]) assert.equal(o.obj.flags & JN_GC_FLAG_DEAD, 0);
  rt.sweepInvalidateWeak(S);
  assert.equal(rt.gcWeakUpgrade(wx, S), null);
  // x 两条边：a->y(W)、b->live
  rt.sweepDetachEdge(x.obj.id, 1, { site: S });
  assert.equal(y.obj.rc, 1); assert.equal(live.obj.rc, 4);
  rt.sweepDetachEdge(x.obj.id, 2, { site: S });
  assert.equal(live.obj.rc, 3, "x.b->live 恰好 rc-- 一次");
  for (const o of [x, y, z]) assert.equal(o.obj.flags & JN_GC_FLAG_DEAD, 0, "H06 拆边遍中途 DEAD 位必须为 0");
  rt.sweepDetachEdge(y.obj.id, 1, { site: S });
  // z：a->x、b->live，在 z 的第 2 条边注入首次故障
  rt.sweepDetachEdge(z.obj.id, 1, { site: S });
  const r = rt.sweepDetachEdge(z.obj.id, 2, { injectFault: true, site: S });
  assert.equal(r.outcome, "RECOVERABLE_FAULT");
  assert.equal(live.obj.rc, 2, "故障前已 rc-- 一次");
  assert.throws(() => rt.sweepDetachEdge(z.obj.id, 2, { site: S }));
  assert.equal(live.obj.rc, 2, "续做不重复 release");
  rt.sweepFinishDetachPass(S);
  for (const o of [x, y, z]) assert.equal(o.obj.flags & JN_GC_FLAG_DEAD, 0, "拆边遍结束 DEAD 仍为 0");
  // teardown：x 逐字段，看每字段后 DEAD 位
  const xs = rt.gcDomain.sweepState.planById.get(x.obj.id);
  rt.sweepTeardownField(x.obj.id, 1, { site: S });
  const n = xs.teardownSteps.length;
  if (n > 1) assert.equal(x.obj.flags & JN_GC_FLAG_DEAD, 0, "x 未完成全部字段前不得 DEAD");
  for (let f = 2; f <= n; f++) rt.sweepTeardownField(x.obj.id, f, { site: S });
  assert.notEqual(x.obj.flags & JN_GC_FLAG_DEAD, 0, "x 末字段完成即 DEAD");
  assert.equal(y.obj.flags & JN_GC_FLAG_DEAD, 0, "y 尚未提交");
  console.log(`H06 pass（x teardown 步数 ${n}）`);
}
// H07：gcCollectCycles 整体：环指向存活对象且存活对象另有引用
{
  const { rt, live, other, x, y, z, hooks } = setup(() => false);
  const res = rt.gcCollectNowForTest(S);
  assert.equal(res.whiteCount, 3); assert.equal(res.collectedCount, 3);
  assert.equal(live.obj.rc, 2, "live 剩栈根 + other");
  assert.equal(other.obj.rc, 1);
  assert.deepEqual(hooks.sort(), ["x", "y", "z"]);
  assert.equal(live.obj.flags & JN_GC_FLAG_MARKED, 0);
  assert.equal(rt.gcDomain.inFinalizer, false);
  const gcDrops = rt.events.filter((e: any) => e.what === "gc").length;
  assert.equal(gcDrops, 3);
  // 再收集一次：W 为空，不重复
  const res2 = rt.gcCollectNowForTest(S);
  assert.equal(res2.whiteCount, 0);
  assert.equal(live.obj.rc, 2);
  console.log("H07 pass");
}
// H08：gcCollectCycles 首次钩子故障：做完本轮后抛出，rc 正确
{
  const { rt, live, x, y, z, hooks } = setup((l) => l === "y");
  let caught: any = null;
  try { rt.gcCollectNowForTest(S); } catch (e) { caught = e; }
  assert.ok(caught instanceof Fault && caught.fault === "DIVIDE_BY_ZERO", `首次故障原名抛出，实得 ${caught}`);
  for (const o of [x, y, z]) assert.notEqual(o.obj.flags & JN_GC_FLAG_DEAD, 0, "全部提交");
  assert.deepEqual(hooks.sort(), ["x", "y", "z"]);
  assert.equal(live.obj.rc, 2);
  assert.equal(rt.gcDomain.sweepState, null);
  assert.equal(rt.gcDomain.inFinalizer, false);
  console.log("H08 pass");
}
// H09：两次钩子故障：升格 FAULT_DURING_TEARDOWN，未完成对象不提交
{
  const { rt, x, y, z, hooks } = setup((l) => l === "x" || l === "z");
  let caught: any = null;
  try { rt.gcCollectNowForTest(S); } catch (e) { caught = e; }
  assert.ok(caught instanceof Fault && caught.fault === "FAULT_DURING_TEARDOWN", `二次故障升格，实得 ${caught?.fault}`);
  assert.notEqual(x.obj.flags & JN_GC_FLAG_DEAD, 0);
  assert.notEqual(y.obj.flags & JN_GC_FLAG_DEAD, 0);
  assert.equal(z.obj.flags & JN_GC_FLAG_DEAD, 0, "z 未提交");
  console.log(`H09 pass hooks=${hooks.join(",")}`);
}
