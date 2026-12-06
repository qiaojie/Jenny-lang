# Jenny 形式化验证线与主线开发管线协同设计

> **状态**：✅ **已拍板（2026-11-27，Q1–Q7 全部落锤；在 `S2.4` 开工前先行实测跑通形式化全流程）**（拍板结论见 [§7](#7-拍板结论q1q72026-11-27-用户定)）
> **基线**：`develop` @ `6e49ff42`（`formal` 分支已完成 `F3 ArenaBrand` 废弃与 `F1 Predicates` 规范对齐并合入 `develop`；`S2.4-0`、`S2.4` 前清障单、`G-41` 均已合入）
> **同级设计**：[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)（主线编排器与流程工具现行设计）
> **遵循的现行规则**：[`AGENTS.md`](../../../AGENTS.md)、[`implementation_sop.md`](../../rules/implementation_sop.md)、[`acceptance_sop.md`](../../rules/acceptance_sop.md)、[`spec_change_sop.md`](../../rules/spec_change_sop.md)、[`agent_collaboration.md`](../../rules/agent_collaboration.md)、[`git_commit.md`](../../rules/git_commit.md)
> **参考背景**：[`formal/README.md`](../../../formal/README.md)、[`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md)、[`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md)、[`vx_language_survey.md`](../../research/vx_language_survey.md) §6

---

## 1. 问题诊断与设计原则

### 1.1 为什么原有 `formal` 线未能在主线发挥应有价值

`formal/` 在早期独立分支阶段已经证明了核心内存安全底座（`F0` 17/17、`F1` 谓词代数与组合矩阵、`F2` 句柄借用），但合并回主线前，它在日常开发中几乎没有产生反向拦截力，根因集中在三个结构性断层：

1. **物理与治理定位断层**：此前 `formal` 长期停留在独立分支，且在 [`MEMORY.md`](../../../MEMORY.md) §1 明确标为“独立验证线，非主线门禁”，主线改动 [`predicates.ts`](../../../compiler/src/verify/predicates.ts)、[`type_wellformed.ts`](../../../compiler/src/verify/type_wellformed.ts) 或 `next/00` / `next/04` 规范时，无任何自动化对比提醒模型已落后——合并前清理单 [`T-20261127-formal-f1-sync`](../../../formal/docs/log/tasks/T-20261127-formal-f1-sync.md)“做了什么”第 2 节即集中补齐了废除 Arena 内冻结 `Vec`、`arena []T` 与 `E0327`、`gc(weak)?` `E0353`、`P-33` 标记 trait 四项规范漂移。
2. **语义断层（无可执行合同）**：`Predicates.lean` 只运行自身的内部探针，`compiler/` 只运行 `E25` 与 `spec_corpus`，二者之间缺少自动化差分比对。没有“活合同”把形式化结论与编译器 / `jrt` 持续对账，形式化就会退化为与主线平行的孤立工程。
3. **工具单一、粒度过重**：此前试图用 Lean 4 为每个新域编写数千行的整机操作语义解释器——例如 `ArenaBrand.lean` 累计写到 6,625 行，规范经 `P-35` 废除品牌系统后只能整体作废。[Vx 调研报告](../../research/vx_language_survey.md) §6 展示了“Lean 4 负责核心类型与代数不变量 + TLA+/TLC 负责有限状态协议并配自动化变异脚本”的轻量组合范式；据此，对 Jenny 的状态机/重入/故障续点协议改用百行级 TLA+ 模型替代数千行单文件 Lean 解释器，是更高性价比的工程取舍。

### 1.2 五条不可突破的设计原则

1. **规范仍是唯一真值源，形式化定位为“机器检查派生预言机（Derived Oracle）”**：
   - 语言规则的唯一真值源永远是 [`docs/design/specs/`](../../design/specs/README.md)（铁律 1、2）；`formal/` 模型与导出的冻结向量 `formal/vectors/*.json` **不是真值源**，而是对规范的独立机器检查解读与派生预言机。
   - 当派生预言机与编译器结论冲突时，必须按 **§3.3 三向分诊协议**对照规范条文判定是“编译器错”“`formal` 错/滞后”还是“规范歧义（上抛用户裁定）”，严禁不查规范默认向 Lean 看齐。
2. **工具按问题域分层（双轨互补，零额外语言栈膨胀）**：
   - **TLA+ / TLC（协议状态机轨）**：专攻有限状态机、借用守卫冲突与原子回滚、重入、故障续点、并发等待图等协议（单模型目标规模约 100–250 行（待实测），配套内置于 Node 工具层的自动化撤回变异运行器，要求撤回不变量守卫必触发反例）。
   - **Lean 4（数学与代数轨）**：专攻类型谓词代数、组合矩阵完备性、无界图论与归纳不变量定理（单文件克制规模，不再把整个运行时重写一遍）。
3. **零拖慢日常主线切片，规范变更双向解耦**：
   - 严格遵守 [`implementation_sop.md`](../../rules/implementation_sop.md) §6 与 [`acceptance_sop.md`](../../rules/acceptance_sop.md) §2.2 的门禁分档原则——日常不触及 `formal/` 的编译器切片**不运行 `lake build` 或 TLC（0 秒额外开销）**，只通过纯 Node 的 `E42`（目标耗时 < 1.5s，待 `A0`/`A1` 实测）比对冻结向量与编译器实现；
   - 通过 **双向棘轮豁免表**（`compiler/tools/formal_diff.gaps.json`，支持 `compiler_lags` 与 `formal_lags` 两个方向），保证按 [`spec_change_sop.md`](../../rules/spec_change_sop.md) 推进的规范+编译器同批切换在无 `lake` 机器或不改 Lean 的单内可登记 `formal_lags` 放行，波次出口统一清收，不强绑每次规范改动同批重编译 Lean。
4. **失败关闭与跨机环境清晰边界（TLC 双后端自动探测）**：
   - 主线日常门禁 `E42` **零 Lean / Java / 原生二进制外部依赖**，仅用仓库既有 Node v24+ 原生运行；TLA+ 调度与变异注入同样采用纯 Node TypeScript 实现（不引入额外 Python 脚本依赖）；
   - 一旦改动触及 `formal/` 源码，必须走 `formal_check.ts` 验证（零 `sorry`、零自定义 `axiom`、零 `Lean.ofReduceBool` / `native_decide`、向量零漂移、TLC 与变异全绿）；其中 TLA+ 轨支持**双后端自动探测**——优先使用免 JVM 原生单文件 `tlc`（如远端 Linux 主机放置 `tlc-static`），回退至本地 `java -cp <tla2tools.jar> tlc2.TLC`（如已装 JVM 的本地开发机）；若两端均缺失则**失败关闭报错**，严禁静默跳过放行。
5. **禁止凑证明改语义（铁律 1）**：形式化验证过程中发现现行规范或提案存在缺口、边界模糊或矛盾时，**绝不在模型内篡改语义凑证明**；统一登记至 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 或经编排器 `NEED_HUMAN` 决策门呈报用户裁定。

---

## 2. 总体协同架构与目录布局

### 2.1 端到端协同架构图

```mermaid
flowchart TB
    Spec["📜 现行规范与提案（唯一真值源）\nnext/00, next/03, next/04, next/05, P-04, P-33"]

    subgraph Formal["formal/ 双轨形式化层（仅改 formal/ 或阶段前置时按需运行）"]
        Lean["Lean 4（formal/JennyCore/）\nF0 内存底座 / F1 谓词与矩阵 / F2 句柄\n+ Wave 2 精简 GcCycleAudit.lean"]
        TLA["TLA+ / TLC（formal/tla/）\nGcRcGuard.tla / GcTeardownK7.tla"]
        Check["tools/formal_check.ts（纯 Node 驱动）\ncheck（X1–X6：Lean 构建/探针/公理 + TLC 穷举/变异）\nsync（导出冻结向量）"]
    end

    StaticVec["📦 静态派生向量（禁止手改）\nformal/vectors/f1_predicates.json"]
    RtVec["📦 运行时场景/审计向量（禁止手改）\nformal/vectors/gc_*.json"]
    Gaps["⚖️ 双向棘轮豁免表（人工维护，绑台账号）\ncompiler/tools/formal_diff.gaps.json"]

    subgraph Pipeline["主线日常管线（零 Lean/Java 依赖，全环境 Node 原生运行）"]
        E42["regress.ts E42（目标 <1.5s 待实测）\ncompiler/tools/formal_diff.ts\n比对 f1_predicates.json ↔ predicates.ts / type_wellformed.ts"]
        JrtTests["regress.ts E18（tests/runtime/）\n读取 gc_*.json 驱动 jrt 关键轨迹与审计断言"]
        PF["tools/preflight.ts（含 --hook pre-commit）\n未改 formal/ → 0s 跳过\n改动 formal/ → 跑 formal_check.ts"]
        Orch["tools/orchestrator/gates.ts\nSTEP0 对照模型不变量\nACCEPTING 复用 PREFLIGHT 报告（仅合并触及 formal/ 时补跑）"]
    end

    Impl["⚙️ 编译器与 jrt 实现\ncompiler/src/verify/ · backend/lower/ · runtime/"]

    Spec --> Lean
    Spec --> TLA
    Spec --> Impl
    Lean -->|"formal_check.ts sync"| StaticVec
    Lean -->|"导出图审计样例"| RtVec
    TLA -->|"导出见证/故障轨迹"| RtVec
    Lean --> Check
    TLA --> Check
    StaticVec --> Check
    RtVec --> Check
    StaticVec --> E42
    Gaps --> E42
    Impl --> E42
    RtVec --> JrtTests
    Impl --> JrtTests
    Check --> PF
    Check --> Orch
    E42 --> PF
    E42 --> Orch
```

### 2.2 目录布局与文档边界收口

`formal` 已合入 `develop`，旧的“跨分支物理隔离（双套 `docs/`）”前提已消除。后续按以下边界收口，**保留既有历史归档只读，新任务统一并入主线体系**：

| 路径 | 职责与维护口径 |
| :--- | :--- |
| `formal/JennyCore/` | Lean 4 源码（`F0`/`F1`/`F2` 与后续精简数学定理如 `GcCycleAudit.lean`）；硬红线：0 warning、0 `sorry`、0 自定义 `axiom`、0 `Lean.ofReduceBool` / `native_decide` |
| `formal/tools/audit_axioms.lean`（新增） | 入库固化的导出定理公理审计入口；由 `formal_check.ts` 自动核对 `formal/JennyCore/*.lean` 全部非 `private` `theorem` 零遗漏登记 |
| `formal/tla/`（新增） | TLA+ 协议模型（`*.tla` / `*.cfg`）与变异描述清单；由纯 Node 的 `tools/formal_check.ts` 双后端自动驱动（优先探测免 JVM 静态二进制 `TLC_BIN` / `formal/.tools-cache/tlc[.exe]` / `PATH` `tlc`，回退 `java -cp <tla2tools.jar> tlc2.TLC`），**二进制与 jar 均不入库** |
| `formal/vectors/`（新增） | 由 `node tools/formal_check.ts sync` 导出的**派生预言机冻结向量**（如 `f1_predicates.json`、`gc_rc_guard_traces.json`、`gc_cycle_audit_cases.json`、`gc_teardown_k7_vectors.json`）；**纯导出产物，禁止手改**（手改豁免不放此处） |
| `compiler/tools/formal_diff.gaps.json`（新增） | **人工维护的双向棘轮豁免表**（与同目录 [`skip_gate.known.json`](../../../compiler/tools/skip_gate.known.json)、[`soundness_matrix.known.json`](../../../compiler/tools/soundness_matrix.known.json) 同构）：显式记录 `compiler_lags` 或 `formal_lags` 差异项及绑定的台账号/切片号 |
| `docs/ledger/formal.md`（新增） | 形式化模块台账（编号前缀 `FMxx`，在 [`docs/ledger/README.md`](../../ledger/README.md) §1 登记，自动纳入 `preflight` 第 7 项只追加守卫）：记录 `formal/` 模型缺陷与 `formal_lags` 待追同步项 |
| `formal/docs/` | **历史存档区（只读保留）**：保留 2026-11-11～11-27 独立分支期的旧计划、交接单、评审与任务日志；唯一受控例外是在已作废的旧 `F4`/`F5` 计划与交接单卷首加一行停止标记（见 Q3/Q4） |
| `docs/handoff/`、`docs/log/tasks/`、`docs/tests/`、`docs/ledger/` | **所有新形式化与协同任务的唯一流程入口**：统一纳入 `tickets.ts`、`preflight.ts` 与 `orchestrator.ts` 管理 |
| `tools/formal_check.ts`（新增） | 顶层流程工具（归属 `tools/tsconfig.json`，纯 Node 零第三方 npm 依赖，不含 Python 脚本），统一提供 `check` 与 `sync` 子命令 |
| `compiler/tools/formal_diff.ts`（新增） | 纯 Node 静态预言机差分器，比对 `formal/vectors/f1_predicates.json` + `formal_diff.gaps.json` 与编译器 `predicates.ts` / `type_wellformed.ts`，挂接为 `regress.ts` 的 `E42` |

---

## 3. 活合同机制：派生预言机向量、桥接设计、三向分诊协议

### 3.1 第一座桥：`F1`（`Predicates.lean`）↔ 编译器 `predicates.ts` / `type_wellformed.ts`

#### 3.1.1 生成端、三态对齐与桥接可信基（Bridge TCB）边界

1. **全 15 槽统一三态 + 逐槽开类型极性合同与分极性健全性定理（关闭 `M4` / `R1` / `R2` / `R7`）**：
   核查 [`predicates.ts:776–831`](../../../compiler/src/verify/predicates.ts#L776-L831) 与附录 A.5.1 实测，编译器全部 13 个查询函数（将 `nonViewType` / `boxableType` 的 `strictParams = false | true` 显式展开后共 **15 个三态槽**）均返回 `PredAnswer`（`"yes" | "no" | "deferred"`），且在含无约束形参 `T` 的开类型上**按规范职责分属三种不同极性**（非一刀切双向精确 Kleene）：

   | 极性分类 | 归属槽位（共 15 槽） | 无约束 `T` 基准值 | 开类型语义与规范依据 |
   | :---: | :--- | :---: | :--- |
   | **`must`**（欠近似 / 许可型，8 槽） | `arenaStorable`、`send`、`sync`、`trivialCopy`、`uniqueMove`、`sharedValue`、`nonViewStrict`、`boxableStrict` | `"no"` | 只有对**一切**合法实例都成立才能授予能力许可；未知 `T` 不能静态证真故答 `"no"`（答 `"no"` 仅表示“未能证真”，不蕴含 $\forall \sigma$ 为假；若外层已有具体唯一字段如 `(heap i64, T)`，`StorageKind` 格 `unique > param_unknown` 使 `uniqueMove` 确定答 `"yes"`） |
   | **`may`**（过近似 / 义务型，1 槽） | `needsDrop` | `"yes"` | 只要**可能存在**实例带析构义务就必须保守织入析构；仅当对一切实例都确定无义务（如 `[]T`、`gc(weak) T`、`handle T`）时答 `"no"` |
   | **`exact3`**（精确三态，6 槽） | `isView`、`treeOnly`、`domainBound`、`mayContainStrongGc`、`nonView`、`boxable` | `"deferred"` | 一般查询层如实保留未知性 `"deferred"`，把单边保守裁决留给具体消费点（如 `<U: NonView>` 调 `nonViewStrict`） |

   > **规范优先分诊纪律（附录 A.5.1 已验证有效）**：A.5.1 基线探针已提前照出一处真实差异——`Vec<T>` 在编译器 [`predicates.ts:429`](../../../compiler/src/verify/predicates.ts#L429) 因 `WHITE_BOX` 按实参归纳答 `isView = "deferred"`，而 `Predicates.lean` 答 `false`（`Vec` 为堆缓冲容器且受 `T: NonView` 约束）。此类差异在 **`A0`** 中统一对照 `core/01`、`next/01` §4.3 与 `P-33` 规范条文定夺合同并按 §3.3 分诊，**绝不默认照抄编译器来迁就定理**。

   对应地，在 `Predicates.lean`（`A1`）按上述三类极性定义结构化三态求值器，并**按极性拆分机器证明的代入健全性定理**（全部纳入 `X4` 公理审计）：
   - `slot3_ground_exact`：对任意不含 `.param` 的闭合类型 `t`，全部 15 槽退化为二值定义 `(if P t then .yes else .no)`；
   - `must_slot_subst_sound`（8 个 `must` 槽）：`evalSlot t = .yes → ∀ σ (ground), P (substAll σ t) = true`（单向证真健全）；
   - `may_slot_subst_sound`（1 个 `may` 槽 `needsDrop`）：`evalSlot t = .no → ∀ σ (ground), needsDrop (substAll σ t) = false`（单向免析构健全）；
   - `exact3_slot_subst_sound`（6 个 `exact3` 槽）：`(.yes → ∀ σ (ground), P (substAll σ t) = true) ∧ (.no → ∀ σ (ground), P (substAll σ t) = false)`（双向健全）。
2. **`STy → Jenny` 打印器与固定夹具合成器（显式界定可信基）**：
   - [`Predicates.lean:37–78`](../../../formal/JennyCore/Predicates.lean#L37-L78) 的 `STy` 中，`.struct hook fields` / `.enum hook payload` 是按析构效果抽象的匿名节点，`.param` / `.alias0` / `.alias1` 依赖上下文声明。
   - 因此需在 Lean 侧编写确定性打印函数 `renderJennyType : STy → Option String`，并在 `formal_diff.ts` 预置一份**固定夹具头（Fixture Prelude）**：包含无钩子 `struct PlainS<T> { v: T }`、带 `own self` 钩子的 `struct DropS<T> { v: T }`、对应 `enum PlainE<T>` / `DropE<T>`、空特征 `trait P {}`、平凡错误 `error Err { Bad }` 以及固定别名 `type AliasI64 = ...` / `type AliasWrap<T> = ...`；含 `param 0` 的开类型统一放在泛型探针壳 `fn probe<T>(x: <jennyType>) -> void { }` 中解析与查询。
   - **诚实可信基说明**：15 个三态槽的求值逻辑本身位于 Lean 4 证明核内并由 `slot3_ground_exact` 及 `must/may/exact3_slot_subst_sound` 约束（注：`#print axioms` 审计的是定理对公理的依赖，而非认证可计算函数本身）；唯有 **`renderJennyType` 字符串打印器与 TS 侧固定夹具头属于未进入定理证明的轻型桥接可信基（Bridge TCB）**，靠 A0 小样本逐条核对 + A1 撤回变异守卫受控。
3. **分层有界枚举策略（防组合爆炸）**：
   - 不做深层盲目全排列，按三层确定性生成：① 原子基例与固定夹具实例；② 单层构造器全覆盖（覆盖全部 `STy` 构造分支，含开类型 `param 0`）；③ 双层关键组合网格（引用构造器 × 引用构造器 / 可空 / 切片 / 视图 / `dyn` / `fn` / `T ! E`，含 `phase: "source"` 与 `phase: "inst"`），规模控制在数百格量级（精确格数与耗时在 **A0** 实测后锁定）。

`formal/vectors/f1_predicates.json` 结构示例（采用附录 A.5.1 已实测核实的开类型 `heap T`）：

```json
{
  "schemaVersion": 1,
  "source": "formal/JennyCore/Predicates.lean",
  "predicateCases": [
    {
      "id": "F1-P-001",
      "sty": "heap(param(0))",
      "jennyType": "heap T",
      "typeParams": ["T"],
      "predicates": {
        "isView": "no",
        "treeOnly": "deferred",
        "domainBound": "deferred",
        "arenaStorable": "no",
        "mayContainStrongGc": "deferred",
        "needsDrop": "yes",
        "send": "no",
        "sync": "no",
        "trivialCopy": "no",
        "uniqueMove": "yes",
        "sharedValue": "no",
        "nonView": "yes",
        "nonViewStrict": "yes",
        "boxable": "no",
        "boxableStrict": "no"
      }
    }
  ],
  "matrixCases": [
    {
      "id": "F1-M-001",
      "sty": "opt(gcWeak(scalar(i64)))",
      "jennyType": "gc(weak)? i64",
      "phase": "source",
      "expectedDiag": "E0353"
    },
    {
      "id": "F1-M-002",
      "sty": "arenaMut(slice(scalar(i64)))",
      "jennyType": "arena(mut) []i64",
      "phase": "source",
      "expectedDiag": null
    }
  ]
}
```

#### 3.1.2 消费端与双向棘轮豁免表（`compiler/tools/formal_diff.ts` + `formal_diff.gaps.json`）

1. **逐格比对**：`formal_diff.ts` 复用 [`compiler/tests/predicates/run_tests.ts`](../../../compiler/tests/predicates/run_tests.ts) 的 `lex` + `parseTokens` + `coreOf` + `baseIndex` / `withTypeParams` 入口校验 `predicateCases`，并通过真实检查器（`--allow-vnext` 覆盖尚未放开门禁的构造器良构性检查）校验 `matrixCases`。
2. **双向棘轮豁免表 `compiler/tools/formal_diff.gaps.json`**（人工维护，不放 `formal/vectors/`）：
   ```json
   {
     "gaps": [
       {
         "caseId": "F1-M-001",
         "direction": "compiler_lags",
         "owner": "S2.4",
         "reason": "S2.4-0 已登记 E0353，检查器分支随 S2.4 放开 gc 时落地"
       },
       {
         "caseId": "F1-M-042",
         "direction": "compiler_lags",
         "owner": "D95",
         "reason": "shared(atomic) 标量约束待并发波次收口"
       }
     ]
   }
   ```
   - `direction: "compiler_lags"`：绑定 `docs/ledger/compiler.md` 的 `Dxxx` 或排期切片号（如 `S2.4`）；
   - `direction: "formal_lags"`：规范与编译器已按 [`spec_change_sop.md`](../../rules/spec_change_sop.md) 先行更新，Lean 模型暂未重编同步时，绑定 `docs/ledger/formal.md` 的 `FMxx` 条目放行；
   - **双向棘轮收紧 + 波次出口门禁（关闭 `R3`）**：① 任一豁免项一旦实测两边已一致，`formal_diff.ts` 立即返回非零退出码要求删去过期豁免；② `E42` 摘要行固定打印 `compiler_lags=M, formal_lags=N`，并提供 `--no-formal-lags` 开关；③ 在 `A2` 同批为 [`acceptance_sop.md`](../../rules/acceptance_sop.md) §7“波次出口核对”新增硬门槛——**波次出口时 `formal_lags` 必须清零（确需跨波次延期的须逐条经用户明确批准并在条目注明目标波次）**，防止 `formal_lags` 累积导致预言机空心化。

### 3.2 第二座桥：TLA+ / Lean 场景向量与 `jrt` 运行时套件对接（Wave 2）

针对 Wave 2（`S2.4`–`S2.7`）的运行时协议，**不把运行期回放塞进静态门禁 `E42`**，而是导出场景向量文件至 `formal/vectors/gc_*.json`，统一由 **`compiler/tests/runtime/` 下的 `jrt` 测试套件（归属 `E18`）** 读取执行。为确保可落地且不作过度声称，明确三项设计约束（在 B1 / B3 交接单第 0 步细化具体动作表）：

1. **有限代表轨迹选取策略（抽样一致性，非全图等价）**：
   - TLC 状态图规模可达数万至数十万状态，不导出全量图，也不声称“严格同构”；
   - 通过两组确定性查询导出紧凑轨迹集（每模型约 15–30 条，目标值待实测）：① **正向分支覆盖见证轨迹**（为每类关键协议转移构造诱捕谓词 `¬Witness_k`，由 TLC 最短反例生成最小可达操作序列）；② **故障/冲突边界轨迹**（对应 `REFCOUNT_OVERFLOW`、`KA`/`KB` 冲突回滚、拆除期单次恢复与二次故障升格）。
2. **抽象动作 → `jrt` 驱动映射**：
   - 模型中的有限原子动作（如 `Alloc`, `Clone`, `MoveOwn`, `EnterKA`, `EnterKB_Mut`, `OverwriteEdge`, `WeakUpgrade`, `TeardownStep`, `InjectHookErr`）与 TS 侧 `jrt` 驱动器中的确定性辅助原语一一对应，禁止在驱动器中编写二次推断逻辑。
3. **可观测量断言边界**：
   - 每条轨迹只断言 `jrt` 公开可观测结果：操作返回状态（正常值 / `HandleError` / 预期故障码）、弱引用可升级性、指定对象存活位与域结束后的零残留计数，不耦合内部私有字段名。

### 3.3 `E42`（及运行期向量）变红三向分诊与仲裁协议

当预言机向量与编译器/`jrt` 行为不一致导致门禁变红时，实施线与验收线必须严格执行以下分诊树，**禁止盲目迁就任一侧**：

| 分诊判定（对照现行 `docs/design/specs/`） | 责任归属与登记台账 | 处置动作 |
| :--- | :--- | :--- |
| **1. 编译器 / `jrt` 偏离现行规范**（`formal/` 正确反映规范条文） | [`docs/ledger/compiler.md`](../../ledger/compiler.md)（`Dxxx`） | 本单范围内直接修编译器/`jrt`；若属基线既有且非本单范围（按 `implementation_sop` §4.3 / `acceptance_sop` §5.4），登记 `Dxxx` 并在 `formal_diff.gaps.json` 加 `compiler_lags` 条目 |
| **2. `formal/` 模型偏离现行规范，或规范已拍板更新而 `formal/` 滞后** | `docs/ledger/formal.md`（`FMxx`，随 `A1` 新建并登记于 [`docs/ledger/README.md`](../../ledger/README.md)） | 本机有 `lake`/Java 且同触点时直接修 `formal/` 并 `sync`；若当前单不改 `formal/` 或执行机无形式化工具链，登记 `FMxx` 并在 `formal_diff.gaps.json` 加 `formal_lags` 条目，波次出口前集中清收 |
| **3. 规范条文空白、含糊或跨卷冲突**（两边各有依据） | [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)（`G-xx`） | **立即停单（`NEED_HUMAN`）请用户裁定**（铁律 1）；严禁实施线或验收线自行择一修改代码或模型 |

---

## 4. 融入主线四大管线触点

### 4.1 触点 1：回归门禁 `compiler/tools/regress.ts`（新增 `E42`）

- 在 [`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts) 的 `items` 数组追加：
  ```ts
  ["E42", "形式化预言机差分", () => simple(["tools/formal_diff.ts"])],
  ```
- 同步登记到 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) §1。
- **耗时预算**：纯 Node 内存运行，**目标 < 1.5s（待 A0/A1 实测确认）**，对全量 `regress`（现行实测约 1.5～3 分钟，见 [`implementation_sop.md`](../../rules/implementation_sop.md) §6）几乎无感。

### 4.2 触点 2：统一校验与同步入口 `tools/formal_check.ts`

新增 `tools/formal_check.ts`（遵循 `tools/tsconfig.json`，纯 Node 零第三方依赖，内含 TLC 进程与变异调度，不引入 Python 依赖），对齐主线 `*-check` / `*-sync` 命名惯例：

```text
node tools/formal_check.ts check [--mode <all|lean|tla|static>] [--json <out>]   # 默认子命令 check
node tools/formal_check.ts sync                                                  # 重新导出 formal/vectors/*.json
```

内置 **6 项确定性检查 `X1`–`X6`**（避开形式化模块号 `F0`–`F5` 与设计卡 `FC` 编号，全部失败关闭）：

| 编号 | 检查项 | 覆盖模式 | 判定红线 |
| :---: | :--- | :---: | :--- |
| **`X1`** | **Lean 静态洁净度与向量防手改** | `static` / `lean` / `all` | 扫描 `formal/**/*.lean` 代码区（剥除注释后）：`sorry` = 0、`axiom` 声明 = 0、`native_decide` = 0 |
| **`X2`** | **Lean 全量构建** | `lean` / `all` | `cd formal && lake build` 退出码 0（2026-11-27 实测 21 作业），日志无 `warning:` |
| **`X3`** | **Lean 可执行探针** | `lean` / `all` | `cd formal && lake exe jenny_proto` 退出码 0，输出含 `PROBES PASSED` |
| **`X4`** | **Lean 导出定理完备公理审计** | `lean` / `all` | ① 自动扫描 `formal/JennyCore/*.lean` 全部非 `private` `theorem` 标识符，核对 100% 已列入 `formal/tools/audit_axioms.lean`（防新增定理漏审）；<br>② 执行 `lake env lean formal/tools/audit_axioms.lean`，校验每条定理依赖公理集 $\subseteq \{\text{propext}, \text{Classical.choice}, \text{Quot.sound}\}$（严禁出现 `sorryAx`、`Lean.ofReduceBool`、`Lean.trustCompiler` 或任何自定义公理） |
| **`X5`** | **派生向量零漂移** | `lean` / `all` | 实时运行 `lake exe jenny_proto --dump-f1-vectors` 并与入库 `formal/vectors/f1_predicates.json` 逐字节比对，不一致即失败（提示执行 `node tools/formal_check.ts sync`） |
| **`X6`** | **TLA+ 穷举与撤回变异杀伤**（存在 `formal/tla/*.tla` 时运行） | `tla` / `all` | 由 Node 在临时目录驱动 `tlc2.TLC`：① 全部基准模型退出码 0、0 不变量/死锁违例；② 逐一对临时副本注入内置撤回变异体，**必须 100% 触发预期不变量违例**（任一变异体存活即判不变量空洞，整体失败） |

**环境探查与失败关闭规则（含 TLC 双后端自动选择，2026-11-27 用户拍板）**：
- `lean` 模式探查 `lake`（`PATH` 或 `~/.elan/bin`）；
- `tla` 模式按序自动探查双后端（命令行参数完全兼容）：① 原生单文件可执行程序 `tlc`（环境变量 `TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` 中的 `tlc`，供远端 Linux 编排机使用 `tlc-static` 免装 JVM）；② 本地 JVM + 官方 jar（`java` + 环境变量 `TLA2TOOLS_JAR` 或 `formal/.tools-cache/tla2tools.jar`，供已装 JVM 的本地开发机直接使用）；
- 当对应模式被触发而可用后端缺失时，退出码返回 `1` 并打印两条配置路径说明，**绝不静默跳过返回 0**。

### 4.3 触点 3：`tools/preflight.ts`（含 `hookPreCommit` 分支）与 `spec_change_sop.md`

所有 Git 钩子规则均集中在 [`tools/preflight.ts`](../../../tools/preflight.ts) 内维护（[`tools/githooks/pre-commit`](../../../tools/githooks/pre-commit) 保持纯薄壳不变）：

1. **定义触发路径常量**：
   - `FORMAL_LEAN_PATHS = ["formal/JennyCore/", "formal/Main.lean", "formal/JennyCore.lean", "formal/lakefile.", "formal/lean-toolchain", "formal/tools/"]`
   - `FORMAL_TLA_PATHS = ["formal/tla/"]`
   - `FORMAL_VECTOR_PATHS = ["formal/vectors/"]`
   - 注：仅修改 `formal/README.md`、`formal/docs/` 或 `docs/ledger/formal.md` 纯文档不触发 `lake` / TLC。
2. **`preflight.ts` 新增第 9 项（形式化证明与向量同步门禁）**：
   - 检查 `merge-base(<base>, HEAD)..HEAD` 的变更文件列表：
     - 未命中上述三组路径 → `SKIP`（0 秒开销）；
     - 命中 `FORMAL_LEAN_PATHS` 或 `FORMAL_VECTOR_PATHS`（含 `f1_predicates.json`）→ 运行 `formal_check.ts check --mode lean`（执行 `X1`–`X5`）；
     - 命中 `FORMAL_TLA_PATHS` 或 `gc_*.json` → 运行 `formal_check.ts check --mode tla`（执行 `X6`）；
     - 同时命中 → 运行 `--mode all`。
   - 注意：豁免表 `compiler/tools/formal_diff.gaps.json` 不在 `formal/vectors/` 下，修改豁免表不会误触发 `lake build`，且由 `regress.ts` `E42` 校验台账号合法性与棘轮规则。
3. **`preflight.ts` 的 `hookPreCommit()` 分支（秒级轻检，兼顾未开钩子的兜底）**：
   - 若暂存区命中 `FORMAL_LEAN_PATHS` → 跑秒级 `--mode static`（`X1`：拦截 `sorry` / `axiom` / `native_decide`）；
   - 若暂存区命中 `formal/vectors/*.json` 但未同时暂存任何 `FORMAL_LEAN_PATHS` / `FORMAL_TLA_PATHS` 生成源 → 直接拒绝提交并提示“派生向量禁止直接手改；若是登记差异豁免请改 `compiler/tools/formal_diff.gaps.json`”；
   - 若开发者本地未启用 `core.hooksPath`（如手工直接提交），上述违规会在 G4 / 编排器 `PREFLIGHT` 阶段由 `preflight.ts` 第 9 项（`X1`–`X6`）100% 兜底拦截。
4. **`spec_change_sop.md` 轻量化联动**：
   - 在 [`spec_change_sop.md`](../../rules/spec_change_sop.md) 增加一条检查项：规范变更若触及类型谓词或引用组合矩阵，`E42` 会自动显影差异；实施方可在有 `lake` 环境时同批改 `formal/` 并 `sync`，或在 `formal_diff.gaps.json` 登记一条绑定 `FMxx` 的 `formal_lags` 豁免后先行合入，不阻塞规范/编译器主线节奏。

### 4.4 触点 4：编排器 `tools/orchestrator/`（零重复加码）与研发流程协同

#### 4.4.1 `gates.ts` 事实复用（严格遵守 `acceptance_sop.md` §2.2“严禁层层加码”）

- **`PREFLIGHT` 阶段（含跨阶段状态落盘，关闭 `R5`）**：`runPreflightGate` 执行 `preflight.ts --json <report>` 与 `regress.ts`（含 `E42`）；在删除临时目录前，从 `report` 提取 `formal` 项结果并连同当前实测提交号 `headCommit` 写入 `PreflightGateResult.formal`，由 `state_machine.ts` 经 [`store.ts`](../../../tools/orchestrator/store.ts) 持久化至 `.orchestrator/state/<batch>.json` 的 `TaskRunState.lastPreflightFormal`（跨守护进程重启保留）。
- **`ACCEPTING` 阶段（校验提交号后优先复用，按需重跑）**：
  - 当 `gates.formalCacheUsable` 判定通过——即 `TaskRunState.lastPreflightFormal?.headCommit === tip`，或 `headCommit` 是 `tip` 的祖先、其间无合并提交且改动全在 `docs/orchestrator/` 下（编排器状态迁移自动提交的 `plan.md` 同步，待验源码与 `formal/` 相对 `PREFLIGHT` 树零变化；2026-11-28 用户确认）时，主控**直接复用持久化的 `lastPreflightFormal` 摘要**注入 `AcceptanceFacts.formal`，**绝不在导出副本上重复跑第二遍 `lake build` / TLC**；
  - **仅当**缓存缺失（如脱离 `PREFLIGHT` 人工直验）或 `formalCacheUsable` 不成立（如对齐最新 `develop` 产生了新 Merge commit）且变更触及 `formal/` 时，主控才在合并态导出副本上运行唯一一次 `formal_check.ts` 采集最新事实。

#### 4.4.2 研发四阶段协同表

| 研发阶段 | 形式化线职责 | 具体输入输出 |
| :--- | :--- | :--- |
| **切片前（先行半步）** | 对新存储域/高风险协议（如 `S2.4`–`S2.7`、`S3.x`）先建 TLA+ 协议模型或精简 Lean 定理 | 产出模型源码、撤回变异结果、规范边界预警（有歧义先拍板）及导出向量 |
| **实施单 `STEP0_REVIEW`** | 为结构设计卡与失败关闭清单（`FC`）提供对照基线 | 交接单“必读”链接对应模型；设计卡逐条说明模型关键不变量落到哪处代码 |
| **编码与 `PREFLIGHT`** | 自动化双向对账 | `E42` 检验谓词/矩阵一致性；触及 `formal/` 的单自动过 `X1`–`X6` |
| **独立验收 `ACCEPTING`** | 盲测探针源与语义核查 | 验收线利用形式化边界用例构造五维留出探针；对 `formal/` 任务重点核查**规约忠实度与是否存在同义反复空定理** |

---

## 5. 实战切入点：Wave 2（`S2.4`～`S2.7` GC）协同排期

本设计正式取代原独立分支计划 [`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md) §3.4 `F4` / §3.5 `F5` 的全栈 Lean 解释器方案（及未开工交接单 [`T-20261111-formal-f4-f5.md`](../../../formal/docs/handoff/T-20261111-formal-f4-f5.md)），紧扣 [`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) §5 的 Wave 2 排期（`S2.4-0` 与 `S2.4` 前清障单现已合入，`S2.4` 即将启动）：

| 形式化模块 | 工具轨 | 目标规模（待实测） | 服务主线切片 | 核心建模与非平凡待证性质 | 对主线的可执行交付 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`F1` 预言机差分桥**（`formal_diff.ts` + `f1_predicates.json`） | Lean 4 → JSON → Node | 目标 ~250 行 TS（待实测） | **全主线（立即生效）** | 13 项三态类型谓词（含 `strictParams` 双口径共 15 槽 + 两条代入健全性定理）+ 引用组合矩阵（含 `E0353`、`E0327`、`E0323`、`E0331`） | `regress.ts` **`E42`** 常驻对比；`S2.4` 放开 `gc` 时直接消解 `E0353` 的 `compiler_lags` 豁免项 |
| **`GcRcGuard.tla`** | TLA+ / TLC + Node 变异驱动 | 目标 ~180 行 TLA+ + 5 刀变异（待实测） | **`S2.4` & `S2.5`** | ① 有向图 `rc` 步进守恒（含 `own` 零计数移交与 `rc == 0` 级联释放）；<br>② `RC_MAX` 溢出原子回滚（`REFCOUNT_OVERFLOW`）；<br>③ 共享路径“最后 `gc` 对象 $O$” `KA` 保活抗别名覆写 + `KB` 读写冲突原子回滚（`RUNTIME_BORROW_VIOLATION`）；<br>④ 可空窄化引理 W 与 C15 弱表失效 | ① `S2.4`/`S2.5` 第 0 步设计卡不变量核对表；<br>② 导出代表见证与冲突轨迹 `gc_rc_guard_traces.json` 供 `tests/runtime/`（`E18`）消费，配合锁死 `Q9` 的 `KA`/`KB` 撤回变异 |
| **`GcCycleAudit.lean`** | Lean 4（异构图精简定理） | 目标 ~350–500 行（待实测） | **`S2.6`**（`backend/lower/` 四项审计） | **消除算术同义反复，分离步进维护与标记可达性**：<br>① 在含 `GcObj`、`UniqueBox`（`heap`）、`HandleSlot`（`Live`/`Deferred` 第 5 类复合根）的**异构多域图步进语义**下，独立维护 `rcField : GcId → Nat`（非按入度定义），证明步进守恒定理 `rc_step_preserves_cross_domain_indegree`；<br>② 结合类型描述符 `traceStep` 闭包 $M$，证明**跨堆环充要判据** `audit_equation_characterizes_unreachable_cycles`：未标记集 $U = \text{LiveGc} \setminus M$ 满足计数方程当且仅当 $U$ 从一切真实根（含栈槽与经 `heap`/`Deferred handle(own)` 桥接的跨堆强路径 `gc → heap/handle(own) → gc`）均不可达，且漏根/漏扫 `Deferred` 槽必使某 $o \in U$ 严格不平衡；<br>③ 证明 `unroot_after_drop_necessary_and_sound`（析构钩子触发 `AllocGC` 安全点时防提前清扫，反序必有双释反例） | 为 `S2.6` 四项独立审计判据提供**经机器验证的数学规约**（注：TS 审计器实现本身仍靠导出正反异构图样例 `gc_cycle_audit_cases.json` 与 `S2.6` 故障注入套件检验） |
| **`GcTeardownK7.tla`** | TLA+ / TLC + Node 变异驱动 | 目标 ~160 行 TLA+ + 4 刀变异（待实测） | **`S2.7`**（后备追踪与域结束 `K7`） | ① 域结束第 2–7 步（含句柄表 `Destroying → Drained` 与 `Deferred`）单次可恢复故障从续点恢复、零双释零重做；<br>② 拆除期二次故障确定性升格 `FAULT_DURING_TEARDOWN`；<br>③ `rc_only` 跳过 2.2 步、第 5 步报 `GC_CYCLE_LEAK_DETECTED` | 导出故障注入序列 `gc_teardown_k7_vectors.json` 供 `tests/runtime/`（`E18`）驱动，对齐 35 号 `A13-R` `M5` 8 条（`R2, R3, R5, R6, R7, R9, R10, R11`） |

---

## 6. 分阶段实施计划（在 `S2.4` 开工前先行实测跑通全流程）

> **基线独立验收前置（关闭 `R4`，遵守铁律 6）**：[`T-20261127-formal-f1-sync`](../../../formal/docs/log/tasks/T-20261127-formal-f1-sync.md)（`df987bba`）当前状态为“🔎 自检通过，待独立验收”。在 `A1` 将 `F1` 导出向量正式接入主线 `regress.ts` `E42` 合入 `develop` 前，**必须先完成对 `df987bba` 的独立验收**（可单独派一轮轻量独立验收，或作为 `A1` 独立验收的显式前置核查项一并出验收结论，严禁未经独立核实的自检模型直接升为主线门禁）。

### 阶段 A：可行性探针、主线管线融合与 `F1` 活合同闭环（`S2.4` 开工前跑通）

| 子切片 | 改动范围 | 核心交付与验证红线 |
| :---: | :--- | :--- |
| **`A0`：桥接可行性与良构/开类型合同对账探针**（A1 编码前必做预验证） | 基于附录 A.5.1 复现脚本扩展至代表性闭合与开类型 `STy`（含 `Vec<[]i64>` / `Vec<T>` 良构边界核查，落实 `R8`），实测结果写入 A1 计划 | ① 先对照规范界定良构边界（`predicateCases` 仅收良构类型，不良构形态归 `matrixCases`），交付**“15 槽 × 闭合/开类型极性合同与编译器实测对账表”**并按 §3.3 分诊；<br>② 跑通 `renderJennyType` + 固定夹具声明合成零歧义；<br>③ 实测百格进程内解析/检查耗时，锁定 A1 枚举规模与 `E42` 耗时阈值 |
| **`A1`：`F1` 分极性三态定理 + 派生向量 + `E42` 门禁**（前置：`df987bba` 独立验收通过 + `A0`） | `formal/Main.lean`、`formal/JennyCore/Predicates.lean`（增 `Pred3`/`Storage5`、`slot3_ground_exact`、`must/may/exact3_slot_subst_sound` 与导出打印）、`formal/tools/audit_axioms.lean`、`formal/vectors/f1_predicates.json`、`compiler/tools/formal_diff.ts`、`compiler/tools/formal_diff.gaps.json`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/formal.md`、`docs/ledger/README.md` | ① 四组新定理通过零非标公理审计，导出输出与入库 JSON 逐字节一致；<br>② 全量 `regress.ts` 含 `E42` 全绿（打印 `compiler_lags` / `formal_lags` 计数），记录提交态实测格数与秒数；<br>③ 3 刀撤回变异（篡改 `predicates.ts`、篡改 `f1_predicates.json`、保留已消解豁免项）`E42` 均精准变红 |
| **`A2`：`formal_check.ts` 接入 `preflight` / `gates` / `store` 与治理文档收口** | `tools/formal_check.ts`（含 TLC 双后端探测）、`tools/preflight.ts`（第 9 项 + `hookPreCommit`）、`tools/orchestrator/{gates,store,state_machine,types,prompts}.ts`、`tools/tests/` 单测、`MEMORY.md` §1、`AGENTS.md` §2、`docs/rules/{spec_change_sop,acceptance_sop}.md`（含 §7 波次出口 `formal_lags` 清零门槛）、`formal/README.md`、旧 `F4`/`F5` 停止标记、`docs/design/tools/agent_orchestrator_design.md` | ① 经真实 CLI 入口与真实壳脚本 `git commit` 实测钩子（协作规范 §4 第 5 条）；<br>② 验证未触及 `formal/` 时 0 秒跳过、`store.ts` 跨重启持久化 `lastPreflightFormal` 在 `ACCEPTING` 快进态零重复构建、缺环境时失败关闭；<br>③ `npm --prefix tools run typecheck` + `tools/tests/` 全绿 |

### 阶段 B：Wave 2 GC 实战形式化（`B1` 在 `S2.4` 开工前先行实测跑通）

| 子切片 | 时机（相对主线，2026-11-27 用户拍板） | 核心交付 |
| :---: | :--- | :--- |
| **`B1`：`formal/tla/GcRcGuard.tla`** | **在 `S2.4` 开工前与阶段 A 一并先行实测跑通**，提前对 `S2.4`（统一 `rc`、`REFCOUNT_OVERFLOW`、C15 弱表）与 `S2.5`（`KA`/`KB` 冲突回滚）兑现形式化先行验证并跑顺端到端管线 | 第 0 步先定轨迹选取与动作映射表；TLC 穷举 0 违例 + 撤回变异 100% 杀伤 + 导出 `gc_rc_guard_traces.json` |
| **`B2`：`formal/JennyCore/GcCycleAudit.lean`** | 在 `S2.6` 结构设计卡评审前落地 | 异构图步进守恒、跨堆环充要判据与“先析构后摘根”定理零 `sorry` 通过 `X1`–`X5`，导出 `gc_cycle_audit_cases.json` |
| **`B3`：`formal/tla/GcTeardownK7.tla`** | 在 `S2.7` 开工前落地；第 0 步先定故障注入动作映射表 | TLC 穷举 0 违例 + 撤回变异 100% 杀伤 + 导出 `gc_teardown_k7_vectors.json` 对齐 `M5` 8 条 |

---

## 7. 拍板结论（Q1–Q7，2026-11-27 用户定）

2026-11-27 用户审阅确认，**Q1–Q7 全部拍板落锤**（其中 Q1/Q3 明确采用免 JVM 静态 `tlc` 与本地 JVM 双后端兼容方案，Q5 明确在 `S2.4` 前先行实测跑通形式化流程）：

| 编号 | 决策项 | 已拍板现行结论（2026-11-27） | 原备选方案（未采纳） |
| :---: | :--- | :--- | :--- |
| **Q1** | **日常门禁与跨机工具链策略** | ✅ **`E42`（纯 Node 消费冻结向量）全环境必跑 + 改 `formal/` 时由纯 Node 的 `formal_check.ts` 驱动 `lake`（Lean 轨）与双后端 TLC（优先查免 JVM 静态二进制 `tlc`，远端 Linux 主机直接放二进制免装 JVM；回退查本地 `java -cp tla2tools.jar`，本机已装 JVM 直接用），缺工具则失败关闭** | 所有切片都跑 `lake build`，或强制远端编排机安装 JVM |
| **Q2** | **`pre-commit` 钩子粒度与验收持久化复用** | ✅ **在 `preflight.ts` `hookPreCommit` 中，触及 `formal/` 仅跑秒级 `--mode static`，完整 `X1`–`X6` 由 `preflight` 第 9 项执行并经 `store.ts` 持久化提交号与摘要，`ACCEPTING` 核对提交号一致（或其间无合并提交且仅含 `docs/orchestrator/` 同步提交，2026-11-28 补充确认）时直接复用不重跑** | `pre-commit` 直接跑完整 `lake build` + TLC，或 `ACCEPTING` 无条件重跑第二遍 |
| **Q3** | **Wave 2 双轨建模边界与旧 `F4`/`F5` 处置** | ✅ **采用 TLA+/TLC（`GcRcGuard` / `GcTeardownK7` 状态机协议，双后端免强绑 JVM）+ Lean 4（异构图精简定理 `GcCycleAudit` + `F1` 代数）双轨方案；正式作废原 [`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md) §3.4 `F4` / §3.5 `F5` 全栈 Lean 解释器计划及未开工单 `T-20261111-formal-f4-f5`** | 按旧计划全用 Lean 4 写 `F4`/`F5` 整机操作语义 |
| **Q4** | **`formal/docs/` 目录收口与只读例外** | ✅ **既有 `formal/docs/` 原样只读保留作历史存档（唯一受控例外：在旧计划与 `T-20261111-formal-f4-f5.md` 卷首加一行作废指引）；新任务统一走顶层 `docs/handoff/`、`docs/log/tasks/`、`docs/tests/`、`docs/ledger/`（含新建 `docs/ledger/formal.md`）** | 继续在 `formal/docs/` 维护第二套任务目录 |
| **Q5** | **推进顺序：`S2.4` 前形式化先行跑通全流程** | ✅ **趁 `S2.4` 开工前先行实测，把阶段 A（`df987bba` 独立验收 + `A0` → `A1` → `A2`）与 `B1`（`GcRcGuard.tla`）整条形式化管线和首个 GC 协议模型先跑通，让形式化真正领先于 `S2.4` / `S2.5` 编码** | 等 `S2.4` 启动后再串行补建形式化管线 |
| **Q6** | **`formal` 线的项目治理定位变更** | ✅ **将 `formal` 由原“独立验证线，非主线门禁”正式升格为“主线派生预言机（Derived Oracle）与高风险协议前置验证线”（通过 `E42` 与双向豁免表进入主线门禁），在 `A2` 同批更新 `MEMORY.md` §1 与 `formal/README.md`** | 维持“非主线门禁”，脚本只作人工按需运行 |
| **Q7** | **`E42` 变红三向分诊、双向豁免与波次出口清收** | ✅ **采纳 §3.3 三向分诊规则：规范为唯一真值源；编译器滞后绑 `Dxxx`/切片号记 `compiler_lags`，`formal` 滞后绑 `FMxx` 记 `formal_lags`（允许常规规范+编译器单不改 Lean 先行合入），规范歧义绑 `G-xx` 停单 `NEED_HUMAN`；双向棘轮收紧，且波次出口核对（`acceptance_sop` §7）要求 `formal_lags` 清零或经用户批准延期** | 单向豁免强制每次改规范同批改 Lean，或无出口清收任由 `formal_lags` 累积 |

---

## 附录 A：独立评审意见（2026-11-27，claude-code）

> **评审基线**：`develop` @ `cca79a64`；文中引用的代码、诊断码、计划条目已逐项对照仓库核实。
> **结论**：**方向认可，修订后再拍板。** 活合同（冻结向量）、Lean / TLA+ 按问题域分工、未触及 `formal/` 时零开销这三点成立；但 M1–M3 三条结构性缺口会改变项目治理口径，M4–M5 两条可行性问题会在 A1 落地时卡住。
> **处置口径**：本附录不改动正文；作者线按条目修订正文后，在下表“处置”列逐条回填（已修订 / 不采纳 + 理由 / 转拍板项）。

### A.1 Major（拍板前需修订）

| 编号 | 问题 | 依据 | 建议 | 处置 |
| :---: | :--- | :--- | :--- | :--- |
| **M1** | **形式化线升为主线硬门禁这一定位变更未列为拍板项。** `E42` 进 `regress` 后，`formal` 事实上成为主线门禁；Q1 只问环境策略，未问定位本身 | [`MEMORY.md`](../../../MEMORY.md) §1 现行口径：“独立验证线，非主线门禁；报出的主线问题由验收线核实后才登记台账” | 新增 **Q6**（formal 定位变更为主线门禁），拍板后同批修订 `MEMORY.md` §1 与 [`formal/README.md`](../../../formal/README.md) | **已修订并转拍板项 Q6**：在 §1.1 第 1 条点明治理定位变更背景，在 §7 新增 **Q6**，明确拍板后于 `A2` 同批更新 `MEMORY.md` §1 与 `formal/README.md` |
| **M2** | **向量地位错位，且缺 `E42` 变红的分诊规则。** §2.2 把 `formal/vectors/` 定为“单一真值源生成物，地位等同 `index.gen.ts`”，§3.1 称向量“完全源自已证定理”；但 Lean 模型是对规范的一种形式化解读，不是规范。`E42` 变红时可能是 Lean 错、编译器错或规范歧义，正文默认以 Lean 为准 | 铁律 1、2；Lean 侧自身出错的先例：`a002af06`（修正 Lean 侧 `E0323` / `E0302` 码）、`df987bba`（修复规范漂移） | 向量改定位为“派生预言机”，不称真值源；新增 **Q7 / 分诊协议**：三种成因分别登记哪本台账（`docs/ledger/compiler.md` / `spec_gap_ledger.md` / formal 侧）、由谁仲裁，规范歧义一律请用户裁定 | **已修订并转拍板项 Q7**：全文将向量改定位为“派生预言机（Derived Oracle）”，重申规范为唯一真值源（§1.2 原则 1、§2.2）；新增 **§3.3 三向分诊协议**与 `docs/ledger/formal.md`（`FMxx`），列入 **Q7** |
| **M3** | **规范变更与 Lean 强耦合，与原则 3“零拖慢”冲突。** 按 `spec_change_sop` 同批切换规范、编译器、语料后，若 Lean 未同步，`E42` 必红；而 `f1_known_gaps.json` “只减不增”且只豁免“编译器落后于 Lean”一个方向，导致每次触及谓词 / 组合矩阵的规范变更都被迫同批改 Lean，并在有 `lake` 的机器上重新 sync | [`spec_change_sop.md`](../../rules/spec_change_sop.md)、铁律 3；本文 §1.2 原则 3、§3.1.2 第 3 条 | 二选一：① `spec_change_sop` 增加“formal 影响”项并写明承担方与环境；② 允许以台账号登记反方向的“Lean 待追”豁免，同样适用棘轮收紧 | **已修订（①+② 结合）**：在 §1.2 原则 3、§3.1.2 与 §4.3 第 4 条同时引入双向棘轮豁免表 `compiler/tools/formal_diff.gaps.json`（支持 `compiler_lags` 与绑定 `FMxx` 的 `formal_lags`）及 `spec_change_sop.md` 联动条款，并入 **Q7** |
| **M4** | **三态与布尔不对齐。** 编译器谓词返回 `"yes" \| "no" \| "deferred"`，JSON 13 项均为布尔；STy 的 `param`、`alias0` / `alias1` 正是产生 `deferred` 的情形，正文未定义比对规则 | [`predicates.ts:43`](../../../compiler/src/verify/predicates.ts#L43)（`PredAnswer`）；[`run_tests.ts:360`](../../../compiler/tests/predicates/run_tests.ts#L360) 起的 `deferred` 断言 | 向量字段改三态（或增加 `deferred` 字段），并规定 Lean 侧对应语义（如对含形参的类型求“所有代入下一致”或标未定） | **已修订**：在 §3.1.1 按 `predicates.ts` 真实签名将 JSON 拆为 8 项 `triPredicates`（`"yes" \| "no" \| "deferred"`，含 `param` 包络求值 `evalTri` 与 `AliasEnv` 展开）和 5 项 `boolPredicates`，并在 `A0` 实测核验 |
| **M5** | **STy → Jenny 类型的转换难度被低估。** ① `Predicates.lean` 目前没有任何 STy → Jenny 表面语法的打印函数，需新写；② `STy.struct (hook : List Effect) (fields : STy)` / `enum` 是匿名抽象结构，喂给编译器须合成带 `drop` 钩子的具名声明，`param` / `alias` 还需泛型与别名声明上下文；③ 打印器与声明合成器不在证明范围内，是新增可信基，“杜绝二次漂移”表述过强；④“经过 `#print axioms` 认证的求值函数”概念不准：`#print axioms` 审计定理的公理依赖，不认证可计算函数，向量可信度来自“与定理共用同一定义”；⑤ 用例生成策略（枚举深度、组合规模）未定，`predicateCases` 规模与耗时预算均无依据 | [`Predicates.lean:37–77`](../../../formal/JennyCore/Predicates.lean#L37)（`STy`）；组合矩阵已有可计算诊断 `PDiag`（`Predicates.lean:694–830`），矩阵导出可行 | A1 前先做小型可行性验证：选 8–10 个类型（含 `struct` / `enum` 带钩子、`param`、`alias`）打通“打印器 + 声明合成 + 三态映射”并实测耗时，再定向量规模与预算；正文改写 ③④ 的表述 | **已修订**：①② 明确 `renderJennyType` 与 TS 固定夹具头（`PlainS`/`DropS`/`PlainE`/`DropE`/泛型壳/别名）；③④ 修正 `#print axioms` 表述并坦诚界定轻型桥接可信基（Bridge TCB）；⑤ 明确三层有界枚举并在 §6 增设前置切片 **`A0`**（列入 **Q5**） |
| **M6** | **TLA+ → `jrt` 向量桥（§3.2）只有一句话。** TLC 不直接导出可回放的全量轨迹；轨迹选取策略、抽象状态（`rc` 值、守卫栈）到 `jrt` 操作与观测量的映射均未设计；轨迹回放只能做到“抽样一致”，“严格同构”属过度声称。另：§2.1 图示 `E42` 同时比对 `jrt`，§3.2 又写由 `compiler/tests/runtime/` 读取，归属矛盾 | 本文 §2.1、§3.2 | B1 / B3 交接单前补“轨迹选取 + 状态映射 + 观测量”设计；统一 `jrt` 向量的消费方；删去“严格同构” | **已修订**：修正 §2.1 架构图，明确 `E42` 只管静态向量、`gc_*.json` 统一归 `tests/runtime/`（`E18`）消费；删去“严格同构”改为抽样一致性；在 §3.2 补齐轨迹选取（诱捕见证 + 冲突边界）、动作映射与公开观测量三项设计约束 |
| **M7** | **`GcCycleAudit` 定理①有同义反复风险。** 若 `rc` 定义为“全部强入边计数”，则“`rc = inEdges(U, o)` ⇔ 无 U 外强入边”是直接算术结论，正与 §4.4.1 要求验收线防范的“同义反复空定理”同类。且“证明 `S2.6` 审计不误报不漏报”超出单条 Lean 定理的能力（审计实现在 TS，需另建桥） | 本文 §5 表 `GcCycleAudit.lean` 行、§4.4.1 | 目标定理改为有实质内容的命题：跨堆环（`gc ↔ heap/handle(own) ↔ gc`）下“入边”的计法、“闭合垃圾 ⇔ 不可达”；“不误报不漏报”改为“为审计判据提供已证规格”，并说明到 TS 实现的桥（向量或故障注入模板） | **已修订**：在 §5 重构 `GcCycleAudit.lean` 为异构图（`GcObj` + `UniqueBox` + `Live/Deferred HandleSlot`）步进维护层与 `traceStep` 追踪层分离的两步非平凡定理，删去越界声称，改为“提供已证数学规约 + 导出 `gc_cycle_audit_cases.json` 供 TS 审计单测消费” |

### A.2 Minor

| 编号 | 问题 | 建议 | 处置 |
| :---: | :--- | :--- | :--- |
| **N1** | 未实测数字未标“目标值（待实测）”（铁律 7）：`E42` 在 §1.2 写“< 1 秒”，§4.1 与 A1 写“< 1.5 秒”，自相矛盾；“20–40 秒”“20+ 秒”“~180 行 / 5 刀”等亦无实测（`regress` 1.5～3 分钟有 [`implementation_sop.md`](../../rules/implementation_sop.md) §6 出处，可保留） | 统一一个数，全部标“目标值（待实测）” | **已修订**：`E42` 统一为“目标 < 1.5s（待 A0/A1 实测）”，未实测模型行数、变异数与轨迹数全部标明“目标值（待实测）”，删去无实测的“20–40 秒”估算 |
| **N2** | 编号撞名：`formal_check` 检查项 F1–F6 与形式化模块 F0 / F1 / F2 同名（“F1 静态洁净度” vs “F1 谓词”），正文已混用（如“`F1` 差分桥”） | 检查项改名（如 `X1`–`X6`），并避开 SOP 已占用的 `FC`（失败关闭清单） | **已修订**：`formal_check.ts` 六项检查统一改名为 **`X1`–`X6`**，与形式化模块 `F0`–`F2` 及设计卡 `FC` 完全隔离 |
| **N3** | `f1_known_gaps.json` 必须手写，却放在被定为“生成物禁手改”的 `formal/vectors/`；pre-commit“仅改 vectors 即拦截”会误伤它 | 豁免表移出 `formal/vectors/`（如 `compiler/tools/` 或 `formal/gaps/`） | **已修订**：迁至 `compiler/tools/formal_diff.gaps.json`（与同目录 `skip_gate.known.json` 等一致），保持 `formal/vectors/` 100% 纯导出目录 |
| **N4** | 入口命名不一致：§2.1 图与 §4.3 写 `formal-sync`，§4.2 只有 `--sync`；`--mode vectors` 定义了但无调用方 | 按 `*-sync` / `*-check` 惯例统一入口名，删去或用上 `vectors` 模式 | **已修订**：统一为 `node tools/formal_check.ts check [--mode <all\|lean\|tla\|static>]` 与 `node tools/formal_check.ts sync` 两个子命令，删去无调用方的 `vectors` 模式 |
| **N5** | 原则 4 的“零 `ofReduceBool`”未落到检查项：F1 只扫 `sorry` / `axiom` | 在 F4 公理白名单写明 `Lean.ofReduceBool`（`native_decide` 同理）必须为 0；明确“导出核心定理”清单的维护方 | **已修订**：在 `X1` 增扫 `native_decide`，在 `X4` 明写拦截 `sorryAx` / `Lean.ofReduceBool` / `Lean.trustCompiler`，并规定 `X4` 自动扫描 `formal/JennyCore/*.lean` 非 `private` `theorem` 全集防止 `audit_axioms.lean` 漏登 |
| **N6** | TLA+ 轨新增 Java + Python（`run_tlc.py`）两个运行时依赖；Q1 只提 Lean / Java，未提 Python；与 `tools/` 零第三方依赖、Windows 编排机的口径不一致 | `run_tlc` 改用 Node 实现并并入 `formal_check.ts`，Q1 补列 Python（若保留） | **已修订**：取消 `run_tlc.py`，TLC 进程与变异注入全部用纯 Node TypeScript 内置于 `tools/formal_check.ts`，消除额外 Python 依赖（同步更新 §1.2、§2、§4.2、Q1） |
| **N7** | 现有 [`tools/githooks/pre-commit`](../../../tools/githooks/pre-commit) 只是 `preflight.ts --hook pre-commit` 的壳，规则在 `preflight.ts`；§4.3 第 3 条写成钩子内逻辑。另用户提交不走钩子（`core.hooksPath` 有意缺省） | 新规则写进 `preflight.ts` 的 hook 分支；注明“拦截手改”由 preflight 第 9 项兜底 | **已修订**：在 §4.3 明确规则写在 `preflight.ts` 的 `hookPreCommit()` 内（壳脚本不变），并注明未启用 `core.hooksPath` 时由 `preflight.ts` 第 9 项兜底拦截 |
| **N8** | §4.4.1 在 `ACCEPTING` 重跑 `formal_check`，而同一提交已在 `PREFLIGHT` 跑过，与 [`acceptance_sop.md`](../../rules/acceptance_sop.md) §2.2“严禁层层加码”冲突 | 复用 `PREFLIGHT` 的 JSON 报告（提交态一致时），或写明在导出副本重跑的必要性 | **已修订**：§4.4.1 与 Q2 改为默认直接复用 `PREFLIGHT` 的 JSON 报告，**仅当** `ACCEPTING` 对齐基准产生新合并提交且合并双侧触及 `formal/`（或脱离 `PREFLIGHT` 人工直验）时才补跑一次 |
| **N9** | Q3 推荐方案实际意味着放弃 [`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md) 中的 F4 / F5 与交接单 `T-20261111-formal-f4-f5.md`，正文未明说 | Q3 写明“原 F4 / F5 计划作废”；拍板后在原计划加停止标记（`formal/docs/` 只读口径下以 Q4 的例外处理或在本文登记） | **已修订**：在 §5、§6 `A2` 及 **Q3 / Q4** 明写旧 `F4`/`F5` 全栈 Lean 计划与 `T-20261111-formal-f4-f5.md` 作废，并以 Q4 唯一受控例外在 `A2` 给两份旧文卷首加停止标记 |
| **N10** | 引用支撑不足：① §1.1 第 3 条引 [Vx 调研](../../research/vx_language_survey.md) §6 证明“百行级 TLA+ 秒级穷举更合适”，但 §6.1 只说 Vx 组合使用 Lean 与 TLA+；② “`F1` 累计 4 处规范漂移”在 `formal/docs/log/tasks/T-20261127-formal-f1-sync.md` 中无数字出处 | 改为有出处的表述，或删去 | **已修订**：① §1.1 第 1 条改为逐项点名 `T-20261127-formal-f1-sync.md`“做了什么”第 2 节记录的四项具体变更；② §1.1 第 3 条区分 Vx 调研事实（Lean + TLA+ 组合加变异脚本）与针对 Jenny 的工程取舍推导 |
| **N11** | 本设计任务 `T-20261127-formal-pipeline-design` 在 `docs/log/tasks/` 与 `formal/docs/log/tasks/` 均无任务日志（铁律 10） | 补任务日志 | **已修订**：同批补建 [`docs/log/tasks/T-20261127-formal-pipeline-design.md`](../../log/tasks/T-20261127-formal-pipeline-design.md)，完整记录起草、评审与 `v2` 修订 |

### A.3 建议修订路径

1. 补拍板项 **Q6**（formal 定位变更为主线门禁）与 **Q7**（`E42` 变红的分诊与仲裁规则），对应 M1、M2。
2. A1 前做可行性验证：8–10 个类型打通“打印器 + 声明合成 + 三态映射”并实测耗时，再定向量规模与预算，对应 M4、M5、N1。
3. 在 `spec_change_sop` 加 formal 影响项，或开放反方向“Lean 待追”豁免，对应 M3。
4. B1 / B3 交接前补轨迹选取与状态映射设计；B2 改写目标定理，对应 M6、M7。


### A.4 `v2` 定点复核（2026-11-27，claude-code，基线 `develop` @ `19c386ce`）

> **结论**：**M1、M2、M3、M5、M6、M7 与 N1–N11 已关闭**（处置列与正文一致；附录 A 原文核对为除“处置”列外零改动；新引用 `hookPreCommit`（[`preflight.ts:802`](../../../tools/preflight.ts#L802)）、`skip_gate.known.json` / `soundness_matrix.known.json`、`E18` = `tests/runtime/jrt_tests.ts`、三条已证定理名、`acceptance_sop` §5 第 4 条均已核实存在）。**M4 未关闭**，另有 5 条新问题；R1、R2 需在 `A0` 前修正，其余可在 A1 / A2 交接单中落实，**不阻塞 Q1–Q7 拍板**。

| 编号 | 问题 | 依据 | 建议 | 处置 |
| :---: | :--- | :--- | :--- | :--- |
| **R1**（Major，M4 未关闭） | §3.1.1 称 `trivialCopyType` / `uniqueMoveType` / `sharedValueType` / `nonViewType` / `boxableType` 五项“返回 `boolean`”，据此拆出 `boolPredicates`。**与代码不符**：五项均返回 `PredAnswer`（`"yes" \| "no" \| "deferred"`），`nonViewType` / `boxableType` 还带 `strictParams` 参数改变开类型结果 | [`predicates.ts:778–832`](../../../compiler/src/verify/predicates.ts#L778) | 13 项统一三态，删去 `boolPredicates` 分栏与“按保守语义对齐”的含糊表述；`nonView` / `boxable` 写明比对时 `strictParams` 取值 | **已修订**：§3.1.1 删去 `boolPredicates`，13 项全部统一为三态 `PredAnswer`，并将 `nonView` / `boxable` 按 `strictParams = false \| true` 显式拆出 `nonView`/`nonViewStrict` 与 `boxable`/`boxableStrict` 共 15 个三态槽 |
| **R2**（Major） | `evalTri` 用有限代表基例集 $B$ 判定开类型：$B$ 上恒真即输出 `"yes"`。① 有限采样不蕴含“对所有 `T` 成立”，$B$ 漏掉区分性实参时会给出错误的 `"yes"` / `"no"`；② 其语义（“采样下取值是否变化”）与编译器 `deferred`（“结构上依赖未定形参”）不是同一概念，二者不一致时 `E42` 误红且分诊无依据；③ `evalTri` 未列入 Bridge TCB 说明 | 本文 §3.1.1 第 1 条、第 2 条“诚实可信基说明” | 二选一：① `evalTri` 按 `.param` 做结构化符号求值，并补一条已证定理（`evalTri P t = yes → ∀ σ, P (subst σ t) = true`，`no` 同理）；② 保留采样实现但列入 Bridge TCB，并在 A0 逐条核对开类型格与编译器 `deferred` 的对应 | **已修订（采纳方案 ①）**：放弃有限采样 `evalTri`，在 `Predicates.lean`（`A1`）直接定义结构化 Kleene 三态 `Pred3` 与 5 态存储格 `Storage5`（含 `.paramUnknown`），并补证 `pred3_ground_exact` 与代入健全性定理 `pred3_subst_sound` 纳入 `X4` 公理审计 |
| **R3** | `formal_lags` 的“波次出口统一清收”无任何门禁落点：`formal_diff.ts` 只在两边一致时报过期，`formal_lags` 条目可无限累积，预言机逐步失效而 `E42` 一直是绿的 | 本文 §1.2 原则 3、§3.1.2、§3.3 第 2 行；[`acceptance_sop.md`](../../rules/acceptance_sop.md) §7 波次出口核对 | A2 同批在 `acceptance_sop` §7 加一项“`formal_lags` 清零或逐条经用户延期”；`E42` 输出 `formal_lags` 计数供出口核对引用 | **已修订**：§3.1.2、§6 `A2` 与 **Q7** 增补 `E42` 摘要固定输出 `formal_lags` 计数 + `--no-formal-lags` 开关，并在 `A2` 同批写入 `acceptance_sop.md` §7 波次出口清零门槛 |
| **R4** | 预言机基线本身未验收：`F1` 对齐单 [`T-20261127-formal-f1-sync`](../../../formal/docs/log/tasks/T-20261127-formal-f1-sync.md)（`df987bba`）状态仍为“自检通过，待独立验收”，A1 即从该模型导出冻结向量并接入主线门禁（铁律 6） | 该任务日志卷首状态行 | 把“`df987bba` 独立验收通过”列为 `A0` / `A1` 前置条件，写入 §6 与 Q5 | **已修订**：在 §6 卷首、`A1` 前置条件与 **Q5** 明确写入“`df987bba` 必须先通过独立验收，方可将导出向量合入主线 `E42`”（遵守铁律 6） |
| **R5** | §4.4.1 `ACCEPTING` 复用“`PREFLIGHT` 阶段缓存的 `formal` 实测摘要”，但现行 `runPreflightGate` 把报告写在 `mkdtemp` 临时目录，`PreflightGateResult` 不含 formal 字段，两阶段之间（含守护进程重启）没有持久化通道 | [`gates.ts:50–75`](../../../tools/orchestrator/gates.ts#L58)；本文 §6 `A2` 改动范围 | `A2` 改动范围补 `tools/orchestrator/store.ts`（或任务状态文件），`PreflightGateResult` 增 `formal` 摘要与实测提交号；复用前核对提交号一致 | **已修订**：§4.4.1、§6 `A2` 与 **Q2** 补齐 `store.ts` / `state_machine.ts` 持久化通道（`TaskRunState.lastPreflightFormal` 存摘要与 `headCommit`），`ACCEPTING` 核对 `headCommit === tip` 后复用 |
| **R6**（排期建议） | `S2.4-0` 与 `S2.4` 前清障单已合入，`S2.4` 即将启动；按 Q5 串行（A0 → A1 → A2 → B1），`GcRcGuard.tla` 大概率赶不上 `S2.4` / `S2.5` 第 0 步，“先行半步”落空。B1 与 A0–A2 无文件重叠 | 本文 §6 阶段 B `B1` 时机列、Q5；[`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) §5 | Q5 改为 A 线（A0 → A1 → A2）与 B1 并行，B1 只要求先于 `S2.5` 第 0 步落地；B1 的向量接入 `E18` 可等 A2 | **已修订**：§6 与 **Q5** 改为 **A 线（`df987bba` 验收 + `A0→A1→A2`）与 `B1`（`GcRcGuard.tla`）双线并行**，`B1` 先于 `S2.5` 第 0 步交付不变量与轨迹，待 `A2` 合入后挂入 `E18`/`X6` |


### A.5 `v3` 定点复核（2026-11-27，claude-code，基线 `develop` @ `cfb2780c`）

> **结论**：**R1、R3、R4、R5、R6 已关闭**（`TaskRunState`、`.orchestrator/state/<batch>.json` 持久化通道已核实存在；`A2` 范围、Q2 / Q5 / Q7 与正文一致）。**R2 的方向（结构化求值 + 已证定理）正确，但定理形式与编译器真实语义冲突**，另发现 §3.1.1 示例与编译器实测不符，合并为 R7。R7 须在 `A0` 前改正，**不阻塞 Q1–Q7 拍板**（属 A0 / A1 交接单的技术口径）。
>
> **实测方法**：在 `develop` @ `cfb2780c` 上用 `run_tests.ts` 同一入口（`lex` + `parseTokens` + `coreOf` + `baseIndex` / `withTypeParams`），对 `fn probe<T>(x: <ty>)` 逐项调用 13 个查询函数（`nonView` / `boxable` 各取 `strictParams = false / true`）。

| `ty` | `isView` | `needsDrop` | `send` / `sync` | `arenaStorable` | `trivialCopy` / `uniqueMove` / `sharedValue` | `nonView` / `nonViewStrict` | `boxable` / `boxableStrict` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `T` | `deferred` | **`yes`** | **`no`** / **`no`** | `no` | `no` / `no` / `no` | `deferred` / `no` | `deferred` / `no` |
| `Vec<T>` | **`deferred`** | `yes` | **`no`** / **`no`** | `no` | `no` / `yes` / `no` | **`deferred`** / **`no`** | **`deferred`** / **`no`** |
| `heap T` | `no` | `yes` | `no` / `no` | `no` | `no` / `yes` / `no` | `yes` / `yes` | `no` / `no` |

（`treeOnly` / `domainBound` / `mayContainStrongGc` 对三者均为 `deferred`，`gc T` 的 `domainBound` / `mayContainStrongGc` 为 `yes`；加粗格为下文 R7 引用处。）

| 编号 | 问题 | 依据 | 建议 | 处置 |
| :---: | :--- | :--- | :--- | :--- |
| **R7**（Major，R2 未完全关闭） | ① **`pred3_subst_sound` 与编译器语义冲突**：该定理要求 `.yes ⇒ ∀σ 为真`、`.no ⇒ ∀σ 为假`；但编译器对无约束 `T` 的开类型回答是**逐槽保守方向不同**的：`needsDrop(T) = "yes"`（过近似，而 `needsDrop(i64)` 为假），`send(T)` / `sync(T)` / `arenaStorable(T)` / 所有权三槽 / 两个 `Strict` 槽 = `"no"`（欠近似，而 `T = i64` 时为真），只有少数槽真正 `deferred`。Lean 若满足该定理，开类型格会普遍输出 `deferred`，与编译器逐格不一致，`E42` 永久变红或豁免表爆量；Lean 若照抄编译器，则该定理不成立。② **§3.1.1 `Vec<T>` 示例 15 槽中 7 槽与编译器实测不符**：`isView`、`send`、`sync`、`nonView`、`nonViewStrict`、`boxable`、`boxableStrict`（见上表）。③ §3.1.1 称所有权三槽“对 `T` 答 `no` 而非 `deferred`”是对的，但未推广到 `send` / `sync` / `needsDrop` 等同类保守回答 | 上表实测；[`predicates.ts:695–760`](../../../compiler/src/verify/predicates.ts#L695)（`StorageKind` / `classifyStorage`） | ① 先为 15 槽逐一登记**开类型语义合同**：`must`（`yes` ⇔ ∀σ 真，`no` ⇔ ∃σ 假）、`may`（`no` ⇔ ∀σ 假，`yes` ⇔ ∃σ 真）、`exact3`（`deferred` ⇔ 随 σ 变化）；合同依据规范条文，与编译器不符的格按 §3.3 分诊，**不默认以编译器为准**；② `pred3_subst_sound` 拆成逐槽定理（`must` 槽证 `.yes ⇒ ∀σ`，`may` 槽证 `.no ⇒ ∀σ`，`exact3` 槽两向都证）；③ 示例改用 A0 实测值，A0 交付物中加入“15 槽 × 开类型”对照表 | **已修订**：① 在 §3.1.1 新增 **15 槽开类型极性合同表**（`must` 8 槽、`may` 1 槽、`exact3` 6 槽，依据规范职责定极性，点明 `Vec<T>` 的 `isView` 差异归 `A0` 按 §3.3 分诊而非盲从编译器）；② 将定理拆为 `slot3_ground_exact` + `must_slot_subst_sound` / `may_slot_subst_sound` / `exact3_slot_subst_sound`；③ §3.1.1 JSON 示例改用 A.5.1 已实测一致的 `heap T`，并将“15 槽 × 开类型对账表”列为 `A0` 首要交付物 |


#### A.5.1 R7 复现脚本与完整输出（供 `A0` 直接扩展）

脚本放在 `compiler/` 目录下（或任一含 `src` → `compiler/src` 链接的目录）以临时文件运行：`node pred_open_probe.ts`。只调用编译器公开导出，不改仓库文件。

```ts
import { lex } from "./src/frontend/lexer.ts";
import { parseTokens } from "./src/frontend/rd_parser.ts";
import { coreOf } from "./src/core/lower.ts";
import * as P from "./src/verify/predicates.ts";
const ix0 = P.baseIndex({ structs: new Map(), enums: new Map(), methods: new Map() } as any);
const names = ["isView", "treeOnly", "domainBound", "arenaStorable", "mayContainStrongGc", "needsDrop", "send", "sync"];
for (const ty of ["T", "Vec<T>", "heap T", "(heap i64, T)", "[]T", "gc T", "Vec<i64>"]) {
  const r = parseTokens(lex(`fn probe<T>(x: ${ty}) -> void { }`, "t.jn").tokens, "t.jn");
  const f: any = coreOf(r.file).items.find((d: any) => d.kind === "FnDecl");
  const t = f.params[0].type ?? f.params[0].ty;
  const ix = P.withTypeParams(ix0, f.typeParams ?? f.generics ?? []);
  const o: any = {};
  for (const n of names) o[n] = P.predicate(ix, n as any, t);
  o.trivialCopy = P.trivialCopyType(ix, t); o.uniqueMove = P.uniqueMoveType(ix, t); o.sharedValue = P.sharedValueType(ix, t);
  o.nonView = P.nonViewType(ix, t); o.nonViewStrict = P.nonViewType(ix, t, true);
  o.boxable = P.boxableType(ix, t); o.boxableStrict = P.boxableType(ix, t, true);
  console.log(ty.padEnd(14), JSON.stringify(o));
}
```

`develop` @ `cfb2780c` 实测输出（2026-11-27）：

```text
T              {"isView":"deferred","treeOnly":"deferred","domainBound":"deferred","arenaStorable":"no","mayContainStrongGc":"deferred","needsDrop":"yes","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"no","sharedValue":"no","nonView":"deferred","nonViewStrict":"no","boxable":"deferred","boxableStrict":"no"}
Vec<T>         {"isView":"deferred","treeOnly":"deferred","domainBound":"deferred","arenaStorable":"no","mayContainStrongGc":"deferred","needsDrop":"yes","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"yes","sharedValue":"no","nonView":"deferred","nonViewStrict":"no","boxable":"deferred","boxableStrict":"no"}
heap T         {"isView":"no","treeOnly":"deferred","domainBound":"deferred","arenaStorable":"no","mayContainStrongGc":"deferred","needsDrop":"yes","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"yes","sharedValue":"no","nonView":"yes","nonViewStrict":"yes","boxable":"no","boxableStrict":"no"}
(heap i64, T)  {"isView":"deferred","treeOnly":"deferred","domainBound":"deferred","arenaStorable":"no","mayContainStrongGc":"deferred","needsDrop":"yes","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"yes","sharedValue":"no","nonView":"deferred","nonViewStrict":"no","boxable":"deferred","boxableStrict":"no"}
[]T            {"isView":"yes","treeOnly":"deferred","domainBound":"deferred","arenaStorable":"no","mayContainStrongGc":"deferred","needsDrop":"no","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"no","sharedValue":"no","nonView":"no","nonViewStrict":"no","boxable":"no","boxableStrict":"no"}
gc T           {"isView":"no","treeOnly":"deferred","domainBound":"yes","arenaStorable":"no","mayContainStrongGc":"yes","needsDrop":"yes","send":"no","sync":"no","trivialCopy":"no","uniqueMove":"no","sharedValue":"yes","nonView":"yes","nonViewStrict":"yes","boxable":"no","boxableStrict":"no"}
Vec<i64>       {"isView":"no","treeOnly":"no","domainBound":"no","arenaStorable":"no","mayContainStrongGc":"no","needsDrop":"yes","send":"yes","sync":"yes","trivialCopy":"no","uniqueMove":"yes","sharedValue":"no","nonView":"yes","nonViewStrict":"yes","boxable":"yes","boxableStrict":"yes"}
```

读法：`T` 行即“无约束形参”的逐槽保守方向——`needsDrop` 取 `yes`（过近似），`send` / `sync` / `arenaStorable` / 所有权三槽 / 两个 `Strict` 槽取 `no`（欠近似），`isView` / `treeOnly` / `domainBound` / `mayContainStrongGc` / `nonView` / `boxable` 取 `deferred`；`Vec<i64>` 行为闭合类型对照。


### A.6 `v4` 定点复核（2026-11-27，claude-code，基线 `develop` @ `ddc68f42`）

> **结论**：**R7 已关闭，评审收敛，可进入用户拍板 Q1–Q7。** 15 槽极性分类与 A.5.1 实测逐槽吻合（`must` 8 槽对无约束 `T` 均答 `no`、`may` 槽 `needsDrop` 答 `yes`、`exact3` 6 槽答 `deferred`）；分极性定理形式与编译器保守方向一致；§3.1.1 `heap T` 示例 15 槽与实测逐格一致。补充抽查闭合实例（`heap i64`、`heap String`、`gc i64`、`gc String`、`(i64, T)`、`[]i64`）未发现与极性合同矛盾的格（如 `exact3` 槽 `boxable(heap T) = "no"` 与 `heap i64` / `heap String` 均为 `no` 一致）。仅余 1 条 Minor，可在 `A0` 交接单中落实。

| 编号 | 问题 | 依据 | 建议 | 处置 |
| :---: | :--- | :--- | :--- | :--- |
| **R8**（Minor） | §3.1.1 把 `Vec<T>` 的 `isView` 差异描述为开类型问题（编译器 `deferred` vs Lean `false`），但差异在**闭合类型上同样存在**：编译器对 `Vec<[]i64>` / `Vec<str>` 答 `isView = "yes"`（`WHITE_BOX` 按实参传染，[`predicates.ts:429`](../../../compiler/src/verify/predicates.ts#L429)），Lean `isView (.vec _) = false`（[`Predicates.lean:86–90`](../../../formal/JennyCore/Predicates.lean#L86)）。这属于 `slot3_ground_exact` 层面的差异，与极性合同无关；若规范规定 `Vec` 元素须 `NonView`，这类类型本应是组合矩阵的拒绝格而非谓词格 | 本轮实测：`Vec<[]i64>`、`Vec<str>` 两行 | `A0` 对账表同时列闭合实例；先对照规范定 `Vec<视图>` 是否良构：不良构则移入 `matrixCases`（期望诊断码），并约定 `predicateCases` 只收良构类型；良构则按 §3.3 分诊定哪一侧改 | **已纳入 §6 `A0` 交付红线**：`A0` 先核定良构边界，`predicateCases` 仅收良构类型，不良构形态（如 `Vec<[]i64>` 触发 `E0515`）归 `matrixCases`；闭合与开类型差异一并入对账表走 §3.3 分诊 |

---

## 修改日志

| 日期 | 提交 | 变更要点 |
| :--- | :--- | :--- |
| 2026-11-27 | `cca79a64` | 首版起草：确立双轨分层（Lean 4 + TLA+/TLC）、冻结真值向量活合同（`E42`）、四大主线管线触点（`regress`/`preflight`/`githooks`/`orchestrator`）与 Wave 2 GC 实战排期 |
| 2026-11-27 | `a18ab0ab` | 追加附录 A：claude-code 独立评审意见（Major 7 条、Minor 11 条与修订路径；正文未改动） |
| 2026-11-27 | `1492a7da` | `v2` 修订：逐条落实附录 A 全部 7 条 Major（M1–M7）与 11 条 Minor（N1–N11）并回填处置列：向量改定位为“派生预言机”、增 §3.3 三向分诊协议与双向棘轮豁免表 `formal_diff.gaps.json`、对齐 `predicates.ts` 三态/布尔双签名与桥接可信基说明、增前置探针 `A0`、取消 Python 依赖统一纯 Node 驱动 `X1`–`X6`、`ACCEPTING` 复用 `PREFLIGHT` 报告、重构 `GcCycleAudit.lean` 非同义反复异构图定理、补拍板项 **Q6/Q7** 与任务日志 |
| 2026-11-27 | `78ab9688` | 追加附录 A.4：claude-code 对 `v2` 定点复核（M4 未关闭，新增 R1–R6；其余评审项确认关闭，不阻塞 Q1–Q7 拍板） |
| 2026-11-27 | `3944ad29` | `v3` 收口：逐条落实附录 A.4 复核项 R1–R6 并回填处置列（15 槽三态、波次出口 `formal_lags` 门禁、`df987bba` 独立验收前置、`store.ts` 持久化复用、A 线与 `B1` 并行） |
| 2026-11-27 | `4eff98c5` | 追加附录 A.5（含 A.5.1 15 槽开类型实测复现脚本）：claude-code 对 `v3` 定点复核（R1、R3–R6 关闭；合并提出 R7，不阻塞 Q1–Q7 拍板） |
| 2026-11-27 | `3a6fa229` | `v4` 收口：落实附录 A.5 复核项 R7 并回填处置列（15 槽开类型极性合同表、分极性代入健全性定理、`heap T` 示例与 `Vec<T>` 分诊入 `A0`） |
| 2026-11-27 | `6e49ff42` | 追加附录 A.6：claude-code 对 `v4` 定点复核（R7 关闭，评审收敛可进入拍板；余 Minor R8 归 `A0`） |
| 2026-11-27 | 拍板定稿 | 用户拍板 **Q1–Q7**：确立 TLC 双后端自动探测（远端 Linux 免 JVM 静态 `tlc` / 本地 JVM `tla2tools.jar`）与 `S2.4` 开工前形式化先行实测跑通全流程；回填 R8 处置列，文档状态升为 `✅ 已拍板` |
| 2026-11-28 | `A2` 落地（`T-20261127-formal-a2-pipeline-gates`） | `A2` 落地口径（正文 §4.2～§4.4 不改，以本行与实现为准）：① Lean 触发路径在 §4.3 第 1 条六项之外兜底纳入 `formal/lake-manifest.json` 与 `formal/` 下任意 `.lean`（`formal/docs/` 除外），`preflight.ts` 导出 `FORMAL_LEAN_PATHS` 等常量与 `classifyFormalPaths` / `formalModeFor`；② TLA+ 变异清单定为 `formal/tla/mutations.json` v1 格式（`models` / `mutations` / `auxiliary` / `vectorExports`），格式与校验规则见 [`tools/README.md`](../../../tools/README.md) 与 [`formal/README.md`](../../../formal/README.md)；③ `X4` 改为公理白名单判定（只许 `propext` / `Classical.choice` / `Quot.sound`），因 Lean 4.35 下 `native_decide` 产生的是 `<decl>._native.native_decide.ax_*` 而非 `Lean.ofReduceBool`，黑名单会漏判；④ （**2026-11-28 用户已确认批准**，已同步 §4.4.1 与 Q2）§4.4.1 的“同提交复用”判定落为 `gates.formalCacheUsable`：`headCommit === tip`，或 `headCommit` 是 `tip` 的祖先、其间无合并提交且改动全在 `docs/orchestrator/` 下（编排器每次迁移都在任务分支提交 `plan.md` 同步，严格相等会使复用永不发生）；对齐基准产生的新合并提交仍一律按触点重跑 |
| 2026-11-28 | `A2` 返工 1（`T-20261127-formal-a2-pipeline-gates`） | §4.2 `X4` ① 的“自动扫描非 `private` `theorem` 标识符”落为**由 Lean 环境列举**（新增 `formal/tools/env_audit.lean`）：验收发现正则扫描认不出 `open … in theorem` 等 `<命令> in <声明>` 写法，未登记的定理既不进登记核对也不进 `#print axioms`，一条依赖注入公理、证明 `False` 的定理可让 `X1`–`X5` 全过。现由环境列举 `JennyCore.*` 源码公开定理（`thmInfo`、非 `private`、非内部名、非结构投影、有声明位置）与登记表一一对应，`JennyCore.*` 出现公理常量即失败，全部常量（含 `private`、未登记者）的公理闭包按白名单判定；`X1` 增扫直接引用的 `sorryAx`。正文 §4.2 表述不改，以本行与实现为准 |
| 2026-11-28 | 用户确认 `A2` 复用口径 | 用户批准 `A2` 待裁定项 ④（`gates.formalCacheUsable` 允许 `headCommit..tip` 间无合并提交且改动全在 `docs/orchestrator/` 下时复用 `PREFLIGHT` 形式化结果），同步更新正文 §4.4.1、§7 Q2 及关联文档中的“待用户确认”标记 |
