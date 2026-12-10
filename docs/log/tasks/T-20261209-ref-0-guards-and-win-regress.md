# T-20261209-ref-0-guards-and-win-regress：`Ref-0` 补丁普查补盲、`SemaDiagnostic` 归位、Windows 回归脚本兼容与架构图纸抽检

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 批次 `B-20261209-ref-wave0` 第 1 单；交接单 [`T-20261209-ref-0-guards-and-win-regress.md`](../../handoff/T-20261209-ref-0-guards-and-win-regress.md)；上位计划 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §1、§4.1 与附录 A（A.1 / A.2-3 / A.3-8）
- **分支和起点：** `orch/T-20261209-ref-0-guards-and-win-regress`，对照基准 `develop`（`5ab386b3`）
- **结构设计卡：** 不适用（`step0_required: false`）

---

## 影响面预测（`impact-predict`）

本单为纯基础设施、纯类型定义归位与跨平台测试脚本兼容修复，**不改变任何语言语义、类型推导、借用检查或代码生成行为**，预期 `impact_scan` 四类差异全为 `0`：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 做了什么

| 交付项 | 改动位置 | 修法说明 | 修法性质 |
| :--- | :--- | :--- | :--- |
| **1. `patch_census.py` 补盲** | [`docs/tests/patch_census.py`](../../tests/patch_census.py) | 抽象 `DYNAMIC_DIRS` + `dynamic_dir_files(root)` 动态扫描 `verify/decl_check`、`backend/c99`、`backend/lower`、`verify/gc`、`verify/arena` 全部非生成 `.ts`（排除 `*.gen.ts`），移除 `FILES` 中原硬编码的 4 个 `backend/lower/` 路径并用 `dict.fromkeys` 去重，保持 7 列（`S / F / T / R / W / K / G`）与单/双目录 CLI 口径不变 | **根本**（唯一目录扫描入口，后续新增子模块自动纳入、零重复计数） |
| **2. `SemaDiagnostic` 归位** | 新建 [`compiler/src/diagnostics/sema_diag.ts`](../../../compiler/src/diagnostics/sema_diag.ts)；更新 `ownership_checker.ts`、`sema/check.ts`、`verify/decl_check.ts`、`verify/decl_check/context.ts`、`verify/flow_summary.ts`、`verify/gc/{gc_cycle_graph,gc_policy}.ts`、`verify/safe_attr.ts`、`verify/syntax_checker.ts`、`verify/type_wellformed.ts`、`tools/decl_split.ts`、`tools/lower_import_guard.ts`（自测夹具符号） | 将 `SemaDiagnostic` 接口迁出 `ownership_checker.ts`（不留转发壳），全部上游改为直接从 `diagnostics/sema_diag.ts` 导入；`sema/check.ts` 保留 `export type { GcPolicyOptions, SemaDiagnostic }` 对外兼容 | **根本**（诊断纯类型回到唯一中立定义处，零 `verify/` 依赖） |
| **3. Windows 回归 5 脚本兼容** | `E12` `compiler/tests/surface/spec_audit_tests.ts`；`E31` `compiler/src/backend/js/corpus.ts` + `compiler/tests/core/typed_core_tests.ts`；`E37` `compiler/tools/state_scan.ts`；`E38` `compiler/tools/check_perf_guard.ts`；`E49` `compiler/tests/c99/{core_tests,domains_modules_tests,p0_safety_tests,p1a_lower_tests,p1b_codegen_tests}.ts` | ① `E12`：`win32` 目录 `symlinkSync` 传 `"junction"`；② `E31`：在 `specCorpus()` 唯一生产点与 `typed_core_tests.ts` 查找处统一 `\\` → `/`；③ `E37`：导出并复用 `canonScanPath` / `relPosixPath`，对 `ts.createProgram` `sf.fileName` 与 `srcDir` 统一 POSIX 斜杠与 `win32` 大小写归一；④ `E38`：`--import` 改传 `pathToFileURL(preloadPath).href` 并兼容 `\r?\n`；⑤ `E49`：5 份测试构造可执行输出路径在 `win32` 附加 `.exe`，`domains_modules_tests.ts` `listBinarySymbols` 增加 `llvm-nm` 回退（与 `c99_diff.ts` 同口径） | **根本**（5 处各自从跨平台根因修复，Linux 行为 100% 等价） |
| **4. 架构图纸抽检与修订** | [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) | 逐项核对全链路链接（0 断链）、目录文件数与关键符号地标，并修正 7 处实质错漏与漂移（详见下节） | **一次性更正** |
| **5. 回归自测锁** | 新建 [`tools/tests/ref0_guards_test.ts`](../../../tools/tests/ref0_guards_test.ts) | 27 条断言锁定 `patch_census.py` 动态扫描 / `*.gen.ts` 排除 / 无重复 / 双目录 `W +1`、`SemaDiagnostic` 归位与零转发壳、`state_scan.ts` Windows 路径归一以及 E12/E31/E38/E49 跨平台关键点位 | **根本**（纳入 `tools` 测试套件常驻守卫） |

