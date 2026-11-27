# T-20261127-formal-a1-f1-oracle：`df987bba` 基线复核 + `F1` 分极性三态定理 + 派生向量 `f1_predicates.json` + `E42` 预言机门禁与双向豁免表（A1）

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261127-formal-a1-f1-oracle.md`](../../handoff/T-20261127-formal-a1-f1-oracle.md)、[`docs/design/tools/formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) §3.1、§3.3、§4.1、§6 切片 `A1`（Q1–Q7 与编码前用户裁定 Q1=A 已拍板）
- **分支和起点：** `orch/T-20261127-formal-a1-f1-oracle`，基准 `HEAD` = `453aec67`（对照基准 `develop`）

---

## 第 0 步：触点扫描、基线复核与结构设计卡

### 0.1 基准环境与触点扫描

- **基准提交与构建实测（`HEAD` = `453aec67`）**：
  - `cd formal && lake build`：退出码 `0`（21/21 作业通过，0 warning）。
  - `cd formal && lake exe jenny_proto`：退出码 `0`（F0 17/17、F1 86/86、F2 29/29 通过）。
  - Node 版本：`v26.12.1`；`lake` 位于 `/home/ubuntu/.elan/bin/lake`（`lean-toolchain` = `leanprover/lean4:v4.35.0`）。
- **检索目录与口径（供验收线同口径复核）**：
  - 非 `private` 定理全量清单：`grep -rn "^theorem " formal/JennyCore/`（当前基线共 180 条，覆盖 `formal/README.md` §3 列出的 28 条导出核心定理及全部辅助定理）。
  - 编译器诊断落点核查：`grep -rn "E0327\|E0203\|E0353\|E0304\|E0305\|E0323\|E0331\|E0301\|E0302\|E0704" compiler/src/sema/ compiler/src/verify/`。
  - 台账格式守卫核查：`tools/lib/ledger_rules.ts:43-45`（`TABLE_ID_RE` / `CARD_HEAD_RE` 支持 `[A-Z]{1,3}\d+`，天然接受 `FM01` 等 `FMxx` 编号）。
- **触点清单（改什么 / 不改什么）**：

| 类别 | 文件路径 | 动作 | 说明 |
| :--- | :--- | :---: | :--- |
| 规范条款（只读依据） | `core/01` §6–§7、`core/02` §1、`next/00` §1.7–§1.7.1、`next/01` §4.1/§4.3、`next/02` §1/§5.1、`next/04` §4.1/§4.2/§6.2/§6.5/§6.6、`next/05` §5.3、`next/08`、`library/builtin/marker.jni`、`P-33` §3/§9/Q4-A1 | 只读 | 不修改现行语言规范与真值源 |
| Lean 4 模型与导出 | `formal/JennyCore/Predicates.lean` | 修改 | 修正 `F1-B1`～`F1-B6`；新增 `Pred3`、`Storage5`、`ParamBound`、`SlotName`（15 槽）、`evalSlot3`、四组零 `sorry` 分极性定理、`renderJennyType`、有界用例生成与确定性 JSON 序列化 |
| Lean 4 CLI 入口 | `formal/Main.lean` | 修改 | 支持 `--dump-f1-vectors` 输出 JSON 至 stdout；未知参数非零退出；无参保持原 F0/F1/F2 全量探针 |
| Lean 4 公理审计脚本 | `formal/tools/audit_axioms.lean` | 新建 | 覆盖 `formal/JennyCore/*.lean` 全部非 `private` `theorem`（含既有 28 条核心定理 + 本单新增 4 组核心定理 + 其余辅助定理），供 `lake env lean tools/audit_axioms.lean` 验证仅依赖 `{propext, Classical.choice, Quot.sound}` |
| 派生预言机冻结向量 | `formal/vectors/f1_predicates.json` | 新建 | 由 `cd formal && lake exe jenny_proto --dump-f1-vectors` 直接生成，禁止手改 |
| 纯 Node 预言机差分器 | `compiler/tools/formal_diff.ts` | 新建 | 进程内调用 `predicates.ts` 与 `checkModule(..., allowVnext = true)` + `resetCompilerState()`，校验 `predicateCases` 与 `matrixCases`，实现双向棘轮与 `--no-formal-lags` |
| 双向棘轮豁免表 | `compiler/tools/formal_diff.gaps.json` | 新建 | 登记经本步核实的 `compiler_lags` 与 `formal_lags` 初始条目 |
| 回归门禁与清单 | `compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md` | 修改 | 追加 `E42`（`形式化预言机差分`）并同步清单 §1 |
| 形式化台账 | `docs/ledger/formal.md`、`docs/ledger/README.md` | 新建/修改 | 按 `docs/ledger/README.md` §2 新建 `FMxx` 台账并补索引行 |
| 任务闭环文档 | `docs/log/tasks/T-20261127-formal-a1-f1-oracle.md`、`docs/handoff/T-20261127-formal-a1-f1-oracle.md` | 修改 | 实施完成后补日志实测与交接单末尾 `## 完成情况汇总` |

- **明确不改什么**：
  - 不改 `compiler/src/` 任何文件（零语义行为变更，不新增平行状态表，不新增模块级可变状态，`E37` / `E40` 零触碰）。
  - 不写 `tools/formal_check.ts`，不改 `tools/preflight.ts` 与 `tools/orchestrator/`（全部归 `A2`）。
  - 不修改 `formal/docs/` 下任何历史文件（遵循 Q4 只读边界）。
  - 不改现行语言规范与 `compiler/tests/spec_corpus/`。
- **逐阶段无平行状态表确认（对照 `compiler_architecture_guide.md` §1）**：
  - `formal_diff.ts` 仅作为只读消费者处于流水线末端，直接复用 `src/frontend/lexer.ts`、`src/frontend/rd_parser.ts`、`src/core/lower.ts`、`src/verify/predicates.ts`（`baseIndex`/`withTypeParams`/全部 13 个导出函数）、`src/sema/check.ts`（`checkModule`）与 `src/state_reset.ts`（`resetCompilerState`）；不复制任何谓词规则或 AST 状态表。

---

### 0.2 `df987bba` 基线复核与 §3.3 三向分诊

对照现行规范与 `453aec67` 编译器实测，逐条核查 `df987bba`（`T-20261127-formal-f1-sync`）的四项同步内容，并系统排查 `Predicates.lean` 既有基线缺陷：

#### 0.2.1 `df987bba` 四项同步逐条自查表

| 同步项 | `df987bba` 改动摘要 | 规范对照与实测核查结论 | 发现编号 |
| :--- | :--- | :--- | :---: |
| 1. 废弃 F3 `ArenaBrand`（对齐 `P-35`） | 删除 `ArenaBrand.lean`（-6,625 行）及 `Predicates.lean`/`Main.lean`/`JennyCore.lean` 全部 `arenaBrand` 分支 | ✅ **忠实无误**：全仓 `formal/` 零 `arenaBrand` / `inFrozenFragment` 残留 | — |
| 2. 废除 Arena 冻结 `Vec`（对齐 `P-07 §3.3.3` / `next/04 §6.2`） | `arenaStorable (.vec _) = false`，删 `inFrozenFragment`，升级 `needsDrop_not_arena` 与 `arenaStorable_implies_trivialCopy` | ⚠️ **主体忠实，发现 1 处既有基线漏同步**：`Predicates.lean:179` 仍将 `arenaStorable .unit = true`，与 `P-33 §9.2`（L358）、`next/04 §6.2`（L522）及 `predicates.ts:598`（`void` 非 `ArenaStorable`）矛盾 | `F1-B1` |
| 3. 补齐 `arena []T` / `arena(mut) []T` 与 `E0327`（对齐 `P-07 §3.3` / `next/00 §1.7.1`） | `arena (.slice u)` / `arenaMut (.slice u)` 合法当且仅当 `arenaStorable u`，否则 `E0327`；`arena Vec`/`arena String` 报 `E0327`；`arena(mut) str` 报 `E0323`；其他视图判 `E0203` | ⚠️ **存在偏差（重点分诊项）**：对含视图字段的具名结构体 `struct ViewS { s: str }` 或 `(i64, str)`，`Predicates.lean:785-794` 在 `arena` / `arena(mut)` 内层判 `E0203`（并在 `requiredF1:2817` 写 `"arena(mut) struct view = E0203"`），与专卷 `next/04 §6.2`、`next/08` `E0327`、`next/00 §1.7.1` L176 第 1 列及 `P-33 §9.3` 冲突（详见 §0.2.2） | `F1-B5` |
| 4. 新增 `gc(weak)? T` 的 `E0353` 与 `P-33` `NonView`/`Boxable`（对齐 `S2.4-0 Q5` / `P-33`） | 新增 `PDiag.E0353`、`gcWeakOptDiag`、`nonView`、`boxable`、`boxable_implies_nonView` | ⚠️ **主体忠实，遗漏 `P-33 Q4-A1` 的其余 `inst` 阶段 `E0305` 收口**：`optOuter .inst` 仅把 `gcWeak` 改为 `E0305`，对 `.handle`/`.arena`/`.arenaMut`/`.arenaStr`/`.dyn` 仍返回源码码 `E0301`/`E0331`/`E0302`；`cell .inst` 对泛型别名代入视图（`AliasHeap<str>`、`AliasArena1<str>`）仍返 `E0203` 而非 `E0305` | `F1-B6` |

