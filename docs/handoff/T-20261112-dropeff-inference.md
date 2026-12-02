# T-20261112-dropeff-inference：析构钩子效果 `DropEff` 计入效果推导

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** 新分支 `DropEff`，从**合流后的 `develop`** 拉出（`S2.2-0` 已把 `core/04` §5.4 与 `next/10` 的 `drops(T)` 标记落进规范，合流后 `develop` 才有）
- **必读：** `core/04` §5.4（`DropEff` 全规则与落地状态说明）、§5.1、§7；`next/10` 的 `drops(T)` / `drops(—)` 标记；`S2.2-0` 任务日志“没做 / 交接”第 1 条（`docs/log/tasks/T-20261111-s2-2-0-p20-spec-landing.md`）；[实施 SOP](../rules/implementation_sop.md) §4.2
- **结构设计卡：** **要交**（SOP §4.2 第 2 种触发：效果推导要用到 `borrow_cfg` 的 σ `Moved` 状态，等于把两套分析接起来；先交设计卡、验收线评审通过后再编码）

## 背景
用户 2026-11-12 裁定把 `DropEff` 推导器从 `S2.2-0` 拆出单独做。规范已落：析构点（作用域出口、覆写旧值、`drop`、容器的 `drops(T)` 方法）要把被析构类型的 `drop` 钩子效果计入函数的推导效果集；编译器现在不计，`E0204`（效果越界）会漏报。难点是“每条出口边上某个绑定是否已 `Moved`”需要流敏感信息，现有 `effect_inferencer.ts` 只有按名字的语法级类型环境。

## 要做什么
1. **设计卡**（先交、先评审）：基准 `HEAD`；现状断言附 `文件:行号` 与实测（举一个今天漏报 `E0204` 的程序）；σ 信息从哪里来（建议复用 `borrow_cfg` 的 `Moved`，不另写一套）；对照 `compiler_architecture_guide.md` §1 逐阶段核对消费方；失败关闭防线清单（拿不到 σ 的出口边按“可能未移走”保守计入，还是报能力缺口，写清楚并给理由）。
2. **实现**（设计卡通过后）：`effect_inferencer.ts` 计入析构点；`.jnsum` 的 `dropCalls`；跨模块摘要同口径。
3. **用例**：作用域出口、分支一边 `own` 移走另一边没有、覆写、`drop`、`Vec<T>.clear()` 一类 `drops(T)` 方法、泛型 `T` 的析构（按约束保守）、跨模块；每类正反例。

## 不做什么
- 不改 `core/04` §5.4 的规则；规则覆盖不到的情形登记后问用户。
- 不碰句柄门禁与 `S2.2-1`～`S2.2-3` 的内容。

## 完成标准
- 设计卡的防线清单逐号在日志里对 `文件:行号`；
- 每个根因至少一刀撤回变异，门禁变红；
- G4：导出副本上 `regress --full`、`--catalog`；新种子 `fuzz.ts --n 3000`；补丁指标（`T`、`W`、`F` 不增，增了逐项说明）；`skip_gate --census` 对照；
- 新增的 `E0204` 拒绝先测影响面（语料、`library/`、规范示例），成片出现先报用户。

## 完成后
1. 设计卡放 `docs/plan/dropeff_inference_design.md`，交验收线评审；评审通过后实现。
2. 补全任务日志 `docs/log/tasks/T-20261112-dropeff-inference.md`，在本文档末尾写“完成情况汇总”，提交带 `Agent:`、`Task:` 标记。状态只写到“自检通过，待独立验收”。

---

## 第 0 步核对（agy-acceptance，2026-12-02）

