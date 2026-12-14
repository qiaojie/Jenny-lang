// H06：arena 仍存活、守卫已释放（res.live=false）时 rt.eq 必须报 UAF（单独锁 unwrapArenaGuard 的 !v.res.live 防线）
import { Runtime, Violation } from "../../../compiler/runtime/jrt.ts";
const S = "t";
const rt = new Runtime(50_000);
rt.enter();
const a = rt.arenaNew(rt.int(128n, "isize"), S);
const aCell = rt.decl("a", a, true, S);
const sCell = rt.decl("s", rt.call(rt.loc(aCell, [], S), "alloc_str", [rt.literal("item")], S), true, S);
rt.enter();
const r: any = rt.arenaAccess("borrow_read_slice", "default_err", rt.loc(sCell, [], S), {}, S);
const g = r.v;
rt.decl("g", g, true, S);
rt.exit(S); // 守卫释放，arena 仍存活
let out = "no-throw";
try { out = "returned " + String(rt.eq(g, rt.literal("item"), S)); } catch (e) { out = e instanceof Violation ? "Violation " + (e as any).kind + " " + e.message : "other " + String(e); }
console.log("res.live=" + g.res.live + " ->", out);