#### 0.2.2 重点分诊：`arena ViewS` / `arena(mut) ViewS`（`E0327` vs `E0203`）逐字核对结论

- **逐字核对现行规范**：
  1. **专卷 `next/04 §6.2`**（L516 表行与 L522 正文）：`视图（str / []T） | ❌ E0327（literal 除外） | ArenaStorable ⟹ ¬IsView`；`检查点：new arena(a) T 的 T、arena T / arena(mut) T / arena []T / arena(mut) []T 中的 T（arena str 与 arena []T / arena(mut) []T 本身是检查点例外，不因内层是 str/[]T 报 E0327）；源码写出的具体类型维持报 E0327`。
  2. **诊断真值源 `next/08`**（L108 与 L89）：`E0327` 明文覆盖“具体类型作为 arena 对象或其切片元素不满足 `ArenaStorable`（需要析构、含 `gc` 内容或视图）”；`E0203` 仅列堆/容器/句柄与 guard，不列 `arena`。
  3. **`next/00 §1.7.1`**（L176 与 L186）：`arena(mut)` 行第 1 列白纸黑字写 `✅ 须 ArenaStorable（即 TrivialCopy ∧ ¬IsView，否则 E0327）`，其第 3 列未出现 `E0203`；第 3 条 L186 写 `arena T / arena []T 具体非 ArenaStorable 报 E0327`。
  4. **`P-33 §9.3`**（2026-11-23 拍板，`S2.3-1a` 独立验收落地）：具体类型维持 `E0327`，`arena []str` 报 `E0327` 不报 `E0203`；`bounds.ts:436-481` + `arena_typing.ts:174` 实测对 `arena ViewS`、`arena (i64, str)`、`arena(mut) ViewS` 均唯一报 `E0327_ARENA_TYPE_NOT_STORABLE`（而 `heap ViewS` 确报 `E0203`）。
  5. **两处文字偏差（核对补充项 1，已登记 `G-45`）**：`next/00 §1.7.1` **L175** `arena` 行第 3 列（视图 `str` / `[]T` 列）尾部残留 `；其余 ❌ E0203`，且 **L186** 第 3 条正文仍写“非视图值类型 `arena T` 须 `ArenaStorable`”，两处均系 `P-07 §3.3` 与 `P-33 §9` 统一 `ArenaStorable` 之前的历史措辞残留。
- **§3.3 分诊与用户裁定 Q1=A（2026-11-28）**：
  - 用户正式拍板 **Q1 = A**：源码具体 `arena ViewS` / `arena(mut) ViewS` / `arena (i64, str)` / `arena(mut) (i64, str)` 报 **`E0327`**（`arena(mut) str` 维持 `E0323`，`arena []T`/`arena(mut) []T` 切片元素非 `ArenaStorable` 报 `E0327`）；无约束泛型别名代入（`AliasArena1<ViewS>`、`AliasArena1<(i64, str)>`、`AliasArena1<str>`、`AliasArenaMut1<ViewS>`、`AliasArenaMut1<str>`）维持编译器现状 **`E0305`**（`P-33 Q4-A1`）。
  - **已登记官方台账 `G-45`**（经 `node tools/ledger_seq.ts alloc G 1 --task T-20261127-formal-a1-f1-oracle` 取号，登记于 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)），覆盖 `next/00 §1.7.1` **L175 与 L186 两处**残留措辞，待后续规范同步单修订。
  - **`source` vs `inst` 非对称说明（核对补充项 2）**：源码具体写 `arena ViewS` 走 `ArenaStorable` 专用码 `E0327`，而泛型别名实例化 `AliasArena1<ViewS>` 走 `P-33 Q4-A1` 泛型构造器边界码 `E0305`；`Predicates.lean` 中 `cell .inst` 的视图分支已同时覆盖单视图 `str` 与复合视图 `ViewS` / `(i64, str)`，并在 `matrixCases` 中双侧锁定（`mat.arena.viewS` / `mat.arena.prod.view` / `mat.arenaMut.viewS` / `mat.arenaMut.prod.view` 为 `["E0327"]`，`mat.inst.arena1.str` / `mat.inst.arena1.viewS` / `mat.inst.arena1.prod.view` / `mat.inst.arenaMut1.str` / `mat.inst.arenaMut1.viewS` 为 `["E0305"]`）。

#### 0.2.3 全部 `Predicates.lean` 基线偏差清单（`F1-B1`～`F1-B7`）

| 编号 | 位置（`Predicates.lean`） | 基线行为 | 规范与编译器实测（`453aec67`） | §3.3 处置 |
| :---: | :--- | :--- | :--- | :--- |
| `F1-B1` | L179 `arenaStorable` | `arenaStorable .unit = true` | `P-33 §9.2` L358 / `next/04 §6.2` L522 / `predicates.ts:598`：`void` 非 `ArenaStorable`（`()` 为解析错 `E0105`） | `A1` 同批修 `Predicates.lean`：`arenaStorable .unit = false` |
| `F1-B2` | L147–176 `hasShared` / `isUniqueMove` / `isSharedValue` | `hasShared` 穿透 `heap`/`vec` 且 `isUniqueMove` 要求 `!hasShared`，致 `heap String`/`Vec<String>`/`(heap i64, String)` 三类全假；`(String, str)` 误判 `SharedValue`；`.fiber` 误判 `!UniqueMove` | `core/02 §1` L22–32、`next/01 §4.1` L511–520、`next/02 §1` L41、`predicates.ts:703-763`：`Storage5` 格 `unique > paramUnknown > view > shared > trivial` | `A1` 同批修 `Predicates.lean`：所有权三槽统一收敛至 `Storage5`（保留 `ownership_disjoint`） |
| `F1-B3` | L835 `optOuter`、L1180–1187 `ForbiddenAt` | `.opt .heapDyn`/`.heapFn`/`.gcDyn`/`.gcFn` 落入 `isRefCtor` 误报 `E0304` | `next/00 §1.7` L153、`§1.7.1` L171–172、`core/01 §6` L253：`heap? dyn P`/`gc? dyn P`/`heap? fn`/`gc? fn` 均合法 | `A1` 同批修 `Predicates.lean`：`optOuter` 对四载体返回 `none`，移除 4 条错误 `ForbiddenAt` 构造子 |
| `F1-B4` | L829 `optOuter`、L1153–1161 `ForbiddenAt` | `.opt (.opt u)`/`.heapOpt`/`.gcOpt`/`.handleOwnOpt` 报 `E0302` | `next/00 §1.7` L153、`next/08` L83：`E0302` 仅限 `dyn P?`；`core/01 §6` 与 `P-27`/`D26` 允许 `(T?)?`（`tests/parser/run_tests.ts:434` 实测往返，编译器 0 诊断） | `A1` 同批修 `Predicates.lean`：`optOuter` 移除 4 项无据双重可空拦截，仅 `.dyn` 报 `E0302`（`inst` 报 `E0305`） |
| `F1-B5` | L785–794 `cell`、L1199–1203 `ForbiddenAt`、L2817 `requiredF1` | `arena ViewS` / `arena(mut) ViewS` 报 `E0203` | 见 §0.2.2：`next/04 §6.2`、`next/08` `E0327`、`next/00 §1.7.1` L176/L186、`P-33 §9.3` 均报 `E0327` | `A1` 同批修 `Predicates.lean`：`arena`/`arenaMut` 非 `str`/非 `[]T` 视图内层报 `E0327`（`arena(mut) str` 保 `E0323`） |
| `F1-B6` | L783–794 `cell`、L827–835 `optOuter` | `inst` 阶段 `.opt (.handle _)`/`.arena`/`.dyn` 仍返 `E0301`/`E0331`/`E0302`，泛型别名代入视图（`AliasHeap<str>`、`AliasArena1<str>`）仍返 `E0203` | `P-33` Q4-A1（2026-11-22 拍板）、`next/00 §1.7.1` L188、`next/08` L86、`post_inst.ts:113-216`：实例化后外层 `?` 与泛型别名代入视图统一报 `E0305`（具体非 `ArenaStorable` 如 `AliasArena1<String>` 维持 `E0327`） | `A1` 同批修 `Predicates.lean`：`optOuter .inst` 全部禁止外层 `?` 统一返 `E0305`；`cell .inst` 非 `shared`/非 `arena []T` 视图载荷返 `E0305` |
| `F1-B7` | L795–800 `cell` | `handle`/`handle(own)`/`borrow`/`borrow(mut)` × `dyn`/`fn` 报 `E0304`（对齐当前书面 `next/00 §1.7.1`） | 编译器报 `E0203`；用户已于 2026-11-17 拍板 `D126` ① 改矩阵为 `E0203`（规范文本待回填） | 暂保 `Predicates.lean` 与书面 `next/00 §1.7.1` 一致，于 `docs/ledger/formal.md` 新建 **`FM01`** 并在 `formal_diff.gaps.json` 记为 `formal_lags`（`D126` ① 回填规范后同批同步清零） |

