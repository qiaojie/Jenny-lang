# 返工复核报告：T-20261211-s3-spin-1-platform-if-d166-d241（P-30 切片 1：静态/平台 `@spin if` + `R19` + 闭环 `D166` / `D241`）

- **验收方**：`claude-acceptance`（独立验收线，返工复核轮）
- **日期**：2026-12-12
- **待验提交**：`1a503774`（相对 merge-base `0ff1f5d3`，改动 114 个文件）；返工代码提交 `63bc9f9a4`
- **上一轮报告**：[`2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md`](./2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md)（退回返工，2 项本单引入的局部缺陷）
- **留出探针**：[`docs/tests/2026-12-12_s3_spin_1_acc_probes/`](./2026-12-12_s3_spin_1_acc_probes/)（上一轮 a01–a13；本轮新增 `rework/` 下 `nw.jn`、`fs.jn`、`dg.jn`）
- **结论**：**已验收**（verdict `PASS_WITH_NOTES`，附一条测试覆盖提醒）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 50/50（复用 PREFLIGHT `63bc9f9a`；E16x `--full` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `100 / 42 / 5 / 214 / 163 / 33 / 13`（与上一轮相同，没有增长） |
| `impact_scan` | 可比文件 9482 个；预测外变化 **0** 处 |
| 新种子 fuzz `1008089003` | 退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| 新种子 fuzz `1008089004`（`--gc-fault`） | 退出码 0，健全性缺陷 0 / 0，GC 审计 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |

无硬红线。

## 2. 返工增量审阅（`7df34881..1a503774` 的编译器改动）

| 文件 | 改动 | 判定 |
| :--- | :--- | :--- |
| `sema/target_config.ts` | `TargetOs` 类型、`SPIN_TARGET_OS_SET`、`parseTargetTriple` 的裸机映射从 `"none"` 改为 `"freestanding"` | 与 `R19 §3`、`P-30 §3.2.1` 一致 |
| `jenny_cli.ts` | `--target-os` 校验文案和 check/run/build/test 帮助文案改为 `freestanding` | 一致 |
| `sema/spin_prune.ts` | `WhileStmt` 对 `cond` 收集 `is` 绑定并入循环体；新增 `collectStmtBindings`，逐层拆开 `AnnotatedStmt` 收集 `val`/`var`/`guard`；另外顺带补了 `&&` 左侧 `is` 绑定传到右侧，以及 match guard 的 `is` 绑定传到臂体 | 正确；顺带补的两项对齐了 `if`/`guard` 已有的作用域口径 |

源码里的 `"none"` 只剩 `target_config.ts:257` 的三元组分段匹配（识别 `riscv64-unknown-none-elf` 这类三元组里的 `none` 段），不是封闭值，属正常用法。

## 3. 实施方数字核对

| 实施方自报 | 验收线复核 | 结论 |
| :--- | :--- | :--- |
| 新增 4 条语料 `E0344-N13/N14/N15/P5` 全部通过 | `spec_corpus --only=` 这 4 条：run **4/4** | 属实 |
| `spin_if_tests.ts` 21 → 25 项全部通过 | 实跑 **25 个**用例全部通过 | 属实 |
| `E16` 共 3359 条、run 3337/3337，regress 50/50 | 与主控事实块一致 | 属实 |
| 返工变异 M4a / M4b / M4c / M5 全部击杀 | 验收线独立 R1–R3 复现同样结果（见 §5） | 属实 |

## 4. 留出探针复跑

上一轮 a01–a13 在本轮复跑。a01–a10 改名存档时文件名和 `module` 名对不上，直接检查会多出一条 `E0501`；这是探针存档本身的问题，复跑时复制成和 `module` 同名的文件。

