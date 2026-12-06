# T-20261128-d301-tree-only-type-position：`D301` 收口——句柄载荷与 `gc` 对象的 `TreeOnly` 按类型位置统一报 `E0335`，`ThreadLocal<T>` 具体类型位置补报 `E0713`

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-d301-tree-only-type-position`，一单。前置 `S2.4-1`、`S2.4-2` 均已合入 `develop`（裁定单 §6 要求排在 `S2.4-1` 之后；`S2.4-2` 同改 `verify/gc`，也已合入）。可与 `S2.5`（批次 `B-20261128-s2-5-gc-ka-kb-guards`）并行：本单改 `verify/decl_check`、规范与静态语料，`S2.5` 改 `compiler/runtime/`、`backend/js/`、`tests/runtime/`；两边都会改回测清单与台账，后合入的一方解冲突。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-d301-tree-only-type-position`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 不适用（在既有谓词入口上补检查点，不新增模块）。
- **规范变更级别：** B 级（规范与编译器不一致，用户已裁定），按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步：规范措辞、编译器、语料同批切换。
- **落地的提案：** 无（落地 [`D301` 裁定单](../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)）。

## 开跑前待用户确认

- [x] **`gc(weak) T` 是否同判**：裁定 A 的原文是“`handle T` / `handle(own) T` / `gc T`（及其可空形态）”，没有点名 `gc(weak) T`。起草实测 `fn f(x: gc(weak) G)`（`G` 含 `borrow S`）现在零诊断。推荐 **A**：同判 `E0335`——弱引用只能由 `gc G` 派生，而 `gc G` 本身造不出来，放行只会留下一个永远是 `null` 的类型，与裁定理由第 2 条同理。备选 **B**：不判，维持现状，只在“需留意事项”记一笔。

确认后把该项勾成 `[x]`（或写明改选），结论写进“用户已定”。

## 用户已定

- **`gc(weak) T` 同判**（用户 2026-11-28，开跑前确认项选 **A**）：`gc(weak) T` 的 `T` 满足 `TreeOnly` 时与 `gc T` 同样按类型位置报 `E0335`；起草实测表 `fn f(x: gc(weak) G)` 一行“本单之后”即为 `E0335`，next/05 §5.3 括注写成“`gc` 对象类型（`gc T` / `gc(weak) T` 的 `T`，含 `new gc T`）”。
- **`D301` ① 选 A**（用户 2026-11-28，[裁定单](../plan/archive/2026-11-28_d301_tree_only_host_ruling.md) §6）：`handle T` / `handle(own) T` / `gc T`（及其可空形态）作为类型出现在**任何位置**——字段、形参、返回、局部、类型实参、别名展开——时，`T` 满足 `TreeOnly` 即报 `E0335`；`new` 构造点照报；具体类型与泛型实例化同一口径。
- **`D301` ② 按编译器缺口修**：`ThreadLocal<T>` 具体类型位置 `DomainBound(T)` 补报 `E0713`，不改规范（next/02 §7.2 原文已是对类型 `ThreadLocal<T>` 本身的约束）。
- **落地范围**（裁定单 §6）：`handle` + `gc` 具体类型位置统一、`ThreadLocal` 补报、next/05 §5.3 括注与 next/08 `E0335` 改写、夹具 `E0106-N63`、`E0227-N35`～`N37` 改写，全仓影响以 `impact_scan` 实测为准。

## 起草实测（`develop` @ `c784e17c`，`G` 为 `struct G { g: borrow S }`）