---

### 0.3 15 槽 × 闭合/开类型对账表（`453aec67` 实测）

下表在 `453aec67` 上以与 `predicates/run_tests.ts` 相同入口实测核验（所有 `predicateCases` 仅收录良构类型，不良构形态如 `Vec<str>`、`Vec<[]i64>`、无约束 `Vec<T>`、`shared(atomic) String` 均归入 `matrixCases`）。简写：`Y = yes`，`N = no`，`D = deferred`。

#### 极性划分（`R7` 最终定稿）
- **`must`（8 槽，无约束 `T` 答 `N`）**：`arenaStorable`、`send`、`sync`、`trivialCopy`、`uniqueMove`、`sharedValue`、`nonViewStrict`、`boxableStrict`
- **`may`（1 槽，无约束 `T` 答 `Y`）**：`needsDrop`
- **`exact3`（6 槽，无约束 `T` 答 `D`）**：`isView`、`treeOnly`、`domainBound`、`mayContainStrongGc`、`nonView`、`boxable`

| 类型与形参约束 | `isV` | `trO` | `dmB` | `arS` | `gcS` | `ndD` | `snd` | `snc` | `trC` | `unM` | `shV` | `nV` | `nVS` | `bx` | `bxS` | 修正后 Lean 对账 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| `i64` / `bool` / `char` / `literal` | N | N | N | Y | N | N | Y | Y | Y | N | N | Y | Y | Y | Y | ✅ 15/15 |
| `void`（`.unit`） | N | N | N | **N** | N | N | Y | Y | Y | N | N | Y | Y | Y | Y | ✅ 修 `F1-B1` 后 15/15 |
| `str` / `[]i64` | Y | N | N | N | N | N | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `String` | N | N | N | N | N | Y | Y | Y | N | N | Y | Y | Y | Y | Y | ✅ 15/15 |
| `i64?` | N | N | N | Y | N | N | Y | Y | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `str?` | Y | N | N | N | N | N | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `(heap i64, String)` | N | N | N | N | N | Y | Y | Y | N | **Y** | **N** | Y | Y | Y | Y | ✅ 修 `F1-B2` 后 15/15 |
| `(String, str)` | Y | N | N | N | N | Y | N | N | N | N | **N** | N | N | N | N | ✅ 修 `F1-B2` 后 15/15 |
| `i64 ! Err` | N | N | N | Y | N | N | Y | Y | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `PlainS<i64>` / `PlainE<i64>` / `[4]i64` | N | N | N | Y | N | N | Y | Y | Y | N | N | Y | Y | Y | Y | ✅ 15/15 |
| `DropS<i64>` / `DropE<i64>` / `Vec<i64>` | N | N | N | N | N | Y | Y | Y | N | Y | N | Y | Y | Y | Y | ✅ 15/15 |
| `DropS<str>` | Y | N | N | N | N | Y | N | N | N | Y | N | N | N | N | N | ✅ 15/15 |
| `heap i64` / `heap? i64` | N | N | N | N | N | Y | Y | Y | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `heap String` / `Vec<String>` | N | N | N | N | N | Y | Y | Y | N | **Y** | **N** | Y | Y | N/Y | N/Y | ✅ 修 `F1-B2` 后 15/15 |
| `handle(own) i64` / `handle(own)? i64` | N | N | Y | N | N | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `handle i64` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `borrow i64` / `borrow(mut) i64` | N | Y | Y | N | N | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `arena i64` / `arena(mut) i64` / `arena str` / `arena []i64` / `arena(mut) []i64` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `BumpArena` | N | N | Y | N | N | Y | N | N | N | Y | N | Y | Y | Y | Y | ✅ 15/15 |
| `gc i64` / `gc? i64` | N | N | Y | N | Y | Y | N | N | N | N | Y | Y | Y | N | N | ✅ 15/15 |
| `gc(weak) i64` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `dyn P` | Y | Y | Y | N | Y | N | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `fn(i64) -> void` | Y | Y | Y | N | Y | Y | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `heap dyn P` / `heap fn(i64) -> void` | N | N | Y | N | Y | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `gc dyn P` / `gc fn(i64) -> void` | N | N | Y | N | Y | Y | N | N | N | N | Y | Y | Y | N | N | ✅ 15/15 |
| `raw i64` | N | N | N | N | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `shared i64` / `shared(rwlock/mutex/atomic) i64` / `shared(..., weak) i64` | N | N | N | N | N | Y | Y | Y | N | N | Y | Y | Y | N | N | ✅ 15/15 |
| `Fiber<i64>` | Y | Y | Y | N | N | Y | N | N | N | **Y** | N | N | N | N | N | ✅ 修 `F1-B2` 后 15/15 |
| `T` `<T>` | D | D | D | N | D | Y | N | N | N | N | N | D | N | D | N | ✅ 15/15 |
| `T?` `<T>` / `T ! Err` `<T>` | D | D | D | N | D | Y | N | N | N | N | N | D | N | N | N | ✅ 15/15 |
| `[]T` `<T>` | Y | D | D | N | D | N | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `(heap i64, T)` `<T>` / `DropS<T>` `<T>` | D | D | D | N | D | Y | N | N | N | Y | N | D | N | D | N | ✅ 15/15 |
| `(String, T)` `<T>` / `PlainS<T>` `<T>` / `[4]T` `<T>` | D | D | D | N | D | Y | N | N | N | N | N | D | N | D | N | ✅ 15/15 |
| `(str, T)` `<T>` | Y | D | D | N | D | Y | N | N | N | N | N | N | N | N | N | ✅ 15/15 |
| `Vec<T>` `<T: NonView>` | N | D | D | N | D | Y | N | N | N | Y | N | Y | Y | Y | Y | ✅ 15/15（`R8` 闭合） |
| `heap T` `<T: Boxable>` | N | D | D | N | D | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `gc T` `<T: Boxable>` | N | D | Y | N | Y | Y | N | N | N | N | Y | Y | Y | N | N | ✅ 15/15 |
| `handle(own) T` `<T: Boxable>` | N | N | Y | N | N | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `handle T` `<T: Boxable>` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `borrow T` `<T: Boxable>` | N | Y | Y | N | N | Y | N | N | N | Y | N | Y | Y | N | N | ✅ 15/15 |
| `arena T` `<T: Boxable + ArenaStorable>` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `arena []T` `<T: ArenaStorable>` | N | N | Y | Y | N | N | N | N | Y | N | N | Y | Y | N | N | ✅ 15/15 |
| `AliasI64` / `AliasHandle` / `AliasWrap<i64>` / `AliasWrap<T>` `<T: Boxable>` | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | 同展开 | ✅ 15/15 |

> **零谓词豁免确认**：全部良构闭合与开类型 `predicateCases` 在修复 `F1-B1`、`F1-B2` 后与 `predicates.ts` **100% 15/15 吻合**，无需向 `formal_diff.gaps.json` 添加任何谓词豁免项。

---

### 0.4 `compiler/tools/formal_diff.gaps.json` 初始条目规划

全部初始豁免均落在 `matrixCases`（`struct Probe { x: <jennyType> }`，`allowVnext = true` 实测确认）：

