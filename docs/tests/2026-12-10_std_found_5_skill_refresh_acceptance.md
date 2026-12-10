# 验收报告：`T-20261210-std-found-5-skill-refresh`（`Std-Found-5`：刷新 `jenny-coding` Skill 知识包）

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-3-5` 第 2 单）
- **验收对象**：`e37a6025`（实现提交 `41290ff0`；相对 merge-base `2b1631b4` 改动 8 个文件：知识包 3 个、任务日志 / 交接单 2 个、编排器记录 3 个；零触碰 `compiler/`、`runtime/c99/`、`library/`、`docs/design/specs/`、`docs/ledger/`）
- **基线副本**：`/tmp/jenny_orch_export_NEpeUn`（merge-base，只读）
- **留出探针**：[`2026-12-10_std_found_5_skill_refresh_acceptance_probes/run_probes.sh`](./2026-12-10_std_found_5_skill_refresh_acceptance_probes/run_probes.sh)（`H01`～`H06`，25 项断言）
- **结论**：**已验收**（知识包内容逐项对齐真值源、样例双后端实跑通过；另登记 2 条基线既有、范围外的编译器缺陷 `D448`、`D449` 与 1 条规范口径差 `G-61`）

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 通过 50/50（复用 PREFLIGHT 在 `41290ff0` 上的实测，其后改动均为回归不读路径；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（未触及 `compiler/`） |
| `impact_scan` | 未跑（未触及受影响目录，无预测清单） |
| 新种子 `fuzz` / `--gc-fault` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check` | 未跑（未触及 `formal/`，复用 PREFLIGHT 同提交判定） |

纯文档单，以上未跑项符合分档规则，无异常项、无硬红线。

## 2. 内容对账（逐项对照单一真值源）

| 知识包表述 | 真值源 | 结论 |
| :-- | :-- | :-- |
| `P-42` 四组共 76 处：`f32`/`f64` 的 `mul_add(self, a: Self, b: Self) -> Self`、`round_ties_even`；`u8..u64`/`usize` 的 `widening_mul -> (Self, Self)`（`(low, high)`）、`carrying_add(…, carry: bool)`、`borrowing_sub(…, borrow: bool)`；全体整数 `reverse_bits`、`overflowing_{add,sub,mul,neg,shl,shr}`；`SignedInt` 专属 `overflowing_abs` | `library/builtin/scalars.jni`（`grep -c P-42` = 76 行；签名见第 731–738、1058–1067、1427–1428 行）、`R02 §1.3` 第 85–93 行 | 一致（13 个方法名全覆盖，移位量 `u32`、`rhs >= BITS` 判溢出、无符号 `overflowing_neg` 仅 `0` 不溢出、`round` 远离零、`clamp` 的 `requires` 均与 `R02` 一致） |
| 字节序方法仅 `i16..i64`、`u16..u64`（剔除 `isize`/`usize`，并注明不含 `i8`/`u8`） | `R02 §1.3` 第 98 行；探针 `n3`、`n4` | 一致（基线版本误列 `isize`/`usize`，本单修正正确） |
| `BITS` 为 `u32`；`f32`/`f64` 实现 `Default`、`Clone` | `scalars.jni` 第 604 行起、第 1461–1462 行 | 一致 |
| 错误合成方法补 `declared_message()`、条件合成 `into_parent(own self) -> AnyError` | `R17` 第 198–203 行、`R04 §1.1` | 一致 |
| `std.cmp`、`std.math.int` 原型、5 个宿主模块为 `Stub`、`std.net` `TcpStream.{read_line, write_str, close}` | `library/std/cmp/mod.jni` 第 29–71 行、`CHECKLIST.md` 第 18–27 行、`Tapestry.toml`、`net/mod.jni` 第 12–22 行 | 一致 |
| `__jn_mem_*` 仅 `std` 包可见，外部报 `E0347` | `std_production_bar.md` `R-Std-5`；探针 `n6` | 一致 |
| `R-Std-1`～`R-Std-7` 摘要 | `docs/rules/std_production_bar.md` §2 | 一致（`R-Std-3` 原语清单、`R-Std-4` 的 `usize` 例外、`R-Std-5` 三级特例、`R-Std-6` ≥5 刀变异、`R-Std-7` 正则均逐字对齐） |
| `std_test.ts` 预算头语法与 CLI 参数 | `tools/README.md` §6 | 参数名、取值域、位置与失败关闭规则一致；Skill 只列常用子集（略去 `--scale-budget`、`--report-out`、`--allow-effects`、`--allow-unsafe`、`--no-revdeps`、`--check-english`），未写错任何参数 |
| `memory_domains.md`：`handle T` 实现 `Default = null`（删去 `WeakHandle.default()`）；新增 `gc T` / `gc(weak) T` 两行；`SlotBuf` 补 `set`/`swap_slots`/`clear`；删去两条过时 `jrt` 规避说明 | `library/builtin/domains.jni` 第 15–16、37–43、75、100–133 行；`slots.jni` 第 49–62 行；`R13 §5`；探针 `n7`、`n8`、`n10`、`H06` | 一致 |
| `jenny run --backend=c99 --all`、`jenny test --backend=c99 <mod>.jni` 自检命令 | `compiler/src/jenny_cli.ts` 第 71–77、643、1015 行；探针 `H05` | 命令存在且可用（`--all` 在导入 `std.cmp` 的文件上受基线既有缺陷 `D449` 影响，见 §5） |
| 未把 `P-06 v2` / `P-02` / `P-39` 写成现行 | 全文检索 `InlineBuf`、`extern("C")`、`FmtWrite`、插值写法 | 零命中 |
| `SKILL.md` ≤ 240 行、frontmatter 完整 | `wc -l` | 199 行；`name` / `description` 完整 |

