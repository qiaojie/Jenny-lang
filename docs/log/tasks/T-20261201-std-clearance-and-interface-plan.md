# T-20261201-std-clearance-and-interface-plan：规划 `library/std` 全模块接口清单并升级第一阶段执行计划至 `v4`（插入开工前清障门禁）

- **Agent：** agy-design
- **状态：** ✅ 已完成并提交 `develop`（`9dd5e62f`）
- **来源：** 用户对话直接指派（衔接 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`builtin_gaps.md`](../../ledger/builtin_gaps.md) 与 [`todo.md`](../../plan/todo.md) §4）
- **分支和起点：** `develop`，`268e3b1a`

## 做了什么

1. **创建标准库模块物理拆分与全接口规划清单 [`2026-12-01_std_modules_and_interfaces_plan.md`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md)（`v1`）**：
   - 确立 6 条全局接口硬约束：尺寸/容量/下标/偏移全线有符号 `isize`/`isize?`、形参修饰符前置（`mut x: T` / `own x: T`，禁将保留字 `val`/`var` 作标识符）、1:1 对标 Rust `std` 兼顾 C++ STL 高频锚点、无 `&V` 引用返回下的双轨访问（`V: Clone` `get` + 任意 `UniqueMove` `with`/`modify`）、对外两级扁平门面 + 对内 150～300 行小文件切片、存量 Stage 1 桩签名向后兼容；
   - 给出 L1～L3 共 16 个模块的物理子文件拆分、所属波次、前置清障依赖矩阵，以及 Wave 1A 全部 25 个子文件单元（`cmp`、`math/{int,float}`、`slice/{ops,search,sort}`、`str/{ascii,search,transform,num,builder}`、`hash`、`path`、`rand`、`time/duration`、`codec/{hex,base64,varint}`、`collections/{bit_set,vec_deque,binary_heap,flat_map,hash_map,hash_set,lru_cache}`）与 Wave 1B 宿主能力层的完整公开类型、Trait、错误枚举与函数签名规划。
2. **升级 [`2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) 至 `v4`**：
   - 同步 Phase 1.0 五项清障（含 `D324`）及轨 A `Orch-Std-1`～`3` 全部验收合入的最新基线；
   - 在正式启动 `std` 量产前插入 **Phase 1.1 四道硬清障门禁**：`G1` 规范与清单定案（拍板 `P-36`/`BI1` + 审定全接口清单 + 起草拍板 `P-37` 内建补缺提案，纯文档零冲突）$\rightarrow$ `G2` 四张正交清障切片（可与主线 `S2.7` 并行的 `Std-Prep-DropEff` [`D133` + 构造尾逗号提示]，以及与 `S2.7` 错峰改 `jrt.ts` 的 `Builtin-Prep-1/2/3` 覆盖 `BG1`～`BG6` + `D170` + `BI1`）$\rightarrow$ `G3` 轨 B 轻量测试与 `JrtProfiler`（`A1`→`A2`→`B`）$\rightarrow$ `G4` 刷新 `jenny-coding/SKILL.md` 与 `jenny_syntax_card.md` 后执行 `Orch-Std-4` Pilot 试水；
   - 重写 §4 Wave 1A 六批次（25 个实现单元 + 门面聚合），全量修正旧版遗留的 `usize` 签名、后置形参修饰符（`a: own T` / `s: mut []T`）与已合并/移除模块（`bits`、`ascii`、`arena_kv`）。
3. **升级 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) 至 `v3` 并同步 [`T-20261201-jrt-profiler-a1.md`](../../handoff/T-20261201-jrt-profiler-a1.md) 与批次 [`B-20261201-jrt-profiler-a1`](../../orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md)**：
   - 落盘用户 `Q5` **内存域二维评分模型（空间效率 `spaceEfficiency` + 内存局部性 `localityScore`）**——利用 `jrt.ts` 已有的 `typeMeta`/`TypeDict.size` 与 64 位规范 ABI 定额拆解有效载荷、内部链接边、域/块头税、空置槽与对齐填充字节，并通过纯确定性的 8 槽 `(blockId, line64)` LRU 窗口将底层块访存归入 `L1`～`L4` 四桶（原始计数入 `T1.topology`，归一化双得分入 `T2.memoryDomain`），消解评审 §8.6 指出的“`handle`/指针链式结构在 `jrt` 中与连续数组无差别”盲区，同时校准 `A1` 交接单中的最新 `jrt.ts` 行号与 `E45` 回归号。
4. **同步更新 [`todo.md`](../../plan/todo.md)（卷首、§4.1～§4.5、§5 `D133`/`D170` 提级联动）与 [`MEMORY.md`](../../../MEMORY.md) §1**。

## 提交

- `9dd5e62f`：`[agy-design] docs(plan): 规划 std 全模块接口清单、升级第一阶段计划至 v4（插入 Phase 1.1 开工前清障门禁）并补充 JrtProfiler v3 空间效率与局部性二维评分`

## 验证

- 运行脚本校验本次新增与修改的 5 份 `.md` 文件：相对路径链接 100% 存在、零 `file://` 本地协议残留、零后置 `: own` / `: mut` 形参语法错误、零 `val:`/`var:` 保留字形参误用。
- 核查 `MEMORY.md` 体积未超 `archive_sop.md` 上限，工作区未触碰任何现行规范卷、`library/` 代码或用户私有文件。

## 没做 / 交接

- 严格遵守铁律 3 与铁律 10：未修改现行规范卷与编译器/库代码，未自行执行 `git commit`。
- 下一步可按用户指令：① 先提交本轮规划调整；② 发起 `P-36`（含 `BI1` 与全接口清单）独立评审，或并行起草纯文档的 `P-37`（`BG1`～`BG6` + `D170` 内建补缺微提案）及派发零冲突的 `Std-Prep-DropEff`（`D133`）。

## 需留意事项（告知）

- 主线 `S2.7-1`/`S2.7-2`、轨 B `JrtProfiler` `A1`/`A2` 与内建清障 `Builtin-Prep-1/2/3` 均触碰 `compiler/runtime/jrt.ts`（及 `gen.ts`），已在计划 §3.2 与 `todo.md` §4.2/§4.4 显式标明错峰串行纪律；纯文档提案（`P-36`/`P-37`）与前端 `Std-Prep-DropEff`（`D133`）与 `jrt.ts` 零重叠，可立即先行。

## 流程摩擦

- 无。