| 类别 | `direction` | `owner` | 对应矩阵格范围（`453aec67` 实测） | 理由与清收时机 |
| :--- | :---: | :---: | :--- | :--- |
| `gc(weak)? T` 源码与别名展开 | `compiler_lags` | `S2.4` | `gc(weak)? i64`、`AliasGcWeak?`、`AliasGcWeak1<i64>?`（Lean `E0353` vs 编译器 `[]`） | `S2.4-0 Q5` 已登记 `E0353`，检查器分支随 `S2.4` 放开 `gc` 时落地（注：泛型外层 `AliasOpt<gc(weak) i64>` 已报 `E0305`，零豁免） |
| `gc(weak)` 套 `dyn`/`fn` | `compiler_lags` | `S2.4` | `gc(weak) dyn P`、`gc(weak) fn() -> void`（Lean `E0304` vs 编译器 `[]`） | `bounds.ts:435` 未排除 `gc(weak)`，`D126` ② / `S2.4-0 Q5` 随 `S2.4` 放开 `gc` 时落地 |
| `shared` / `shared(m, weak)` 行（非 `atomic`） | `compiler_lags` | `D126` | `shared` / `shared(mutex)` / `shared(mutex, weak)` 套视图、`dyn`、`fn`、`Vec<borrow i64>`、非 `Send` 值及外层 `(shared i64)?`（Lean `E0704`/`E0304` vs 编译器 `[]`） | `D126` ② 开放中，`shared` 行待并发波次（`next/02`）落地（注：`shared (heap i64)` 已报 `E0304`，`shared (dyn P?)` 已报 `E0302`，零豁免） |
| `shared(atomic)` 非标量载荷 | `compiler_lags` | `D95` | `shared(atomic) Plain2`、`shared(atomic) String`、`shared(atomic, weak) String`（Lean `gapAtomicScalar` vs 编译器 `[]`） | `D95` 开放中，非标量限制与诊断码待并发波次收口 |
| `raw` 行（阶段 4） | `compiler_lags` | `D126` | `raw str`、`raw ViewS`、`raw dyn P`、`raw fn() -> void`、`raw Vec<i64>`、`raw String`、`raw (i64?)`（Lean `E0203`/`E0304`/`stage4Raw` vs 编译器 `[]`） | `D126` ② 开放中，随阶段 4 `next/06` 落地（注：`raw (heap i64)` 已报 `E0304`，零豁免） |
| `handle`/`handle(own)`/`borrow`/`borrow(mut)` 套 `dyn`/`fn` | `formal_lags` | `FM01` | 8 格：`{handle, handle(own), borrow, borrow(mut)} × {dyn P, fn() -> void}`（Lean 按书面 `next/00 §1.7.1` 给 `E0304` vs 编译器给 `E0203`） | 用户已于 2026-11-17 拍板 `D126` ① 改矩阵为 `E0203`；待 `next/00 §1.7.1` 回填后同步 `Predicates.lean` 清零 `FM01` |

> **双向棘轮保证**：上述所有条目在实施完成后由 `formal_diff.ts` 逐条校验，任一格两边实测一致立即报错退出；后续 `S2.4` 落地 `E0353` / `gc(weak) dyn` 时，`E42` 将自动报过期提醒删去对应 `compiler_lags` 条目。

---

### 0.5 结构设计卡

#### 0.5.1 Lean 4 数据结构与 15 槽三态求值（`formal/JennyCore/Predicates.lean`）

1. **三态、存储格与形参约束**：
   ```lean
   inductive Pred3 where
     | yes | no | deferred
     deriving DecidableEq, Repr, Inhabited

   inductive Storage5 where
     | trivial | shared | view | paramUnknown | unique
     deriving DecidableEq, Repr, Inhabited

   /-- 形参约束上下文（不改动既有 STy 构造子，保持全部既有 180 条定理零破坏） -/
   inductive ParamBound where
     | bare          -- <T>
     | nonView       -- <T: NonView>
     | boxable       -- <T: Boxable>
     | arenaStorable -- <T: ArenaStorable>（含超特征 TrivialCopy: NonView）
     | boxableArena  -- <T: Boxable + ArenaStorable>
     | trivialCopy   -- <T: TrivialCopy>（含超特征 NonView）
     | sharedValue   -- <T: SharedValue>（含超特征 NonView）
     | uniqueMove    -- <T: UniqueMove>
     | send          -- <T: Send>（含超特征 NonView）
     | sync          -- <T: Sync>（含超特征 NonView）
     deriving DecidableEq, Repr, Inhabited

   inductive SlotName where
     | isView | treeOnly | domainBound | arenaStorable | mayContainStrongGc
     | needsDrop | send | sync
     | trivialCopy | uniqueMove | sharedValue
     | nonView | nonViewStrict | boxable | boxableStrict
     deriving DecidableEq, Repr, Inhabited
   ```
   - `Storage5.combine` 严格按格序 `unique > paramUnknown > view > shared > trivial` 合并；闭合基例 `storage5 (fun _ => .bare) t` 同时作为 `isUniqueMove`/`isSharedValue`/`isTrivialCopy` 的单一定义来源（修复 `F1-B2`，保持 `ownership_disjoint` 恒成立）。
   - `evalSlot3 (Γ : Nat → ParamBound) (s : SlotName) (t : STy) : Pred3`：
     - `isView3`（`exact3`）、`treeOnly3`（`exact3`）、`domainBound3`（`exact3`）、`mayContainStrongGc3`（`exact3`）采用 Kleene `or3`；
     - `needsDrop3`（`may`）在 `.param i` 上对 `trivialCopy`/`arenaStorable`/`boxableArena` 返 `.no`，其余返 `.yes`，结构节点用 `or3`；
     - `arenaStorable3`（`must`）在 `.param i` 上仅对 `arenaStorable`/`boxableArena` 返 `.yes`，其余返 `.no`，结构节点用 `and3`；
     - `send3` / `sync3`（`must`）在 `.param i` 上仅对 `send` / `sync` 返 `.yes`，其余返 `.no`（`shared` 按模态复用 `send3`/`sync3`）；
     - `trivialCopy3` / `uniqueMove3` / `sharedValue3`（`must`）由 `storage5 Γ t` 直接判等输出 `.yes`/`.no`；
     - `nonView3`（`exact3`）= `Pred3.not3 (isView3 Γ t)`；`nonViewStrict3`（`must`）= 若 `isView3 Γ t = .no` 则 `.yes` 否则 `.no`；
     - `boxable3`（`exact3`）对引用构造器 / `.opt _` / `.result _ _` 返 `.no`，对 `.param i` 若 `Γ i ∈ {boxable, boxableArena}` 返 `.yes` 否则 `.deferred`，其余递归取 `nonView3 Γ t`；`boxableStrict3`（`must`）同上但在未知 `.param i` 处返 `.no`。

2. **四组零 `sorry` 机器证明定理精确签名**：
   ```lean
   /-- 闭合类型满足形参约束的语义谓词（与 marker.jni + next/05 §5.3 E0335 一致） -/
   def SatBound (b : ParamBound) (τ : STy) : Prop :=
     match b with
     | .bare          => True
     | .nonView       => nonView τ = true
     | .boxable       => boxable τ = true
     | .arenaStorable => arenaStorable τ = true ∧ treeOnly τ = false
     | .boxableArena  => boxable τ = true ∧ arenaStorable τ = true ∧ treeOnly τ = false
     | .trivialCopy   => isTrivialCopy τ = true ∧ treeOnly τ = false
     | .sharedValue   => isSharedValue τ = true
     | .uniqueMove    => isUniqueMove τ = true
     | .send          => send τ = true
     | .sync          => sync τ = true

   def GroundSubst (Γ : Nat → ParamBound) (σ : Nat → STy) : Prop :=
     ∀ i, paramFree (σ i) = true ∧ aliasFree (σ i) = true ∧ SatBound (Γ i) (σ i)

   def IsMustSlot : SlotName → Prop
     | .arenaStorable | .send | .sync | .trivialCopy | .uniqueMove
     | .sharedValue | .nonViewStrict | .boxableStrict => True
     | _ => False

   def IsMaySlot : SlotName → Prop
     | .needsDrop => True
     | _ => False

   def IsExact3Slot : SlotName → Prop
     | .isView | .treeOnly | .domainBound | .mayContainStrongGc
     | .nonView | .boxable => True
     | _ => False

   -- [定理 1] 闭合无别名类型：15 槽三态精确退化为二值定义
   theorem slot3_ground_exact (Γ : Nat → ParamBound) (s : SlotName) (t : STy)
       (hp : paramFree t = true) (ha : aliasFree t = true) :
       evalSlot3 Γ s t = Pred3.ofBool (evalSlotGround s t)

   -- [定理 2] must 8 槽单向证真健全：答 .yes 蕴含全部合法闭合代入下为 true
   theorem must_slot_subst_sound (Γ : Nat → ParamBound) (s : SlotName) (hs : IsMustSlot s)
       (t : STy) (ha : aliasFree t = true)
       (hYes : evalSlot3 Γ s t = .yes) :
       ∀ σ, GroundSubst Γ σ → evalSlotGround s (subst σ t) = true

   -- [定理 3] may 1 槽（needsDrop）单向免析构健全：答 .no 蕴含全部合法闭合代入下为 false
   theorem may_slot_subst_sound (Γ : Nat → ParamBound) (s : SlotName) (hs : IsMaySlot s)
       (t : STy) (ha : aliasFree t = true)
       (hNo : evalSlot3 Γ s t = .no) :
       ∀ σ, GroundSubst Γ σ → evalSlotGround s (subst σ t) = false

   -- [定理 4] exact3 6 槽双向健全：.yes 蕴含全为 true，.no 蕴含全为 false
   theorem exact3_slot_subst_sound (Γ : Nat → ParamBound) (s : SlotName) (hs : IsExact3Slot s)
       (t : STy) (ha : aliasFree t = true) :
       (evalSlot3 Γ s t = .yes → ∀ σ, GroundSubst Γ σ → evalSlotGround s (subst σ t) = true) ∧
       (evalSlot3 Γ s t = .no  → ∀ σ, GroundSubst Γ σ → evalSlotGround s (subst σ t) = false)
   ```
   > **非同义反复说明**：`evalSlotGround` 调用的是闭合二值定义（`isView`/`treeOnly`/`domainBound`/`arenaStorable`/`mayContainStrongGc`/`needsDrop`/`send`/`sync`/`isTrivialCopy`/`isUniqueMove`/`isSharedValue`/`nonView`/`boxable`），`evalSlot3` 是独立的带形参约束三态符号求值器；四条定理对 `STy` 做结构归纳证明符号求值在任意 `GroundSubst` 代入下的健全性。其中 `trivialCopy` / `arenaStorable` / `boxableArena` 的 `treeOnly τ = false` 显式写进 `SatBound`，诚实对应 `next/05 §5.3` `E0335`（`TreeOnly` 禁入 `gc(weak)`/`arena`/`raw`），绝不隐匿假设。

