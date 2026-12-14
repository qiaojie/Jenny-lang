# T-20261203-controlflow-consume-fixes 独立验收报告（首轮）

- **任务**：根治 `D359`～`D362`（及连带 `D363`）控制流消费与 `gen.ts` 4 条 🔴 Major；交接单 [`T-20261203-controlflow-consume-fixes.md`](../handoff/T-20261203-controlflow-consume-fixes.md)，任务日志 [`T-20261203-controlflow-consume-fixes.md`](../log/tasks/T-20261203-controlflow-consume-fixes.md)
- **验收线**：`claude-acceptance`，2026-12-04（编排批次 `B-20261203-wave3-red-major-cleanup` 第 2 单）
- **验收对象**：`70879a24`（实现提交 `054f8a1f`，对齐合并 `2d132838`；merge-base `7509b578`，相对改动 51 个文件）
- **基线副本**：`/tmp/jenny_orch_export_CZcuFa`（merge-base 只读导出）
- **用户裁定**：`Q1 = A`（catch 成功边与后缀 `?` 在栈 `dyn` 擦除位就地借用宿主，`core/03 §3.1` 第 2 条同批补措辞）
- **结论**：**退回返工**（1 项本单引入的泛型误拒，局部修复；无健全性缺陷）

---

## 1. 门禁实测（主控事实块，编排模式直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 46/46（42 项复用 PREFLIGHT `2d132838` 实测，`E16x` 本次实跑：3024 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 72（+3）`、`F 27`、`T 9`、`R 272（-1）`、`W 125`、`K 41`、`G 11`（与实施日志一致） |
| `impact_scan` | 可比 7800 个文件，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `675988007`：健全性缺陷 0/0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |

**实施方数字核对（铁律 7）**：验收副本 `spec_corpus --only=E0211,E0207,E0205` 实测 278/278（= 140 + 121 + 17，与日志一致）；撤回变异 M1a、M3b、M5 的红格数与日志所报一致（135/140、117/121、11/17，见 §3）；`patch_census` 与 `impact_scan` 与日志所报吻合；`regress` 各项与事实块一致。实施方的 fuzz 种子 `675988006` 已登记在批次种子表。

## 2. 修法性质独立判定

| 台账 | 修法 | 判定 | 规则唯一定义处 |
| :--- | :--- | :--- | :--- |
| `D359` | 检查器 `unwrap` 直接位置解包走 `copyPlace`（`deref`/`index` 投影对路径透明）；`gen.ts` `PropagateExpr` 位置返回 `rt.unwrapLoc`、`retValue` 对 `return o?` 走 `rt.retBinding` 移交；`jrt` 增 `unwrapLoc`、`propagate` 对位置实参复制错误值、`lwrite` 补 `ResV` 槽覆写 | **根本**（单一原语，无平行表），**但有 1 处泛型漏路径**（§5） | `ownership_checker.ts` `checkExpr` `case "unwrap"` + `checkReturnConsume`；`gen.ts` `gpPlain` / `retValue` |
| `D360` | `block(b, null)` 与 `loopBodyStmts` 的丢弃块尾统一走 `exprStmt` | **根本** | `gen.ts` `exprStmt` |
| `D361` | `BcStmt.expr.produced` / `BcStmt.bind.outlivesStmt` 由 `build.ts` 唯一产生点打标；`checkStmtBody` 按 `"value"` 校验宿主；`checkBind` 对跨语句借用 / 视图绑定来自 `Temp_stmt` 报 `E0207` | **根本**（IR 字段由唯一产生点标注，非按语法形状特判） | `borrow_cfg/build.ts` `patternBindStmts` / `GuardStmt`；`ownership_checker.ts` `checkBind` |
| `D362` | `CatchExpr` 在栈 `dyn` 擦除位且被检式为位置时 `rt.unwrapLoc` 就地借用；错误绑定改 `rt.copy`；表达式臂统一 `armTail` | **根本**（按 `Q1 = A` 落实，规范措辞已同步） | `gen.ts` `gpPlain` `case "CatchExpr"`；`core/03 §3.1` 第 2 条 |
| `D363` | `checkStoredHeapFnDeref` 沿控制流壳产值叶子检查 `*p`（`p: heap fn`） | **根本**（连带修复，符合 SOP §4.3 四项门槛） | `ownership_checker.ts` `consumeInitBody` |