| 写法 | 现在 | 本单之后 |
| :-- | :-- | :-- |
| `struct H2 { h: handle(own) G }` | 零诊断 | `E0335` |
| `fn f(x: handle G)` | 零诊断 | `E0335` |
| `fn f() -> handle(own)? G` | 零诊断 | `E0335` |
| `struct C2 { c: gc? G }` | 零诊断 | `E0335` |
| `fn f(x: gc G)` | 零诊断 | `E0335` |
| 局部 `val x: gc? G = null` | 零诊断 | `E0335` |
| 类型实参 `fn f(xs: Vec<gc G>)` | 零诊断 | `E0335` |
| 别名 `type AG = gc G` 后 `fn f(x: AG)` | 零诊断 | `E0335` |
| `fn f(x: gc(weak) G)` | 零诊断 | 按“开跑前待用户确认” |
| `struct H<T: Boxable> { h: handle(own) T }` 配 `H<G>` | `E0335`（报在实例化点） | 不变 |
| `struct H<T: Boxable> { h: gc T }` 配 `H<G>` | `E0335`（报在实例化点） | 不变 |
| `new gc G { … }` | `E0335`（构造点） | 不变 |
| `--allow-vnext` 下 `struct W { t: ThreadLocal<handle S> }` | 零诊断 | `E0713` |
| `--allow-vnext` 下 `struct W { t: ThreadLocal<gc S> }` | 零诊断 | `E0713` |
| `--allow-vnext` 下 `struct TL<T> { t: ThreadLocal<T> }` 配 `TL<handle S>` | `E0713` | 不变 |
| 对照：`handle(own) S` / `gc S` / `Vec<gc S>`（`S` 无 guard） | 零诊断 | 不变 |

## 要做什么

### 1. 编译器

1. **`E0335` 类型位置检查**：上表“本单之后”列为 `E0335` 的位置全部补报。实现走泛型实例化后复查已在用的谓词（`TreeOnly` 判定与 `decl_check/post_inst.ts` 同一来源），不另写一份 `TreeOnly` 判定；具体类型与实例化后的类型走同一个检查函数。
2. **报告位置与去重**：一处写出的类型只报一次。别名报在别名定义处还是使用处、嵌套（`Vec<gc G>` 里的 `gc G`）报在哪一层，第 0 步按现行 `post_inst` 的报法定下并写明；同一位置不得因 `new` 构造点与类型标注重复报两次以上（例如 `val x: gc G = new gc G { … }`，第 0 步写明报几条、各在哪）。
3. **`E0713`**：`ThreadLocal<T>` 作为类型出现在具体类型位置（字段、形参、返回、局部、别名、`static` 声明）时，`DomainBound(T)` 为真即报，与泛型实例化后同一判定。第 0 步先实测 `static` 声明位置现在是否已报。
4. 修法性质：根本解决（规则从“只在构造点”改为类型良构谓词统一入口），不应留临时措施。

### 2. 规范（只改措辞，按裁定）

1. next/05 §5.3“非树宿主”清单：
   - “句柄载荷（`new handle T` 的 `T`）”改为“句柄载荷（`handle T` / `handle(own) T` 的 `T`，含 `new handle T`）”；
   - “`gc` 对象类型（`new gc T` 的 `T`）”改为“`gc` 对象类型（`gc T` 的 `T`，含 `new gc T`；`gc(weak) T` 按“开跑前待用户确认”的结论）”；
   - 补一句：这两类宿主按类型位置判，字段、形参、返回、局部、类型实参、别名展开与构造点同一口径，具体类型与泛型实例化一致（`D301`，用户 2026-11-28）。
2. next/05 §5.3“实现归属”段按现状刷新（句柄载荷与 `gc` 对象类型都已实现，含本单的类型位置）。
3. next/08 `E0335` 行补“句柄载荷与 `gc` 对象按类型位置判（`D301`）”。
4. 改完跑四个 `*-check`，零漂移（`diag-sync` 若需要重生成，用工具生成，不手改生成物）。

### 3. 语料

