# T-20261205-slice-c-4-explicit-stack-perf 任务日志

- **任务**：切片 C-4 —— 显式工作栈根治 `D139`、性能/补丁指标实测与切片 C 收官
- **交接单**：[`docs/handoff/T-20261205-slice-c-4-explicit-stack-perf.md`](../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md)
- **权威结构设计卡**：[`docs/plan/slice_c_inference_engine_design.md`](../../plan/slice_c_inference_engine_design.md) `v3`（§3.6、§3.7、§5.3、§5.4）
- **分支与基准**：`orch/T-20261205-slice-c-4-explicit-stack-perf`（起点 `develop` @ `7c7c9578`；切片 C 前基线 `2bdbc13f` / `e26f03df^1`）
- **关联台账**：关闭 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 中的 **`D139`**（切片 C 共 9 条全清）

---

## 1. G0 开工基线与根因排查（起点 `a70f8d68`）

在起点 `a70f8d68`（`develop` `7c7c9578` 之上）直接调用 `checkDeclRules` 实测深链递归爆栈点与截断缺陷：

| 探针 | 起点 `a70f8d68` 实测结果 | 爆栈 / 截断根因 |
| :--- | :--- | :--- |
| 左深加法链 `add(1000/1500/2000)` | 1,000 项即爆栈 `RangeError` | `bounds.ts:1528` `walkTypes` 直接递归遍历整棵 AST；之后 `synth.ts` / `check.ts` / `post_inst.ts` 均存在同深度直接递归 |
| 端到端 CLI `add(800/900)` | 800 项 OK、900 项爆栈 `RangeError` | `synth.ts:228` `synth` → `synthSettled` → `synthRaw` 左深递归 |
| 纯字面量左深加法链 `add_lit(100)` | 误报 1 条 `E0348` | `literals.ts`（`d > 24`）与 `solver.ts` `collectExprInfer`（`depth > 24`）硬编码深度截断 |
| 深层方法链 `meth(400/800)` | 400 项耗时 2,280ms、800 项爆栈 `RangeError` | `synth.ts:654` → `call_sig.ts:354` `sigOf` → `synth` 递归（兼 $O(N^2)$ 重复求值） |
| 深层字段链 `field(400/1000)` | 400 项耗时 1,449ms、1,000 项爆栈 `RangeError` | `synth.ts:644` 递归 + `type_utils.ts:411` `placeKey` 递归 |
| 深层可空链 `opt(400/1000)` | 1,000 项爆栈 `RangeError` | `bounds.ts` `walkTypes`、`synth.ts` `settleOptChains` 与 `synthRaw` `OptChainExpr` 递归 |

---

## 2. G1 实施方案（全链路显式堆工作栈 + 死代码清理，零语义差异）

1. **`verify/decl_check/solver.ts`**：将 `collectExprInfer` 改为显式堆工作栈迭代 `collectIter`（`CollectFrame[]`），移除 `depth > 24` 截断，覆盖左深二元算术/位/逻辑/区间链、一元/转换/所有权包装、容器字面量与控制流四壳。
2. **`verify/decl_check/synth.ts`**：
   - 将 `settleOptChains` 内部 `visit` 改为显式栈严格后序迭代（对应撤回刀 **`M4-2`**）；
   - 将 `synthSettled` / `synthRaw` 的左深链（`BinaryExpr`、`CallExpr` 方法链、`FieldExpr`、`OptChainExpr`、`IndexExpr`、`UnaryExpr`、`OwnExpr`/`OldExpr`/`PropagateExpr`/`CastExpr`）改为显式工作栈迭代（$O(1)$ JS 调用栈），并消除单次链求值中的重复递归；
   - 将 `isDeferrableLitExpr` 去掉 `d > 24` 改为显式栈迭代。
3. **`verify/decl_check/check.ts`**：
   - 将 `checkRules` / `checkBinaryExprRules` / `checkRulesAt` 主递归路径改为显式堆工作栈迭代（`CheckTask[]`，`check`/`post` 帧严格保持与原递归一致的求值与诊断顺序，对应撤回刀 **`M4-1`**），同时避免左深二元链重复触发 $O(N^2)$ 求值；
   - 将 `litFits` 去掉 `d > 24` 改为显式栈迭代。
4. **`verify/decl_check/bounds.ts`**：将 `checkErrorDeclsAndTypeTree` 中的 `walkTypes` 改为显式栈迭代（严格前序），消除深表达树在进入 `checkTopDecls` 前的先行爆栈。
5. **`verify/decl_check/post_inst.ts`**：将 `walkInstAndOps` 改为显式栈迭代（严格前序）。
6. **`verify/decl_check/literals.ts` / `type_utils.ts` / `unprovable.ts`**：
   - `literals.ts`：`literalOnly`、`scalarLiteralOnly`、`literalValued` 去掉 `d > 24` 改为显式栈迭代；
   - `type_utils.ts`：`placeKey` 改为迭代；
   - `unprovable.ts`：`probeRef` 改为显式栈迭代。
7. **死代码与补丁注释清理**：清理 `decl_index.ts` 未使用的 `resolveAssocBinding` 及 `decl_check/` 冗余旧轮次注释，不改任何语言语义（`solver_diff.ts` 空白名单 0 差异）。

---

## 3. G2 先红后绿与提交态验证（待回填实测）

（实施与提交态自检完成后回填全部实测数字、B.7 对照表、C.3 `patch_census` 表、`M4-1`/`M4-2` 撤回变异与 `FC-1`～`FC-12` 终版精确行号。）

---

## 需留意事项（告知）

（待回填）

## 流程摩擦

无。