#### 0.5.2 `renderJennyType` 与三层有界枚举规模规划

- **`renderJennyType : STy → Option String`（轻型 Bridge TCB）**：
  - 原子：`scalar .i64/.bool/.char` → `"i64"`/`"bool"`/`"char"`；`.lit` → `"literal"`；`.unit` → `"void"`；`.str` → `"str"`；`.string` → `"String"`；`.arenaStr` → `"arena str"`；`.bumpArena` → `"BumpArena"`；`.dyn` → `"dyn P"`；`.fnTy` → `"fn(i64) -> void"`；`.heapDyn` → `"heap dyn P"`；`.heapFn` → `"heap fn(i64) -> void"`；`.gcDyn` → `"gc dyn P"`；`.gcFn` → `"gc fn(i64) -> void"`；`.fiber` → `"Fiber<i64>"`；`.param 0` → `"T"`（其他 `i > 0` 返 `none`）。
  - 复合：`.slice t` → `"[]" ++ atom(t)`；`.opt t` → 对需括号的内层（`slice`/`array`/`fn`/`opt`/`result`/`ref`）加括号或规范前缀（`heap?`/`gc?`/`handle(own)?`/`handle?`/`arena?`/`arena(mut)?`/`gc(weak)?`/`borrow?`/`borrow(mut)?`/`raw?`），与 Jenny 文法 100% 往返；`.prod a b` → `"(" ++ a ++ ", " ++ b ++ ")"`；`.result ok err` → 仅当 `err` 为固定错误型时渲染 `ok ++ " ! Err"`（非 `TypeRef` 直接内层）；`.struct [] f` → `"PlainS<" ++ f ++ ">"`；`.struct (_::_) f` → `"DropS<" ++ f ++ ">"`；`.enum [] f` → `"PlainE<" ++ f ++ ">"`；`.enum (_::_) f` → `"DropE<" ++ f ++ ">"`；`.array t` → `"[4]" ++ atom(t)`；`.vec t` → `"Vec<" ++ t ++ ">"`；`.arena .str` → `none`（由 `.arenaStr` 唯一表达）。
  - 别名：`.alias0 0` → `"AliasHandle"`、`.alias0 2` → `"AliasArena"`、`.alias0 3` → `"AliasGcWeak"`、`.alias0 4` → `"AliasI64"`；`.alias1 0 arg` → `"AliasWrap<" ++ arg ++ ">"`（展开 `handle arg`），其余实例化别名（`AliasOpt`/`AliasHeap`/`AliasArena1`/`AliasArenaMut1`/`AliasArenaSlice1`）由 `matrixCases` 显式构造对应 `inst` 条目。
- **三层有界枚举预估规模（实测后锁定准确数）**：
  - **`predicateCases`（仅收录良构类型，预估 ~95–120 格）**：
    1. 第 1 层原子与基础载体全覆盖（~28 格）：`i64`、`bool`、`char`、`literal`、`void`、`str`、`String`、`[]i64`、`[4]i64`、`i64?`、`str?`、`(i64, bool)`、`(i64, str)`、`(heap i64, String)`、`(String, str)`、`i64 ! Err`、`str ! Err`、`PlainS`/`DropS`/`PlainE`/`DropE`、`Vec<i64>`、`Vec<String>`、`BumpArena`、`dyn P`、`fn(i64) -> void`、`heap dyn`/`heap fn`/`gc dyn`/`gc fn`、`Fiber<i64>`；
    2. 第 2 层全部引用构造器闭合基例（~25 格）：`heap`/`heap?`/`handle(own)`/`handle(own)?`/`handle`/`borrow`/`borrow(mut)`/`arena`/`arena(mut)`/`arena str`/`arena []i64`/`arena(mut) []i64`/`gc`/`gc?`/`gc(weak)`/`raw`/`shared` 四模态 × 强弱（良构标量载荷）；
    3. 第 3 层开类型与约束形参 + 别名展开（~45–65 格）：bare `<T>`（`T`、`T?`、`[]T`、`[4]T`、`(i64, T)`、`(heap i64, T)`、`(String, T)`、`(str, T)`、`PlainS<T>`、`DropS<T>`、`PlainE<T>`、`DropE<T>`、`T ! Err`）；受约束开类型（`<T: NonView>` 下的 `Vec<T>`、`<T: Boxable>` 下的 `heap T`/`gc T`/`handle(own) T`/`handle T`/`borrow T`、`<T: Boxable + ArenaStorable>` 下的 `arena T`/`arena(mut) T`、`<T: ArenaStorable>` 下的 `arena []T`/`arena(mut) []T`、`<T: TrivialCopy>`/`<T: SharedValue>`/`<T: UniqueMove>`/`<T: Send>`/`<T: Sync>` 的 `T` 与 `PlainS<T>`）；别名 `AliasI64`/`AliasHandle`/`AliasWrap<i64>`/`AliasWrap<T>`。
  - **`matrixCases`（正反组合网格，预估 ~130–160 格）**：
    1. 外层 `?` 全网格（`source` + `inst`）：`dyn P?`、合法 `heap?`/`gc?`/`handle(own)?`/`raw?`/`(heap dyn P)?`/`(gc dyn P)?`/`(i64?)?`、禁用 `handle?`/`arena?`/`arena(mut)?`/`arena? str`/`arena? []i64`/`gc(weak)?`/`borrow?`/`borrow(mut)?`/`(shared i64)?`，及 `AliasOpt<...>` 实例化期；
    2. 13 类引用构造器 × 7 类直接内层（值 / 容器 / 视图含 `ViewS` 与 `[]T` / `dyn` / `fn` / 嵌套 ref / `T?` 含 `dyn P?`）；
    3. 别名展开与实例化期（`AliasHandle?`、`AliasArena?`、`AliasGcWeak?`、`AliasHeap<heap i64 | i64? | str>`、`AliasArena1<String | str | heap i64 | i64?>`、`AliasArenaSlice1<i64 | String | str>`、`AliasGcWeak1<i64>?`）与 `R8` 不良构容器对照（`Vec<str>`、`Vec<[]i64>`、`Vec<T>` 无约束）。
  - **预期 `E42` 耗时**：参考 `A0` 实测（420 谓词行 `31.7 ms` + 260 次 `checkModule` `285.6 ms`），本单 ~250 格预期总耗时 **< 0.5 s（目标值，待实测）**，远低于 `1.5 s` 预算。

#### 0.5.3 `compiler/tools/formal_diff.ts` 固定夹具头与匹配协议

- **固定夹具头（Fixture Prelude）**：
  ```jenny
  pub trait P {}
  pub struct PlainS<T> { v: T }
  pub struct DropS<T> { v: T }
  impl<T> DropS<T> { fn drop(own self) {} }
  pub enum PlainE<T> { A(T), B }
  pub enum DropE<T> { A(T), B }
  impl<T> DropE<T> { fn drop(own self) {} }
  pub struct ViewS { s: str }
  pub struct Plain2 { a: i64, b: bool }
  pub error Err { Bad(i64) }
  pub type AliasI64 = i64
  pub type AliasHandle = handle i64
  pub type AliasArena = arena i64
  pub type AliasGcWeak = gc(weak) i64
  pub type AliasWrap<T> = handle T
  pub type AliasHeap<T> = heap T
  pub type AliasOpt<T> = T?
  pub type AliasArena1<T> = arena T
  pub type AliasArenaMut1<T> = arena(mut) T
  pub type AliasArenaSlice1<T> = arena []T
  pub type AliasBorrow1<T> = borrow T
  pub type AliasGcWeak1<T> = gc(weak) T
  ```
  （已在 `453aec67` 实测 `PRELUDE_DIAGS = []`，零诊断。）