无新增 `TEMP(` 标记，无模块级可变状态（`E37` 一致）。台账 `D359`～`D363` 只改了总览表“状态 / 排期”短状态，并在详情卡片状态轨迹末尾追加，`D373`～`D375` 按新增总览行 + 详情卡片登记，符合只追加规则。`ownership_tests.ts` #19～#22 运行夹具均先做 `checkSrcDiags` 零诊断校验（SOP §5 第 5 条）。

## 3. 撤回变异（验收副本 `/tmp` 临时目录，每刀只动一处，测完删除）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| MA（`D359` 检查器） | `case "unwrap"` 的 `copyPlace` 分支条件改为恒假 | `spec_corpus --only=E0211` **135/140**；留出 H03 由 9 错降为 7 错（`n8`/`n9` 漏报） |
| MB（`D359` `return o?`） | `retValue` 的 `PropagateExpr` 移交分支改为恒假 | `E0211` **139/140**（`P27` 运行失败）；H02 run `[UAF]` |
| MF（`D359` 位置解包） | 删 `PropagateExpr` 的 `rt.unwrapLoc` 位置返回 | `E0211` **138/140**；H01 run `[READ_MOVED] 字段 Res.p 已移出` |
| MC（`D360`） | 丢弃块尾改回 `rt.discard(gp(b.tail))` | H06 run `[READ_MOVED] 槽 r1 已移交` |
| MD（`D361` `E0207`） | `checkBind` 的 `outlivesStmt` 检查改为恒假 | `spec_corpus --only=E0207` **117/121**；H07 只剩 4 个 `E0211` |
| MH（`D361` 壳宿主） | `checkStmtBody` 的 `produced` 分支改为恒假 | `E0211` **138/140**；H07 的 `a7`/`a8` 4 个 `E0211` 消失 |
| ME（`D362`） | `inPlaceDyn` 恒假 | `E0207` **120/121**（`P39`）；H05 run `[UAF] 位置 <临时>` |
| MG（`D363`） | 删 `consumeInitBody` 里的 `checkStoredHeapFnDeref` 调用 | `spec_corpus --only=E0205` **11/17**；H09 6 个 `E0205` 全部消失 |

8 刀全部翻红，新增用例确实锁住了各修复分支。

## 4. 五维留出探针（[`2026-12-03_controlflow_consume_fixes_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md)）

新树 = 验收 worktree；基线 = merge-base 副本（运行加 `--unchecked`）。

