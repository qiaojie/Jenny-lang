# 任务日志：T-20261126-d267-d268-closure-prop-assert

- **交接单**：[`docs/handoff/T-20261126-d267-d268-closure-prop-assert.md`](../../handoff/T-20261126-d267-d268-closure-prop-assert.md)
- **分支**：`orch/T-20261126-d267-d268-closure-prop-assert`
- **对照基准**：`origin/develop`（`dc451210`）
- **决策记录**：用户决策 Q1（范围变更，2026-11-26）选 A——单一判定按“非局部且未决议到任何用户声明（`declKey === undefined`）”识别内建 `assert`，暂保留 `.jn` 未遮蔽时的驱动测试兼容，并新登记后续清债台账 `D269`。

---

## 1. 根因定位与正交扫描

### 1.1 `D267`：闭包体块尾语句导致检查器 `TyCoverageError` 崩溃

- **根因定位**：
  - `compiler/src/verify/decl_check/check.ts` `checkRulesAt` 的 `ClosureExpr` 分支（`:1486`）对块体闭包调用 `blockLits(dc, e.body, e.ret?.type ?? null, cenv)`。
  - 与具名函数 `visitFn`（`compiler/src/verify/decl_check/decl_rules.ts:416`）、`BlueprintTestBlock`（`:742`）、`SpinFnDecl`（`:745`）等全部语句块调用点传入 `tailExpected = null` 不同，多行块体闭包在 `R6-F1` 撤销尾值豁免（`next/00 §2.2`、`§3.2`）后，其 `e.body.tail` 同样是被丢弃的表达式语句而非返回值。
  - 当闭包显式标注 `-> void ! E` 或 `-> void` 时，`e.ret?.type` 为非空的 `TypeName("void")`，导致 `blockLits`（`check.ts:1762-1774`）中 `if (tailExpected === null)` 为假，跳过了 `commitDiscardedTy(dc, b.tail, env)` 与 `warnDiscardedDeref(dc, b.tail)`；且若块尾为 `if`/`match` 壳，`checkShellRules`（`check.ts:1750/1754`）收到非空 `armWant = void`，进而跳过各臂尾的 `commitDiscardedTy`。凡 `checkRulesAt` 自身不提交 `ty` 的表达式节点（`PropagateExpr`、`IdentExpr`、`FieldExpr` 等）留在块尾或壳臂尾时均缺 `ty`，在 `verify/ty_coverage.ts:55` 抛出 `TyCoverageError`；块尾丢弃 `*p` 同时漏报 `W0305`。

- **20 格正交扫描（基线 `HEAD` `712b77a5` 实测）**：

