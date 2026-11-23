# T-20261123-d236-temp-arg-view-origin：修复 D236——临时值作实参、被调方经签名契约返回视图时来源丢失

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排（批次 `B-20261122-s2-wave1` 第 4 单，依赖第 3 单 [`T-20261123-s2-3-1b-arena-brand-rules`](./T-20261123-s2-3-1b-arena-brand-rules.md)；用户 2026-11-23 定插在 `S2.3-1b` 与 `S2.3-2` 之间）
- **分支和起点：** 编排器从最新 `origin/develop`（含 1a、1b 合入）自动创建 `orch/T-20261123-d236-temp-arg-view-origin`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **规范变更级别：** 不改规范；按现行 core/03 §3.1 第 2 条、§3.4、§3.6、§3.7 修编译器
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。若根因要求改动来源递归的公共结构，或同一根因在 `FlowImpl` / `FlowContract` 两条路径各有一份实现需要合并，按实施 SOP §4.2 交设计卡

## 背景

台账 [`D236`](../ledger/compiler.md)（Major，健全性；`T-20261122-d72-d226-cleanup` 验收留出探针 `K01`）：`fn via_dyn(t: dyn Tr) -> str { return t.name() }`，调用方写 `val v: str = via_dyn(Holder { s: buf.as_str() })`，之后改写 `buf` 再读 `v`。`check` 零诊断，`run --unchecked` 报 UAF。

验收线 2026-11-23 在 `7739792a` 上复测（[探针与结果](../tests/2026-11-23_d236_scope_probes/README.md)），**范围比台账写的宽**：

- 调用结果、枚举字面量、括号、`if` 分支产出的临时值作实参，同样漏报；
- **不经 `dyn` 也漏**：被调方是 `fn via_gen<T: Tr>(t: T) -> str { return t.name() }`，实参没有 `ToDyn`，仍然零诊断、运行期 UAF；
- 不改 `buf` 时，规范要求的 `E0207`（`Origin(v) ∋ Temp_stmt`）也没报，包括实参是不含视图的结构体（`via_dyn(Own { n: 1 })`）；
- 对照组：同样的临时值换成具名局部，或被调方直接读字段返回（`via_val`），都能正确报码。

共同点：**实参是临时值，并且被调方返回的视图是在体内经 `dyn` 方法或类型形参约束调用得到的**。按 core/03 §3.6，这类内层调用用的是 `FlowContract`，不是 `FlowImpl`。根因未定位。验收线确认过 `placeRoots` 对非位置表达式返回 `temp`，问题不在这一步，可能出在 `FlowContract` 边并入被调方 `FlowImpl` 的环节，或调用点吸收后 `E0207` 的检查环节，以第 0 步实测为准。

## 必读

- [core/03](../design/specs/core/03_views_and_origin.md) §2（`Origin` 演算与令牌）、§3.1 第 2 条（栈 `dyn` 来源公式与 7 类擦除入口）、§3.2、§3.3、§3.4（语句级临时）、§3.6（两层摘要与调用点选用）、§3.7（令牌映射与吸收）、§4 反例 1；next/01 中栈 `dyn` 来源的统一规则（P-25，第 292 行起）
- [D236 复测探针](../tests/2026-11-23_d236_scope_probes/README.md)（15 个探针，含 6 个对照组）；K01 原始探针 [`run_probes.mjs`](../tests/2026-11-22_d72_d226_cleanup_probes/run_probes.mjs)
- `compiler/src/verify/ownership_checker.ts`：`originOf` / `originOfCore`、`erasedOrigin`、调用点 `mapTok` / `apply`、`FlowImpl` 推导与 `FlowContract` 回退、`E0207` 的检查点
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5

## 用户已定

- 2026-11-22 决策单 `decisions/T-20261122-d72-d226-cleanup_Q1.md`：K01 是既有缺陷，另行登记排期（已登记 `D236`）。
- 2026-11-23：排在 `S2.3-1b` 与 `S2.3-2` 之间单独成单。
- 没有新增语言裁定。规范对某种写法该报什么码不明确时，登记后停下问，不自行补规则。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261123-d236-temp-arg-view-origin.md` 交以下内容：

1. **复跑复测探针**：在起点提交上跑 `node docs/tests/2026-11-23_d236_scope_probes/run_probes.mjs`，记录结果。和 README 的现状列对不上时（例如 1a、1b 合入后有变化），逐条说明。
2. **根因定位**：用调试输出或单测，打印漏报探针与对照组在同一位置的令牌集合，对照着找出临时值的来源在哪一步丢失，至少比较以下几组：
   - `via_dyn` 与 `via_gen` 两个被调方的 `FlowImpl` 边集；
   - `k01_temp_literal` 与 `named_local`，在调用点吸收后 `v` 的 `Origin`；
   - `generic_temp` 与 `no_dyn` 的对应集合。
   写明根因所在的函数与行号，以及它对应 core/03 §3.6 / §3.7 的哪一条规则。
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
- 不碰 Arena（1a、1b 已做）与 `jrt`。
- 不做 `D127`、`D232`、`D241`。

## 需要停下来问（`NEED_HUMAN`）

- 正交扫描中某格规范期望不明确，或几条规范条文之间矛盾；
- 修复带来误拒（规范应接受的写法被拒），或 `impact_scan` 出现预测之外的变化；
- 根因需要改 `FlowImpl` / `FlowContract` 的公共结构或摘要格式；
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
