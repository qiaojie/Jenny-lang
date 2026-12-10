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
1. 设计卡放 `docs/plan/archive/dropeff_inference_design.md`，交验收线评审；评审通过后实现。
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

---

## 验收结论（agy-acceptance，2026-12-02）

- **结论：** 退回返工
- **验收报告：** [`docs/tests/2026-12-02_dropeff_inference_acceptance.md`](../tests/2026-12-02_dropeff_inference_acceptance.md)（基准 `cfec213f`，验收对象 `008803fc`，独立 Fuzz 种子 `20280031`）
- **门禁与裁定复核：** `preflight`、`regress --catalog`（309/309）、`regress --full --with-cli`（44/44，`E16x` 2844×6 差异 0）、`impact_scan`（两档 6878 可比零变化）、`skip_gate --census`（四类零新增）、`fuzz --seed 20280031`（缺陷 0/0）及用户裁定 `Q1-A` / `Q2-A` 对齐均通过。
- **阻断性返工 5 项（均按根因修，禁逐语法形状打补丁，复现探针见验收报告 §3～§5）：**
  1. **`B1`（Major 健全性漏报——未被移交位认领的 `own` 与无 `own` 子绑定的消费解构漏记析构点）**：裸语句 `own r`、只读投影 `(own r).fd`、以及不含 `own` 子绑定的消费解构 `val _: Res = own r` / `val (x, _) = own t` / `val Box1 { v: _ } = own b` / `if (own p) is Pair.Two(n, _)` / `match own p` 均将源绑定置 `mayLive = false` 却未记 `DropFact`（`allow_effects = []` 下 `jenny check` 零诊断，`jenny run` 实跑触发 `Res.drop` 输出 `drop`）。须统一保证每次 `own` 移出要么由移交接收位认领，要么未认领整值及 `keep = []` 消费剩余计入析构点。
  2. **`B2`（Major 健全性漏报 + 非入口误报——维 2 与维 3 泛型调用/函数值管道分叉）**：① `recordOpOrMethodOnRecv` 未读算符节点已有的 `inst.call` 登记 `genericCalls`，致 `==` / `+` / `-` / `[]` / `[]=` 等泛型 `@operator` 的 `dropCalls` 全漏（`a.eq(b)` 报 `E0204` 而 `a == b`、`s[0] = own r` 零诊断）；② 值位 `FieldExpr` 的 `mod.fn`（`val cb: fn(own lib.Res) -> void = lib.hold`）漏登 `genericCalls`（裸名 `hold` 报而 `lib.hold` 零诊断）；③ `CallExpr` 未识别 `mod.Type.fn(...)`（`lib.Holder.eat(123)`）且兜底分支漏传 `x.inst?.call`，在非入口子模块触发 FC-5 全钩子误报 `E0204`。
  3. **`B3`（Major 跨包职责倒置 + `E0506` 漏报——Trait 默认方法体内 `Self` 析构污染上游包）**：`selfTypesOf` 将全包图所有 `impl` 目标的钩子直接挂到上游 `TraitDecl` 默认方法节点上，导致上游零依赖纯包 `tr`（`allow_effects = []`）定义 `fn consume(own self) -> void {}`、下游包写 `impl Sink for WrapRes {}` 时，不在下游 `impl` 报 `E0506`，反而在上游 `tr/pkg.jni` 错报 `E0204`。`Trait` 默认方法体的 `Self`（及 `Self.Assoc`）须按参数化 `dropCalls` 建模并在调用点与未覆写 `impl` 的 `E0506` 处实例化。
  4. **`B4`（Major 规范符合度——`core/04` §5.4 跨包门禁 1b 提供包取错）**：直接依赖 `mid` 自身定义公开复合类型 `pub struct OuterWrap { inner: lib.Res }`（非门面重导出），`app` 对 `mid` 依赖边授 `[]` 并析构 `mid.OuterWrap` 时，Gate 1b 查内层 `lib` 得 `undefined` 漏报 `E0204`。析构边须保留被析构类型的提供包身份，按“持有方 → 提供该类型的直接依赖边”核对配额。
  5. **`B5`（Major 撤回变异 5 刀存活）**：单点撤回 `W1`（`T ! E` 上 `?.` 失败出口边）、`W2`（`placeCall` `get_mut()?.f = v` 覆写）、`W3`（`CatchExpr` `valueFromCond` 临时值转发）、`W4`（Gate 1b 析构边 `stdGrant` 回退）、`W5`（`*g = v` 写穿覆写）在 `dropeff_tests` + 2844 条语料下全部存活；须逐分支补齐证人用例并在导出副本确认撤回变红（返工新 Fuzz 种子请从 `docs/tests/fuzz_seeds.json` 的 `next_seed` 领号）。