- **`predicateCases` 校验路径**：
  - 构造 `fn probe<typeParams>(x: <wrapped>) -> void { }`（含 `!` 的 `T ! E` 包装为 `PlainS<T ! E>` 解出实参节点，同 `tests/predicates/run_tests.ts:86`）；
  - 调用 `lex` + `parseTokens`（要求 0 解析诊断）+ `coreOf` + `withTypeParams(baseIndex(...), f.typeParams)`，逐一比对 15 槽字符串值。
- **`matrixCases` 校验路径**：
  - 每次检查前调用 `resetCompilerState()`；
  - 构造 `${PRELUDE}\npub struct Probe<typeParams> { x: <jennyType> }\n`（若用例带 `extraDecl` 则附于 `Probe` 之前）；
  - 调用 `lex` + `parseTokens`（要求 0 解析诊断）+ `checkModule(r.file, [], null, null, true)`；过滤 `isWarningCode` 警告后取错误码短前缀集合 `actualCodes`（取 `_` 之前如 `E0304`）；
  - 判定规则（按核对补充项 7 升级为精确码集合相等）：
    - `expectedDiags: string[]`（经去重排序）与 `actualCodes: string[]`（经去重排序）做**精确集合相等**比对（不用 `.has()` 宽容匹配）；
    - 对合法级联双码（`<ctor> ((dyn P)?)`：非 `arena`/`shared`/`raw` 构造器在 `source` 期同时触发视图逃逸 `E0203` 与可空 `dyn` `E0302` → `["E0203", "E0302"]`；`arena`/`arena(mut)` 同时触发 `E0327` 与 `E0302` → `["E0302", "E0327"]`；`shared`/`raw` 为单码 `["E0302"]`）由 Lean `matrixExpectedDiags` 精确导出双码集合，严禁靠宽容匹配掩盖多报/漏报；
    - 哨兵码 `stage4Raw` / `gapAtomicScalar` 不会出现在编译器实测码中，必须由 `gaps.json` 合法条目认领，并受 `FC-9` `observed` 冻结校验约束。
- **CLI 参数与输出**：
  - 支持 `--no-formal-lags`（发现任何 `formal_lags` 豁免时非零退出，供波次出口门禁复用）；未知参数返回退出码 `2`；
  - 末尾固定打印摘要行：`predicate X/X, matrix Y/Y (compiler_lags=M, formal_lags=N)`。

#### 0.5.4 编号必做失败关闭防线清单（Fail-Closed Checklist）

按全部输入解析、AST 消费点、向量格式、豁免表、编译器调用与 CLI 入口系统清点：

| 编号 | 消费点 / 故障面 | 失败关闭动作（不许静默滑过） |
| :---: | :--- | :--- |
| **FC-1** | `formal/vectors/f1_predicates.json` 缺失、JSON 语法错、`schemaVersion !== 1` | `formal_diff.ts` 立即退出码 `1` 并打印明确路径与错误原因 |
| **FC-2** | 向量集为空（`predicateCases.length === 0` 或 `matrixCases.length === 0`）或存在重复 `caseId` | 立即退出码 `1`（防空向量假绿与 ID 覆盖漏检） |
| **FC-3** | `predicateCases` 条目缺任意 1 个槽位、出现非法三态值（非 `"yes" \| "no" \| "deferred"`）或非法 `typeParams` 语法 | 立即退出码 `1`（严禁忽略缺失槽或回退默认） |
| **FC-4** | `matrixCases` 出现未知 `phase`（非 `"source" \| "inst"`）或未知 `expectedDiag`（非 `null` 且不满足 `^E\d{4}$` / `stage4Raw` / `gapAtomicScalar`） | 立即退出码 `1` |
| **FC-5** | 固定夹具头（Fixture Prelude）自身解析或 `checkModule(..., allowVnext = true)` 产出任意错误诊断 | 启动期立即中止并退出码 `1`（防止夹具污染掩盖真实诊断，如第 0 步探针已实测验证的 `AliasHandleOpt` 污染） |
| **FC-6** | 单条 `predicateCases` 或 `matrixCases` 源码解析诊断非空（`parseTokens.diagnostics.length > 0`）或未找到目标 `FnDecl`/`StructDecl` 节点 | 判该格失败并退出码 `1`（严禁将解析失败当作语义诊断放行） |
| **FC-7** | `compiler/tools/formal_diff.gaps.json` 缺失、JSON 语法错、重复 `caseId` 或引用向量中不存在的悬空 `caseId` | 立即退出码 `1`（防僵尸豁免） |
| **FC-8** | `gaps.json` 条目 `direction` 非 `"compiler_lags" \| "formal_lags"`，`reason` 为空，或对称台账校验失败（核对补充项 6：`compiler_lags` 须 `^(D\d+\|S\d+(\.\d+)*)$`，且 `Dxxx` 须存在于 `docs/ledger/compiler.md` 总览表且状态不为 `已关闭`/`已验收`；`formal_lags` 须 `^FM\d+$` 且存在于 `docs/ledger/formal.md` 总览表且状态不为 `已关闭`/`已验收`） | 立即退出码 `1`（双向对称强绑定台账，禁止无主或已关闭台账挂豁免） |
| **FC-9** | **双向棘轮 + `observed` 实测冻结（核对补充项 5）**：`gaps.json` 每条须声明 `observed: string[]`（`^E\d{4}$` 数组）；若该格两边实测已一致（棘轮过期），或编译器实测码集合 ≠ 冻结 `observed`（棘轮漂移，含新级联码/哨兵变化） | 立即退出码 `1` 并点名 `caseId` 与精确差异，要求删除或核实更新豁免 |
| **FC-10** | `--no-formal-lags` 开启时存在任何 `direction === "formal_lags"` 条目，或传入未知 CLI 参数 | `--no-formal-lags` 违规退出码 `1`，未知参数退出码 `2` |
| **FC-11** | `formal/Main.lean` 收到未知命令行参数，或 `renderJennyType` 对枚举列表中的任一 `STy` 返回 `none` | `Main.lean` 打印错误至 stderr 并以退出码 `1` 退出（禁止静默丢弃用例或回退无参模式） |
| **FC-12** | `formal/tools/audit_axioms.lean` 校验全部非 `private` `theorem`：任一定理依赖 `sorryAx`、`Lean.ofReduceBool`、`Lean.trustCompiler` 或任何自定义公理 | 公理审计判定失败（G4 逐行核对输出仅含标准三公理 `{propext, Classical.choice, Quot.sound}`） |

#### 0.5.5 探针维度与 G4 验证计划

1. **Lean 证明与导出验证**：
   - `cd formal && lake build`（退出码 `0`，0 warning）；
   - `cd formal && lake exe jenny_proto`（退出码 `0`，全部 F0/F1/F2 探针通过）；
   - `cd formal && lake env lean tools/audit_axioms.lean`（退出码 `0`，全部非 `private` 定理公理 ⊆ `{propext, Classical.choice, Quot.sound}`）；
   - `cd formal && diff -u <(lake exe jenny_proto --dump-f1-vectors) vectors/f1_predicates.json`（逐字节一致）。
2. **真实 CLI 入口与回归门禁**（提交态导出副本执行）：
   - `cd compiler && node tools/formal_diff.ts`、`node tools/regress.ts --only E42`、`npm run typecheck`；
   - `cd compiler && node tools/regress.ts`、`node tools/regress.ts --catalog`；
   - 因本单修改 `compiler/tools/regress.ts`（命中 `implementation_sop.md` §5 例外），G4 额外执行 `node tools/regress.ts --full --with-cli`；
   - `node tools/preflight.ts --task T-20261127-formal-a1-f1-oracle --base develop`（退出码 `0`）；
   - 不触及 `compiler/src/`，故免跑新种子 `fuzz.ts`。
3. **3 刀撤回变异（在导出副本执行，结果写进日志）**：
   - 变异 1：翻转 `compiler/src/verify/predicates.ts` 中任一谓词分支 → `E42` 精准变红；
   - 变异 2：篡改 `formal/vectors/f1_predicates.json` 中任一格期望码/三态值 → `E42` 精准变红；
   - 变异 3：在 `compiler/tools/formal_diff.gaps.json` 加入一条两边已一致的假豁免项 → `E42` 因棘轮规则（`FC-9`）精准变红。

---

### 0.6 `impact-predict`

本单不修改 `compiler/src/` 及任何 `.jn`/`.jni` 语料文件，预期对全仓 `.jn`/`.jni` 诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待裁定项

