# T-20261123-s2-3-1b-arena-brand-rules：S2.3-1b 放开 Arena 品牌，实现 kill 点溯源与直接访问证明

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排（批次 `B-20261122-s2-wave1` 第 3 单，依赖第 2 单 [`T-20261123-s2-3-1a-arena-gate-typing`](./T-20261123-s2-3-1a-arena-gate-typing.md)）
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) §4 Wave 1 `S2.3-1` 的后半（拆分理由见 1a 交接单“为什么拆成 1a / 1b”）
- **分支和起点：** 编排器从最新 `origin/develop`（含 1a 合入）自动创建 `orch/T-20261123-s2-3-1b-arena-brand-rules`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **规范变更级别：** 按现行规范补编译器检查（next/04 已是 S2.3-0 合入后的文字，本单不改语言规则）；若做下来发现规范缺口，登记后停下问
- **结构设计卡：** 本单含第 0 步（`step0_required: true`），且**必须交结构设计卡**（实施 SOP §4.2；防坑指南坑 2）

> **开工前提：** 1a 独立验收通过并合入 `develop`。验收线在 1a 验收后，如有需要会在本文末追加“1a 验收后补充”（写明补充提交号），实施方开工先读该节；没有该节就按本文执行。

## 必读

- [next/04](../design/archive/v0.2-working-specs/specs/next/04_arena.md) §4.1（品牌非空、品牌收窄 `narrow_to`、直接访问的两项证明）、§4.3～§4.7、§5（Document 模式）、附录 D（品牌参数，尤其 D.7 规则清单、D.10 token 式类型染色）
- next/00 §1.7（`E0303`）；next/01 §1.2（带品牌 `Eq + Hash`）、§3.2（`typeid` / `sizeof` 与品牌，`E0340`）；core/00 A15；core/03 §3.3
- [next/08](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0216`、`E0303`、`E0321`、`E0322`、`E0329`、`E0330`、`E0340`、`W0204`
- 1a 的交接单、任务日志（尤其“已知未实现”、失败关闭登记表）与验收报告
- [防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 2、§5.1；台账 `D56`、`D189`、`D214`、`D217`（身份与常量泛型的历史教训）
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5

---

## 用户已定

- next/04 品牌参数（第六轮第 20～26 条）、kill 点实例化溯源（第 25 条）、第十一轮第 46、47 条（直接访问证明、`narrow_to`）均为已拍板的现行候选卷文字；2026-10-30 M-S2 废止字段瘦存储，品牌指针全语境 16B。
- 本单没有新增裁定。新出现的取舍写成待裁定项并给建议。

## 范围

### 本单放开门禁的构造

品牌实参 `'a` 所在的全部写法：`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`、`arena('a)? …`；`narrow_to()`；品牌化的 `new arena(a) …` 与 `a.alloc_*` / `a.empty_slice` 返回带品牌类型。

### 本单实现的规则

| 规则 | 码 | 依据 |
| :--- | :--- | :--- |
| 品牌身份：每次求值新鲜铸造的名义常量；写一次；参数品牌声明 `a: BumpArena<'a>`；struct 体由 `BumpArena<'a>` 字段隐式张开品牌作用域、对外携带存在性品牌；禁部分解构 | `E0321` | next/04 §4.4、附录 D.7 / D.10 |
| 品牌名义不相等的赋值 / 实参 / 返回（虚假品牌） | `E0321` | next/04 §4.3 子原则 1、§4.6 |
| 品牌实参只能出现在 `BumpArena<'a>` 与 `arena('a) …`；带品牌值只出现在 `BumpArena<'a>` 可见范围 | `E0303` | next/00 §1.7；next/04 §4.7 |
| 品牌收窄：静态匹配则隐式；证明不了须 `x.narrow_to(host)?` | `E0330` | next/04 §4.1 |
| 带品牌值传给 `: T` / `: []T` / `: str` 位置须显式 `*p` | `E0216` | next/04 §4.1“显式解引用” |
| **kill 点实例化溯源**：溯源单位 =（绑定，实例版本）；kill 点 = 重绑定、字段覆写、显式 `drop`、以 `mut` 传给被调方的无品牌 `BumpArena`；带品牌形参不得写 `mut`；CFG 汇合 / 循环回边处实例不同即保守判不等 | 影响 `E0329` / `E0322` | next/04 §4.5 第 2 行（第六轮第 25 条，2026-10-28 M-F2-02） |
| **直接访问证明**（放宽 1a 的 `E0329` 失败关闭）：域存活（同作用域推导、品牌、宿主同寿）且非空（带品牌由类型保证；无品牌须来自 `new arena` 或处在 `x != null` / `guard x != null` 支配路径上且其间未重新赋值） | `E0329` | next/04 §4.1“直接访问”、§4.5 第 1 行 |
| 域所有者是当前函数局部且出口必然销毁时，返回或外存其产物（`@safe` 不放行） | `E0322` | next/04 §4.7；core/00 A15 |
| 品牌展宽为无品牌（含擦除为 `dyn`）后逃逸须申明；展宽本身不须申明 | `W0204` | next/04 §4.6、§4.7 表末行 |
| 泛型实参整体携带品牌（`Vec<arena('a) Node>`）；`typeid<T>` 作用于含品牌类型 | `E0340` | next/04 §4.6；next/01 §3.2 |
| 带品牌胖指针 `Eq + Hash`（无品牌在 1a 已做 C15 `Eq`、禁 `Hash`） | — | next/01 §1.2；next/04 §4.2 |

