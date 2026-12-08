# `T-20261209-c99-3-diff-exit` 独立验收留出探针与撤回变异脚本

> 报告：[`../2026-12-08_c99_3_diff_exit_acceptance.md`](../2026-12-08_c99_3_diff_exit_acceptance.md)。全部实测在待验提交 `28ebd331` 的 `/tmp` 副本上完成；基线对照用 merge-base `144dde9a` 导出副本。

## 探针

| 文件 | 维度 | 用法 | 期望 |
| :-- | :-- | :-- | :-- |
| `h_alias_pkg/`（`main.jn` + `m1.jn`） | D407 五维：本地别名、成员导入 + 本地别名改名、模块限定别名 / 别名链、同名异源（本地 `Item` 与 `m1.Item`）、`impl` 体与泛型函数体内别名路径头 | `node compiler/src/jenny.ts run main.jn --fn main`；`… --backend=c99 --fn main --sanitize=address,undefined,leak --rt-audit=alloc` | `jrt` 通过；C99 输出 `1092`、`live_allocs=0`；基线 C99 报 `UNRESOLVED_IDENT AZ` |
| `h06_narrowed_nullable_readonly.jn` | 窄化可空只读访问：`String?` 作实参、`i64?` 算术、嵌套字段 `w.h.o`、元组 `t.p0`、`bool?`（`bool_2` 小生境）、`char?`、`enum?` 匹配、`heap? S` / `gc? S` 自动解引用调方法、`null` 分支、`String?.clone()` 返回 | 逐个 `--fn n_*` 双后端对拍 | 期望值：6 / 11 / 33 / 42 / true / 'q'(113) / 6 / 16 / 22 / 123 / "ret"；C99 消毒器零报错 |
| `h07_for_unique_iter_guard.jn` | `for_unique_iter` 真正登记守卫的形态（`Vec<heap Node>` 元素） | `… --backend=c99 --fn main --gc-policy=cyclic --golden-events=c.ndjson` | 双侧只发 `gc_guard(Read)`（C99 循环外 1 次，`jrt` 逐轮，`D434`）；E49 `D20-3` 用的 `[2]String` 不登记守卫 |
| `h03_d435_alias_record_variant_reject.jn` | 检查器对别名记录变体构造误拒（`D435`，基线既有） | `node compiler/src/jenny.ts check …` | 当前报 `E0345` + `E0203`；`D435` 修复后应零诊断 |

## 撤回变异脚本

- `mut.py <set.json>` / `mut2.py <set.json>`：在 `ROOT=/tmp/<副本>/compiler` 里逐条替换（`copy_base` 表示整文件换成基线副本）、跑命令、复原。`mut_rt.py` 针对 `runtime/c99/`。
- 用前把脚本里的 `ROOT` / `BASE` 改成自己的临时副本路径；严禁在仓库工作树里直接跑。
- `mut_set5_exempt_hole.json`：注入 `C99UnsupportedError(v0.3)` 后 E50 默认档仍 exit 0（豁免口子）；`mut_set6_shadow.json` 的 `V12a`：C99 不再发非空 `gc_shadow set` 事件后 G4 仍全绿。