## 3. 五维留出探针（`run_probes.sh`，待验树 25/25 通过）

| 编号 | 维度 | 内容 | 待验树 | 基线 |
| :-- | :-- | :-- | :-- | :-- |
| `H01` | 本地 | 知识包样例原文 + 驱动函数在 `u8`/`u16`/`u32`/`u64`/`f32`/`f64`/`i8`/`i64` 上真实实例化 `ilog2`、`wide_square_hi`、`lerp`、`bit_len_u`、`abs_bit_len`（补 `impl SignedExt for i8`），`p42_demo` | `check` 零诊断；`jrt` 与 C99 64 位均通过 | 同 |
| `H01b` | 本地 | 文档列出但样例未覆盖的类型集写法：`<T: Int>` 中 `val (res, ovf) = a.overflowing_add(b)`、`count_ones`/`reverse_bits`、`T.MIN`/`T.MAX`/`T.BITS`；`<T: Float>` 中无 `+ Default` 直调 `T.default()`、`(1).as<T>()`、`T.MAX`、`round_ties_even`；`usize.widening_mul` | 双后端通过 | 同 |
| `H02` | 本地（反例） | 文档写明的拒绝口径：有符号 `widening_mul` / `carrying_add`、无符号 `overflowing_abs`、`isize.swap_bytes`、`u8.to_le_bytes` → `E0339`；`__jn_mem_swap` 外部调用、`WeakHandle.default()` → `E0347`；`gc(weak)? T` → `E0353`；`gc T?` → `E0304` | 9/9 码符合 | 同 |
| `H03` | 成员导入 | `import std.cmp.{min, max, clamp, then_ordering}`、`std.mem.{swap, replace}`、`std.math.{abs_i64, clamp_i64}` | `--fn drive` 双后端通过 | 同 |
| `H04` | 模块限定 + 同名异源 | `std.cmp.min` / `cmp.clamp` / `mem.take` 与本地同名 `fn min`、自由函数 `reverse_bits` 与内建方法 `u8.reverse_bits()` 并存 | 双后端通过，各取正确来源 | 同 |
| `H05` | 配对 `.jni`/`.jn` | 带 `<!-- std_test: max_allocs=0, max_steps=5000, tier=Frozen-Blueprint -->` 头的类型集泛型蓝图 | `jenny test` 与 `jenny test --backend=c99` 2/2；`std_test --stage preflight --c99 --english-only on`：`PASS`（`C5` `steps=8, allocs=0`，`C6` 64 位 `PASS` + `address,undefined`，32 位 `skipped_no_toolchain`）；另在 `/tmp` 实测头部移到首个围栏之后、正文含中文时均退出码 `1`（失败关闭） | — |
| `H06` | 存储域表格 | `gc T` 的 `clone`/`==`/`hash`/`weak`，`gc(weak) T` 的 `upgrade`/`is_alive`/`null`，`SlotBuf.set`/`swap_slots`/`clear`，`handle T = null`，`Vec<arena Item>`、`arena str` 直接 `==`；错误合成方法 `declared_message`/`to_any_error`/`into_parent` | 双后端通过 | 同 |