### 架构图纸（`compiler_architecture_guide.md`）抽检记录

对照 `HEAD` 源码、`registry.gen.ts`、`lower_import_guard.ts` 与 `v2` 重构计划逐节核对，链接全检 0 断链，目录模块数（`decl_check` 20、`arena` 4、`gc` 5、`borrow_cfg` 3、`lower` 8、`c99` 12、`js` 5、`runtime` 6）与现行代码一致，共发现并更正以下 7 处错漏：

1. **实质错误（§2.6 `arena_elide.ts`）**：原文仍写“`Ref-4b` 计划平移至 `backend/lower/` 供 C99 共用”，与 `v2` 计划附录 A.2-1 及铁律 2（守住 `E50` 独立预言机）矛盾 → 已更正为“暂留 `backend/js/` 以守住 `E50` 独立预言机，不随 `Ref-4b` 平移，留待 `M0.3.3` 专项设计卡裁定”；
2. **过时术语（§1 Mermaid 图）**：原文写 `Arena 品牌与逃逸`（`P-35` 已废除品牌系统）→ 已更正为 `Arena 可存性/逃逸与借用溯源`；
3. **切片号漂移（§2.3 `ctfe.ts`）**：原文写 `Ref-1 收敛 D412` → 已同步为 `v2` 拆分后的 `Ref-1d 收敛 D412 + D419`；
4. **缺失新入口（§2.1）**：补记 [`diagnostics/sema_diag.ts`](../../../compiler/src/diagnostics/sema_diag.ts) 为 `SemaDiagnostic` 纯类型唯一定义处；
5. **告警码范围不准（§3 诊断码速查表）**：`W0204` 已随 `P-35` 退役，现行应为 `W0201`–`W0203`；`W0302`–`W0308`（补齐 `W0302`/`W0303` 及 `verify/safe_attr.ts` 归属）；`W0709` 不存在，应为 `W0708`, `W0710`；
6. **`E43` 口径精确化（§2.8）**：将“中立 `sema/`”明确为“已登记的中立 `sema/` 纯数据模块（`NEUTRAL_SEMA_GUARDED_FILES`）”，避免误以为 `sema/` 全部文件自动受 `E43` 反向守卫；
7. **行号地标同步（§2.7 `c99/driver.ts`）**：同步 `D436` 合入后的行数与入口地标（503 行，`ensureRuntimeStaticLib :189`、`buildC99Binary :275`、`runC99Binary :402`）。

---

## 提交

- `c9b04226`：`[agy-code] feat(compiler): Ref-0 补丁普查补盲、SemaDiagnostic 归位与 Windows 回归 5 脚本兼容——patch_census 覆盖 60 文件、E43 0 违规、ref0_guards 27/27`
- `4fa14a88`：`[agy-code] docs(rules): Ref-0 抽检修订编译器架构图纸——更正 arena_elide 留驻口径、删除过时 Arena 品牌措辞、同步 sema_diag 与告警码范围`
- 本日志与交接汇总所在提交：`[agy-code] docs(tasks): ...`

查询：`git log --grep='^Task: T-20261209-ref-0-guards-and-win-regress'`。

---

## 验证（提交态实测）

- **G2 先红**：实现前实跑 `node tools/tests/ref0_guards_test.ts` 得 **5 passed, 17 failed**（`patch_census` 漏扫 4 个目录且未排除 `*.gen.ts`；`diagnostics/sema_diag.ts` 不存在、9 个文件从 `ownership_checker.ts` 导入 `SemaDiagnostic`；`state_scan.ts` 无跨平台路径归一导出；E12/E31/E38/E49 均缺 Windows 兼容）。
- **主控提交态自检（`node tools/orchestrator.ts verify` @ `4fa14a88`，耗时 291.3s，已入账）**：
  - `preflight`：通过（跳过第 2 项三件套闭环留待 `PREFLIGHT`）；
  - `impact_scan` 预测比对：按全空预测清单比对 **PASS**（新增拒绝 `0` / 新增接受 `0` / 其他诊断变化 `0` / 预测外 `0`）；
  - `patch_census` 自动实跑（当前树 vs `develop` 基准树，合计）：**`S=97 F=38 T=6 R=215 W=163 K=53 G=13`**（7 列差分全为 `0`，覆盖 60 个文件，无重复行；基线原仅覆盖 35 个文件 `S=79 F=29 T=5 R=211 W=122 K=47 G=12`）；
  - `regress`：**50 / 50 通过**；
  - `regress --catalog`：**一致**。