| 编号 | 维度 | 内容 | 新树 | 基线 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | 1 | `r?.n` / `r?.m()` / `peek_box(r?.p)` 嵌在 `if` / `match` / `??` 内、同一 `r` 多次投影、失败路径（含 `String` 错误载荷）、`r?.bump()`、只读形参 `(o?).n` 跨调用复用 | 0 诊断，run 通过（断言 9 个计算值） | `[UAF]` | ✅ |
| H02 | 1 | `return o?` 在 `if` 早返 / `if` 臂 / `match` 臂 / `own` 形参 / `null` 与失败路径 | 0 诊断，run 通过 | `[UAF]` | ✅ |
| **H02b** | 1（泛型） | `fn f<T>(own o: T?) -> T? { return o? }` 与 `return if c { o? } else { null }`，对照 `return o` | **`E0211` ×2**（`return o` 不报） | 0 诊断，run `[DOUBLE_DROP]` | ❌ **误拒，退回项** |
| H03 | 1 | `?` 消费位反例：只读 / `mut` 形参 `return o?`、泛型值位、值位 `if` 臂、`(own o)?` 后再用、`(o?).consume()`、`r?.consume()` 后 `r?.n`、`val (a, b) = o?`、`match o?` | 9 错（`n8`/`n9` 是新增的 `E0211`） | 7 错 | ✅ |
| H04 | 1 | 栈 `dyn` 就地借用后改写 `o` / `own r` / `own r2` → `E0202`；临时宿主 `mkr() catch _ { r2 }` → `E0207` | 4 错 | 4 错（相同） | ✅ 来源追踪未放松 |
| H05 | 1 | `catch e { r2 }` 块臂（成功 / 失败）、外包 `if` 壳、实参擦除 `show(r catch ...)`、`show(o?)` 两次、`String` 错误 binder、`val d: dyn Show = r?` | 0 诊断，run 通过 | `[UAF]` | ✅ |
| H06 | 1 | 无分号丢弃块尾：`while` 体尾三层嵌套、`for` 体尾 `match` 臂内嵌 `if`、`void` 函数体尾、三层嵌套 `if` | 0 诊断，run 通过 | `[READ_MOVED]` | ✅ |
| H07 | 1/5 | `impl` 方法体 / 闭包体 / struct 模式 / 元组字面量 / 嵌套元组的临时宿主借用解构，方法内 `guard mk_opt() is some(a)`，壳宿主缺 `own` | 8 个 `E0207` + 4 个 `E0211` | 0 诊断 | ✅ |
| H08 | 1 | `val (own a, b) = mk_pair()`、具名宿主解构、`if is` / `match` 语句内临时借用、全平凡值临时解构、字面量 `str` 分量、`guard ... some(own a)`、`own` 壳宿主 | 0 诊断，run 通过 | 0 诊断，run 通过 | ✅ 无误伤 |
| H09 | 1/5 | `D363`：方法体、`if` 套 `match`、赋值、`catch` 恢复臂、闭包体、括号包裹 → `E0205`；实参位放行 | 6 个 `E0205`，实参位 0 | 0 诊断 | ✅ |
| H10 | 1 | `sink(own r?)`、`val x = own r?`（成功 / 失败）、`bx(mut r?)`、`bx(mut o?)` | 0 诊断，run 通过 | `[DOUBLE_DROP]` | ✅ |
| H11 | 1 | `(own r)?` 失败路径 `String` 载荷、`while r?.n < 4 { r?.bump() }`；`match o?` / `for x in rv?` | `entry` 部分 unchecked run 通过；后两者 `E0211` ×2 | 0 诊断，`[DOUBLE_DROP]` | ✅（后两者按 `core/01 §6` 第 4 条消费口径拒绝，见 §6） |
| H21～H25 | 2/3 | `pkg/case.jn`：导入 `mk_pair`、限定 `lib.a.mk_pair()`、限定 `guard lib.a.mk_opt()`、`type R` 别名 `peek(o?)`、限定类型 `lib.a.peek(o?)` | `E0207` ×3 + `E0211` ×2 | 0 诊断 | ✅ |
| H26 | 2/3 | `pkg/case_pos.jn`：限定 / 别名类型的 `r?.n`、`r?.get()`、`dyn lib.a.Show` 与导入的 `dyn Show` 的 catch 就地借用、`return o?`、`val (own a, b) = lib.a.mk_pair()` | 0 诊断，run 通过 | `[DOUBLE_DROP]` | ✅ |
| H27 | 5 | `pair/`：蓝图只读形参实现 `return o?` → `E0211`；`own` 形参 → 0；`impl` 方法内 `peek(o?)` → `E0211`；`val (a, b) = mk_pair()` → `E0207` | 3 错 | 1 错（只有只读形参） | ✅ |
| H30 | 4 | 同名异源成对同构：方法 `r.mk_pair()` 与自由函数 `mk_pair()` 解构（都 `E0207`）；形参 `p` 与字段 `p` 同名的 `dyn` 擦除 vs 改名 `q`（都 0 诊断、run 取值一致）；局部 `n` 与字段同名 vs 改名（都 `E0211`） | 成对结论一致 | — | ✅ |

另：本单第 0 步核对表中两个冷门节点（`?.` 可选链末段 `UniqueMove` → `D374`；`while is` 临时宿主 → `D373`）已由实施方领号登记、保持开放，本轮不重复登记。

## 5. 退回项（必改清单）

