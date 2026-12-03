#!/usr/bin/env bash
# S2.8-4 验收留出探针与撤回变异复现脚本（只在 /tmp 副本上运行，不要在工作树原位执行）。
# 用法：bash run_probes.sh <仓库副本根目录>   （副本须已软链 compiler/node_modules）
set -u
R=${1:?需要仓库副本根目录}; HERE=$(cd "$(dirname "$0")" && pwd)
F=$R/docs/design/specs/next/03_gc_and_managed_heap.md; cp "$F" /tmp/s284_n03.bak
cd "$R/compiler"
probe(){ cp /tmp/s284_n03.bak "$F"; printf '%b' "$2" >> "$F"; node tools/spec_audit.ts >/dev/null 2>/tmp/s284_e; c1=$?; node tools/spec_audit.ts --json >/dev/null 2>&1; c2=$?; echo "$1 plain=$c1 json=$c2 :: $(grep -m2 ZERO_DEBT /tmp/s284_e | tail -1 | cut -c1-160)"; }
probe H01_D1link '\n见 [不存在](./no_such_volume.md)。\n'
probe H02_D1sec '\n见 next/01 §99.9。\n'
probe H03_D2 '\n报 `E0999_NO_SUCH_CODE`。\n'
probe H04_D3 '\n```jenny\nfn f() -> i64 { val x: i64 = "s"\n return x }\n```\n'
probe H05_D3f '\n```jenny fragment\nfn f( -> {\n```\n'
probe H06_D5emoji '\n一处 🔬 实测项。\n'
probe H07_D5closed '\n已拍板，但残留 待拍板 标记。\n'
probe H08_D3expect '\n```jenny expect=E0208\nfn f() -> i64 { return 1 }\n```\n'
probe H09_D4only '\n历史：对象头 root_rc 与写屏障。\n'
cp /tmp/s284_n03.bak "$F"
B=$HERE/bypass
for f in $B/h10_e0208_param.jn $B/h11_e0215_method.jn $B/h12_e0208_shadow.jn $B/h13_e0208_shadow_renamed.jn $B/h14_pair/case.jn $B/h18_modq/case.jn; do
  echo "== $f :: check $(node src/jenny.ts check "$f" 2>&1 | grep -oE 'E[0-9]{4}[A-Z_]*' | sort -u | tr '\n' ' ')"
  for pol in cyclic rc_only; do node src/jenny.ts run "$f" --unchecked --fn bad --gc-policy=$pol 2>&1 | head -1 | cut -c1-200; done
done
for f in $B/h16_for_unique_alias.jn $B/h17_for_copy_alias.jn; do
  echo "== $f :: check $(node src/jenny.ts check "$f" 2>&1 | grep -oE 'E[0-9]{4}[A-Z_]*' | sort -u | tr '\n' ' ')"
  node src/jenny.ts run "$f" --all --gc-audit=stress 2>&1 | head -1 | cut -c1-200
done
cp "$HERE/acc_driver.ts" ./acc_driver.ts
m(){ cp "$1" /tmp/s284_mut.bak; }; u(){ cp /tmp/s284_mut.bak "$1"; }
f=tools/spec_audit.ts; m $f; sed -i '/"docs\/design\/specs\/next\/03_gc_and_managed_heap.md",/d' $f; node tools/spec_audit.ts >/dev/null 2>&1; echo "W1 spec_audit=$?"; node acc_driver.ts audit; u $f
f=tests/runtime/s2_8_bypass_tests.ts; m $f; sed -i 's|const ld = load(inputs, 200_000, null, opts);|const ld = load(inputs, 200_000, null, { strict: opts.strict ?? false });|' $f; node acc_driver.ts bypass; u $f
f=runtime/gc_rt.ts; m $f; sed -i 's|  if ((obj.flags \& JN_GC_FLAG_ACCESSED) === 0) return obj;|  return obj;|' $f; node acc_driver.ts bypass; u $f
f=runtime/jrt.ts; m $f; sed -i 's|    if (r.mv.has(rk)) throw new Violation("READ_MOVED", `字段 ${r.t}.${rk} 已移出`, site);|    /*mut*/|' $f; node acc_driver.ts bypass; u $f
rm -f acc_driver.ts
