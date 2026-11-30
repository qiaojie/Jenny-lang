# T-20261129-d324-check-scope 独立验收报告（D324：`.jni` 入口检查配对 `.jn`、`run` 执行前检查全部装载文件）

- **验收方：** claude-acceptance（2026-11-30）
- **待验提交：** `dc134d5c`（merge-base `af53358f`，49 个文件）；基线对照副本 `/tmp/jenny_orch_export_DiUuOc`
- **结论：** 已验收（根本解决）

## 1. 门禁（主控实测事实，直接采用，未重跑）

- `regress --full --with-cli` 42/42 通过；`--catalog` 一致；E20 129 passed，E38 3 个探针全在阈值内，E16 run 2773/2773；
- `impact_scan`：可比文件 6716，预测清单外变化 0；
- `patch_census` 合计 `57 | 23 | 7 | 280 | 114 | 39 | 9`，与实施方报“全 7 项 +0”一致；
- fuzz 种子 576531001：健全性缺陷 0 / 0，R5b 0；`formal_check` 未触发。
- 实施方自报数字（regress 42/42、E20 129、E38 在阈值内、patch_census +0、fuzz 576531000 0/0）与主控事实一致，判定为实测。

## 2. 改动审阅

- `check_file.ts` `frontendRun`：原 D271 单向分支（`.jn → .jni`）与新方向（`.jni → .jn`）合并为 `checkPairedSide` + `recordSemaDiag`，守门条件改为“当前文件干净且配对侧无围栏 / 解析期错误”，两方向同一 `segBlueprints` 取域（`.jni` 测试区仍只看 `jenny_decl`，留出探针 H6 证实未暴露 `.jn` 私有项）。
- `E0118` / `checkMissingImpls` / `checkMissingEnsures` / `T4-M4` 门禁统一接入文件坐标 `seen` 去重，只去同码同位置重复，不改接受 / 拒绝结论（第 0 步已放行）。
- `pkgAnchor`：每次全新 `loadPackage(anchor)`，按 `m.path / bpPath / implPath` 的 `resolve()` 匹配切 `entry`，未命中回退 `loadPackage(file)`；测试 #129 第 7 组覆盖两条分支。
- `jenny.ts`：`collectRunFiles` 作为唯一装载清单，检查（`frontendRunAll(files, …, file)`）与 VM 装载共用同一份；`--json` 的 `files` / `checkCodes`（含围栏码）/ `checkErrors` 口径正确；`--unchecked` 不变。
- 测试夹具改动：`GC-P9` / `GC-P10` 的 `.jni` 入口期望补上配对 `.jn` 落点（就是本单的目标行为，不是放宽）；`FC-8` 的 `a_b2.jn`（`module app.a.b` 与路径不符，原来只是 `run` 没检查到）改到 `a/b.jn`，测试意图（生成名碰撞）不变。

## 3. 留出探针（`2026-11-30_d324_check_scope_acceptance_probes/`，经真实 CLI，基线与新版各跑一遍）

| 探针 | 维度 | 基线 | 新版 |
| :-- | :-- | :-- | :-- |
| h1_local | 本地：`.jni` 入口，`.jn` 私有 helper 两次 `own` | check 零诊断；run 执行后报 violation | check 报 E0201 退出 1；run 拒绝执行 |
| h2_member | 成员导入 `import sub.{g}`，`sub` 只有 `.jn` | run 执行后报 violation | run 拒绝执行（E0201） |
| h3_twohop | 模块限定、两跳传递 main→a→b | run 执行后报 violation @b.jn | run 拒绝执行（E0201） |
| h4_unimported | 同包中没被导入的 bad.jn 有错 | run 通过 | run 通过（只查导入闭包，不误拒） |
| h5_samename | 同名异源：根包 `app.util` 干净、依赖包 `dep.util` 有错 | run 执行后报 violation @dep/util.jn | run 拒绝执行（E0201） |
| h6_priv_test | 配对：`.jni` 测试区调用 `.jn` 私有函数 | E0347 | E0347（可见域不变） |
| h7_warn_only | `.jn` 只有 W0203 警告 | run 通过 | run 通过（警告不拦） |
| h8_pos_twohop | 两跳正例 | 通过 | 通过 |
| h9_dep_jni_decl | 依赖模块配对 `.jni` 引用未声明类型 | run 通过（漏检） | run 拒绝执行（E0347 ×2，分别落在 `.jni` 与 `.jn`） |
| h10_dep_parse | 依赖模块解析错（D226 透传 + 直检双路径） | 2 错误 | 2 错误（去重正确，`files` 列出 sub.jn） |
| h11_std_pos | 带 `allow_effects=["IO"]` 引用 `std.io` 正例 | 通过 | 通过（std 模块在锚点视图下不误报 E0204） |
| h12_cycle | 导入成环 | 模块依赖成环报错 ×2（a.jn:2:1、b.jn:2:1） | 同基线 |
| h13_sym | 签名不符 + 函数体类型错，`check s.jn` 与 `check s.jni` | `.jni` 入口 1 条 | 两个入口诊断集合相同（2 条） |