| 探针 | 上一轮 | 本轮 | 判定 |
| :--- | :--- | :--- | :--- |
| a01 `spin.target_os == "freestanding"`（linux 目标） | `E0344` 误拒 | 零诊断 | ✅ 已修 |
| a01 `--target-os=freestanding` / `--target=riscv64-unknown-none-elf` | CLI 参数非法 | 零诊断 | ✅ 已修 |
| a02 `spin.target_os == "none"` | 零诊断放行 | `E0344` | ✅ 已修 |
| `--target-os=none` | 被接受 | CLI 报参数非法 | ✅ 已修 |
| a03 `while e is E.A(v) { @spin if v … }` | `E0347` | `E0344` | ✅ 已修 |
| a04 `@safe("…") val k …; @spin if k` | `E0347` | `E0344` | ✅ 已修 |
| a05 `while is` 绑定与模块 `const` 同名 | `E0316` | `E0344` + `E0316` | ✅ |
| a06 / a07 / a08 / a09 / a10 | 符合预期 | 不变 | ✅ |
| a11 五维包（本地 / 成员导入 / 模块限定 / 同名异源 / 配对 `.jni`/`.jn`） | 全过 | jrt 与 C99 × linux 64 位 debug / linux 32 位 release / windows 64 位 全过；负对照两后端都失败（退出码 1） | ✅ |
| `rework/fs.jn` 值位 `@spin if spin.target_os == "freestanding"` | — | jrt 和 C99 在 `--target-os=freestanding` 下选 7、在 linux 下选 9；负对照 C99 退出码 1；`--target=riscv64-unknown-none-elf` 下 jrt 也选 7 | ✅ |
| `rework/nw.jn` `if e is E.A(v) && (@spin if v …)` 与 match guard `E.A(x) if x -> @spin if x …` | — | 两处都报 `E0344` | ✅ |
| `rework/dg.jn`（D241 台账原复现：语句位 `@spin if cond`，`cond` 是形参） | 原为 ICE | `E0344`，没有内部异常 | ✅ |
| `h09_spin_not_hijacked.jn`（D241 来源探针） | 原为 ICE | `@spin expr` 退役报 `E0105`，没有内部异常 | ✅（符合退役裁定） |

## 5. 撤回变异（临时副本 `/tmp/acc2_mut`，测完已删除）

| 刀 | 变异 | 变红 | 恢复后 |
| :--- | :--- | :--- | :--- |
| R1 | `SPIN_TARGET_OS_SET` 里的 `"freestanding"` 改回 `"none"` | `E0344-N13`（缺 `E0344`）、`E0344-P5`（多 `E0344`）、`spin_if_tests` 断言失败 | 绿 |
| R2 | 撤掉 `WhileStmt` 的 `collectCondIsBindings` | `E0344-N14`（报 `E0347`，缺 `E0344`）、`spin_if_tests` #10 | 绿 |
| R3 | 撤掉 `collectStmtBindings` 拆 `AnnotatedStmt` 的循环 | `E0344-N15`（报 `E0347`，缺 `E0344`）、`spin_if_tests` #11 | 绿 |
| R4 | 撤掉 `&&` 右侧和 match guard 的 `is` 绑定传递 | **没有任何用例变红**（4/4 语料、25/25 单测仍绿） | — |

R1–R3 证明上一轮要求的两项修复有回归锁住。R4 说明顺带补的两项虽然实现正确（留出探针 `nw.jn` 实测两处都报 `E0344`），但仓内没有回归锁住；撤掉后只会让诊断码从 `E0344` 变成 `E0347`，程序照样被拒绝，没有健全性影响。记为告知项，不阻塞。

## 6. 修法性质判定

| 修复项 | 判定 | 依据 |
| :--- | :--- | :--- |
| `"freestanding"` 封闭值（`target_config.ts` + CLI） | **根本解决** | 改单一真值源，CLI 校验直接复用 `isValidTargetOs` |
| 局部绑定收集补齐 `while-is` / `AnnotatedStmt` / `&&` / guard | **根本解决** | 按 AST 作用域结构统一收集，没有按语法形状特判 |
| 首轮主体（`spin_prune` 名字解析前裁剪、零残留断言、单源 `TargetConfig`、`gc_policy` 唯一函数、`parseAtDecl` 保留 `vis`、`@spin expr` 退役、`E0109` 门禁） | **根本解决** | 上一轮报告 §5 已判定，本轮没有改动 |
| 临时补丁 | 0 | `patch_census` 合计不变 |

## 7. 收尾

- 台账 `docs/ledger/compiler.md`：`D166`、`D241` 状态轨迹追加“已验收（根本）”，总览表状态改为“已验收”。
- 提案 `P-30`：本单只落地切片 1（`S3-Spin-1`），卷首最新状态行和提案总表该行追加“本单部分已验收”。
- `docs/plan/todo.md`：没有本单对应的 `- [ ]` 待办行（车道 B 是普通说明条目，`S3-Spin-4` 那一行属后续主线），不改。

## 需留意事项（告知）

- 测试覆盖提醒：返工顺带补的“`&&` 左侧 `is` 绑定传到右侧”和“match guard `is` 绑定传到臂体”没有仓内回归（撤回变异 R4 无用例变红）；实现已由留出探针 `rework/nw.jn` 核对正确，撤掉也只影响诊断码（`E0344` 变 `E0347`），程序仍被拒绝。建议后续切片顺手补两条语料。
- 上一轮存档的留出探针 a01–a10 文件名与 `module` 名不一致，直接 `check` 会多一条 `E0501`；复跑时须复制成与 `module` 同名的文件（本报告 §4 已按此口径复跑）。
- `G-65`（封闭值集未覆盖 32 位 x86/ARM、BSD）仍待用户裁定，与本单验收结论无关。
- 本轮没有新登记台账。

## 流程摩擦

- 无。
