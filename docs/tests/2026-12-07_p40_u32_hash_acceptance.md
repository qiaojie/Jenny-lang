# T-20261207-p40-u32-hash 独立验收报告（`P-40 v1.1`：`Hash.hash(self) -> u32` 与缓存前 `fmix32` 全位雪崩，关闭 `D143`）

- **验收人**：`claude-acceptance`（编排模式，批次 `B-20261207-p40-u32-hash`）
- **验收对象**：`orch/T-20261207-p40-u32-hash` @ `b4998b23`（实现提交 `40cce1d8`；merge-base `4c47c8ab`，改动 29 个文件）
- **基线副本**：`/tmp/jenny_orch_export_R7TZB0`（merge-base，只读）
- **交接单**：[`docs/handoff/T-20261207-p40-u32-hash.md`](../handoff/T-20261207-p40-u32-hash.md) · **任务日志**：[`docs/log/tasks/T-20261207-p40-u32-hash.md`](../log/tasks/T-20261207-p40-u32-hash.md)
- **留出探针**：[`2026-12-07_p40_u32_hash_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_p40_u32_hash_acceptance_probes/README.md)

## 结论

**已验收（`PASS_WITH_NOTES`）。** `P-40 v1.1` §5 与附录 C.1 列出的触点全部落地：真值源、生成物、规范、运行期文档、前端、`jrt`、单测和知识包。`jrt` 的哈希值与提案 §3.2 的 C 公式逐位一致。验收线按该公式独立写了 `oracle.c` 计算期望值，字符串黄金值也与 `runtime/c99/tests/test_rt_core.c` 一致。五个维度的留出探针全部符合期望，撤回变异中每个可观测的撤回点都至少有一个探针变红。本单健全性缺陷为 0。修法性质为根本 2 项、补丁 0 项、临时措施 0 项。只有若干告知项，见“需留意事项”。

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | **48/48 通过**（复用 PREFLIGHT `40cce1d8` 实测；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=78 F=29 T=5 R=240(+3) W=123 K=47 G=12` |
| `impact_scan` | 可比文件 8451 个，预测外变化 **0** |
| 新种子 fuzz `106601002` | 退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `106601003`（`--gc-fault`） | 退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`；`E42` predicate 133/133、matrix 238/238 通过） |

事实块里没有异常项：没有预测外变化，`catalog` 一致，`probes` 无，`fuzz` 没有 R5b，也没有硬红线。

## 2. 触点核对

| 触点 | 核对结果 |
| :--- | :--- |
| 5 个 `.jni` 共 27 处声明 | `marker` 3（`Ordering`/`FaultCode`/`trait Hash`）、`scalars` 15（`i8`..`u64` 8 处、`bool`、`char`、`Slice`、`Array`、`Nullable`、`Range`、`RangeInclusive`）、`string` 6、`slots` 1、`domains` 2，合计 27 处，全部为 `-> u32`。全仓 `library/` 与 `compiler/src` 再无 `fn hash(self) -> u64`；唯一残留是 `run_tests.ts:570` 的反例，属于有意保留 |
| `typeid` / `dyn_type_id` | `marker.jni:211`、`:215` 仍为 `-> u64`；探针 `C06` 中 `val t: u32 = typeid<i32>()` 报 `E0345`，`L02` 中 `val t: u64 = typeid<i32>()` 通过 |
| 裸 `fnv1a32` | `jrt.ts` 中的函数体零改动；`typeid`、`errorCode64` 等共用者不受影响。新增的 `strHash32NonZero` 只被 `valHash` 的文本分支调用 |
| 生成物 | 主控事实块中 `E26` `builtin-check` 一致；验收线复跑四个 `*-check`，退出码均为 0 |
| `R02` §3.1/§3.2 | 改为 `h32` = FNV-1a 经 `__jn_fmix32` 终混、`0 → 1u`、`.hash() -> u32` 单条 32 位加载，并删去了 `h32.as<u64>()` 的表述 |
| `R03` §1.2 | 签名改为 `-> u32`；标量（含负值混 `0x9e3779b8u` 和 64 位 `hi + 0x9e3779b9u`）、序列和元组（先混长度）、`struct`（基值折叠，空结构体返回基值）、`enum`（`mix32(basis, tag)`）、`T?` 的 `null` 为 `0xffffffff`（`u32::MAX`）、`gc` 身份哈希（不作跨后端逐位承诺），以上规则逐条与提案 §3.2 一致。**附录 C.1 的措辞收窄已原样落实**（在“三大数学契约义务与散列分布质量说明”一节） |
| `P-12 v2.2` / `RT-Vol.1 v2.2` / `runtime/README.md` | 两卷卷首状态行都显式登记了“2026-12-07 随 `P-40 v1.1` 拍板同步修订”，没有无痕修改。`RT-Vol.1` 原为 `v2.1`，所以升到 `v2.2` 与交接单一致；提案 §5 写的 `v2 → v2.1` 是起草时的旧版本号。`P-12` 附录 B 第 234 行仍有 `h32.as<u64>()`，那是 2026-12-06 的历史评审记录，属证据存档，不应改 |
| `std` 规划 | §4.1 的 `Hasher.finish -> u32`、`Fnv1a32`（`finish` 含终混，另有 `finish_raw`）、`fnv1a_32`/`fmix32`/`mix32`、64 位 `finish_u64`，以及 §4.6 #5 的 `HashMap` 取 `k.hash() & mask`，均已落实。交接单写的“§4.2”实际对应 §4.6 #5，实施方已在日志中说明，核实属实 |
| 前端 | `call_sig.ts:571` 合成签名返回 `u32`；`borrow_cfg/types.ts:899` 回退签名返回 `u32` |
| `jrt` / `gc_rt` | `enumVariants` 已补登 `SlotPut`；`fmix32`/`mixHash32`/`HASH32_BASIS` 只在 `gc_rt.ts` 定义一次，`jrt.ts` 导入复用；旧的 64 位 FNV 平行实现已删除；`valHash` 的全部分支以及两处 `"u64"` 标签都改为 `"u32"` |
| 知识包 | `.hash() -> u32`、`u32 ⪯ u64` 拓宽、`wrapping_mul`/`mix32` 防溢出、附录 C.1 质量义务提示都已写入 |
| 台账 / 提案状态 | `D143` 的状态轨迹只做了追加（实施方追加“已修，待验收线关闭”一行），总览行只改了短状态；`P-40` 卷首和总表行为“待独立验收” |
| 范围外 | `formal/`、`runtime/c99/`、`library/std/` 都没有改动（`git diff --stat` 为空） |

## 3. 留出探针（五维）

期望值不是从 `jrt` 输出抄来的。验收线按提案 §3.2 的 C 公式独立写了 [`oracle.c`](../design/archive/v0.2-acceptance-probes/2026-12-07_p40_u32_hash_acceptance_probes/oracle.c)，用 `clang` 编译后算出期望值；字符串值与 C99 运行时单测 `test_rt_core.c` 的黄金值（`""` 为 `0xab3e7c0b`，`"a"`、`"q"`、`"xa"`、`"xq"`、`"jenny"` 也都一致）逐位相同。

| 探针 | 维度 | 待验树 `b4998b23` | 基线 `4c47c8ab` |
| :--- | :--- | :--- | :--- |
| `L01_exact_values_local.jn`（42 条精确值断言） | 1 本地 | `run --fn main` **通过** | `E0345`（拒绝） |
| `L02_crosswidth_congruence.jn` `main` | 1 本地 | **通过**。覆盖：`0`、`±1`、`2^31-1`、`-2^31` 在 `i8`/`i16`/`i32`/`i64`/`isize` 上同值同哈希；`u32.MAX` 与 `i64`/`u64` 同值；`(1<<40)` 与 `(2<<40)`、`1<<32` 与 `0` 的哈希互不相同；`i64 == i32` 和 `u64 == u32` 混写判等的同余；`T?` 直透以及 `String?` 为 `null` 时哈希为 `0xffffffff`；拼接得到的 `String`、`str`、`literal` 三态哈希相等；`gc` 身份同余、外层 `struct` 合成、`gc?` 为 `null` 时哈希为 `u32::MAX`、身份哈希值域不超过 `u32::MAX`；`SlotPut.Placed`/`Full` 与同形用户枚举哈希相同；`typeid` 仍为 `u64` | — |
| `L02` `n2` / `n2w` | 1 本地 | `n2`：`INTEGER_OVERFLOW` 故障（与提案 §4 N2 一致）；`n2w`（改用 `wrapping_mul`）**通过** | — |
| `C06_reject.jn` | 1 本地 | `E0345` ×4（`u32` 进 `i32`、进 `u16`，`typeid` 进 `u32`，`<K: Hash>` 返回 `u16`）+ `E0511` ×1（`impl Hash -> i32`）；`ok1` 零诊断 | — |
| `M02_member_import/` | 2 成员导入 | **通过**（手写 `impl Hash -> u32`、`<K: Hash>` 放进 `u32`/`u64` 位置、外层自动合成 `Outer`） | `E0345` |
| `M03_module_qualified/` | 3 模块限定 | **通过** | `E0345` |
| `M04_same_name/` | 4 同名异源 | **通过**（`case.a.Key` 走手写实现，`case.b.Key` 走自动合成，两者不混） | `E0345` |
| `M05_paired/` | 5 配对 | **通过**（`.jni` 声明 `-> u32`，`.jn` 用 `wrapping_mul` 收尾） | `E0345` + `E0511` ×2 |
| `M05n_paired_u64/` | 5 配对反例 | `E0511` ×2 | 零诊断（旧契约） |
| `M05m_paired_mismatch/` | 5 配对反例 | `E0114` + `E0511` | — |

为确认断言不是空转，验收线把 `L01` 和 `M04` 各改错一个期望值，两者都报 `assert 失败`。

## 4. 撤回变异（在 `/tmp` 复制的验收树副本上做，每刀测完即还原）

| 刀 | 撤回点 | 结果 |
| :---: | :--- | :--- |
| W1 | `call_sig.ts` 合成 `hash` 返回改回 `U64` | **红**：`M05_paired` 报 `E0345`；`L02 n2` 从 `INTEGER_OVERFLOW` 变成 pass（运算按 `u64` 定型）；实施方的 `mem_and_traits` 报 `AssertionError … E0345`，与实施方 M1a 一致 |
| W1b | `marker.jni` 的 `trait Hash` 改回 `-> u64`，不重新同步 | **红**：`builtin-check` 报 `builtins_ast.gen.ts` 与 `R17` 不一致，与实施方 M1b 一致 |
| W2 | `borrow_cfg/types.ts` 回退签名改回 `u64` | **全部探针不变**：判定为**等价变异**。这个回退签名只供借用分析判定返回值的所有权类别，`u32` 和 `u64` 同属 `TrivialCopy` 非视图标量，程序层面观察不到差别。属于一致性改动，不算测试缺口 |
| W3 | 去掉 `strHash32NonZero` 的 `fmix32` | **红**：`L01:27`、`M02`、`M03`。与实施方 M2 一致 |
| W4 | 撤回 `enumVariants` 中的 `SlotPut` | **红**：`L02:62`（补值域断言后行号；首测时为 `:58`）。与实施方 M3 一致 |
| W5 | `hashInt32` 不再混入 `hi` | **红**：`L01`、`L02`、`M05_paired` |
| W6 | `gcRefHash` 改回返回超过 32 位的身份值 | 原有探针**全部未红**，验收线补了一条值域断言（`L02:50`）后**红**。说明：`jrt` 的 `int(…, "u32")` 不校验值域，这里只能靠探针锁住 |
| W7 | `struct` 折叠的种子从基值改为 0 | **红**：`L01`、`M02`、`M03`、`M04` |
| W8 | `NULL_HASH` 改为 `0xfffffffe` | **红**：`L01`、`L02` |
| W9 | 切片/数组不再混入长度 | **红**：`L01:65` |
| W10 | 元组不再混入长度 | **红**：`L01:62` |
| W11 | `bool` 返回未混合的原值 | **红**：`L01:56` |
| W12 | `mixHash32` 去掉 `seed << 6` 一项 | **红**：`L01`、`M02`、`M03`、`M04` |

## 5. 实施方数字核对

- `regress` 48/48、`--catalog` 一致、`impact_scan` 0、`patch_census` 合计：与主控事实块一致。
- `mem_and_traits` 11/11：验收线在 `/tmp` 副本上复跑，结果为 `11 passed`，属实。
- 撤回变异 M1a、M1b、M2、M3：验收线逐刀复现，均变红，属实。
- `patch_census` `R +3`：验收线 grep 了新增的非生成代码行，命中 `R0x` 的 4 行都是规范卷代号（`R03 §1.2`、`R02 §3.1/§3.2`，以及 `borrow_cfg` 的 `doc: "R03 §1.2"`），不是轮次补丁标记。补丁数量没有实际增长。
- 实施期 fuzz 种子 `106601000`/`106601001`：验收线未复跑，以主控新种子 `106601002`/`106601003` 的结果为准（全为 0）。`106601000` 命中的 1 例 `[GC_AUDIT_MISSED_ROOT]` 被实施方归为台账既有的 `D384`，本轮没有重放核实，也不计入本单。

## 6. 修法性质

| 改动 | 性质 | 依据 |
| :--- | :---: | :--- |
| 27 处蓝图声明 + `builtin-sync` + `call_sig.ts` / `borrow_cfg/types.ts` 两处合成签名 | **根本** | 改的是真值源和合成签名的唯一定义处，没有按语法形状特判，也没有平行表 |
| `gc_rt.ts` 单点定义 32 位原语、`jrt.ts` 复用并删除旧的 64 位 FNV 平行实现，`enumVariants` 补登 `SlotPut` | **根本** | 原语只有一处定义；`SlotPut` 补进的是唯一的预注册表 |

新登记临时措施 0 项，退役 0 项，`patch_census` 实际净增 0。

## 需留意事项（告知）

1. **`P-36` 正文残留旧签名**：[`stdlib_architecture_and_rust_parity_proposal.md`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 第 242 行的 `std.hash` 概述仍写 `Hasher.finish -> u64`，与 `P40-Q3 = A` 及 `std` 规划 §4.1（`finish(self) -> u32`）不一致。这个文件不在 `P-40` §5 的触点清单里，不算本单遗漏。验收线已在 `todo.md` 新增一条后续待办：`std` Wave 1A `1A-4` 开工时以 `std` 规划 §4.1 为准，`P-36` 下次修订时同步。
2. **`gc` 身份哈希的值域只有探针锁**：撤回变异 W6 说明，`jrt` 的整数标签 `"u32"` 不校验值域，`gcRefHash` 如果退回成超过 32 位的身份值，实施方原有单测和语料都察觉不到。验收线留出探针 `L02:50` 已补上这条断言。如果以后要把它放进回归，可以把这条断言并入 `mem_and_traits`。
3. **W2 是等价变异**：`borrow_cfg` 回退签名从 `u64` 改为 `u32` 在程序层面观察不到，属于一致性改动，不需要补测。
4. **版本号口径**：`P-40` §5 写的是 `RT-Vol.1` 从 `v2` 升到 `v2.1`，但落地前该卷已经是 `v2.1`，实施方按交接单升到 `v2.2`，并在卷首留了痕。以交接单为准，合理。
5. **跨后端 `gc` 哈希不逐位一致**：这是设计如此（提案 §3.2 第 5 条）。`C99-3` 做双后端差分时，黄金事件流不输出哈希值，所以不受影响。

## 流程摩擦

1. **交接单与验收提示词的收尾措辞不一致**：交接单“验收线核查要点”要求把 `P-40` 状态改为“已落地并验收”，而本轮验收提示词规定只在卷首状态行和总表状态栏末尾追加“→ **已验收（报告 …）**”，并限制只许改这两类状态行。验收线按提示词执行。
2. **提案卷首状态行格式与验收线写入钩子不匹配**：验收提示词要求在 `P-40` 卷首最新一条状态行末尾追加“→ **已验收（报告 …）**”，但 `tools/orchestrator/accept_rules.ts` 只放行以 `> **状态` 开头的行，而 `u32_hash_contract_proposal.md` 的卷首状态行是列表格式 `- **状态（2026-12-07 实施完成）**`，因此 pre-commit 拒绝了这次提交。验收线撤回了这处改动，只在提案总表 `README.md` 的 `P-40` 行追加了“已验收”。`P-40` 卷首状态行仍为“待独立验收”，需要主控或用户收单时补记。
