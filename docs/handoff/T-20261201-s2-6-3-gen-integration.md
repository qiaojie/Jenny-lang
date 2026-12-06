# T-20261201-s2-6-3-gen-integration：`S2.6-3` `gen.ts` / `run.ts` 全量接入共用降级层、`GC_AUDIT_*` 差分分类与审计默认翻转为 `"normal"`

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261201-s2-6-3-gen-integration`，一单，无依赖。也可以在本地独立 worktree 手动执行，再交独立验收。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.6` 第 4 单（收尾单）。
- **结构设计卡：** 已有，[`s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md) v3（已验收，[复核报告](../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md)）。本单按其 §3.5、§4.1“分单切换节奏”、§4.2 C、§4.3、§4.5“输出形式与入口”、§4.6 夹具与 CLI、§5.2、§6（`gen.ts` / 分类一侧的 `FC-7`～`FC-10`、`FC-15`）、§7.1 `S2.6-3` 行、§7.2 全部 20 格（端到端）、§7.3 实施。设计卡末尾“勘误（2026-12-01）”节同样有效。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-s2-6-3-gen-integration`（手动模式可用 `T-20261201-s2-6-3-gen-integration`）。起点须已含 `S2.6-2a`（合入 `c3e9ae54`）与 `S2.6-2b`（合入 `0d23b7bf`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **第 0 步：** 不走（`step0_required: false`）。接入方式已在设计卡 §3.5 冻结，`lower/` 与运行时原语都已验收合入，两份验收报告把留给本单的事项逐条列明（见“上游留给本单的事项”）。
- **规范变更级别：** 不改规范。`--gc-audit` / `--gc-guard-audit` / `--golden-events` 是 `jenny run` 的调试开关，不是语言规则。
- **落地的提案：** 无。

## 用户已定

- **`S2.6` 四单拆分**（用户 2026-11-30 确认，按设计卡 §7.1）：`S2.6-1`（`f8d7c42c`）→ `S2.6-2a`（`c3e9ae54`）∥ `S2.6-2b`（`0d23b7bf`）→ `S2.6-3`（本单）。
- **审计默认值分单切换**（复核报告 §3 确认设计卡请验收线确认项第 3 项）：`S2.6-2b` 默认 `"off"`；**本单**接通 `gen.ts` 与 `ref_exec` / `fuzz` 分类的同一批次，把 `Runtime`、`regress`、`ref_exec`、`fuzz`、`jenny run` 的默认值统一翻转为 `"normal"`。
- **决策 Q1 选 A（`S2.6-2a`，用户 2026-12-01）**：trait 默认方法按 impl 展开，计划在 `defaultMethodPlans` / `defaultMethodClosurePlans` / `defaultMethodClosureEnvTypeIdx` / `guardSites.byDefaultMethod`；通用 `fnPlans` / `closureEnvTypeIdx` 里**没有**默认方法条目（`FC-7` 失败关闭）。
- **决策 Q1 选 A（`S2.6-2b`，用户 2026-12-01）**：`D329` 已根治；测试专用守恒校验入口 `RuntimeOptions.gcTruthCheckOnly` / `JENNY_JRT_TRUTH_CHECK_ONLY=1` 已随 2b 合入，本单保留为调试入口，不暴露为 CLI 开关。
- **`T17` 不动**（设计卡 §5.2）：`gc_rt.ts` 与 `run.ts` 的 `// TEMP(T17)` 原样保留，随 `S2.7` 退役。

## 上游留给本单的事项（都要处理，任务日志逐条写处理结果）

| # | 来源 | 内容 | 本单处理 |
| :-: | :-- | :-- | :-- |
| U1 | [`D330`](../ledger/compiler.md#d330)（🟡 Minor，排期本单） | `run.ts` 自动驱动构参（`sampleValue` 的 `Vec` / `struct` / `enum` / 数组 / 切片 / 元组分支，`driveEx` 多 `own` 实参）把在建容器里的 `gc` 对象留在 JS 局部变量，不在 `rt` 五处登记处；审计非 `off` 时报假 `GC_AUDIT_TRUTH_INCONSISTENT [漏记]` | **翻转默认值前必须根治**，见 §2.5 第 3 条 |
| U2 | 2a 复核报告 rework2 §7 第 1 条 | 默认方法体及其内层闭包只能经 `defaultMethod*` 索引取计划；`byFn` / `byNode` 里的默认方法守卫是多个 impl 合并的，只能靠 `ownerImpl` 区分 | §2.2 第 2 条、§2.4 第 1 条 |
| U3 | 2a 复核报告 rework2 §7 第 2 条 | `match_pat_borrow`、`nullable_narrow`、`for_unique_iter` 守卫报告的 `site` 列号与 `gen.ts` 运行期 `site` 不一致（同一行） | §2.4 第 3 条：以 `gen.ts` 现行运行期 `site` 为准，改 `lower/` 一侧 |
| U4 | 2a 复核报告 rework2 §7 第 3 条 | `lower/` 静态排除了非 `UniqueMove` 元素 `for` 与复制型绑定的运行期 `isUniqueAt` 守卫（健全收窄）；改读 `guardSites` 后这些判断不再发射 | §2.4 第 4 条：写进影响预测并证明可观察结果不变 |
| U5 | 2a 复核报告 rework2 §7 第 4 条 | 配对 `.jni` / `.jn` 时契约 impl 与实现 impl 各展开一次默认方法，守卫条目成对出现 | §2.4 第 5 条：报告条目与 `gen.ts` 实际发射一一对应，不另行去重 |
| U6 | 2a 首轮报告 §7 第 4 条（F4③） | `buildLowerGcInput` 依赖调用方先装好全局名字表（`installNameTable`），否则依赖包类型被判成未注册而抛错 | §2.1 第 1 条 |
| U7 | 2a 复核报告 rework2 §7 第 5 条 | `docs/tests/patch_census.py` 的普查清单不含 `backend/lower/**` | §2.8 |
| U8 | 2a 复核报告 rework2 §7 第 6 条 | `lower/` 产出的 `typeTable` 还没对照 2b 的 `RuntimeGcTypeDesc` 校验器跑过 | §2.1 第 2 条：`defineGcType` 严格校验就是对照；另在 `E44` 或 `E20` 加一条“全语料 `typeTable` 经运行时校验器 0 拒绝”的断言 |
| U9 | 2b 任务日志“需留意事项”第 1 条 | `EnumV.p` 按位置存储，`GcTypeDesc` 记录载荷变体按字段名；2b 已给 `defineEnum` 的 `TypeLayoutMeta` 加可选 `recordFields` | §2.1 第 3 条：含 `gc` 字段的记录载荷枚举发射 `defineEnum` 时必须填 `recordFields` |
| U10 | 2b 任务日志“需留意事项”第 2 条 | `endGcDomain()` 遇残留守卫时跳过域结束前审计、优先报残留守卫（`exec_tests.ts` 手工泄漏守卫探针） | 翻转默认后确认该探针结论不变，写进日志 |
| U11 | `T18`（临时措施，已验收） | `gen.ts` 11 个旧分析方法与 `lower/gc_guards.ts` 并存 | §2.4 第 2 条：删旧副本，退役 `T18` |

## 1. 必读

- [设计卡](../plan/archive/s2_6_lower_layer_design.md)：§3.1（`LoweredGcProgram` 字段）、§3.2（`FnShadowPlan`、规则 1～5）、§3.3 C～D（复合根宿主、擦除载体）、**§3.5 全节**（`gen.ts` 消费方式，本单主依据）、§4.1“默认模式、分单切换与 CLI 耗时影响”、§4.2 C（分类四条硬规则）、§4.3（触发点）、§4.5“输出形式与入口”、§4.6（夹具位置与 CLI）、§5.2（`T17` 与环用例）、§6、§7.1～§7.4、末尾勘误。
- 上游实现与报告：
  - `compiler/src/backend/lower/index.ts`（`LowerGcInput` / `LoweredGcProgram` 实际字段，含 2a 追加的可选只读字段）与 2a 任务日志 [`T-20261201-s2-6-2a-lower-layer.md`](../log/tasks/T-20261201-s2-6-2a-lower-layer.md)“需留意事项”。
  - `compiler/runtime/{gc_rt,gc_audit,golden_stream,jrt}.ts` 的原语签名（`gcShadowPush` / `gcShadowSet` / `gcShadowBindCell` / `gcShadowPop`、`gcCompLink` / `gcCompUnlink`、`gcAllocFromLoc` / `gcFnFromLoc`、`pushReturnTransit` / `popReturnTransit`、`gcAuditNow`、`defineGcType`）与 2b 任务日志 [`T-20261201-s2-6-2b-jrt-audit.md`](../log/tasks/T-20261201-s2-6-2b-jrt-audit.md)（含 `dropValue` 30 个调用点归类表、“需留意事项”）。
  - 验收报告：[2a 首轮](../tests/2026-12-01_s2_6_2a_lower_layer_acceptance.md)、[2a 返工 2](../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md)、[2b 首轮](../tests/2026-12-01_s2_6_2b_jrt_audit_acceptance.md)、[2b 返工](../tests/2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md)（`D330` 复现探针 `r01_driver_vec_gc` 在 `docs/tests/2026-12-01_s2_6_2b_jrt_audit_probes/`）。
- 规范依据：[`next/03`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §3.1（第 1～7 条，含第 7 条先析构后摘根）、§3.2、§7、§8.6 第 10 条、§12 第 1 步；[`core/02`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.1“求值顺序与调用内进入序”第 1 条（从左到右求值序，决定无名临时）。
- [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1（`gen.ts` 所处阶段与已知坑）、[实施 SOP](../rules/implementation_sop.md) §4.1（修法性质）、§4.2（防线回填）、§5（回归分档）。

## 2. 要做什么

### 2.1 `gen.ts` 调用共用降级层（§3.5 第 1、2 条）

1. 在 `JsGen.generate()`（起草时 `gen.ts:445`）完成 `collect()`、`classifyTypeAliases()`、就地定型之后、发射任何代码之前，调用一次 `buildLowerGcInput(...)` + `lowerModuleGc(...)`，结果存为 `this.gcLower`。调用前确保全局名字表已装好（U6）；`lower/` 抛出的 `LowerUnsupportedError` 走现有“不可执行声明”通道（`GenResult.unsupported`），不得吞掉。
2. `install(rt, J)` 开头按 `typeTable` 顺序发射 `rt.defineGcType(idx, desc)`。`typeTable` 只有第 0 项 `{ kind: "none" }` 时不发射任何 `defineGcType`（无 `gc` 程序的生成代码不因本单变长）。
3. 含强 `gc` 字段的记录载荷枚举，`rt.defineEnum`（起草时 `gen.ts:1349-1359`）填 `recordFields`（U9）。
4. `GenResult` 增加只读字段 `gcGuardAuditReport`（取自 `this.gcLower.guardAuditReport`），供测试与 `--gc-guard-audit` 使用。

### 2.2 影子帧与复合根发射（§3.5 第 3 条）

1. `emitFn`、闭包、`emitTest` / `emitAssert` 从 `this.gcLower.fnPlans` 取计划；**取不到时抛内部断言（`FC-7`）**，不得降级为“无影子帧”。
2. **trait 默认方法体及其内层闭包**（`emitImpl` 逐 impl 发射处）一律经 `defaultMethodPlans.get(impl).get(fn)`、`defaultMethodClosurePlans.get(impl).get(closure)`、`defaultMethodClosureEnvTypeIdx` 取用，同样缺失即断言（U2）。
3. `plan.needsShadowFrame` 为真时：序言 `rt.gcShadowPush(...)`；每处绑定、覆写、`own` 移交、临时根按计划发 `rt.gcShadowSet` 并 `rt.gcShadowBindCell` 绑定 `jrt` 侧 `Cell`；`mut` 形参（`isMutParam`）写穿后刷新槽位（`FC-8`）；`nullifyPoints` 处置空（`FC-9`）；复合根经 `rt.gcCompLink` 登记。作用域出口不手工批量摘根，摘根由 2b 已重构的 `exit` / `unwindTo` / `tend` / `dropCell` 在析构后原位完成（`FC-10`）。`needsShadowFrame` 为假的函数不发射任何影子帧代码。
4. `emitReturnCode`：`plan.returnTransitRoot !== null` 时按 §3.5 第 3 条“双轨保活”发射 `rt.pushReturnTransit` / `rt.popReturnTransit`，`gcShadowPop` 在 `ensures` 与 `unwindTo` 全部完成之后。
5. `KA` 守卫槽、6 类无名临时（`tempRootByExpr`）按计划进槽，求值序与 `core/02 §2.1` 一致。

### 2.3 分配点带类型索引（§3.5 第 4 条）

1. `new gc T {...}`：载荷先经 `rt.tmp` 暂存，再 `rt.gcAllocFromLoc(tn, vLoc, st, innerSlotArg, typeIdx)`（`typeIdx` 取 `allocTypeIdx`）。
2. `new gc fn[...]`：环境先暂存，再 `rt.gcFnFromLoc(hfnLoc, st, envTypeIdx)`；`new heap fn[...]` 走 `rt.boxFn(..., envTypeIdx)`。`envTypeIdx` 取 `closureEnvTypeIdx`，默认方法体内取 `defaultMethodClosureEnvTypeIdx`。
3. `rt.box(..., concreteGcTypeIdx)`（含 `heap dyn` 具体类型）、`rt.newHandle(..., payloadGcTypeIdx)`（取 `handlePayloadTypeIdx`）。
4. 不含 `gc` 的类型索引为 `0` 时沿用现有调用形态，不多传参数。

### 2.4 守卫改读 `guardSites`，退役 `T18`（§3.5 第 5 条、§4.5）

1. `gen.ts` 发射 `KA` / `KB` 守卫时只读 `this.gcLower.guardSites`（默认方法体读 `byDefaultMethod`，按 `ownerImpl` 取，U2）。
2. 删除 `gen.ts` 中带 `// TEMP(T18)` 的 11 个旧方法（`asStrongGcForProjection` … `closureHasGcBorrowCaptures`）及其注释，删除 `lower/gc_guards.ts` 文件头的 `// TEMP(T18)`。`gen.ts` 中不得残留第二份 `MayContainStrongGc` 判定、影子槽布局或 `O` 定位代码（`git grep` 自证，结果写进日志）。台账 `T18` 行状态追加“→ 已退役（`S2.6-3`，待独立验收）”。
3. **`site` 口径统一（U3）**：以 `gen.ts` 现行运行期 `site`（违例文案里的位置）为准，改 `lower/gc_guards.ts` 报告一侧，使报告 `site` 与运行期一致；同步更新 `E44` 断言。不得为此改变任何现有违例文案或位置。
4. **静态排除的 `isUniqueAt` 守卫（U4）**：在任务日志列出受影响的语料（`E20` / 规范语料中原先发射、现在不发射的点位），并以 §5 第 1 条的零差异检查证明可观察结果不变。
5. **成对默认方法条目（U5）**：报告与 `gen.ts` 实际发射一一对应，不额外去重；在 `E44` 或 `E20` 加一条“守卫报告条目集合 = 生成代码中守卫调用点集合”的差分断言（至少覆盖规范语料中含 `gc` 的单元与 `E20` 全部 `S2.5` 守卫用例）。

### 2.5 `run.ts` / `jenny.ts`：模式透传、默认翻转、`D330`

1. **默认翻转**：把 `RuntimeOptions.gcAuditMode` 的默认值由 `"off"` 改为 `"normal"`（起草时在 `runtime/gc_rt.ts:346` 的 `opts.gcAuditMode ?? "off"`，`runtime/jrt.ts` 的选项注释同步）。这是本单唯一允许的运行时默认值改动。
2. **CLI**（`src/jenny.ts` `run` 子命令，用法行同步）：
   - `--gc-audit=off|normal|stress`（兼容空格分隔写法，非法取值报参数错误，沿用 `--gc-policy` 的解析与报错风格）；
   - `--gc-guard-audit`：按确定性源码位置输出守卫点位表（人类可读），配合 `--json` 输出严格 JSON；
   - `--golden-events[=<out.ndjson>]`：开启 `goldenStream`，写文件或标准输出。
   三个开关默认都不改变现有 CLI 输出。
3. **根治 `D330`（U1）**：自动驱动构参时，在建容器与已构造未交付的实参必须始终位于 `rt` 登记处之一（例如先建驱动作用域 / 临时槽，构造过程中逐个登记，交付调用时移交）。不得在 `jrt.ts` / `gc_audit.ts` 中按站点名特判绕过。验收报告探针 `r01_driver_vec_gc` 落进 `E20` 当回归（`gcAuditMode: "stress"` 下 `pass`），另覆盖 `struct` / `enum` / 元组 / 多 `own` 实参各一格。台账 `D330` 状态改“待独立验收”，写明根本解决。
4. `T17` 段原样保留。

### 2.6 差分与 `fuzz` 分类（§4.2 C 四条硬规则）

1. `src/backend/js/corpus.ts` 导出 `isGcAuditViolation(o: TestOutcome): boolean`。
2. `tools/ref_exec.ts`：主差分（`E23`）里任一参考执行出现 `GC_AUDIT_*`，不论检查器结论是接受、拒绝还是 `knownGap`，一律先分流进独立 `auditDefects` 桶并令退出码为 `1`，不得落入 `rejectedBad` 或被 `knownGap` 豁免；`--neg` / `--neg-arena` 中 `GC_AUDIT_*` 不算 `captured`，计失败。`CAPTURE_TAGS` / `ARENA_CAPTURE_TAGS` 不得收录任何 `GC_AUDIT_*`。汇总行增加 `auditDefects` 计数。
3. `tools/fuzz.ts`（`E24`）：同上，独立 `auditDefects` 列表，退出码 `1`，不进 `stat.rejectedBad`。
4. `ref_exec.ts` 与 `fuzz.ts` 增加 `--gc-audit=<mode>` 透传（默认跟随运行时默认 `"normal"`），供压力复跑。
5. 分流判定写成可单测的纯函数，并在常驻回归里有断言锁住（喂一个伪造的 `GC_AUDIT_*` 结果，断言进 `auditDefects`、不进 `rejectedBad` / `captured`）。

### 2.7 `tests/runtime/exec_tests.ts`（`E20`）端到端矩阵与夹具

1. **20 格矩阵端到端**：设计卡 §7.2 第 ①～⑳ 格各至少 1 个 `.jn` 用例，经真实 `gen.ts` 编译、在 `gcAuditMode: "stress"` 下运行，全部 0 报告且结果断言能区分对错（返回值、析构次数等，不只断言“跑通”）。每个新夹具内置 `jenny check` 零诊断前置校验（SOP §5 G2 第 ③ 条）。第 ⑱ 格的 6 类无名临时逐类一格；第 ⑳ 格 4 个钩子安全点正例逐个一格。
2. **环用例**（§5.2）：涉及不可达强环的用例在测试退出前显式置 `null` 拆环，或单测验证 `T17` 仍按原口径拦住未拆环；不得因本单改变 `T17` 行为。
3. **黄金事件流夹具**：在 `compiler/tests/golden_events/<suite>/<case>.{jn,ndjson}` 落 2～3 份合同夹具，合起来覆盖 `gc_alloc` / `gc_retain` / `gc_release` / `gc_dead` / `gc_weak` / `gc_guard` / `gc_shadow` / `gc_comp_root` / `gc_safepoint_audit` / `drop_event` / `domain_end`（`gc_sweep` 预留给 `S2.7`，不要求）。由 `E20` 读取：重新编译运行，逐行过 `validateGoldenEvent`，并与提交的 `.ndjson` 逐字比对。
4. **`D330` 回归**：见 §2.5 第 3 条。
5. **`typeTable` 契约对照（U8）**：对规范语料与 `E20` 中全部含 `gc` 的程序，`lowerModuleGc` 产出的 `typeTable` 全部能被运行时 `defineGcType` 严格校验接受。

### 2.8 小项

- `docs/tests/patch_census.py` 的 `FILES` 清单加入 `compiler/src/backend/lower/` 四个文件（U7），在日志写清加入前后的普查数字。

## 3. 不做什么

- 不实现后备追踪、两遍清扫、域结束第 2～7 步、`rc_only` 第 5 步查环，不动 `T17`（归 `S2.7`）。
- 不改 `GcTypeDesc` / `RuntimeGcTypeDesc` 形状、`LoweredGcProgram` 已有字段，不改 `golden_stream.ts` 的 v1 schema。
- `runtime/` 只允许 §2.5 第 1 条的默认值改动。接入中如发现 `runtime/` 或 `lower/` 的实现缺陷（例如审计误报、计划漏槽），可以在本单修，但每项都要标明根本 / 补丁 / 临时措施，补 `E18` / `E44` 测试锁，并写进任务日志；修法会改变已验收行为的，先停下问（第 4 节）。
- 不新增常驻回归编号（新测试挂进既有 `E18` / `E20` / `E44`），不改 `tools/regress.ts`。轨 B 的 `JrtProfiler A1` 正在排队领下一个回归号。
- 不改规范、真值源、诊断、`formal/`（含向量）、`tools/orchestrator/`。
- 不顺手修台账里与本单无关的既有缺陷；新发现按[实施 SOP](../rules/implementation_sop.md) §4.3 登记（领号 `node tools/ledger_seq.ts alloc D 1 --task T-20261201-s2-6-3-gen-integration`）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 任何现有测试或语料必须改期望才能通过（输出、析构事件顺序、故障码、故障位置或违例文案变了）。本单预期这类改动为 0；`E44` 中因 U3 `site` 口径统一而改的断言除外。
- 翻转默认值后，现有被接受程序（`E20` / `E23` / `E24` / 新种子 `fuzz`）报出 `GC_AUDIT_*` 或 `GC_AUDIT_TRUTH_INCONSISTENT`，且分诊后根因不在本单接入代码（例如运行时审计语义、规范歧义，或需要改已验收的 `lower/` 计划口径）。
- `D330` 无法在不改 `jrt.ts` 语义的前提下根治。
- 需要改动描述符形状或 `golden_stream` v1 schema。

## 5. 完成标准

1. **零可观察变化**（默认 `"normal"` 下）：
   - `impact_scan` 0 差异；四个 `*-check` 零漂移；
   - 现有测试期望零改动（§4 第 1 条的例外除外）；`E20` / `E23` / `E24` 的既有计数（接受且干净、拒绝且违例、健全性缺陷等）与起点一致，新用例另计；
   - 运行一次 `cd compiler && node tools/zero_diff.ts --base <起点提交> --cur HEAD`，0 差异；若工具本身因年久失修跑不通，记录原因与报错，改用前两条加 `--gc-audit=off` 与默认两种模式下 `E23` 逐单元结论比对代替，**不得为此修改 `zero_diff.ts`**。
2. **回归**：
   - `cd compiler && node tools/regress.ts` 44/44 全绿，`--catalog` 一致；`E43` 零违规、`E37` 通过。
   - 按[实施 SOP](../rules/implementation_sop.md) §5，本单 G4 不跑 `--full` / `--with-cli`（不触例外）；`regress --full --with-cli` 由主控 PREFLIGHT 代跑。
   - `cd compiler && npx tsc -p .` 与 `npm --prefix tools run typecheck` 均为 0。
3. **审计实测**：
   - `node tools/ref_exec.ts`（默认 `"normal"`）与 `node tools/ref_exec.ts --gc-audit=stress`：`auditDefects` 均为 0；
   - 新种子 `fuzz`：从本批次 `docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/fuzz_seeds.json` 号段顺序取未用种子，追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`；跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（默认 `"normal"`），健全性缺陷 0、`auditDefects` 0；同一种子再跑 `--gc-audit=stress` 一次，`auditDefects` 0。
4. **耗时**（同机、同负载，各测一次，写进日志）：起点与本单的全量 `regress` 墙钟、`E20` / `E23` / `E24` 分项；`E20` 新矩阵 `"stress"` 部分单独计时。设计卡目标是 `"normal"` 下全量 `regress` 增量 < 5%、压力矩阵 < 3 秒，均为“目标值（待实测）”；超出时如实记录，**不得自行降低抽样频率或改档位凑数**，在完成汇总里提请用户决定。
5. **撤回变异（在导出副本上做，不提交）**，每刀都要让注明的门禁变红，日志记录每刀的输出行：
   - **S1（`M1`）**：不为 `W2-4` 借用形参发 `gcShadowSet`。`E20` 第 ② 格在 `"stress"` 下报 `GC_AUDIT_MISSED_ROOT`。
   - **S2（`M2`）**：`gc_typeinfo` 不穿透 `heap_box`（或漏 `SlotBuf` 槽位）。`E20` 第 ⑨ / ⑫ 格报 `GC_AUDIT_MISSED_TRACE`。
   - **S3（`M3`）**：`own x` 移交后不发置空。`E20` 第 ⑲ 格报 `GC_AUDIT_DANGLING_ROOT`。
   - **S4（机制 3）**：不发 `pushReturnTransit`。`E20` 第 ⑱ 格“返回中值跨 `ensures` / 局部析构”报 `GC_AUDIT_MISSED_ROOT` 或 `GC_AUDIT_TRUTH_INCONSISTENT`。
   - **S5（`M5`）**：`newHandle` 不传 `payloadGcTypeIdx`。`E20` 第 ⑯ / ⑰ 格变红。
   - **S6（`M6`）**：`gcShadowPop` 提前到局部析构之前。`E20` 第 ⑳ 格钩子安全点用例变红。
   - **S7（`M7`）**：`backend/lower/` 里插一条 `import ... from "../js/..."`。`E43` 变红。
   - **S8（`D330`）**：撤回 §2.5 第 3 条的驱动登记。`E20` `D330` 回归格报 `GC_AUDIT_TRUTH_INCONSISTENT`。
   - **S9（分类）**：让 `GC_AUDIT_*` 落入 `rejectedBad`（或加入 `CAPTURE_TAGS`）。§2.6 第 5 条的分流断言变红。
   - **S10（`FC-7`）**：默认方法体内闭包取不到计划时改为静默不发影子帧。对应单测变红。
   - **S11（默认值）**：默认值改回 `"off"`。锁默认值的断言变红（本单须新增这条断言）。
6. **防线回填**：任务日志逐号对照设计卡 §6 `FC-1`～`FC-17` 填落地位置 `文件:行号`（2a / 2b 已落的写出处，本单新落的写本单位置）。
7. **台账**：`T18` 退役、`D330` 待独立验收；新登记项（如有）按 SOP 领号。修法性质汇总（根本 / 补丁 / 临时措施各几项）与 `patch_census` 增量写进日志。
8. `node tools/preflight.ts --task T-20261201-s2-6-3-gen-integration --base origin/develop`（手动模式用 `--base develop`）退出码 `0`。
9. **闭环**：补全任务日志（含 U1～U11 处理表、`## 需留意事项（告知）` 与 `## 流程摩擦`）；同步 `MEMORY.md` §1 中“在用临时措施”的表述；在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **零可观察变化**：现有期望文件零改动；对 `gen.ts` diff 抽查无 `gc` 程序的生成代码是否保持原样（无多余影子帧 / `defineGcType`）；`E20` / `E23` / `E24` 既有计数与起点一致。
- **接入完整**：独立构造留出探针，至少覆盖默认方法体内闭包（两个 impl）、`mut` 形参写穿、返回中值跨 `ensures`、钩子内分配、驱动构参（`D330` 各形态），在 `"stress"` 下 0 报告；再对其中至少 3 个探针做撤回变异确认审计能抓到。
- **单一真值源**：`git grep` 确认 `gen.ts` 不再有 11 个旧方法与第二份 `MayContainStrongGc` / 槽布局 / `O` 定位逻辑，`T18` 注释清零。
- **分类**：伪造 `GC_AUDIT_*` 结果走一遍 `ref_exec` / `fuzz` 分流，确认进 `auditDefects`、退出码 `1`。
- **影响面**：`impact_scan` 0、`regress --full --with-cli` 全绿、新种子 `fuzz`（默认与 `stress`）无新缺陷；核对耗时实测与目标的差距。

## 完成后

1. 全部改动提交到工作分支。主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261201-s2-6-3-gen-integration` 与 `Co-Authored-By` 三行连写在最后一段。编排模式下不要手动 `git push`。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（2026-12-01）
- **核心提交**：
  - `b8b6f1e1`：`gen.ts` / `run.ts` 全量接入共用 GC 降级层、`T18` 退役（删 11 个旧方法及全部 `// TEMP(T18)`）、`D330` 根治、默认 `gcAuditMode` 翻转 `"normal"`、`jenny run` 三项 CLI 开关、`corpus`/`ref_exec`/`fuzz` `GC_AUDIT_*` 独立 `auditDefects` 分流、3 份黄金事件流合同夹具、`E18`/`E20`/`E44` 回归与 `patch_census.py`（U7）
  - `5f58a0d9`：区分直接与复合返回中值解包 `J.unwrapRetGcDirect` / `J.unwrapRetGc`
  - `9ec8f7ed`：补齐 `E20` 矩阵 ② `W2-4` 独立借用形参保活锁（确保 S1 精准触发 `GC_AUDIT_MISSED_ROOT`）
- **关键实测结果**：
  - 全量回归（干净导出树）：**44 / 44 通过**，`--catalog` **309 / 309 一致**，`tsc` 与 `tools` typecheck 均 **0 错误**，四项 `*-check` 零漂移，`E43` 24 文件 **0 违规**（29/29），`E37` 15/15 零新增模块级状态；
  - 零可观察变化：`impact_scan` **6804 / 6804 相同**（0 新增拒绝/接受/诊断变化）；`E23`（默认 `"normal"` 与 `--gc-audit=stress` 与 `--gc-audit=off`）逐单元零差异且全项计数与起点 `307371b6` 逐位一致（`544 / 225 / 0 / 0 / 0 / 282 / 327 / 186 / 103 / 1054`，`auditDefects = 0`）；`E24` 与起点逐位一致（`116 / 564 / 52.1%`，`auditDefects = 0`）；`zero_diff.ts` 基准侧 `fuzz` 子进程以退出码 1 中断（工具年久失修未改），已按 §5 第 1 条改用 `impact_scan` + `E23` `--gc-audit=off` vs 默认逐单元零差异覆盖；
  - 批次新种子 Fuzz（`696003000`，`--n 3000`，已登记至批次 `fuzz_seeds.json`）：默认 `"normal"` 与 `--gc-audit=stress` 均 **0 内存/类型健全性缺陷、0 审计缺陷、0 R5b 违例**；
  - 同机耗时：全量回归 `344.3s`（起点 `338.2s`，增量 **+1.8%**，满足 < 5% 目标）；`E20` 20 格压力矩阵单独耗时 **0.32s**（满足 < 3s 目标）；
  - 11 刀撤回变异（`S1`～`S11`，导出副本）：**11 / 11 精准变红**（详见任务日志）；
  - 台账与文档：`T18` 已标退役待独立验收、`D330` 已标待独立验收（根本解决）、`MEMORY.md` §1 已同步、`preflight.ts` 退出码 0。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261201-s2-6-3-gen-integration.md`](../log/tasks/T-20261201-s2-6-3-gen-integration.md)（含 U1～U11 处理表、U4 静态排除清单、`FC-1`～`FC-17` 落地行号、修法性质汇总、`patch_census` 增减与需留意事项）。

---

## 验收结论

- **结论：** 退回返工
- **验收方：** `claude-acceptance`（2026-12-01），报告 [`2026-12-01_s2_6_3_gen_integration_acceptance.md`](../tests/2026-12-01_s2_6_3_gen_integration_acceptance.md)，探针 [`2026-12-01_s2_6_3_gen_integration_probes/`](../tests/2026-12-01_s2_6_3_gen_integration_probes/)
- **通过部分：** 事实块 44/44、`impact_scan` 0、新种子 `fuzz` 0 缺陷；`T18` 清零与单一真值源、`D330` 各形态、`GC_AUDIT_*` 分流、无 `gc` 程序生成代码逐字不变、默认方法闭包（两个 impl）/ `mut` 写穿 / 返回中值跨 `ensures` / 跨模块 / 配对 `.jni` 探针均核对通过；撤回变异 MA / MC / MD 精准变红。
- **退回原因（本单引入，基线均通过）：**
  1. 缺陷 A：无名临时经 `own` 移交（`take(new gc Node {…})`、`own` 结构体临时、`gc` 字段覆写）后，`temp_arg` 影子槽 / 复合根要到消费方返回后才清，默认 `"normal"` 下报 `GC_AUDIT_DANGLING_ROOT`。
  2. 缺陷 B：`Vec` 元素批量脱离（作用域退出 / `truncate` / `clear`）期间影子侧没有镜像根，元素析构钩子里分配时，默认模式下报 `GC_AUDIT_MISSED_ROOT`（2b 探针 `h06` 同样失败）。
  3. 缺陷 C：析构钩子在返回尾声里出故障时，钩子帧没有弹出，原本的 `INDEX_OUT_OF_BOUNDS` 故障变成 `jrt` 内部断言崩溃（与审计档位无关）。
- **返工清单：** 见报告 §7（共 5 条：A / B / C 根治并补 `E20` / `E18` 锁、复跑探针目录、任务日志 U11 编号更正）。缺陷 B 的修法如果需要改已验收的运行时语义，按本交接单 §4 停下问。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（2026-12-01，第 1 轮返工）
- **返工 5 项处理结果（全部根本解决，零削弱 `gc_audit.ts`，零改动既有运行时语义）**：
  1. **缺陷 A（`own` 形参无名临时 + `gc` 字段覆写 `rhsTmp`）**：`lower/gc_roots.ts` 新增 `FnShadowPlan.ownConsumedArgExprs` 并在 `nullifyPoints` 补齐 `own_move` 消耗点，`gen.ts` 按计划走 `held()` 经 `J.takeTempDirect`/`J.takeTempComp` 在进被调前原子移交清零/摘根（同步修正多实参提前 `tmp` 化）；`jrt.ts` `gcAssignWrite`/`gcAssignInPlace`/`gcIndexSet` 在 `take(rhsTmp)` 后立刻 `unlinkCellGcRoot`；`gc_rt.ts` `gcAlloc` 挂 `cell.gcOwnerObj` + `jrt.ts` `resolveCellGcType` 统一解析 `gcCompRoot`/`gcOwnerObj`/`gcElemTypeIdx`，使 `lwrite` 为 `g.w = ...` / `xs[0] = ...` 旧值挂接瞬态复合根。新增 `E20` #143 与 `E44` #28 回归锁。
  2. **缺陷 B（`jrt.ts` `dropDetachedCells` 影子侧瞬态复合根镜像）**：`jrt.ts` 新增 `resolveVecElemDesc`，在 `dropDetachedCells`（覆盖 `dropValue("vec")` / `clearVec` / `truncateVec`）为存活脱离单元挂接 `stack_temp` 瞬态复合根，按 `FC-10` 在每项 `finally` 置 `moved`/`dead`/`gen++` 后摘根，外层 `finally` 异常兜底。不触碰 `gc_audit.ts`（守住 `G1`），不改运行时语义。新增 `E20` #144 与 `E18` #124 回归锁。
  3. **缺陷 C（含影子帧函数异常出口严格 LIFO 弹帧）**：`gen.ts` 在 `emitFn`（含 `emitTest`）、`closure`、`emitAssert` 压栈 `$sf` 后以 `try { ... } finally { if (!$sf.popped) rt.gcShadowPop($sf, st); }` 包裹整函数体，保留正常返回路径 `ensures`→`unwindTo`→`gcShadowPop`→`popReturnTransit` 次序，无影子帧函数零改动。新增 `E20` #145 回归锁。
  4. **探针复跑**：`run_probes.sh` 对比基线 `ef362225` 全部通过（`p01`～`p06`/`v1`～`v8`/`w1`～`w5`/`n01` 20/20 在 `default` 与 `stress` 均 `pass`、`pkg1`/`pair_gc`/`d01` 全 `pass`、`x1`～`x4` 与基线逐字一致报 `fault INDEX_OUT_OF_BOUNDS`、`n01` 生成代码逐字相同）；2b 探针 `h06_vec_truncate_gcholder.jn` 与 `h07_lwrite_field.jn` 在 `default` 与 `stress` 均 `pass`。
  5. **任务日志 U11 更正**：已更正任务日志 §3 U11 为 `T18` 退役，将 `jrt_tests.ts` 17 处 `gcAuditMode: "off"` 适配单列为“测试夹具适配”。
- **返工后实测**：`tsc` 与 `tools` typecheck 均 **0 错误**；`regress.ts` **44 / 44 通过**（**340.8s**，`E18` 124、`E20` 145、`E44` 28），`--catalog` **309 / 309 一致**；`ref_exec --gc-audit=stress` **0/0 缺陷、0 审计缺陷**；`fuzz --n 3000 --seed 696003000 --gc-audit=stress` **0/0 缺陷、0 审计缺陷**；`preflight.ts` 退出码 0。详见任务日志 §9。

---

## 复核结论

- **结论：** 待用户裁定
- **验收方：** `claude-acceptance`（2026-12-01），报告 [`2026-12-01_s2_6_3_gen_integration_acceptance_rework.md`](../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework.md)，复核轮新增探针 [`2026-12-01_s2_6_3_gen_integration_probes/rework/`](../tests/2026-12-01_s2_6_3_gen_integration_probes/rework/)
- **已根治：** 缺陷 B（`Vec` 脱离元素镜像根）和缺陷 C（异常出口弹帧）判为根本解决，加强探针全部通过；缺陷 A 的函数、方法、泛型约束方法、`heap dyn`、函数值 / 闭包、嵌套链、`gc` 字段覆写形态都已修好。首轮探针 40/40 通过，2b 的 27 个旧探针两档全部通过；撤回变异 MR1～MR4 都能被新锁抓到。
- **仍存在（缺陷 A 同根复发）：** 关联函数的 `own` 形参接收无名临时（`Sink.make(new gc Node {…})`，跨模块 `Mk.build(new gc gl.Node {…})`）在默认 `"normal"` 下报 `GC_AUDIT_DANGLING_ROOT`，基线通过。原因是返工新增的 `lower/gc_roots.ts` `resolveCallArgParamModes` 按语法形状另行解析被调者（含裸名兜底），这种调用形态没有被识别为 `own` 消耗。
- **范围外既有：** 新登记 `D331`（泛型 `struct` 字面量里写 `Vec.new()` 时 `check` 抛 `TyCoverageError`，基线同样崩溃）。
- **待裁定：** 复核轮仍有本单健全性缺陷，且与上一轮同根因，按 SOP 熔断交用户。选项见编排回执 `human_gate`：A 退回实施线，把 `own` 消耗判定改为读取检查器的调用解析结果（结构性），B 只补关联函数这一路并补锁（局部），C 登记台账后本单收尾，D 暂停。

---

## 人工决策记录（Q1：S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own）

- **选择：** A（退回实施线做结构性修复：own 消耗判定改为读取检查器对调用点的解析结果（被调者签名的形参模态），去掉 lower/ 里按语法形状重新解析被调者的 resolveCallArgParamModes 和裸名兜底，并补关联函数、跨模块、同名异源各一格 E20 锁）；动作：resume（→ IMPLEMENTING）
- **说明：** 结构性修复
- **拍板人与时间：** human，2026-12-01 21:16:10 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/decisions/T-20261201-s2-6-3-gen-integration_Q1.md`

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（2026-12-01，第 2 轮返工，落实用户决策 Q1 选 A 结构性修复）
- **结构性修复内容（单一真值源，零平行解析、零裸名兜底）**：
  1. `compiler/src/core/ast.ts` 在 `Inst` 新增 `callParamModes?: readonly ("mut" | "own" | null)[]`；`compiler/src/verify/decl_check/{context,call_sig,check,operators,type_utils}.ts` 与 `arena_typing.ts`、`gc_typing.ts` 在 `sigOf` 全部调用形态统一返回 `paramModes`，并于 `check.ts` 经 `effect()` 写入 `e.inst.callParamModes`（`probe_guard` 探阶段零效应）。
  2. `compiler/src/backend/lower/gc_roots.ts` 完整移除 `fnsByKey` / `fnsByName` / `findTraitMethodDecl` / `unwrapTypeFn` / `resolveCallArgParamModes`（净删 162 行），改为单行消费 `e.inst?.callParamModes ?? null`。
  3. 补齐关联函数（`Sink.make` + 泛型 `GenSink.take_t`）、跨模块（多模块 `Tapestry.toml` 包 `gl.eat` / 成员导入 `Mk.build` / 本地同名借用 `eat`）、同名异源（`r07` 与 `r08`）`E20` #146 与 `E44` #29 回归锁。
- **实测结果**：
  - 首轮 `run_probes.sh`（20 格 × default/stress + `pkg1`/`pair_gc`/`d01`/`x1`～`x4` + `n01` 逐字一致）与复核轮 `rework/run_rework_probes.sh`（`r01`～`r08`/`b01`～`b04`/`b06`/`pkg2`/`pair3`/`c01`/`c02`）全部通过；`why.ts` 确认 `r06` `ownConsumed=1`、`r07`/`r08` 均 `ownConsumed=1, tempRoots=2`（`r08` 关联借用无误判）。
  - `tsc` 与 `tools` typecheck 均 **0 错误**；`regress.ts` **44 / 44 通过**（**338.5s**，`E18` 124、`E20` 146、`E31` 21、`E43` 0 违规、`E44` 29/29），`--catalog` **309 / 309 一致**；`ref_exec --gc-audit=stress` **0/0 缺陷、0 审计缺陷**；`fuzz --n 3000 --seed 696003000 --gc-audit=stress` **0/0 缺陷、0 审计缺陷**；`patch_census` 零增长；`preflight.ts` 退出码 0。详见任务日志 §10。

---

## 复核结论

- **结论：** 已验收
- **验收方：** `claude-acceptance`（2026-12-01，第 2 轮返工复核），报告 [`2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md`](../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md)，本轮新增探针 [`2026-12-01_s2_6_3_gen_integration_probes/rework2/`](../tests/2026-12-01_s2_6_3_gen_integration_probes/rework2/)
- **决策 Q1（选 A）落实：** `own` 消耗判定改为读取检查器在调用签名入口 `sigOf` 解析出的形参模态（`Inst.callParamModes`）；降级层的平行解析 `resolveCallArgParamModes` 与裸名兜底已删除；关联函数、跨模块、同名异源各有 `E20` / `E44` 锁。
- **核对结果：** 三轮累计留出探针全部通过，上轮失败的 `r06` / `r07` / `pkg2 assoc` 已转绿；本轮新增 8 组调用形态对抗（类型形参关联函数、`gc` / `heap` 接收者方法、默认方法 `self` 调用、泛型 `struct` 关联函数、类型集分派、关联函数嵌套、配对 `.jni` 关联函数、`--unchecked` 路径）全部通过；撤回变异 MS1～MS3 都能被抓到。
- **台账：** `D330` 已验收（根本）；`T18` 已验收（根本，已退役）；`D331`（基线既有，范围外）仍开放。
- **提醒：** `sigOf` 返回的 `paramModes` 是可选字段，以后加新分支时漏写会静默按非 `own` 处理。建议后续改为必填，或在降级层对缺注解的调用失败关闭（见报告“需留意事项”第 1 条）。
