# T-20261123-d236-temp-arg-view-origin：修复 D236——临时值作实参、被调方经签名契约返回视图时来源丢失

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排（批次 `B-20261122-s2-wave1`）。**2026-11-24 调整：** 原依赖的旧 1b（`T-20261123-s2-3-1b-arena-brand-rules`）因 P-35 已终止，用户确认本单改为只依赖 1a [`T-20261123-s2-3-1a-arena-gate-typing`](./T-20261123-s2-3-1a-arena-gate-typing.md)，排在新 1b [`T-20261124-s2-3-1b-brandless-cleanup`](./T-20261124-s2-3-1b-brandless-cleanup.md) 之前。原排期是用户 2026-11-23 定的“插在 `S2.3-1b` 与 `S2.3-2` 之间”。
- **分支和起点：** 编排器从最新 `origin/develop`（含 1a、1b 合入）自动创建 `orch/T-20261123-d236-temp-arg-view-origin`（2026-11-24 起，起点只含 1a，不含 1b）
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **规范变更级别：** 不改规范；按现行 core/03 §3.1 第 2 条、§3.4、§3.6、§3.7 修编译器
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。若根因要求改动来源递归的公共结构，或同一根因在 `FlowImpl` / `FlowContract` 两条路径各有一份实现需要合并，按实施 SOP §4.2 交设计卡

## 背景

台账 [`D236`](../ledger/compiler.md)（Major，健全性；`T-20261122-d72-d226-cleanup` 验收留出探针 `K01`）：`fn via_dyn(t: dyn Tr) -> str { return t.name() }`，调用方写 `val v: str = via_dyn(Holder { s: buf.as_str() })`，之后改写 `buf` 再读 `v`。`check` 零诊断，`run --unchecked` 报 UAF。

验收线 2026-11-23 在 `7739792a` 上复测（[探针与结果](../design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/README.md)），**范围比台账写的宽**：

- 调用结果、枚举字面量、括号、`if` 分支产出的临时值作实参，同样漏报；
- **不经 `dyn` 也漏**：被调方是 `fn via_gen<T: Tr>(t: T) -> str { return t.name() }`，实参没有 `ToDyn`，仍然零诊断、运行期 UAF；
- 不改 `buf` 时，规范要求的 `E0207`（`Origin(v) ∋ Temp_stmt`）也没报，包括实参是不含视图的结构体（`via_dyn(Own { n: 1 })`）；
- 对照组：同样的临时值换成具名局部，或被调方直接读字段返回（`via_val`），都能正确报码。

共同点：**实参是临时值，并且被调方返回的视图是在体内经 `dyn` 方法或类型形参约束调用得到的**。按 core/03 §3.6，这类内层调用用的是 `FlowContract`，不是 `FlowImpl`。根因未定位。验收线确认过 `placeRoots` 对非位置表达式返回 `temp`，问题不在这一步，可能出在 `FlowContract` 边并入被调方 `FlowImpl` 的环节，或调用点吸收后 `E0207` 的检查环节，以第 0 步实测为准。

## 必读

