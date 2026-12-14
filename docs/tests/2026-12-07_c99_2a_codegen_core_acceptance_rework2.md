# C99-2a 核心同步代码生成器 —— 第 2 轮返工复核报告

- **任务**：`T-20261207-c99-2a-codegen-core`（批次 `B-20261207-c99-2a-codegen-core`）
- **验收线**：`claude-acceptance`，2026-12-07
- **复核对象**：`12e05dcc`（返工代码提交 `9c5921c1`；相对 merge-base `caaf8126` 改动 70 个文件）
- **前序报告**：首轮 [`2026-12-07_c99_2a_codegen_core_acceptance.md`](./2026-12-07_c99_2a_codegen_core_acceptance.md)（F1–F12）、第 1 轮复核 [`2026-12-07_c99_2a_codegen_core_acceptance_rework.md`](./2026-12-07_c99_2a_codegen_core_acceptance_rework.md)（R1）
- **用户决策**：Q1 选 A，再返工一轮修 R1（`decisions/T-20261207-c99-2a-codegen-core_Q1.md`）
- **留出探针**：[`2026-12-07_c99_2a_codegen_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)，本轮新增 `local/h19_boolopt2.jn`
- **结论**：**已验收**

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 49 / 49（复用 PREFLIGHT `9c5921c1`；E16x `--full` 实跑：3193 × 5 + CLI 16，差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `78 / 29 / 5 / 243（+1）/ 121 / 47 / 12`（三轮不变，没有新增补丁标记） |
| `impact_scan` | 可比文件 8512 个，预测外变化 **0** |
| 新种子 fuzz | `423328005`、`423328006`（`--gc-fault`）：健全性缺陷 0 / 0，审计缺陷 0，R5b 0 |

验收线复跑：`core_tests.ts` **13 / 13（10826ms）**，新增 `C13_bool_nullable_niche_release_and_ubsan_clean`。

---

## 2. 本轮改动审阅（相对 `92d2c3f5`）

- `lower/layout.ts`：`bool?`（空位 `bool_2`）的 C 承载类型由 `bool` 改为 `uint8_t`（0 = false、1 = true、2 = null）。物理布局 1B / 对齐 1、`nullableInnerCType = "bool"` 不变。E49 T01–T08 断言没有改动，只有 T09 的标题计数从 12 改为 13。
- `c99/emit_decl.ts`：删除 UB 辅助函数 `__jn_bool_null`；判空、取空值、解包、包装四个模板在 `bool_2` 下改为 `uint8_t` 与 `bool` 之间的显式值转换（不再做指针重解释）；`ensureHashFn`、`ensureEqFn`、`ensureCloneFn` 对 `bool?` 先转成局部 `bool` 再调用内层辅助函数。
- 与用户决策 Q1 选项 A 的描述逐条一致，没有超出范围。

---

## 3. R1 复核与邻近探针

| 探针 | 档位 | 结果 |
| :--- | :--- | :--- |
| `h15_boolopt`（5）、`h17_niche`（6） | 默认 / `--release`（clang -O2）/ `--sanitize=address,undefined` / `--release --cc=gcc` | 四档全部与 jrt 一致，零 Sanitizer 告警，`live_allocs=0`（上一轮 clang -O2 下 6 项算错、UBSan 必报） |
| `h15`、`h17` | `--target-bits=32 --release` | 一致 |
| **新增** `h19_boolopt2`（8）：形参 / 返回值 `bool? → bool?`、`match` 中的 `some(true)` / `some(false)` / `null`、泛型 `gen_is_null<bool>(x: T?)`、枚举载荷 `Msg.Flag(bool?)` 与嵌套 `Msg.Pair(n, some(true))`、结构体自动 `==` / `!=` / `hash`、`bool?` 与字面量的 `== true` / `!= false` / `== null`、heap 结构体内 `bool?` 字段、闭包 `copy` 捕获、`Vec<bool?>` 下标覆写、`(bool?, i64, bool?)` 元组哈希 | 默认 / `--release` / ASan+UBSan | **8/8 三档全部一致** |

防回归：既有探针 `h01`–`h06`、`h09`、`h11`–`h13`、`h18` 在默认档全部一致（栈闭包 `own` 捕获 jrt 报 unrunnable，C99 值与手算一致且 `live_allocs=0`）；`h14` 浮点格式化 100/100 一致。

---

## 4. 撤回变异（`/tmp/acc_c99/mut` 导出副本，测完已删除）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| MR4 | `layout.ts` 中 `bool?` 的承载类型退回 `bool`（其余模板不动） | ✅ 变红：`FAIL C13_bool_nullable_niche_release_and_ubsan_clean`（12/13） |
| MR5 | 判空模板由“`!= 2`”改为“`!= 0`”（把 false 也当成空） | ✅ 变红：`FAIL C13`（12/13） |

前序轮次的撤回变异（MA、MB、MC、MR1–MR3）均已确认，本轮相关代码没有改动。

---

## 5. 修法性质独立判定

| 修复项 | 判定 | 说明 |
| :--- | :--- | :--- |
| R1 `bool?` 承载类型 | **根本** | 在 C99-0 布局真值源（`LayoutRegistry`）的唯一出口改承载类型，代码生成的所有读写模板随之统一；物理布局不变，没有新增平行表，也没有按语法形状特判 |
| D398 回归锁（E49 T08） | **根本** | 首轮撤回变异 MC 已确认锁有效；T08 与 `sema/type_id.ts` 此后没有改动，本轮主控 E49 9/9 |
| 首轮 F1–F12 | **根本** | 见第 1 轮复核报告 §5，本轮无变化 |

实施方自报“根本解决、零临时补丁”，与验收判定一致。

---

## 6. 实测数字核对

实施日志“返工 2”节的数字（core_tests 13/13、E49 9/9、h13/h15–h18 在 `--release` 与 UBSan 下一致）与验收线复跑一致。

---

## 7. 收尾

- `docs/ledger/compiler.md`：D398 总览行状态改为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-07_c99_2a_codegen_core_acceptance_rework2.md）**”。
- `docs/plan/todo.md`：勾选“`D398` 回归锁”与“`C99-2a`”两条待办。
- 交接单没有点名提案，不涉及提案状态。

---

## 需留意事项（告知）

1. 多模块调用（`dep.sum(...)` 模块限定调用、两模块同名私有函数）仍以内部错误码 `UNRESOLVED_IDENT` / `MONO_FN_NOT_FOUND` 失败关闭，没有提示“留待 C99-2b”。按计划 §4.6 属于 C99-2b 范围，C99-2b 接手时需要知情。
2. 栈闭包 `own` 捕获没有 jrt 预言机（jrt 报 unrunnable），C99 侧的正确性靠手算值加 `live_allocs` 审计，C99-3 的 `c99_diff` 需要知情。
3. `tryFindMonoMethod` 在找不到精确匹配时仍回落到 `cands[0]`，属于启发式选择；三轮探针都没有触发错配，建议后续收紧到按 `declKey` 与实参精确匹配。
4. `jenny test` 默认后端是 `c99`（`jenny run` 默认仍是 `js`），在没有 C 编译器的环境里 `jenny test` 默认会失败。
5. 本单关闭了 D398（🔴 Major）。

## 流程摩擦

无
