#!/bin/bash
# 用法：run_probes.sh <待验树根> <基线树根>
# 1) 单文件探针：jenny check 零诊断前置 + default / stress 两档运行 main，打印 outcome 与返回值（rv.ts）
# 2) 跨模块包 pkg1（Tapestry.toml）与配对 pair1（.jni 测试区）
# 3) D330 驱动形态 d01（--fn f1/f2/f3，stress）
# 4) x* 故障路径：待验树与基线各跑一次 CLI，比对“故障 vs jrt 内部断言崩溃”
# 5) n01 无 gc 程序：两棵树生成代码逐字比对
NEW=$1; BASE=$2; DIR=$(cd "$(dirname "$0")" && pwd); cd "$DIR"
for m in default stress; do node rv.ts "$NEW" $m p0*.jn v*.jn w*.jn n01_nogc.jn; done
for m in normal stress; do echo "pkg1 [$m] $(node "$NEW/compiler/src/jenny.ts" run pkg1/main.jn --fn main --gc-audit=$m 2>&1 | head -1)"; done
for m in default stress; do node pair.ts "$NEW" $m pair1/pr.jni pair1/pr.jn | tail -1; done
for fn in f1 f2 f3; do echo "d01 $fn [stress] $(node "$NEW/compiler/src/jenny.ts" run d01_driver_shapes.jn --fn $fn --gc-audit=stress 2>&1 | head -1)"; done
for f in x*.jn; do
  n=$(node "$NEW/compiler/src/jenny.ts" run $f --fn main 2>&1 | grep -m1 'Error:\|main：')
  b=$(node "$BASE/compiler/src/jenny.ts" run $f --fn main 2>&1 | grep -m1 'Error:\|main：')
  echo "$f :: new=[$n] base=[$b]"
done
node dump.ts "$NEW" n01_nogc.jn > /tmp/_n_new.js 2>&1; node dump.ts "$BASE" n01_nogc.jn > /tmp/_n_base.js 2>&1
cmp -s /tmp/_n_new.js /tmp/_n_base.js && echo "n01 生成代码逐字相同" || echo "n01 生成代码有差异"; rm -f /tmp/_n_new.js /tmp/_n_base.js