- [core/03](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) §2（`Origin` 演算与令牌）、§3.1 第 2 条（栈 `dyn` 来源公式与 7 类擦除入口）、§3.2、§3.3、§3.4（语句级临时）、§3.6（两层摘要与调用点选用）、§3.7（令牌映射与吸收）、§4 反例 1；next/01 中栈 `dyn` 来源的统一规则（P-25，第 292 行起）
- [D236 复测探针](../design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/README.md)（15 个探针，含 6 个对照组）；K01 原始探针 [`run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-22_d72_d226_cleanup_probes/run_probes.mjs)
- `compiler/src/verify/ownership_checker.ts`：`originOf` / `originOfCore`、`erasedOrigin`、调用点 `mapTok` / `apply`、`FlowImpl` 推导与 `FlowContract` 回退、`E0207` 的检查点
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5

## 用户已定

- 2026-11-22 决策单 `decisions/T-20261122-d72-d226-cleanup_Q1.md`：K01 是既有缺陷，另行登记排期（已登记 `D236`）。
- 2026-11-23：排在 `S2.3-1b` 与 `S2.3-2` 之间单独成单。
- 2026-11-23：复测扩出的路径（泛型约束被调方、各种临时值形态）**如果和 K01 是同一个根因，就放在本单一起解决**；根因不同的另行处理（见第 0 步第 2 项）。
- 没有新增语言裁定。规范对某种写法该报什么码不明确时，登记后停下问，不自行补规则。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261123-d236-temp-arg-view-origin.md` 交以下内容：

1. **复跑复测探针**：在起点提交上跑 `node docs/design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/run_probes.mjs`，记录结果。和 README 的现状列对不上时（例如 1a 合入后有变化），逐条说明。
2. **根因定位**：用调试输出或单测，打印漏报探针与对照组在同一位置的令牌集合，对照着找出临时值的来源在哪一步丢失，至少比较以下几组：
   - `via_dyn` 与 `via_gen` 两个被调方的 `FlowImpl` 边集；
   - `k01_temp_literal` 与 `named_local`，在调用点吸收后 `v` 的 `Origin`；
   - `generic_temp` 与 `no_dyn` 的对应集合。
   写明根因所在的函数与行号，以及它对应 core/03 §3.6 / §3.7 的哪一条规则。
   **逐条路径判定是否同一根因**（`dyn` 形参、泛型约束形参、各种临时值形态、第 3 项扫描出的其他漏报格）：撤掉同一处修复后它们一起复现、修好后一起消失，才算同一根因。同一根因的放在本单一起修；根因不同的，在台账新增条目（先核对当前最大 D 号），用 `NEED_HUMAN` 报给用户定排期，本单不顺手修。
3. **正交扫描**（防止只修一格）：行 = 被调方形态（具名函数，形参为 `dyn` / 类型形参 / 具体类型；静态解析的方法；未覆盖的 trait 默认方法；`dyn` 方法；函数值；闭包；跨模块函数；只有 `.jni` 声明的外部函数）；列 = 实参形态（具名局部、结构体字面量、枚举字面量、调用结果、括号、`if` / `match` / `??` 分支、`own` 移交的临时、字符串字面量、不含视图的临时）。实参放在形参位和接收者位各测一遍；去向分新绑定、已有绑定赋值、`mut` 去向、`return` 四种。每格写规范期望（引条文）和起点实测，标出全部漏报格。格子太多时按被调方形态分组抽样，但每个被调方形态至少覆盖 4 种实参形态。
4. **修法与影响面**：说明在哪一处修、为什么是根本解决（规则只在一处表达，`dyn` / 泛型 / 函数值共用），不许按 `dyn` 或泛型分别打补丁。
5. **```json impact-predict``` 清单**：修复会让一部分现在被接受的写法改报 `E0207` / `E0202`。用 `impact_scan` 预扫全仓 `.jn` / `.jni`（含 `docs/tests/`、提案探针目录、规范示例），逐个列出预期新增拒绝的文件，并判断每一处是“规范本来就该拒”还是“误拒”。**出现误拒就停下问**。
6. **规模评估**：若根因涉及 `FlowImpl` 推导的公共结构、需要交设计卡，用 `NEED_HUMAN` 说明。

### 编码实现（`IMPLEMENTING`）

1. **先红**：复测探针中 9 个漏报写法，以及第 0 步正交扫描的漏报格，先落为规范语料（`E0207` / `E0202` 反例，`mode: run`），并在任务日志记下修复前全红。
2. **根本修复**：按第 0 步结论修。修法性质标“根本 / 补丁 / 临时措施”；若只能先做补丁，写明原因与退役计划，并登记台账。
3. **对照组锁定**：6 个对照组落为语料，修复后结论不变（不放宽、不多报）；另补“修复后仍接受”的近邻正例：具名局部且不改源、被调方返回 `Static` 来源、实参是拥有值且返回值不含视图。
4. **语料与回测**：每个漏报格至少一条反例、每个被调方形态至少一条正例；同一规则在别名、括号、跨模块下写成对同构探针；登记回测清单，`--catalog` 一致。
5. **台账**：`D236` 状态列末尾追加处理结果（只追加）；修复过程中发现的新问题新增条目（先核对当前最大 D 号）。

## 不做什么

- 不改 core/03 与 next/01 的规则文字；规范不明确的写法登记后停下问。
- 不碰 Arena（1a 已做；新 1b、1d 在本单之后）与 `jrt`。
- 不做 `D127`、`D232`、`D241`。

## 需要停下来问（`NEED_HUMAN`）

- 正交扫描中某格规范期望不明确，或几条规范条文之间矛盾；
- 修复带来误拒（规范应接受的写法被拒），或 `impact_scan` 出现预测之外的变化；
- 根因需要改 `FlowImpl` / `FlowContract` 的公共结构或摘要格式；
- 第 0 步判定某些漏报路径与 K01 不是同一根因（登记新条目后报用户定排期）；
- 同一根因类修一处破一处（AGENTS.md 铁律 5）。

## 完成标准

1. 复测探针中 9 个漏报写法全部按 README 期望列报码（`generic_temp` 至少 `E0202`，是否另报 `E0207` 按第 0 步依据条文判定，并写进日志），`k01_temp_literal` 等 3 个 UAF 探针在 `check` 阶段被拒；6 个对照组结论不变。
2. 第 0 步正交扫描的漏报格全部修复并有语料锁定。
3. 撤回变异：撤掉修复，新增的反例语料全红；每个独立判定分支至少一刀。
4. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261123-d236-temp-arg-view-origin --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
6. 文档闭环：任务日志（含“## 流程摩擦”）；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261123-d236-temp-arg-view-origin`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261123-d236-temp-arg-view-origin` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成 D236 第 0 步根因定位、设计卡、全仓 impact_scan（4430 文件零变化）与正交扫描；发现不同根因）

- **选择：** A（按当前设计卡推进 D236 编码实施，D247 保持台账登记并另开独立修复单排期（推荐））；动作：resume
- **说明：** 继续
- **拍板人与时间：** human，2026-11-24 11:47:58 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-24）

实施时一并做，不再折返重写第 0 步：

- 【失败关闭】§5.1 第 3 项和 FC-D236-6 里 mapTok("in") 的非视图过滤（实参类型非视图、没有 ToDyn 时返回 []）必须加一个前提：实参类型完全已知（hasUnknown(aTy) 为假，口径与 ownership_checker 里其他 hasUnknown 判定一致）。isView 对 unknown 返回 false，含 unknown 的结构体也会被判成非视图，不加这个前提就会把 gc / arena / shared 等目前定型为 unknown 的实参来源整个丢掉，等于失败开放。类型含 unknown 时保留原来的 originSet(a, true) 兜底，并补一条含 unknown 字段实参的锁定语料。
- 【Self 代换只代 Self 位】build.ts:1374 用 trait 名（如 Tr）编码 Self，而 types.ts:54 的 subst 是深层代换。如果 effTy 对整个形参 / 返回类型套 substEnv(Tr→接收者类型)，签名里本来写的 dyn Tr、heap dyn Tr 也会被改成 dyn<dyn Tr> 或 dyn<T> 这类畸形类型；后续拿它做 dynMethodSig 时 args[0] 查不到签名，会退回空签名，变成失败开放。代换只能作用在 self 和原来声明为 Self 的位置，不能碰 trait 名的其他出现。补探针：trait 成员带 o: dyn Tr 形参，或返回 heap dyn Tr，分别经 dyn 接收者和 T: Tr 约束调用。
- 【触点口径更正】types.ts 的 callSig / callRet 是死代码：callRet 全仓没有调用点，callSig 只被 callRet 用到。设计卡 §5.1 第 1 项说要让 callSig 构造 substEnv，这一步不要做，只改真正在用的 builtinSig 路径，否则 patch_census 和 diff 会多出无效改动。另外 FC-D236-2 写的“凡解析到 TraitDecl 签名的入口均须传递 substEnv”范围说大了：ownership_checker.callSig → checkCallModes / pipeMut 拿到的仍是未代换的签名，只用来读模态。请把 FC-D236-2 的范围收窄成“视图流边计算入口”，并注明模态检查不受影响。
- 【撤回变异补刀】交接单完成标准第 3 条要求“每个独立判定分支至少一刀”，设计卡 §7 只列了 4 刀，还要补：(5) 去掉 mapTok("in") 非视图过滤（应该让近邻正例出现误报）；(6) 去掉 isStackDynSelf 排除（R1_dyn_named_ok、R6_dyn_outer_host_ok 应该变成误报）；(7) mutViewDests 不再包含 mut dyn 形参；(8) build.ts 不再给 TraitDecl 补 trait 级 typeParams（需要泛型 trait 的探针）；(9) 去掉 retMayBeView；(10) flow_summary.contractEdges 改回旧循环（补一条单测：FlowImpl(via_gen) = {in:t, place:t} 时 implWithinContract 不报越界）。
- 【栈 dyn 的 Place 口径对称性】isStackDynSelf 只排除 self 接收者的 Place 边，但非 self 的 mut dyn 形参在 placeCanEscape(types.ts:441) 里仍然得到 Place(p)，FlowImpl 的 legalRet(ownership_checker.ts:772) 也一样，两边不对称。请在日志里按 core/03 §2 路径规则（栈 dyn 解引用走视图边）和 §3.7 Place 映射写明：为什么只在 self 上排除、非 self 的 mut dyn 为什么保持现状。另补一条 fn(mut dyn Tr) -> str 函数值走 FlowContract 的探针，证明修复前后结论不变。
- 【对照组多报与默认方法口径】(a) 对照组 direct_method_dyn_local 修复后从 E0207, E0202 变成 E0207, E0207, E0202。交接单要求对照组“不多报”，请在日志里按 core/03 §3.4 / §3.7（d 的 Origin 里含 Temp_stmt，经 In(self) 并入 v）写明这条新增 E0207 是规范要求的级联，并在语料里锁定确切的诊断条数；如果认定这算多报，就停下来问。(b) R5_default_req_temp / R5_default_dyn_temp 现在走的是“回退 FlowContract”，而 core/03 §3.6 调用点选用表第 2 行规定：静态解析到未覆盖默认方法时，用默认方法体推导出的 FlowImpl。这是既有偏差，结果偏保守，请在日志和 D247 条目里注明，不要把只有走 FlowContract 才会出现的多余拒绝当成规范期望写进语料。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，`orch/T-20261123-d236-temp-arg-view-origin`（核心实现提交 `0271cde3`、`4640d9b4`）
- **修法性质：** 根本解决（零临时补丁、零 `TEMP` 标记；`patch_census` 7 列增量全为 `+0`）
- **核心改动：**
  - 在 `compiler/src/verify/borrow_cfg/types.ts` 新增 `FlowContract` 唯一真值实现 `flowContractEdges`（合并 `ownership_checker.ts` 与 `flow_summary.ts` 两份平行实现：`In`/`Place` 独立判定、纳入 `"Self"` 与 `sig.typeParams`、覆盖 `mut dyn` 去向且排除 `d === p.name` 自环、`isStackDynSelf` 仅在栈 `dyn`/`mut dyn` `self` 接收者上排除 `Place`），并在 `builtinSig` 为 `dynMethodSig` / `tpBounds` / `boundMethodSig` 构造 `Self` 与 trait 泛型实参代换表（未碰 `callSig`/`callRet` 死代码）。
  - 在 `compiler/src/verify/borrow_cfg/build.ts` 以独立哨兵 `"Self"` 编码 `TraitDecl` 的 `Self` 并并入 trait 级 `typeParams`，同时在 `TypeDyn`/`heap dyn` 保留 trait 泛型实参（满足核对补充 N2）。
  - 在 `compiler/src/verify/ownership_checker.ts#mapTok("in")` 按 core/03 §3.7 对完全已知非视图非 `dyn` 实参返回 `[]` 并加 `!hasUnknown` 失败关闭守卫（满足核对补充 N1）。
  - 6 项第 0 步核对补充（N1～N6）全部落实并记录于[任务日志](../log/tasks/T-20261123-d236-temp-arg-view-origin.md)。
- **测试与语料：** 新增 58 条规范语料（`E0207-N34`～`N66` / `P16`～`P24`、`E0202-N78`～`N90`、`E0203-N27`～`N29`，起点 `dc8c18c5` 先红 42 条）与 `flow_summary_tests` T48～T52（起点 `T48`/`T49`/`T52` 先红）；复测探针 15/15 全部吻合期望；同步回测清单 E16 基线与台账 `D236`/`D247`。
- **提交态 `4640d9b4` 导出副本实测：** 四大 `*-check` 通过、`typecheck` 0 错、`regress` **40/40**、`--catalog` **309/309**、`docs_audit` 失效链接 **0**、`fuzz --n 3000 --seed 2026112401` 健全性缺陷 **0/0**、`impact_scan` 可比 **4430/4430** 零变化、13 刀撤回变异全部变红。
- **未做 / 边界：** 不同根因 `D247` 按用户 Q1（选 A）保持台账登记另开修复单；未改动规范、生成物、Arena、`jrt` 与 `fuzz.ts`。

## 验收结论

- **结论：** 不通过（待用户裁定）
- **验收线 / 对象：** `claude-acceptance`，`33945f63`；报告 [`2026-11-24_d236_temp_arg_view_origin_acceptance.md`](../tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md)
- **D236 修复本身：** 合格，修法根本（`flowContractEdges` 唯一定义处、`Self` 哨兵与代换、`mapTok("in")` 失败关闭过滤）。门禁 `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外变化 0、新种子 `20280014` fuzz 0/0；D236 复测探针 15/15；五维留出探针 32 条中，本单声称修复的形态全部符合期望，近邻正例零误拒；独立撤回变异 8 刀，A1 / A4 / A7 变红。
- **为什么待裁定：** 留出探针 `H21` / `H26` 发现既有健全性缺陷 **`D248`**：返回类型是关联类型投影 `T.Item` 时，视图来源丢失，`check` 零诊断，`run --unchecked` 报 UAF。基线 `ab00da31` 结果相同，撤掉本单守卫后照样漏报，根因与 D236 不同（`checkRetView` / `isView` 把投影判成非视图）。按验收 SOP §5 第 4 条，交用户定排期。另登记 **`D249`**（Minor，泛型 trait 形参与调用方形参同名时误报 `E0345`）。
- **附带建议：** 闭包调用 `env` 边（撤回变异 A6）没有语料锁住，建议补一条锁定用例；A2 / A3 / A5 / A8 是冗余或只影响精度的分支，撤掉后全绿，不影响健全性。

---

## 人工决策记录（Q2：D236 修复独立验收：修法根本、门禁全绿，留出探针与对照组都符合期望；但查出一处基线就有、根因不同的健全性缺陷 D24）

- **选择：** A（D236 按“已验收（根本）”收尾，D248 和 D247 一样留在台账，另开独立修复单排期（推荐））；动作：resume
- **说明：** 好的
- **拍板人与时间：** human，2026-11-24 13:07:57 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q2.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，`orch/T-20261123-d236-temp-arg-view-origin`（返工提交 `c98e73e7`）
- **Q2 裁定响应：** 按用户 Q2 拍板（选 A，`4af4c0e1`），`D248`（关联类型投影返回来源丢失，与 `D236` 不同根因）与 `D247` 一样保持台账登记另开独立修复单，本轮未改动任何编译器源码（`compiler/src/` 与独立验收对象 `33945f63` 完全一致）。
- **落实验收报告 §5 建议：**
  - 新增规范语料 `compiler/tests/spec_corpus/E0202/E0202-N91.jn`（共 59 条），锁死 `FlowContract` 闭包捕获 `env → ret` 边（实测 `mutations.mjs A6` 将 `hasEnv` 改 `false` 后 `E0202-N91` 立即变红：`1920/1921`）；同步更新回测清单 E16 基线至 `1965 条（run 1921/1921）`。
  - 在任务日志中注明 A2 / A3 / A5 / A8 为精度/对称性分支（单刀撤回退回 `"Self"` 兜底，仅偏保守而不影响健全性）。
  - 在 `docs/ledger/compiler.md` 追加 `D248` 的 Q2 拍板记录与 `D236` 的返工自检记录（只追加，不越权写“已验收”）。
- **提交态 `c98e73e7` 实测：** `mutations.mjs A6` 红 `E0202-N91`；`cd compiler && node tools/regress.ts` **40 / 40**；`regress.ts --catalog` **309 / 309 一致**；`docs_audit` 失效链接 **0**；`preflight.ts` 退出码 `0`。

## 复核结论

- **结论：** 已验收
- **验收线 / 对象：** `claude-acceptance`，`cfd06747`；报告 [`2026-11-24_d236_temp_arg_view_origin_acceptance_rework.md`](../tests/2026-11-24_d236_temp_arg_view_origin_acceptance_rework.md)
- **依据：** 用户 Q2 选 A，D236 按根本解决收尾。本轮编译器源码与上一轮审阅过的改动一致；返工新增的 `E0202-N91` 经撤回变异 A6 实测变红，锁住了闭包 env 边。门禁 `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外变化 0、新种子 `20280015` fuzz 0/0；留出探针 28/32，剩下 4 条是已登记的既有问题（D248 两条、D249 两条）。
- **台账：** `D236` 已追加“已验收（根本）”；`D247`、`D248`（健全性，用户已定另开单）与 `D249`（误拒）仍开放。