无

---

## 做了什么

1. **台账建制与官方取号（根本解决）**：
   - 经 `node tools/ledger_seq.ts alloc G 1 --task T-20261127-formal-a1-f1-oracle` 官方取号 `G-45`，在 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 登记 `G-45`（记录用户裁定 Q1=A 及 `next/00 §1.7.1` L175 与 L186 两处待同步措辞）。
   - 按 [`docs/ledger/README.md`](../../ledger/README.md) §2 新建卡片式形式化台账 [`docs/ledger/formal.md`](../../ledger/formal.md)，登记 `FM01`（关联 `D126` ①，保留 Lean 对齐现行书面 `next/00 §1.7.1` `E0304`，关闭条件明确为“`D126` ① 规范回填并 `spec-sync` 之后，同批改 Lean 并删掉豁免”），并在 `docs/ledger/README.md` §1 补索引行。
2. **Lean 4 基线修复 + 分极性三态定理 + 确定性 JSON 导出（根本解决）**：
   - [`formal/JennyCore/Predicates.lean`](../../../formal/JennyCore/Predicates.lean)：
     - 修复 `F1-B1`～`F1-B6`（`arenaStorable .unit = false`、`Storage5` 格统一所有权三槽、`optOuter` 放行 `heapDyn`/`heapFn`/`gcDyn`/`gcFn` 与 `(T?)?`、`arena`/`arenaMut` 非切片复合视图载荷在 `source` 期报 `E0327`、在 `inst` 期统一按 `P-33 Q4-A1` 报 `E0305`）。
     - 新增 `Pred3`、`ParamBound`（11 构造子，对齐 `library/builtin/marker.jni` 超特征层次）、`Storage5`、`SlotName`（15 槽）、`SlotPolarity`（`must`/`may`/`exact3`）、`evalSlotGround`、`evalSlot3`、`SatBound`、`GroundSubst`，零 `sorry`、零 `native_decide`、零自定义 `axiom` 证明 **5 条公开核心定理**：
       1. `bare_param_polarity_contract`（`Predicates.lean:3252`，核对补充项 4 锚定定理）；
       2. `slot3_ground_exact`（`Predicates.lean:3836`）；
       3. `must_slot_subst_sound`（`Predicates.lean:4210`）；
       4. `may_slot_subst_sound`（`Predicates.lean:4246`）；
       5. `exact3_slot_subst_sound`（`Predicates.lean:4257`）。
     - 新增 `renderJennyType`（非白名单返 `none` 失败关闭 `FC-11`）、`f1PredicateSpecs`（120 格良构闭合/开类型与别名）、`f1MatrixSpecs`（198 格组合矩阵，覆盖外层 `?`、13 构造器 × 7 内层、`source` vs `inst`、`<ctor> ((dyn P)?)` 级联双码及 R8 `Vec<T: NonView>` 边界）与 `dumpF1VectorsJson`。
   - [`formal/Main.lean`](../../../formal/Main.lean)：无参保持 F0/F1/F2 全量探针；`--dump-f1-vectors` 输出 JSON 至 stdout；未知参数或导出失败向 stderr 报错并以退出码 `1` 退出（`FC-11`）。
   - [`formal/tools/audit_axioms.lean`](../../../formal/tools/audit_axioms.lean)：遍历 `formal/JennyCore/*.lean` 全部 **185 条**非 `private` `theorem`（既有 180 条 + 本单新增 5 条），逐条执行 `#print axioms`。
   - [`formal/vectors/f1_predicates.json`](../../../formal/vectors/f1_predicates.json)：由 `lake exe jenny_proto --dump-f1-vectors` 直接生成（120 谓词 + 198 矩阵）。
   - [`formal/README.md`](../../../formal/README.md)：同步模块表、构建/审计命令与探针/定理实测数。