- **结论：** 待用户裁定（`NEED_HUMAN`：设计卡含 2 项待裁定项 Q1 / Q2）；架构主方向通过。**用户拍板 Q1 / Q2 后，实施方按核对报告补齐 `R1`～`R6` 升版设计卡 v2 即可直接进入编码（G2 → G3 → G4），无需再折返停单复审第 0 步。**
- **核对报告：** [`docs/tests/2026-12-02_dropeff_inference_step0_check.md`](../tests/2026-12-02_dropeff_inference_step0_check.md)（基准 `cfec213f`，对象 `9204fc26`）
- **必改 6 项摘要（编码前并入设计卡 v2 并落实）：**
  1. **`R1`**：`sema/check.ts` 入参 `file` / `blueprints` 与 `loadPackage` 的 `pkg.entry` 系双重独立解析，`Block` 引用不同；收齐/补齐遍须面向 `pkg.modules` 全集（含 `pkg.entry` 的 `implFile` 与带默认体 `bpFile`），并用 `skipMark` / `skipRollback` 隔离非导入闭包模块的 `skip()` 防误炸 `E34`，G4 对比 `regress` / `E16` 耗时。
  2. **`R2`**：Gate 1b 对 `target.module.pkgId === "std"` 的钩子边须回退读取 `stdGrantsByPkg` / `depGrants.get("std")`（防 `std` 类型析构穿透 `[dependencies] std` 配额）；明确 Gate 2 析构边落点并保证钩子经内部辅助函数触及能力时仍识别为钩子析构引入。
  3. **`R3`**：`dropCalls` 实例化改用 `TypeExpr` 实参映射（优先读 `CallExpr.inst?.call`），不沿用剥离 `TypeRef` 且对元组/结果返回 `null` 的 `InferredType`；`dropEffOf` 入口展开类型别名（含泛型别名）、补齐 `SlotPut<T>` / `Range<T>` / `RangeInclusive<T>` 等内建 `Structural` 类型，并处理关联类型投影 `T.Assoc`。
  4. **`R4`**：抽唯一状态转移助手补齐 `checkReturn:2026` 无 `own` 整变量 `return r` 的 `mayLive = false`；覆写（计入点 3）补齐 `placeCall`（`w.get_mut()?.r = v`）、`borrow(mut)` / `gc` / `heap` 穿透与 `*deref`、元组分量及内建下标；`OptChainExpr` 左侧为 `TypeResult` 时补 `?` 失败边；`CatchExpr` 与 `ForStmt` 的 `bind` 补 `srcTy` 防成片触发 `FC-3` `"capability"`。
  5. **`R5`**：计入点 6 按 `e.src?.kind === "NewExpr"` 与 `coerce`（`ToHeapDyn` / `gc dyn` 的 `ToDyn`）识别（`alloc` 仅用于 `new heap` 记录构造），闭包岛出口跳过 `capBinds`；语句级临时值补齐 `OwnExpr`、`unwrap` / `coalesce`、`NewExpr` 操作数及 `CatchExpr` 的 `branch.cond` 透传认领。
  6. **`R6`**：明确 `for own x in own v` 存在提前退出循环边时剩余元素析构的计入口径并补用例；另将核对新发现的基线既有控制流壳臂尾 `UniqueMove` `[READ_MOVED]` 健全性缺陷与设计卡 §8 三项一并在编码提交时顺延领号登记入 `docs/ledger/compiler.md`。

---

## 完成情况汇总（claude-code，2026-12-02）

- **状态：** 自检通过，待独立验收。详见[任务日志](../log/tasks/T-20261112-dropeff-inference.md)。
- **用户裁定：** 用户回复“已验收”，实施方理解为 Q1 = A（栈闭包 `own` 捕获在构造点计入，`core/04` §5.4 第 6 行同批补述）、Q2 = A（尾逗号 `E0105` 提示另开小单），请验收线复核这一理解。
- **提交：** `e4fc3613`（编译器实现 + 单测 + 首批语料 + 规范 / 台账）、`1cdd1621`（补齐矩阵 14 条）、`9e9a30fd`（回退变异补强）及本次 `docs(tasks)`；未推送。
- **完成标准逐项：**
  1. 防线 FC-1～FC-17 逐号对到 `文件:行号`（日志“防线清单”表）。
  2. 撤回变异 24 刀（M1～M21 含子刀），全部变红；首轮存活 4 刀（汇合 `some`、`drops`、带初值捕获、身份戳回滚）已补见证语料 / 单测后复验变红。
  3. G4：导出副本 `regress --full` 44/44（耗时 184.0 秒 vs 基准 185.4 秒）、`--catalog` 309/309；`fuzz.ts --n 3000 --seed 1202133` 缺陷 0 / 0；补丁指标只有 S +1（设计卡已预测的 `??` 透传别名），T / W / F 不增；`skip_gate --census` 前后一致。
  4. 影响面：基准 `cfec213f` vs 实现提交 6878 个可比文件零变化（两档）；新增 `E0204` 只出现在本单 49 条新语料上。
- **偏离设计卡：** 入口模块 σ 改按位置键对上（`check_file` 另解析语法树所致）、补齐遍加身份戳回滚、配对另一侧延后到以其为入口的检查——均记入设计卡 §10.10，请验收线复核。
- **交接：** 台账新登记 5 项已领号 `D342`～`D346`（用户 2026-12-02 同意领号）；`D342` 分支臂尾 `READ_MOVED` 是 🔴 基线健全性缺陷，用户定另行排期单开小单（已记入待办总表 §1）；尾逗号提示另开小单。
