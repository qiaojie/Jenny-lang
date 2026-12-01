# T-20261201-orch-std-2a-context-packer 返工复核报告

- **验收线：** `agy-acceptance`，2026-12-01
- **复核对象：** 分支 `T-20261201-orch-std-2a-context-packer` @ `7322eea8`（返工实现提交 `7b7efcf0`，初版实现 `6c28f1b0`，对齐最新 `develop` @ `93f1f0b8`）
- **对应交接单：** [`docs/handoff/T-20261201-orch-std-2a-context-packer.md`](../handoff/T-20261201-orch-std-2a-context-packer.md)
- **首轮报告：** [`docs/tests/2026-12-01_orch_std_2a_context_packer_acceptance.md`](./2026-12-01_orch_std_2a_context_packer_acceptance.md)（`69852adf`）
- **结论：已验收**（首轮必改项 `R1`、`R2` 均按根本方案闭环；门禁、单测 `64 / 64`、留出对抗探针 `13 / 13` 与撤回变异 `6 / 6` 全部实测通过，零新增临时措施）

---

## 1. 首轮必改项（`R1`～`R2`）关闭核查

| 编号 | 首轮发现 | 返工改动（`7b7efcf0`） | 修法性质独立判定 | 复核结论 |
| :-: | :--- | :--- | :-: | :-: |
| **`R1`** | `extractFailLineFromDetail` 未校验 `@<file>:<line>:<col>` 文件身份，`.jn` 或其他模块 `.jni` 故障行号落入目标 `.jni` `test` 块时张冠李戴报错无辜函数（`H08`） | 新增唯一路径身份核验函数 `isSameJniSiteFile(siteFile, targetJniPath, hasKnownTargetPath)`，供 `extractFailLineFromDetail` 与 `extractLineFromOutcomeName` 共用：强制要求 `.jni` 后缀且与目标蓝图同路径（或相对/绝对路径按 `/` 段边界后缀匹配），`.jn` 与其他 `.jni` 一律返回 `null` 交块级汇总处理 | **根本**（单一路径身份真值入口，同时收敛 `detail` 多 `@` 扫描与单行断言 `name` 解析） | 已关闭 ✅ |
| **`R2`** | `assertBlindSummaryNoLeak` 直接对含固定中文模板的整段 `summaryText` 扫 `testLiterals` / `testSourceLines` 并依赖 `isAllowedSummaryToken` 子串豁免补丁，常规中文 `test` 名与分行函数名触发 `FC-3` 假阳性自爆（`H09`） | 删除 `isAllowedSummaryToken` 豁免补丁；升级为**结构化白名单句式骨架校验 + 槽位白名单核验 + 残余文本扫描**双锁（硬拦 `.jni`/`.jn` 路径与 `:\d+` 坐标，逐行匹配 5 条固定输出句式并验证 `targetFn ∈ allowedTargetNames ∪ {"<模块入口>"}`、`kind ∈ VALID_OUTCOME_KINDS \ {"pass"}`，仅对越出白名单骨架的残余文本扫泄题） | **根本**（结构化骨架与认证槽位天然正交，零特判补丁） | 已关闭 ✅ |

全单新增 `// TEMP(Txx)` 数量为 **`0`**。

---

## 2. 隔离副本门禁与确定性指标实测

在临时隔离克隆副本（同步最新 `develop` @ `93f1f0b8`，测完已销毁）上实测：

| 检查项 | 隔离副本实测结果 | 实施方自报 | 核对结论 |
| :--- | :--- | :--- | :-: |
| `tsc -p tools/tsconfig.json --noEmit` | **`0` 错误**（退出码 `0`） | `0` 错误 | 一致 ✅ |
| `node tools/tests/context_packer_test.ts` | **`64 / 64` 通过**（新增 `6.11`～`6.15`） | `64 / 64` 通过 | 一致 ✅ |
| `node tools/tests/tickets_parse_test.ts` | **`17 / 17` 通过** | `17 / 17` 通过 | 一致 ✅ |
| `node tools/tests/ledger_seq_test.ts` | **`14 / 14` 通过** | `14 / 14` 通过 | 一致 ✅ |
| `node compiler/tools/regress.ts --catalog` | **`309 / 309` 一致**（退出码 `0`） | —（补充核验） | 通过 ✅ |
| `node tools/preflight.ts --task T-20261201-orch-std-2a-context-packer --base develop --skip-impact --skip-census` | **全部通过**（退出码 `0`） | 通过 | 一致 ✅ |
| 与最新 `develop`（`93f1f0b8`）试合并 + 联合单测 | **零冲突**，`tsc`、`orch_std_1_schema_test`（`47/47`）、`context_packer_test`（`64/64`）全绿 | —（补充核验） | 通过 ✅ |

---

## 3. 首轮 + 二轮留出对抗探针复核（`H01`～`H13`，`13 / 13` 全过）

在首轮 `H01`～`H10` 基础上追加 `H11`～`H13` 针对返工改动的二阶边界对抗：