---

## 完成情况汇总（返工）

（claude-code，2026-12-02）

- **状态：** 返工自检通过，待独立验收。详见[任务日志](../log/tasks/T-20261112-dropeff-inference.md)“返工”一节、[设计卡](../plan/archive/dropeff_inference_design.md) §10.11。
- **提交：**
  - `c9b3250f`：B1～B4 修复；
  - `bcc1266f`：语料与单测；
  - `064c37f0`：`mod.Type.f` 声明身份键与重导出、删去 W1 不可达分支；
  - `c213640d`：补见证 P34 与 D133-10；
  - `0155e23a`：P34 标注；
  - 本次 `docs` 提交。
  - 未推送。
- **B1～B5 逐项（全部为根本解决）：**
  1. **`B1`**：`own <位置>` 移出后登记为语句级临时值，移交位沿 `own` 链认领，未认领的在语句出口计入。裸 `own r`、投影、无 `own` 子绑定的解构、`if (own p) is`、`match own p` 都走同一条规则（`E0204-N44`～`N50`，近邻正例 `P26`）。
  2. **`B2`**：
     - 用户算符的调用点由 decl_check 写 `Inst.opCall`。算符没有 `inst.call`，验收报告的前提与代码不符；另设字段，是为了不影响后端的 `inst.call` 读者。
     - 值位 `mod.fn`、`mod.Type.f`、兜底分支都走 `recordGenericCall`（`N51`～`N57`；`P27`、`P28`、`P32`～`P34`）。
     - 返工中自查发现 `mod.Type.f` 首版的键不对、从未命中，已修（`P33`）。
  3. **`B3`**：trait 默认体的 `Self` 析构记 `dropCalls` 参数，调用点按接收者实例化。继承默认方法的 impl 按 `Self = forType` 核对 trait 声明包授予，超出报 `E0506`（`E0506-N2`、`P2`；`E0204-N58`、`N59`；单测 D133-8）。
  4. **`B4`**：析构边带类型提供路径，Gate 1b 逐个直接依赖边核对（`N60`、`P29`）。`std` 回退抽成 `dropEdgeGrant`，由单测 D133-9 见证。std 目前没有带钩子的类型，所以没有端到端语料。
  5. **`B5`**：
     - W1 的分支经查不可达：D96 在定型时已把 `T ! E` 上的 `?.` 改写成 `?` + 字段。已删去，由 unwrap 出口记，撤回它时 `N61` 变红。
     - W2～W5 与 B1～B4 新分支共 18 刀，在导出副本上全部变红。
- **告知项已处理：**
  - 日志 FC-10 改为 `:1302`，FC-15 措辞改为“退回整个基类型、保守多计”；
  - fuzz 种子 `20280032` 已按 `next_seed` 领取并登记。
- **G4（导出副本）：**
  - `regress --full` 44/44（`0155e23a`）；
  - `--catalog` 309/309；
  - fuzz 缺陷 0 / 0、审计 0；
  - `patch_census` 与首轮相同（只有已登记的 S +1）；
  - `skip_gate --census` 被接受单元四类不变；
  - `impact_scan` 两档 6878 个可比文件零变化。

---

## 复核结论（agy-acceptance，2026-12-02）

- **结论：** 已验收
- **复验报告：** [`docs/tests/2026-12-02_dropeff_inference_acceptance_rework.md`](../tests/2026-12-02_dropeff_inference_acceptance_rework.md)（基准 `cfec213f`，复验对象 `f4e2daa8`，独立 Fuzz 种子 `20280033`）
- **核验摘要：**
  1. 导出副本确定性门禁全绿：`preflight` 通过，`patch_census` 返工零新增指标（总计仅首轮已登记的 `S=+1`），`regress --catalog` 309/309，`regress --full --with-cli` 44/44 全过（`E16` 2875 条、`E16x` 2875×6 含逐条 CLI 进程差异 0），`impact_scan` 默认与 `--allow-vnext` 两档 6878 可比文件零变化，`skip_gate --census` 被接受单元四类零新增，`fuzz --n 3000 --seed 20280033 --show 0` 内存/类型健全性缺陷 `0 / 0`、审计缺陷 `0`。
  2. 首轮退回的 `B1`～`B5` 经代码逐行审计、28 项五维留出探针（含 12 项二阶对抗探针）与 9 刀独立撤回变异全部验证闭合；全部修法独立判定为**根本解决**。
  3. 已同步回写 `docs/ledger/compiler.md` 中 `D133` 的“已验收”状态与 `docs/tests/fuzz_seeds.json` 种子 `20280033`（范围外基线既有问题与合流文档合并点见复验报告“需留意事项”）。