## 4. 撤回变异

实施方报 3 刀（撤回 `.jni → .jn`、`run` 只查入口、检查清单漏依赖模块）各自变红。验收线**没有在本轮独立重跑撤回变异**（见“流程摩擦”）；只核对了这三刀对应的断言确实在 #128 / #129 中（`check mv.jni 应退出 1`、`run main.jn --fn f` 拒绝执行、`files` 集合断言），而且留出探针 h1 / h2 / h3 / h5 / h9 在基线（等同于撤回）上全部表现为“漏检 / 照常执行”，与预期的撤回结果一致。

## 5. 修法性质

| 修复 | 性质 |
| :-- | :-- |
| `.jni` 入口检查配对 `.jn`（与 D271 合并成同一函数） | 根本 |
| 配对诊断共享 `seen` 去重（连带消除 `m_tl_paired.jn` 重复 E0109） | 根本 |
| `run` 唯一装载清单 + 全闭包检查 + `pkgAnchor` | 根本 |

patch_census 零增长，没有新增临时措施。

## 需留意事项（告知）

- 实施方新登记了 3 条范围外、基线既有的 Minor：D325（`check <目录>` EISDIR）、D326（`pkg.jni` 子包单独 check 报假 E0514，`run` 已经通过 `pkgAnchor` 避开）、D327（`1 +* 2` 触发 TyCoverageError）；本轮验收没有新增台账。
- `library/std/env/mod.jni` 改为检查配对 `.jn` 后会多报 1 条既有 W0203 警告（不是错误），已在预测清单内。
- `check` 仍然按用户选的范围 B 只查“单文件 + 配对”，被导入模块的错误只有 `run` 会拦（h2 / h3 的 `check main.jn` 仍然零诊断，这是预期行为）。

## 流程摩擦

- 批量 `run` 对照扫描脚本用了相对输出路径，`cd` 进根目录后把临时结果文件写进了只读基线副本和验收 worktree 根目录；发现后马上停掉进程、删除这两个文件（基线副本已恢复原样）。扫描本身因为 `--fn` 指向不存在的函数时 `run` 不输出 JSON 而无效，改为依靠 impact_scan 的 0 处预测外变化。
- 撤回变异和批量扫描都还没跑完，编排器就要求立即交回执，所以本轮没有独立重跑撤回变异，只核对了实施方的变异断言和留出探针在基线上的表现。

## 补充：撤回变异独立重跑（回执提交后补做，2026-11-30）

在 /tmp 临时副本（整个验收 worktree 去掉 `.git`，软链 `node_modules`）上每刀只改一处，跑完就还原：

| 变异 | 改动 | 跑的测试 | 结果 |
| :-- | :-- | :-- | :-- |
| M1 | 配对检查守门加回 `file.endsWith(".jn")`（撤回 `.jni → .jn`） | exec_tests | **变红**：`check mv.jni 应退出 1` |
| M2 | `cmdRun` 只查入口 `frontendRunAll([file], …)` | exec_tests | **变红**：`run main.jn --fn f` 进 VM 报 `READ_MOVED @sub.jn:5:23` |
| M3 | `cmdRun` 去掉 `pkgAnchor` | exec_tests | **变红**：`a.mk(4)() 应零泄漏通过`（子包 `pkg.jni` 形态退回 D326 假 E0514） |
| M5 | `T4-M4` 门禁去掉 `seen` 去重 | type_identity_tests | **变红**（同位置 E0109 双报） |
| M6 | `pkgAnchor` 匹配只比 `m.path`、不比 `bpPath / implPath` | exec_tests | **变红**：同 M3（`.jni` 未命中，走回退分支） |
| M7 | `run --json` 的 `checkCodes` 去掉围栏码 | exec_tests | **变红**：`broken.jni` 的 `checkCodes` 为空 |

6 / 6 变红，结论不变（已验收）。第 4 节和“流程摩擦”第 2 条里“本轮没有独立重跑撤回变异”的说法以本节为准。批量 `run` 对照扫描确认无效（`--fn` 指向不存在的函数时 `run` 不输出 JSON），没有重跑，面上覆盖依靠主控 impact_scan（预测外 0）。