### 本单不做

- `gc` 路径上的品牌展宽（next/04 §4.5 末段）：`gc` 到 `S2.4` 才开门禁，本单在日志登记，随 `S2.4` 补。
- `jrt` 运行时（`S2.3-2`）：正例 `exec: skip`。
- `D127` 中与品牌无关的其余部分、`D232`、`D236`、`D241` / `D166`。
- 不改编排器与钩子脚本。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）：结构设计卡

在任务日志 `docs/log/tasks/T-20261123-s2-3-1b-arena-brand-rules.md` 交以下内容：

1. **品牌正交全表（坑 2）：** 行 = 品牌的产生与流动方式（`BumpArena<'a>` 绑定铸造、struct 字段隐式张开、参数品牌声明、返回署品牌、同品牌复制、`narrow_to` 收窄、展宽 / `dyn` 擦除）；列 = 构造、分支合流、循环回边、`mut` 传参、struct 字段、泛型实参、闭包捕获、跨模块别名、配对 `.jni`、`typeid` / `sizeof`。每格写规范期望（引条文）、现状实测（`--allow-vnext`）、本单落点。规范未覆盖的格子单列，不自行补规则。
2. **单一模块：** 品牌表（品牌身份、作用域、名义相等）与 kill 点溯源（实例版本、失效传播）收口在一个模块里，`decl_check` 与 `ownership_checker` 只调用、不各存一份状态。写明模块边界、对外接口、数据从哪来（Core 节点 `ty`？σ？CFG？），以及与 1a 新建的 Arena 模块是什么关系。若要从 `ownership_checker.ts` 等价拆出职责，按零漂移范式单独成刀并配 `zero_diff` 校验。
3. **身份表示：** 品牌身份怎样进入类型（`TypeExpr` / 规范化类型键 `CanonicalTypeKey`，next/01 §2.2），怎样参与 `compat`、`layoutInstKey`、`typeid`、配对 `.jni` 比较、跨模块导入。列出所有比较类型相等的入口，逐个说明品牌怎样参与，避免出现“某个入口忘了比品牌”的平行判定。
4. **1a 失败关闭的退役方案：** 逐条对应 1a 登记的临时措施（至少 `E0329` 全拒），写明本单如何替换、替换后哪些语料从反例变正例。
5. **台账扫描与先红用例、```json impact-predict```、规模评估：** 同 1a 第 0 步第 1、6、7、8 项的要求。

### 编码实现（`IMPLEMENTING`）

1. 第 0 步先红的反例先落盘。
2. 按设计卡实现单一模块，再接入定型、`compat`、门禁与各规则；放开的每个构造都要有完整类型，推不出就报 `E0348`。
3. 退役 1a 的失败关闭临时措施；台账与 1a 日志的登记表同步改状态（只追加）。
4. 语料：现有 `E0321`、`E0322`、`E0329`、`E0330` 及 1a 留为 `gap`（归属本单）的条目转 `run`；next/04 §4.4 / §5 的 Document 模式示例转正例（`exec: skip`）；正交全表每个“应拒”格子至少一条反例，每个“应收”格子至少一条正例；五维探针至少覆盖 `E0321`、`E0329` 两条规则。登记回测清单，`--catalog` 一致。

## 需要停下来问（`NEED_HUMAN`）

- 正交全表中出现规范未覆盖、且会影响健全性的格子；
- 品牌身份必须改 Core AST 或类型表示的公共结构，影响面超出 Arena；
- 第 0 步规模评估认为需要再拆；
- 放开后语料或 35 号推演出现成片的新接受或新拒绝；`impact_scan` 出现预测之外的变化；
- 同一根因类修一处破一处（AGENTS.md 铁律 5）。

## 完成标准

1. 设计卡经第 0 步独立核对通过后才开始编码。
2. 先红反例放开前全红、放开后全按规范报码；正交全表每格有实测。
3. 四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261123-s2-3-1b-arena-brand-rules --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。
4. `E34` 被接受单元 `capability` 0；`E36` 写入冲突 0；`skip_gate --census` 中归属 `S2.3` 的 `gated` 跳过点（不含 `jrt` 的 `exec: skip`）清零；新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
5. 每个根因至少一刀撤回变异变红；修法性质逐项标注；`patch_census` 增减逐项说明；1a 的临时措施全部退役。
6. 文档闭环：任务日志（含“## 流程摩擦”）；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261123-s2-3-1b-arena-brand-rules`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261123-s2-3-1b-arena-brand-rules` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。