- **敏感入口加跑 `E16x`（`state_scan.ts` 在 `E16X_FULL_TRIGGERS` 中，导出副本 @ `4fa14a88`）**：
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3216 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0**（耗时 50.8s，并发 2）。
- **类型检查、专项守卫与工具测试**：
  - `node compiler/node_modules/typescript/bin/tsc -p compiler/tsconfig.json --noEmit`：**0 错误**；
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：**0 错误**；
  - `cd compiler && node tools/lower_import_guard.ts`：扫描 43 个文件，**0 处导入方向违规**（白名单 2 项命中 2 处），规则自检 **37 / 37**；
  - `cd compiler && node tools/docs_audit.ts`：核心文档失效链接 **0 个**（264 个文件）；
  - `cd compiler && node tools/state_guard.ts`：src 扫描 16 项（登记 16 项一致），runtime 扫描 0 项，自检 **27 / 27**；
  - `cd compiler && node tools/check_perf_guard.ts`：3/3 探针均在 CPU 阈值内（`opt16` 0.59s / `add500` 0.72s / `meth400` 0.73s）；
  - `cd compiler && node tests/lower/c99_abi_lower_tests.ts`：**14 / 14 通过**；
  - `node tools/tests/ref0_guards_test.ts`：**27 / 27 通过**；
  - `node tools/tests/v0_2_friction_test.ts`：**27 / 27 通过**；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：**209 / 209 通过**。
- **导出副本真实 CLI 与撤回变异自证（`/tmp` 临时副本完成并自动清理，3 刀全红）**：
  1. 真实 CLI 单目录与双目录（`HEAD` vs `develop`）运行 `patch_census.py` 均正常输出 60 文件且 0 重复、0 报错；
  2. **变异 1**：向导出副本 `compiler/src/backend/c99/emit_expr.ts` 注入 `switch (x.kind) {}`，`patch_census.py` 双目录对照精确报 `backend/c99/emit_expr.ts` `W 3（+1）`、合计 `W 164（+1）`；
  3. **静态核验 + 变异 2**：`git grep -n "from.*ownership_checker" compiler/src/` 仅余 3 行（`sema/check.ts`、`effect_inferencer.ts`、`flow_summary.ts`，均不再导入 `SemaDiagnostic`）；向导出副本 `ownership_checker.ts` 补加 `export type { SemaDiagnostic }` 转发壳 → `ref0_guards_test.ts` 转红（26/27，1 FAIL）；
  4. **变异 3**：回退导出副本 `state_scan.ts` `canonScanPath` 的 `isWin` 大小写归一 → `ref0_guards_test.ts` 转红（26/27，1 FAIL）。
- **Linux 实测与 Windows 补验口径说明**：
  - 本会话运行于远程 Linux `aarch64` 宿主，已 100% 实测 Linux `regress` 50/50、`E16x` 3216×5+16 差异 0、以及 `state_scan.ts` 跨平台路径归一单测；
  - **Windows 本地 `regress.ts` 50 / 50 为目标值（待实测）**，待合入后由用户在 Windows 本机补测确认。

---

## 没做 / 交接

- **修法性质汇总**：根本 4 项（`patch_census` 动态扫描、`SemaDiagnostic` 归位、Windows 5 脚本兼容、`ref0_guards_test` 回归锁）、一次性更正 1 项（架构图纸抽检修订）；**补丁 0 项、临时措施 0 项**；补丁指标相对基准树（同口径双目录对照）净增减全 0。
- **台账**：无需更新台账（交接单未点名任何 `D`/`T`/`G` 条目，且不新增临时措施）。
- **未做项（按“不做什么”边界）**：未触碰 `runtime/c99/`、未改任何语言语义或生成物、未做 `docs(archive)` 大归档。
- **下一步**：提交本日志与交接单完成情况汇总后交独立验收线验收。

---

## 需留意事项（告知）

- `patch_census.py` 新增动态纳入 `backend/c99/*`、`backend/lower/*`、`verify/gc/*`、`verify/arena/*` 共 25 个文件（26,344 行）后，单目录绝对合计由原基线（35 文件 `S=79 F=29 T=5 R=211 W=122 K=47 G=12`）升至新基线（60 文件 `S=97 F=38 T=6 R=215 W=163 K=53 G=13`）；`preflight` 第 8 项双侧均使用同一版脚本，差分口径保持严格可比。
- `E31` 修复同时在唯一生产点 `compiler/src/backend/js/corpus.ts` 的 `specCorpus()` 归一化 `u.id` 的 `\\` 为 `/`（Linux 零变化），使所有 `specCorpus()` 消费方（含 `typed_core_tests.ts`、`skip_gate` 等）在 Windows 下均免受路径分隔符差异影响。
- 本单修改了 `compiler/tools/state_scan.ts`（位于 `E16X_FULL_TRIGGERS`），已额外在导出副本完成全量 `spec_corpus.ts --cross-check`（3216×5 + 16 条差异 0）；验收阶段主控将按规则自动升档跑全量 `regress --full`。
- Windows 本地 `regress.ts` 50/50 需在用户 Windows 宿主本机补测确认，Linux 端仅能以行为等价与单测模拟验证。

---

## 流程摩擦

无。