| 探针编号 | 验证焦点 | 实测结果 | 判定 |
| :-: | :--- | :--- | :-: |
| **`H01`～`H07`、`H10`** | 首轮蓝图门禁、五反引号+CRLF 真实 `E0107` `L18:C27` 行号 1:1 对齐、多包/自导入裁剪、全量 7 个 `std` 模块打包、双出口解析、真实 `check --ai-json`（含 `W0203` 纯警告免自愈）、真实 `run --json` 管道与嵌套控制流、以及与最新 `develop` 合并联测 | 全部复测通过，零回退 | 通过 ✅ |
| **`H08`（复核 `R1`）** | 真实 `jenny.ts run` 子进程：`.jn` 第 11 行除零故障与 `.jni` 第 11 行 `safe_fn(10)` 碰撞（分别测显式传 `jniPath` 与省略 `jniPath` 由 `runFiles[0]` 推导） | 两种调用均安全输出 `<模块入口>`，零冤枉 `safe_fn` | 通过 ✅ |
| **`H09`（复核 `R2`）** | 真实 `jenny.ts run` 子进程：含 `test "验收测试"`、`test "被测函数"` 及 `jenny_test` 内独立占行的 `helper_fn`（分别测全绿通过与第 2 项失败） | 全通过返回 `黑盒验收测试全部通过（2/2）。`；失败返回 `断言 #2（被测函数 helper_fn）：fail` 且零泄露私密实参 | 通过 ✅ |
| **`H11`（二轮新增）** | ① 后缀欺骗：目标 `"mod.jni"` 对抗 `@C:\tmp\other_mod.jni:8:1`（同名后缀但非段边界 `/`）；② 多 `@` 点位串：`guard#1(read@.../mod.jn:8:3) triggered @C:/repo/.../mod.jni:9:3` | ① 拒绝 `other_mod.jni` 回退 `<模块入口>`；② 跳过 `.jn` 点位精准定位第 2 个目标 `.jni` 第 9 行 `real_target` | 通过 ✅ |
| **`H12`（二轮新增）** | 跨文件单行断言名：`outcome.name = "library/std/other/mod.jni:8"` 对抗目标 `library/std/foo/mod.jni` 第 8 行单行断言 | `extractLineFromOutcomeName` 拒绝跨模块 `.jni` 行号，安全回退 `<模块入口>` | 通过 ✅ |
| **`H13`（二轮新增）** | 极限模板重合攻击：直接把完整输出句式 `"黑盒验收测试全部通过（1/1）。"`、`"断言 #1（被测函数 calc）：fail"`、`"黑盒验收存在 1 个不可执行声明。"` 作为 `.jni` 的 `test "..."` 块名并塞入私密常数 `99991111`；另测 `unsupported` 分支 | 零假阳性自爆，精准输出 `断言 #2（被测函数 calc）：fail` 与 `黑盒验收存在 1 个不可执行声明。`，且零泄露 `99991111` | 通过 ✅ |

---

## 4. 撤回变异验证（`M1`～`M6`，`6 / 6` 击杀）

除首轮 `M1`～`M4` 外，新增针对 `R1` 与 `R2` 返工逻辑的撤回变异 `M5`、`M6`：

| 变异编号 | 撤回位置与变异内容 | 单测退出码与变红断言 | 判定 |
| :-: | :--- | :--- | :-: |
| **`M1`** | `stripJennyTestPreserveLines` 保留起止围栏行 | `exit=1`；组 1、组 3 `FC-2` 熔断 | 精准杀伤 ✅ |
| **`M2`** | `parseBlueprintAstSegments` 撤回蓝图围栏过滤 | `exit=1`；`FAIL 3.7` / `3.8` / `3.9` | 精准杀伤 ✅ |
| **`M3`** | `mergeAiJsonDiagnostics` 撤回 `S2` 纯警告免自愈 | `exit=1`；`FAIL 5.4` | 精准杀伤 ✅ |
| **`M4`** | `formatBlindTestFailureSummary` 在摘要行拼入原始 `detail` | `exit=1`；组 6 `FC-3` 结构双锁熔断 | 精准杀伤 ✅ |
| **`M5`（锁 `R1`）** | `isSameJniSiteFile` 强制返回 `true`（撤回跨文件身份校验） | `exit=1`；`FAIL 6.11`、`FAIL 6.12` | 精准杀伤 ✅ |
| **`M6`（锁 `R2`）** | `assertBlindSummaryNoLeak` 回退为整段 `summaryText` 朴素扫 `testLiterals` | `exit=1`；组 6（`6.14` 中文测试名）未捕获异常染红 | 精准杀伤 ✅ |

---

## 需留意事项（告知）

1. **下游 `Orch-Std-2b` 可直接解锁起草**：`Orch-Std-1` 已合入 `develop`（`93f1f0b8`），本单合入后，`Orch-Std-2b`（`runner_chat.ts`、`compiler_loop.ts`、`std_telemetry.ts`）的前置依赖已全部齐备。调用 `formatBlindTestFailureSummary(stdout, originalJni, targetJniPath)` 时建议始终显式传入目标 `targetJniPath` 以获得最严格的跨文件隔离。

## 流程摩擦

- 无。