3. **纯 Node 预言机差分器 + 双向棘轮豁免表 + `E42` 门禁（根本解决）**：
   - [`compiler/tools/formal_diff.ts`](../../../compiler/tools/formal_diff.ts)：进程内调用 `predicates.ts` 与内存态 `checkModule(..., allowVnext = true)` + `resetCompilerState()`，落实 `FC-1`～`FC-10`、精确码集合相等、对称台账状态核验与 `observed` 冻结双向棘轮。
   - [`compiler/tools/formal_diff.gaps.json`](../../../compiler/tools/formal_diff.gaps.json)：登记 30 条真实滞后项（`compiler_lags` 20 条：`S2.4` 2、`D95` 1、`D126` ② 17；`formal_lags` 10 条：`FM01` 10；`predicateCases` 0 豁免），每条冻结 `observed` 实测码集合。
   - [`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts) 与 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)：追加 `E42`（`形式化预言机差分`）并登记基线。
4. **未改动 `compiler/src/`**：本单无任何临时补丁，无需退役登记。

### Lean 侧变动清单（核对补充项 3）

- **`formal/README.md` §3 既有 28 条核心定理声明**：**28 条声明全未改**（仅其中部分定理的内部证明脚本随 `F1-B1`～`F1-B6` 定义修正同步更新，声明类型与原文件完全一致）。
- **既有定理受 `F1-B1`～`F1-B6` 影响明细（仅改证明脚本，声明全未变）**：
  1. `arena_not_gc`（`Predicates.lean:522`）：`.unit` 分支随 `F1-B1` 由 `intro _; rfl` 改为 `intro h; simp [arenaStorable] at h`；
  2. `arenaStorable_implies_trivialCopy`（`Predicates.lean:714`）：随 `F1-B2` 改由 `private arenaStorable_implies_storage5_trivial` 证明；
  3. `ownership_disjoint`（`Predicates.lean:763`）：随 `F1-B2` 改为按 `storage5 (fun _ => .bare) τ` 枚举 5 态；
  4. `forbiddenAt_phase_transfer`（`Predicates.lean:1522`）：随 `F1-B3`/`F1-B4` 移除已删的 8 个 `ForbiddenAt` 构造子分支；
  5. `checkNF_complete_no_forbidden`（`Predicates.lean:1621`）、`checkNF_diag_exact`（`Predicates.lean:1755`）、`checkNF_some_has_forbidden`（`Predicates.lean:1828`）：随 `F1-B3`/`F1-B4`/`F1-B5`/`F1-B6` 同步移除 8 个已删分支、更新 `optOuter`/`cell` 阶段码归约；`checkNF_eq_none_iff_no_forbidden`（`Predicates.lean:2212`）与 `needsDrop_not_arena` 声明及证明均未改；
  6. `requiredF1_present`（`Predicates.lean:3016`）、`f1Probes_ok`（`Predicates.lean:3019`）：声明未改，因 F1 探针扩至 103 条追加 `set_option maxRecDepth 4096 in` 保持纯内核 `rfl`。
- **F1 探针与 `requiredF1` 变动明细（`86 → 103`，净增 `+17`）**：
  - 删除 4 条已废止探针（并从 `requiredF1` 移除）：`opt opt = E0302`、`opt heapOpt = E0302`、`opt gcOpt = E0302`、`opt handleOwnOpt = E0302`（`F1-B4`）；
  - 改名 1 条探针（同步更新 `requiredF1`）：`arena(mut) struct view = E0203` → `arena(mut) struct view = E0327`（`F1-B5` / Q1=A）；
  - 新增 21 条 `F1-B1`～`F1-B6` 正反探针（其中 8 条纳入 `requiredF1`：`F1-B1 unit not arenaStorable`、`F1-B2 heap String isUniqueMove`、`F1-B3 opt heapDyn ok`、`F1-B4 opt opt ok`、`F1-B4 opt heapOpt ok`、`F1-B5 arena struct view = E0327`、`F1-B6 inst arena struct view = E0305`、`F1-B6 inst opt handle = E0305`）。

### 失败关闭清单（`FC-1`～`FC-12`）实落代码行号对账表

| 编号 | 落点（`file:line`） | 自检 / 变异覆盖 |
| :---: | :--- | :--- |
| **FC-1** | `compiler/tools/formal_diff.ts:238-249` | G2 跑红（缺失向量文件退出码 1） |
| **FC-2** | `compiler/tools/formal_diff.ts:250-255, 266, 306` | 非空数组与全局 `allCaseIds` 判重 |
| **FC-3** | `compiler/tools/formal_diff.ts:259-296` | 15 槽全键与 `yes/no/deferred` 严格枚举 |
| **FC-4** | `compiler/tools/formal_diff.ts:299-336` | `phase` 与 `expectedDiags` 严格校验 |
| **FC-5** | `compiler/tools/formal_diff.ts:431-461` | 每次启动解析并 `checkModule` 自检 `FIXTURE_PRELUDE`（0 错误） |
| **FC-6** | `compiler/tools/formal_diff.ts:482-501, 523-536` | 解析诊断非空 / 缺目标声明 / 无码诊断立即失败 |
| **FC-7** | `compiler/tools/formal_diff.ts:349-377` | `gaps.json` 结构、判重与悬空 `caseId` 拦截 |
| **FC-8** | `compiler/tools/formal_diff.ts:193-223, 378-416` | 对称校验 `compiler.md`（`Dxxx`）与 `formal.md`（`FMxx`）存在且未关闭 |
| **FC-9** | `compiler/tools/formal_diff.ts:387-389, 560-607` | 变异 3a（棘轮过期）+ 变异 3b（`observed` 漂移）双实测必红 |
| **FC-10** | `compiler/tools/formal_diff.ts:169-189, 610-616` | `--no-formal-lags` 实测退出码 1 列出全部 10 条 `FM01` |
| **FC-11** | `formal/JennyCore/Predicates.lean:4329, 4937, 4974`、`formal/Main.lean:167-177` | `lake exe jenny_proto --bad-flag` 实测退出码 1 |
| **FC-12** | `formal/tools/audit_axioms.lean:1-201` | `lake env lean tools/audit_axioms.lean` 实测 185 条全为标准基础公理，0 违规 |

## 提交

- 第 0 步设计卡：`3749b5a1` — `[agy-code] docs(tasks): 登记 T-20261127-formal-a1-f1-oracle 第 0 步基线复核与设计卡`
- 实现提交：`388edc48` — `[agy-code] feat(formal): 落地 F1 分极性三态定理、派生向量与 E42 预言机门禁（A1）`
- 收口文档提交：见本分支最新提交（日志实测与交接单完成汇总）

## 验证

### G2 编码前跑红（`formal_diff.ts` 落地后、向量导出前）

- `cd compiler && npm run typecheck`：退出码 `0`（0 错误）。
- `cd compiler && node tools/formal_diff.ts`：退出码 `1`，报错 `[formal_diff] FAIL: FC-1: 文件不存在：.../formal/vectors/f1_predicates.json`。

### G4 提交态全量实测（基于 `git archive 388edc48` 导出副本）

1. **Lean 证明、探针、公理审计与向量零漂移**：
   - `cd formal && lake build`：退出码 `0`（21/21 作业，**0 warning**）；
   - `cd formal && lake exe jenny_proto`：退出码 `0`（**F0 17/17、F1 103/103、F2 29/29** 全部通过）；
   - `cd formal && lake env lean tools/audit_axioms.lean`：退出码 `0`（审计全仓 **185** 条公开 `theorem`，仅依赖 `{propext, Classical.choice, Quot.sound}` 子集，**0 `sorryAx`、0 `Lean.ofReduceBool`、0 `Lean.trustCompiler`、0 自定义公理、0 warning**）；
   - `cd formal && diff -u <(lake exe jenny_proto --dump-f1-vectors) vectors/f1_predicates.json`：退出码 `0`（逐字节 0 差异）；
   - `cd formal && lake exe jenny_proto --bad-flag`：退出码 `1`（`FC-11` 生效）。
2. **真实 CLI 入口与回归门禁**：
   - `cd compiler && npm run typecheck`：退出码 `0`（`tsc` 0 错误）；
   - `cd compiler && node tools/formal_diff.ts`：退出码 `0`，输出 `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`；
   - `cd compiler && node tools/formal_diff.ts --no-formal-lags`：退出码 `1`，精确报 `FC-10` 并列出全部 10 条 `FM01` 条目；
   - `cd compiler && node tools/regress.ts --only E42`：退出码 `0`，`✅ 1.4s`（全量 `regress` 热编译缓存下 `1.0s`）；
   - `cd compiler && node tools/regress.ts --catalog`：退出码 `0`（出处 309 个 ID、清单 309 个 ID，一致）；
   - `cd compiler && node tools/regress.ts --full --with-cli`（因改动 `regress.ts` 按实施 SOP §5 执行全量 + CLI 交叉校验）：退出码 `0`，**42 / 42 项通过**，`E16` 规范语料 `2545 条：run 2516/2516、gap 25、known 4`，`E16x` 语料交叉校验 `2545 条 × 6 遍 差异 0`（总耗时 `834.7s`）；
   - 未触及 `compiler/src/`，按交接单 §5.2 免跑新种子 `fuzz.ts`。
3. **3 刀撤回变异（基于 `git archive 388edc48` 导出副本，实测均精准变红）**：
   - **变异 1（翻转 `compiler/src/verify/predicates.ts` `arenaStorable` 的 `void` 分支返回 `YES`）**：`formal_diff.ts` 退出码 `1`（精准捕获 `pred.unit` 与 `pred.prod.i64.unit` 失配 `arenaStorable: expected=no, actual=yes`，`predicate 118/120`）；`regress.ts --only E42` 退出码 `1`；
   - **变异 2（篡改 `formal/vectors/f1_predicates.json` 首条 `pred.scalar.i64.isView` 为 `"yes"`）**：`formal_diff.ts` 退出码 `1`（精准捕获 `isView: expected=yes, actual=no`，`predicate 119/120`）；`regress.ts --only E42` 退出码 `1`；
   - **变异 3a（向 `formal_diff.gaps.json` 加入已一致假豁免 `mat.heap.i64`）**：`formal_diff.ts` 退出码 `1`（精准触发 `FC-9 棘轮过期（matrix mat.heap.i64，heap i64）：两边已精确一致 []`，`matrix 197/198`）；`regress.ts --only E42` 退出码 `1`；
   - **变异 3b（篡改 `formal_diff.gaps.json` 中 `mat.handle.dyn` 的冻结 `observed` 为 `["E0301"]`，验证核对补充项 5）**：`formal_diff.ts` 退出码 `1`（精准触发 `FC-9 棘轮漂移：实测码集合 ["E0203"] ≠ 冻结 observed ["E0301"]`）；`regress.ts --only E42` 退出码 `1`。
4. **Preflight 门禁**：收口提交后运行 `node tools/preflight.ts --task T-20261127-formal-a1-f1-oracle --base develop`，预期退出码 `0`（以最终提交后实测为准）。

## 没做 / 交接

- 按交接单“不做什么”边界，未编写 `tools/formal_check.ts`、未改动 `tools/preflight.ts` 与 `tools/orchestrator/`（全部移交后续切片 `A2`），未改动 `compiler/src/` 与 `formal/docs/`。
- `formal_diff.gaps.json` 中 20 条 `compiler_lags` 分别归属 `S2.4`（2 条）、`D95`（1 条）、`D126` ②（17 条），10 条 `formal_lags` 归属 `FM01`（待 `D126` ① 规范回填并 `spec-sync` 后同批改 Lean 并清零）；`G-45` 归后续规范同步单清理 `next/00 §1.7.1` L175 与 L186 措辞。
- 现交由 `claude-acceptance`（独立验收线）执行 G5 独立验收与对 `df987bba` 基线同步的独立复核。

## 需留意事项（告知）

1. **`G-45` 新登记台账（用户裁定 Q1=A 后续留痕）**：已在 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 官方取号登记 `G-45`，记录 `next/00 §1.7.1` L175（`arena` 行视图列尾部 `；其余 ❌ E0203`）与 L186（第 3 条“非视图值类型”）两处待修订措辞。
2. **`docs/ledger/formal.md` 与 `FM01` 建账（关联 `D126` ①）**：按核对补充项 8，Lean 保持与当前成文 `next/00 §1.7.1` 一致（`E0304`），`FM01` 覆盖 10 个 `{handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn}` 矩阵格（`observed: ["E0203"]`），待 `D126` ① 规范回填并 `spec-sync` 后同批改 Lean 并删掉豁免。
3. **`source` vs `inst` 非对称与 `<ctor> ((dyn P)?)` 双码级联**：`arena ViewS`（`source` 期 `E0327`）与 `AliasArena1<ViewS>`（`inst` 期 `E0305`）双侧均已锁定在 `matrixCases`；`<ctor> ((dyn P)?)` 在 `source` 期按精确 2 码集合（`["E0203", "E0302"]` 或 `["E0302", "E0327"]`）比对，无 `.has()` 宽容匹配。
4. **`formal/tools/audit_axioms.lean` 覆盖面**：已一次性覆盖 `formal/JennyCore/*.lean` 全部 **185** 条公开定理（含既有 28 条核心定理，其声明全部未改，及 A1 新增 5 条分极性定理），`A2` 接入 `X4` 时可直接复用无需二次补登。
5. **`formal/README.md` 同步与 `compiler/tools/regress.ts` 回归提醒**：已同步 `formal/README.md` 探针数（`103/103`）与新命令，且因改动 `regress.ts`，G4 已按实施 SOP §5 补跑 `regress --full --with-cli`（42/42 + `E16x` 2545×6 差异 0）。

## 流程摩擦

无
