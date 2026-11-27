# Jenny 形式化验证线与主线开发管线协同设计

> **状态**：📝 **草案（待用户审阅拍板）**（2026-11-27 起草）
> **基线**：`develop` @ `03545198`（`formal` 分支已完成 `F3 ArenaBrand` 废弃与 `F1 Predicates` 规范对齐，并合入 `develop`）
> **同级设计**：[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)（主线编排器与流程工具现行设计）
> **遵循的现行规则**：[`AGENTS.md`](../../../AGENTS.md)、[`implementation_sop.md`](../../rules/implementation_sop.md)、[`acceptance_sop.md`](../../rules/acceptance_sop.md)、[`spec_change_sop.md`](../../rules/spec_change_sop.md)、[`agent_collaboration.md`](../../rules/agent_collaboration.md)、[`git_commit.md`](../../rules/git_commit.md)
> **参考背景**：[`formal/README.md`](../../../formal/README.md)、[`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md)、[`s2_closure_execution_plan.md`](../../plan/s2_closure_execution_plan.md)、[`vx_language_survey.md`](../../research/vx_language_survey.md) §6

---

## 1. 问题诊断与设计原则

### 1.1 为什么原有 `formal` 线未能在主线发挥应有价值

`formal/` 在早期独立分支阶段已经证明了核心内存安全底座（`F0` 17/17、`F1` 谓词代数与组合矩阵、`F2` 句柄借用），但合并回主线前，它在日常开发中几乎没有产生反向拦截力，根因集中在三个结构性断层：

1. **物理与流程断层**：此前 `formal` 长期停留在独立分支且明确标为“非主线门禁”，主线改动 [`predicates.ts`](../../../compiler/src/verify/predicates.ts)、[`type_wellformed.ts`](../../../compiler/src/verify/type_wellformed.ts) 或 `next/00` / `next/04` 规范时，没有任何门禁提醒形式化模型已发生漂移（本次合并前 `F1` 即累计了 4 处规范漂移）。
2. **语义断层（无可执行合同）**：`Predicates.lean` 只运行自身的内部探针，`compiler/` 只运行 `E25` 与 `spec_corpus`，二者之间缺少自动化差分比对。没有“活合同”把证明结果压到编译器与 `jrt` 实现上，形式化就会退化为与主线平行的孤立工程。
3. **工具单一、粒度过重**：此前试图用 Lean 4 为每个新域编写数千行的整机操作语义解释器——例如 `ArenaBrand.lean` 累计写到 6,625 行，但规范经 `P-35` 废除品牌系统后只能整体作废；相比之下，状态机/重入/故障续点类协议更适合用百行级 TLA+/TLC 模型在秒级完成穷举探索与反例定位（参见 [Vx 调研报告](../../research/vx_language_survey.md) §6）。

### 1.2 五条不可突破的设计原则

1. **活合同优先于孤立证明**：任何进入主线的形式化模块，都必须通过**冻结真值向量（`formal/vectors/*.json`）**或**故障注入/状态转移测试向量**直接接入编译器或 `jrt` 自动化测试，确保“形式化证过的性质，实现侧改坏即变红”。
2. **工具按问题域分层（双轨互补）**：
   - **TLA+ / TLC（协议状态机轨）**：专攻有限状态机、借用守卫冲突与原子回滚、重入、故障续点、并发等待图等协议（单模型控制在 100–250 行，配套自动化变异测试脚本，要求撤回不变量守卫必出反例）。
   - **Lean 4（数学与代数轨）**：专攻类型谓词代数、组合矩阵完备性、无界图论与归纳不变量定理（单文件克制规模，避免把整个运行时重写一遍）。
3. **零拖慢日常主线切片**：严格遵守 [`implementation_sop.md`](../../rules/implementation_sop.md) §6 与 [`acceptance_sop.md`](../../rules/acceptance_sop.md) §2.2 的门禁分档原则——日常不触及 `formal/` 的编译器切片**不运行 `lake build` 或 TLC（0 秒额外开销）**，只通过纯 Node 的 `E42`（< 1 秒）核验冻结真值向量与编译器实现的一致性。
4. **失败关闭与跨机环境清晰边界**：
   - 主线日常门禁 `E42` **零 Lean / Java 外部依赖**，Windows 与远端 Linux 编排机均可原生执行；
   - 一旦改动触及 `formal/` 源码，必须走 `formal_check.ts` 全量验证（零 `sorry`、零自定义 `axiom`、零 `ofReduceBool`、向量零漂移、TLC 与变异全绿）；若执行机缺少 `lake` 或 `java`/`tla2tools.jar`，**失败关闭报错**，严禁静默跳过放行。
5. **规范单一真值源（铁律 1）**：形式化验证过程中发现现行规范或提案存在缺口、边界模糊或矛盾时，**绝不在模型内篡改语义凑证明**；统一登记至 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 或经编排器 `NEED_HUMAN` 决策门呈报用户裁定。

---

## 2. 总体协同架构与目录布局

### 2.1 端到端协同架构图

```mermaid
flowchart TB
    Spec["📜 现行规范与提案\nnext/00, next/03, next/04, next/05, P-04, P-33"]

    subgraph Formal["formal/ 双轨形式化层（按需触发：仅改 formal/ 或阶段前置）"]
        Lean["Lean 4（formal/JennyCore/）\nF0 内存底座 / F1 谓词与矩阵 / F2 句柄\n+ Wave 2 精简 GcCycleAudit.lean"]
        TLA["TLA+ / TLC（formal/tla/）\nGcRcGuard.tla / GcTeardownK7.tla\n+ run_tlc.py（穷举 + 变异杀伤）"]
        Check["tools/formal_check.ts\nlake build + 探针 + #print axioms\n+ 向量零漂移 + TLC 变异"]
    end

    Vectors["📦 冻结真值向量（Git 追踪，*-sync 生成禁手改）\nformal/vectors/f1_predicates.json\nformal/vectors/gc_*.json"]

    subgraph Pipeline["主线日常管线（零 Lean/Java 依赖，全环境原生运行）"]
        E42["regress.ts E42（< 1s 硬阻断）\ncompiler/tools/formal_diff.ts\n逐格比对冻结向量 ↔ predicates.ts / jrt"]
        PF["tools/preflight.ts + tools/githooks/\n未改 formal/ → 0s 跳过\n改动 formal/ → 触发 formal_check.ts"]
        Orch["tools/orchestrator/gates.ts\nSTEP0 必读模型与不变量\nACCEPTING 改动 formal/ 时注入事实块"]
    end

    Impl["⚙️ 编译器与 jrt 实现\ncompiler/src/verify/ · backend/lower/ · runtime/"]

    Spec --> Lean
    Spec --> TLA
    Spec --> Impl
    Lean -->|"formal-sync 导出"| Vectors
    TLA -->|"导出状态转移/故障注入序列"| Vectors
    Lean --> Check
    TLA --> Check
    Vectors --> Check
    Vectors --> E42
    Impl --> E42
    Check --> PF
    Check --> Orch
    E42 --> PF
    E42 --> Orch
```

### 2.2 目录布局与文档边界收口

`formal` 已合入 `develop`，旧的“跨分支物理隔离（双套 `docs/`）”前提已不再存在。后续按以下边界收口，**不搬动既有历史归档，新任务统一并入主线体系**：

| 路径 | 职责与维护口径 |
| :--- | :--- |
| `formal/JennyCore/` | Lean 4 源码（`F0`/`F1`/`F2` 与后续精简数学定理如 `GcCycleAudit.lean`）；铁律：0 warning、0 `sorry`、0 自定义 `axiom`、0 `ofReduceBool` |
| `formal/tla/`（新增） | TLA+ 协议模型（`*.tla` / `*.cfg`）与统一运行/变异脚本 `run_tlc.py`；`tla2tools.jar` 通过环境变量 `TLA2TOOLS_JAR` 或本地缓存目录 `.tools-cache/` 加载，**不将二进制 jar 入库** |
| `formal/vectors/`（新增） | 由形式化引擎生成的冻结真值向量 JSON（如 `f1_predicates.json`、`gc_rc_guard_traces.json`、`gc_teardown_k7_vectors.json`）；**单一真值源生成物，禁止手改**，地位等同 `compiler/src/syntax/index.gen.ts` |
| `formal/docs/` | **历史存档区（只读保留）**：保留 2026-11-11～11-27 独立分支期的旧计划、交接单、评审与任务日志作为证据，不再新增新任务交接单与任务日志 |
| `docs/handoff/`、`docs/log/tasks/`、`docs/tests/`、`docs/ledger/` | **所有新形式化与协同任务的唯一流程入口**：统一纳入 `tickets.ts`、`preflight.ts` 与 `orchestrator.ts` 管理，彻底消除双套文档口径 |
| `tools/formal_check.ts`（新增） | 顶层流程工具（归属 `tools/tsconfig.json`，零第三方 npm 依赖），供人工、`preflight.ts`、`githooks` 与 `orchestrator/gates.ts` 复用 |
| `compiler/tools/formal_diff.ts`（新增） | 纯 Node 差分验证脚本，读取 `formal/vectors/*.json` 并对照编译器真实接口执行逐格断言，挂接为 `compiler/tools/regress.ts` 的 `E42` |

---

## 3. 活合同机制：冻结真值向量与可执行差分桥

### 3.1 第一座桥：`F1`（`Predicates.lean`）↔ 编译器 `predicates.ts` / `type_wellformed.ts`

#### 3.1.1 生成端（Lean 侧）

在 [`formal/Main.lean`](../../../formal/Main.lean) 扩展命令行参数：
- 默认无参数：`lake exe jenny_proto` 保持原行为，跑全量正反探针；
- `lake exe jenny_proto --dump-f1-vectors`：直接调用经过 `#print axioms` 认证的 `JennyCore.Predicates` 求值函数，按固定排序向 stdout 输出规范化 JSON（确定性排序 + 固定缩进，确保重复导出 diff 为零）。

`formal/vectors/f1_predicates.json` 结构设计：

```json
{
  "schemaVersion": 1,
  "source": "formal/JennyCore/Predicates.lean",
  "predicateCases": [
    {
      "id": "F1-P-001",
      "sty": "vec(i64)",
      "jennyType": "Vec<i64>",
      "predicates": {
        "isView": false,
        "treeOnly": false,
        "domainBound": false,
        "arenaStorable": false,
        "mayContainStrongGc": false,
        "needsDrop": true,
        "send": true,
        "sync": true,
        "trivialCopy": false,
        "uniqueMove": true,
        "sharedValue": false,
        "nonView": true,
        "boxable": true
      }
    }
  ],
  "matrixCases": [
    {
      "id": "F1-M-001",
      "sty": "opt(gcWeak(i64))",
      "jennyType": "gc(weak)? i64",
      "phase": "source",
      "expectedDiag": "E0353",
      "notes": "S2.4-0 Q5: gc(weak)? T 源码期专属诊断码"
    },
    {
      "id": "F1-M-002",
      "sty": "arenaMut(slice(i64))",
      "jennyType": "arena(mut) []i64",
      "phase": "source",
      "expectedDiag": null,
      "notes": "P-07 §3.3: ArenaStorable 元素切片允许"
    }
  ]
}
```

> **编码原则**：JSON 中的 `jennyType` 与 `sty` 均由 Lean 侧 `STy` 到 Jenny 表面类型语法的确定性打印函数生成（覆盖所有具体类型构造器、嵌套可空、引用构造器组合、别名展开、泛型实例化场景），保证向量集**完全源自 Lean 4 已证定理的同一套定义**，杜绝“手抄一份 JSON”导致的二次漂移。

#### 3.1.2 消费端（Compiler 侧 `E42`）

新增 `compiler/tools/formal_diff.ts`（纯 Node，直接复用 [`compiler/tests/predicates/run_tests.ts`](../../../compiler/tests/predicates/run_tests.ts) 的真实解析与类型索引入口）：

1. **谓词差分**：对 `predicateCases` 每条记录，用 `parseTokens` + `coreOf` + `baseIndex` 构造真实 `TypeExpr`，逐一调用 `predicate(ix, P, ty)`、`trivialCopyType`、`uniqueMoveType`、`sharedValueType`、`nonViewType`、`boxableType`，与 JSON 中的 13 项布尔真值逐位比对；
2. **组合矩阵差分**：对 `matrixCases` 每条记录，构造最小函数声明 `fn probe(x: <jennyType>) -> void { }`（`phase === "inst"` 时构造泛型包装 `struct Wrap<T> { x: ... }` + 实例化调用点），走真实检查器（`--allow-vnext` 以覆盖未放开域的组合规则），断言：
   - `expectedDiag === null` 时不得出现任何类型良构/组合错误码；
   - `expectedDiag !== null` 时诊断码集合必须包含精确目标码（如 `E0353`、`E0327`、`E0323`、`E0304`、`E0305`、`E0331`、`E0203`、`E0302`）。
3. **可声明差异豁免槽（显式、只减不增）**：若某条规范已在 `formal/` 落地但编译器处于明确排期中的已知阶段缺口（例如 `S2.4` 尚未放开前的 `E0353` 源码期实现，或 `shared(atomic)` 已登记台账 `D95`），必须在 `formal/vectors/f1_known_gaps.json` 中逐条绑定**台账号或切片号**（如 `D95` / `S2.4`）；一旦编译器实现补齐、`formal_diff.ts` 测得该条目实际已匹配，**立即报错提示删除过期豁免**（与 `E34` `skip_gate.ts` 相同的“棘轮收紧”原则）。

#### 3.1.3 与现有 `E25` 的分工

| 门禁 | 关注点 | 不可替代的价值 |
| :--- | :--- | :--- |
| **`E25`（`tests/predicates/run_tests.ts`）** | TypeScript 侧实现细节：泛型形参约束组合、`impl` 自定义 `drop` 判定、递归名义类型展开 | 保护编译器内部数据结构与边界实现 |
| **`E42`（`tools/formal_diff.ts`）** | **跨语言活合同**：Lean 4 机器证明的封闭表/组合矩阵 ↔ 编译器真实实现 | 防止 `Predicates.lean` 与 `predicates.ts`/`type_wellformed.ts` 再次背离 |

### 3.2 第二座桥：TLA+ 状态转移与故障注入向量（随 Wave 2 扩展）

针对 `S2.4`–`S2.7` 的运行时状态机（`KA`/`KB`、`RC_MAX` 溢出回滚、C15 弱表、`K7` 域结束续点与故障升格）：
- TLA+ 模型验证通过后，通过 `run_tlc.py` 或配套导出规则生成紧凑的场景向量表（`formal/vectors/gc_rc_guard_traces.json`、`formal/vectors/gc_teardown_k7_vectors.json`），记录“操作序列 → 预期运行期结果/故障码/最终对象与守卫计数”；
- `compiler/tests/runtime/` 的 `jrt` 套件直接读取该向量表驱动执行，保证 `jrt` 运行时状态机与 TLA+ 穷举模型严格同构。

---

## 4. 融入主线四大管线触点

### 4.1 触点 1：回归门禁 `compiler/tools/regress.ts`（新增 `E42`）

- 在 [`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts) 的 `items` 数组追加：
  ```ts
  ["E42", "形式化真值差分", () => simple(["tools/formal_diff.ts"])],
  ```
- 同步登记到 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) §1，基线明确记录：`predicateCases` 数、`matrixCases` 数、已知台账豁免数（预期随 `S2.4` 合入递减至最小集）。
- **耗时预算**：纯 Node 内存运行，**< 1.5 秒**，对全量 `regress`（当前约 1.5～3 分钟）几乎零负担。

### 4.2 触点 2：统一校验入口 `tools/formal_check.ts`

新增 `tools/formal_check.ts`（遵循 `tools/tsconfig.json`，零第三方依赖），作为所有 Lean + TLA+ 检查的唯一入口，避免各处散写 shell 命令：

```text
node tools/formal_check.ts [选项]
  --mode <all|lean|tla|vectors|static>  默认 all（按需只跑对应子集）
  --sync                                重新生成 formal/vectors/*.json（仅本地显式调用）
  --json <out>                          写出结构化 JSON 报告供 preflight / orchestrator 消费
```

内置 6 项确定性检查（全部失败关闭）：

| 编号 | 检查项 | 判定红线 |
| :---: | :--- | :--- |
| **F1** | **Lean 静态洁净度**（`--mode static` 仅跑此项 + F5 哈希，秒级） | 扫描 `formal/**/*.lean`：代码区 `sorry` = 0、`axiom` 声明 = 0 |
| **F2** | **Lean 全量构建** | `cd formal && lake build` 退出码 0，stderr/stdout 无 `warning:` |
| **F3** | **Lean 可执行探针** | `cd formal && lake exe jenny_proto` 退出码 0，输出含 `PROBES PASSED` |
| **F4** | **Lean 公理依赖审计** | 运行 `formal/tools/audit_axioms.lean`（入库固化，不再靠临时脚本），校验全部导出核心定理的公理集 $\subseteq \{\text{propext}, \text{Classical.choice}, \text{Quot.sound}\}$ |
| **F5** | **真值向量零漂移** | 将 `lake exe jenny_proto --dump-f1-vectors` 实时输出与入库的 `formal/vectors/f1_predicates.json` 规范化比对，任何差异即失败（提示运行 `--sync`） |
| **F6** | **TLA+ 模型检查与变异杀伤**（存在 `formal/tla/*.tla` 时启用） | 运行 `python3 formal/tla/run_tlc.py --json ...`：全部基准模型 0 违例，且全部内置撤回变异体 **100% 触发预期不变量违例**（防止空不变量） |

**环境查找与失败关闭规则**：
- 自动探查 `lake`（`PATH` 或 `~/.elan/bin`）与 `java` + `TLA2TOOLS_JAR`（环境变量或 `formal/.tools-cache/tla2tools.jar`）；
- 若对应轨道被触发但工具缺失，返回退出码 `1` 并打印精确缺失项与安装命令，**绝不打印 warning 后返回 0**。

### 4.3 触点 3：`tools/preflight.ts` 与 `tools/githooks/`

按“**改了才跑，未改零开销**”原则扩展 [`tools/preflight.ts`](../../../tools/preflight.ts)：

1. **定义触发路径常量**：
   - `FORMAL_LEAN_DIRS = ["formal/JennyCore/", "formal/Main.lean", "formal/lakefile.", "formal/lean-toolchain", "formal/tools/"]`
   - `FORMAL_TLA_DIRS = ["formal/tla/"]`
   - `FORMAL_VECTOR_DIRS = ["formal/vectors/"]`
   - 注：仅修改 `formal/README.md` 或 `formal/docs/` 纯文档不触发重型构建。
2. **`preflight.ts` 第 9 项（形式化一致与证明门禁）**：
   - 相对 `merge-base(<base>, HEAD)..HEAD` 的改动列表若未命中上述路径 → 直接跳过并记为 `skip（未触及 formal/）`，耗时 0 秒；
   - 若命中 `FORMAL_LEAN_DIRS` 或 `FORMAL_VECTOR_DIRS` → 调 `node tools/formal_check.ts --mode lean`（含 F1–F5）；
   - 若命中 `FORMAL_TLA_DIRS` → 调 `node tools/formal_check.ts --mode tla`（F6）；
   - 同时命中则跑 `--mode all`。
   - 任一失败返回退出码 `1`（机械失败，阻断进验收）。
3. **`tools/githooks/pre-commit`（轻量化，不阻塞小步提交）**：
   - 若暂存区触及 `formal/JennyCore/` → 仅跑秒级 `node tools/formal_check.ts --mode static`（拦截 `sorry` / 自定义 `axiom` 进提交）；
   - 若暂存区**仅**改了 `formal/vectors/*.json` 而未同时改动对应生成源 → 打印显式警告并拦截直接手改（允许配合 `formal-sync` 或豁免表更新）；
   - 完整的 `lake build` 与 TLC 留在 `preflight.ts`（G4）与 `ACCEPTING`（G5），避免每次本地 `git commit` 等待 20+ 秒。

### 4.4 触点 4：编排器 `tools/orchestrator/` 与 SOP 协同

#### 4.4.1 `gates.ts` 事实层扩展

- **`PREFLIGHT` 阶段**：无需额外分支，[`runPreflightGate`](../../../tools/orchestrator/gates.ts#L58) 本身调用 `preflight.ts`（覆盖触点 3）与全量 `regress.ts`（覆盖 `E42`），自动获得双重保护。
- **`ACCEPTING` 阶段**：在 [`AcceptanceFacts`](../../../tools/orchestrator/gates.ts#L105) 新增可选字段：
  ```ts
  formal?: {
    ran: boolean;
    mode?: "lean" | "tla" | "all";
    code?: number;
    leanJobs?: number;
    probesSummary?: string;
    axiomsAudited?: number;
    vectorsClean?: boolean;
    tlaModelsPassed?: number;
    tlaMutationsKilled?: string; // 如 "6/6"
    tail?: string;
  };
  ```
  - 仅当 `changedFiles` 触及 `formal/`（非纯文档）或任务 `batch.json` 显式声明 `"formal_gate": true` 时，主控在导出副本上运行 `node tools/formal_check.ts --json ...` 并将结果注入验收提示词事实块；
  - 独立验收线无需重复跑耗时构建，可将精力集中在**语义审阅**（核对 Lean/TLA+ 规约是否忠实对应规范条文、是否存在同义反复空定理、撤回变异是否打在核心防线上）。

#### 4.4.2 研发流程（`STEP0` & 交接单）协同

| 研发阶段 | 形式化线扮演的角色 | 具体产出与消费方式 |
| :--- | :--- | :--- |
| **切片前（先行半步）** | 针对新存储域/高风险协议（如 `S2.4`–`S2.7`、`S3.x` 并发），先用 TLA+ / 精简 Lean 建模并跑通变异测试 | 产出：① 模型源码（`formal/tla/` 或 `formal/JennyCore/`）；② 边界预警清单（未决项直接上抛裁定）；③ 冻结测试向量（`formal/vectors/*.json`） |
| **实施单 `STEP0_REVIEW`** | 作为设计卡与失败关闭清单（FC）的权威对照依据 | 交接单“必读”直接链接对应模型和不变量清单；第 0 步设计卡必须逐条映射模型中的关键不变量到代码触点 |
| **编码与 `PREFLIGHT`** | 自动守门员 | `E42` 秒级拦截谓词/组合矩阵漂移；改动 `formal/` 时 `preflight` 强制过 `formal_check.ts` |
| **独立验收 `ACCEPTING`** | 留出探针与撤回变异的源头 | 验收线优先从形式化模型的边界反例构造五维留出探针；涉及 `formal/` 改动时由主控提供确定性事实块 |

---

## 5. 实战切入点：Wave 2（`S2.4`～`S2.7` GC）协同排期

形式化管线不是为了“做工具而做工具”，必须立刻服务即将开工的 **Wave 2 单线程同步 GC**（对应 [`s2_closure_execution_plan.md`](../../plan/s2_closure_execution_plan.md) §5）：

| 形式化模块 | 工具轨 | 目标规模 | 服务主线切片 | 锁定核心不变量与高风险防返工靶点 | 对主线的可执行交付 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`F1` 差分桥**（`formal_diff.ts` + `f1_predicates.json`） | Lean 4 → JSON → Node | ~250 行 TS + Lean 导出 | **全主线（立即生效）** | K-2 八谓词 + `NonView`/`Boxable` + 组合矩阵（含 `E0353`、`E0327`、`E0323`、`E0331`） | `regress.ts` **`E42`** 永久守门；`S2.4` 放开 `gc` 时立即验收 `E0353` / `gc` 组合格零漂移 |
| **`GcRcGuard.tla`** + `run_tlc.py` | TLA+ / TLC + 变异 | ~180 行 TLA+ + 5 刀变异 | **`S2.4` & `S2.5`** | ① 图 `rc` 精确守恒（含 `own` 零计数易主与级联释放）；<br>② `RC_MAX` 溢出原子回滚（`REFCOUNT_OVERFLOW`）；<br>③ 共享路径“最后 `gc` 对象 $O$” `KA` 保活抗别名覆写 + `KB` 读写冲突原子回滚（`RUNTIME_BORROW_VIOLATION`）；<br>④ 可空窄化引理 W 与 C15 弱表失效 | ① 交付 `S2.4`/`S2.5` 第 0 步设计卡不变量核对表；<br>② 导出 `gc_rc_guard_traces.json` 喂给 `jrt` 运行时单测，锁死 `Q9` 要求的 `KA`/`KB` 两条独立撤回变异 |
| **`GcCycleAudit.lean`** | Lean 4（精简定理） | ~350–500 行 | **`S2.6`**（`backend/lower/` 四项审计） | ① **`unmarked_rc_accounting_iff_closed_garbage`**：证明未标记子图满足 $\forall o \in U,\; o.\text{rc} = \text{inEdges}(U, o)$ 当且仅当无外部/已标记强入边（证明 `S2.6` 漏根审计不误报、不漏报，含跨堆环 `gc ↔ heap/handle(own) ↔ gc`）；<br>② **`unroot_after_drop_necessary_and_sound`**：证明“先析构、再摘根”在钩子触发 `AllocGC` 安全点时防误收，颠倒必出双释反例 | 直接校准 `S2.6` 四项独立审计判据（`ROOT_MISSING` / `TRACE_MISSING_EDGE` / `STALE_ROOT` / `UNROOT_ORDER`）与故障注入模板 |
| **`GcTeardownK7.tla`** | TLA+ / TLC + 变异 | ~160 行 TLA+ + 4 刀变异 | **`S2.7`**（后备追踪与域结束 `K7`） | ① 域结束第 2–7 步（含句柄表 `Destroying → Drained` 与 `Deferred`）单次可恢复故障从续点推进、零双释零泄漏；<br>② 拆除期二次故障确定性升格 `FAULT_DURING_TEARDOWN`；<br>③ `rc_only` 跳过 2.2 步、第 5 步精确报 `GC_CYCLE_LEAK_DETECTED` | 导出故障注入向量 `gc_teardown_k7_vectors.json`，逐条对齐 35 号 `A13-R` `M5` 8 条（`R2, R3, R5, R6, R7, R9, R10, R11`） |

> **后续自然延展**：Wave 3 之后进入 `S3.x` 并发（`next/02` `AsyncMutex` 等待图死锁、`FiberScope` 结构化取消与首个错误胜出）以及 `M0.2.3` C99 原生运行时，直接复用同一套 `formal/tla/` + `formal/vectors/` + `formal_check.ts` 基础设施，无需再搭新架子。

---

## 6. 分阶段实施计划（切片拆分）

### 阶段 A：主线管线融合与 `F1` 活合同闭环（基础设施）

| 子切片 | 改动范围 | 核心交付与验证红线 |
| :---: | :--- | :--- |
| **A1：`F1` 向量导出 + `E42` 差分门禁** | `formal/Main.lean`、`formal/JennyCore/Predicates.lean`（仅加导出函数）、`formal/tools/audit_axioms.lean`、`formal/vectors/f1_predicates.json`、`formal/vectors/f1_known_gaps.json`、`compiler/tools/formal_diff.ts`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md` | ① `lake exe jenny_proto --dump-f1-vectors` 输出与入库 JSON 逐字节一致；<br>② `node compiler/tools/regress.ts` 新增 `E42` 全绿（< 1.5s）；<br>③ 撤回变异 2 刀（篡改 `predicates.ts` 某项判定 + 篡改 `f1_predicates.json` 某格期望），`E42` 均精准变红 |
| **A2：`formal_check.ts` 接入 `preflight` / `githooks` / `gates` 与文档收口** | `tools/formal_check.ts`、`tools/preflight.ts`、`tools/orchestrator/gates.ts`、`tools/orchestrator/types.ts`、`tools/orchestrator/prompts.ts`、`tools/tests/` 单测、`MEMORY.md` §1、`AGENTS.md` §2、`formal/README.md`、`docs/design/tools/agent_orchestrator_design.md`（同步修改日志） | ① 真实 CLI 入口与真实 `git commit` 钩子实测通过（符合协作规范 §4 第 5 条）；<br>② 不改 `formal/` 时 `preflight` / `gates` 跳过重型构建（0 秒开销）；改 `formal/` 时准确触发并在缺环境时失败关闭；<br>③ `npm --prefix tools run typecheck` + `tools/tests/` 全绿 |

### 阶段 B：Wave 2 GC 实战形式化（先行半步助攻 `S2.4`～`S2.7`）

| 子切片 | 时机（相对主线） | 核心交付 |
| :---: | :--- | :--- |
| **B1：`formal/tla/GcRcGuard.tla` + `run_tlc.py`** | 紧接阶段 A，在 `S2.4` / `S2.5` 编码前落地 | TLC 穷举 0 违例 + 5 刀撤回变异 5/5 杀伤 + 导出 `gc_rc_guard_traces.json` |
| **B2：`formal/JennyCore/GcCycleAudit.lean`** | 在 `S2.6` 结构设计卡评审前落地 | 零 `sorry` / 零自定义 `axiom` 证明计数充要定理与“先析构后摘根”定理，接入 `formal_check.ts` 审计清单 |
| **B3：`formal/tla/GcTeardownK7.tla`** | 在 `S2.7` 开工前落地 | TLC 穷举 0 违例 + 4 刀撤回变异 4/4 杀伤 + 导出 `gc_teardown_k7_vectors.json` 对齐 `M5` 8 条 |

---

## 7. 待用户拍板清单

以下 5 项设计决策请一次确认（均已附推荐方案），拍板后即按 SOP 转为正式实施计划 / 交接单开工：

| 编号 | 决策项 | 推荐方案 | 备选方案与取舍 |
| :---: | :--- | :--- | :--- |
| **Q1** | **日常门禁与跨机环境策略** | **`E42`（纯 Node <1.5s 消费冻结向量）全环境必跑 + 改 `formal/` 时 `preflight`/`gates` 触发 `formal_check.ts`（缺 Lean/Java 则失败关闭）** | 备选：所有切片都跑 `lake build`。缺点：日常切片多耗 20–40 秒且要求所有无 Lean 远端机装全套工具链 |
| **Q2** | **`pre-commit` 钩子粒度** | **触及 `formal/` 时 `pre-commit` 只跑秒级静态检查（禁 `sorry`/自定义 `axiom`、防手改 `formal/vectors/`），完整 `lake build`/TLC 放在 `preflight` 与 `ACCEPTING`** | 备选：`pre-commit` 直接跑完整 `lake build` + TLC。缺点：本地小步提交卡顿明显 |
| **Q3** | **Wave 2 双轨建模边界** | **TLA+/TLC 管有限状态机协议（`GcRcGuard` / `GcTeardownK7`）+ Lean 4 管精简核心数学定理（`GcCycleAudit`）与 `F1` 代数** | 备选：全用 Lean 4 写 `F4`/`F5` 全栈操作语义。缺点：工程量数千行，规范微调易整体失效（前车之鉴：`ArenaBrand.lean`） |
| **Q4** | **`formal/docs/` 目录收口** | **既有 `formal/docs/` 原样只读保留作历史存档；合入主线后的所有新形式化任务统一使用顶层 `docs/handoff/`、`docs/log/tasks/`、`docs/tests/`、`docs/ledger/`** | 备选：继续在 `formal/docs/` 维护独立第二套任务目录。缺点：`tickets.ts` 与 `preflight.ts` 需维护双路径，增加流程摩擦 |
| **Q5** | **推进顺序与实施模式** | **先落阶段 A（A1 `F1` 差分桥与 `E42` → A2 `formal_check` 接入 `preflight`/`gates` 与文档收口），再紧接阶段 B（B1 `GcRcGuard.tla`）**；A1/A2 按标准交接单落盘（可由本会话直接分批实施或交给编排器跑） | 备选：先写 `GcRcGuard.tla` 跑通后再接管线。缺点：管线未闭环前 `F1` 仍无自动化防漂移守门 |

---

## 附录 A：独立评审意见（2026-11-27，claude-code）

> **评审基线**：`develop` @ `cca79a64`；文中引用的代码、诊断码、计划条目已逐项对照仓库核实。
> **结论**：**方向认可，修订后再拍板。** 活合同（冻结向量）、Lean / TLA+ 按问题域分工、未触及 `formal/` 时零开销这三点成立；但 M1–M3 三条结构性缺口会改变项目治理口径，M4–M5 两条可行性问题会在 A1 落地时卡住。
> **处置口径**：本附录不改动正文；作者线按条目修订正文后，在下表“处置”列逐条回填（已修订 / 不采纳 + 理由 / 转拍板项）。

### A.1 Major（拍板前需修订）

| 编号 | 问题 | 依据 | 建议 | 处置 |
| :---: | :--- | :--- | :--- | :--- |
| **M1** | **形式化线升为主线硬门禁这一定位变更未列为拍板项。** `E42` 进 `regress` 后，`formal` 事实上成为主线门禁；Q1 只问环境策略，未问定位本身 | [`MEMORY.md`](../../../MEMORY.md) §1 现行口径：“独立验证线，非主线门禁；报出的主线问题由验收线核实后才登记台账” | 新增 **Q6**（formal 定位变更为主线门禁），拍板后同批修订 `MEMORY.md` §1 与 [`formal/README.md`](../../../formal/README.md) | |
| **M2** | **向量地位错位，且缺 `E42` 变红的分诊规则。** §2.2 把 `formal/vectors/` 定为“单一真值源生成物，地位等同 `index.gen.ts`”，§3.1 称向量“完全源自已证定理”；但 Lean 模型是对规范的一种形式化解读，不是规范。`E42` 变红时可能是 Lean 错、编译器错或规范歧义，正文默认以 Lean 为准 | 铁律 1、2；Lean 侧自身出错的先例：`a002af06`（修正 Lean 侧 `E0323` / `E0302` 码）、`df987bba`（修复规范漂移） | 向量改定位为“派生预言机”，不称真值源；新增 **Q7 / 分诊协议**：三种成因分别登记哪本台账（`docs/ledger/compiler.md` / `spec_gap_ledger.md` / formal 侧）、由谁仲裁，规范歧义一律请用户裁定 | |
| **M3** | **规范变更与 Lean 强耦合，与原则 3“零拖慢”冲突。** 按 `spec_change_sop` 同批切换规范、编译器、语料后，若 Lean 未同步，`E42` 必红；而 `f1_known_gaps.json` “只减不增”且只豁免“编译器落后于 Lean”一个方向，导致每次触及谓词 / 组合矩阵的规范变更都被迫同批改 Lean，并在有 `lake` 的机器上重新 sync | [`spec_change_sop.md`](../../rules/spec_change_sop.md)、铁律 3；本文 §1.2 原则 3、§3.1.2 第 3 条 | 二选一：① `spec_change_sop` 增加“formal 影响”项并写明承担方与环境；② 允许以台账号登记反方向的“Lean 待追”豁免，同样适用棘轮收紧 | |
| **M4** | **三态与布尔不对齐。** 编译器谓词返回 `"yes" \| "no" \| "deferred"`，JSON 13 项均为布尔；STy 的 `param`、`alias0` / `alias1` 正是产生 `deferred` 的情形，正文未定义比对规则 | [`predicates.ts:43`](../../../compiler/src/verify/predicates.ts#L43)（`PredAnswer`）；[`run_tests.ts:360`](../../../compiler/tests/predicates/run_tests.ts#L360) 起的 `deferred` 断言 | 向量字段改三态（或增加 `deferred` 字段），并规定 Lean 侧对应语义（如对含形参的类型求“所有代入下一致”或标未定） | |
| **M5** | **STy → Jenny 类型的转换难度被低估。** ① `Predicates.lean` 目前没有任何 STy → Jenny 表面语法的打印函数，需新写；② `STy.struct (hook : List Effect) (fields : STy)` / `enum` 是匿名抽象结构，喂给编译器须合成带 `drop` 钩子的具名声明，`param` / `alias` 还需泛型与别名声明上下文；③ 打印器与声明合成器不在证明范围内，是新增可信基，“杜绝二次漂移”表述过强；④“经过 `#print axioms` 认证的求值函数”概念不准：`#print axioms` 审计定理的公理依赖，不认证可计算函数，向量可信度来自“与定理共用同一定义”；⑤ 用例生成策略（枚举深度、组合规模）未定，`predicateCases` 规模与耗时预算均无依据 | [`Predicates.lean:37–77`](../../../formal/JennyCore/Predicates.lean#L37)（`STy`）；组合矩阵已有可计算诊断 `PDiag`（`Predicates.lean:694–830`），矩阵导出可行 | A1 前先做小型可行性验证：选 8–10 个类型（含 `struct` / `enum` 带钩子、`param`、`alias`）打通“打印器 + 声明合成 + 三态映射”并实测耗时，再定向量规模与预算；正文改写 ③④ 的表述 | |
| **M6** | **TLA+ → `jrt` 向量桥（§3.2）只有一句话。** TLC 不直接导出可回放的全量轨迹；轨迹选取策略、抽象状态（`rc` 值、守卫栈）到 `jrt` 操作与观测量的映射均未设计；轨迹回放只能做到“抽样一致”，“严格同构”属过度声称。另：§2.1 图示 `E42` 同时比对 `jrt`，§3.2 又写由 `compiler/tests/runtime/` 读取，归属矛盾 | 本文 §2.1、§3.2 | B1 / B3 交接单前补“轨迹选取 + 状态映射 + 观测量”设计；统一 `jrt` 向量的消费方；删去“严格同构” | |
| **M7** | **`GcCycleAudit` 定理①有同义反复风险。** 若 `rc` 定义为“全部强入边计数”，则“`rc = inEdges(U, o)` ⇔ 无 U 外强入边”是直接算术结论，正与 §4.4.1 要求验收线防范的“同义反复空定理”同类。且“证明 `S2.6` 审计不误报不漏报”超出单条 Lean 定理的能力（审计实现在 TS，需另建桥） | 本文 §5 表 `GcCycleAudit.lean` 行、§4.4.1 | 目标定理改为有实质内容的命题：跨堆环（`gc ↔ heap/handle(own) ↔ gc`）下“入边”的计法、“闭合垃圾 ⇔ 不可达”；“不误报不漏报”改为“为审计判据提供已证规格”，并说明到 TS 实现的桥（向量或故障注入模板） | |

### A.2 Minor

| 编号 | 问题 | 建议 | 处置 |
| :---: | :--- | :--- | :--- |
| **N1** | 未实测数字未标“目标值（待实测）”（铁律 7）：`E42` 在 §1.2 写“< 1 秒”，§4.1 与 A1 写“< 1.5 秒”，自相矛盾；“20–40 秒”“20+ 秒”“~180 行 / 5 刀”等亦无实测（`regress` 1.5～3 分钟有 [`implementation_sop.md`](../../rules/implementation_sop.md) §6 出处，可保留） | 统一一个数，全部标“目标值（待实测）” | |
| **N2** | 编号撞名：`formal_check` 检查项 F1–F6 与形式化模块 F0 / F1 / F2 同名（“F1 静态洁净度” vs “F1 谓词”），正文已混用（如“`F1` 差分桥”） | 检查项改名（如 `X1`–`X6`），并避开 SOP 已占用的 `FC`（失败关闭清单） | |
| **N3** | `f1_known_gaps.json` 必须手写，却放在被定为“生成物禁手改”的 `formal/vectors/`；pre-commit“仅改 vectors 即拦截”会误伤它 | 豁免表移出 `formal/vectors/`（如 `compiler/tools/` 或 `formal/gaps/`） | |
| **N4** | 入口命名不一致：§2.1 图与 §4.3 写 `formal-sync`，§4.2 只有 `--sync`；`--mode vectors` 定义了但无调用方 | 按 `*-sync` / `*-check` 惯例统一入口名，删去或用上 `vectors` 模式 | |
| **N5** | 原则 4 的“零 `ofReduceBool`”未落到检查项：F1 只扫 `sorry` / `axiom` | 在 F4 公理白名单写明 `Lean.ofReduceBool`（`native_decide` 同理）必须为 0；明确“导出核心定理”清单的维护方 | |
| **N6** | TLA+ 轨新增 Java + Python（`run_tlc.py`）两个运行时依赖；Q1 只提 Lean / Java，未提 Python；与 `tools/` 零第三方依赖、Windows 编排机的口径不一致 | `run_tlc` 改用 Node 实现并并入 `formal_check.ts`，Q1 补列 Python（若保留） | |
| **N7** | 现有 [`tools/githooks/pre-commit`](../../../tools/githooks/pre-commit) 只是 `preflight.ts --hook pre-commit` 的壳，规则在 `preflight.ts`；§4.3 第 3 条写成钩子内逻辑。另用户提交不走钩子（`core.hooksPath` 有意缺省） | 新规则写进 `preflight.ts` 的 hook 分支；注明“拦截手改”由 preflight 第 9 项兜底 | |
| **N8** | §4.4.1 在 `ACCEPTING` 重跑 `formal_check`，而同一提交已在 `PREFLIGHT` 跑过，与 [`acceptance_sop.md`](../../rules/acceptance_sop.md) §2.2“严禁层层加码”冲突 | 复用 `PREFLIGHT` 的 JSON 报告（提交态一致时），或写明在导出副本重跑的必要性 | |
| **N9** | Q3 推荐方案实际意味着放弃 [`formal_spec_verification_plan.md`](../../../formal/docs/plan/formal_spec_verification_plan.md) 中的 F4 / F5 与交接单 `T-20261111-formal-f4-f5.md`，正文未明说 | Q3 写明“原 F4 / F5 计划作废”；拍板后在原计划加停止标记（`formal/docs/` 只读口径下以 Q4 的例外处理或在本文登记） | |
| **N10** | 引用支撑不足：① §1.1 第 3 条引 [Vx 调研](../../research/vx_language_survey.md) §6 证明“百行级 TLA+ 秒级穷举更合适”，但 §6.1 只说 Vx 组合使用 Lean 与 TLA+；② “`F1` 累计 4 处规范漂移”在 `formal/docs/log/tasks/T-20261127-formal-f1-sync.md` 中无数字出处 | 改为有出处的表述，或删去 | |
| **N11** | 本设计任务 `T-20261127-formal-pipeline-design` 在 `docs/log/tasks/` 与 `formal/docs/log/tasks/` 均无任务日志（铁律 10） | 补任务日志 | |

### A.3 建议修订路径

1. 补拍板项 **Q6**（formal 定位变更为主线门禁）与 **Q7**（`E42` 变红的分诊与仲裁规则），对应 M1、M2。
2. A1 前做可行性验证：8–10 个类型打通“打印器 + 声明合成 + 三态映射”并实测耗时，再定向量规模与预算，对应 M4、M5、N1。
3. 在 `spec_change_sop` 加 formal 影响项，或开放反方向“Lean 待追”豁免，对应 M3。
4. B1 / B3 交接前补轨迹选取与状态映射设计；B2 改写目标定理，对应 M6、M7。

---

## 修改日志

| 日期 | 提交 | 变更要点 |
| :--- | :--- | :--- |
| 2026-11-27 | 首版草案 | 首版起草：确立双轨分层（Lean 4 + TLA+/TLC）、冻结真值向量活合同（`E42`）、四大主线管线触点（`regress`/`preflight`/`githooks`/`orchestrator`）与 Wave 2 GC 实战排期 |
| 2026-11-27 | 评审 | 追加附录 A：claude-code 独立评审意见（Major 7 条、Minor 11 条与修订路径；正文未改动） |
