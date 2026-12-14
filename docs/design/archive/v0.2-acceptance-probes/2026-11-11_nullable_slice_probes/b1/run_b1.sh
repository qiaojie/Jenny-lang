#!/usr/bin/env bash
# P-27 v2（评审 B1）：implEntityKey 把 ([]u8)? 与 [](u8?) 压成同一个键的三条后果。用法：bash run_b1.sh <编译器目录>
set -u
here=$(cd "$(dirname "$0")" && pwd); cd "$1"
show(){ grep -o "\[E[0-9]*_[A-Z_]*\][^│]*\|零诊断通过" | head -2 | tr '\n' ' '; }
echo "a     check a/m.jn（.jni 声明 impl W<([]u8)?>.f，.jn 只实现 impl W<[](u8?)>.f）：$(node src/jenny.ts check "$here/a/m.jn" 2>&1 | show)"
echo "a     run a/m.jn --fn g：$(node src/jenny.ts run "$here/a/m.jn" --fn g 2>&1 | grep '✗\|✓' | head -1)"
echo "a_ctl check a_ctl/m.jn（同上，.jn 改成 impl W<i64>）：$(node src/jenny.ts check "$here/a_ctl/m.jn" 2>&1 | show)"
for m in b c k; do echo "self  check pkg/lib/$m.jn：$(node src/jenny.ts check "$here/pkg/lib/$m.jn" 2>&1 | show)"; done
app(){ printf "module app\nimport lib.b\nimport lib.c\nimport lib.k\n%s\n" "$2" > "$here/pkg/app.jn"; echo "$1：$(node src/jenny.ts check "$here/pkg/app.jn" 2>&1 | show)"; }
app "b-f   导入后调 .jni 声明而 .jn 未实现的 W<([]u8)?>.f" 'fn t() -> i64 { val w: b.W<([]u8)?> = b.W { v: null }; return w.f() }'
app "b-h   导入后调 W<[](u8?)>.h" 'fn t(s: [](u8?)) -> i64 { val w: b.W<[](u8?)> = b.W { v: s }; return w.h() }'
app "c     跨包调 .jn 里无修饰符的 W<[](u8?)>.f（.jni 只有 pub W<([]u8)?>.f）" 'fn t(s: [](u8?)) -> i64 { val w: c.W<[](u8?)> = c.W { v: s }; return w.f() }'
app "k_ctl 对照：跨包调无碰撞的无修饰符方法 W<i64>.f" 'fn t() -> i64 { val w: k.W<i64> = k.W { v: 1 }; return w.f() }'
printf 'module app\n' > "$here/pkg/app.jn"