本单不改编译器，基线树跑同一套探针同样 25/25，符合预期：探针验证的是知识包里的说法是否对现行编译器成立。

补充观察（只记录，不作断言）：`H02/n5_carry_unlabeled.jn` 用裸布尔实参 `carrying_add(u8 { 2 }, true)` 零诊断通过。知识包写“裸布尔字面量须写形参标签”，与 `R01` 第 32 行规定一致；编译器对用户函数、方法和内建方法都没有执行这条规则（也没有登记诊断码），属于规范与编译器既有的口径差，已登记 [`G-61`](../ledger/spec_gap_ledger.md#g-61)，不影响知识包的正确性。见“需留意事项”第 4 条。

## 4. 撤回变异（`/tmp` 副本，改知识包样例中的关键说法）

纯文档单没有实现代码可撤回，改为验证知识包样例的断言是否真能区分对错写法：

| 刀 | 变异 | `jrt` | C99 |
| :-- | :-- | :-- | :-- |
| M1 | `mul_add` 改成两次舍入 `(a * b) + c` | 断言失败（被杀） | `CONTRACT_VIOLATION`（被杀） |
| M2 | `round_ties_even` 改成 `round` | 被杀 | 被杀 |
| M3 | `reverse_bits` 期望值改错一位（同时把 `overflowing_abs` 换成 `overflowing_neg`） | 被杀 | 被杀 |
| M4 | `widening_mul` 高位期望值改成 `u64.MAX` | 被杀 | 被杀 |

4/4 被杀。说明：M3 中 `overflowing_abs` 与 `overflowing_neg` 对 `i8.MIN` 结果相同（都是 `(i8.MIN, true)`），只换这一处无法被样例区分，这一刀是靠 `reverse_bits` 那处改动被杀的；这是样例的取值选择，不影响知识包说法的正确性。

反向核对：基线知识包里被本单删掉或改正的三条旧说法（`isize.swap_bytes`、`WeakHandle.default()`、`isize`/`usize` 字节序）在现行编译器上分别报 `E0339`、`E0347`、`E0339`（探针 `n3`、`n10`），本单删改正确。

## 5. 修法性质、数字核对与台账

- **修法性质**：纯文档 / 知识包刷新，属根本修正（内容与真值源对齐），不涉及临时措施。
- **实施方数字核对**：`SKILL.md` 199 行、`builtins_and_stdlib.md` 209 行、`memory_domains.md` 119 行，实测一致；`regress` 50/50 与主控事实一致；`P-42` 76 行实测一致。任务日志 §4.1 第 1 行样例的 C99 记作 `SUMMARY pass=2 fail=0 total=2`，验收线按原文提取实跑为 `pass=1 total=1`（只有 `p42_demo` 无参可跑），`jrt` 记作“`pass`（1/1）”，实际输出为“6 项，通过 1，未通过 5（unrunnable 5，全部是泛型函数）”。两处是记录口径偏差，不影响结论（验收线补做了泛型实例化驱动 `H01`，双后端通过）。
- **台账**：交接单没有点名由本单关闭或推进的台账条目，本单不追加既有条目状态。验收中另登记规范口径差 [`G-61`](../ledger/spec_gap_ledger.md#g-61)（见 §3 补充观察），并新登记 2 条**基线既有、范围外**编译器缺陷（均经 `node tools/ledger_seq.ts alloc D 1 --task T-20261210-std-found-5-skill-refresh` 领正式号，均在 merge-base `2b1631b4` 基线副本上 1:1 复现，与本单纯文档改动根因无关，不计入 `soundness_defects`）：
  - **[`D448`](../ledger/compiler.md#d448)**：具名错误 `AppError.NotFound.variant_name()` 在 `jrt` 返回 `"NotFound"`，在 C99 返回 `"AppError.NotFound"`；断言 `== "NotFound"` 在 C99 报 `CONTRACT_VIOLATION`（实施线在任务日志 §6 首先发现，本单红线禁止改台账，由验收线代为登记）。`R04 §1.1` 没有写明返回短名还是限定名，修复前需要先定口径。
  - **[`D449`](../ledger/compiler.md#d449)**：`jenny run --all` 会把导入依赖模块 `.jni` 中 `jenny_test` 围栏里的私有辅助函数也当作入口：只要 `import std.cmp`，`jrt` 会执行 `must_not_call()` 并报 `fail`，`--backend=c99 --all` 生成对未定义函数的调用、C 编译失败。`--fn <名>` 不受影响。这会让知识包推荐的自检命令 `jenny run --backend=c99 --all <mod>.jn` 在导入 `std.cmp` 的文件上失败。
- **提案 / 待办**：交接单写明“落地的提案：无”；`docs/plan/todo.md` 没有本单专属的 `- [ ]` 行（第 39 行为 `Std-Found` 全程总项，仍含未完成的第 ⑤ 步），因此不勾选。

## 6. 结论

**已验收**。三份知识包文件的新增和修改内容逐项对齐 `scalars.jni`、`R02`、`R17`、`std_production_bar.md`、`tools/README.md` §6 与 `domains.jni`/`slots.jni`；可运行样例和文档列出的类型集写法在 `check`、`jrt`、C99 64 位上全部通过；反例口径与诊断码相符；篇幅和 frontmatter 达标；没有越界改动。

## 需留意事项（告知）

1. **新登记 `D448`**（基线既有、范围外）：`variant_name()` 在 `jrt` 和 C99 返回的字符串不一致；规范没写明应返回短名还是限定名，后续修复单需先定口径再统一双后端。
2. **新登记 `D449`**（基线既有、范围外）：`run --all` 会枚举依赖模块的测试辅助函数，导入 `std.cmp` 的文件用 `--all` 在 `jrt` 上误报 `fail`、在 C99 上编译失败。知识包推荐的 `jenny run --backend=c99 --all` 在这类文件上暂时不可用，修复前可改用 `--fn <名>` 或 `jenny test <mod>.jni`。
3. **实施方样例计数口径偏差**：任务日志 §4.1 第 1 行的 `jrt`“1/1”和 C99“2/2”与原文提取实跑结果（`jrt` 6 项中 5 项为泛型 `unrunnable`，C99 1/1）不一致，不影响结论。
4. **新登记 [`G-61`](../ledger/spec_gap_ledger.md#g-61)**（规范与编译器口径差，基线既有）：`R01` 第 32 行要求裸布尔实参必须写形参标签，编译器对任何调用都不检查，也没有登记诊断码。知识包按规范写法，没有问题；是补诊断码还是把规范措辞降为建议，待用户裁定。
5. **32 位原生档未覆盖**：本机没有 32 位 C 工具链（`bits/wordsize.h` 缺失），`H05` 的 `C6` 32 位为 `skipped_no_toolchain`，所有 C99 实测只覆盖 64 位。

## 流程摩擦

无。