1. 新增 `E0335` 反例覆盖上表 `handle` 与 `gc` 两族的每类位置（字段、形参、返回、局部、类型实参、别名），`E0713` 反例覆盖 `ThreadLocal<handle S>` / `ThreadLocal<gc S>` 具体字段；对照正例（载荷不含 guard）零诊断。
2. **改写受影响的既有夹具**：`E0106-N63`、`E0227-N35`～`N37`，以及 `impact_scan` 实测出的其他条目。改写原则：**保住原用例的静态检验目标**（如 `E0106-N63` 测的是“经只读 guard 投影后禁调 `mut self`”），换成不经 `handle` / `gc` 承载 guard 的写法继续测原规则；只有原场景已无法合法写出时，才把期望改为 `E0335`，并另补一条用例保住原目标。逐条写进任务日志。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261128-d301-tree-only-type-position.md` 交：

1. **触点清单**：检查入口放在哪（文件、函数），怎样与 `post_inst` 复用同一谓词；`ThreadLocal` 检查入口。
2. **报告位置口径**（§1 第 2 条）：别名、嵌套类型实参、`new` 与标注同时出现时各报几条、报在哪，附例子。
3. **位置矩阵实测**：`handle` / `handle(own)` / `gc` / `gc?` / `gc(weak)` × 字段 / 形参 / 返回 / 局部 / 类型实参 / 别名 / `static`，以及 `ThreadLocal` 的同组位置，现状与预期逐格列出。
4. **`impact-predict`**：全仓语料中会从零诊断变为 `E0335` / `E0713` 的条目逐条列出（含 `library/`、`benchmarks/` 是否受影响），以及每条的改写方案。
5. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- [`D301` 裁定单](../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)（全文）；台账 [`D301`](../ledger/compiler.md#d301)；
- next/05 §5.3（`TreeOnly` 谓词、擦除点、非树宿主、实现归属）；core/00 A12 受限宿主表；next/02 §7.2；next/08 `E0335`、`E0713` 两行；next/01 §4.1 K1 第 4 条（类型良构谓词）；
- [`T-20261127-s2-4-prep-cleanup`](./T-20261127-s2-4-prep-cleanup.md)（`post_inst` 实例化后复查、探针 `r12_struct_guard_handle.jn`）；[`S2.4-1` 交接单](./T-20261128-s2-4-1-gc-gate-static.md)与其勘误（`gc` 宿主与现行 `handle` 对齐）；
- [规范变更 SOP](../rules/spec_change_sop.md) §3；[实施 SOP](../rules/implementation_sop.md) §4.1、§4.3、§5。

## 不做什么

- 其他非树宿主（`shared` 载荷、`@tls static`、`LocalChannel`、完成信源对）的类型位置口径不在本单——它们或已按类型判，或还在门禁内；
- 擦除点（`heap dyn` / `gc dyn` / `heap fn` / `gc fn`）的 `E0335` 不动；
- 不改 `TreeOnly` / `DomainBound` 谓词本身的定义；不碰运行时。

## 需要停下来问（`NEED_HUMAN`）

- 某个位置是否算“类型位置”，裁定与规范读不出唯一答案；
- 既有夹具改写后无法保住原检验目标，又找不到替代写法；
- `impact_scan` 出现第 0 步预测之外的变化，或 `library/`、`benchmarks/` 有变化。

## 完成标准

1. `npm run typecheck` 0 错误；四个 `*-check` 通过且零漂移。
2. 起草实测表“本单之后”列全部达成（`gc(weak)` 按确认结论）；新增反例、对照正例全部通过；改写的既有夹具保住原检验目标。
3. 撤回变异（每刀只动一处，必须变红）：撤回具体类型位置的 `E0335` 检查（新增反例变红）；撤回 `ThreadLocal` 具体位置的 `E0713` 检查（新增反例变红）；把检查改成只认 `handle`、不认 `gc`（`gc` 组反例变红）。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E23` / `E24` 健全性缺陷 0）；`node tools/preflight.ts --task T-20261128-d301-tree-only-type-position --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
5. `impact_scan` 符合第 0 步预测，逐条说明；`patch_census` 增减逐项说明；修法性质逐项标注。
6. 台账：`D301` 按格式标“已修复，待独立验收”；新发现另登。回测清单相关行按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-d301-tree-only-type-position`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-d301-tree-only-type-position` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（别名报告位置）：同意。本文件内非泛型别名报在定义处，跨模块非泛型别名报在使用处，泛型别名报在实例化点，各报 1 条，与现行 E0327/E0304 以及 post_inst 的报法一致。补充要求：用 m06_xmod_alias 在多文件（项目/包）检查模式下实测一遍，在任务日志写明 a.jni 定义处与 main.jn 使用处各报几条；两边都报属跨文件的两处独立书写，可以接受，但必须记录实测条数。
- 答复确认项 2（同行去重与 static 列号迁移）：同意。walkTypes（checkErrorDeclsAndTypeTree）在 checkTopDecls 之前运行，check.ts/gc_typing.ts 的同行 hasDiagAt 去重时序成立；删掉 decl_rules.ts:763-773 后，static 声明里经本文件别名写的 ThreadLocal（type TL = ThreadLocal<handle S>; static X: TL）改报在别名定义处，请补 1 条语料锁住这个落点。
- 答复确认项 3（E0106-N63 改写）：同意改写为 borrow(mut) Holder 的写法，不必另补 E0335 用例（新增 fn f(x: handle G) 反例已覆盖）；在任务日志注明改写后守的是规范规则，原 ownership_checker 分支已转为防御分支。
- 补撤回变异（新增第 4、5 刀，每刀只动一处，必须变红）：刀 4 撤回 check.ts 构造点的 new handle E0335，刀 5 撤回 gc_typing.ts checkGcNewExpr 非闭包分支的 new gc E0335，各须有用例变红。为此在 compiler/tests/spec_corpus/E0335/ 新增“无标注 new”反例，val x = new handle G {…} 和 val x = new gc G {…} 各一条，函数签名里不写 handle/gc 类型，弥补 E0335-N1/N6/N16/N17/N19 被类型位置检查覆盖后失去的隔离；另对 post_inst 的 new_expr_gc_tree_only 做一刀撤回，确认 E0335-N13/N20 仍会变红，结果写进日志。
- checkThreadLocalDomainBound 判断“是否内建 ThreadLocal”时，优先用 resolver 写入的 TypeName.declKey（声明身份键）区分内建和用户同名声明，不要只按 idx.structs/onlyEnums/typeAliases 的裸名集合排除（对齐 compiler_architecture_guide.md 的 DeclKey 约定和 lessons.md 第 13 条）；如果现有 declKey 对内建 ThreadLocal 不可用，就沿用裸名排除，并在日志里说明原因；用户自定义 struct ThreadLocal<T> 的对照正例保留。
- E0713 新增语料的文件头须带 vnext 标记（--allow-vnext 下才放开 ThreadLocal 门禁），并补一条不加 --allow-vnext 时只报 E0109、不叠报 E0713 的对照，确认门禁内不发生级联。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行者 / 日期：** `agy-code`，2026-11-28
- **实施提交：** `971c8f19`（`[agy-code] feat(spec+compiler): D301 收口——handle/gc 载荷 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体位置补报 E0713；同步 next/05 与 next/08`）；日志/台账/回测清单/批次种子/本汇总见随后的 `docs(tasks)` 提交
- **主要产出（含第 0 步核对补充 #1–#5 与用户决策 Q1 选 A）：**
  1. **编译器单源收口（根本解决，零临时措施）**：在 `compiler/src/verify/decl_check/post_inst.ts` 提炼并导出单源函数 `checkRefCtorTreeOnlyHost`、`checkThreadLocalDomainBound`（按 `TypeName.declKey === undefined` 区分内建 `ThreadLocal` 与用户同名遮蔽）、`hasDiagAt`、`checkExpandedHostTree`，供 `bounds.ts:walkTypes` 与 `POST_INST_TYPE_RULES` 共用；覆盖 `handle`/`handle(own)`/`handle(own)?`/`gc`/`gc?`/`gc(weak)` 与 `ThreadLocal<T>` 全部具体类型位置、`impl Self`、跨模块非泛型别名与 `TypeArray.lenExpr`（`TypeQueryExpr`），并排除直接内层 `TypeNullable`（含 `(dyn P)?`，过 `E42`）；`check.ts` 与 `gc_typing.ts` 补同行去重；删去 `decl_rules.ts` 重复 `StaticDecl` `E0713` 分支；按用户决策 Q1 选 A 保持基线不按 `allowVnext` 抑制 `E0713`。
  2. **规范与真值源**：按裁定刷新 `next/05` §5.3 非树宿主清单与实现归属段、`next/08` `E0335` 判定列；`diag-sync` 幂等无写入，四个 `*-check` 零漂移。
  3. **语料与夹具**：新增 30 条独立单分支语料（`E0335-N21`～`N39`/`P3`、`E0713-N5`～`N12`/`P3`、`E0109-N17`），G2 跑红 23/23、实现后全绿；改写 `E0106-N63`、`E0227-N35`～`N37` 4 条既有夹具并完整保住原检验目标。
  4. **台账、清单与批次种子**：`docs/ledger/compiler.md` `D301` 标“已修复，待独立验收”；`regression_catalog.md` 同步 `E2` / `E16`；新建本批次 `docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/fuzz_seeds.json` 登记首号 `1094274000`（未改全局 `docs/tests/fuzz_seeds.json`）。
- **提交态验证实测（导出副本 `971c8f19`）：**
  - `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42 / 42 全部通过**（`E16` `2780` 条 `run 2758/2758`、`E19` `tsc 0 错误`、`E23`/`E24` 健全性缺陷 `0 / 0`、`E34` `capability 0`、`E36` 冲突 `0`、`E37` `15/15`、`E40` `0` 绕过、`E42` `predicate 120/120, matrix 198/198`；`--catalog` `309/309` 一致）；
  - 撤回变异 6 刀（含核对补充 #4 增补的构造点与 `new_expr_gc_tree_only`）：**6 / 6 全部变红**；起草实测表 **16 / 16** 全部达成；
  - 新种子 `fuzz --n 3000 --seed 1094274000 --show 0`：变异体 `2004`，执行 `206533` 步，不可达变多 `0`，健全性缺陷 **`0（内存）/ 0（类型）`**；
  - `impact_scan`（默认与 `--allow-vnext` 一致）：可比 `6534` 个，新增拒绝 `1`、新增接受 `0`、其他变化 `14`（100% 命中第 0 步 `impact-predict`，预测外 `0`；`library/` 与 `benchmarks/` 均 `0` 变化）；`patch_census` 全部 7 项指标 `0` 变化；`docs_audit` 失效链接 `0`；`preflight` 全部通过（退出码 `0`）。详见[任务日志](../log/tasks/T-20261128-d301-tree-only-type-position.md)。