| # | 用例形态（语句位表达式 × 闭包形态 × 错误域） | 起点实测 | 归因 |
| :-: | :--- | :--- | :--- |
| 1 | `expr?` × 栈闭包 `fn[k]` × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: PropagateExpr`） | 同根因（`D267`） |
| 2 | `expr?` × 栈闭包 `fn[k]` × `-> void !` | **崩溃**（`TyCoverageError: PropagateExpr`） | 同根因（`D267`） |
| 3 | `expr?` × 堆闭包 `new heap fn[copy k]` × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: PropagateExpr`） | 同根因（`D267`） |
| 4 | `expr?` × 嵌套闭包 × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: 2×PropagateExpr`） | 同根因（`D267`） |
| 5 | `expr?` × 闭包直接作调用实参 × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: PropagateExpr`） | 同根因（`D267`） |
| 6 | `expr?`（非块尾，后接语句）× 栈闭包 × `-> void ! ArenaError` | 正常（`ExprStmt` 走 `commitDiscardedTy`） | 正常对照 |
| 7 | `catch` × 栈闭包 × `-> void` | 正常（`checkShellRules` 写 `commitValueTy`） | 正常 |
| 8 | 非 void 函数调用 × 栈闭包 × `-> void` | 正常（`checkRules` 对 `CallExpr` 补 `fillExtOpaque`） | 正常 |
| 9 | void 函数调用 × 栈闭包 × `-> void` | 正常 | 正常 |
| 10 | `if` 语句 × 栈闭包 × `-> void` | 正常 | 正常 |
| 11 | `match` 语句 × 栈闭包 × `-> void` | 正常 | 正常 |
| 12 | `IdentExpr` 块尾 × 栈闭包 × `-> void` | **崩溃**（`TyCoverageError: IdentExpr`） | 同根因（`D267`） |
| 13 | `BinaryExpr` 块尾 × 栈闭包 × `-> void` | 正常 | 正常 |
| 14 | 丢弃 `*p` 块尾 × 栈闭包 × `-> void` | **漏警**（`rc=0`，缺 `W0305`） | 同根因（`D267`） |
| 15 | 调用 × 无返回标注闭包 `fn()` × 无错误域 | 正常（`e.ret === null`） | 正常对照 |
| 16 | `expr?` 作 `val` 初值 × `-> i64?` | 正常 | 正常对照 |
| 17 | `expr?` 作块尾 × `-> void?` | 报 `E0336`（非 void 闭包缺显式 `return`） | 预期拒绝 |
| 18 | `if/else` 臂尾 `expr?` × 栈闭包 × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: 2×PropagateExpr`） | 同根因（`D267`） |
| 19 | `match` 臂表达式 `expr?` × 栈闭包 × `-> void ! ArenaError` | **崩溃**（`TyCoverageError: 2×PropagateExpr`） | 同根因（`D267`） |
| 20 | `FieldExpr` 块尾 × 栈闭包 × `-> void` | **崩溃**（`TyCoverageError: FieldExpr`） | 同根因（`D267`） |

### 1.2 `D268`：用户 `fn assert` 被 `jrt` 与 `arena_elide` 静默改调内建

- **根因定位**：
  - `compiler/src/backend/js/gen.ts:4161-4166` 仅检查 `c.kind === "IdentExpr" && this.lookup(c.name) === null && c.name === "assert"`，无视名字解析写入的 `c.declKey` 与 `this.fns` 中用户声明，导致 `.jn` 与测试区内的用户 `fn assert` 均被劫持为 `rt.assertTrue`。
  - `compiler/src/backend/js/arena_elide.ts:109, 626` 的 `PURE_FREE_FNS` 与 `isPureWhitelistedCall` 复制了同一按裸名判断逻辑，把用户 `fn assert` 误判为纯无副作用内建。
  - `compiler/src/verify/decl_check/call_sig.ts:163` 与 `check.ts:1178` 各自手写 `c.name === "assert"`，当局部绑定为非函数（`val assert: i64`）或成员导入来自未装载外部模块（`import m.{assert}`）时也会误套内建 `(bool) -> void` 签名。
  - `compiler/src/resolve/stamp_package.ts:113`（`stampInputs`）仅在 `f.module !== null && g.module !== null` 时建立 `pair`，导致 `.jni` 的 `jenny_test` 段（无 `module` 头）在 `jenny run`/`load` 路径未配对同文件 `jenny_decl` 段，无法为测试区内引用蓝图 `pub fn assert` 的 `IdentExpr` 写入 `declKey`。
  - 另按用户决策 Q1 选 A：仓库现有 267 个 `spec_corpus` `.jn`、5 个 `sema/fixtures` `.jn` 与 5 套 TS 测试/工具共 198 处裸 `assert(c)` 调用仍依赖 `.jn` 驱动内建兼容；本单统一经中性谓词 `core/builtin_assert.ts` `isBuiltinAssertCall` 按“非局部且 `declKey === undefined`”判定，并新登记台账 `D269` 追踪后续测试迁移与收紧。

---

## 2. 修复表（实施 SOP §4 / §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D267` | 块体闭包向 `blockLits` 传非空 `tailExpected` | `decl_check/check.ts` `ClosureExpr` 块体与 `decl_rules.ts` `visitFn` / `BlueprintTestBlock` / `SpinFnDecl`、语句块全部 `blockLits` 调用点 | `check.ts:1486` 改为 `blockLits(dc, e.body, null, cenv)`，与具名函数体走同一丢弃块尾入口；同步清空 `arena_elide_diff.ts` 的 `CHECK_EXEMPTIONS` | **根本**（规则唯一定义处归口到 `blockLits(..., null, ...)`，零新增分支/状态） | `E0345-P85`～`P93`（9 个起点崩溃格，1 格 1 文件）、`W0305-N3`（1 个起点漏警格）；`E41` 清空 `CHECK_EXEMPTIONS` |
| `D268` | 后端与检查器按裸名 `"assert"` 判定内建、忽视 `declKey`；`stampInputs` 漏配对同文件 `.jni` 段 | `backend/js/gen.ts`、`backend/js/arena_elide.ts`、`verify/decl_check/call_sig.ts`、`verify/decl_check/check.ts`、`resolve/stamp_package.ts`、`surface/02 §2` | 新增中立单一判定 `core/builtin_assert.ts:isBuiltinAssertCall`（零 `verify/` 依赖），4 处消费方全部归口读此一处；`stampInputs` 补齐同文件 `.jni` 围栏配对；`surface/02 §2` 补齐用户遮蔽让位条文；新登记 `D269` | **根本**（唯一中立判定入口，消除 4 处按裸名分派与 `PURE_FREE_FNS` 重复逻辑） | `E0317-P8`（`.jn` 用户 `fn assert`）、`E0317-P9/`（配对 `.jni`+`.jn` 测试区遮蔽）、`exec_tests.ts`（`s5` 故障 + `.jni` 测试区遮蔽执行 + 检查器签名校验）、`E41` `d268_user_assert_cb_kill`（含 `E-M2` 变异锁） |

