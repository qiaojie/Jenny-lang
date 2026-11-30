#!/usr/bin/env bash
# S2.6-1 验收留出探针：E43 导入方向守卫的绕过形态（claude-acceptance，2026-12-01）
# 用法：bash e43_bypass_probes.sh <临时副本根目录>
#   副本须是整仓复制（含 compiler/node_modules 软链）；脚本逐格改动后立即还原，不在验收 worktree 里跑。
# 期望：每格都应让 lower_import_guard 退出码 1（"期望红"）。
set -u
ROOT=${1:?需要临时副本根目录}
cd "$ROOT/compiler" || exit 2
G=src/backend/js/gen.ts
cp "$G" /tmp/e43p_gen.bak; cp runtime/jrt.ts /tmp/e43p_jrt.bak; cp runtime/arena_rt.ts /tmp/e43p_arena.bak; cp src/core/gc_type.ts /tmp/e43p_gctype.bak
restore(){ cp /tmp/e43p_gen.bak "$G"; cp /tmp/e43p_jrt.bak runtime/jrt.ts; cp /tmp/e43p_arena.bak runtime/arena_rt.ts; cp /tmp/e43p_gctype.bak src/core/gc_type.ts; rm -rf src/backend/lower; }
fail=0
cell(){ # $1 编号  $2 说明
  node tools/lower_import_guard.ts > /tmp/e43p_out.txt 2>&1; rc=$?
  if [ $rc -eq 1 ]; then echo "[$1] 红（符合期望）：$2"; sed -n 2p /tmp/e43p_out.txt
  else echo "[$1] 绿（漏报！）rc=$rc：$2"; tail -1 /tmp/e43p_out.txt; fail=$((fail+1)); fi
  restore
}
echo "[H00] 未变异基线"; node tools/lower_import_guard.ts; echo "rc=$?"
mkdir -p src/backend/lower/sub; printf 'export async function f(){ return import("../../core/../../verify/decl_check.ts"); }\n' > src/backend/lower/sub/x.ts
cell H01 "backend/lower/ 子目录 + 动态 import() + 目录穿越 ../../core/../../verify/"
printf 'export * from "../src/verify/skip_audit.ts";\n' >> runtime/jrt.ts
cell H02 "runtime/jrt.ts 追加 export * from ../src/verify/"
printf 'export const _p = import(`../../verify/gc/gc_typing.ts`);\n' >> "$G"
cell H03 "backend/js/gen.ts 模板字面量动态 import() 指向 verify/gc/"
printf 'import { checkOwnership as _co } from "../../../../compiler/src/verify/ownership_checker.ts";\n' >> "$G"
cell H04 "backend/js/gen.ts 越出 compiler 根再折回：../../../../compiler/src/verify/ownership_checker.ts"
printf 'import { checkOwnership as _co } from "%s/src/verify/ownership_checker.ts";\n' "$PWD" >> "$G"
cell H05 "backend/js/gen.ts 绝对路径 <compiler>/src/verify/ownership_checker.ts"
printf 'import { checkOwnership as _co } from "file://%s/src/verify/ownership_checker.ts";\n' "$PWD" >> "$G"
cell H06 "backend/js/gen.ts file:// URL 指向 src/verify/"
sed -i 's/^import type { ArenaOpKind }/import { type ArenaOpKind }/' runtime/arena_rt.ts
cell H07 "runtime/arena_rt.ts 把 import type 改成 import { type X }（运行期仍保留 import 语句）"
printf 'export type _L = import("../sema/predicates.ts").PredIndex;\n' >> src/core/gc_type.ts
cell H08 "src/core/gc_type.ts 类型级 import().T 指向 sema/"
echo "[H09 告知格，不计期望] backend/js/gen.ts createRequire(import.meta.url)(\"../../verify/...\")——不在设计卡 §3.4 扫描形态内"
printf 'import { createRequire } from "node:module";\nconst _r = createRequire(import.meta.url)("../../verify/ownership_checker.ts");\n' >> "$G"
node tools/lower_import_guard.ts 2>&1 | tail -1; echo "rc=$?"; restore
echo "漏报格数：$fail"
exit $([ $fail -eq 0 ] && echo 0 || echo 1)