---

## 人工决策记录（Q1：第 0 步核对补充第 6 条（未传 --allow-vnext 时不叠报 E0713）与基线行为及 run_tests.）

- **选择：** A（保持基线口径：不按 allowVnext 抑制 E0713，新增 E0713 语料全部带 vnext 标记（推荐））；动作：resume（→ IMPLEMENTING）
- **说明：** 不按 allowVnext 抑制 E0713
- **拍板人与时间：** human，2026-11-28 23:54:53 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/decisions/T-20261128-d301-tree-only-type-position_Q1.md`

## 验收结论

- **结论：** 已验收
- **验收方 / 日期：** `claude-acceptance`，2026-11-28；验收对象 `016cb9be`（实施 `971c8f19`）
- **报告：** [`2026-11-28_d301_tree_only_type_position_acceptance.md`](../tests/2026-11-28_d301_tree_only_type_position_acceptance.md)
- **要点：** 主控门禁 `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `1094274001` 健全性缺陷 0/0；五维留出探针（本地、成员导入、模块限定、同名异源、配对 `.jni/.jn`）全部符合期望；撤回变异 8 刀（交接单 3 刀、构造点 2 刀、新增 `declKey` 判别 / 跨模块别名补查 / 数组长度类型查询 3 刀）全部变红；两项修复独立判定为根本解决；用户决策 Q1 选 A 已落实。台账 `D301` 已追加“已验收（根本）”。