---

## 3. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s6_closure_propagate.jn"
  ],
  "expected_other_change": []
}
```

---

## 4. 过程实测（G2 先红 / 实施 / G4 提交态自检）

### 4.1 G2 先红实测

- **`D267`（修改 `check.ts` 之前）**：
  - `node tools/spec_corpus.ts --strict --code E0345,W0305`：**10 / 10 红**——`E0345-P85`～`P93` 全部抛 `TyCoverageError`（`PropagateExpr`、`IdentExpr`、`FieldExpr`），`W0305-N3` 缺 `W0305`（`run 2081/2091`）。
  - 修改 `check.ts:1486` 后、尚未清空 `CHECK_EXEMPTIONS` 时运行 `node tools/arena_elide_diff.ts`：触发陈旧例外断言失败（`t12b_base_default_same` 已过检）。清空 `CHECK_EXEMPTIONS` 后 `E41` 转绿（`check 过检 51 / 例外 0`）。
- **`D268`（修改 `core/builtin_assert.ts` 及 4 消费方之前）**：
  - `node tools/spec_corpus.ts --strict --code E0317`：**2 / 2 红**——`E0317-P8`、`E0317-P9` 均报 `接受但跑不通：illtyped jrt：条件须为 bool，得到 int`（用户 `fn assert` 被 `gen.ts` 劫持为 `rt.assertTrue`）。
  - `node tests/runtime/exec_tests.ts`：`s5` 同构用例红（`actual: 'pass', expected: 'fault'`）。
  - `node tools/arena_elide_diff.ts`：`d268_user_assert_cb_kill` 红（`actual: 'ok', expected: 'fault'`）。

### 4.2 提交记录

1. **`7d24faf6`** — `[agy-code] fix(compiler): 修复 D267——块体闭包走 blockLits(null) 丢弃块尾入口并清空 E41 过检例外表（10 格正交语料全绿、E41 51/51 过检）`
   - 改动：`compiler/src/verify/decl_check/check.ts`、`compiler/tools/arena_elide_diff.ts`、`compiler/tests/spec_corpus/E0345/E0345-P85.jn`～`P93.jn`、`compiler/tests/spec_corpus/W0305/W0305-N3.jn`。
2. **`67926ef4`** — `[agy-code] fix(spec+compiler): 修复 D268——单一中立判定 isBuiltinAssertCall 归口 4 处消费方、补齐 stampInputs .jni 段配对并落地 surface/02 §2 遮蔽让位条文（按决策 Q1 选 A）`
   - 改动：`compiler/src/core/builtin_assert.ts`（新增）、`compiler/src/resolve/stamp_package.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/js/arena_elide.ts`、`compiler/src/verify/decl_check/call_sig.ts`、`compiler/src/verify/decl_check/check.ts`、`compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、`compiler/tools/arena_elide_diff.ts`、`compiler/tests/spec_corpus/E0317/E0317-P8.jn`、`compiler/tests/spec_corpus/E0317/E0317-P9/{case.jni,case.jn}`、`docs/design/specs/surface/02_modules_and_blueprint.md`。
   - 测试区无用户声明时内建 `assert` 既有覆盖核对：`compiler/tests/runtime/exec_tests.ts:323-330`（`蓝图测试：assert 为假即失败（不是故障），通过者无泄漏`）与 `compiler/tests/spec_corpus/E0345/E0345-N52.jn`（非 `bool` 实参报 `E0345`），均保持通过。

