# T-20261202-s2-8-2-next05-closeout：`S2.8` 第 2 片 —— `next/05` 四项裁定同批落地（`G-49`～`G-51`）、示例拆块清零与 `E0335` 绕检验证

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 2 单，依赖 [`T-20261202-s2-8-1-audit-next07`](./T-20261202-s2-8-1-audit-next07.md)，**带第 0 步（`step0_required: true`）**。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/s2_8_promotion_plan.md) §2.2、§3.2 `S2.8-2`、§4.1（`Q1=A`、`Q2=A`、`Q3=A`、`Q4=A`）。
- **分支和起点：** 编排器从合入第 1 单后的基准创建 `orch/T-20261202-s2-8-2-next05-closeout`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** B 级规范缺陷裁定回填（`G-49`/`G-50`/`G-51` 已由用户拍板，追认现行已验收编译器行为；同批更新 `next/05`、`core/02 §3.5`、`next/08` `E0348` 描述并跑 `diag-sync` + 补 `spec_corpus/E0348`）。
- **落地的提案：** 无。
- **台账：** 关闭 [`G-49`](../ledger/spec_gap_ledger.md)、[`G-50`](../ledger/spec_gap_ledger.md)、[`G-51`](../ledger/spec_gap_ledger.md)；推进 [`G-05`](../ledger/spec_gap_ledger.md)（`next/05` 清零）。

## 用户已定（2026-12-02 拍板）

1. **`Q1 = A`（关 `G-49`）**：在 [`next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) §5.1（L401–402）与卷首 L16 删去“`rcheck` 内只读方法调用”表述，明确 `rcheck(x) { ... }` 隐式取读 guard 仅限清单对象的**下标与字段访问路径**（`v[i]`、`v.f`、`v.f[i].g`），与现行编译器 100% 对齐。
2. **`Q2 = A`（关 `G-50`）**：在 [`core/02_ownership_and_borrowing.md`](../design/specs/core/02_ownership_and_borrowing.md) §3.5（~L297）、`next/05` L16 与 [`next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md) `E0348_INVALID_LVALUE` 触发条件中正式写明：非 `PlaceCall` 白名单的内建方法（如 `weak()`、`is_borrowed()`）或非句柄/非 Arena 接收者的方法调用作左值前缀（如 `h.weak().f = v`、`s.foo().f = v`）统一报 **`E0348_INVALID_LVALUE`**；同批运行 `node src/jenny.ts diag-sync` 并向 `compiler/tests/spec_corpus/E0348/` 补齐这两类负例语料。
3. **`Q3 = A` & `Q4 = A`（关 `G-51`）**：从 `next/05` §4.1（~L344）删去未分配码号的“只读借入写 guard 从未写入给出警告”承诺，从 `next/05` §5.2（~L421）撤出未登记无设计的“另设禁 fallback 标注供性能关键区强制静态”语句。
4. **`next/05` 滞后标记清理、示例拆块清零与 `E0335` 绕检验证**：
   - 清理 `next/05` 全部 10 处类 ① 陈旧标记（L4–5、L9、L12、L18、L52、L393、L399、L420 已退役 `W0204`、L549、L599）与 2 处 `D1` 深层列表项引用（L342/L375 改为引用 `core/02 §3.1`），同步更新 [`defect_ledger.md`](../design/specs/tests/defect_ledger.md) §D `RISK-1` 滞后状态；
   - 按 `G-05` 拆分 `next/05` 三处混写代码块（段#3 L319 拆为正例 + `expect=E0202` 反例并包入函数体；段#6 L424 拆为 `checkout_ok` 正例 + `expect=E0112` 反例；段#7 L523 拆为 `skip=m6` 异步逃逸块 + `expect=E0704` 静态句柄反例块），将段#2 伪签名改为合法 `.jni` 或 `text`，为段#1/#4/#5 补最小桩声明并转为正式可检块；
   - 将 `docs/design/specs/next/05_handle_and_runtime_borrow.md` 加入 `spec_audit.ts` 的 `ZERO_DEBT_VOLUMES` 硬门禁（锁死 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**）；
   - 在 `compiler/tests/runtime/s2_8_bypass_tests.ts` 追加 **`E0335`**（将 `TreeOnly` 的 `borrow T` guard 绕检塞入 `handle(own)` 载荷或 `gc` 对象并在宿主/主柄生命周期变化时访问）运行期后果验证用例（同时评估是否将 `E0335` 纳入 `corpus.ts` `MEMORY_CODES`）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. 实时核对 `next/05`、`core/02 §3.5`、`next/08` `E0348` 的当前行号与措辞，确认 `h.weak().f = 1` 与普通结构体 `s.get_mut().f = 1` 在当前编译器确报 `E0348_INVALID_LVALUE`；
2. 逐段核对 `next/05` 全部 8 个代码块的拆分与补桩方案，以及 `E0335` 绕检后在 `jrt` 触发的具体故障码（如 `HANDLE_DESTROY_WITH_LIVE_GUARD` / `UAF` / `FENCE_ESCAPE`）；`## 待用户裁定项` 若为空写“无”。

## 1. 要做什么

1. 修改 `next/05`、`core/02 §3.5`、`next/08`（运行 `diag-sync`）与 `defect_ledger.md` §D `RISK-1`，补齐 `spec_corpus/E0348` 非白名单 `PlaceCall` 负例。
2. 完成 `next/05` 代码块拆分补桩，将其加入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`，同步更新 `regression_catalog.md` §1 `E15` 计数。
3. 在 `s2_8_bypass_tests.ts` 追加 `E0335` 绕检运行期后果测试。
4. 在 `spec_gap_ledger.md` 将 `G-49`、`G-50`、`G-51` 状态改为“已修，待验收”（保持卷首成熟度仍为“候选”留 `S2.8-Z` 统一翻为“现行”）。

## 2. 不做什么

- 不改编译器语义检查代码；
- **暂不在本单翻转 `next/08` 中 `E0227`/`E0326`/`W0201` 等状态列或 `next/05` 卷首成熟度**（统一留 `S2.8-Z`）。

## 3. 完成标准

1. `cd compiler && node tools/spec_audit.ts` 退出码 `0`，且 `next/05` 在 `--json` 中 `D1=0, D2=0, D3=0, D3f=0, D5=0`。
2. 四个 `*-check` 全部通过；`cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致。
3. **撤回变异（导出副本上做，每刀必红）**：
   - **M1**：在 `next/05` 某负例块改错 `expect=` 码或恢复 `待用户裁定` 字样，确认 `spec_audit.ts` 返回非零退出码（`E15` 变红）；
   - **M2**：撤回 `s2_8_bypass_tests.ts` 中 `E0335` 绕检违例断言，确认 `E20` 变红。
4. `node tools/preflight.ts --task T-20261202-s2-8-2-next05-closeout --base origin/develop` 退出码 `0`；补齐任务日志与完成汇总（验收通过时由验收线将 `G-49`～`G-51` 标为“已验收”）。