**R1（`D359` 泛型漏路径，本单引入的误拒，非健全性缺陷）**：在泛型函数里，`own` 形参或拥有局部 `o: T?` 的 `return o?`、`return if c { o? } else { null }`（同理 `T ! E` 局部的 `return r?`）新报 `E0211`“不能隐式复制 o”。而同一函数的 `return o`、`return if c { a } else { b }` 不报，具体类型的 `return o?`（`E0211-P27` `good_ret_owned`、H02）也不报。

- **证据**：留出探针 `local/h02b_ret_prop_generic.jn`：新树 `5:45`、`6:65` 两处 `E0211`；新树 `--unchecked` 运行通过（后端 `retValue` 的移交路径在泛型下是对的）；基线 0 诊断但运行 `[DOUBLE_DROP]`。
- **根因**：`checkReturnConsume` 在返回类型 `isViewTy` 为真时（无约束泛型 `T?` 会走到这里）直接 `checkExpr(value)`；本单把 `case "unwrap"` 改成对具名位置走 `copyPlace`，于是泛型返回位的 `o?` 落进复制判定。`checkReturnArmTail` 的臂尾同样受影响。
- **为什么不能放行**：交接单 §0 第 1 条要求 `return o?`“与 `return r` 对齐（拥有绑定移交置 Moved……非拥有绑定报 `E0211`）”，验收核查要点也点名“泛型无约束 `T`”。泛型下拥有绑定的 `return o?` 被拒，等于这条标准没有在泛型路径上落实；放行就是悄悄缩小已确认范围（铁律 8）。
- **修法方向（局部）**：在 `checkReturnConsume` / 返回臂尾的视图分支之前，或在该分支内，对“`unwrap` 的内层是整绑定路径”的情形按 `return o` 同一套逻辑处理：拥有的 `unique` / `shared` 绑定 `markMoved`，非拥有绑定报 `E0211`，并保留 `noteExitEdge`（`D133` 失败边）。不要在 `case "unwrap"` 里按语法形状再开特判。
- **补测**：把 H02b 的两种写法（泛型 `own o: T?` 的 `return o?` 与 `return if c { o? } else { null }`，再加一个泛型拥有局部 `r: T ! E` 的 `return r?`）补成 `spec_corpus` 正例；同时补泛型只读形参 `fn f<T>(o: T?) -> T? { return o? }` 仍报 `E0211` 的反例。返工后 H02b 应为 0 诊断、run 0 违例。

## 6. 需留意事项（告知）

1. **新增拒绝口径**：具名 `UniqueMove` 宿主的 `match o? { ... }`、`for x in rv? { ... }`、`val (a, b) = o?`、`o?;` 现在都按 `core/01 §6` 第 4 条“`expr?` 对 `UniqueMove` 载荷是消费”报 `E0211`（基线 0 诊断但运行 `[DOUBLE_DROP]`），要写 `(own o)?`。这与规范字面一致、全仓 `impact_scan` 0 预测外变化，但用户写法会变严，可在 `jenny-coding` Skill 刷新时补一句。
2. **规范措辞同步**：`core/03 §3.1` 第 2 条已按 `Q1 = A` 补入 `catch` 与后缀 `?`（擦除位就地借用、普通值 / 实参位仍按消费），与 `gen.ts` 行为一致。
3. **第 0 步新登记的 `D373`～`D375`**（`while is` 临时宿主提前释放、`T?` 可选链浅复制 / 泄漏、`heap fn[own x = r]` 浅复制）仍开放，属本单范围外，待后续排期；`E0207-P38` 中 `while mk_opt() is some(c)` 因 `D373` 包在 `if false` 内只做静态验证。
4. 本轮未发现范围外的新基线缺陷，未新增台账条目；`metrics.soundness_defects = 0`。
5. 台账 `D359`～`D363` 本轮**不追加“已验收”**（结论为退回），返工复核通过后再收尾。

## 7. 流程摩擦

无。

## 8. 结论

- **结论：退回返工**。`D360`、`D361`、`D362`、`D363` 的修复与测试合格，`D359` 在具体类型下合格；只差 §5 R1 的泛型返回路径（局部修复 + 补用例）。返工判断：`kind = local_fix`，首轮返工，非同根因复发，`auto_rework_ok = true`。