### 4.3 G4 提交态实测（`git archive HEAD` 导出副本，`67926ef4`）

- **全量回归**（`node tools/regress.ts`）：**41 / 41 项通过**（总耗时 172.6s）：
  - 四大真值源校验：`grammar-check`、`diag-check`（137 码 / 28 别名 / 24 panic 名）、`attr-check`（11 属性）、`builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）全通过；
  - `E16` 规范语料：共 2122 条，`run 2093/2093` 通过，gap 25，known 4；
  - `E18` `jrt_tests.ts`：94 passed（含 `core/builtin_assert.ts` 零 `verify/`/`sema/` 导入守卫）；
  - `E19` `npm run typecheck`：`tsc` 0 错误；
  - `E20` `exec_tests.ts`：93 passed（含 `D268` 3 项新增测试）；
  - `E23` 差分：健全性缺陷 0（内存）/ 0（类型）；`E24` 差分模糊：健全性缺陷 0 / 0；`E27` / `E29` / `E32` / `E34` / `E36` / `E37` / `E40` 全绿；
  - `E41` `arena_elide_diff.ts`：通过 74 例（对抗 52 [check 过检 52 / 例外 0] + 语料正例 22）分歧 0，站点碰撞 0；变异自验 `E-M1` 抓 8 例、`E-M2` 抓 17 例（含 `d268_user_assert_cb_kill`）、`E-M3` 抓 13 例、`E-M4` 抓 4 例；CLI 开关通过。
- **回测清单校验**（`node tools/regress.ts --catalog`）：出处 309 个 ID，清单 309 个 ID，一致。
- **文档审计**（`docs_audit.ts`）：`AGENTS.md` 4.9 KB、`MEMORY.md` 35.8 KB、`MEMORY.md §1` 5.5 KB，**失效链接 0 个**（147 个文件）。
- **新种子模糊测试**（`node tools/fuzz.ts --n 3000 --seed 202611261 --show 0`）：语料种子 1969，变异体 2382（跳过 618），接受 412（干净 288，未验证 124），**健全性缺陷 0（内存）/ 0（类型）**，不可达语句变多 0（R5b）。
- **影响面对比**（`impact_scan.ts`，merge-base `dc451210` → `67926ef4`）：可比 4876 个，相同 4875，**新增拒绝 0**，**新增接受 1**（仅 `docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s6_closure_propagate.jn`，错误 1→0，原 `D267` `TyCoverageError`），其他诊断变化 0；只在当前树新增 13 个语料文件。与 `impact-predict` 100% 匹配。
- **补丁指标**（`python3 docs/tests/patch_census.py <HEAD>/compiler <merge-base>/compiler`）：
  - 合计：`S=51 (+0)`、`F=21 (+0)`、`T=6 (+0)`、`R=301 (+0)`、`W=106 (+0)`、`K=38 (+0)`、`G=9 (+0)`——**全部 7 项零增长**。

### 4.4 撤回变异实测（导出副本，每刀独立撤回）

| 变异 | 撤回内容 | 实测结果 |
| :--- | :--- | :--- |
| **M1（`D267`）** | `check.ts:1486` 退回 `blockLits(dc, e.body, e.ret?.type ?? null, cenv)` | **转红**：`spec_corpus` 10 条全红（`E0345-P85`～`P93` 抛 `TyCoverageError`，`W0305-N3` 缺 `W0305`，`2083/2093`）；`E41` `t12b_base_default_same` 过检守卫转红（`TyCoverageError`） |
| **M2（`D268` 生成器）** | `gen.ts:4163` 退回 `if (c.name === "assert")` | **转红**：`exec_tests.ts` `s5` 用例失败（`actual: 'pass', expected: 'fault'`）；`spec_corpus` `E0317-P8`/`P9` 2 条失败（`illtyped`，`2091/2093`） |
| **M3（`D268` 消除器）** | `arena_elide.ts:624` 退回 `c.name === "assert" && this.lookup(c.name) === null` | **转红**：`E41` 报 `❌ 分歧 d268_user_assert_cb_kill: OFF=fault(ARENA_STALE_ACCESS) vs ON=violation(UAF)`（健全模式 1 处分歧） |

---

## 5. 需留意事项（告知）

1. 按用户决策 Q1 选 A 新登记台账 **`D269`**（`docs/ledger/compiler.md`）：`.jn` 中未声明用户 `assert` 时仍暂保留裸 `assert(c)` 的驱动测试兼容（覆盖现有 267 个 `spec_corpus` `.jn`、5 个 `sema/fixtures` `.jn` 与 5 套 TS 测试/工具共 198 处调用），待后续迁移测试语料或引入测试驱动开关时再按 `surface/02 §2` 收紧。
2. 顺手根治两处同源小问题：① `resolve/stamp_package.ts` `stampInputs` 补齐同物理文件 `.jni` 围栏配对（使无 `module` 头的 `jenny_test` 在 `jenny run`/`load` 路径能看到同文件 `jenny_decl` 的 `pub fn assert` 并写 `declKey`）；② `decl_check/call_sig.ts` 与 `check.ts` 同步切到唯一中立判定 `core/builtin_assert.ts:isBuiltinAssertCall`，消除了局部非函数 `val assert` 或未装载外部成员导入误套内建 `(bool) -> void` 签名的边缘漏洞。
3. `D267` 正交扫描发现 `-> void` 块体闭包块尾丢弃 `*p` 原先也因同一根因漏报 `W0305`，已随同一单行修复闭合（新增 `W0305-N3.jn` 锁定）。

---

## 6. 流程摩擦

1. 交接单 `docs/handoff/T-20261126-d267-d268-closure-prop-assert.md` §2 第 2 条要求仅在测试区识别内建 `assert`，与同单完成标准 #4（`regress` 全绿）及 #5（`impact_scan` 新增拒绝 0）直接冲突——仓库现有 272 个 `.jn` 测试文件与 5 套 TS 测试/工具在普通 `.jn` 函数内调用裸 `assert(c)`；首轮已按编排规则经 `NEED_HUMAN` 呈报，并按用户决策 Q1 选 A 落地及登记 `D269`。

---

## 7. 没做 / 交接

- **实现提交**：`7d24faf6`（`D267`）、`67926ef4`（`D268`），均位于 `orch/T-20261126-d267-d268-closure-prop-assert` 分支。
- **声称关闭与状态**：`D267`、`D268` 自检通过，待独立验收（台账已推进至“待验收”）；`E41` `CHECK_EXEMPTIONS` 已清空；`surface/02 §2` 规则已同批落地。
- **G2 / G4 实测汇总**：G2 先红 `D267` 10/10 红 + `E41` 陈旧例外红、`D268` 语料 2/2 + `exec_tests` + `E41` 全红；G4 导出副本 `regress` 41/41、`--catalog` 309/309、`fuzz` 种子 `202611261` 0/0 健全性缺陷、`impact_scan` 新增拒绝 0 / 新增接受 1（`s6_closure_propagate.jn`）、`docs_audit` 失效链接 0、撤回变异 M1/M2/M3 全部转红。
- **修法性质汇总**：根本 2 项（`D267`、`D268`）、补丁 0 项、临时措施 0 项；补丁指标全部 7 项净增 0；无新登记或退役临时措施。
- **未做 / 留给后续**：未碰 `S2.3-3` 范围；`.jn` 裸 `assert` 历史驱动测试兼容按决策 Q1 选 A 留待 `D269` 后续迁移收紧；`fuzz.ts` 内存多模块包装载长期扩展留待后续排期（`D270` 已按 Q2 选 A 补全过滤）。

---

## 8. 返工轮：主控 fuzz 种子 `775151000` 排查与 `D270` 修复

- **触发**：主控验收前复跑新种子 `775151000` 在 `a8a8d26f` 上报出 1 处类型健全性缺陷（`E0207/E0207-P24`，变异「借用类型（borrow(mut)）」：`val h: borrow(mut) ext.Holder = ext.Holder { s: buf.as_str() }`，`jrt：borrow 位置收到 rec，不是 guard`）。
- **根因实测**：
  1. 真实 `jenny check` 在 merge-base `dc451210` 与当前 `HEAD` 上均正确拒绝：带 `Tapestry.toml` + `ext.jni` 报 4 条错误（`E0203`、`E0345` ×2、`E0515`），无清单单文件报 `E0504_UNEXPORTED_MODULE`；
  2. 在 merge-base `dc451210` 导出副本上按 `withMain → checkerVerdict → load → runOne` 同路径实测 100% 复现完全相同的 `accepted [] | jrt: illtyped`，确认与 `D267`/`D268` 无关；
  3. 属台账 `D253`（`compiler/tools/fuzz.ts:875`）遗漏分支：原过滤只判 `.jn` 个数 `> 1`，漏掉了 9 个“1 个 `.jn` + 异茎纯 `.jni` 兄弟模块”的同包目录种子（`E0114-N14`/`P5`、`E0207-N62`/`N63`/`P24`、`E0317-N19`/`N20`/`N21`/`P7`）。
- **决策与修法（根本，修在唯一过滤定义处）**：
  - 呈报 `NEED_HUMAN` 后用户决策 Q2 选 A（沿用 `D253` Q2 先例）：提交 **`5a6eaabc`** 将 `compiler/tools/fuzz.ts:875` 改为按模块茎去重 `new Set(u.files.map((f) => f.name.replace(/\.(jn|jni)$/, ""))).size > 1`（保留全部单模块同茎 `.jni`+`.jn` 配对种子），并新登记台账 **`D270`**。
- **返工提交态实测（`git archive HEAD` 导出副本，`5a6eaabc`）**：
  - `node tools/regress.ts`：**41 / 41 项通过**（114.7s）；`node tools/regress.ts --catalog`：309 / 309 一致；`npm run typecheck` 0 错误；
  - `node tools/fuzz.ts --n 3000 --seed 775151000 --show 0`：语料种子 `1960`（相对 `1969` 筛出上述 9 个目录），变异体 `2430`（跳过 `570`），参考执行累计 291658 步，**健全性缺陷 0（内存）/ 0（类型）**，`R5b` 不可达语句变多 0；
  - **撤回变异 M4**（导出副本退回 `.jn` 个数 `> 1`）：种子池回到 `1969`，种子 `775151000` 立刻转红并复现 `E0207/E0207-P24` 假阳性类型缺陷（`健全性缺陷 0（内存）/ 1（类型）`）。
- **需留意事项补充**：新登记并随本返工修复台账 **`D270`**（`fuzz.ts` 种子池 `1969 → 1960`，9 个含异茎纯 `.jni` 兄弟模块的同包目录退出 fuzz 覆盖；长期内存多模块包装载未排期）。
