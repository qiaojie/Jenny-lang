# 编译器已知问题台账（现行）

> **定位：** 本文件只记录**当前仍需处理**的编译器缺陷/遗留（`Dxxx`）与**在用临时措施**（`Txx`）。已关闭条目、已退役临时措施及 2026-11-26 之前的变更记录见 [`compiler_archive.md`](./compiler_archive.md)。
> **编号规则：** `D`、`T` 编号在本文件与归档文件间统一连号，由远端孤儿分支 `origin/meta/ledger-seq` 统一原子发号（避免多机并行撞号）：实施线或人工登记时运行 `node tools/ledger_seq.ts alloc D [数量] --task <TaskID>` 取号；验收线在无 `.git` 导出副本里新登记时填写占位号 `D_NEW_1` / `D_NEW_2`（锚点 `#d_new_1`），主控回写时自动向远端领出连续正式号并跨文件替换。不再在卷首静态手写“当前最大号”。
> **结构约定（2026-11-26 起）：**
> 1. **总览表（`## 总览`）**：按编号顺序排列，每条严格一行（7 列：`ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期`），`ID` 链向下方详情卡片（`[#dxxx]`）。**状态**、**排期**、**优先级**可随进展直接更新为短标签。
> 2. **条目详情（`## 条目详情`）**：每条一张 `### Dxxx` 卡片，承载来源、归属、运行违例、现象、复现、修法/关闭条件与**状态轨迹**。禁止使用“同上”等相对指代，每张卡片须自包含。
> 3. **状态轨迹只追加（`preflight.ts` 第 7 项守卫）**：卡片内 `- **状态轨迹**：` 下的既有历史行**严禁删除或改写**；推进状态时在总览表更新短状态，并在对应卡片 `- **状态轨迹**：` 末尾追加新的 `- ...` 子项（如 `- → **已修，待独立验收**`、`- → **已验收（根本，报告 …）**`）。总览表与条目详情的编号必须一一对应。
> 4. **维护分工与归档**：实施方新增或推进状态时同步更新总览行与卡片轨迹；只有验收线可追加“已验收”。条目关闭后先留在本文件，按 [归档 SOP](../rules/archive_sop.md) §4 整理时将总览行与整张 `### Dxxx` 卡片一并剪切到 [`compiler_archive.md`](./compiler_archive.md) 的 `## 总览` 与 `## 条目详情（已关闭）`（状态轨迹原样保留）。
> 5. **总览短标签口径**：优先级用 `🔴 Major` / `🟡 Minor` / `⚪ 结构债` / `⚪ 维护债` / `⚪ 能力缺口` / `⚪ 议题`；状态用 `开放` / `待裁定` / `已拍板` / `已排单` / `部分关闭` / `待验收` / `已验收` / `暂缓`。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**D46**](#d46) | 多个基准 `.jni` 用 `jenny` 而非 `jenny_decl` 围栏 | S6 实施报告 | benchmarks/ | ⚪ 维护债 | 暂缓 | 基准维护（暂缓） |
| [**D76**](#d76) | 跨包调用私有/`pkg` 方法未强制可见性 | S2.1c T7 / P-26 | 规范 + 编译器 | 🟡 Minor | 开放 | 另案（待提案） |
| [**D78**](#d78) | `jrt` 外部函数桩返回 `undefined`（`externTmps` 临时兜底） | S2.1c T5 | gen.ts / jrt | 🟡 Minor | 开放 | 阶段 4 外部成员 |
| [**D79**](#d79) | `gen` 不支持结构体记录模式（`E0319-P4` skip） | S2.1c T4 | backend/js/gen.ts | 🟡 Minor | 已验收 | `T-20261207-c99-2b-domains-modules` |
| [**D95**](#d95) | `shared(atomic)` 载荷未限制为原子标量 | formal F1 对账 | 规范 + predicates.ts | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D123**](#d123) | 部分构造表达式在解析层报 `E0105` 而非语义 `E0314`/`E0315` | 规范待补清点 | frontend/rd_parser | 🟡 Minor | 已拍板 | 构造/字面量小单 |
| [**D126**](#d126) | 构造器组合矩阵（① `E0203` 改矩阵；② vNext 各行漏检） | 规范待补清点 | 规范 + decl_check | 🟡 Minor | 部分关闭 | ① 已验收（`T-20261128-next00-matrix-sync`）；② 随 vNext |
| [**D129**](#d129) | `E0313` 浮点字面量溢出 / 下溢漏报 | 规范待补清点 | decl_check 字面量定型 | 🟡 Minor | 开放 | 构造/字面量小单 |
| [**D130**](#d130) | `W0202` 增量构建摘要差分缺少 CLI 驱动入口 | 规范待补清点 | 构建驱动 / CLI | ⚪ 能力缺口 | 开放 | 增量构建（待排期） |
| [**D131**](#d131) | `async fn drop` 与钩子内 `.await` 未报 `E0222` | 规范待补清点 | sema / 钩子检查 | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D132**](#d132) | `E0224` 未实现（依赖 `std.fiber`） | 规范待补清点 | sema / 并发检查 | 🟡 Minor | 开放 | 随 vNext（S3 并发库） |
| [**D138**](#d138) | 结构体字段模式 `is` 测试在 `jrt` 不可执行 | 检查器小单验收 | backend/js/gen.ts | 🟡 Minor | 已验收 | `T-20261207-c99-2b-domains-modules` |
| [**D143**](#d143) | 评估 `Hash.hash()` 返回类型由 `u64` 改为 `u32` | Batch 2 验收讨论 | 规范（提案） | ⚪ 议题 | 已验收 | P-40（`T-20261207-p40-u32-hash` 待验收） |
| [**D146**](#d146) | `jrt` 对元组载体内的 `borrow(mut) T` 位不报类型混淆 | S2.2-4 反例验证 | gen.ts / jrt coerce | 🟡 Minor | 开放 | 待排期 |
| [**D147**](#d147) | `gen`/`jrt` 缺 `val` 解构与栈闭包 `own` 捕获（6 反例 skip） | S2.2-4 反例验证 | backend/js/gen.ts | 🟡 Minor | 部分关闭 | val 解构部分已验收（P-29 第一步）；栈闭包 own 捕获待排期 |
| [**D154**](#d154) | `fuzz` 取 guard（`get`/`get_mut`）算子规则码占比偏低 | S2.2 准出修复 | tools/fuzz.ts | 🟡 Minor | 开放 | 待排期 |
| [**D161**](#d161) | `i128` / `u128` / `f16` 缺少 `E0109` 门禁规则 | 规范特性清点 | syntax/types 门禁 | 🟡 Minor | 已拍板 | 与 D162 合小单 |
| [**D162**](#d162) | `next/00` 中多处 deferred 状态注释过时 | 规范特性清点 | 规范（next/00） | 🟡 Minor | 已拍板 | 与 D161 合小单 |
| [**D166**](#d166) | `@spin` 只有解析无语义且缺少 `E0109` 门禁 | `@spin` 实测 | 门禁 + next/00 | 🟡 Minor | 开放 | 与 D161/D162/D241 同单 |
| [**D190**](#d190) | 用户算符调用无 `implId` 注解，检查器外三处各自选提供者 | 用户算符设计卡 R2 | borrow_cfg / gen / jrt | ⚪ 结构债 | 开放 | 跟踪项（未派单） |
| [**D218**](#d218) | 类型实参位关联常量被拒时一律报 `E0347`，原因不准 | D217 返工验收 | resolve/resolver.ts | 🟡 Minor | 开放 | 待排期 |
| [**D223**](#d223) | 泛型 trait 的 `impl` 方法签名未代入 trait 形参被误拒 | P-32 起草实测 | decl_rules.ts sigCompat | 🟡 Minor | 开放 | 另案（待排期） |
| [**D228**](#d228) | 无 `.jni` 模块公开签名引用更窄可见性类型/trait 无规则 | P-32 v2 修订 | 规范（surface/02）+ 编译器 | ⚪ 议题 | 待裁定 | 规范议题（待评估） |
| [**D229**](#d229) | 泛型调用实参不满足约束时同一次调用重复报 3 条 `E0515` | P32-1 验收 | decl_check 泛型调用 | 🟡 Minor | 开放 | 待排期 |
| [**D230**](#d230) | 模块限定类型集候选在跨模块条件 `impl` 匹配中被误拒 | D209 验收 | decl_check/bounds.ts | 🟡 Minor | 开放 | 待排期 |
| [**D234**](#d234) | `[][]T` 与 `Vec<[]T>` 经路径中段写入元素规范口径待定 | D233 验收 | 规范（core/02）+ ownership | 🟡 Minor | 待裁定 | 待用户确认口径 |
| [**D235**](#d235) | 跨包同名模块（`lib`）成员导入调用时 `FlowImpl` 摘要串号 | D233 验收 | ownership_checker.ts | 🟡 Minor | 开放 | 待排期 |
| [**D237**](#d237) | 嵌套泛型别名代入视图时误报 `E0203` 而非 `E0305` | P-33 验收 | decl_check 别名展开 | 🟡 Minor | 开放 | 待排期 |
| [**D239**](#d239) | `E0515-N44` 多场景混写 & 两处手写内建泛型名单未复用常量 | P-33 验收 | 语料 / bounds / ownership | ⚪ 结构债 | 开放 | 待排期 |
| [**D240**](#d240) | `matchBrokenImport` 另写一份导入路径候选规则，存在漂移风险 | D72/D226 验收 | module/package.ts | ⚪ 结构债 | 开放 | 待排期 |
| [**D241**](#d241) | 语句位 `@spin if` / `@spin expr` 让 `jenny check` 抛内部异常 | S2.3-0 验收 | 门禁 / decl_check | 🟡 Minor | 开放 | 随 D166 |
| [**D249**](#d249) | 泛型 trait 形参与调用方形参同名时返回值定型误报 `E0345` | D236 验收 | decl_check 方法代入 | 🟡 Minor | 开放 | 待排期 |
| [**D250**](#d250) | 含 `typeid<T>()` 泛型函数显式传视图类型实参漏报 `E0340` | S2.3-1b 验收 | decl_check/check.ts | 🟡 Minor | 开放 | 待排期 |
| [**D251**](#d251) | `jrt` 字符/字符串字面量 `\u{…}` 等转义取值错误 | S2.3-1b 验收 | backend/js/gen.ts | 🟡 Minor | 开放 | 待排期 |
| [**D252**](#d252) | `.jni` 测试段与 `.jn` 实现段对用户 `struct` 求 `typeid` 不一致 | S2.3-1b 验收 | sema/type_id.ts / jrt | 🟡 Minor | 开放 | 待排期 |
| [**D259**](#d259) | 借用层泛型字段关联投影未记 trait，双 trait 误报 `E0211` | assoc-proj 返工 | verify/borrow_cfg/ | 🟡 Minor | 开放 | 待排期 |
| [**D269**](#d269) | `.jn` 中未声明用户 `assert` 时仍暂放行裸 `assert(c)` 作历史驱动测试内建 | D268 Q1 决策 A | 测试迁移 + core/builtin_assert | 🟡 Minor | 开放 | 待排期 |
| [**D274**](#d274) | `jrt` 未实现顶层 `static` / `@tls static` 代码生成，运行报未定义名字 | D242/D245 第 0 步 | backend/js/gen.ts | 🟡 Minor | 开放 | 随 vNext（static 运行期） |
| [**D275**](#d275) | `@tls static` 未检查 `TreeOnly` 载荷漏报 `E0335` | D242/D245 第 0 步 | decl_check/decl_rules.ts | 🟡 Minor | 开放 | 待排期 |
| [**D277**](#d277) | `fn[own x = 位置]` 捕获初值基线不移交位置（漏报 `E0201` / `E0211`），已随 D245 返工 3 顺带修复，缺非静态语料锁定 | D242/D245 复核验收（返工 3） | ownership_checker.ts | 🟡 Minor | 开放 | 待排期（补语料） |
| [**D284**](#d284) | `impl` 内 `other: Self` 形参读字段推不出类型（`E0348`），换写 `other: S` 即通过 | P-26 字段可见性验收留出探针 | decl_check 成员访问定型 | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D292**](#d292) | 模块限定常量 `a.K` 在 `jrt` 报 unrunnable“未定义的名字 a” | D287/D164 验收探针（`T-20261126-d287-d164-call-moved-tuple-cmp`） | backend/js/gen.ts 名字解析 | 🟡 Minor | 开放 | 待排期 |
| [**D293**](#d293) | 泛型类型实参位的具体关联投影（`Bx<Holder.Item>`）即使唯一绑定也误报 `E0347` | paired-sig-closeout 验收探针 | resolve/resolver.ts 类型实参解析 | 🟡 Minor | 开放 | 待排期 |
| [**D294**](#d294) | `jrt` 不支持模块限定的跨模块常量 `a.K`（同包 `import case.a`），报 `unrunnable`“未定义的名字 `a`” | paired-sig-closeout 验收探针 | backend/js（jrt 代码生成） | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D300**](#d300) | 元组分量上的闭包调用 `t.p0(...)` 被 `member_access.ts` 报 `E0339`“没有方法 `p0`”（未查函数类型分量） | `T-20261127-s2-4-prep-cleanup` 第 0 步正交扫描 | decl_check/member_access.ts（`TypeTuple` 分支） | 🟡 Minor | 开放 | 待排期（Minor 清债池） |
| [**D302**](#d302) | 多态递归泛型实例化超过深度上限 `POST_INST_MAX_DEPTH = 16` 时截断（不崩溃不死循环，深层违例漏报） | `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #3 | decl_check/post_inst.ts（多态递归截断） | ⚪ 已知漏报 | 开放 | 长期已知边界（待单态化/多态递归规范定界） |
| [**D303**](#d303) | 仅含 `.jni` 蓝图、无 `.jn` 实现体的外部依赖泛型函数无法在导入侧复查函数体内类型（签名已覆盖） | `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #4 | decl_check/post_inst.ts + 模块加载架构 | ⚪ 能力缺口 | 开放 | 待跨模块泛型体摘要/单态化阶段 |
| [**D313**](#d313) | 泛型结构体实例（`Bx<f32>`）的 `T` 字段赋浮点字面量 `b.v = 2.5` 误报 `E0313`“不能定型为 `T`”（字段类型未按实例实参代换） | B2b 验收留出探针（`2026-11-27_jrt_slot_family_tags_acceptance.md`，`x_e0313_generic_field.jn`） | verify/decl_check（字段赋值的字面量定型） | 🟡 Minor | 开放 | 待排期 |
| [**D317**](#d317) | 引用壳内建闭集与内层同名方法冲突时，`(*p).m(...)` 提示只附在实参个数 / 实参类型不符的 `E0346` / `E0345` 上；冲突表现为返回值进错位置的 `E0345`（如 `val i: i64 = g.weak()`、`val i: i64 = p.get()`）不附提示 | `T-20261128-s2-4-1-gc-gate-static` 独立验收（2026-11-28_s2_4_1_gc_gate_static_acceptance.md §6，探针 `H54`、`pkg/K07`；merge-base 基线 `arena` 同样） | verify/decl_check/check.ts `arenaShadowHintOfCall` 注入点（`arena` 与 `gc` 共用） | ⚪ 诊断提示 | 开放 | 待排期（Minor 清债池；不影响判定，只缺提示文案） |
| [**D318**](#d318) | 类型集泛型形参上的用户 `impl` 关联函数调用 `T.f(...)` 未接入 `call_sig.ts`（`typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS`）：值位置报 `E0348`（无论签名是否一致），语句位置触发 `TyCoverageError` 内部崩溃 | `T-20261128-d298-typeset-sig-spec` §4 矩阵实测（2026-11-28，基线既有） | verify/decl_check/call_sig.ts（`typeSetAssocFuncSig`） | 🟡 Minor | 开放 | 待排期（`T-20261129-std-prep-assoc-fn` 第 0 步定为不同根，未并入；建议进 Minor 清理批） |
| [**D319**](#d319) | 本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 对实际为 `m.Btn` 的 `dyn` / `heap dyn` / `gc dyn` 值不命中（`jrt` 静默走 else 分支） | `T-20261128-s2-4-3-gc-jrt-runtime` 独立验收（2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md §5，探针 `mod_same/case.jn` `h04b_*`；merge-base 基线栈 / `heap` 两族同样复现） | backend/js/gen.ts `pat()` `PatternVariant` 分支（模块限定具体类型路径的下转型模式）+ runtime/jrt.ts 下转型匹配 | 🟡 Minor | 开放 | 待排期（Minor 清债池） |
| [**D325**](#d325) | `jenny check <目录>`（及 `parse` / `run`）未先判定目录路径，直接 `readFileSync` 抛未捕获 `EISDIR` 崩溃 | `T-20261129-d324-check-scope` 交接单起草与第 0 步基线复现（`a01b794e`） | check_file.ts `loadFile` / jenny.ts CLI 路径校验 | 🟡 Minor | 开放 | 待排期（与 D324 根因独立，本单不修） |
| [**D326**](#d326) | 无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录单独跑 `jenny check` 时，`findPkgRoot` 向上逃逸至父包 `Tapestry.toml` 错报 `E0514` 别名冲突 | `T-20261129-d324-check-scope` 第 0 步原型实测（`exec_tests.ts:4334` 夹具形态） | module/package.ts `findPkgRoot` / `loadOne` | 🟡 Minor | 开放 | 待排期（`run` 经 `pkgAnchor` 已隔离，仅独立直检子目录文件触发） |
| [**D328**](#d328) | `tools/tests/preflight_hooks_tickets_test.ts` `case6` 注入锚点仍是 `checkFile` 旧签名，替换落空致 2 条 `impact_scan` 预测外断言失败 | `T-20261130-formal-b2-gc-cycle-audit` 验收（`2026-11-30_formal_b2_gc_cycle_audit_acceptance.md`，`JENNY_PHT_ONLY=6` 基线对照） | tools/tests（preflight 单测夹具锚点） | 🟡 Minor | 开放 | 待排期（基线既有，与 B2 根因独立） |
| [**D334**](#d334) | 差分模糊检查器已拒变异体（`E0345-P105.jn` 经「形参模态 → mut」变异）在 `run.ts` 绕过检查器强跑时，`mut` 形参被非法 `own` 移交后 `<驱动持有 g>` 槽置 `moved` 但未摘除复合根，后续 `gcAlloc` 审计报 `GC_AUDIT_DANGLING_ROOT [STALE_COMPOSITE_NOT_CLEARED]`（基线既有，两侧 1:1 复现） | `T-20261201-s2-7-1-fallback-trace` 实施期新种子 fuzz（`seed=538787000`） | backend/js/run.ts `driveEx` + runtime/jrt.ts `move` | 🟡 Minor | 开放 | 待排期（检查器已拒 `E0211`，非健全性缺陷） |
| [**D343**](#d343) | “传递带钩子”判断有平行实现：`containsUserDrop`、`gc_roots.hasTransitiveUserDrop` 与 `D133` 的 `dropEffOf`，口径不同未合并 | `T-20261112-dropeff-inference` 设计卡 §8 | verify / backend 降级层 | ⚪ 结构债 | 已验收 | `T-20261207-c99-0-abi-lower`（`C99-0` 收敛至 `src/sema/drop_eff.ts`） |
| [**D344**](#d344) | Gate 1b 经门面重导出（`A → B → C`）时查 `edgeMap.get(C)` 查不到就跳过，规范要求取持有方到直接依赖的边（调用边与析构边同） | `T-20261112-dropeff-inference` 设计卡 §8 | effect_inferencer.ts Gate 1b | 🟡 Minor | 开放 | 待排期 |
| [**D345**](#d345) | 蓝图摘要差分工具不存在，`core/04` §5.4 “公开类型 `DropEff` 变化出现在蓝图摘要差分中”无落点（`typeDropEff` 已产出） | `T-20261112-dropeff-inference` 设计卡 §8 | 构建驱动 / 摘要工具 | ⚪ 能力缺口 | 开放 | 随 `.jnsum` / 增量构建（与 `D130` 同批） |
| [**D350**](#d350) | 两个包对同一类型各自实现不同 Trait 的同名方法（调用方包 `impl Mine for i64 { fn tag }` 与依赖包 `impl PrivTrait for i64 { fn tag }`）时 `check` 零诊断，`jrt` 运行期按“宿主类型 + 方法名”分派到错误实现（依赖包内部调用取到调用方包的方法），`.jni` 契约也套到另一实现上；单包内同形写法报 `E0317` | `T-20261202-std-prep-frontend` 验收探针 `h02` / `h02b` / `h02c`（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | backend/js/gen.ts 方法表与调用分派、decl_check 跨包重叠判定 | 🟡 Minor | 开放 | 待排期（与 `D341` 扩展 Trait 分派同簇） |
| [**D351**](#d351) | 内建 `str` 上的用户 Trait 方法：字面量初值的 `str` 绑定（`val s: str = "hello"; s.loud()`）`check` 零诊断，`jrt` 运行期报 `illtyped：未定义的方法 str.loud`（`recvNode` 未把裸 JS `string` 归为 `str`） | `T-20261202-std-prep-frontend` 实施日志告知项第 4 条，验收探针 `h12.jn` 复现（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | runtime/jrt.ts `recvNode` | 🟡 Minor | 开放 | `Builtin-Prep-3`（随 `D341` 内建扩展 Trait 分派同批） |
| [**D364**](#d364) | `fuzz.ts` `withMain` 剥离包路径后，`import std.mem.{swap, replace}` 被检查器当作未装载外部导入放行，变异「删除实参」得到的 `replace(mut a)` 零诊断送进 `jrt`，报假阳性类型缺陷 `undefined 不能定型为 i64`（真实 `jenny check` 报 `E0346`） | `T-20261202-builtin-prep-1` 批次种子 `598707000` fuzz；验收 [报告](../tests/2026-12-02_builtin_prep_1_acceptance.md) 复核登记 | 测试工具（`compiler/tools/fuzz.ts` 种子包装 / `corpus.ts` 检查器装载） | 🟡 Minor | 开放 | 待排期（与 `D253`/`D270` 同族） |
| [**D365**](#d365) | 类型集泛型形参 `<T: A \| B>` 上所有候选均含同名可见同型字段时，赋值语句左值 `v.x = n` 在 `check.ts:2231` 与 `call_sig.ts:1013` 未接入 `resolveTypeSetField` 误报 `E0339`，与表达式位 `v.x` / `v?.x` / `inc(mut v.x)` 零诊断不对称 | `T-20261202-s2-8-3-next04-cross-sync` 第 0 步 `G-46` 触点实测（基线 `53701647` 复现） | verify/decl_check/check.ts（`AssignStmt`）+ call_sig.ts（`lvalueType`） | 🟡 Minor | 开放 | 待排期（基线既有，不改编译器源码的 `S2.8-3` 不纳入） |
| [**D366**](#d366) | 非 BMP 裸字符字面量（`'🦀'`）被词法 `scanChar` 按 UTF-16 码元计数，误报 `E0105`“字符字面量必须恰好 1 个字符（实得 2 个）”，转义写法 `'\u{1F980}'` 则合法 | `T-20261202-builtin-prep-2` 实施日志告知项第 3 条；验收探针 `baseline_gap_d366_non_bmp_char_literal.jn` 复现（[报告](../tests/2026-12-03_builtin_prep_2_acceptance.md)） | frontend/lexer.ts `scanChar` | 🟡 Minor | 开放 | 待排期（基线既有，与 `D170`/`BG2` 根因独立） |
| [**D368**](#d368) | 用户类型同时声明 `@operator("[]")` 与 `@operator("[]=")` 时，复合赋值 `s[0] += 2` 运行期不回写（`check` 零诊断，`jrt` 执行后 `s[0]` 仍为原值；直接赋值 `s[0] = 5` 正常） | `T-20261202-builtin-prep-3` 验收留出探针 `baseline_gap/d368_user_index_op_compound_assign.jn`（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)） | backend/js/gen.ts 复合赋值对用户下标算符左值的降级 | 🟡 Minor | 开放 | 待排期（基线既有，与 `D338` 只读下标静态检查根因独立） |
| [**D380**](#d380) | `if` / `guard` / `match` 的被测宿主写 `own o`、同时载荷写 `own` 子绑定（`if (own o) is some(own x)`、`guard (own o) is some(own x) else`、`match own o { some(own x) -> … }`，`guard (own t) is (own c, d) else`）一律误报 `E0201`（“绑定 o 已移交，不能再 own”），与 `val (own c, d) = own tmp` 放行不一致；`D376` 新增的 `E0207` 修复建议“改用 `own x`”在 `guard (own o) is some(x)` 形态下因此走不通（可绕行写 `guard o is some(own x)`） | `T-20261204-wave3-final-red-majors` 独立验收留出探针 `A5`（[报告](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)），merge-base 基线 `43f6fb8f` 1:1 复现 | verify/ownership_checker.ts（模式 `own` 子绑定经 `placeRoots` 剥离宿主 `own` 后对已移交宿主重复记移交）；规范 core/02 §4.x 未写明“宿主 `own` + 载荷 `own`”组合是否合法 | 🟡 Minor | 开放 | 待排期（基线既有误拒，不触发运行违例；与本单 `D372`～`D379` 根因独立；是否合法须先核规范，有歧义则请用户裁定） |
| [**D381**](#d381) | `new gc` 构造与函数体内局部 `gc` / `gc?` 类型标注的内层为视图结构体（如 `struct Box { s: []i64 }`）时漏报 `E0203`，视图经 `gc` 宿主逃逸，`jrt` 报 `[STALE_REF]` | `T-20261202-s2-8-z-promotion-closeout` 独立验收（`claude-acceptance`，2026-12-04） | decl_check 构造器组合矩阵（`new gc` / 局部类型标注） | 🔴 Major | 已验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D382**](#d382) | `catch err` 捕获错误联合返回值（`T ! (E1 \| AnyError)`）并在处理块内使用 `err` 时，`check` 抛内部错误 `TyCoverageError`（`err` 的 `IdentExpr` 无类型）；单错误 `T ! E` 与全擦除 `T!` 正常 | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | sema `catch` 绑定定型（错误联合） | 🟡 Minor | 开放 | 待排期 |
| [**D383**](#d383) | `uncheck(v) { … }` 围栏块尾表达式（无分号的最后一条，含其内嵌 `if` 块）不做序列结构冻结检查：`v.push(1)` / `v.clear()` 落在块尾时漏报 `E0202`（`bounds_prover.ts` `scanTop` 的 `UncheckStmt` 分支只遍历 `body.stmts`） | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | verify/bounds_prover.ts | 🟡 Minor | 开放 | 待排期 |
| [**D384**](#d384) | 差分模糊检查器已拒变异体（`E0345/E0345-P105.jn` 经「去掉类型标注」删去 `: gc? Node` 后检查器报 `E0311`/`E0312`/`E0345`）在 `fuzz.ts` 绕过检查器强跑时，未定型局部槽 `o` 未登记影子根而实际接住 `own g`，后续 `new gc` 安全点审计报 `[GC_AUDIT_MISSED_ROOT]`（`develop` 基线 `1182a735` 1:1 复现） | `T-20261205-jrt-profiler-a2` 实施期新种子 fuzz（`seed=289949000`） | backend/lower/gc_roots.ts + tools/fuzz.ts（绕过检查器强跑未定型局部槽） | 🟡 Minor | 开放 | 待排期（检查器已拒 `E0311`/`E0312`/`E0345`，非健全性缺陷） |
| [**D385**](#d385) | `--allow-vnext` 模式下对 `p: raw Node` 在无 `mask [Unsafe]` 的纯函数中直接访问字段 `p.x` 零诊断静默放行（`member_access` 把 `raw` 当普通引用自动脱壳，`FFI-P6`） | `P-02 v3` 基线探针 `FFI-P6` 与独立评审 Minor 5（`T-20261206-p02v3-and-p39-proposals`） | verify/decl_check/member_access.ts（`raw` 引用构造器成员查找） | 🟡 Minor | 开放 | `S4.1a` 关闭（默认模式由 `E0109` 门禁阻断） |
| [**D386**](#d386) | 用户常量泛型结构体 `struct S<T, const N: isize>` 的 `impl<T, const N: isize> S<T, N>` 实例方法在 `borrow_cfg/types.ts` `selectMethodSig` 未绑定 `const N` 返回 `null`，致 `ownership_checker` 全量漏检 `mut self`/`own self`/`FlowImpl`（`E0106`/`E0211`/`E0201`/`E0202`），默认模式零诊断放行，`jrt` 报 `[STALE_REF]` / `[READ_MOVED]` | `P-39 v1.1` `SmallVec<T, const N: isize>` 修订实测探针（`T-20261206-p02v3-and-p39-proposals`） | verify/borrow_cfg/types.ts `selectMethodSig` / `matchCorePattern`（常量泛型形参绑定） | 🔴 Major | 已验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D387**](#d387) | 返回独占视图（`mut []T` / `mut dyn`）的函数带有 `ensures` 后置契约子句时，`gen.ts` / `jrt` 在退出后置契约作用域（`rt.exit`）时提前弹出返回切片的独占借用标签，`check` 零诊断，`jrt` 调用方读写该切片误报 `EXCLUSIVE_VIOLATION: 经已释放的独占借用标签` | `P-39 v1.1` `SmallVec` `as_mut_slice` 修订实测探针（`T-20261206-p02v3-and-p39-proposals`） | backend/js/gen.ts（`ensures` 包装返回值）+ runtime/jrt.ts `exit` 独占标签生命周期 | 🟡 Minor | 已验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D388**](#d388) | `??` 左侧是全字面量的二元算术（非可空，如 `(1 + 1) ?? 2.5`、`(1 << 1) ?? 2.5`）、右侧是浮点字面量、整体进 `f64` 去向时 `check` 零诊断，`jrt` 运行期 `illtyped`“int 不能定型为 f64”；`1 ?? 2.5`、`x ?? 2.5`（`x: i64`，报 `E0345`）表现正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V01_coalesce_lit_binary_float`；merge-base `23dbe008` 基线同样复现） | decl_check `??` 壳左侧字面量算术定型 / 右侧合流 | 🟡 Minor | 开放 | 待排期（基线既有，与切片 C-2 移位根因独立；建议随切片 C 后续单） |
| [**D389**](#d389) | 字面量左操作数、非字面量移位量的移位（`1 << x`，`x: i64`）放在无期望元组分量 / 数组元素里（`(1 << x, 2).p0`、`[1 << x][0]`）时误报 `E0348` 能力缺口；`(1 << x).as<i64>()`、`val y: i64 = 1 << x` 正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V02_shift_var_amount_tuple`；merge-base `23dbe008` 基线同样复现） | decl_check 字面量容器定型（`solver.ts` 只读求解 / `synth` 元组与数组） | 🟡 Minor | 开放 | 待排期（基线既有误拒，非健全性；建议随切片 C 后续单） |
| [**D390**](#d390) | 移位量是含浮点字面量的 `if`/`match` 壳（`1 << (if c { 2.5 } else { 1.5 })`、`x << (if c { 2.5 } else { 1 })`）时报 `E0345`“右操作数须为整数类型，实得 `f64`”，基线按 `R02 §1.1` 第 4 条对每个浮点字面量叶子报 `E0313`；仍拒绝，仅诊断码漂移 | `T-20261205-slice-c-2-literals-shells` 二轮复核（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/T01`–`T04`；用户决策 Q2 选 A 登记留后续单） | decl_check `solver.ts` `solveBinaryOperandsInfer` 移位量期望下推 | 🟡 Minor | 开放 | 切片 C 后续单（`C-3`/`C-4`，本单引入、经用户同意缩小范围） |
| [**D391**](#d391) | 泛型枚举单元变体两侧都无类型来源时作比较操作数（`Opt.N == Opt.N`，`enum Opt<T> { S(T), N }`）`check` 零诊断放行；同族的元组变体（`P.A(0) == P.A(0)`，载荷不含 `T`）与 `g(Opt.N)` 已报 `E0345` | `T-20261205-slice-c-3-single-pass-inst` 独立验收（[`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md)，探针 `c11_enum_cmp_undet.jn`；merge-base `019fed60` 基线同样复现） | decl_check 泛型单元变体 `FieldExpr` 无期望定型 / 比较运算 | 🟡 Minor | 开放 | 待排期（基线既有误收、无运行违例；建议随切片 C 后续单） |
| [**D392**](#d392) | 非可空实参进泛型 `T?` 形参、调用结果无期望（`wrap(q) == null`、`wrap(q) ?? 0`、`if wrap(q) == null`，`fn wrap<T>(x: T?) -> T?`，`q: i64`）时按实参合一绑不出 `T`：merge-base 靠占位自绑定零诊断放行（被调用到 `T` 字典即运行期 `unrunnable`），切片 C-3 关 `D347` 后改报 `E0345` / `E0348`（失败关闭，误拒） | `T-20261205-slice-c-3-single-pass-inst` 返工复核（[`2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md)，探针 `rework/r07`、`rework/r08`、`rework/r06`） | decl_check `operators.ts` `instantiateSig` 第 3 步按实参合一（可空形参提升） | 🟡 Minor | 开放 | 待排期（基线既有推断缺口，建议随切片 C-4 或后续单） |
| [**D393**](#d393) | 逐层二元求解对左深链重复收集整棵左子树：纯字面量深链与带错深链检查耗时超线性（约三次方） | C-4 验收 | decl_check / 推导引擎 | ⚪ 结构债 | 已验收 | `T-20261209-ref-4a-d393-solver-linear`（`Ref-4a`） |
| [**D394**](#d394) | 返回独占视图（`mut []T`）的函数在 `ensures` 中不经 `old(...)` 直接读宿主（`ensures result.len() == self.v.len()` / 自由函数 `ensures result.len() == v.len()`）时 `check` 零诊断，`jrt` 报 `EXCLUSIVE_VIOLATION`“宿主载体在活跃独占标签存活期发生冲突读访问”；同样的读放在函数体内（返回前 `assert(r.len() == self.v.len())`）被检查器以 `E0106` 拒绝 | `T-20261207-pre-c99-red-majors` 独立验收留出探针 `d387/R03_ensures_reads_host_D394.jn`（[`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)），merge-base `6c8cd984` 基线 1:1 复现 | 规范（`R05 §2.2`）+ `backend/js/gen.ts` + `compiler/runtime/jrt.ts`（出口契约求值期只读观察豁免） | 🟡 Minor | 已拍板 | 2026-12-10 用户拍板选 B（契约纯观察豁免），待随后续清债小单 / `P39-1` 同批落地 `R05 §2.2` + `jrt`/`gen` |
| [**D395**](#d395) | 具体常量值 `impl<T> CB<T, 4>` 上的方法，经具名常量实参 `CB<i64, K>`（`const K: isize = 4`）或括号常量表达式实参 `CB<i64, (2 + 2)>` 调用时误报 `E0339`“类型 `CB<i64, 4>` 没有方法 `clear`（已声明的 impl 目标不覆盖本实例）”；字面量实参 `CB<i64, 4>` 正常 | `T-20261207-pre-c99-red-majors` 独立验收留出探针 `d386/K10b`、`d386/K10c`（[`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)），merge-base `6c8cd984` 基线 1:1 复现 | decl_check 方法查找的 impl 目标覆盖判定（常量实参未按求值后的值与具体常量 impl 目标比较） | 🟡 Minor | 开放 | 待排期（基线既有误拒，非健全性；建议随 `P39-1` 常量泛型容器单一并处理） |
| [**D396**](#d396) | 经类型别名写固有 `impl`（`type V = Vec<i64>; impl V { fn n }`、`type I = i64`、`type MS = mut []i64`、`type Sx = str`、用户结构体别名 `type A = S; impl A { fn n }`）`check` 零诊断，调用 `v.n()` 时 `jrt` 报 `illtyped`“未定义的方法 `vec.n` / `int.n` / `view.n` / `rec.n`”；直接写 `impl Vec<i64>` 报 `E0513`、`impl []i64` / `impl mut []T` 报 `E0105` | `T-20261207-spec-gaps-g38-g47-g53-g54` 独立验收留出探针 `D04`–`D13`（[`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md)），基线 `62824177` 1:1 复现 | decl_check 固有 `impl` 目标未展开类型别名（孤儿 / 原语规则绕过）+ backend/js/gen.ts 方法登记键未展开别名 | 🔴 Major | 已验收 | `T-20261208-pre-c99-3-red-majors`（方案 A1 根本解决，代码提交 `033ccf36`，待独立验收） |
| [**D397**](#d397) | 语句临时值类型里同名泛型以不同实参出现两次（`(Fo<i64>, Fo<W<S>>)`、`struct Pr { a: Fo<i64>, b: Fo<W<S>> }`）时，`ownership_checker.ts` 旧 `containsUserDrop` 的 `seen` 按裸名共享，后一个 `Fo<W<S>>` 被跳过，漏登记带用户 `drop` 的语句临时值：`u2(mk2(a.as_slice())) + kv(own a)` 被接受，运行报 `STALE_REF`；元组项顺序互换则正常报 `E0202` | `T-20261207-c99-0-abi-lower` 独立验收新旧实现插桩对比与留出探针 `d397_*`（[`2026-12-07_c99_0_abi_lower_acceptance.md`](../tests/2026-12-07_c99_0_abi_lower_acceptance.md)），merge-base `280bfdbd` 基线复现 | `compiler/src/verify/ownership_checker.ts` `containsUserDrop`（`seen` 键只含类型名、跨兄弟共享） | 🔴 Major | 已验收 | `T-20261207-c99-0-abi-lower`（返工补齐 `E49` T04 端到端 `E0202` 回归锁，待复验关闭） |
| [**D398**](#d398) | 布局求值的递归防环键按类型书写路径拼接（`layoutInstKey` 用 `path.join(".")`），同名异源类型互相碰撞：主包 `struct Node { inner: pb.Wrap, k: u8 }`，依赖包 `pb` 里 `struct Wrap { n: Node }`（`pb` 自己的 `Node { v: i64, w: i64 }`）——求主包 `Node` 布局时 `pb.Wrap.n` 的 `Node` 被误认作递归、按指针 8B 计，`sizeof<Node>()` 得 16，正确为 24 | `T-20261207-c99-0-abi-lower` 返工复核留出探针 `samename_sizeof/`（[`2026-12-07_c99_0_abi_lower_acceptance_rework.md`](../tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md)），merge-base `280bfdbd` 与首轮待验 `2f953796` 均复现 | `compiler/src/sema/type_id.ts` `layoutInstKey`（防环键未用唯一名） | 🔴 Major | 已验收 | 基线既有布局错误（`sizeof` 结果错，C99 后端接入后会成为越界源）；`b22ab8e5` 已改用 `namedInstKey` 消除，`T-20261207-c99-2a-codegen-core` 已在 `E49` `T08` 补齐跨包同名异源 struct/enum 回归锁，待独立验收后关闭 |
| [**D399**](#d399) | 结构体与同名枚举变体并存时，检查器把记录模式头 `R { .. }` / `m1.R { .. }` 按枚举变体解析：被测值为枚举 `E` 时裸写 `R { b }`（`E` 有变体 `R { b }`，另有 `struct R { a }`）零诊断放行（规范要求变体模式写 `E.R`，裸 `R` 是类型路径，应报 `E0345`）；被测值为 `m1.R` 结构体、`m1` 同时声明 `enum E { R { a } }` 时 `m1.R { a, b }` 误报 `E0345`/`E0319` | `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H01`、`H02`（[`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)），merge-base 基线副本 1:1 复现 | 检查器模式类型头解析（按变体名先于类型路径查找） | 🟡 Minor | 开放 | 待排期（基线既有；本单 `gen.ts` 改按结构体优先后，`H01/h01`、`h06` 这类被误放行程序在 `jrt` 与 C99 上结果分歧） |
| [**D400**](#d400) | C99 后端：泛型自由函数以泛型结构体为形参（`fn first<T>(p: Pair<T>) -> T`）时编译失败关闭 `LAYOUT_UNRESOLVED`“结构体 `Pair` 含未解析字段布局”（单模块即复现；同结构体的泛型 `impl` 方法正常） | `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H07/gp2.jn`（[`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)），merge-base 基线副本 1:1 复现 | backend/c99 单态化后形参类型代换 / `lowerLayout` | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随 `C99-3` 准出前处理） |
| [**D401**](#d401) | C99 后端：泛型枚举（`enum Op<T> { Has { v: T }, No }`）即使只用具体实例 `Op<i64>`（构造 `Op.Has { v: a }`、`match`），也编译失败关闭 `LAYOUT_UNRESOLVED`“枚举 `Op` 含未解析载荷布局”（单模块即复现） | `T-20261207-c99-2b-domains-modules` 返工复核留出探针 `RW03_generic_enum_c99/`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md)），merge-base 基线副本 1:1 复现 | backend/c99 泛型枚举实例布局求值 | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；与 `D400` 同属 C99 泛型用户类型，建议并单处理） |
| [**D402**](#d402) | C99 后端：可空模式绑定 `if o is some(x)` / `some(own x)` 后把绑定 `own` 转交给 `own` 形参，原可空槽仍按存活析构：`String?` 报 ASan `heap-use-after-free`，`gc? Node` 报 `gc double release on DEAD object`（压力档在后续分配点报 `GC_AUDIT_DANGLING_ROOT`）；检查器零诊断、`jrt` 通过 | `T-20261207-c99-2b-domains-modules` 第 2 轮返工复核留出探针 `RW06_nullable_own_move/`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework2.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)）；`String` 形态在 merge-base 基线副本 1:1 复现 | backend/c99 可空模式 `own` 绑定转移后的源槽存活标记 | 🔴 Major | 已验收 | `T-20261207-c99-2b-domains-modules`（Q1=A 根治提交 `0af80d1b`） |
| [**D403**](#d403) | 共用 GC 降级层 `gc_roots.ts` 对“`gc` 右值临时值只被取字段（`mk(3).id`、`mk(3).label.len()`、`if mk(3).id > 0`）”不发临时根，同一完整表达式里随后再有分配（`mk(3).id + mk(4).id`、`mk(3).id + peek(mk(4))`）时该临时值不在影子帧：`jrt` 默认档报 `GC_AUDIT_MISSED_ROOT`；C99 忠实消费该计划，循环里触发收集后报 `gc double release on DEAD object`；检查器零诊断 | `T-20261207-c99-2b-domains-modules` 第 3 轮返工复核留出探针 `RW09_temp_field_operand/`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework3.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)）；`jrt` 漏根在 merge-base 基线副本 1:1 复现 | backend/lower/gc_roots.ts 临时根生产（`FieldExpr` 接收者为 `gc` 右值） | 🔴 Major | 已验收 | `gc_roots.ts` 沿求值序传播 `hasLaterSafepoint` 并登记 `tempRootByExpr`；`gc_lower_tests` #31 与 `D14` 双后端通过，待独立验收 |
| [**D404**](#d404) | C99 后端：`var v: Vec<T> = Vec.new()` 经 `push` 写入后以 `return v`（不写 `own`）返回，C99 先拷出返回值再按存活析构局部 `v`，ASan 报 `attempting double-free`；空 Vec 因 `free(NULL)` 被掩盖；`return own v`、`val` 局部、`String` 局部均正常；检查器零诊断、`jrt` 通过 | `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针 `RW11_temp_field_matrix2/k2.jn`、`k4.jn`、`m3.jn`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)），merge-base 基线副本 1:1 复现 | backend/c99 `return` 局部可变 `Vec` 的移出标记 | 🔴 Major | 已验收 | `T-20261208-pre-c99-3-red-majors`（`consumeValOwnership` 单一入口根本解决，代码提交 `033ccf36`，待独立验收） |
| [**D405**](#d405) | C99 后端：用户 `@operator("==")` / `@operator("[]")` 方法调用（`k1 == k2`、`b[1]`）编译失败关闭 `MONO_METHOD_NOT_FOUND`“找不到方法 `<main>:Key.eq` 的单态化实例”；`jrt` 通过 | `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针 `RW12_user_op_safepoint/u_eq.jn`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)），merge-base 基线副本 1:1 复现 | backend/c99 用户算符方法单态化收集 | ⚪ 能力缺口 | 已验收 | `T-20261208-pre-c99-3-red-majors`（`MonoProgram.operatorFns` 全 14 串 / 15 形态根本解决，代码提交 `033ccf36`，待独立验收） |
| [**D406**](#d406) | 共用 GC 降级层 `gc_roots.ts` 的 `mayHitSafepoint` 不把用户 `@operator("==")` / `@operator("!=")`（二元判定显式排除）与用户 `@operator("[]")`（`IndexExpr` 只递归子表达式）调用视为安全点：`mk(i).id + b[1]`、`mk(i).id >= 0 && k1 == k2`（算符体内分配 `gc`）中只被取字段的 `gc` 右值临时值不入根，`jrt` 报 `GC_AUDIT_MISSED_ROOT`；C99 目前因 `D405` 失败关闭而不受影响 | `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针 `RW12_user_op_safepoint/q1_user_index.jn`、`q2_user_eq.jn`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)）；判定函数与排除写法在 merge-base 基线即存在，基线 `jrt` 同样报漏根 | backend/lower/gc_roots.ts `mayHitSafepoint` 用户算符分类 | 🔴 Major | 已验收 | `T-20261208-pre-c99-3-red-majors`（闭世界 `collectManualEqOrdTypes` + `typeMayHaveUserEqOrOrd` 根本解决，代码提交 `033ccf36`，待独立验收） |
| [**D407**](#d407) | C99 后端：经类型别名名作路径头调用关联函数或读关联常量（`type A = S; impl S { pub const K; pub fn mk() -> S }` 后 `A.mk()`、`A.K`；`enum` 别名 `C.N` 同样）编译失败关闭 `UNRESOLVED_IDENT`“未解析标识符 `A`”；`jrt` 通过，经原名 `S.K` / `S.mk()` 正常 | `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/p03_enum_alias_static.jn`、`d396/p03b_enum_direct_alias_access.jn`、`baseline/x01_c99_alias_path_head.jn`（[`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)），merge-base `484c2a53` 基线 1:1 复现 | backend/c99 路径表达式头部类型别名解析 | ⚪ 能力缺口 | 已验收 | `T-20261209-c99-3-diff-exit` 根本修复（中立层 `sema/type_subst.ts` `resolveStaticTypePathHead` 单一入口 + `mono.ts` / `emit_expr.ts` / `emit_pat.ts` 接入 + `E49 D18` 锁） |
| [**D408**](#d408) | `impl Trait for 别名`（`type A = S; impl Eq for A { pub fn eq(self, o: S) -> bool }`）方法形参写展开后的真实类型 `S` 时误报 `E0511`“未满足 trait 方法 `eq`（缺失或签名不符）”；形参写 `A` 则通过；`type T = String; impl Eq for T { fn eq(self, o: String) }` 因此在 `E0513` 之外叠报 `E0511` | `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/n06_string_trait_builtin.jn`、`baseline/x02_trait_impl_alias_sig_e0511.jn`（[`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)），merge-base `484c2a53` 基线 1:1 复现 | decl_check trait impl 方法签名比对（`Self` 与别名展开） | 🟡 Minor | 开放 | 待排期（基线既有、检查器保守误拒；`D396` 只覆盖固有 `impl`，trait `impl` 签名比对未展开别名） |
| [**D410**](#d410) | arena 切片 `s.get()?` 派生视图经区间下标（`s.get()?[0..2]`）或视图返回调用（`head(s.get()?)`）落入局部绑定后，`jrt` 在语句末释放读守卫、C99 保持到作用域末，同一程序两后端结果不同（`get_mut()` 一侧成功、一侧 `ArenaError.Borrowed`）；哪一侧符合规范待定 | `T-20261208-c99-p0-safety` 验收 | 规范 + backend/js + c99/emit_domains | 🟡 Minor | 开放 | 待排期（C99-3 全量差分前判定） |
| [**D411**](#d411) | C99 后端：内层块里给外层声明的视图变量重绑 arena 视图（`var v: []i64 = s2.get()?` 后在 `if` 块内 `v = s1.get()?`，或 `v = if c { s1.get()? } else { … }`）时，读守卫在内层块出口就释放，外层 `v` 仍存活时 `s1.get_mut()` 成功；`jrt` 返回 `ArenaError.Borrowed`（C99 运行期借用检查漏报） | `T-20261208-c99-p0-safety` 复核验收 | c99/emit_stmt（赋值守卫按赋值所在作用域而非目标绑定作用域） | 🔴 Major | 已验收 | `T-20261208-c99-p1b-codegen`（`var` 视图声明层三步覆写 `arenaGuardSlots` 根本解决，自检通过待独立验收） |
| [**D412**](#d412) | 编译期整型常量求值存在三份平行实现（`verify/decl_check/ctfe.ts` 整型子集、`backend/js/gen.ts#evalConstExpr` 与中立层 `sema/type_id.ts#evalConstInt`），后续须收敛至中立层单一真值源 | `T-20261208-c99-p1a-lower` 第 0 步核对（R2） | sema/const_eval.ts + sema/type_id.ts + verify/decl_check/ctfe.ts + backend/js/gen.ts | ⚪ 结构债 | 已验收 | `v0.3` **`Ref-1d`**（`T-20261209-ref-1d-d412-d419-const-eval` 已修，待独立验收） |
| [**D413**](#d413) | 规范与编译器不一致：`R03 §2.2` 仅禁止裸 `dyn Trait` 作 `sizeof`/`alignof` 目标，但 `verify` 侧 `evalLayout` 对含栈 `dyn` 视图字段的聚合类型（如 `struct Pair { d: dyn Show }`）求 `sizeof<Pair>()` 亦返回 `null` 报 `E0340` | `T-20261208-c99-p1a-lower` 第 0 步核对（R4） | 规范（R03 §2.2）+ sema/type_id.ts + verify/decl_check/check.ts | ⚪ 议题 | 已验收 | `v0.3` **`Ref-1b`**（`T-20261209-ref-1b-d413-t20-agg-dyn-layout` 已修，待独立验收） |
| [**D414**](#d414) | `verify` 与 `jrt` 尚未接入中立层具体关联类型投影归约器：`sizeof<Holder.Item>()` / `alignof<Holder.Item>()` 在基线经 `verify` 后被 `jrt` 静默退化到宿主 `Holder` 布局（如 `u8` 错算为 `24`），`typeid<Holder.Item>()` 已被 `E0344` 拒绝；按 Q1 选项 A 先在 `sema/type_id.ts` `evalLayout` 保留失败关闭守卫（`T21`），使 `verify` 对 `sizeof`/`alignof<具体投影>()` 临时报 `E0340`，待后续专单接入投影归约后放行 | `T-20261208-c99-p1a-lower` 第 0 步核对（R1⑤ / 决策单 Q1 选项 A） | verify/decl_check/decl_index.ts + backend/js/gen.ts + sema/type_id.ts | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收；`T21` 已退役） |
| [**D415**](#d415) | 多段模块限定路径调用跨模块泛型自由函数（如 `import std.cmp` 后 `std.cmp.min(10, 20)`，或同包 `import foo.bar` 后 `foo.bar.id(42)`）`jenny check` 零诊断放行，`jrt` 失败关闭报 `unrunnable`“泛型函数 `<name>` 缺检查器实例化注解”；短模块名 `cmp.min` / `bar.id` 与成员导入 `min` 均正常（`std.mem` 因 `gen.ts` 特判未暴露） | `T-20261208-std-pilot-cmp` 独立验收留出探针（[`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)），merge-base `7c404899` 基线副本 1:1 复现 | decl_check / backend/js/gen.ts 多段模块限定路径泛型函数调用实例化注解 | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D416**](#d416) | `.jni` 文件在 `jenny_decl` 中 `import <mod>`（如 `import std.cmp` / `import foo.cmp`）且在 `jenny_test` 中声明辅助 `struct` 时，`jenny check` 零诊断放行，`jrt` 执行 `jenny_test` 内模块限定构造/调用（`cmp.Reverse<i64> { ... }`、`cmp.min(...)`）失败关闭报 `unrunnable`“未知的记录变体”/“缺检查器实例化注解”；无 `struct` 或改用成员导入 `import std.cmp.{...}` 正常 | `T-20261208-std-pilot-cmp` 独立验收留出探针（[`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)），merge-base `7c404899` 基线副本 1:1 复现 | backend/js/gen.ts（`.jni` `jenny_test` 含 `struct` 时的模块导入上下文合并） | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收；含 Q1=A） |
| [**D417**](#d417) | 经泛型类型别名作路径头调用关联函数（如 `pub type MyWrap<T> = Wrap<T>; val w: MyWrap<i64> = MyWrap.default()`）检查器保守报 `E0348_TYPE_NOT_PROVABLE`“关联调用宿主：类型在本位置推不出（检查器能力缺口）”；经原类型名 `Wrap.default()` 正常 | `T-20261208-std-pilot-cmp` 独立验收留出探针（[`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)），merge-base `7c404899` 基线副本 1:1 复现 | decl_check 泛型类型别名关联调用宿主展开 | ⚪ 能力缺口 | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D418**](#d418) | `jrt` 不执行结构体 `invariant` 运行期断言：`R05 §2.2` 要求 Debug 构建在“构造完成时与任何 `pub fn` 调用前后”织入断言、违例报 `CONTRACT_VIOLATION`，`backend/js/` 全无 `invariant` 织入，构造违反不变式的值 `jrt` 判 pass、C99 报 `CONTRACT_VIOLATION`（两后端分叉） | `T-20261208-c99-p1a-lower` 验收（探针 `H08`/`H08b`） | backend/js（契约织入） | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收；双端齐平） |
| [**D419**](#d419) | 同一包两个模块各自声明同名顶层 `const K`，且两边都有 `impl` 关联常量初始值引用本模块 `K` 时，`verify` 对其中一侧误报 `E0344_NON_CONST_EXPR`（误拒） | `T-20261208-c99-p1a-lower` 验收（探针 `H05e`） | resolve/resolver.ts + verify/decl_check/ctfe.ts + backend/js/gen.ts + backend/c99/emit_expr.ts（同名异源常量解析） | 🟡 Minor | 已验收 | `v0.3` **`Ref-1d`**（`T-20261209-ref-1d-d412-d419-const-eval` 已修，待独立验收） |
| [**D420**](#d420) | 多态递归泛型结构体（`struct P<T: Boxable> { a: heap? P<(T, T)>, v: T }`）检查耗时约 15～18 秒，字段增至 3 个递归分支时 `jenny check` 超 120 秒不终止；C99 后端单字段即超 120 秒不终止（基线同样） | `T-20261208-c99-p1a-lower` 验收（探针 `H01`/`H01b`/`H01c`） | verify（实例化展开）+ backend/lower/mono.ts（单态化无多态递归上限） | 🟡 Minor | 开放 | 待排期（与 `D302` 多态递归定界同批） |
| [**D421**](#d421) | 泛型函数内将 Trait 关联类型投影值（如 `T.Unsigned`，其中 `type Unsigned: UnsignedInt`）传入受类型集约束的泛型函数（如 `gcd_u<U: UnsignedInt>(a.to_uabs(), b.to_uabs())`）时，`jenny check` 零诊断通过，`jrt` 失败关闭报 `unrunnable`（把投影末段名 `"Unsigned"` 直接当字典类型名而非解析后的具体类型字典）；C99 后端报 `[ASSOC_PROJ_UNRESOLVED]` | 2026-12-08 `Orch-Std-4` Pilot `std.math.int` 泛型化评估实测（`develop` @ `c6348346`，`ledger_seq.ts alloc D 1` 领号） | sema/type_subst.ts + backend/js/gen.ts + backend/lower/mono.ts（原语标量关联投影归约与字典传递） | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D422**](#d422) | 前端 `decl_check` 未按 `R04 §1.1` 拦截非 `error` 类型（如 `i64`）出现在 `T ! E` 错误通道或 `raise 1` 中，导致非法写法零诊断漏过（原 `E0313-P5.jn` 暴露，按 `REM-Q2 ①` 已先勘误语料） | `T-20261208-c99-p1b-codegen`（`REM-Q2 ①`，`ledger_seq.ts alloc` 领号） | verify/decl_check（错误通道类型与 `raise` 操作数校验） | 🟡 Minor | 开放 | 待排期（另单择定诊断码并在 `verify/decl_check/` 补齐拦截） |
| [**D423**](#d423) | `compiler/tools/spec_corpus.ts` 对多 `.jn` 目录语料仅校验入口 `case.jn` 未校验依赖 `.jn` 实现体，导致依赖模块中的真实静态错误（如原 `E0339-P60/ext.jn:20` 的 `E0211`）长期漏过回归门禁 | `T-20261208-c99-p1b-codegen`（`REM-Q2 ②`，`ledger_seq.ts alloc` 领号） | compiler/tools/spec_corpus.ts（多 `.jn` 包目录语料校验） | 🟡 Minor | 开放 | 待排期（另单补强 `spec_corpus.ts` 依赖 `.jn` 全量校验） |
| [**D424**](#d424) | 前端 `verify/decl_check/compat.ts:177` 对 `heap T -> dyn Trait` 兼容判定直接返回空 `OK` 未挂 `ToDyn` 隐式转换链（与 `arena` / `gc` 不对称），导致 `E0203-P4` 中 `show(c)` 的实参 AST 缺失 `e.coerce`，暂在后端以 `T22` 补偿 | `T-20261208-c99-p1b-codegen` 实施核实（`step0_notes` 要求，`ledger_seq.ts alloc` 领号） | verify/decl_check/compat.ts（`heap T -> dyn Trait` 补挂 `ToDyn`） | 🟡 Minor | 已验收 | `T-20261209-ref-1a-d424-t22-todyn` 已在 `compat.ts` 补挂 `ToDyn` 并删除全部 `// TEMP(T22)` 补偿，待独立验收 |
| [**D425**](#d425) | `R08 §2.6` 与 `P-01 v2.2 §4.1` 将默认只读 `String`/`String?` 形参同时规定为 `caller_place` 与 16B `by_value` 传参，导致 `E0207-P5`（`String -> dyn Show`）退栈悬垂（ASan `stack-use-after-return`）；已按用户 `Q2=A` 在 `C99-P1b` 将 `abi.ts` 与 `E49 T03` 改为 `by_const_ptr`（`const jn_str_t*`），待 `C99-3` 连同 `REM-Q1=A` 回填 `R08 §2.6` 与 `P-01 v2.2 §4.1` 文本 | `T-20261208-c99-p1b-codegen` 决策单 `Q2=A`（`ledger_seq.ts alloc` 领号） | 规范文本同步（`R08 §2.6` + `P-01 v2.2 §4.1`；代码与 `E49` 已在 `C99-P1b` 落地） | 🟡 Minor | 已验收 | `T-20261209-c99-3-diff-exit` 已同批回填 `R08 §2.6` 与 `P-01 v2.2 §4.1`（连同 `REM-Q1=A` `R03 §3.1`） |
| [**D426**](#d426) | C99 后端：给外层结构体变量的视图字段重绑 arena 视图（路径左值 `w.f = s1.get()?`）——同层时旧视图读守卫不释放（`jrt` 释放，同程序 `probe(s2)` 一侧 `Borrowed` 一侧成功，保守误报）；跨层时自 `C99-P1b` 起编译失败关闭 `VIEW_REBIND_GUARD_UNTRACKED`（merge-base 基线为 `D411` 同类漏报） | `T-20261208-c99-p1b-codegen` 独立验收留出探针 [`defect/d426_struct_field_view_rebind.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d426_struct_field_view_rebind.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线对照 | c99/emit_stmt（`emitAssignStmt` 路径左值视图守卫移交，`arenaGuardSlots` 仅覆盖整变量重绑） | ⚪ 能力缺口 | 开放 | 待排期（`D411` 残余：整变量重绑已根治，字段路径目前失败关闭或保守，非健全性；建议随 `C99-3` 全量差分前处理） |
| [**D427**](#d427) | `raise` 有载荷的错误变体却不写实参（`error E1 { A(i64) }` 下 `raise E1.A`）时 `check` 抛内部错误 `TyCoverageError`（`FieldExpr` 无类型），而非报诊断 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d427_raise_missing_payload_ice.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d427_raise_missing_payload_ice.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | verify/decl_check（`RaiseStmt` 错误变体实参个数校验） | 🟡 Minor | 开放 | 待排期（基线既有、检查器崩溃失败关闭；可与 `D422` 错误通道校验同单） |
| [**D428**](#d428) | `jrt`：`expr catch <值>`（不写绑定名）丢弃的错误值不析构其 `String` 载荷，运行报 `LEAK`；写 `catch e { … }` 正常，C99 后端两种写法均无泄漏 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d428_jrt_catch_noname_payload_leak.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d428_jrt_catch_noname_payload_leak.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | backend/js（无绑定 `catch` 丢弃错误值的析构） | 🟡 Minor | 开放 | 待排期（基线既有、参考执行误报泄漏，C99-3 全量差分前处理） |
| [**D429**](#d429) | `jrt`：定长数组派生的切片（`[N]T.as_slice()` / `.as_mut_slice()`）调用用户 `impl Trait for []T` 方法时运行报 `illtyped`“未定义的方法 view.total”；`Vec` 派生切片正常，`check` 零诊断，C99 得正确值 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d429_jrt_array_slice_trait_method.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d429_jrt_array_slice_trait_method.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | runtime/jrt.ts 接收者分派（数组派生 `view` 未归为 `[]T`，疑与 `D351` 同族） | 🟡 Minor | 开放 | 待排期（基线既有、失败关闭；可与 `D351` 同批） |
| [**D430**](#d430) | C99 后端：`new heap <自由函数名>`（`val g: heap fn(i64) -> i64 = new heap add3`）生成非法 C（`jn_fn_heap_t` 被赋 `void*`），原生编译失败关闭；`jrt` 通过，闭包写法 `new heap fn[copy k](…) => …` 正常 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d430_c99_new_heap_fn_item.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d430_c99_new_heap_fn_item.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线同样编译失败 | backend/c99 `emitNewExpr`（函数项装箱为 `heap fn` 的胖指针构造） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随 `C99-3` 准出前处理） |
| [**D431**](#d431) | C99 黄金事件流 `drop_event` 当前仅覆盖托管对象 / `gc_drop` 及用户自定义 `drop` 钩子；非托管资源（`box` / `inst` / `buf` / `strbuf` 等原生分配释放）未按 `jrt` 细粒度发 `drop_event`（资源零泄漏由 `RT-01` `live_allocs == 0` + ASan/LSan 守卫） | `T-20261209-c99-3-diff-exit`（`c99_diff.ts` 黄金事件流对拍设计与 `ledger_seq.ts alloc D 4` 领号） | `compiler/runtime/` + `compiler/src/backend/c99/` 黄金事件流 `drop_event` 细粒度补齐 | ⚪ 能力缺口 | 开放 | 待排期（非健全性；`c99_diff.ts` 仅忽略非托管壳 `drop_event` 且报告逐用例计过滤数） |
| [**D432**](#d432) | 静态单态化深度上限 `MONO_DEPTH_LIMIT = 64` 下，无界多态递归（如 `E0305-P3` 中 `f<T>` 递归实例化 `f<Wrap<T>>`）失败关闭，需留待 `v0.3` `R03 §3.2` 动态字典传递（`JnTypeDict` / `JnWitnessDict`）支持 | `T-20261209-c99-3-diff-exit`（`REM-Q1=A` 规范化落地与 `c99_diff.ts` 全量语料对拍） | `v0.3` 字典传递泛型后端（`R03 §3.2`） | ⚪ 能力缺口 | 开放 | 排期 `v0.3`（`E0305-P3` 登记在 `c99_diff.ts` `EXPLICIT_EXEMPTIONS`） |
| [**D433**](#d433) | `gc_weak(upgrade)` 黄金事件流跨后端双侧根因差异：① `jrt` `compiler/src/runtime/jrt.ts:9653` 调用 `gcWeakUpgrade` 漏传 `this.gcHost`，致 `jrt` 侧未向黄金流发射 `gc_weak(upgrade)`；② C99 `compiler/src/backend/c99/emit_domains.ts` `tryEmitGcInstanceCall` 先将弱引用拷贝到临时 `__gw_` 再调 `__jn_gc_weak_upgrade(&__gw_, ...)`，规范化清零仅落在临时副本上未写回原弱变量（但仍发射了 `gc_weak(upgrade)`） | `T-20261209-c99-3-diff-exit` 第 0 步复核（`claude-acceptance` `step0_notes` #1）与黄金事件流实测 | `compiler/src/runtime/jrt.ts`（`gcWeakUpgrade` 传 `this.gcHost`）+ `compiler/src/backend/c99/emit_domains.ts`（弱引用原地传址规范化写回） | ⚪ 能力缺口 | 开放 | 待排期（双侧都修好并撤掉 `c99_diff.ts` 的 `gc_weak(upgrade)` 跨后端排除后关闭） |
| [**D434**](#d434) | `for_unique_iter` 迭代托管容器时，C99 在循环外一次性进入/退出 `gc_guard(Read)`（空容器 1 次），而 `jrt` 在迭代每轮各自进入/退出（空容器 0 次、$N$ 轮 $N$ 次），属可观察 `gc_guard` 事件粒度差异（C99 绝不发 `Reserve`/`upgrade`/`Write`，与 `jrt` 安全语义等价） | `T-20261209-c99-3-diff-exit` 第 0 步设计卡 `R3` 与黄金流对拍实测 | `compiler/src/backend/c99/emit_stmt.ts`（`for_unique_iter` 守卫作用域粒度） | ⚪ 能力缺口 | 开放 | 待排期（非健全性；安全不变量已由 `E49 D20` 锁死） |
| [**D435**](#d435) | 检查器对经类型别名路径头的**记录变体**构造误拒：`type C = Color; C.Rec { x: 9 }` 报 `E0345`“`C.Rec` 不能进入 `Color` 位置”，`type EA = MyErr; raise EA.Rec { code: 7 }` 报 `E0203`“视图不得进入错误载荷”（元组/无载荷变体 `C.Val(7)`、`EA.Code(1)` 与原名 `Color.Rec { … }` 均正常） | `T-20261209-c99-3-diff-exit` 独立验收留出探针（[`2026-12-08_c99_3_diff_exit_acceptance.md`](../tests/2026-12-08_c99_3_diff_exit_acceptance.md) `H03`），merge-base `144dde9a` 基线 1:1 复现 | 检查器（构造表达式记录变体头的别名展开） | 🟡 Minor | 开放 | 待排期 |
| [**D436**](#d436) | C99 后端把只读指针形参写成在 `cTypeName` 前直接拼 `const`：载荷 C 类型本身是指针（`void*`，如 `handle S` / `gc? S` / `gc(weak) S` 的 `Clone`/`Eq` 字典调用）时生成 `const void **`，而被调函数形参是 `void * const *`，GCC 15 默认把 `-Wincompatible-pointer-types` 当错误拒绝编译（`C_COMPILE_FAILED`）；Clang 只警告、照常通过 | `T-20261209-v0-2-exit-check` 独立核对 GCC 补测（[`2026-12-09_v0_2_exit_check.md`](../tests/2026-12-09_v0_2_exit_check.md) §3.3），基线 `22ad8856` 1:1 复现 | backend/c99 只读指针拼写（`emit_expr.ts` 只读实参取址、`emit_decl.ts` 合成 `Clone`/`Eq`/`Hash` 包装的 `(const ${cTypeName}*)` 强转） | 🟡 Minor | 已验收 | 已关闭（`T-20261209-d436-gcc-const-ptr`，报告 `2026-12-09_d436_gcc_const_ptr_acceptance.md`） |
| [**D437**](#d437) | 句柄运行时 `__jn_handle_get` / `__jn_handle_get_mut` / `__jn_handle_is_borrowed` 在弱柄失效时经 `h_slot` 写回 `JN_HANDLE_NULL`（`rt_handle.c` `handle_normalize_weak`），而 `get_mut` 等的接收者按规范是默认只读形式：C99 生成码把只读接收者的 `const jn_handle_t*` 传给 `jn_handle_t*` 形参（丢弃 `const`），Clang / GCC 均只告警；语义上是运行时改写只读绑定的槽位 | `T-20261209-d436-gcc-const-ptr` 自检（Clang `-Werror=incompatible-pointer-types` 试验时 `c99_diff --full` 的 `E0106-P6`、`E0216-P17` 报 `-Wincompatible-pointer-types-discards-qualifiers`） | `runtime/c99/rt_handle.{h,c}` 句柄取用 API 签名与弱柄归一化；`backend/c99/emit_stmt.ts` / `emit_domains.ts` 句柄调用点 | 🟡 Minor | 开放 | 待排期（需先定：弱柄归一化是否允许写回只读接收者槽位；定后改运行时签名为 `jn_handle_t const*` 并去掉写回，或在规范写明该写回不算对只读绑定的修改；修好后可对 Clang 也加 `-Werror=incompatible-pointer-types`） |
| [**D438**](#d438) | 泛型形参类型写成 `heap T`（`fn g<T: Boxable>(x: heap T)`）时，以 `h: heap A` 实参调用 `g(h)` / `g(own …)` 推不出 `T`，报 `E0345`“存在始终未定的类型形参”；显式写 `g<A>(h)` 正常，`T?` 形参同类推断正常 | `T-20261209-ref-1a-d424-t22-todyn` 独立验收留出探针 [`gap/g2_heap_t_param_infer.jn`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/gap/g2_heap_t_param_infer.jn)（[`2026-12-09_ref_1a_d424_t22_todyn_acceptance.md`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance.md)），merge-base `49658e9b` 基线 1:1 复现 | decl_check 泛型实参推断（引用构造器 `heap` 形参内层未参与合一） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、检查器保守误拒、非健全性；与 `D424` 根因独立） |
| [**D439**](#d439) | 数组长度位或 const 泛型实参位写 `.as<T>()` 转换（`[((3).as<isize>())]u8`、`sizeof<Gn<((3).as<i64>())>>()`）时，`check` 抛内部错误 `TyCoverageError`（转换内层 `LiteralExpr` 无类型），而非求值或报诊断 | `T-20261209-ref-1d-d412-d419-const-eval` 独立验收留出探针 [`defect/ice_cast_in_const_arg.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_const_arg.jn)、[`defect/ice_cast_in_array_len.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_array_len.jn)（[`2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md)），merge-base `54821fb1` 基线 1:1 复现 | verify/decl_check/decl_rules.ts（S5e 类型内嵌常量表达式补型 `typeConstExpr` 未覆盖 `CastExpr`） | 🟡 Minor | 开放 | 待排期（基线既有、检查器崩溃失败关闭、非健全性；与 `D412` / `D419` 根因独立） |
| [**D440**](#d440) | 类型集泛型 `<T: UnsignedInt>` / `<T: Int>` 函数内调用返回固定类型 `isize`（非 `Self`）的标量内建方法（如 `n.leading_zeros()`、`n.count_ones()`）时，`check` 与 C99 通过，`jrt` 在 `T != isize`（如 `u8`）下报 `illtyped: 整数 isize 不能隐式进入 u8`（误按 `__td.T` 定型返回值） | 2026-12-08 `std.math` 泛型清障预演（[标准库清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N1`，`ledger_seq.ts alloc D 3` 领号） | backend/js/gen.ts（类型集接收者标量内建方法返回类型定型） | 🟡 Minor | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D441**](#d441) | 类型集泛型 `<T: UnsignedInt>` / `<T: SignedInt>` / `<T: Int>` / `<T: Float>` 函数体内读取标量内建关联常量 `T.BITS` / `T.MIN` / `T.MAX` 时，`check` 与 `jrt` 通过，C99 后端报 `[UNRESOLVED_IDENT] 未解析标识符 T` | 2026-12-08 `std.math` 泛型清障预演（[标准库清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N2`，`ledger_seq.ts alloc D 3` 领号） | backend/c99/emit_expr.ts（单态化后标量类型形参关联常量发射） | ⚪ 能力缺口 | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D442**](#d442) | 类型集泛型 `<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>` / `<T: Numeric>` 函数体内调用全体候选成员共有的内建协议关联函数（如 `T.default()`）时误报 `E0339`，必须额外冗余叠写 `+ Default` 才放行 | 2026-12-08 `std.math` 泛型清障预演（[标准库清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N3`，`ledger_seq.ts alloc D 3` 领号） | verify/decl_check/ + backend/js/gen.ts + backend/lower/mono.ts（类型集共有内建协议关联调用） | ⚪ 能力缺口 | 已验收 | `v0.3` **`Std-Found-2a`**（`T-20261210-std-found-2a-generics-invariant` 自检通过，待独立验收） |
| [**D443**](#d443) | C99 后端按**裸函数名**回退查找 `.jni` 蓝图契约（`blueprintContracts.get(decl.name)`），跨模块同名函数会被挂上别的模块的 `requires`/`ensures`：用户模块 `demo.util.take(a: i64)` 与 `import std.mem` 同时出现时，C99 把 `std.mem.take` 的 `ensures dest == null` 织进用户函数，代码生成失败关闭报 `UNRESOLVED_IDENT dest`；`jrt` 正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d443_pkg_contract_bare_name`） | backend/c99/context.ts + emit_stmt.ts（`collectFnContracts`） | 🟡 Minor | 开放 | 待排期 |
| [**D444**](#d444) | 具体关联类型投影写在泛型类型实参位（`Vec<Holder.Item>`、`Vec<i64.U>`）被误拒 `E0347`“既不是类型也不是已知的关联常量”；同一投影写在 `val x: Holder.Item`、`sizeof<Holder.Item>()` 位置均正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d444_vec_concrete_proj_typearg`） | resolve/resolver.ts（类型实参位点分路径判定） | 🟡 Minor | 开放 | 待排期 |
| [**D445**](#d445) | C99 后端对 `var v: Vec<T.U>` 直接 `v.push(x.to_u())`（实参是返回关联投影的 trait 方法调用）代码生成报 `EXT_OPAQUE_UNSUPPORTED`“不支持外部不透明表达式（package）”；先绑定 `val u: T.U = x.to_u()` 再 `push(u)` 正常；`jrt` 两种写法都正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d445_c99_vec_assoc_push`） | backend/c99/emit_expr.ts（容器方法实参定型） | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D446**](#d446) | 无 `module` 头、无 `Tapestry.toml` 的单文件只要 `import std.mem`（或其他 `std` 模块），文件内自己声明的 `struct` 写固有 `impl` 就被误报 `E0513`“孤儿固有 impl——类型属包 std”；去掉 `import` 后零诊断 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d446_solo/orphan.jn`） | module/package.ts + decl_check 孤儿规则（单文件包归属） | 🟡 Minor | 开放 | 待排期 |
| [**D447**](#d447) | C99 后端：顶层 / 模块限定常量作接收者调用**带实参**的内建标量方法（`K.rotate_left(1)`、`LIM.rotate_left(1)`、`ar.LIM.wrapping_add(ar.LIM)`，`P-42` 新方法 `ar.LIM.widening_mul(ar.LIM)` 同样）时代码生成失败关闭 `GC_EXPR_DUPLICATE_EMIT`“对同一函数体表达式节点重复调用了 emitExpr”；无实参（`ar.LIM.count_ones()`）或先绑定局部再调用正常；`check` 零诊断、`jrt` 通过 | `T-20261210-std-found-2b-p42-hw-intrinsics` 独立验收留出探针 `x01_d447_const_recv_args/`（[`2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md`](../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md)），merge-base `f9ea0d63` 基线 1:1 复现 | backend/c99/emit_expr.ts（路径头为常量时静态调用分支先发射实参、未命中后落入 2c 实例调用再次发射实参） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随批 C `Ref-3` `emit_expr.ts` 拆分一并处理） |
| [**D448**](#d448) | 具名错误合成方法 `variant_name()` 双后端口径分歧：`AppError.NotFound.variant_name()` 在 `jrt` 返回短名 `"NotFound"`（与 `R17` 错误表 `variantKey` 一致），`--backend=c99` 返回限定名 `"AppError.NotFound"`；断言 `== "NotFound"` 在 `jrt` 通过、C99 报 `CONTRACT_VIOLATION`；`check` 零诊断 | `T-20261210-std-found-5-skill-refresh` 实施线顺带发现（任务日志 §6），独立验收留出探针 `H06_domains/h06_err_variant_name.jn` 复现（[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)），merge-base `2b1631b4` 基线 1:1 复现 | backend/c99/emit_builtin.ts（`variant_name` 取 `qualified_name`）；规范 R04 §1.1 未写明短名 / 限定名 | 🟡 Minor | 开放 | 待排期（基线既有、非内存违例；先定口径再统一双后端并补 `E50` 差分锁） |
| [**D449**](#d449) | `jenny run --all` 把导入依赖模块 `.jni` 中 `jenny_test` 围栏内的私有辅助函数也当入口枚举：单文件只要 `import std.cmp`（含成员导入），`jrt` `--all` 执行 `std/cmp/mod.jni` 测试辅助 `must_not_call()` 报 `fail`（另列 9 条依赖模块泛型/构造不出实参的 `unrunnable`），`--backend=c99 --all` 生成对未定义函数 `jn_fn_must_not_call_*` 的调用，C 编译失败关闭；`--fn <名>` 正常 | `T-20261210-std-found-5-skill-refresh` 独立验收留出探针 `H03_member_import/h03.jn`、`H04_qualified_samename/h04.jn`（[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)），merge-base `2b1631b4` 基线 1:1 复现 | CLI `run --all` 入口枚举（`jenny_cli.ts` js / c99 两路） | 🟡 Minor | 开放 | 待排期（基线既有、失败关闭；影响 Skill 推荐自检命令 `jenny run --backend=c99 --all` 在导入 `std.cmp` 的文件上的可用性） |

## 条目详情

### D46

> **多个基准 `.jni` 用 `jenny` 而非 `jenny_decl` 围栏**

- **来源**：S6 实施方报告（日志 §11 第 4 条），本线核实
- **归属**：基准维护（project_discipline）
- **运行违例**：否
- **现象**：多个基准的 `.jni` 用 ```` ```jenny ```` 围栏，不是 surface/02 第 32 行规定的 ```` ```jenny_decl ````，声明对 `.jn` 不可见。`B24_kv_storage_engine` 因此在 D29 之后多报 7 条 `E0347`。不属 R15 范围
- **复现**：`benchmarks/*/*/*.jni`
- **修法 / 关闭条件**：基准蓝图改用 `jenny_decl` 围栏，或由用户决定基准是否须合规
- **状态轨迹**：
  - 待处理

### D76

> **方法的可见性没有强制**

- **来源**：S2.1c T7（P-26 §1.2 第 15、16 行，提案建议拆为 `D61b`），实施方请登记
- **归属**：规范（待提案）+ 编译器
- **运行违例**：否
- **现象**：跨包调用无修饰符方法 `s.secret()`、`pkg` 方法 `s.semi()` 都接受；顶层函数、类型的可见性已强制（`E0347`）。与 `D61`（字段）同类但规则牵涉 trait 方法与跨模块 `impl`，P-26 没有并入
- **复现**：P-26 复现件 `probes/app`
- **修法 / 关闭条件**：另开提案（P-26 §9 第 6 项）；P-26 拍板时一并决定排期
- **状态轨迹**：
  - 待处理（2026-11-12 P-26 附录 C `#6` 确认拆出另案，不并入 P-26 落地切片）

### D78

> **`jrt` 的外部函数桩返回 `undefined`**

- **来源**：S2.1c T5 实施方登记（代码里标 `TEMP(D78)`），本线同意（[报告](../tests/2026-11-11_s2_1c_t4_t5_acceptance.md) §2.2）
- **归属**：编译器（`gen` / `jrt`）
- **运行违例**：否（外部成员本来就不可执行；这是差分口径）
- **现象**：`D62` 修好后，无包模式下的程序能跑到 `jrt`，在外部函数桩的结果上取成员、下标、调方法会被判 `illtyped`，差分记成类型缺陷。T5 的临时措施：`gen` 记下桩结果的临时名（`externTmps`），在字段访问、可选链、下标、方法接收者四处遇到就发 `Unrunnable`
- **复现**：撤掉 `externResult` 的记录，`fuzz` 报类型缺陷 6
- **修法 / 关闭条件**：`rt.extern` 返回外部不透明哨兵，`jrt` 消费时抛 `Unrunnable`，随阶段 4 外部成员实现一并做；做到后删 `externTmps`
- **状态轨迹**：
  - 待处理（临时措施在用）

### D79

> **`gen` 不支持结构体记录模式**

- **来源**：S2.1c T4 实施方请登记（任务日志“发现的新缺口”）
- **归属**：编译器（`gen`）
- **运行违例**：否（不可执行，记未验证）
- **现象**：合法的 `match r { R { tag: x } -> ... }` 检查器接受，`run` 报 `unrunnable`（“变体 R 没有字段 tag”）。`gen` 只生成变体记录模式。`E0319-P4` 因此带 `exec: skip`
- **复现**：`E0319-P4` 去掉 `exec: skip`
- **修法 / 关闭条件**：`gen` 补结构体记录模式；补上后去掉 `E0319-P4` 的标注
- **状态轨迹**：
  - 待处理
  - 2026-12-07（`T-20261207-c99-2b-domains-modules`、`41bf339e`）→ **已修，待独立验收**：`gen.ts` 新增 `resolveStructRecordPatName` 并统一 `patNames`/`pat` 结构体优先判定（杜绝同名枚举变体抢占），`jrt.ts` `case "record"` 补缺失字段 `TypeConfusion` 断言（FC-11），`E0319-P4.jn` 移除 `exec: skip` 后 `jrt` 与 C99 双侧通过（`domains_modules_tests.ts` D10 + M5 撤回变异锁死）。
  - → **已验收（根本，报告 2026-12-07_c99_2b_domains_modules_acceptance_rework4.md）**

### D95

> **`shared(atomic)` 的载荷不限标量**

- **来源**：`formal` 线 `F1` 对账（`formal` 分支 `formal/docs/log/tasks/T-20261112-formal-f1-fix2.md` §5.2 的 `D-4`），验收线在 `S2.2`（`b156fe2e`）复核
- **归属**：规范（诊断码待定）+ 编译器，阶段 3（`next/02`）
- **运行违例**：否（`shared` 默认被 `E0109` 门禁，今天写不出来）
- **现象**：`next/00` §1.7.1 第 2 条附加约束与 `next/02` §5.1 第 7″ 行规定内层限原子可用标量。编译器没有这项检查：`predicates.ts` 第 500、541 行对 `atomic` 模式不看载荷直接判 `Send`、`Sync` 为是，`compiler/src` 里检索不到别处的限制。`--allow-vnext` 下 `fn f(x: shared(atomic) P)`（`P` 为两字段结构）与 `shared(atomic) String` 都零诊断。规范也没写违反时报哪个码
- **复现**：`node src/jenny.ts check --allow-vnext`：`struct P { a: i64, b: i64 }` 加 `fn f(x: shared(atomic) P) -> i64 { return 0 }`，零诊断；不带开关报 `E0109`
- **修法 / 关闭条件**：规范写明诊断码；组合矩阵检查拒绝非标量载荷；补正反例
- **状态轨迹**：
  - 开放（潜伏，放开 `shared` 门禁之前须关闭；**并入了 `D87`**）。2026-11-12 验收线补测：`shared(atomic)` 的载荷是 `String`、`str`，以及 `Atomic<String>`，`--allow-vnext` 下同样零诊断（[报告](../tests/2026-11-12_s2_2_1_acceptance.md) §8）

### D123

> **构造表达式的几种拼写在解析层以 `E0105` 拒绝，规范要求语义层的 `E0314` / `E0315`**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 第 3、4 项；起点 `1bd9343d`）
- **归属**：编译器（`rd_parser` 的构造表达式试探解析）；`void` / `never` 是关键字，不是 `TypePath`，这两种要先裁定：改规范（写明解析层 `E0105`）还是让解析器接住
- **运行违例**：否
- **现象**：`String { 1 }`、`B { 1 }`（结构体位置初始化）、`i64 { x: 1 }`、`[3]i64 { x: 1 }`、`void { t }`、`never { t }` 报 `E0105`（“期望表达式”）；同类的 `String { t }`（标识符）、`str { x: 1 }`、`i64 { 1, 2 }`、`i64 { fill: 1 }`、`[3]i64 { 1, 2 }` 已按规范报 `E0315` / `E0314`。都是拒绝，只是码不同；附录 A 的 `ConstructHead = TypePath`、`InitList` 允许前几种写法通过文法
- **复现**：`2026-11-15_spec_pending_markers_census_probes/a3_s_lit`、`a3_st_lit`、`a3_i_field`、`a4_arr_field`、`a3_void2`、`a3_never`（`results.txt`）
- **修法 / 关闭条件**：按裁定统一；每种拼写补一条语料
- **状态轨迹**：
  - 开放（**用户 2026-11-16 按建议裁定 `void` / `never` 取 A：解析器专门识别 `void {` / `never {`，报 `E0315`，不改文法**；其余拼写改成语义层报 `E0314` / `E0315`；随构造 / 字面量小单，待排期）

### D126

> **构造器组合矩阵（next/00 §1.7.1）与编译器有出入**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 第 7 项）
- **归属**：① 规范（**用户 2026-11-17 按建议裁定 A：改矩阵为 `E0203`**，与 `str`/`[]T` 视图列一致，不改编译器）；② 随 vNext 各卷回归（next/02–04、06）
- **运行违例**：否
- **现象**：① 现行的 `handle` / `handle(own)` / `borrow` / `borrow(mut)` 行，内层为 `dyn P`、`fn` 时报 `E0203`，矩阵写 `E0304`（都是拒绝，码不同）；② `--allow-vnext` 下 vNext 各行大多不检查：`gc` × `str`（矩阵 `E0203`）、`gc(weak)` × `dyn` / `fn`、`raw` × `str` / `dyn`、`arena` × `dyn` / `fn`、`arena(mut)` × `Vec` / `str`（`E0323`）/ `dyn` / `fn`、`shared` × `str`（`E0704`）/ `dyn` / `fn` 全部零诊断。`heap` 行、各行的 `heap T` / `T?` 内层两列与矩阵一致
- **复现**：`2026-11-15_spec_pending_markers_census_probes/matrix.sh`、`matrix_result.txt`
- **修法 / 关闭条件**：① 改 `next/00 §1.7.1` 矩阵对应格为 `E0203` 并补语料；② 各卷回归时该行逐格进语料
- **状态轨迹**：
  - 开放（① 已裁定改矩阵为 `E0203`，待排期；② 随 vNext）
  - → 2026-11-23 `T-20261123-s2-3-1a-arena-gate-typing` 推进：`arena` / `arena(mut)` 行（`arena dyn`/`arena fn` → `E0304`、`arena(mut) str` → `E0323`、`arena Vec` → `E0327`）已落地并自检通过，待独立验收；其余 `gc`/`shared`/`raw` 行与 ① 继续开放
  - → **已验收（根本，报告 2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md；仅 `arena` / `arena(mut)` 行，其余继续开放）**
  - → ① 已回填规范与语料，待独立验收（`T-20261128-next00-matrix-sync`；② 仍开放）
  - → ① **已验收（根本，报告 2026-11-28_next00_matrix_sync_acceptance_rework.md）**；② 仍开放
  - → 2026-11-28 `T-20261128-s2-4-1-gc-gate-static` 推进：② 中 `gc(weak) dyn` / `gc(weak) fn` 两格已按 `E0304` 落地并从 `formal_diff.gaps.json` 删去对应 `compiler_lags`（`mat.gcWeak.dyn`、`mat.gcWeak.fn`），补 `E0304-N12`/`N13`，自检通过待独立验收；其余 `shared`/`raw` 行与 ① 继续开放
  - → ② 中 `gc(weak) dyn` / `gc(weak) fn` 两格 **已验收（根本，报告 2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md）**；② 其余（`shared` / `raw` 等 vNext 行）仍开放

### D129

> **`E0313` 的浮点溢出 / 下溢不报**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 `E0313` 行）
- **归属**：编译器（字面量定型处，`decl_check`）
- **运行违例**：否（漏报）
- **现象**：core/01 §1.1 第 4 条要求“舍入后溢出为无穷或非零字面量下溢为零报 `E0313`”；`val a: f32 = 1e39`、`1e-50`、`3.5e38`，`val a: f64 = 1e400`、`1e-400` 都零诊断。整数越界、整数字面量定为浮点时不能精确表示（`f32 = 16777217`）、浮点字面量进整数上下文三种已报
- **复现**：`2026-11-15_spec_pending_markers_census_probes/f3`、`f4`、`f8`、`f9`、`f10`
- **修法 / 关闭条件**：四种溢出 / 下溢写法报 `E0313`；语料
- **状态轨迹**：
  - 开放（待排期；建议并入构造 / 字面量小单）

### D130

> **`W0202` 差分没有驱动**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 `W0202` 行）
- **归属**：构建驱动（增量构建入口，目前没有排期）
- **运行违例**：否
- **现象**：`verify/flow_summary.ts` 的 `diffSummaries` 实现了相邻构建 `FlowImpl` 边集扩大的比较，有单测（`tests/sema/flow_summary_tests.ts` T3），但除单测外没有调用方，命令行没有读上一次构建摘要的入口；语料 `W0202-N1` 是 `gap`
- **复现**：`grep -rn diffSummaries compiler/src compiler/tools`（只有定义处）
- **修法 / 关闭条件**：有读取上次 `.jnsum` 的入口并能报 `W0202`；语料升 `run`
- **状态轨迹**：
  - 开放（待排期；不挡其他项）

### D131

> **`E0222` 不报**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 `E0222` 行）
- **归属**：编译器；随 `async fn` / 并发卷回归（next/02）
- **运行违例**：否
- **现象**：`async fn drop(own self) -> void ! AnyError` 与钩子体内 `.await` 在 `--allow-vnext` 下零诊断（MVP 下被 `E0109` 门禁挡住）；语料 `E0222-N1` / `P1` 是 `gap`。`D115` 的判定仍把 `async` 的 `drop` 认作钩子（避免盖住 `E0222`）
- **复现**：`2026-11-15_spec_pending_markers_census_probes/a2_async`、`a2_await_in_hook`（`--allow-vnext`）
- **修法 / 关闭条件**：两种写法报 `E0222`；语料升 `run`
- **状态轨迹**：
  - 开放（随 vNext）

### D132

> **`E0224` 未实现**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 `E0224` 行）
- **归属**：编译器；随 S3 并发库（`std.fiber`）回归
- **运行违例**：否
- **现象**：语料 `E0224-N1` 是 `known`：用例要 `import std.fiber`，导入处先报 `E0347`（`std.fiber` 未提供），规则本身未实现
- **复现**：语料 `E0224-N1`
- **修法 / 关闭条件**：`std.fiber` 可导入后规则落地，语料升 `run`
- **状态轨迹**：
  - 开放（随 vNext）

### D138

> **结构体字段模式的 `is` 测试 `jrt` 不可执行**

- **来源**：检查器小单验收（[验收报告](../tests/2026-11-16_checker_small_acceptance.md) §4）
- **归属**：编译器（`gen.ts` 的 `is` 模式），未排
- **运行违例**：否（失败关闭）
- **现象**：`r is R { a }` 检查通过，`run` 报 `unrunnable`（生成器按枚举变体处理，“变体 R 没有字段 a”）；`match r { R { a } -> a }` 可执行。`E0319-P7` 因此带 `exec: skip`
- **复现**：探针 `y08`
- **修法 / 关闭条件**：`is` 的结构体字段模式按记录解构生成；删 `E0319-P7` 的 `skip`
- **状态轨迹**：
  - 开放（待排期）
  - 2026-12-07（`T-20261207-c99-2b-domains-modules`、`41bf339e`）→ **已修，待独立验收**：`gen.ts` 统一 `is` / `match` 结构体字段记录模式生成路径并结构体优先（`resolveStructRecordPatName`），`E0319-P7.jn` 移除 `exec: skip` 改为 `exec: driver` 放行 `good()` 执行，在 `jrt` 与 C99 双侧通过（`E0319` 31/31 + `domains_modules_tests.ts` D10）。
  - → **已验收（根本，报告 2026-12-07_c99_2b_domains_modules_acceptance_rework4.md）**

### D143

> **评估 `Hash` 改为 `u32`（待办）**

- **来源**：用户 2026-11-16 提出（Batch 2 验收后讨论）
- **归属**：规范（走提案），排在 C99 后端与标准库哈希表开工之前
- **运行违例**：否
- **现象**：现行 `pub fn hash(self) -> u64`（next/01 §1.2、next/10），各平台都是 64 位。用户的判断：算哈希大多是为了进哈希表，正确性靠 `==`，桶下标用不满 64 位；最常用作键的字符串只缓存 32 位 FNV-1a（core/01 §3.1、§3.2，高 32 位恒为 0），64 位的价值不大。改成 `u32` 的好处：32 位目标更快、表项缓存哈希每项省 4 字节、与字符串头的 32 位缓存统一。要处理的点：结构体 / 元组 / 枚举的合成改用质量够的 32 位混合函数；真要 64 位以上的场景（拿哈希当指纹、不再比 `==`）由标准库另给指纹函数；HashDoS 靠随机种子，与位宽无关；`T?` 的 `null` 哈希 `0xffffffff`（`D142`）照用
- **复现**：——
- **修法 / 关闭条件**：写提案评估签名、合成算法与受影响的规范 / 内建登记 / 蓝图 / 语料，由用户拍板；在此之前不改现行规范
- **状态轨迹**：
  - 开放（待办）
  - → **已起草提案 P-40（2026-12-06，[`u32_hash_contract_proposal.md`](../design/specs/proposal/u32_hash_contract_proposal.md)），待独立评审与用户拍板**
  - → **P-40 v1.1 已拍板（用户 2026-12-07：`A.1 = 1a`，`P40-Q1`～`Q3` 全 A；`claude-acceptance` 定点复核见提案附录 C），待单一落地切片同批切流后关闭**
  - → **已修，待验收线关闭（2026-12-07 实施单 [`T-20261207-p40-u32-hash`](../handoff/T-20261207-p40-u32-hash.md) 单一切片同批落地 `P-40 v1.1`，自检通过待独立验收）**
  - → **已验收（根本，报告 2026-12-07_p40_u32_hash_acceptance.md）**

### D146

> **`jrt` 对元组载体里的 `borrow(mut) T` 位不报类型混淆**

- **来源**：`S2.2-4` 第 4 项反例运行级验证（[任务日志](../log/tasks/T-20261116-s2-2-4-matrix-fuzz-corpus.md) §5）
- **归属**：`jrt` / `gen.ts` 的 `coerce`（元组分量不下钻到 guard 位）
- **运行违例**：否（`jrt` 独立捕获缺口；检查器已报 `E0326`）
- **现象**：`E0326`（围栏只产生读借用）的反例，裸位 `val g: borrow(mut) T = v[i]` 与结构体字段位 `Hold { slot: v[i] }` 绕过检查器都得 `illtyped`（`NV-9`），元组位 `val t: (i64, borrow(mut) T) = (1, v[0])` 却跑通无后果（探针 `p05` 与 `p05b` / `p05c` 对照）
- **复现**：`2026-11-17_s2_2_4_neg_probes/p05*.jn`；`E0326-N3` 在 `ref_exec --neg` 里归“别的故障”（驱动合成的下标越界先于它）
- **修法 / 关闭条件**：`coerce` 对元组 / 数组 / 枚举载体逐分量检查 guard 位；补 `exec_tests` 一格；归验收线判断，不在本单改 `jrt` 语义
- **状态轨迹**：
  - 开放

### D147

> **`gen.ts` / `jrt` 不支持的构造让 6 个反例无法运行级验证**

- **来源**：`S2.2-4` 第 4 项反例运行级验证（[任务日志](../log/tasks/T-20261116-s2-2-4-matrix-fuzz-corpus.md) §5）
- **归属**：参考执行覆盖面，`S2.3` 起随解构 / 闭包捕获实现一并处理
- **运行违例**：否（能力缺口；这些单元都已被检查器按期望码拒绝）
- **现象**：`val` 解构模式（`val Hold { own slot } = …`：`E0202-N52`、`E0227-N22`、`E0227-N23`）与栈闭包的 `own` 捕获（`fn[own g]() …`：`E0202-N58`、`E0202-N63`、`E0227-N38`）在 `drive` 里报 `unrunnable`，反例的后果无从记录；这两种构造在合法程序里同样跑不了
- **复现**：`ref_exec --neg` 的“不可执行”一类
- **修法 / 关闭条件**：在 `gen.ts` 补 `val` 解构与 `own` 捕获；补后 6 个反例应改得到 `RUNTIME_BORROW_VIOLATION` / `FENCE_ESCAPE` / 轻微事件之一，结论回填 [`T-20261116-s2-2-4-matrix-fuzz-corpus`](../log/tasks/T-20261116-s2-2-4-matrix-fuzz-corpus.md) §5
- **状态轨迹**：
  - 开放
  - → `val` 解构部分已排单（2026-11-26，随 P-29 第一步：批次 `B-20261126-wave1-tail` 第 2 单 `T-20261126-p29-tuple-step1`）；栈闭包 `own` 捕获仍待排期
  - → `val` 解构部分**已修，待独立验收**（2026-11-26 `T-20261126-p29-tuple-step1`，根本解决：`gen.ts` / `jrt.ts` 补齐结构体 `record` 与元组 `tuple` 模式、`val` 解构与 `consumeMatchHost`；`ref_exec --neg` 复测 `E0202-N52` 得 `RUNTIME_BORROW_VIOLATION`、`E0227-N22` / `N23` 得 `FENCE_ESCAPE`，结论已追加回填 `T-20261116-s2-2-4-matrix-fuzz-corpus.md` §5；栈闭包 `own` 捕获仍开放）
  - → `val` 解构部分**已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**；栈闭包 `own` 捕获仍开放

### D154

> **`fuzz` 的“取 guard（get / get_mut）”算子规则码占比低**

- **来源**：[`T-20261117-s2-2-exit-fixes`](../log/tasks/T-20261117-s2-2-exit-fixes.md) §4（`fuzz` 逐句柄算子拒绝码分布）
- **归属**：`tools/fuzz.ts` 取 guard 算子
- **运行违例**：否
- **现象**：修后两个种子上，拒绝里含本算子规则码（`E0201` / `E0202` / `E0203` / `E0227` / `E0335`）的只有 40% / 29%（`get`）与 22% / 38%（`get_mut`），拒绝多为 `E0345` / `E0339` / `E0106`（`borrow T` 标注与句柄内层类型不符、对非句柄绑定调 `get`、写 guard 绑定为 `val`）。同 `D151` 一类，不在 `D151` 列出的四个算子里，本单没改
- **复现**：`fuzz --n 5000 --seed 20263117 / 20263209` 输出的逐句柄算子拒绝码分布
- **修法 / 关闭条件**：取 guard 前核对句柄内层类型与可变性（`get_mut` 取 `var` 绑定、只对句柄绑定调用）
- **状态轨迹**：
  - 开放（Minor）

### D161

> **`i128` / `u128` / `f16` 没有门禁**

- **来源**：规范特性清点（[清点报告](../tests/2026-11-17_spec_feature_inventory.md) §5）
- **归属**：门禁（`syntax/types`）
- **运行违例**：否
- **现象**：`fn h(a: u128, b: i128) -> i64`、`fn g(a: f16) -> i64` 零诊断通过；`val x: i128 = 1` 报 `E0345`（“int 字面量不能进入 i128 位置”），文案误导。core/01 §1“MVP 边界”与 §5 写“移出 MVP”，next/00 附录 A `ScalarType` 注 deferred。门禁规则表无 `ScalarType` 规则（它是“部分 deferred”的 mvp 产生式，`validateGateRules` 只校验 vnext 产生式）
- **复现**：清点时的临时探针（`fn h(a: u128, b: i128)`、`val x: i128 = 1`）
- **修法 / 关闭条件**：**用户 2026-11-17 按建议裁定：** 三个类型名按 deferred 报 `E0109`；“部分 deferred”产生式的每个 deferred 分支都要求有门禁规则（扩展 `validateGateRules`）；语料各一条
- **状态轨迹**：
  - 开放（Minor，已裁定，与 `D162` 合成小单）

### D162

> **next/00 的 deferred 状态陈述过时**

- **来源**：规范特性清点（[清点报告](../tests/2026-11-17_spec_feature_inventory.md) §4 第 2 条）
- **归属**：规范（文字修订）
- **运行违例**：否
- **现象**：附录 A 注释 `RefCtor`（handle / borrow 仍写 deferred，`S2.2-1` 已放开）、`BaseType`（dyn / heap dyn / heap fn 仍写 deferred，`S1.3` 已放开）、`NewHead`（handle 仍写 deferred）；关键字一节把 `dyn` 列为 deferred 关键字；§6 闭包表把 `heap fn` / `[own]` 捕获标 deferred。`GRAMMAR_CHECKLIST` 的“部分 deferred”说明照抄这些注释
- **复现**：`grep -n deferred next/00`
- **修法 / 关闭条件**：**用户 2026-11-17 按建议裁定：** 按门禁规则表的实际状态改写；`grammar-sync` 并跑四个 `*-check`
- **状态轨迹**：
  - 开放（Minor，已裁定，与 `D161` 合成小单）

### D166

> **`@spin` 只有解析，没有语义，也没有门禁**

- **来源**：用户问 `@spin` 实现状况时验收线实测（2026-11-17）
- **归属**：门禁 + 规范文字
- **运行违例**：否
- **现象**：`SpinDecl` / `SpinExpr` 能解析，但门禁规则表里没有它们，不报 `E0109`。检查器把 `@spin if` 当普通运行期分支建所有权 CFG，定型返回空 → `E0348`；`@spin fn` 的名字不进作用域，调用报 `E0347`；`jrt` 对 `SpinExpr` 记“不支持的构造”（unrunnable）。现在是靠无关的码失败关闭，文案误导。另外 next/00 §3.6 写“语义见……元编程卷”，元编程卷不存在：v2.0 的 `06_spin_metaprogramming.md` 只在只读归档里；P-07 §2.1、§2.2 的设计“留到阶段 3 之后”，P-16 退回
- **复现**：`@spin fn twice(x: i64) -> i64 { return x * 2 }` 后调用 `twice(3)` 报 `E0347`；`val v: i64 = @spin if true { 1 } else { 2 }` 报 `E0348`
- **修法 / 关闭条件**：语义落地前按 deferred 报 `E0109`（`SpinDecl`、`SpinExpr` 进门禁规则表，tier 与附录 A 注释同步）；next/00 §3.6 的“元编程卷”改为指向 P-07 §2 并注明 deferred；可并入 `D161` / `D162` 小单
- **状态轨迹**：
  - 开放（Minor）。注：首次登记时（`71bcf995`）编号写成 `D164`，与 `claude-code` 同日在 `745fef33` 登记的 `D164` / `D165`（P-29 探针）撞号，改为 `D166`

### D190

> **用户算符调用没有 `implId` 注解，检查器之外三处各自选提供者**

- **来源**：设计卡 `R2` 取 A 的下游跟踪（2026-11-18，`claude-code`，[`T-20261118-user-op-call-impl`](../log/tasks/T-20261118-user-op-call-impl.md) 第 2 段；[设计卡](../plan/archive/user_op_call_unification_design.md) §3.10）
- **归属**：编译器（后端、所有权检查）
- **运行违例**：否（未观察到 wrong-code）
- **现象**：方法调用由检查器写 `noteCall`（`implId`），后端按注解定位发射体；算符调用没有这条注解，所有权检查（`borrow_cfg/types.ts` `selectOperator`）、后端（`gen.ts` `rt.defineOperator`）、`jrt`（按接收者值 `selectDef`）各自选。目前没有观察到选错（`c1`～`c3` 运行期选对；`D188` 修复后同一 `(算符, 元数)` 在可合一目标上至多一个提供者）。两处口径差异：(a) `autoDeref`（`borrow_cfg/types.ts:30`～`:36`）会剥可空与 `borrow`，检查器的算符站点只剥 `heap`（P-28 规定的分歧，被检查器拒绝的程序不进下游）；(c) `effect_inferencer` 按 `拥有者.算符` 取并集（过近似，偏保守）。附录 A.5 的 (b)（trait 默认体算符）已随 `R6` 消除
- **复现**：[`c1_two_impls_op.jn`](../tests/2026-11-18_user_op_call_design_probes/c1_two_impls_op.jn) 等
- **修法 / 关闭条件**：给算符节点写 `implId` 注解，后端与所有权检查改读注解（设计卡 `R2` 的 B 方案，要改 AST）；在出现选错或需要统一发射时排期
- **状态轨迹**：
  - 开放（Minor，跟踪项，未派单）

### D218

> **类型实参位的关联常量被拒时诊断不准**

- **来源**：`T-20261119-d217-assoc-const-arg` 返工验收留出探针（2026-11-19，[报告](../tests/2026-11-19_d217_acceptance.md) §5）
- **归属**：编译器（`resolve/resolver.ts` 的 `resolveTypeArgAsConstExpr`）
- **运行违例**：否（诊断质量）
- **现象**：依赖模块里非 `pub` 的关联常量（`Gn<Lim.H>`）和泛型 `impl` 上的关联常量（`Gn<W<i64>.C>`）都报 `E0347`“既不是类型也不是已知的关联常量”。前者的原因是不可见，后者是暂不支持，提示会让人以为名字写错了。拒绝本身正确
- **复现**：[`2026-11-19_typeset_const_acceptance_probes/`](../tests/2026-11-19_typeset_const_acceptance_probes/) `s25_dep_private_assoc`、`s22_generic_impl_assoc`
- **修法 / 关闭条件**：不可见时报可见性诊断，或在 `E0347` 消息里写明“不可见”；泛型 `impl` 关联常量写明“暂不支持当常量实参”，规范没写的先登记请用户裁定
- **状态轨迹**：
  - 开放（Minor）

### D223

> **泛型 trait 的 `impl` 被误拒**

- **来源**：`P-32` 起草时实测、评审核实（2026-11-19，[探针](../tests/2026-11-19_p32_trait_alias_probes/) `c04_ctrl_generic_trait_inline`；起点就有）
- **归属**：编译器（`decl_rules.ts` `sigCompat`，涉及泛型 trait 的实例化、字典与 `jrt`）
- **运行违例**：否（误拒）
- **现象**：`trait Tag<U> { fn tag(self) -> U }` 加 `impl Tag<i64> for Item`，报 `E0511`“未满足 trait 方法 `tag`”。`sigCompat` 比较方法签名时没有代入 trait 级类型形参（`U := i64`）
- **复现**：`c04_ctrl_generic_trait_inline`、`r2_05_generic_trait_bound`、`r1_01_all_positions`（含 `impl Matcher<i64> for Exact`）
- **修法 / 关闭条件**：签名比较代入 trait 实参；泛型 trait 的全链路（约束、分派、执行）另行评估
- **状态轨迹**：
  - 开放（Minor，另案）
  - → 用户 2026-11-19 拍板 `P-32` #10a-A：另案，排期待定（2026-11-20 `P32-1` 实测确认 `r2_05` 与 `r1_01` 同受此项阻塞；`bound_alias.ts` 已保留泛型 trait 实参 `segArgs`，由 `T28` 单测锁定）

### D228

> **无 `.jni` 模块中公开声明引用更窄可见性类型 / trait 无一般性规范条文与诊断**

- **来源**：`P-32` `v2` 修订查证（2026-11-19，按附录 B M3；[探针](../tests/2026-11-19_p32_trait_alias_probes/) `c08_ctrl_pub_sig_priv_type`；起点就有）
- **归属**：规范（`surface/02`、`next/08`）与编译器
- **运行违例**：否（规范未定义；跨模块无法写出私有类型名）
- **现象**：单文件中 `pub struct PubWrap { pub inner: PrivS }`、`pub type PubAlias = PrivS`、`pub fn pub_take(x: PrivS) -> PrivS`、`pub fn pub_gen<T: PrivTr>(x: T)` 引用私有 `PrivS`/`PrivTr` 均零诊断（配对模块靠 `.jni` 天然隔离报 `E0347`）；`next/08` 中 `E0504` 仅覆盖跨模块导入，没有“公开签名泄漏私有类型”的通用诊断码
- **复现**：`c08_ctrl_pub_sig_priv_type`
- **修法 / 关闭条件**：待作为一般性语言议题统一评估：是否禁止无 `.jni` 模块的 `pub`/`pkg` 签名引用更窄可见性声明及对应诊断码（`P-32` #7 按 7B 不为约束别名单开特例）
- **状态轨迹**：
  - 开放（规范议题，待评估）

### D229

> **泛型调用的实参不满足约束时，同一次调用报 3 条 `E0515`**

- **来源**：`P32-1` 验收留出探针（2026-11-20，[报告](../tests/2026-11-20_p32_1_acceptance.md) §2 `q03b_inline_ctrl`；起点就有）
- **归属**：编译器（`decl_check` 泛型调用的实例化检查与逐实参检查）
- **运行违例**：否（诊断噪声）
- **现象**：`fn fa<T: Eq + Hash>(x: T, y: T)` 以只实现 `Eq` 的 `P` 调用，报“`fa` 的泛型实参 `P` 不满足”1 条，加“泛型调用 `fa` 的实参类型 `P` 不满足”每个实参各 1 条。拒绝本身正确，只是重复
- **复现**：[`2026-11-20_p32_1_acceptance_probes/`](../tests/2026-11-20_p32_1_acceptance_probes/) `q03b_inline_ctrl`、`q03`
- **修法 / 关闭条件**：同一调用、同一约束只报一次（保留点名实参的那条或合并）
- **状态轨迹**：
  - 开放（Minor）

### D230

> **模块限定写法的类型集候选在跨模块条件 `impl` 匹配里被误拒**

- **来源**：`D209` 验收留出探针（2026-11-22，[报告](../tests/2026-11-22_d209_v11_acceptance_rework.md) §5 `D3-P2`；对照较早导出副本证实起点就有）
- **归属**：编译器（`verify/decl_check/bounds.ts` `candHas` / `candNorm` 与条件 `impl` 候选集建键）
- **运行违例**：否（失败关闭的误拒）
- **现象**：模块 `case.a` 定义 `impl<X: A | B> Tr for Inner<X>` 与 `struct Outer<U: Tr>`，导入方写 `struct H<T: a.A | a.B> { o: a.Outer<a.Inner<T>> }` 或具体类型 `a.Inner<a.A>` 报 `E0515`，改成员导入写法 `T: A | B` / `Inner<A>` 则通过。原因：`candHas` / `candNorm` 与条件 `impl` 候选集建键按拼写而非决议后的符号身份比较
- **复现**：[`2026-11-22_d209_v11_probes.mjs`](../tests/2026-11-22_d209_v11_probes.mjs) `D3-P2` / `D3-P2c`
- **修法 / 关闭条件**：候选集建键与成员比较统一按决议后的类型符号身份，使模块限定写法与成员导入等价
- **状态轨迹**：
  - 开放（Minor）

### D234

> **切片的切片（`[][]T`）与容器内视图（`Vec<[]T>`）经路径中段写入元素的口径待规范确认**

- **来源**：`D233` 独立验收留出探针（2026-11-22，[报告](../tests/2026-11-22_d233_readonly_view_write_acceptance.md) §3 / §6 `H05`；用户 Q4 指示记录台账）
- **归属**：规范（core/02 §3.5）与 `ownership_checker.ts` `placeWriteError`
- **运行违例**：否（失败关闭，规范未明文）
- **现象**：`mut xss: [][]i64` 写 `xss[0][0] = 9` 与 `Vec<[]i64>` 写 `v[0][0] = 9` 当前按 `placeWriteError` 路径中段 `pureViewTy` 统一报 `E0106`（失败关闭），但 `S4(a)` 裁定清单只列结构体、元组、定长数组、可空值，core/02 §3.5 位置表未单列 `[][]T` 行
- **复现**：[`2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn`](../tests/2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn)
- **修法 / 关闭条件**：用户确认 `[][]T` / `Vec<[]T>` 维持按视图路径只读拒绝或放行；确认后补规范条款与对应语料
- **状态轨迹**：
  - 开放（Minor；规范口径待确认）

### D235

> **跨包两个同名模块（均叫 `lib`）经成员导入调用时 `FlowImpl` 摘要建键串号**

- **来源**：`D233` 独立验收留出探针（2026-11-22，[报告](../tests/2026-11-22_d233_readonly_view_write_acceptance.md) §3 / §6 `H20`；用户 Q4 指示记录台账；起点就有）
- **归属**：编译器（`ownership_checker.ts` `calleeKey` / `FlowImpl` 摘要表按模块身份建键）
- **运行违例**：否（诊断来源文案失真，方向仍保守拒绝）
- **现象**：`H20` 跨包存在两个 `lib` 模块时，`case.jn` 经成员导入调用 `id(xs)` 回流视图回退契约并把诊断文案里的只读来源写成 `static`（单包 `H21` 正常），拒绝方向仍正确但来源文案失真
- **复现**：[`2026-11-22_d233_acceptance_probes/h20_pkg/`](../tests/2026-11-22_d233_acceptance_probes/h20_pkg/case.jn)
- **修法 / 关闭条件**：`FlowImpl` 与函数签名表建键改按决议后的模块/声明身份（`DeclKey`），消除跨包同名模块串号
- **状态轨迹**：
  - 开放（Minor）

### D237

> **嵌套泛型别名代入视图时诊断码与规范不一致**

- **来源**：`T-20261122-p33-nonview-boxable` 独立验收提示 1（2026-11-22，[报告](../tests/2026-11-22_p33_nonview_boxable_acceptance.md) §6，留出探针 `h28`）
- **归属**：编译器（`decl_check` 别名展开：多层别名展开后再判定组合矩阵）
- **运行违例**：否（程序照样被拒，只是码不对）
- **现象**：`type HB<T> = heap T; type HB2<T> = HB<T>; struct S { b: HB2<str> }` 报 `E0203`；next/00 §1.7.1 第 3 条与 next/08 `E0305` 规定经无约束泛型别名代入视图在实例化点报 `E0305`。单层 `HB<str>` 正确报 `E0305`（`E0305-N15`）
- **复现**：[`2026-11-22_p33_nonview_boxable_acceptance_probes/`](../tests/2026-11-22_p33_nonview_boxable_acceptance_probes/) `h28`
- **修法 / 关闭条件**：多层别名与单层一致报 `E0305`；补语料
- **状态轨迹**：
  - 开放（Minor）

### D239

> **两处小的测试与结构债**

- **来源**：`T-20261122-p33-nonview-boxable` 独立验收提示 3、4（2026-11-22，[报告](../tests/2026-11-22_p33_nonview_boxable_acceptance.md) §6）
- **归属**：语料 `E0515-N44`；`decl_check/bounds.ts`、`ownership_checker.ts`
- **运行违例**：否
- **现象**：① `E0515-N44` 一个文件放了 8 个子场景，撤回 `param_unknown` 后语料仍全绿（`b8` 的回退被 `b1`～`b7` 盖住），只能靠 `E25` 谓词单测发现；② `bounds.ts` 的 Q2-A 分支与 `ownership_checker.ts` 原有代码手写 `Vec` / `SlotBuf` / `SlotPut` 名单，`context.ts` 已有同内容的 `GENERIC_NOMINAL_BUILTINS`
- **复现**：报告 §6 提示 3、4
- **修法 / 关闭条件**：① 把 `b8` 拆成独立语料；② 两处改为引用 `GENERIC_NOMINAL_BUILTINS`
- **状态轨迹**：
  - 开放（Minor）

### D240

> **入口里另写了一份导入路径候选规则**

- **来源**：`T-20261122-d72-d226-cleanup` 独立验收 §4（2026-11-22，[报告](../tests/2026-11-22_d72_d226_cleanup_acceptance.md) §4、§9.4 第 2 条）
- **归属**：编译器（`module/package.ts` 装载器与入口的 `matchBrokenImport`）
- **运行违例**：否（结构债）
- **现象**：`matchBrokenImport` 与装载器的导入解析是两份实现，导入解析规则一变就可能漂移
- **复现**：报告 §4
- **修法 / 关闭条件**：装载器解析导入边时直接把“落到哪个破损模块”记在边上，入口不再另写候选规则
- **状态轨迹**：
  - 开放（Minor，结构债）

### D241

> **语句开头的 `@spin if` / `@spin expr` 让 `jenny check` 抛内部异常**

- **来源**：`T-20261122-s2-3-0-arena-spec` 独立验收（2026-11-23，[报告](../tests/2026-11-23_s2_3_0_arena_spec_acceptance.md) §6；探针 [`h09_spin_not_hijacked.jn`](../tests/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn)）
- **归属**：编译器（门禁 / decl_check）
- **运行违例**：否（内部异常，退出码非 0，失败关闭）
- **现象**：函数体里以 `@spin if c { 1 } else { 2 }` 或 `@spin expr { 3 }` 开头的表达式语句，`check` 抛 `TyCoverageError`（覆盖不变式不成立，SpinExpr 及其子表达式没有类型），没有任何诊断码；写在 `val` 初值位则报 `E0348`（`D166` 已记）。在临时副本撤掉 S2.3-0 新增的 `"@"` 语句分支后照样抛，起点就有。属 `D166`“`@spin` 只有解析、没有门禁”的另一种表现
- **复现**：`fn g(cond: bool) -> i64 { @spin if cond { 1 } else { 2 }\n return 0 }`
- **修法 / 关闭条件**：随 `D166` 一并处理：`SpinDecl` / `SpinExpr` 进门禁报 `E0109` 后，语句位不再走到定型覆盖断言；补语句位探针
- **状态轨迹**：
  - 开放（Minor，关联 `D166`）
  - → 2026-11-25 `T-20261124-s2-3-1d-safe-direct-access` 第 0 步扫描在基线 `ee3f6252` 复现同一 `TyCoverageError`，与本单根因无关，继续开放

### D249

> **泛型 trait 的类型形参与调用方函数的类型形参同名时，方法返回值定型误报 `E0345`**

- **来源**：`T-20261123-d236-temp-arg-view-origin` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md) §4；[探针](../tests/2026-11-24_d236_acceptance_probes/run_probes.mjs) `H15a_trait_tp_same_name_T` / `H15b_trait_tp_renamed_U`、`H16a_dyn_gen_T_shadow_ok` / `H16b_dyn_gen_renamed_ok` 成对同构；基线 `ab00da31` 实测起点就有）
- **归属**：编译器（`verify/decl_check` 方法调用签名代入：trait 级类型形参与调用方类型形参未区分作用域）
- **运行违例**：否（误拒）
- **现象**：`trait Get<T> { fn get(self) -> T }` 配 `fn via_get<T: Get<str>>(t: T) -> str { return t.get() }` 报“返回值：`T` 不能进入 `str` 位置”；把 trait 形参改名为 `U`（`H15b`）零定型诊断。经 `dyn Get<i64>` 调用同样（`H16a` 误报、`H16b` 通过）。trait 级形参 `T := str` 的代入结果被调用方同名形参 `T` 遮蔽，属按名字字符串误判
- **复现**：探针 `H15a`/`H15b`、`H16a`/`H16b`
- **修法 / 关闭条件**：同构对结论一致：`H15a` 只报所有权码 `E0207, E0202`，`H16a` 零诊断
- **状态轨迹**：
  - 开放（Minor，误拒）

### D250

> **含 `typeid<T>()` 的泛型函数以显式类型实参实例化为视图类型时漏报 `E0340`**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h12_typeid_view_neg`、`h13b_shadow_generic_renamed`；merge-base `b51630c7` 基线副本实测起点就有，与 `D243` 不同根因）
- **归属**：编译器（`verify/decl_check/check.ts` 泛型调用两阶段 `typeid` 复查）
- **运行违例**：否（误收违反良构约束的程序；视图类型 `typeid` 无内存后果）
- **现象**：`fn tid<T>() -> u64 { return typeid<T>() }`，`tid<str>()`、`tid<[]i64>()` 零诊断；同一函数改为值实参推断 `fn tidv<T>(x: T)`、`tidv(s)`（`s: str`）正确报 `E0340`（`h12b` 对照）。next/01 §3.2 第 1 条要求“在每个实例化点校验具体实参满足 `¬IsView(T)`”。原因：`decl_check/check.ts` 调用分支的两阶段 `typeid` 复查（`fnTypeidParams`，:1054～:1086）只遍历形参类型为裸类型形参的值实参，不看调用表达式的显式 `typeArgs`
- **复现**：探针 `h12`（基线与待验提交同为 2 条 `E0340`，第 9、10 行漏报）、`h13b`
- **修法 / 关闭条件**：显式类型实参与推断类型实参走同一条实例化点复查（按类型形参名代换后统一判 `IsView`），`h12` 报 4 条 `E0340`、`h13b` 报 1 条；补显式实参 / 模块限定被调 / 方法级类型形参的正反例语料
- **状态轨迹**：
  - 开放（Minor，漏报；与本单根因独立，待排期）

### D251

> **`jrt` 字符字面量的 `\u{…}` 转义取值错误**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h03_char_literals_run` 的 `c3` / `c4`；基线副本实测起点就有，与品牌移除无关）
- **归属**：编译器（`backend/js/gen.ts` `unquote` 与 `char` / `string` 字面量生成）
- **运行违例**：否（参考执行取值错误，检查器侧正确）
- **现象**：`val z: char = '\u{5A}'` 后 `assert(z == 'Z')` 失败，`'\n' == '\u{A}'` 也失败（基线与待验提交相同）。原因：`backend/js/gen.ts` `unquote`（:308）用 `JSON.parse` 解码字面量，JSON 不认 `\u{…}`（以及 `\'`、`\0`），解析失败后退回原样切片，运行期得到的是 `\u{5A}` 这几个字符而不是码点；字符串字面量走同一函数，推测同样受影响（待实测）
- **复现**：探针 `h03`（`c3`、`c4` 两处 `assert` 失败）
- **修法 / 关闭条件**：按词法器 `scanEscape` 的转义全集（`\\ \" \' \n \t \r \0 \u{1..6 位}`）写一个专用解码函数，字符与字符串字面量共用；补 `run` 模式正例逐个转义断言码点
- **状态轨迹**：
  - 开放（Minor，参考执行取值错误；与本单无关，待排期）

### D252

> **`.jni` 蓝图 `jenny_test` 段里对用户 `struct` 求 `typeid` 与 `.jn` 实现里求得的值不一致**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h34_paired_typeid_plain`、`h31_paired_ok`；基线副本实测起点就有，与 Arena 无关）
- **归属**：编译器（`sema/type_id.ts` `canonicalTypeParts` 在蓝图测试段的 `PkgModKey` 来源，或 `jrt` 测试段装载）
- **运行违例**：否（取值不一致；可能使蓝图测试里的 `typeid` / `dyn_type_id()` 比较结论错误）
- **现象**：配对包 `case`，`.jn` 里 `pub fn node_id() -> u64 { return typeid<Node>() }`，`.jni` 测试段 `assert(node_id() == typeid<Node>())` 失败；内建类型 `typeid<i64>()` 两边一致（同一探针对照通过）；跨包 `typeid<acme.Doc>()` 与包内求值一致（`h11` 通过）。next/01 §3.2 第 2 条规定同一名义类型只有一个 `(PkgModKey, CanonicalTypeKey)`，推测蓝图测试段取到的 `PkgModKey` 与实现段不同（待定位）
- **复现**：探针 `h34`（`user struct typeid matches impl` 失败，`builtin typeid matches impl` 通过）
- **修法 / 关闭条件**：蓝图测试段与实现段对同一名义类型给出同一 `type_id`；补配对正例（用户 `struct` / `enum` / 泛型实例）
- **状态轨迹**：
  - 开放（Minor，取值不一致；与本单无关，待排期）

### D259

> **借用层里泛型类型字段上的关联类型投影没有记录所属 trait，宿主或形参同时满足两个都声明同名关联类型的 trait 时被判为歧义，复制误报 `E0211`**

- **来源**：`T-20261125-assoc-proj-category` 返工复核留出探针（2026-11-25，`claude-acceptance`，[报告](../tests/2026-11-25_assoc_proj_category_acceptance_rework.md) §4；[探针](../tests/2026-11-25_assoc_proj_category_probes/) `r07_two_traits_host_tc_ok.jn`、`r07d_dup_two_traits_bound_A_B.jn`；merge-base `858c2d49` 基线两格都是零诊断，那是靠投影落到默认 `trivial` 的不健全路径碰巧放行；用户 Q2 选 A 定登记留后续单）
- **归属**：编译器（`verify/borrow_cfg/build.ts` 字段类型的投影编码；`verify/borrow_cfg/types.ts` `subst` / `resolveConcreteCoreAssoc` / `resolveCoreAssocBounds` 的 `firstTrait` 消歧）
- **运行违例**：否（失败关闭的误拒；同形态 `B.Item = String` 的 `r06` 正确报 `E0201`）
- **现象**：`trait A { type Item; … }`、`trait B { type Item; … }`、`enum E<T: B> { P(T.Item), N }`。宿主 `C` 同时 `impl A for C { type Item = String }` 和 `impl B for C { type Item = i64 }` 时，`val f: E<C> = e` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`（`r07`）；泛型 `fn dup<U: A + B>(own e: E<U>)` 在 `B.Item: TrivialCopy` 时复制 `E<U>` 同样报 `E0211`（`r07d`）。next/01 §1.1 第 3 条按 `T` 的约束 trait（此处为 `B`）的唯一 `impl` 归一，两例都应接受。根因：`verify/borrow_cfg/build.ts` 生成结构体 / 枚举字段投影编码 `<assoc:T.Item>` 时没带声明处所属 trait（`projTrait` 只在 `decl_check/type_utils.ts` 调用点代换时补）；`borrow_cfg/types.ts#subst` 代换根以后，`resolveConcreteCoreAssoc`（具体根）/ `resolveCoreAssocBounds`（抽象根）在宿主或形参的全部 trait 里查到 2 个 `Item`，按设计失败关闭为 `unique`
- **复现**：本条来源栏两格探针；对照 `r06_two_traits_host.jn`（反例，须保持 `E0201`）、`r07b_struct_single_trait_ctrl.jn`、`r07c_generic_fn_two_traits.jn`（零诊断）
- **修法 / 关闭条件**：借用层字段投影在声明处按所属类型的形参约束确定 trait 并写进投影编码（与 `decl_check` 调用点代换的 `projTrait` 同口径），代换后沿用；`r07` / `r07d` 落成正例语料，`r06` 保持反例，`E0211-N61`、`E0515-N58` / `N59` 等歧义失败关闭语料结论不变
- **状态轨迹**：
  - 开放（Minor，误拒；`T-20261125-assoc-proj-category` 引入的保守精度缺口，用户 2026-11-25 Q2 选 A 定登记留后续单，待排期）

### D269

> **`.jn` 中未声明用户 `assert` 时仍暂放行裸 `assert(c)` 作历史驱动测试内建**

- **来源**：`T-20261126-d267-d268-closure-prop-assert` 实施期范围盘点与用户决策 Q1 选 A（2026-11-26）
- **归属**：测试迁移 + `resolve/resolver.ts` + `core/builtin_assert.ts`
- **运行违例**：否（仅涉及 `.jn` 中未声明用户 `assert` 时是否收紧为 `E0347`；用户定义 `fn assert` 与测试区遮蔽已由 `D268` 彻底修复）
- **现象**：`surface/02 §2` 规定 `assert(c)` 仅是测试区内建、`.jn` 中没有这个名字，但仓库现有 267 个 `spec_corpus` `.jn`、5 个 `sema/fixtures` `.jn`、4 套 TS 套件（`builtins/run_tests.ts` 56 处、`mem_and_traits/run_tests.ts` 46 处、`runtime/exec_tests.ts` 55 处、`sema/pkg_identity_tests.ts` 39 处）及 `arena_elide_diff.ts`（2 处）均在普通 `.jn` 函数体内调用无声明的裸 `assert(c)`（含 `E0345-N52.jn` 自身）。因此 `D268` 按用户决策 Q1 选 A 暂按“非局部且 `declKey === undefined`”统一识别内建 `assert`，保留 `.jn` 未遮蔽时的驱动测试兼容
- **复现**：普通 `.jn` 中不声明 `fn assert` 直接写 `fn f() { assert(true) }`，`jenny check` 零诊断而非报 `E0347`
- **修法 / 关闭条件**：将上述 272 个 `.jn` 测试文件与 5 套 TS 测试/工具迁往 `.jni` `jenny_test`（或引入显式测试驱动模式开关）后，在 `resolver.ts` 与 `core/builtin_assert.ts` 将内建 `assert` 收紧为仅 `BlueprintTestBlock` / `BlueprintAssert` 内可用，并补 `.jn` 裸 `assert` 报 `E0347` 反例
- **状态轨迹**：
  - 开放（Minor，历史测试兼容债；用户 2026-11-26 决策 Q1 选 A 批准单列登记，待后续统一测试迁移时排期）

### D274

> **`jrt`（`backend/js/gen.ts`）未实现顶层 `static` / `@tls static` 代码生成，运行时报“未定义的名字”**

- **来源**：`T-20261125-d242-d245-decl-rules` 第 0 步核查（2026-11-26，`agy-code`；基线 `HEAD` `3f6feb03` 实测复现）；分支上原编号 `D269`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
- **归属**：编译器（`backend/js/gen.ts`：顶层 `StaticDecl` 发射与初始化）
- **运行违例**：否（失败关闭，报 `unrunnable`：“未定义的名字 `T_DOC`”）
- **现象**：`backend/js/gen.ts` 仅在 `:604` 将 `StaticDecl` 纳入声明名集合，缺少 `case "StaticDecl"` 的发射与初始化逻辑；访问 `@tls static T_DOC: Doc = ...` 的程序在 `jenny run --unchecked --fn main` 中直接报 `unrunnable`（未定义的名字 `T_DOC`）。因此 `D245` 正例语料暂时标注 `exec: skip`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-11-25_wave1b_repro/d245_tls_ro.jn --unchecked --fn main`
- **修法 / 关闭条件**：在 `gen.ts` / `jrt` 补齐顶层 `static` 与 `@tls static`（域局部初始化与域结束逆序析构）的代码生成与运行期支持；补齐后去掉相关正例语料的 `exec: skip`
- **状态轨迹**：
  - 开放（Minor，能力缺口；基线既有，不在 `T-20261125-d242-d245-decl-rules` 范围，随 `next/02` `static` 运行期支持排期）

### D275

> **`@tls static` 声明未检查 `TreeOnly` 载荷，存入含 `borrow T` 等非树禁止类型漏报 `E0335`**

- **来源**：`T-20261125-d242-d245-decl-rules` 第 0 步 B/C 正交扫描（2026-11-26，`agy-code`；基线 `HEAD` `3f6feb03` 实测确认）；分支上原编号 `D270`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
- **归属**：编译器（`verify/decl_check/decl_rules.ts` `StaticDecl` 声明检查）
- **运行违例**：否（当前 `borrow T` 构造初值仍受限于无字面构造，但类型声明处漏报 `E0335`；`D245` B 项去除 `@tls static` 误报的 `E0713` 后该缺口会显露）
- **现象**：`next/05 §5.3`、`core/00 A12` 与 `next/08` `E0335` 明文规定 `TreeOnly` 值（guard `borrow T`/`borrow(mut) T`、冷 `Fiber` 及含它们的类型）禁止进入 `@tls static` 等非树宿主，违者报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（`@safe` 不豁免）。现状 `decl_rules.ts:705` 的 `StaticDecl` 分支未调用 `treeOnlyType(dc.in.predIx, stTy)` 检查 `E0335`；此前仅因 `borrow T` 碰巧同时是 `DomainBound` 被误报的 `E0713` 掩盖
- **复现**：`struct S { x: i64 }; struct H { g: borrow S }; @tls static T: H = ...`（在移除 `@tls` 的 `E0713` 后不报 `E0335`）
- **修法 / 关闭条件**：在 `decl_rules.ts` `StaticDecl` 分支对 `@tls static`（及非树宿主 `shared` 载荷）经 `treeOnlyType` 唯一入口检查并报 `E0335`；补正反例语料
- **状态轨迹**：
  - 开放（Minor，漏报；与 `D245` B 项去除误报 `E0713` 属不同规则，暂登记待排期）

### D277

> **闭包 `own` 捕获带初值（`fn[own x = d]`）时，基线不把初值位置当作移交：拥有局部移交后再用、只读形参被移走都不报错；本单返工 3 已顺带改正，但非静态写法没有语料锁定**

- **来源**：`T-20261125-d242-d245-decl-rules` 复核验收（返工 3，2026-11-26，`claude-acceptance`；[报告](../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md) §5、§6；探针 [`s1_own_init_capture.jn`](../tests/2026-11-26_d242_d245_rework3_probes/s1_own_init_capture.jn)；撤回变异 M10c）；分支上原编号 `D273`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
- **归属**：编译器（`verify/ownership_checker.ts` 闭包捕获表：带初值的 `own` 捕获）+ 规范语料
- **运行违例**：基线潜在（UniqueMove 值被静默复制成两个所有者）；验收对象 `97499e90` 已不再接受
- **现象**：merge-base `dd856477` 上，`val d: Doc = …; val h = fn[own x = d]() -> i64 { … }; return h() + d.n` 零诊断（应 `E0201`）；`fn from_param(d: Doc) { val h = fn[own x = d]() … }` 零诊断（应 `E0211`）。返工 3（`42c456bc`）为支持 `fn[own x = pkga.T_DOC]`，把带初值的 `own` 捕获从 `checkExpr` 改为 `ownPlace`，上述两格在 `97499e90` 上分别报 `E0201`、`E0211`，临时值初值（`fn[own x = Doc { … }]`）零诊断。但现有语料只有静态写法 `E0211-N76` 锁定，撤回该改动（M10c）只有 `E0211-N76` 变红
- **规范**：core/02 §3.1 第 4 条（`own` 显式移交，非拥有绑定报 `E0211`）；core/02 §4.7“绑定存活……`own` 移交”区间；`fn[own …]` 捕获初值的移交语义在 core/02 §4.6 未单列，回填时一并写明
- **修法 / 关闭条件**：补非静态正反例语料（拥有局部移交后再用 `E0201`、只读形参 `E0211`、临时值初值零诊断），撤回 M10c 时须变红
- **状态轨迹**：
  - 开放（Minor，语料缺口；行为已随 `T-20261125-d242-d245-decl-rules` 返工 3 改正，待补语料锁定）
  - → 2026-11-26（`agy-design`，`T-20261126-pattern-head-spec-backfill`）：规范部分已回填（core/02 §4.6、next/08 `E0211`），语料仍待补
  - → 规范部分已验收（报告 2026-11-26_pattern_head_spec_backfill_acceptance.md）；非静态语料仍待补，条目保持开放

### D284

> **`impl` 内 `other: Self` 形参读字段推不出类型（`E0348`）**

- **来源**：2026-11-26 `claude-acceptance` 验收 `T-20261117-p26-field-visibility` 时留出探针 `H35` 顺带发现（[报告](../tests/2026-11-26_p26_field_visibility_acceptance.md) §4，[探针](../tests/2026-11-26_p26_field_visibility_probes/run_probes.mjs)）；`merge-base` `26794597` 基线副本实测同样存在，非本单引入，与字段可见性根因独立
- **归属**：`verify/decl_check` 成员访问定型（初步定位、未逐行确认：`member_access.ts` `checkFieldAccess` 遇 `tname === "Self"` 直接返回，字段读的定型路径疑未把形参类型 `Self` 展开为当前 `impl` 目标）
- **运行违例**：否（失败关闭，只误拒）
- **现象**：同一模块 `impl S { pub fn a(self, other: Self) -> i64 { return other.pub_v } }`、`val n: i64 = other.pub_v`、`return other.pub_v + 1` 均报 `E0348_TYPE_NOT_PROVABLE`（与字面量比较时另报 `E0312`）；把形参写成 `other: S` 或读 `self.pub_v` 均零诊断。P-26 本单只在该分支补了可见性判定（不可见时报 `E0519` 先于 `E0348`），定型缺口仍在
- **修法 / 关闭条件**：在成员访问定型入口把 `Self` 按当前 `impl` 目标展开（与 `self` 接收者同一路径），补 `other: Self` 读字段的正例与跨模块不可见反例
- **状态轨迹**：
  - 开放（能力缺口；2026-11-26 P-26 验收登记，基线既有，不阻塞本单）

### D292

> **模块限定常量 `a.K` 在 `jrt` 报 unrunnable“未定义的名字 a”（起点就有）**

- **来源**：`T-20261126-d287-d164-call-moved-tuple-cmp` 独立验收（`claude-acceptance`，[验收报告](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)；探针 [`d292_qualified_const_jrt/`](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/d292_qualified_const_jrt/case.jn)，首见于留出探针 H29 初版 `(a.K, 1) == (1, 1)`）
- **归属**：`backend/js/gen.ts` 名字解析（模块限定路径上的 `const` 未发射为对应模块的常量引用；未做代码级定位）
- **运行违例**：否（失败关闭，`unrunnable`）
- **现象**：`module case.a` 中 `pub const K: u8 = 1`，`import case.a` 后 `return a.K` 检查零诊断，`jenny run` 报“未定义的名字 a”；`import case.a.{K}` 后裸写 `K`、或调用 `a.kk()` 间接读取均正常
- **基线对照**：merge-base `538c63ca` 导出副本同样 unrunnable，与 `D164` 根因独立
- **修法 / 关闭条件**：`gen.ts` 对模块限定常量路径按决议符号发射常量引用；补模块限定常量 `jrt` 正例
- **状态轨迹**：
  - 开放（Minor；2026-11-26 `claude-acceptance` 验收登记，基线既有，与本单根因独立）

### D293

> **泛型类型实参位的具体关联投影（`Bx<Holder.Item>`）即使唯一绑定也误报 `E0347`**

- **来源**：`T-20261126-paired-sig-closeout` 验收留出探针（2026-11-26，`claude-acceptance`，[报告](../tests/2026-11-26_paired_sig_closeout_acceptance.md) §4 探针 `h24b`、`h24c`；merge-base 基线副本同样复现，与本单根因独立）
- **归属**：编译器（`resolve/resolver.ts` 类型实参解析，疑与 `resolveTypeArgAsConstExpr` 的“关联常量实参”分支有关，参见 `D218`）
- **运行违例**：否（误拒，失败关闭）
- **现象**：`Holder` 只有一个 `impl Gt for Holder { type Item = i64 }` 时，`pub fn k1(x: Bx<Holder.Item>) -> i64` 与 `pub fn k(x: Vec<Holder.Item>) -> i64` 在类型实参位报 `E0347`“`Holder.Item` 既不是类型也不是已知的关联常量”；同一投影写在非实参位（`x: Holder.Item?`、返回类型）可以归一通过，抽象投影 `Bx<T.Item>` 也通过。按 next/01 §1.1 第 3 条，唯一绑定的具体投影应归一为 `i64`
- **复现**：单文件 `case.jn`：`pub struct Holder { pub s: i64 }`、`pub struct Bx<T> { pub v: T }`、`trait Gt { type Item; fn a(self) -> Self.Item }`、`impl Gt for Holder { type Item = i64; fn a(self) -> i64 { return self.s } }`、`pub fn k1(x: Bx<Holder.Item>) -> i64 { return 1 }`，`node compiler/src/jenny.ts check case.jn`
- **修法 / 关闭条件**：类型实参位先按类型路径解析具体关联投影（经 `decl_index.resolveAssocChain` 唯一入口归一），解析不到类型时才尝试关联常量实参；补正例（唯一绑定接受并 `jrt` 跑通）与歧义宿主反例（按 `D266` 口径报 `E0345`）
- **状态轨迹**：
  - 开放（Minor，误拒；2026-11-26 `T-20261126-paired-sig-closeout` 验收范围外登记，待排期）

### D294

> **`jrt` 不支持模块限定的跨模块常量 `a.K`，报 `unrunnable`“未定义的名字 `a`”**

- **来源**：`T-20261126-paired-sig-closeout` 验收留出探针（2026-11-26，`claude-acceptance`，[报告](../tests/2026-11-26_paired_sig_closeout_acceptance.md) §4 探针 `h16`、`h16c`；merge-base 基线副本同样复现，与本单根因独立）
- **归属**：编译器（`backend/js` 参考执行代码生成）
- **运行违例**：否（失败关闭，`unrunnable`）
- **现象**：同包两模块，`case.a` 的 `.jni` 声明 `pub const K: i64 = 9` 与 `pub fn g() -> i64`；`case.jn` 写 `import case.a` 后，`pub fn f() -> i64 { return a.g() }` 可以 `run --fn f` 通过，`pub fn h() -> i64 { return a.K }` 却 `check` 零诊断、`run --fn h` 报 `unrunnable`“未定义的名字 `a`”。`D264` 落地后 `.jn` 不再重述常量，跨模块读常量只能走模块限定或成员导入，这一缺口更易碰到
- **复现**：`Tapestry.toml`（`name = "case"`）+ `a.jni`（上述两项）+ `a.jn`（实现 `g`）+ `case.jn`（上述 `f`、`h`），执行 `node compiler/src/jenny.ts run case.jn --fn h`
- **修法 / 关闭条件**：`jrt` 为模块限定的常量引用生成取值代码（与 `a.g()` 同路径）；补 `run` 正例断言取值
- **状态轨迹**：
  - 开放（能力缺口；2026-11-26 `T-20261126-paired-sig-closeout` 验收范围外登记，待排期）

### D300

> **元组分量上的闭包调用 `t.p0(...)` 被 `member_access.ts` 误报 `E0339`“没有方法 `p0`”**

- **来源**：`T-20261127-s2-4-prep-cleanup` 第 0 步正交扫描（2026-11-27，`agy-code`，基线 `70900f3d`；经 `ledger_seq.ts alloc` 领号，与 `D289`/`D291` 根因独立）
- **归属**：编译器（`verify/decl_check/member_access.ts:182-187` `checkMethodOrAssocCall` 的 `TypeTuple` 分支未查 `parseTupleFieldIndex` 分量是否为函数类型）
- **运行违例**：否（保守误拒）
- **现象**：`fn apply(t: (heap fn(i64) -> i64, i64)) -> i64 { return t.p0(t.p1) }` 中，`call_sig.ts:387` 经 `memberTyOf` 已支持元组分量函数签名，但 `member_access.ts:182-187` 对 `TypeTuple` 只查 `isTraitValueMethodAllowed`，直接报 `E0339: 类型 (heap fn(i64) -> i64, i64) 没有方法 p0`
- **复现**：`fn apply(t: (heap fn(i64) -> i64, i64)) -> i64 { return t.p0(t.p1) }`
- **修法 / 关闭条件**：`member_access.ts` 的 `TypeTuple` 分支核对 `parseTupleFieldIndex(c.name)` 指向的分量是否为合法元组索引及函数类型，与结构体字段函数调用一致放行并补 `jrt` 正例
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有保守误拒；2026-11-27 `agy-code` 于 `T-20261127-s2-4-prep-cleanup` 第 0 步扫描发现并领号登记，根因与 `D289`/`D291` 独立）

### D302

> **多态递归泛型实例化超过深度上限 `POST_INST_MAX_DEPTH = 16` 时截断，超过 16 层后的违例不报（已知漏报）**

- **来源**：`T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #3（2026-11-27，`claude-acceptance` 要求实测并登记、`agy-code` 经 `ledger_seq.ts alloc` 领号登记）
- **归属**：`verify/decl_check/post_inst.ts`（`POST_INST_MAX_DEPTH = 16` 与 `PostInstState.depthLimitHits`）
- **运行违例**：否（失败关闭式防死循环边界；不崩溃、不无限递归、不自造新诊断码）
- **现象**：有限自引用泛型类型（如 `struct List<T: NonView> { head: T, next: heap? List<T> }`）经 `visited` 集合一次闭环无截断；但多态递归泛型函数（如 `fn poly_rec<T>(own x: T, n: i64) -> i64` 体内调 `poly_rec<W<T>>(...)`）每次展开生成新类型 `W<T>`、`W<W<T>>`…，会在深度 > 16 时触顶终止并记入 `state.depthLimitHits`，若仅在第 17 层之后才出现违例则漏报
- **修法 / 关闭条件**：待单态化深度上限纳入语言规范并规定对应诊断码后，将 `depthLimitHits` 转为正式诊断
- **状态轨迹**：
  - 开放（⚪ 已知漏报；2026-11-27 `agy-code` 按 `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #3 实测并领号登记）

### D303

> **仅提供 `.jni` 蓝图、无 `.jn` 实现体的跨模块泛型函数，导入侧实例化后无法复查函数体内类型（已知缺口）**

- **来源**：`T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #4（2026-11-27，`claude-acceptance` 要求实测并登记、`agy-code` 经 `ledger_seq.ts alloc` 领号登记）
- **归属**：`verify/decl_check/post_inst.ts` + 跨模块蓝图加载架构
- **运行违例**：否（仅缺函数体 AST 时跳过函数体，签名位与结构体/枚举/别名跨模块实例化已完整复查）
- **现象**：跨模块依赖同时存在 `ext/pkg.jni` + `ext/pkg.jn` 时，`buildIndex` 保留带 `body` 的 `FnDecl`，导入侧调用 `ext.mk_opt<handle S>(h)` 已可复查函数体并报 `E0305`（语料 `E0305-N39`）；配对 `case.jni` + `case.jn` 亦已覆盖（语料 `E0305-N37`）；跨模块仅 `.jni` 时的函数签名违例已覆盖（语料 `E0305-N38`）。但若外部包只发布 `.jni` 蓝图（无 `.jn` 文件），则 `fn.body === null`，导入侧无法获知函数体内的局部绑定/构造类型违例
- **修法 / 关闭条件**：待跨模块泛型约束摘要（`.jni` 携带隐含实例需求）或全程序单态化管线建立后补齐
- **状态轨迹**：
  - 开放（⚪ 能力缺口；2026-11-27 `agy-code` 按 `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #4 实测并领号登记）

### D313

> **泛型结构体实例的类型形参字段赋浮点字面量误报 `E0313`（字段类型未按实例实参代换）**

- **来源**：`T-20261128-jrt-slot-family-tags`（B2b）独立验收留出探针（[验收报告](../tests/2026-11-27_jrt_slot_family_tags_acceptance.md) §5；探针 [`x_e0313_generic_field.jn`](../tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/x_e0313_generic_field.jn)）
- **归属**：类型检查器（`compiler/src/verify/decl_check/` 赋值目标为泛型结构体字段时的字面量定型）
- **运行违例**：否（合法程序被误拒，非健全性问题）
- **现象**：`pub struct Bx<T> { pub v: T }`，`var b: Bx<f32> = Bx { v: 1 }; b.v = 2.5` 报 `E0313_LITERAL_OUT_OF_RANGE`“浮点字面量 `2.5` 不能定型为 `T`”；构造式 `Bx { v: 1 }` 与先绑定 `val f: f32 = 2.5; b.v = f` 均正常
- **复现**：merge-base `b05bf27a` 基线副本与本单待验提交 `0f935080` 上 `jenny check` 结果相同（基线既有，本单未改检查器）
- **修法 / 关闭条件**：赋值目标为泛型结构体实例字段时，字面量定型的期望类型取按实例实参代换后的字段类型（与构造式字段同口径）；补 `b.v = 2.5`（`Bx<f32>` 接受）与 `Bx<i64>` 下 `b.v = 2.5` 报 `E0313` 成对语料
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `claude-acceptance` 在 B2b 验收留出探针中发现，经 `ledger_seq.ts` 领号登记；基线既有、与本单根因独立，不计入本单）

### D317

> **引用壳内建闭集同名冲突的 `(*p).m(...)` 提示只覆盖实参不符，返回值进错位置的 `E0345` 不附提示**

- **来源**：`T-20261128-s2-4-1-gc-gate-static` 独立验收报告 [`2026-11-28_s2_4_1_gc_gate_static_acceptance.md`](../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md) §6（留出探针 `check/H54_arena_gc_shadow_hint.jn`、`pkg/K07`）
- **归属**：`compiler/src/verify/decl_check/check.ts` `arenaShadowHintOfCall` 的两个注入点（只在实参个数 `E0346` 与实参类型 `E0345` 后追加提示）
- **运行违例**：否（诊断码正确，只缺提示文案）
- **现象**：core/02 §2.5 与第 107 行写“同名冲突报 `E0345` / `E0346` 时附 `(*g).m(...)` / `(*p).m(...)` 提示”；内层 `Node` 有 `weak(self) -> i64` 时 `val i: i64 = g.weak()` 报“绑定初值：`gc(weak) Node` 不能进入 `i64` 位置”不附提示；merge-base 基线 `arena` 的 `val i: i64 = p.get()` 同样不附
- **修法 / 关闭条件**：提示注入扩到调用结果进入期望类型位置的 `E0345`（绑定初值、返回值、实参位），`arena` 与 `gc` 共用一处；补带提示文案断言的语料
- **状态轨迹**：
  - 开放（⚪ 诊断提示；2026-11-28 `claude-acceptance` 按 `S2.4-1` 独立验收经 `ledger_seq.ts` 领号登记，基线 `arena` 既有，本单 `gc` 复用同一注入点）

### D318

> **类型集泛型形参上的用户 `impl` 关联函数调用 `T.f(...)` 未接入 `call_sig.ts`：值位置报 `E0348`（无论签名是否一致），语句位置触发 `TyCoverageError` 内部崩溃**

- **来源**：`T-20261128-d298-typeset-sig-spec` §4 语料矩阵实测（2026-11-28，`agy-code`，基线既有；经 `ledger_seq.ts alloc` 领号登记）
- **归属**：`compiler/src/verify/decl_check/call_sig.ts`（`typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS`，未走用户 `impl` 提供者 `pickProvider`）
- **运行违例**：否（未放行：值位置保守报 `E0348`，语句位置 `assertTyCoverage` 抛内部错误）
- **现象**：`member_access.ts:56` 对类型集关联函数 `T.f(...)` 检查了 `BUILTIN_FUNCS.has(...) || pickProvider(...) !== null`（故不报 `E0339`），`gen.ts:4270` 亦已实现 `emitTypeSetSwitch` 分派 `rt.callStatic`；但 `call_sig.ts:1419` `typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS`，对用户 `impl` 关联函数直接返回 `{ hit: false }`，落回具体名查 `memberCands` 落空。结果：① `impl A { pub fn mk(v: i64) -> i64 { return v } }` + `impl B { pub fn mk(v: i64) -> i64 { return v + 1 } }`，即便签名完全一致，`fn g<T: A | B>(v: i64) -> i64 { return T.mk(v) }` 仍报 `E0348_TYPE_NOT_PROVABLE`；② 形参不同（`i64` vs `i32`）在值位同样报 `E0348` 而非 `E0345`；③ 无返回值的语句位调用 `fn g<T: A | B>() -> void { T.mk(1) }` 绕过值位 `E0348`，在 `sema/check.ts:191` 触发 `TyCoverageError` 内部崩溃。内建关联函数（如 `T.from_le_bytes(b)` on `<T: i32 | i64>` / `<T: i32 | u32>`）不受影响
- **复现**：`struct A { x: i64 }; struct B { x: i64 }; impl A { pub fn mk(v: i64) -> void {} }; impl B { pub fn mk(v: i32) -> void {} }; fn g<T: A | B>() -> void { T.mk(1) }` 经 `jenny check` 抛 `TyCoverageError`；返回 `i64` 版本报 `E0348`
- **修法 / 关闭条件**：在 `call_sig.ts` `typeSetAssocFuncSig` 中参照 `typeSetMethodSig` 补齐用户 `impl` 提供者分支（`pickProvider` 筛选无 `self` 关联函数，逐位校验泛型形参声明、形参个数/模态/类型（按 `T` 还原）、错误通道与返回类型，不一致报 `E0345`），补齐用户 `impl` 类型集关联函数的正反例语料（含语句位与 `jrt` 运行断言）
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有能力缺口 + 语句位内部崩溃；2026-11-28 `agy-code` 于 `T-20261128-d298-typeset-sig-spec` §4 核查时发现并经 `ledger_seq.ts alloc` 领号登记；本单不改编译器，留待后续单修）
  - → 条件排单（2026-11-29 `claude-acceptance` 起草 [`T-20261129-std-prep-assoc-fn`](../handoff/T-20261129-std-prep-assoc-fn.md)：第 0 步核对与 `D290` / `D320` 是否同根，同根并入该单修复，不同根维持待排期；起草复测 `9aed548e` 语句位 `TyCoverageError` 仍在）
  - → 维持开放、待排期（2026-11-29 `claude-code` 补记：`T-20261129-std-prep-assoc-fn` 第 0 步经核对线确认与 `D290` / `D320` 不同根——`call_sig.ts` `typeSetAssocFuncSig` 只查 `BUILTIN_FUNCS`，与配对文件定型无关，单文件也能复现；该单未并入，见其[返工复核报告](../tests/2026-11-28_std_prep_assoc_fn_acceptance_rework.md)）

### D319

> **本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 不命中实际为 `m.Btn` 的 `dyn` 值**

- **来源**：`T-20261128-s2-4-3-gc-jrt-runtime` 独立验收报告 [`2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md`](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md) §5（五维留出探针维度 4，[`mod_same/case.jn`](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/mod_same/case.jn) `h04b_same_name_downcast` / `h04b_same_name_downcast_heap`）
- **归属**：后端代码生成 `compiler/src/backend/js/gen.ts` `pat()` 的 `PatternVariant` 分支（`variantPathOf` 把 `m.Btn` 拆成 owner / member 后按名决议）与 `compiler/runtime/jrt.ts` 下转型匹配（疑似位置，待修复单定位）
- **运行违例**：否（未见内存违例或类型混淆；反向写法——实际值是本地 `Btn`、模式写 `m.Btn`——正确地不命中）；表现为合法程序静默走错分支
- **现象**：包 `case` 内模块 `case` 声明 `pub struct Btn`，同包子模块 `case.m` 也声明 `pub struct Btn` 并 `impl Show for Btn`；`val d: heap dyn m.Show = new heap m.Btn { v: 7 }; if d is m.Btn(b) { return b.v }` 不命中、返回 else 分支值。栈 `dyn m.Show`、`gc dyn m.Show` 同样不命中；删掉本模块的同名 `Btn` 后三族全部正确命中；`d.dyn_type_id() == typeid<m.Btn>()` 判定正确
- **复现**：merge-base `0df61da3` 基线副本上栈 / `heap` 两族同样复现（基线 `gc` 运行时未落地无法对照 `gc dyn`）；本单待验提交 `7ff8d329` 上三族均复现。基线既有、与本单托管堆运行时根因独立，不计入本单 `soundness_defects`
- **修法 / 关闭条件**：下转型模式的具体类型按决议后的符号（`DefId` / 规范全名）比对，不按裸名；补“本地同名 + 模块限定下转型”三族（栈 / `heap` / `gc`）命中与不命中的成对运行期语料
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `claude-acceptance` 在 `S2.4-3` 独立验收留出探针中发现，经 `ledger_seq.ts` 领号登记；基线既有、与本单根因独立）

### D325

> **`jenny check <目录>`（及 `parse` / `run`）未先判定目录路径，直接 `readFileSync` 抛未捕获 `EISDIR` 崩溃**

- **来源**：`T-20261129-d324-check-scope` 交接单起草实测与第 0 步基线复现（2026-11-30，`agy-code`，基线 `a01b794e`）
- **归属**：编译器 CLI（`compiler/src/check_file.ts:146` `loadFile` / `compiler/src/jenny.ts` 路径参数校验）
- **运行违例**：否（CLI 未捕获 Node `EISDIR` 异常直接打栈退出）
- **现象**：向 `node compiler/src/jenny.ts check <目录>` 传入包目录路径时，`loadFile` 直接调用 `readFileSync(file, "utf8")` 抛 `Error: EISDIR: illegal operation on a directory, read` 未捕获异常，而非给出友好 CLI 用法/参数错误提示
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry`
- **修法 / 关闭条件**：CLI 入口校验输入路径存在且为普通文件（或按约定展开目录），对目录或不存在路径输出结构化中文错误并退出码 1，不打 Node 异常栈；补回归用例
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有，与 `D324` 根因独立，`T-20261129-d324-check-scope` 按交接单不修，待排期）

### D326

> **无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录单独运行 `jenny check` 时，`findPkgRoot` 向上逃逸至父包 `Tapestry.toml` 错报 `E0514`**

- **来源**：`T-20261129-d324-check-scope` 第 0 步原型实测（2026-11-30，`agy-code`，基线 `a01b794e`；由 `compiler/tests/runtime/exec_tests.ts:4334` 夹具形态暴露）
- **归属**：编译器包装载（`compiler/src/module/package.ts:211` `findPkgRoot` 与 `:1079` `loadOne` 入口注册）
- **运行违例**：否（虚假静态诊断 `E0514` 误拒）
- **现象**：父目录 `dir/Tapestry.toml` 声明 `[dependencies] a = { path = "a" }`，子目录 `dir/a/` 无自身 `Tapestry.toml` 仅含 `pkg.jni` + `pkg.jn`（`isSubPkgRoot` `:821` 兼容的子包形态）。从父包 `dir/main.jn` 装载正常，但直接对 `dir/a/pkg.jn` 运行 `jenny check` 时，`findPkgRoot(dir/a)` 向上搜索跳过 `pkg.jni` 命中父包 `dir/Tapestry.toml`，`loadOne(dir, true)` 将 `dir/a/pkg.jn` 强行注册进父包 `ownByModPath`，随即与 `[dependencies].a` 撞名报虚假 `E0514`
- **复现**：按 `exec_tests.ts:4334-4341` 构造 `dir/Tapestry.toml` + `dir/a/pkg.{jni,jn}` 后单独跑 `node compiler/src/jenny.ts check dir/a/pkg.jn`
- **修法 / 关闭条件**：`findPkgRoot` 或 `loadOne` 识别入口目录落入上级 `Tapestry.toml` 的 `[dependencies]` 路径（或含独立 `pkg.jni` 门面）时不再向上归并进父包；`jenny run` 侧经 `pkgAnchor` 已隔离；补正例回归
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有，与 `D324` 根因独立，`T-20261129-d324-check-scope` 不改 `package.ts`，待排期）

### D328

> **`tools/tests/preflight_hooks_tickets_test.ts` `case6` 的注入锚点 `INJECT_ANCHOR` 仍写 `checkFile` 旧签名，注入成空操作，`impact_scan` 预测外断言 2 条失败**

- **来源**：`T-20261130-formal-b2-gc-cycle-audit` 独立验收（[`2026-11-30_formal_b2_gc_cycle_audit_acceptance.md`](../tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance.md) §7 第 1 条；实施方任务日志“需留意事项”第 4 条先报）
- **归属**：研发工具单测（`tools/tests/preflight_hooks_tickets_test.ts` 第 507 行 `INJECT_ANCHOR`）
- **运行违例**：否（只影响 preflight 第 6 项的自动化造错单测，不影响编译器或门禁本身）
- **现象**：`compiler/src/check_file.ts:444` 已改为 `checkFile(file: string, allowVnext: boolean, gcOpts?: GcPolicyOptions)`，`case6` 仍按旧串 `checkFile(file: string, allowVnext: boolean): FrontendResult {` 做 `replace`，注入不生效，“预测外的新增拒绝 → 精确返回退出码 2”和“预测类别写错也算预测外 → 2”两条断言失败
- **复现**：`env -u GIT_CONFIG_COUNT -u GIT_CONFIG_KEY_0 -u GIT_CONFIG_VALUE_0 JENNY_PHT_ONLY=6 node tools/tests/preflight_hooks_tickets_test.ts`；merge-base `d8ddda6e` 导出副本与待验 `014c2004` 都是 2 条失败
- **修法 / 关闭条件**：锚点改为不依赖完整签名（例如匹配 `export function checkFile(` 前缀，或在函数体首行注入），替换失败时直接让测试报错，不再静默空操作；`JENNY_PHT_ONLY=6` 全过
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有，与 `T-20261130-formal-b2-gc-cycle-audit` 根因独立，本单不修，待排期）

### D334

> **检查器已拒变异体中对 `mut` 形参执行非法 `own` 移交后，`<驱动持有 g>` 复合根未随 `moved` 摘除触发 `GC_AUDIT_DANGLING_ROOT`（基线既有）**

- **来源**：`T-20261201-s2-7-1-fallback-trace` 实施期新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 538787000 --show 0`，默认档与 `--gc-audit=stress` 档；由 `node tools/ledger_seq.ts alloc D` 领号登记）
- **归属**：`compiler/src/backend/js/run.ts` `driveEx`（`:889-890`）与 `compiler/runtime/jrt.ts` `move`（对驱动持有的 `mut` 形参槽执行绕过检查器的 `own` 移交时未清理复合根）
- **运行违例**：否（检查器已按 `E0211` 拒绝该变异体，健全性缺陷 0/0；仅参考执行侧在绕过检查器强跑时触发 GC 审计误报）
- **现象**：种子 `E0345/E0345-P105.jn` 经「形参模态 → mut」将 `fn good(own g: gc Node, ...)` 变异为 `mut g: gc Node`，函数体仍执行 `own g`。`run.ts:889-890` 为非 `own` 形参分配 `<驱动持有 g>` 并调用 `rt.gcCompLink` 挂接复合根；绕过检查器执行 `own g` 将该槽置为 `moved` 但未摘除复合根，紧接着第 13 行 `new gc Node { x: 1 }` 触发 `gcAlloc` 静止安全点审计，报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #2(stack_local:<驱动持有 g>) 宿主槽 <驱动持有 g> 已移交（moved），但 trace_fn 仍返回 1 条残留强边 @E0345-P105.jn:20:26`。**基线对照复现证据**：在 `origin/develop`（`f965b620`）导出副本上运行相同命令（默认档与 `--gc-audit=stress` 档），报出完全逐字相同的审计缺陷 #1 与完全相同的 239173 步差分统计
- **复现**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 538787000 --show 0`（默认档与 `--gc-audit=stress` 均在 `origin/develop` 与待验分支 1:1 复现）
- **修法 / 关闭条件**：在 `jrt.ts` `move` 置 `cell.state = "moved"` 时（或对检查器已拒变异体的绕过执行路径）同步按 `unlinkCellGcRoot` 摘除/清零复合根（或在 `run.ts` 驱动侧统一 `gcCompLink` 与 `move` 的失活联动），补回归用例后验证 `seed=538787000` 审计缺陷归 0
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-01 `S2.7-1` 实施期新种子 fuzz 发现并经 `origin/develop` 基线对照确认既有；与 `S2.7-1` 不同根因，独立登记待排期）
  - → 仍开放（2026-12-02 `T-20261202-d332-release-abort` 复核轮主控新种子 fuzz `377809002` 新复现同一机制：种子单元 `W0308/W0308-N16` 经「实参模态 → own」变异为只读形参 `c: gc Ctrl` 上执行 `make_cb(own c)`，检查器按 `E0211` 拒绝，绕过检查器强跑后 `<驱动持有 c>` 槽置 `moved` 但复合根未摘除，报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED]`；merge-base `c6a3dc0a` 副本同种子逐字复现同一程序与同一审计缺陷，与 `D332` 根因独立；说明本条不限于 `mut` 形参，只读形参同样触发；报告 `2026-12-02_d332_release_abort_acceptance_rework.md`）
  - → 仍开放（2026-12-04 `T-20261203-jrt-fault-teardown-fixes` 实施期 `--gc-audit=stress` 新种子 fuzz `675988001` 再次复现同一 `W0308/W0308-N16` `make_cb(own c)` 样本，在基准 `6b248469` 导出副本 1:1 复现，与 `D352`～`D358` 根因独立）

### D343

> **“传递带钩子”判断的平行实现（可统一）**

- **来源**：`T-20261112-dropeff-inference` 设计卡 §8 / §2.7
- **归属**：编译器（`containsUserDrop`、`verify/gc/gc_roots.ts` `hasTransitiveUserDrop`、`effect_inferencer.ts` `dropEffOf`）
- **运行违例**：否（结构债）
- **现象**：三处都沿成员递归判断类型是否带用户钩子，但口径不同（引用构造器、擦除类型、泛型形参的处理各异），改一处规则要同步三处
- **复现**：——
- **修法 / 关闭条件**：后端清债时以 `core/04` §5.4 的 `DropEff` 分解为唯一口径收敛为一个入口，另两处改为读它
- **状态轨迹**：
  - 开放（2026-12-02 `claude-code` 随 `T-20261112-dropeff-inference` 登记；2026-12-02 经发号器 `origin/meta/ledger-seq` 领号）
  - → **已修，待独立验收**（2026-12-07 `agy-code` 随 `T-20261207-c99-0-abi-lower` / `C99-0` 新建中立单源 `compiler/src/sema/drop_eff.ts`，将 `verify/effect_inferencer.ts`、`verify/ownership_checker.ts`（保留 `structuralUserDrop` 投影确保 `E0202` 5 类语句临时值触发集不缩窄）、`backend/lower/gc_roots.ts` 与新增 `backend/lower/cleanup.ts` 四方统一收口至单一 `R04 §5.4` `DropEff` 分解入口，并纳入 `E43` 规则 8 反向依赖守卫与 `E49` T04 回归锁）
  - → **已验收（根本，报告 2026-12-07_c99_0_abi_lower_acceptance_rework.md）**

### D344

> **Gate 1b 经门面重导出的传递依赖边取错**

- **来源**：`T-20261112-dropeff-inference` 设计卡 §8
- **归属**：编译器（`effect_inferencer.ts` Gate 1b 的 `edgeMap` 查找）
- **运行违例**：否（可能漏报 `E0204` 门禁 1）
- **现象**：`A → B（门面，重导出 C 的类型 / 函数）→ C` 时，Gate 1b 对 `C` 的节点按 `edgeMap.get(C)` 查授予，查不到就跳过；规范“门禁 1 取持有方到提供该类型的直接依赖的边”在重导出时应取 `A → B`。调用边既有此行为，`D133` 的析构边沿用
- **复现**：构造三包门面重导出带 `IO` 钩子的类型，`A` 对 `B` 的依赖边不授予 `IO`
- **修法 / 关闭条件**：按“持有方到直接依赖”的边求授予（沿导入链找到 `A` 的直接依赖），补跨三包语料
- **状态轨迹**：
  - 开放（2026-12-02 `claude-code` 随 `T-20261112-dropeff-inference` 登记；2026-12-02 经发号器 `origin/meta/ledger-seq` 领号）
  - → **已修，待独立验收**（2026-12-07 `agy-code` 随 `T-20261207-c99-0-abi-lower` / `C99-0` 新建中立单源 `compiler/src/sema/drop_eff.ts`，将 `verify/effect_inferencer.ts`、`verify/ownership_checker.ts`（保留 `structuralUserDrop` 投影确保 `E0202` 5 类语句临时值触发集不缩窄）、`backend/lower/gc_roots.ts` 与新增 `backend/lower/cleanup.ts` 四方统一收口至单一 `R04 §5.4` `DropEff` 分解入口，并纳入 `E43` 规则 8 反向依赖守卫与 `E49` T04 回归锁）
  - → 更正（2026-12-07 `claude-acceptance`，报告 2026-12-07_c99_0_abi_lower_acceptance_rework.md）：上一条“已修，待独立验收”是 `T-20261207-c99-0-abi-lower` 首轮实施提交 `104a3983` 把 `D343` 的轨迹误追加到本卡片，本单未处理 Gate 1b 传递依赖边问题；本条仍为**开放**

### D345

> **蓝图摘要差分工具缺失（`DropEff` 契约变化无落点）**

- **来源**：`T-20261112-dropeff-inference` 设计卡 §8
- **归属**：构建驱动 / 摘要工具（与 `D130` 同域）
- **运行违例**：否（能力缺口）
- **现象**：`core/04` §5.4 要求公开类型的 `DropEff` 属于模块对外契约、变化出现在蓝图摘要差分中；仓库没有蓝图摘要差分工具。`D133` 已在 `EffectReport.typeDropEff` 产出每个类型的 `DropEff` 标签，供将来读取
- **复现**：——
- **修法 / 关闭条件**：实现 `.jnsum` 蓝图摘要差分时把 `typeDropEff` 纳入，补“私有成员钩子效果变化 → 公开类型摘要变化”用例
- **状态轨迹**：
  - 开放（2026-12-02 `claude-code` 随 `T-20261112-dropeff-inference` 登记；2026-12-02 经发号器 `origin/meta/ledger-seq` 领号）
  - → **已修，待独立验收**（2026-12-07 `agy-code` 随 `T-20261207-c99-0-abi-lower` / `C99-0` 新建中立单源 `compiler/src/sema/drop_eff.ts`，将 `verify/effect_inferencer.ts`、`verify/ownership_checker.ts`（保留 `structuralUserDrop` 投影确保 `E0202` 5 类语句临时值触发集不缩窄）、`backend/lower/gc_roots.ts` 与新增 `backend/lower/cleanup.ts` 四方统一收口至单一 `R04 §5.4` `DropEff` 分解入口，并纳入 `E43` 规则 8 反向依赖守卫与 `E49` T04 回归锁）
  - → 更正（2026-12-07 `claude-acceptance`，报告 2026-12-07_c99_0_abi_lower_acceptance_rework.md）：上一条“已修，待独立验收”是 `T-20261207-c99-0-abi-lower` 首轮实施提交 `104a3983` 把 `D343` 的轨迹误追加到本卡片，本单未实现蓝图摘要差分工具；本条仍为**开放**

### D350

> **跨包同一类型上不同 Trait 的同名方法运行期分派错实现**

- **来源**：2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 留出探针（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md) §4；探针 [`h02/`](../tests/2026-12-02_std_prep_frontend_acceptance_probes/h02/case.jn)、[`h02b/`](../tests/2026-12-02_std_prep_frontend_acceptance_probes/h02b/case.jn)、[`h02c.jn`](../tests/2026-12-02_std_prep_frontend_acceptance_probes/h02c.jn)）；merge-base 基线副本（`41148229`）实测结果相同，基线既有，与本单根因独立
- **归属**：`compiler/src/backend/js/gen.ts`（方法表按宿主类型 + 方法名登记、调用点未按 `implId` 精确分派）；`decl_check` 的 `E0317` 重叠判定只看同包
- **运行违例**：是（语义层：取到错误实现的返回值，或把另一实现的 `.jni` 契约套上来报 `CONTRACT_VIOLATION`；未见内存后果）
- **现象**：调用方包 `case` 声明 `trait Mine { fn tag(self) -> i64 }` 与 `impl Mine for i64`（返回 100），依赖包 `pkga` 的子模块声明 `trait PrivTrait` 与 `impl PrivTrait for i64`（返回 1），`pkga.ping()` 内部调 `s.tag()`。`jenny check` 零诊断；`jenny run --fn good` 时，`h02` 报 `CONTRACT_VIOLATION: ensures 不成立 @case.jn:6:25`（`PrivTrait.tag` 的 `ensures result == 1` 套到了 `Mine.tag` 上），去掉契约的 `h02b` 报 `pkga/mod.jn:5:3` 的 `ensures` 不成立（`pkga.ping` 分派到了 `Mine.tag`）。同一份程序放进单包（`h02c.jn`）报 `E0317`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-02_std_prep_frontend_acceptance_probes/h02b/case.jn --fn good`（期望 pass，实得 fault）
- **修法 / 关闭条件**：二选一需先定口径：① 规范允许跨包同名（两个 Trait 都是本地 Trait，孤儿规则不禁止），则后端方法表与调用点按 `CallInst.implId` 精确分派，契约按实体键登记；② 规范要求跨包同名也算重叠，则 `E0317` 判定覆盖跨包可见 impl。`h02` / `h02b` 按定下的口径转为正例或反例并补 `spec_corpus` 多包用例
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 检出；基线既有，与本单根因独立，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）

### D351

> **字面量初值的 `str` 绑定上调用用户 Trait 方法运行期报未定义**

- **来源**：`T-20261202-std-prep-frontend` 实施日志“需留意事项（告知）”第 4 条（实施方观察，未登记）；2026-12-02 `claude-acceptance` 验收以探针 [`h12.jn`](../tests/2026-12-02_std_prep_frontend_acceptance_probes/h12.jn) 复现并登记（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md) §4）；merge-base 基线副本实测结果相同
- **归属**：`compiler/runtime/jrt.ts` `recvNode`（对 `{ k: "view" }` 返回 `"str"`，对裸 JS `string` 未归为 `str`）
- **运行违例**：是（类型层：检查放行后 `jrt` 报 `illtyped`；未见内存后果）
- **现象**：`trait Shout { fn loud(self) -> i64 }`、`impl Shout for str { ... }`、`val s: str = "hello"; s.loud()`，`jenny check` 零诊断，`jenny run --fn good` 报 `illtyped  jrt：未定义的方法 str.loud`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-02_std_prep_frontend_acceptance_probes/h12.jn --fn good`
- **修法 / 关闭条件**：`jrt` 接收者宿主判定把裸 `string` 归为 `str`，与视图形态同判；`h12.jn` 运行通过并补 `exec_tests` 用例。涉及 `compiler/runtime/*`，与 `D341` 的内建扩展 Trait 分派同批处理
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 登记；基线既有，与本单根因独立，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）

### D364

> **`fuzz.ts` 去掉包路径后 `std.mem` 成员导入按未装载外部导入放行，删实参变异产出假阳性类型缺陷**

- **来源**：`T-20261202-builtin-prep-1` 实施方批次种子 `598707000` × 3000 次 fuzz（任务日志“需留意事项（告知）”第 6 条，实施方观察，未登记）；2026-12-03 `claude-acceptance` 验收复核登记（[报告](../tests/2026-12-02_builtin_prep_1_acceptance.md) “需留意事项（告知）”）
- **归属**：测试工具（`compiler/tools/fuzz.ts` `withMain` 去掉 `Unit.src` 后 `corpus.ts` `checkerVerdict` 以无包上下文运行；`gen.ts` 仍把裸 `replace` 降级为 `rt.memReplace`）
- **运行违例**：否（测试框架假阳性）。验收线把种子 `E0339/E0339-P54` 的 `replace(mut a, 30)` 改成 `replace(mut a)` 后，用真实 CLI `jenny check` 在 merge-base `788c23af` 基线副本与待验副本上都报 `E0346_ARG_COUNT_MISMATCH`（调用实参 1 个，签名要求 2 个）
- **现象**：fuzz 变异「删除实参」把 `E0339-P54` 的 `val prev: i64 = replace(mut a, 30)` 变成 `replace(mut a)`；fuzz 包装后检查器看不到 `std.mem` 蓝图，把 `replace` 当未装载外部成员放行（`accepted []`），`jrt` 运行报 `illtyped：jrt：undefined 不能定型为 i64`，被记成类型健全性缺陷
- **复现**：`node compiler/tools/fuzz.ts --n 3000 --seed 598707000 --show 0`（实施方在 `develop` 导出副本 1:1 复现，见任务日志）；真实入口对照：复制 `compiler/tests/spec_corpus/E0339/E0339-P54/` 到临时目录，删去 `replace` 第 2 个实参后跑 `jenny check case.jn`，报 `E0346`
- **修法 / 关闭条件**：参照 `D253` / `D270`，让 fuzz 对含 `import std.*` 的种子保留包上下文（或在 `corpus.ts` 装载 `library/std` 蓝图），否则把这类种子移出种子池；补一条 fuzz 自检锁住“真实 `check` 拒绝的变异体不得记为缺陷”
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 验收 `T-20261202-builtin-prep-1` 登记；基线既有，测试工具假阳性，与本单根因独立，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）

### D365

> **类型集泛型形参 `<T: A | B>` 字段赋值左值 `v.x = n` 未接入 `resolveTypeSetField` 误报 `E0339`**

- **来源**：2026-12-03 `agy-code` 于 `T-20261202-s2-8-3-next04-cross-sync` 第 0 步核查 `G-46` 现行编译器行为时实测检出（基线 `53701647`）
- **归属**：`compiler/src/verify/decl_check/check.ts:2231–2234`（`AssignStmt` 逐段检查直接对 `dc.state.ctx.typeParams.has(nomName(bareCur))` 报 `E0339`，未查 `typeParamSets`）与 `compiler/src/verify/decl_check/call_sig.ts:1012–1015`（`lvalueType` 仅查 `structs.get(nomName(cur))`，未调用 `resolveTypeSetField`）
- **运行违例**：否（保守误拒）
- **现象**：当 `struct A { x: i64 }`、`struct B { x: i64 }` 且 `fn f<T: A | B>(mut v: T, n: i64)` 时，表达式位的 `v.x`、`v?.x` 与可变实参 `inc(mut v.x)`（走 `member_access.ts:407` `resolveTypeSetField`）均零诊断通过；但赋值语句 `v.x = n` 在 `check.ts:2231` 报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（“类型形参 `T` 不支持直接访问或赋值字段 `x`”），同一字段在 `mut` 实参与直接赋值间口径不对称。
- **复现**：单文件写入 `struct A { x: i64 }\nstruct B { x: i64 }\nfn set_x<T: A | B>(mut v: T, n: i64) -> void { v.x = n }` 并执行 `node compiler/src/jenny.ts check <file>`，实测退出码 `1` 并报 `E0339_UNKNOWN_MEMBER_OR_METHOD`；同文件改写为 `inc(mut v.x)` 退出码 `0`。
- **修法 / 关闭条件**：若允许类型集字段直接赋值，在 `AssignStmt` 字段段检查与 `lvalueType` 共用 `resolveTypeSetField`（同步查全候选存在性 `E0339`、类型一致性 `E0345` 与 `FV-6` 可见性 `E0519`），并补 `spec_corpus` 赋值正反例及 `jrt` 实跑断言；随后同步 `next/01 §3.3` 说明。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `agy-code` 于 `T-20261202-s2-8-3-next04-cross-sync` 第 0 步实测检出；基线既有、属编译器源码缺口，不在 `S2.8-3` 纯规范切片范围内；经 `ledger_seq.ts alloc D 1` 领号 `D365`）

### D366

> **非 BMP 裸字符字面量被词法按 UTF-16 码元计数误拒（`E0105`）**

- **来源**：2026-12-03 `agy-code` 实施 `T-20261202-builtin-prep-2` 编写 `exec_tests` 时发现（任务日志“需留意事项（告知）”第 3 条，未登记台账）；`claude-acceptance` 独立验收在 merge-base 基线副本与待验提交上同样复现后领号登记（[报告](../tests/2026-12-03_builtin_prep_2_acceptance.md)，探针 `docs/tests/2026-12-03_builtin_prep_2_acceptance_probes/baseline_gap_d366_non_bmp_char_literal.jn`）
- **归属**：`compiler/src/frontend/lexer.ts` `scanChar()`（按 UTF-16 码元逐个 `advance()` 计数）
- **运行违例**：否（保守误拒）
- **现象**：`char` 是 Unicode 标量值（`core/01 §1.3`），`val c: char = '🦀'` 应零诊断；实测词法报 `E0105_JN_PARSE_ERROR [词法] 字符字面量必须恰好 1 个字符（实得 2 个）`。转义写法 `'\u{1F980}'` 合法，两种写法口径不一致。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-03_builtin_prep_2_acceptance_probes/baseline_gap_d366_non_bmp_char_literal.jn`，基线 `f9d426f6` 与待验提交 `af4376aa` 均报 `E0105`。
- **修法 / 关闭条件**：`scanChar` 按码点（`codePointAt` / 代理对合并）计数；补非 BMP 裸字符字面量正例（解析 + `jrt` 实跑断言 `.as<u32>() == 0x1F980`）与多字符反例。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-2` 独立验收复现登记；基线既有，与 `D170`/`BG2` 根因独立；经 `ledger_seq.ts alloc D 1` 领号 `D366`）

### D368

> **用户 `@operator("[]")` + `@operator("[]=")` 宿主上的复合赋值 `s[i] op= v` 运行期不回写**

- **来源**：2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收编写 `D338` 正例时检出（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)，探针 `docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d368_user_index_op_compound_assign.jn`）；merge-base 基线副本（`d497e46b`）与待验提交（`ddecaa36`）行为相同
- **归属**：`compiler/src/backend/js/gen.ts` 复合赋值（`AssignStmt` 带 `op`）对用户下标算符左值的降级（疑似只经 `[]` 读出临时值后改写临时值，未调用 `[]=` 写回）
- **运行违例**：否（静默错误结果：`check` 零诊断，`run` 断言失败）
- **现象**：`struct RW { inner: Vec<i64> }` 声明 `@operator("[]") fn idx(self, i: isize) -> i64` 与 `@operator("[]=") fn set_idx(mut self, i: isize, v: i64)`；`var s = RW { … }; s[0] += 2` 后 `s[0]` 仍为原值 `1`（期望 `3`）；直接赋值 `s[0] = 5` 正常回写。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d368_user_index_op_compound_assign.jn --fn a2`
- **修法 / 关闭条件**：复合赋值左值为用户下标算符时按 `s.[]=(i, s.[](i) op v)` 降级（下标表达式只求值一次）；补执行正例（`+=`、`-=`、字段复合赋值不适用时的诊断）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收检出；基线既有，与 `D338` 只读下标静态检查根因独立；经 `ledger_seq.ts alloc D 2` 领号 `D368`）

### D380

> **`if` / `guard` / `match` 宿主写 `own o` 且载荷写 `own` 子绑定时误报 `E0201`，与 `val (own c, d) = own tmp` 放行不一致**

- **来源**：2026-12-04 `claude-acceptance` 于 `T-20261204-wave3-final-red-majors` 独立验收留出探针 `A5` 检出（[报告](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)，探针目录 [`2026-12-04_wave3_final_red_majors_acceptance_probes/`](../tests/2026-12-04_wave3_final_red_majors_acceptance_probes/)）；merge-base 基线 `43f6fb8f`（`/tmp` 只读导出副本）1:1 复现
- **归属**：`compiler/src/verify/ownership_checker.ts`（模式 `own` 子绑定对被测宿主记移交时，宿主表达式已是 `own <place>`）
- **运行违例**：否（静态误拒；不触发内存违例）
- **现象**：`val o: Res? = mk()` 之后写 `if (own o) is some(own x) { … }`、`guard (own o) is some(own x) else { … }`、`match own o { some(own x) -> … null -> 0 }` 或 `guard (own t) is (own c, d) else { … }`（`t: (Res, i64)`），检查器都在宿主 `o` / `t` 处报 `E0201_USE_AFTER_OWN`（“绑定 o 已移交，不能再 own”）；而同构的 `val (own c, d) = own tmp`（`E0207-P40`）放行并正常运行。`D376` 落地后 `guard (own o) is some(x)` 正确报 `E0207`，其修复建议第一条“改用 `own x` 移交所有权”在该形态下会继续撞上本条 `E0201`；第二条（先绑定局部再解构）及去掉宿主 `own` 写 `guard o is some(own x)` 可用。
- **复现**：把下列函数放进任意 `.jn` 执行 `node compiler/src/jenny.ts check <file>`：`struct Res { p: heap i64 }`、`fn mk() -> Res { return Res { p: new heap i64 { 42 } } }`、`fn g() -> i64 { val o: Res? = mk(); guard (own o) is some(own x) else { return 0 }; return *x.p }`（分号处换行）。
- **修法 / 关闭条件**：先核 `core/02 §4.2`～`§4.3` 是否允许“宿主 `own` + 载荷 `own` 子绑定”组合（规范未明文写；若有两种解读须请用户裁定）；若合法，则让 `if` / `guard` / `match` 与 `val` 解构同口径（宿主已移入语句 / 分支临时时，`own` 子绑定从该临时移出而不再对原绑定记第二次移交），补正反例；若不合法，改报更准确的诊断并同步 `E0207` 修复建议文案，避免引导到死路。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-04 `claude-acceptance` 于 `T-20261204-wave3-final-red-majors` 独立验收检出；merge-base 基线 `43f6fb8f` 1:1 复现，与本单 `D372`～`D379` 根因独立；经 `ledger_seq.ts alloc D 1 --task T-20261204-wave3-final-red-majors` 领号）

### D381

> **`new gc` 构造与函数体内局部 `gc` 类型标注的内层为视图结构体时漏报 `E0203`，视图经 `gc` 宿主逃逸（运行期 `[STALE_REF]`）**

- **来源**：2026-12-04 `claude-acceptance` 于 `T-20261202-s2-8-z-promotion-closeout`（`S2.8-Z`）独立验收四域交叉留出探针检出（[报告](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md) §5，探针 [`defect/D381_gc_view_struct.jn`](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn)）；merge-base 基线 `87f14ba1` 导出副本 1:1 复现（检查零诊断、三例运行期均 `[STALE_REF]`），与本单（只翻转 `next/08` 状态列与三卷成熟度、不改检查器逻辑）根因独立
- **归属**：`compiler/src/sema/decl_check/`（构造器组合矩阵 `next/00 §1.7.1` 在 `new gc` 表达式头与函数体内局部 `val` / `var` 类型标注位置的检查入口）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[STALE_REF] 切片视图的缓冲区……已重新分配或释放`）
- **现象**：`next/00 §1.7.1` 矩阵 `gc` / `gc?` 行 × 视图列为 ❌ `E0203`（`core/03 §3.1` 视图不得驻留于比其 Origin 更长寿的位置；含视图字段的记录本身是视图）。实测：签名位的 `gc Box` / `gc []i64` 形参、以及同形 `new heap Box { s: … }` 均正确报 `E0203`；但 ① `new gc Box { s: v.as_slice() }`、② 局部标注 `val b: gc Box = …`、`var k: gc? Box = null`、`var k: gc? []i64 = null` 一律零诊断（局部 `heap? Box` 标注同样不查，但 `new heap` 已拦，不可利用）。由此 `Vec` 切片或 `new stack` 产出的 `mut []T` 可装进 `gc` 对象，在源 `drop` / `clear` 重分配 / 循环迭代级帧栈回拨后经 `gc` 别名读取悬垂视图。`formal_diff.gaps.json` 未登记 `gc` × 视图格（形式化矩阵只覆盖签名类型位）。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`（期望每函数 1 处 `E0203`，实测零诊断）；`node compiler/src/jenny.ts run <同文件> --fn u_vec_drop`（及 `u_stack_loop`、`u_vec_realloc`）均报 `[STALE_REF]`
- **修法 / 关闭条件**：让 `new gc`（及 `gc?`）构造头与函数体内局部类型标注复用签名位已有的构造器组合矩阵检查（与 `new heap` 同一入口，不另写平行判定），内层 `IsView` 报 `E0203`；补 `E0203` 正反例语料（`new gc` 构造、局部 `gc` / `gc?` 标注、`new stack` 切片与 `Vec` 切片两种来源）与 `formal_diff` 矩阵 `gc` × 视图格，并复查 `D126` ② 其余 vNext 行在函数体内位置是否同样漏查
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `claude-acceptance` 于 `T-20261202-s2-8-z-promotion-closeout` 独立验收检出；merge-base 基线 `87f14ba1` 1:1 复现，属基线既有、与本单根因独立，不计入本单健全性缺陷；归属 `gc` 域（`next/03` 维持候选），不影响 `next/07`·`05`·`04` 三卷五条升格硬判据；经 `ledger_seq.ts alloc D 1 --task T-20261202-s2-8-z-promotion-closeout` 领号）
  - → **已修，待独立验收**（2026-12-07 `agy-code`，`T-20261207-pre-c99-red-majors`：根本解决——移除 `decl_check/bounds.ts` `inFnWithBody` 分流及 `ownership_checker.ts` `checkViewContainer` / `alloc` 平行实现，统一归口 `checkRefCtorInnerBoxable` + `walkTypes` + `checkNewExprRules` 唯一定义处，补 `E0203-N69`～`N84` / `E0203-P17` 正反例）
  - → **已验收（根本，报告 2026-12-07_pre_c99_red_majors_acceptance.md）**（2026-12-07 `claude-acceptance`，验收提交 `9c64a7ea`；报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)：留出探针 H01–H19 新侧全部按期望拒绝/放行、撤回变异 V1 杀伤 23 条语料）

### D382

> **`catch err` 捕获错误联合返回值时，处理块内使用 `err` 让 `check` 抛 `TyCoverageError`**

- **来源**：2026-12-05 `agy-code` 于 `T-20261205-spec-clean-1-foundation` 誊写 `R04 §3` 示例时发现并在任务日志“需留意事项（告知）”第 1 条报告；`claude-acceptance` 独立验收复现（[报告](../tests/2026-12-05_spec_clean_1_foundation_acceptance.md) §5，探针 [`defect/D382_catch_union_err_ty_coverage.jn`](../tests/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn)）；merge-base 基线 `6e720213` 导出副本同样崩溃，属基线既有，与本单（只新建规范文档）无关
- **归属**：`compiler/src/sema/`（`catch` 处理块绑定 `err` 的定型；错误联合 `T ! (E1 | AnyError)` 分支）
- **运行违例**：否（检查器崩溃，程序不被接受，失败关闭）
- **现象**：`fn authenticate(n: i64) -> i64 ! (AuthError | AnyError)`，调用方写 `authenticate(n) catch err { if err is AuthError.Denied { … } … }`，`check` 抛 `TyCoverageError: 内部错误：覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（IdentExpr …）`。把返回类型改成单错误 `i64 ! AuthError` 或全擦除 `i64!` 均零诊断通过。规范 `R04 §4`（源 `core/04 §4`）允许对任意错误通道 `catch`，处理块内 `err` 的类型应为该通道的错误类型（错误联合时为联合本身，可 `is` 向下还原）
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn`（期望零诊断，实测抛 `TyCoverageError`）
- **修法 / 关闭条件**：`catch` 绑定按被捕获表达式的错误通道写入 `err` 类型（覆盖错误联合），与单错误 / 全擦除走同一入口；补错误联合 `catch err` + `is` 向下还原的正例语料；修好后可把 `R04 §3` 示例中为绕开本缺陷加的 `authenticate_any` 包装层还原为直接捕获（需走规范修订流程）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-05 `claude-acceptance` 于 `T-20261205-spec-clean-1-foundation` 独立验收复现；merge-base 基线 `6e720213` 1:1 复现，属基线既有、与本单根因独立，不计入本单缺陷；经 `ledger_seq.ts alloc D 2 --task T-20261205-spec-clean-1-foundation` 领号）
  - 补充表现（2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收，[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)，探针 [`defect/d382_c99_union_catch_binding.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d382_c99_union_catch_binding.jn)）：处理块内不使用 `err` 时 `check` 通过、`jrt` 通过，但 C99 后端报 `LAYOUT_UNRESOLVED`“无法解析类型 `<opaque>` 的物理布局”，疑同根（错误联合 `catch` 绑定未定型）；merge-base `e9f38a7c` 基线 1:1 复现，仍开放

### D383

> **`uncheck` 围栏块尾表达式漏做序列结构冻结检查（漏报 `E0202`）**

- **来源**：2026-12-05 `agy-code` 于 `T-20261205-spec-clean-1-foundation` 誊写 `R04 §7.9` 反例时发现并在任务日志“需留意事项（告知）”第 1 条报告；`claude-acceptance` 独立验收复现并扩充（[报告](../tests/2026-12-05_spec_clean_1_foundation_acceptance.md) §5，探针 [`defect/D383_*.jn`](../tests/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/)）；merge-base 基线 `6e720213` 导出副本结果一致，属基线既有
- **归属**：`compiler/src/verify/bounds_prover.ts`（`scanTop` 的 `UncheckStmt` 分支只遍历 `s.body.stmts`，未对 `s.body.tail` 调用 `walkFreezeBlock`）
- **运行违例**：验收线探针未构造出越界访问——块尾之后围栏内已无语句，且证明器在 `clear` / `pop` 后自行作废长度事实（`D383_control_nontail_if_reports.jn` 同类写法与先 `clear` 后下标的写法仍报 `E0711` / `E0202`），目前判为规则漏报（假接受），不是已证实的内存违例
- **现象**：`R04 §5.3`（源 `core/04 §5.3`）规定 `uncheck(v)` 列出的序列在围栏内结构冻结，禁 `push` / `clear` 等改长度操作（`E0202`）。实测：① `uncheck(v) { v.push(1) }`、② `uncheck(v) { out = 1  v.clear() }`（`clear` 为块尾）、③ 块尾 `if v.len() > 0 { out = v[0]  v.clear() }` 均零诊断；同样的 `if c { v.clear() }` 放在非块尾位置正确报 `E0202`
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D383_uncheck_tail_push.jn`（及 `D383_uncheck_tail_clear.jn`、`D383_uncheck_tail_nested_if.jn`；期望各 1 处 `E0202`，实测零诊断）
- **修法 / 关闭条件**：`UncheckStmt` 分支对整个 `body`（含 `tail`）走 `walkFreezeBlock`，与 `stmts` 同一入口；补块尾 `push` / `clear` / 块尾 `if` 内修改三种 `E0202` 反例语料；同时排查 `bounds_prover.ts` 其他只遍历 `stmts` 的块入口
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-05 `claude-acceptance` 于 `T-20261205-spec-clean-1-foundation` 独立验收复现；merge-base 基线 `6e720213` 1:1 复现，属基线既有、与本单根因独立，不计入本单缺陷；经 `ledger_seq.ts alloc D 2 --task T-20261205-spec-clean-1-foundation` 领号）

### D384

> **检查器已拒变异体中删去 `: gc? Node` 标注的未定型局部槽在 `fuzz.ts` 绕过检查器强跑时接住 `own g`，触发 `[GC_AUDIT_MISSED_ROOT]`（基线既有）**

- **来源**：2026-12-05 `agy-code` 于 `T-20261205-jrt-profiler-a2` 实施期新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 289949000 --show 0`；经 `node tools/ledger_seq.ts alloc D 1 --task T-20261205-jrt-profiler-a2` 领号登记）
- **归属**：`compiler/src/backend/lower/gc_roots.ts`（对无类型标注且 `if` 两臂类型不兼容的 `val o = if flag { null } else { own g }` 未能静态识别 `gc` 槽位，不分配影子根）与 `compiler/tools/fuzz.ts`（对检查器已按 `E0311`/`E0312`/`E0345` 拒绝的未定型变异体仍绕过检查器强跑 `jrt` 并开启 GC 安全点审计）
- **运行违例**：否（检查器已按 `E0311`、`E0312`、`E0345` 拒绝该变异体，健全性缺陷 `0/0`；仅参考执行侧在绕过检查器强跑时触发 GC 审计误报，与 `D334` 属同类检查器已拒强跑噪声）
- **现象**：种子 `E0345/E0345-P105.jn` 经「去掉类型标注」算子将 `val o: gc? Node = if flag { null } else { own g }` 变异为 `val o = if flag { null } else { own g }`；`jenny check` 报 3 条错误（`E0311`/`E0312`/`E0345`）。`fuzz.ts` 绕过检查器强跑并在 `flag=false` 分支将 `own g`（`Node#1`）写入未登记影子帧的局部槽 `scope[3].o`，紧接着 `new gc Node { x: 1 }` 触发安全点审计报 `[GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1（分配于 <自动驱动>，真实持有槽 scope[3].o）未被影子帧或复合根登记 @E0345-P105.jn:20:26`。**基线对照复现证据**：在 `develop`（`1182a735`）导出副本上运行相同命令（`node tools/fuzz.ts --n 3000 --seed 289949000 --show 5`），报出完全逐字相同的审计缺陷 #1 与完全相同的 88644 步差分统计（变异体 2007，接受 300，拒绝 1706，健全性缺陷 0/0，审计缺陷 1）
- **复现**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 289949000 --show 0`（`develop` `1182a735` 与待验分支 `ae277352` 导出副本 1:1 复现）
- **修法 / 关闭条件**：对检查器已报类型错误（如 `E0311`/`E0312`/`E0345` 导致局部槽无类型）的拒绝态变异体在 `fuzz.ts` 强跑时跳过或按 illtyped 抑制未定型槽的 GC 影子根审计（或对无类型槽按保守兜底追踪），补回归用例后验证 `seed=289949000` 审计缺陷归 0
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-05 `agy-code` 于 `T-20261205-jrt-profiler-a2` 实施期新种子 fuzz 发现并经 `develop` `1182a735` 导出副本 1:1 对照确认既有；与 `JrtProfiler A2` 根因完全独立，经 `ledger_seq.ts alloc D 1 --task T-20261205-jrt-profiler-a2` 领号独立登记待排期）

### D385

> **`--allow-vnext` 下对 `raw Node` 在无 `mask [Unsafe]` 的纯函数中直接访问字段 `p.x` 零诊断静默穿透（`FFI-P6`）**

- **来源**：2026-12-06 `agy-code` 起草 [`P-02 v3`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) §1.2 基线探针 `FFI-P6` 实测发现，`claude-acceptance` 于独立评审（附录 B Minor 5）复核确认并要求登记台账（核对本地及 `github/meta/ledger-seq` 最大号 `D384` 后顺延登记）
- **归属**：`compiler/src/verify/decl_check/member_access.ts`（`TypeRef` 成员访问未将 `raw` / `raw(mut)` 与 `handle` 同等排除出自动脱壳分支）
- **运行违例**：默认编译模式否（默认模式下 `raw` 与 `@repr` 被 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 门禁拦截）；仅 `--allow-vnext` 下漏放
- **现象**：`@repr(C) pub struct Node { pub x: i32 }` 配无 `mask [Unsafe]` 的纯函数 `pub fn f(p: raw Node) -> i32 { return p.x }`，在 `node compiler/src/jenny.ts check --allow-vnext` 下以 0 诊断通过。按 [`P-02 v3.1`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) §3.3 与 `R08 §2.5`，`raw T` / `raw(mut) T` 严禁自动脱壳，成员访问只认内建方法闭集，直接写 `p.x` 须报 `E0339_UNKNOWN_MEMBER_OR_METHOD`
- **复现**：对含 `@repr(C) pub struct Node { pub x: i32 }` 与 `pub fn f(p: raw Node) -> i32 { return p.x }` 的单文件执行 `node compiler/src/jenny.ts check --allow-vnext <file.jn>`（期望报 `E0339`，`develop` `2fac4229` 实测 0 诊断）
- **修法 / 关闭条件**：`S4.1a` 放开 `raw` / `raw(mut)` 门禁前，在 `member_access.ts` 将 `raw` / `raw(mut)` 纳入不自动脱壳构造器集合（仅查 `RawPtr` / `RawMutPtr` 内建方法闭集，内层成员一律报 `E0339` 并提示在 `mask [Unsafe]` 内使用 `p.read()`），补静态正反例语料后关闭（退役条件：`S4.1a` 关闭）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `T-20261206-p02v3-and-p39-proposals` 按 `P-02` 独立评审 Minor 5 核对最大号 `D384` 后登记；退役条件：`S4.1a` 关闭）

### D386

> **用户常量泛型结构体 `impl<T, const N: isize> S<T, N>` 实例方法在 `selectMethodSig` 未绑定 `const N` 返回 `null`，致 `ownership_checker` 全量漏检 `mut self` / `own self` / `FlowImpl`，`jrt` 触发 `[STALE_REF]` 与 `[READ_MOVED]`**

- **来源**：2026-12-06 `agy-code` 于 `T-20261206-p02v3-and-p39-proposals` 按 [`P-39`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) 独立评审 `M-1` 实测验证结构体版 `SmallVec<T, const N: isize>` 反例探针时在 `develop`（`2fac4229`）基线检出（核对最大号后登记）
- **归属**：`compiler/src/verify/borrow_cfg/types.ts`（`:1113` `selectMethodSig` 调用 `matchCorePattern(ms.target, new Set(ms.implTps), targetTy)` 时未覆盖 `const N` 常量泛型形参模式匹配，导致具体实例 `ConstBuf<i64, 4>` 对模式 `ConstBuf<T, N>` 匹配失败返回 `null`）与 `compiler/src/verify/ownership_checker.ts` `callApply`
- **运行违例**：是（默认模式 `jenny check` 0 诊断接受，`jenny run` 触发 `violation [STALE_REF]` 与 `violation [READ_MOVED]`）
- **现象**：定义 `pub struct ConstBuf<T: NonView, const N: isize> { backing: Vec<T> }` 及 `impl<T: NonView, const N: isize> ConstBuf<T, N>`（含 `clear(mut self)`、`consume(own self)`、`as_slice(self) -> []T { return self.backing.as_slice() }`）：① 对只读绑定 `val ro: ConstBuf<heap i64, 4>` 调 `ro.clear()` 漏报 `E0106`；② 连续两次调 `ro.consume(); ro.consume()` 漏报 `E0211` 与 `E0201`，`jrt` 报 `[READ_MOVED] 槽 ro 已移交`；③ 活跃切片 `val s = b.as_slice()` 期间调 `b.clear()` 再读 `*s[0]` 漏报 `E0202`（`FlowImpl` 因 `calleeKey`/`selectMethodSig` 为 `null` 未命中），`jrt` 报 `[STALE_REF] 切片视图的缓冲区已重新分配或释放`。去掉 `const N: isize` 后上述三类违例均准确静态报错
- **复现**：对上述最小 `ConstBuf<heap i64, 4>` 探针运行 `node compiler/src/jenny.ts check`（实测 0 诊断）与 `node compiler/src/jenny.ts run`（`develop` `2fac4229` 实测触发 `violation [STALE_REF]` / `violation [READ_MOVED]`）
- **修法 / 关闭条件**：在 `borrow_cfg` 的 `MethodSig` / `matchCorePattern` 中将 `impl` 的 `const` 泛型形参一并纳入模式匹配绑定（并排查 `borrow_cfg` / `ownership_checker` / `effect_inferencer` 其余查 `implTps` 的入口），补齐常量泛型结构体上 `mut self`（`E0106`）、`own self`（`E0211`/`E0201`）与返回视图冻结（`E0202`）的正反例与执行测试，在 `C99-0` 及 `P39-1` 前清零
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-06 `agy-code` 于 `T-20261206-p02v3-and-p39-proposals` 修订 `P-39 v1.1` 反例探针实测发现，`develop` `2fac4229` 基线复现；须在 `C99-0` 及 `P39-1` 前清零）
  - → **已修，待独立验收**（2026-12-07 `agy-code`，`T-20261207-pre-c99-red-majors`：根本解决——`core/types.ts` 增 `CoreType { kind: "const" }`，`borrow_cfg/build.ts` 停止剥离 `TypeConstArg` 与 `isConst` 并统一 `coreImplId` 约束后缀，`effect_inferencer.ts` 同步位置对齐与 `unifyImplTarget` 常量匹配，补 `E0106-N104/N105/P30`、`E0201-N86`、`E0202-N155/N156/N157/P33`、`flow_summary_tests` T63 与 `exec_tests` 回归）
  - → **已验收（根本，报告 2026-12-07_pre_c99_red_majors_acceptance.md）**（2026-12-07 `claude-acceptance`，验收提交 `9c64a7ea`；报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)：留出探针 K01–K17 新侧全部报期望码、撤回变异 V2 杀伤 5 条语料）

### D387

> **返回独占视图（`mut []T` / `mut dyn`）的函数带 `ensures` 后置契约子句时，`jrt` 在退出契约作用域时提前弹出返回切片的独占借用标签，误报 `EXCLUSIVE_VIOLATION`**

- **来源**：2026-12-06 `agy-code` 于 `T-20261206-p02v3-and-p39-proposals` 实测 `SmallVec` `pub fn as_mut_slice(mut self) -> mut []T ensures true` 探针时在 `develop`（`2fac4229`）基线检出
- **归属**：`compiler/src/backend/js/gen.ts`（带 `ensures` 函数的返回值临时作用域封装）与 `compiler/runtime/jrt.ts`（`exit` 对返回值携带的独占借用标签未豁免弹出）
- **运行违例**：否（合法程序在 `jrt` 误触发假故障 `EXCLUSIVE_VIOLATION`，无内存损坏；去掉 `ensures` 子句后 `check` 与 `run` 均通过）
- **现象**：`pub fn as_mut_slice(mut self) -> mut []T ensures true { return self.backing.as_mut_slice() }` 通过 `jenny check`（0 诊断），但调用方写 `val ms: mut []i64 = b.as_mut_slice(); ms[0] = 99` 时，`jenny run` 在 `ms[0] = 99` 处报 `fault EXCLUSIVE_VIOLATION: 经已释放的独占借用标签 #1 执行读访问`——`ensures` 包装块退出时将刚赋给返回值的独占标签提前释放了
- **复现**：对含 `pub fn as_mut_slice(mut self) -> mut []T ensures true { return self.v.as_mut_slice() }` 的结构体调用 `val ms = x.as_mut_slice(); ms[0] = 1` 执行 `node compiler/src/jenny.ts run`（期望 `pass`，`develop` `2fac4229` 实测报 `EXCLUSIVE_VIOLATION`）
- **修法 / 关闭条件**：在 `gen.ts` / `jrt.ts` 处理带 `ensures` 函数的返回路径时，与普通无 `ensures` 函数返回路径保持一致，保留返回独占视图所携带的活跃借用标签并移交给调用方接收槽；补 `ensures` + `mut []T` / `mut dyn` 返回值读写正例回归后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `agy-code` 于 `T-20261206-p02v3-and-p39-proposals` 实测发现，`develop` `2fac4229` 基线复现）
  - → **已修，待独立验收**（2026-12-07 `agy-code`，`T-20261207-pre-c99-red-majors`：根本解决——`jrt.ts` `Cell` 增只读标志 `preserveExcl` 使 `exit`/`discardScopesAndTempsTo` 对 `ensures` `"result"` 观察槽保留返回值的独占标签（失败拆栈仍由 `abortReturnOnFault` 统一释放），`gen.ts:2683` 透传 `preserveExcl = true`，补 `E20` / `E18` 正反与零泄漏回归）
  - → **已验收（根本，报告 2026-12-07_pre_c99_red_majors_acceptance.md）**（2026-12-07 `claude-acceptance`，验收提交 `9c64a7ea`；报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)：留出探针 R01 新侧 11/11 通过（基线 4/11）、撤回变异 V3 杀伤 exec #200 与 jrt #145；`ensures` 直接读宿主的另一形态登记为 `D394`）

### D388

> **`??` 左侧为全字面量二元算术、右侧为浮点字面量时进 `f64` 去向零诊断放行，`jrt` illtyped**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 返工复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/V01_coalesce_lit_binary_float.jn`）
- **归属**：`compiler/src/verify/decl_check/`（`??` 壳：左侧非可空字面量算术的定型与右侧浮点合流）
- **运行违例**：是（类型层：`check` 接受、`jrt` 报 `illtyped`）
- **现象**：`fn h() -> f64 { return (1 + 1) ?? 2.5 }` 与 `return (1 << 1) ?? 2.5` 零诊断，`jenny run` 报 `illtyped  jrt：int 不能定型为 f64`；`return 1 ?? 2.5`、`return (if true { 1 } else { 2 }) ?? 2.5` 可执行通过；`return x ?? 2.5`（`x: i64`）报 `E0345`
- **复现**：merge-base `23dbe008` 与 `T-20261205-slice-c-2-literals-shells` 待验树 `d01a29f7` 两侧相同
- **修法 / 关闭条件**：`??` 左侧算术结果与整体去向的定型须一致（左侧字面量算术若定型为整数，则整体与右侧浮点按 `R02 §1.1` 合流规则拒绝；若随期望定型为 `f64`，则写入 Core 的类型须同为 `f64`），补 `check` 反例或可执行正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 返工复核检出；基线既有，与切片 C-2 移位根因独立，不计入本单 `soundness_defects`）

### D389

> **字面量移位 `1 << x`（`x` 非字面量）在无期望元组分量 / 数组元素位误报 `E0348`**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 返工复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/V02_shift_var_amount_tuple.jn`）
- **归属**：`compiler/src/verify/decl_check/`（无期望容器字面量里的移位定型）
- **运行违例**：否（合法程序被拒，能力缺口）
- **现象**：`return (1 << x, 2).p0`、`return [1 << x][0]`（`x: i64`）报 `E0348_TYPE_NOT_PROVABLE`；`(1 << 3, 2).p0`、`(x << 1, 1 << 1).p1`、`(1 << x).as<i64>()`、`val y: i64 = 1 << x` 均正常
- **复现**：merge-base `23dbe008` 与待验树 `d01a29f7` 两侧相同（`(1 << x).as<i64>()` 在基线也报 `E0348`，待验树已通过）
- **修法 / 关闭条件**：无期望元组 / 数组元素位的字面量左操作数移位按左操作数自然型定型，补正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 返工复核检出；基线既有误拒，不计入本单 `soundness_defects`）

### D390

> **移位量为含浮点字面量的 `if`/`match` 壳时报 `E0345` 而非 `E0313`（诊断码漂移）**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 二轮复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T01`–`T04`）；用户决策 Q2 选 A：本单收尾，登记留切片 C 后续单
- **归属**：`compiler/src/verify/decl_check/solver.ts` `solveBinaryOperandsInfer`（移位量只在右操作数直接是浮点字面量时留空交 `litRangeCheck` 报 `E0313`，按 `literalFamily` 语法形状判断，壳包起来不生效）
- **运行违例**：否（程序仍被拒，仅诊断码与条数不同）
- **现象**：`return 1 << (if x > 0 { 2.5 } else { 1.5 })`、`1 << (match …)`、`x << (if … { 2.5 } else { 1 })`、`(1 << (if …), 1).p1` 报 1 条 `E0345`；merge-base `23dbe008` 对每个浮点字面量叶子各报 1 条 `E0313`。直接写法 `1 << 2.5`、`1 << -2.5`、`1 << (2.5)`、`1 << (o ?? 2.5)`、`x << 2.5` 已报 `E0313`
- **复现**：`bash docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_probes/run.sh <仓库根> docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T0[1-4]*.jn`（切片 C-2 首轮 `d7848fb8` 起即如此）
- **修法 / 关闭条件**：不论右操作数语法形状，统一把整数期望下推给移位量（与基线一致），由浮点字面量叶子按 `R02 §1.1` 第 4 条报 `E0313`，去掉按 `literalFamily` 判断的形状补丁；补 `if`/`match` 壳移位量语料锁，探针 `T01`–`T04` 符合后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 登记；本单引入的非健全性码漂移，用户决策 Q2 选 A 同意本单收尾、留切片 C 后续单）

### D391

> **泛型枚举单元变体两侧都无类型来源时作比较操作数零诊断放行（`Opt.N == Opt.N`）**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-3-single-pass-inst` 独立验收写留出探针检出（报告 [`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md)，探针 `docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c11_enum_cmp_undet.jn`）；merge-base `019fed60` 基线副本实测同样零诊断
- **归属**：`compiler/src/verify/decl_check/check.ts` `checkRulesAt` 的 `FieldExpr` 泛型单元变体分支（只在有期望类型时写 `e.inst.ctor`，无期望时既不写也不报未定）与比较运算操作数定型
- **运行违例**：否（误收；`jrt` 按变体标签比较可跑通，未见内存后果）
- **现象**：`enum Opt<T> { S(T), N }`，`fn f() -> bool { return Opt.N == Opt.N }` 零诊断；同一程序里 `P.A(0) == P.A(0)`（`enum P<T> { A(i64), B(T) }`，`T` 同样无来源）与 `g(Opt.N)`（`fn g<T>(o: Opt<T>)`）均报 `E0345`“存在始终未定的类型形参”，口径不一致
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c11_enum_cmp_undet.jn`
- **修法 / 关闭条件**：泛型单元变体在无期望、对侧也定不出属主实参时与元组变体同规报 `E0345`；补 `spec_corpus` 反例与对照正例（一侧已标注 `val a: Opt<u8> = Opt.N`，`a == Opt.N` 合法）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 登记；基线既有，与本单 `D347` 的 `null` 实参自绑定根因不同路径，不计入本单 `soundness_defects`）

### D392

> **非可空实参进泛型 `T?` 形参、调用结果无期望时绑不出 `T`（`wrap(q) == null`）**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261205-slice-c-3-single-pass-inst` 返工复核写留出探针检出（报告 [`2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md)，探针 `docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r07_nonnull_arg_into_nullable_param.jn`、`r08_nonnull_arg_dict_run.jn`、`r06_fwd_tp_nonnull.jn`）
- **归属**：`compiler/src/verify/decl_check/operators.ts` `instantiateSig` 第 3 步（按实参合一）：形参模式 `T?`、实参静态类型 `i64`（或调用方形参 `K`）时 `unifyForParam` 不穿过可空提升绑定 `T`，只有期望类型（第 2 / 3′ 步）能补
- **运行违例**：否（merge-base 上为“检查器放行、`jrt` 失败关闭”：`r08` 被调体用 `sizeof<T>()` 时运行期 `unrunnable`“类型字典 T 求不出 size”，说明放行靠的是占位字典；本单起改为编译期拒绝）
- **现象**：`fn wrap<T>(x: T?) -> T?`，`q: i64`，`wrap(q) == null`、`if wrap(q) == null`、`fn fk2<K>(a: K) -> bool { return wrap(a) == null }` 报 `E0345`“存在始终未定的类型形参”，`wrap(q) ?? 0` 与 `(wrap(q) ?? 1) + 1` 报 `E0348`；有期望的 `val r: i64? = wrap(q)` 与 `q: i64?` 实参均正常。merge-base `e5a752f3` 全部零诊断（经 `D347` 同一占位自绑定机制）；`mk(own a).v`（`a: K` 进 `T?`，`r06`）merge-base 也报 `E0345`
- **复现**：`bash docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/run_probes.sh <仓库根> <基线根> docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r0[678]*.jn`
- **修法 / 关闭条件**：`instantiateSig` 按实参合一时，实参类型 `A`（非可空）对形参模式 `T?` 按值提升合一出 `T = A`（与 `R02` 隐式 `T → T?` 提升、`R03 §3.5` 第 3 条一致）；`r07` 全部零诊断、`r08` 零诊断且实跑 `pass`、`r06` 零诊断；补 `spec_corpus` 正例；`null` 实参仍按 `D122` 不参与（`D347` 反例不回退）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；推断缺口基线既有（merge-base 靠占位自绑定掩盖，属 `D347` 同一漏洞的副作用），本单关 `D347` 后显形为失败关闭的误拒，不计入本单 `soundness_defects`）

### D393

> **逐层二元求解对左深链重复收集整棵左子树，纯字面量深链与带错深链检查耗时超线性**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261205-slice-c-4-explicit-stack-perf` 独立验收写留出探针检出（报告 [`2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md`](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)；探针 `docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/` 的 `d02`/`d03`/`d17` 与 `decl_only.ts`）
- **归属**：`compiler/src/verify/decl_check/check.ts` `checkBinaryExprRules` → `resolveBinaryOperands` → `solver.ts` `solveBinaryOperandsInfer` → `collectExprInfer`/`collectIter`：左深链每一层二元节点各自新开一次求解、把整棵左子树重新收集一遍（每层 $O(L)$），收集叶子时 `synthLeaf` → `synth` 对推不出（`null`/`OPAQUE`）或已报错的子树不进 `synthMemo`，左脊再求一遍（每层再乘 $O(L)$）
- **运行违例**：否（结论与基线一致，只是耗时）
- **现象**（`decl_only.ts` 只跑 `checkDeclRules`，同机实测）：纯字面量加法链期望 `u8`、末位 `300`（`d03`）300 项 6.6s / 900 项 191s（merge-base `2b3969a7` 0.40s / 3.8s）；末位 `1.5` 期望 `i32`（`d02`）300 项 7.5s / 900 项 227s（基线 0.48s / 3.8s）；不带错的纯字面量链 50 / 100 / 200 项 35ms / 231ms / 1.6s（基线因 `depth > 24` 截断误报 `E0348`，不可比）；带错字段链 `n.next.v + …`（`d17`，每项报 `E0345`）300 项 33s / 900 项 951s（基线 12.7s / 127s，基线本身已超线性）。变量链 `a + … + a`、合法方法链/字段链不受影响（`E38` 均下降）
- **复现**：`node docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/decl_only.ts <树根> docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/d03_lit_u8_overflow_300.jn`
- **修法 / 关闭条件**：左深链按语句只收集、求解一次（设计卡 §3.7“`SolveSession` 按语句创建”的原意），或让逐层求解复用下层已求出的结果，使纯字面量深链与带错深链检查耗时近线性；补 `E38` 型耗时探针（纯字面量深链 + 带错深链各一条）锁住
- **状态轨迹**：
  - 开放（⚪ 结构债，2026-12-07 `claude-acceptance` 登记；逐层重解是切片 C-2/C-3 既有结构，基线带错字段链已超线性；纯字面量链在基线被 `depth > 24` 截断掩盖（快但误报 `E0348`），C-4 按交接单去掉截断后显形；不影响 `D139` 关闭）
  - **已修，待独立验收**（2026-12-09 `T-20261209-ref-4a-d393-solver-linear` / `Ref-4a`：落盘 P1 `VarIdList` $O(1)$ 拼接树、P2 `synthMemo` 缓存非壳无诊断 `null`/`OPAQUE` + `probeSpineMemo` + `FC-R4A-5` `NewExpr` 失效护栏、P3 `extentMemo.binInfer` 精确 `BinInferSummary` 压缩 + `FC-R4A-1` 逃逸断言、P4 9 位字面量掩码 `litFlagsOf`、P5 `probeRef` 二元链自底向上记忆化、P6 `diagIdx` $O(\log D)$/`O(1)` 诊断索引；`decl_only` 900 项 `d02`/`d03`/`d17`/`lit_ok`/`lit_shift`/`vec_err` 全部压至 18–36ms（线性级，零爆栈），`E38` 新增 `lit_u8_ovf450` 与 `err_field300` 两条报错深链常驻回归锁 5/5 通过，`E47` 51/51 通过，`solver_diff` 全集 0 差异）
  - → **已验收（根本，报告 2026-12-09_ref_4a_d393_solver_linear_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 返工复核：实现与 merge-base 逐节点等价，`N = 900` 深链 34–152ms，`E38` 组合撤回变红；返工补齐 `E47` #52 / #53 锁 `probeRef` 记忆化右操作数分支与 `lastGatedOwner` 还原，撤回变异 3 / 3 精准变红）

### D394

> **返回独占视图的函数在 `ensures` 中直接读宿主（未经 `old`）：`check` 零诊断、`jrt` 报 `EXCLUSIVE_VIOLATION` 冲突读**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-pre-c99-red-majors` 独立验收写 `D387` 留出探针检出（报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)，探针 [`d387/R03_ensures_reads_host_D394.jn`](../tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d387/R03_ensures_reads_host_D394.jn)）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`ensures` 子句未按活跃的 `result` 独占借用做冲突检查），或 `compiler/src/backend/js/gen.ts` + `compiler/runtime/jrt.ts`（契约求值期对宿主读的标签口径）——取哪一侧取决于规范裁定
- **运行违例**：是（检查器接受的程序在 `jrt` 报 `EXCLUSIVE_VIOLATION`；契约只读、无写入，无实际内存损坏）
- **现象**：`pub fn ms(mut self) -> mut []i64 ensures result.len() == self.v.len() { return self.v.as_mut_slice() }` 与自由函数 `fn free_ms(mut v: Vec<i64>) -> mut []i64 ensures result.len() == v.len()` 均 `check` 零诊断；调用后 `jrt` 报 `fault EXCLUSIVE_VIOLATION: 宿主载体（buf）在活跃独占标签 #1 存活期发生冲突读访问`（位置在 `ensures` 读宿主处）。同样的读写在函数体内（`val r: mut []i64 = self.v.as_mut_slice(); assert(r.len() == self.v.len()); return r`）被检查器以 `E0106`“位置 self 正被独占视图 r 借用，借用期禁只读访问”拒绝。改写为 `ensures result.len() == old(self.v.len())` 则 `check` 与 `run` 均通过
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d387/R03_ensures_reads_host_D394.jn --fn method_form`（及 `--fn free_form`）；merge-base `6c8cd984` 与验收提交 `9c64a7ea` 两侧输出一致
- **与 `D387` 的关系**：`D387` 是 `ensures` 作用域退出时提前释放返回值的独占标签（报“经已释放的独占借用标签”），已由 `preserveExcl` 修复；本条是 `ensures` 求值期间返回值标签仍活跃（正确），而契约表达式读了被它独占借用的宿主（报“活跃独占标签存活期发生冲突读访问”），撤回 `preserveExcl` 前后表现相同，根因独立
- **修法 / 关闭条件**：先请用户裁定 `R05 §2.2` 口径——`ensures` 中直接读被 `result` 独占借用的宿主是否合法：若不合法，检查器在 `ensures` 子句上按活跃 `result` 独占借用报 `E0106`（或 `E0202`）并在修复建议里指向 `old(...)`；若合法（契约观察视作只读快照），`jrt` 在契约求值期豁免该读冲突。补正反例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；merge-base `6c8cd984` 基线 1:1 复现，非本单引入，与 `D387` 根因独立；规范未写明口径，修前须用户裁定）
  - → **已拍板（2026-12-10 用户裁定选 B：契约纯观察豁免）**：出口 `ensures` 与 `invariant` 契约求值属纯只读逻辑观察，在活跃 `result` 独占借用尚未交回调用方期间允许对宿主执行只读访问（`jrt.ts` 仅当 `contractReadDepth > 0 && mode === "read"` 时豁免活跃独占读冲突，仍严拦 `!accessTag.alive` 失效读与一切写访问；`gen.ts` 包裹出口 `invariant`/`ensures` 求值块；前端与 C99 0 改动）；落地时按铁律 3 同批补写 `R05 §2.2`、实现 `jrt`/`gen` 并补齐正反例语料与双后端回归锁

### D395

> **具体常量 `impl<T> CB<T, 4>` 经具名常量 / 括号常量表达式实参调用误报 `E0339`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-pre-c99-red-majors` 独立验收写 `D386` 留出探针检出（报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)，探针 [`d386/K10b_concrete_const_impl_expr_arg.jn`](../tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10b_concrete_const_impl_expr_arg.jn)、[`d386/K10c_concrete_const_impl_named.jn`](../tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10c_concrete_const_impl_named.jn)）
- **归属**：`compiler/src/verify/decl_check/` 方法查找的 impl 目标覆盖判定（报错消息已把 `K` 显示为 `4`，但覆盖判定仍未命中具体常量 impl 目标）
- **运行违例**：否（误拒合法程序）
- **现象**：`impl<T: NonView> CB<T, 4> { pub fn clear(mut self) }`；`var b: CB<i64, K> = …; b.clear()`（`const K: isize = 4`）或 `CB<i64, (2 + 2)>` 报 `E0339`“类型 `CB<i64, 4>` 没有方法 `clear`（已声明的 impl 目标不覆盖本实例）”；字面量实参 `CB<i64, 4>` 正常解析到该方法
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10c_concrete_const_impl_named.jn`（探针为只读绑定调 `mut self`，期望只报 `E0106`，实得 `E0106` + `E0339`）；merge-base `6c8cd984` 与验收提交 `9c64a7ea` 两侧输出一致
- **修法 / 关闭条件**：impl 目标覆盖判定对常量实参按求值后的值比较（与 `post_inst` / 单态化的常量求值共用一个入口）；同步核对 `borrow_cfg` 的 `CoreType { kind: "const" }` 规范键（`constExprKey` 目前按语法拼键，`K` 与 `4`、`(2 + 2)` 与 `4` 不等），避免 decl_check 修好后 `borrow_cfg` 方法选择返回 `null` 静默跳检；补具名常量 / 括号表达式正反例后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；merge-base `6c8cd984` 基线 1:1 复现，非本单引入，误拒非健全性）

### D396

> **经类型别名写固有 `impl`：`check` 零诊断放行，调用时 `jrt` 报 `illtyped`“未定义的方法”**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-spec-gaps-g38-g47-g53-g54` 独立验收写 `G-54` 留出探针检出（报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md)，探针 [`run_probes.mjs`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs) `D04`–`D13`）
- **归属**：`compiler/src/verify/decl_check/`（固有 `impl` 目标未展开类型别名，绕过 `R03 §1.1` 第 2 条内建名义类型孤儿规则 `E0513` 与原语 / 切片固有 `impl` 的 `E0105`）与 `compiler/src/backend/js/gen.ts`（方法按别名名登记，运行期按实际类型键查找不到）
- **运行违例**：**是**（类型：检查器接受的程序在 `jrt` 报 `illtyped`）
- **现象**：`type V = Vec<i64>\nimpl V { fn n(self) -> i64 { return 7 } }\nfn main() -> i64 { val v: Vec<i64> = Vec.new(); return v.n() }` `check` 零诊断，`run --fn main` 报 `illtyped  jrt：未定义的方法 vec.n`；`type I = i64`（`int.n`）、`type MS = mut []i64`（`view.n`）、用户结构体别名 `type A = S; impl A { fn n }`（`rec.n`）同样；只声明不调用时 `type S = []i64`、`type Sx = str`、`type MS = mut []i64` 的固有 `impl` 均零诊断。直接写 `impl Vec<i64> { }` 报 `E0513`，`impl []i64 { }` / `impl mut []T { }` 报 `E0105`
- **复现**：`node docs/tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs <树根> --only=D1`（`D11`/`D12`/`D13` 带 `run`）；基线 `62824177` 与验收提交 `cd84e9f8` 两侧输出一致
- **修法 / 关闭条件**：先请用户裁定别名目标的口径——用户结构体别名的固有 `impl` 是否合法（合法则 `gen` 按展开后的类型键登记方法）；别名指向内建名义类型时按展开后报 `E0513`；指向原语 / 切片 / `str` 时报什么码（`E0105` 是解析期码，别名路径已过解析）。检查器与 `gen` 同一入口展开别名，补正反例语料后关闭
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-07 `claude-acceptance` 登记；基线 `62824177` 1:1 复现，非本单引入，与 `G-54` 直接写法的诊断码根因独立；别名指向内建 / 原语时的诊断码规范未写，修前须用户裁定）
  - → **已修，待独立验收**（2026-12-08 `agy-code`，`T-20261208-pre-c99-3-red-majors` 代码提交 `033ccf36`；按用户 2026-12-08 方案 A1 根本解决：新增 `sema/type_subst.ts` `resolveImplTargetType` 唯一入口覆盖 `resolver`/`package`/`check_file`/`decl_index`/`decl_rules`/`ctfe`/`bounds`/`borrow_cfg`/`effect_inferencer`/`gc_cycle_graph`/`lower/*`/`js/gen`/`c99/context` 全 16 处 + `arena_elide.ts` 复用注入回调及 FC-19 失败关闭，并同步 `R03 §1.1` 与 `R15` `E0513`/`E0516`；`E0513` 19/19、`E0516` 9/9、`E0317` 42/42、`jrt_tests` 146/146、C99 `D17` 及 `run_probes.mjs --only=D`（`D04`–`D09`/`D11`/`D12`=`E0513`，`D13`=`-` 且 `jrt` 1/1）全通，撤回变异 M4/M5 均杀伤）
  - → **已验收（根本，报告 2026-12-07_pre_c99_3_red_majors_acceptance.md）**（2026-12-08 `claude-acceptance`：`run_probes.mjs --only=D` 复跑与留出探针 `d396/` 本地 / 两级别名 / `Ordering` / `Range<i64>` / `gc S` / `S?` / 成员导入 + `.jni` 配对 `impl A`（含 `@operator`）/ 用户泛型具体实例别名 / `enum` 别名关联函数与常量，报码与直接写法一致，`jrt` 与 C99 正例全过；撤回 `decl_rules.ts` 展开后 `E0513`/`E0516`/`E0317` 语料 57/70、撤回 `gen.ts` `implOwner` 展开后 `jrt_tests` 别名 `mut self` 消除锁与留出正例变红。遗留：C99 经别名名作路径头访问关联函数 / 常量另登 `D407`，`impl Trait for 别名` 方法签名写展开类型误报 `E0511` 另登 `D408`，均基线既有）

### D397

> **语句临时值类型含同名泛型不同实参时漏登记用户 `drop` 临时值：接受后运行 `STALE_REF`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-0-abi-lower` 独立验收时，在 `/tmp` 副本对 `containsUserDrop` 做新旧实现并跑插桩对比时检出（报告 [`2026-12-07_c99_0_abi_lower_acceptance.md`](../tests/2026-12-07_c99_0_abi_lower_acceptance.md)，探针 [`d397_*`](../tests/2026-12-07_c99_0_abi_lower_acceptance_probes/)）
- **归属**：`compiler/src/verify/ownership_checker.ts` `containsUserDrop`（基线 `:3568`，`R08 §3.4` 第 9 条“语句临时值”）
- **运行违例**：**是**（内存：检查器接受的程序在 `jrt` 报 `STALE_REF`）
- **现象**：`struct Fo<T> { v: T }`，`W<S>` 带用户 `drop` 且 `S` 含视图；`val k: i64 = u2(mk2(a.as_slice())) + kv(own a)`，其中 `mk2` 返回 `(Fo<i64>, Fo<W<S>>)` 或含这两个字段的结构体。旧实现递归时把 `name:Fo` 放进共享 `seen`，第二个 `Fo<W<S>>` 直接返回 `false`，语句临时值未登记，`kv(own a)` 不报 `E0202`，语句末析构 `W` 时读已释放的 `a`。元组项顺序互换（`(Fo<W<S>>, Fo<i64>)`）则基线正常报 `E0202`。嵌套 `W<W<Res>>` 同样漏判（回归插桩记录 1 处，未致结果变化）
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/d397_tuple_same_generic.jn --fn f`（基线 `280bfdbd`：`STALE_REF`；待验 `2f953796`：`E0202`）
- **修法 / 关闭条件**：本单 `D343` 收口后 `containsUserDrop` 委托 `sema/drop_eff.ts` `hasStructuralUserDrop`，防环键为“声明键 + 实参”并沿展开链传递，已不再漏判；关闭条件为本单返工在 `E49`（或语料）补上 `d397_tuple_same_generic` / `d397_struct_same_generic` 端到端拒绝断言并经独立验收
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-07 `claude-acceptance` 登记；merge-base `280bfdbd` 基线复现，非本单引入；本单分支已顺带消除，待补回归锁后随本单验收关闭）
  - → **已修，待独立验收**（2026-12-07 `agy-code` 随 `T-20261207-c99-0-abi-lower` 返工在 `E49` T04 补齐 `d397_tuple_same_generic.jn` 与 `d397_struct_same_generic.jn` 端到端 `E0202` 回归锁及 `(Fo<i64>, Fo<Res>)` / `W<W<Res>>` / `(Fo<i64>, Fo<gc Res>)` `structuralUserDrop` 单测）
  - → **已验收（根本，报告 2026-12-07_c99_0_abi_lower_acceptance_rework.md）**

### D398

> **布局求值防环键按书写路径拼接，同名异源类型碰撞导致 `sizeof` 错误**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-0-abi-lower` 返工复核时，针对返工改动的 `layoutInstKey`（路径改唯一名）做同名异源留出探针检出（报告 [`2026-12-07_c99_0_abi_lower_acceptance_rework.md`](../tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md)，探针 [`samename_sizeof/`](../tests/2026-12-07_c99_0_abi_lower_acceptance_probes/samename_sizeof/)）
- **归属**：`compiler/src/sema/type_id.ts` `layoutInstKey`（基线 `TypeName` 分支用 `t.path.join(".")` 拼键）
- **运行违例**：否（`jrt` 无内存违例，但 `sizeof` / `alignof` 结果与 `R02 §4` 不符；`C99` 后端按此布局发射时会成为越界源）
- **现象**：依赖包 `pb` 声明 `pub struct Node { pub v: i64, pub w: i64 }` 与 `pub struct Wrap { pub n: Node }`；主包声明同名 `struct Node { inner: pb.Wrap, k: u8 }`。求主包 `Node` 布局时 `seen` 放入 `Node<>`，展开到 `pb.Wrap.n` 时它的书写路径也是 `Node`，键相同被当成递归，按指针 8B 计，`sizeof<Node>()` 得 16（正确为 24）
- **复现**：`cd docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/samename_sizeof && node <树>/compiler/src/jenny.ts run case.jn --fn f`（merge-base `280bfdbd`、首轮 `2f953796`：`assert 失败 @case.jn:8:3`；返工 `b22ab8e5`：`pass`）
- **修法 / 关闭条件**：`T-20261207-c99-0-abi-lower` 返工把防环键统一为 `namedInstKey`（唯一名 + 实参），已消除；关闭条件为在语料或 `E49` 补同名异源 `sizeof` 正例回归锁（结构体与枚举各一）并经独立验收
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-07 `claude-acceptance` 登记；merge-base `280bfdbd` 基线复现，非本单引入；本单返工已顺带消除，缺回归锁，待后续补锁后关闭）
  - → **已修，待独立验收**（2026-12-07 `agy-code`，`T-20261207-c99-2a-codegen-core`，提交 `94a92e66` / `b4bf8461`：在 `E49` `T08` 补齐跨包同名异源 `struct`/`enum` 布局 + 64/32 位真 C11 `_Static_assert` 回归锁，并通过 M4 撤回变异检出验证）
  - → **已验收（根本，报告 2026-12-07_c99_2a_codegen_core_acceptance_rework2.md）**（2026-12-07 `claude-acceptance`，`T-20261207-c99-2a-codegen-core` 第 2 轮复核：`E49` `T08` 跨包同名异源 struct/enum 布局锁，首轮撤回变异 MC（`namedInstKey` 退回短名）精准变红；`T08` 与 `sema/type_id.ts` 此后未改动，主控 `E49` 9/9 通过）

### D399

> **结构体与同名枚举变体并存时，记录模式头被按枚举变体解析**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H01_record_pat_collision/`、`H02_xmod_record_pat_collision/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)）
- **归属**：检查器模式类型头解析（裸 / 模块限定的记录模式头先按同名枚举变体查找，未按 R01 §4.1“含 `.` 的才是变体路径、变体模式写 `E.A { .. }`”解析）
- **运行违例**：否（无内存 / 类型违例；误放行程序在 `jrt` 与 C99 上走不同分支）
- **现象**：① `struct R { a: i64 }` + `enum E { R { b: bool }, S }`，`match e { R { b } -> .. }`（`e: E`）零诊断（`h06.jn`）；无撞名时同写法 `e is R { a: 5 }` 正确报 `E0345`（`h05.jn`）；② 模块 `m1` 同时声明 `pub struct R { a, b }` 与 `pub enum E { R { a } }`，对 `m1.R` 值写 `m1.R { a, b }` 误报 `E0345`“模式 `m1.R` 的类型 `E` 与被测值类型 `m1.R` 不相容”与 `E0319`
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/H01_record_pat_collision && node <树>/compiler/src/jenny.ts check h06.jn`（应报 `E0345`，实为零诊断）；`cd ../H02_xmod_record_pat_collision && node <树>/compiler/src/jenny.ts check src/main.jn`（应零诊断，实报 2 错误）
- **关联**：本单 `gen.ts` `resolveStructRecordPatName` 对裸 `R { .. }` 改按结构体解析（与规范一致），被①误放行的程序（`h01.jn`、`h04.jn`、`h06.jn`）在 `jrt` 上走结构体分支（断言失败），C99 按被测值类型走变体分支（通过）；基线 `jrt` 走变体分支。修好本条后这类程序被拒，分歧随之消失
- **修法 / 关闭条件**：检查器按规范解析记录模式头（无 `.` 的裸名与 `m1.R` 为类型路径，变体须 `E.R` / `m1.E.R`），`h06` 报 `E0345`、`H02` 零诊断；补语料正反例
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）

### D400

> **C99 后端：泛型自由函数以泛型结构体为形参时 `LAYOUT_UNRESOLVED`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H07_generic_fn_generic_struct_c99/gp2.jn` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)）
- **归属**：`compiler/src/backend/c99/`（泛型自由函数单态化后形参 / 返回类型未代换即求布局）
- **运行违例**：否（失败关闭，`jrt` 正常）
- **现象**：`struct Pair<T> { a: T, b: T }`；`fn first<T>(p: Pair<T>) -> T { return p.a }`；`first(Pair { a: 2, b: 5 })` 在 `run --backend=c99` 报 `LAYOUT_UNRESOLVED`；同结构体的 `impl<T> Pair<T> { fn second(self) -> T }`（`gp3.jn`）正常
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/H07_generic_fn_generic_struct_c99 && node <树>/compiler/src/jenny.ts run gp2.jn --backend=c99 --all`
- **修法 / 关闭条件**：泛型自由函数实例化时对形参 / 返回类型按实例实参代换后再求布局；补 `E49` 回归
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-07 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）


### D401

> **C99 后端：泛型枚举具体实例 `LAYOUT_UNRESOLVED`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 返工复核留出探针 `RW03_generic_enum_c99/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md)）
- **归属**：`compiler/src/backend/c99/`（泛型枚举实例的载荷布局求值）
- **运行违例**：否（失败关闭，`jrt` 正常）
- **现象**：`enum Op<T> { Has { v: T }, No }`；`fn wrap(a: i64) -> Op<i64> { return Op.Has { v: a } }`；`fn opv(o: Op<i64>) -> i64 { match o { .. } }`，`run --backend=c99` 报 `LAYOUT_UNRESOLVED`；跨模块写法同样失败
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW03_generic_enum_c99 && node <树>/compiler/src/jenny.ts run genum.jn --backend=c99 --all`
- **修法 / 关闭条件**：泛型枚举实例按实参代换后求载荷布局；补 `E49` 回归（单模块与跨模块各一）
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-07 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）

### D402

> **C99 后端：可空模式 `own` 绑定转移后源槽二次释放**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 第 2 轮返工复核留出探针 `RW06_nullable_own_move/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework2.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)）
- **归属**：`compiler/src/backend/c99/`（可空值模式 `some(x)` / `some(own x)` 绑定被 `own` 转交后，被测可空槽的存活标记 / 影子槽未随之失效）
- **运行违例**：是（`String`：ASan `heap-use-after-free`；`gc`：运行时 `gc double release on DEAD object`）
- **现象**：`val o: String? = String.from_str("ab")`；`if o is some(own x) { r = takes(own x) }`（`q1.jn`）与 `some(x)` 写法（`q2.jn`）在 `run --backend=c99 --sanitize=address,undefined` 报 `heap-use-after-free`；`val o: gc? Node = mk(5)`；`if o is some(x) { r = sink(own x) }`（`o1.jn`）与 `some(own x)`（`o3.jn`）在 `run --backend=c99` 报 `gc double release on DEAD object at <drop>`，压力档报 `GC_AUDIT_DANGLING_ROOT`（`RW07_shadow_plan_matrix/one_opt.jn`）。`peek(x)`（`o2`）、先绑到 `val y: gc Node = x` 再 `own y`（`o4`）、`String` 绑定转入 `val`（`o5`）、`heap? Node`（`q3`）均正常；检查器零诊断，`jrt` 全部通过
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW06_nullable_own_move && node <树>/compiler/src/jenny.ts run q1.jn --backend=c99 --fn main --sanitize=address,undefined`；`node <树>/compiler/src/jenny.ts run o1.jn --backend=c99 --fn main`
- **修法 / 关闭条件**：可空模式绑定被 `own` 转交（含传参与 `own` 绑定）后，按 `lowerModuleGc()` / 所有权降级给出的转移点使被测可空槽失效（`_alive` 置假、`gc` 影子槽置 `NULL`），不在后端另做存活分析；`RW06` 全部探针在默认档、ASan、`--gc-audit=stress` 下通过且 `live_allocs=0`；补 C99 回归（`String?`、`gc?` 各一，`some(x)` / `some(own x)` 两种写法）
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-07 `claude-acceptance` 登记；`String` 形态 merge-base 基线副本 1:1 复现，非本单引入；`gc` 形态因基线 C99 不支持 `gc` 而无从对照，随本单出现）
  - 🔎 自检通过，待独立验收（2026-12-08 `agy-code`，`T-20261207-c99-2b-domains-modules` Q1=A 提交 `0af80d1b`：按 `R08 §4.1`/`§4.3` 分两条路径根治——`some(x)` 对 `SharedValue` 独立 retain 保活宿主、`some(own x)` 经 `gc_roots.ts` `nullifyPoints(own_move)` 统一失活宿主并清零影子槽，`D12` 覆盖 `String?`/`gc?`/`heap?`/`Result` 与四类控制流壳，`jrt` + C99 stress + ASan/UBSan 及 `RW06` 全部探针通过）
  - → **已验收（根本，报告 2026-12-07_c99_2b_domains_modules_acceptance_rework4.md）**（2026-12-08 `claude-acceptance`：`RW06`、`RW10` 的 D402 维度在 jrt / C99 默认 / 压力 / ASan 四档全过）

### D403

> **共用 GC 降级层：`gc` 右值临时值仅被取字段时漏发临时根**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 第 3 轮返工复核留出探针 `RW09_temp_field_operand/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework3.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)）
- **归属**：`compiler/src/backend/lower/gc_roots.ts`（`tempRootByExpr` 生产端：`FieldExpr` / 方法链的接收者是 `gc` 右值且其值只被读取时不登记临时根）
- **运行违例**：是（`jrt`：`GC_AUDIT_MISSED_ROOT`；C99 默认构建：`gc double release on DEAD object`，追踪式收集把未入根的临时值当垃圾清扫后，语句末再次释放）
- **现象**：`Node` 含 `gc? Node` 字段（可追踪）；`val a: i64 = mk(3).id + mk(4).id`（`u4.jn`）、`mk(3).id + peek(mk(4))`（`u6.jn`）、`mk(3).label.len() + mk(4).id`（`v03.jn`）、`if mk(3).id > 0 { a = peek(mk(4)) }`（`v04.jn`）在 `jrt` 默认档报 `GC_AUDIT_MISSED_ROOT`，C99 压力档同码；循环 400 次版本（`t01_binop.jn`、`t11_field_of_temp.jn`、`L03.jn`、`L04.jn`）C99 默认档报 `gc double release on DEAD object`。`peek(mk(3)) + peek(mk(4))`（`u5`）、`mk(3).get() + mk(4).get()`（`v02`）、分两条语句（`v05`）、`peek(mk(3)) + mk(4).id`（`v06`）均正常
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW09_temp_field_operand && node <树>/compiler/src/jenny.ts run u4.jn --fn main`（应通过，实报 `GC_AUDIT_MISSED_ROOT`）；`node <树>/compiler/src/jenny.ts run t01_binop.jn --backend=c99 --fn main`
- **修法 / 关闭条件**：`gc_roots.ts` 对在同一完整表达式内存活、且其后存在分配安全点的 `gc` 右值临时值（含仅作字段 / 方法接收者读取者）统一登记 `tempRootByExpr`；`RW09` 全部探针在 `jrt` 默认档与 C99 默认 / 压力 / ASan 档通过；`gc_lower_tests` 补计划锁，C99 对拍矩阵补二元操作数、条件、方法链三类位置
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-08 `claude-acceptance` 登记；`jrt` 漏根在 merge-base 基线副本 1:1 复现，降级层既有；C99 形态因基线 C99 不支持 `gc` 无从对照，随本单出现）
  - 🔎 自检通过，待独立验收（2026-12-08 `agy-code`，`T-20261207-c99-2b-domains-modules` Q3=A 提交 `58172055`：`gc_roots.ts` 沿 `walkExpr` 精确传播 `hasLaterSafepoint`，对跨后续安全点的匿名强 `gc` 临时宿主登记 `tempRootByExpr`，无后续安全点不增槽；`gc_lower_tests` 第 31 项（31/31）、`domains_modules_tests` `D14`（14/14）及 `RW09` 全部 12 探针在 `jrt --fn main --gc-audit=stress` 与 C99 默认/压力/ASan 档全通）
  - → **已验收（根本，报告 2026-12-07_c99_2b_domains_modules_acceptance_rework4.md）**（2026-12-08 `claude-acceptance`：`RW09` 与本轮 `RW11` 的 19 个位置（`n10` 按 `return own v` 改写版 `n10b` 计，原版命中 `D404`）四档全过；撤回 `FieldExpr` 宿主临时根后 `gc_lower_tests` #31 与 `D14` 变红。遗留：后续安全点为用户 `@operator("[]")` / `==` 调用时的判定缺口另登 `D406`）

### D404

> **C99 后端：`return` 局部可变 `Vec` 后二次释放**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)）
- **归属**：`compiler/src/backend/c99/`（`ReturnStmt` 对 `var` 局部 `Vec` 隐式移出时未清 `_alive`）
- **运行违例**：是（ASan `attempting double-free`；元素为 `gc` 时连带二次释放其元素）
- **现象**：`fn mkv(i: i64) -> Vec<i64> { var v: Vec<i64> = Vec.new(); v.push(i); return v }` 在 `run --backend=c99 --sanitize=address,undefined` 报 `attempting double-free`（`m3.jn`、`k2.jn`、`k4.jn`）；生成代码先把局部拷到返回临时值，再按 `s1_v_alive` 析构局部。空 Vec（`k1.jn`）、`val` 局部（`k3.jn`）、`return own v`（`m4.jn`）、`String` 局部加 `push_str`（`m7.jn`）正常；本轮 `RW11/n10_index_temp.jn` 因其 `mkv` 写法命中本条，改写为 `return own v` 后（`n10b`）四档全过
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW11_temp_field_matrix2 && node <树>/compiler/src/jenny.ts run m3.jn --backend=c99 --fn main --sanitize=address,undefined`
- **修法 / 关闭条件**：`return` 局部（含 `var`、写入过的容器）与 `return own` 走同一移出路径，返回后源槽失活；补 C99 回归（`Vec<i64>`、`Vec<gc T>`、`String`，`val`/`var` 各一）
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-08 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，C99-2a 既有，非本单引入）
  - → **已修，待独立验收**（2026-12-08 `agy-code`，`T-20261208-pre-c99-3-red-majors` 代码提交 `033ccf36`；根本解决：`emit_expr.ts` `consumeValOwnership` 对非 `SharedValue` 活局部统一失活 `sourceLocalAliveFlag` 并清零 `sourceLocalGcRootRef`，同源收口 `??`/`?`/`catch` 解包、`ToHeapDyn` 与 `emitBlock` `outerSlot` 复合根及 `never` 尾返；`domains_modules_tests` `D15`（含 ASan+UBSan、`live_allocs == 0`）与 `RW11/{m3,k2,k4}` C99 ASan 全通，撤回变异 M1 杀伤）
  - → **已验收（根本，报告 2026-12-07_pre_c99_3_red_majors_acceptance.md）**（2026-12-08 `claude-acceptance`：留出探针 `d404/` 5 个（移出后重赋值再移出、结构体字面量 / 元组、条件移出 + 用户 `drop`、`match` 臂尾返回 `Vec<gc T>` 与 `heap`、泛型方法 / 泛型函数循环内早退）四档全过、`live_allocs=0`，基线 5/5 报 ASan `heap-use-after-free`；撤回 `consumeValOwnership` 失活后 `D15` 与探针变红）

### D405

> **C99 后端：用户 `@operator` 方法调用失败关闭 `MONO_METHOD_NOT_FOUND`**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针 `RW12_user_op_safepoint/u_eq.jn` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)）
- **归属**：`compiler/src/backend/c99/`（单态化收集未登记经算符调用到达的 `impl` 方法）
- **运行违例**：否（失败关闭，`jrt` 正常）
- **现象**：`impl Key { @operator("==") pub fn eq(self, o: Key) -> bool }`、`impl Bag { @operator("[]") pub fn at(self, i: isize) -> i64 }`；`assert(k1 == k2)`、`assert(b[1] == 6)` 在 `run --backend=c99` 报 `MONO_METHOD_NOT_FOUND`
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW12_user_op_safepoint && node <树>/compiler/src/jenny.ts run u_eq.jn --backend=c99 --fn main`
- **修法 / 关闭条件**：算符调用点与方法调用点共用单态化登记；补 `E49`/C99 回归覆盖 14 个白名单算符；**须先关闭或同批关闭 `D406`**
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-08 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）
  - → **已修，待独立验收**（2026-12-08 `agy-code`，`T-20261208-pre-c99-3-red-majors` 代码提交 `033ccf36`；根本解决：`mono.ts` 新增 `MonoProgram.operatorFns` 经 `core/operator_attr.ts` 单源收集全 14 串 / 15 形态与 `impl Eq`/`Ord`（含复合子字段递归），C99 删 `binaryOpMethodName` 改经 `tryFindMonoOperator`/`findMonoOperator` 失败关闭分派并补全 `!=` 取反、`[]=`、只读 `self` `op=`、自动脱壳与 `KA`/`KB` 守卫；`domains_modules_tests` `D16` 与 `RW12/{u_eq,q1,q2,q3,q4}` 在 `jrt`/C99 默认/压力/ASan 全通且 `live_allocs == 0`，撤回变异 M3 报 `MONO_OPERATOR_NOT_FOUND` 杀伤）
  - → **已验收（根本，报告 2026-12-07_pre_c99_3_red_majors_acceptance.md）**（2026-12-08 `claude-acceptance`：留出探针 `d405/` 4 组（trait 默认体 `@operator` 织入、泛型 struct 多实例与 `<T: Eq>`/`<T: Ord>` 实例化、`own self` + `String` 载荷 / 字段与 Vec 下标位 `op=` / `[]=` 写 `String`、同名异源 `m1.V`/`m2.V`/本地 `V` + `.jni` 配对 + 成员导入）四档全过；撤回 `resolveAndEnqueueOperator` 后 `D16` 与探针报 `MONO_OPERATOR_NOT_FOUND` 失败关闭）

### D406

> **共用 GC 降级层：安全点判定漏掉用户 `==` / `!=` / `[]` 算符调用**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 第 4 轮返工复核留出探针 `RW12_user_op_safepoint/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)）
- **归属**：`compiler/src/backend/lower/gc_roots.ts` `mayHitSafepoint`（`BinaryExpr` 的用户算符判定显式排除 `==` / `!=`；`IndexExpr` 不判目标是否为带 `@operator("[]")` 的用户类型）
- **运行违例**：是（`jrt`：`GC_AUDIT_MISSED_ROOT`；C99 目前因 `D405` 失败关闭而不可达，`D405` 落地后将成为真实 UAF）
- **现象**：算符体内调用会分配 `gc` 的函数；`return mk(i).id + b[1] + 1`（`q1_user_index.jn`）与 `if mk(i).id >= 0 && k1 == k2 { .. }`（`q2_user_eq.jn`）在 `jrt` 默认档与压力档报 `GC_AUDIT_MISSED_ROOT`，持有槽 `temp[0].<临时>`；把临时值改成先绑定局部则正常
- **关联**：`D403` 的修复按 `hasLaterSafepoint` 为只被取字段的临时值登记根，而该标志来自本判定函数，所以本条是 `D403` 修法覆盖不到的残余；判定函数和 `==`/`!=` 排除写法在 merge-base 基线即存在，属独立的既有缺口
- **复现**：`cd docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW12_user_op_safepoint && node <树>/compiler/src/jenny.ts run q1_user_index.jn --fn main`
- **修法 / 关闭条件**：`mayHitSafepoint` 对目标 / 左操作数为用户名义类型且解析到 `@operator` 方法的 `BinaryExpr`（含 `==`/`!=`）、`UnaryExpr`、`IndexExpr` 一律视为安全点（或按被调方法体的分配效应精确判定）；`q1`、`q2` 在 `jrt` 通过，`gc_lower_tests` 补计划锁；`D405` 落地时 C99 同批对拍
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-08 `claude-acceptance` 登记；基线既有判定缺口，C99 当前不可达）
  - → **已修，待独立验收**（2026-12-08 `agy-code`，`T-20261208-pre-c99-3-red-majors` 代码提交 `033ccf36`；根本解决：`backend/lower/gc_guards.ts` 导出闭世界 `collectManualEqOrdTypes` + 失败关闭 `typeMayHaveUserEqOrOrd` + `hasUserBinaryOperatorInCtx`/`hasUserIndexTargetInCtx`/`hasUserAssignOpInCtx` 供 `gc_guards` 与 `gc_roots` 共用，覆盖 `==`/`!=`/`[]`/`[]=`/`op=` 安全点、`tempRootByExpr` 与 `IndexExpr` `call_arg_read` 守卫（JS/C99 双侧消费）；`gc_lower_tests` 32/32（含跨模块 `Outer == Outer` 锁与无字段枚举/`gc == gc` 零冗余锁）、`domains_modules_tests` `D16` 及 `RW12/{q1,q2,q3,q4}` 四档全通，撤回变异 M2a/M2b 均杀伤）
  - → **已验收（根本，报告 2026-12-07_pre_c99_3_red_majors_acceptance.md）**（2026-12-08 `claude-acceptance`：留出探针 `d406/` 经别名写的 `==`、`!=`、`impl Ord` 的 `<`、一元 `-`、`*`、`Key?` 判等、枚举载荷自动 `Eq`、泛型 `<T: Eq>`、`[]=`、`+=`，以及跨模块 `.jni` 配对 `km.Key` 的 `==`/`[]` 与嵌字段自动 `Eq`，`jrt` 压力档 0 漏根（基线去别名对照版 7 处、跨模块版 4 处 `GC_AUDIT_MISSED_ROOT`）；撤回固有 `@operator("==")` 计入后 `gc_lower_tests` 31/32 与探针变红）

### D407

> **C99 后端：类型别名名作路径头访问关联函数 / 关联常量失败关闭 `UNRESOLVED_IDENT`**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/p03_enum_alias_static.jn` 检出（报告 [`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)）
- **归属**：`compiler/src/backend/c99/`（路径表达式 `A.f()` / `A.K` 的头部按类型名解析时未展开类型别名）
- **运行违例**：否（失败关闭，`jrt` 正常）
- **现象**：`struct S { pub v: i64 }`、`type A = S`、`impl S { pub const K: i64 = 3; pub fn mk() -> S }`；`val s: S = A.mk()`、`assert(A.K == 3)` 检查器零诊断、`jrt` 通过，`--backend=c99` 报 `[UNRESOLVED_IDENT] 未解析标识符 `A``；`enum Color` 的别名 `type C = Color` 上 `C.red()` / `C.N` 同样；固有 `impl` 写 `impl S` 还是 `impl A` 都复现，经原名 `S.mk()` / `S.K` 正常
- **复现**：`cd docs/tests/2026-12-07_pre_c99_3_red_majors_acceptance_probes && node <树>/compiler/src/jenny.ts run baseline/x01_c99_alias_path_head.jn --fn main --backend=c99`
- **修法 / 关闭条件**：C99 路径表达式头部与 `jrt` 同口径经别名展开到真实名义类型后再查关联函数 / 关联常量；补 `E49` 对拍（`struct` / `enum` / 泛型别名、跨模块别名）
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-08 `claude-acceptance` 登记；merge-base `484c2a53` 基线副本 1:1 复现，非本单引入，与 `D396` 根因独立）
  - → **已修，待独立验收**（2026-12-09 `agy-code` 于 `T-20261209-c99-3-diff-exit` 根本修复：在中立层 `sema/type_subst.ts` 新增唯一静态类型路径头展开入口 `extractStaticTypePathWithKey` / `resolveStaticTypePathHead`，接入 `backend/lower/mono.ts`、`backend/c99/emit_expr.ts`（含 `FC-3`/`FC-4` 静态成员/调用失败关闭）与 `backend/c99/emit_pat.ts`；在 `E49` 新增 `D18_d407_alias_path_head_parity` 双后端与 ASan/UBSan/LSan 回归锁）
  - → **已验收（根本，报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**（2026-12-09 `claude-acceptance` 返工复核：撤回 `emit_pat.ts` / `mono.ts` 别名展开后 `E49 D18` 精准变红；五维留出探针（本地、成员导入改名、模块限定别名链、同名异源、`impl` 与泛型体内）`jrt` ↔ C99 一致、消毒器零报错，基线 C99 报 `UNRESOLVED_IDENT`。别名记录变体构造的检查器误拒另登 `D435`，基线既有）

### D408

> **`impl Trait for 别名` 方法签名写展开类型时误报 `E0511`**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/n06_string_trait_builtin.jn` 检出（报告 [`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)）
- **归属**：`compiler/src/verify/decl_check/`（trait `impl` 方法签名与 trait 声明比对时，`Self` 取未展开的别名目标，形参写真实类型即判不符）
- **运行违例**：否（检查器保守误拒）
- **现象**：`struct S { pub v: i64 }`、`type A = S`、`impl Eq for A { pub fn eq(self, o: S) -> bool { .. } }` 报 `E0511`；把形参写成 `o: A` 零诊断、`jrt` 正常；按 `R03 §1.5 IT-1(f)` 别名先展开，`A` 与 `S` 是同一类型，两种写法应等价。`type T = String; impl Eq for T { pub fn eq(self, o: String) -> bool }` 因此在 `E0513` 之外叠报 `E0511`（写 `o: T` 只报 `E0513`）
- **复现**：`cd docs/tests/2026-12-07_pre_c99_3_red_majors_acceptance_probes && node <树>/compiler/src/jenny.ts check baseline/x02_trait_impl_alias_sig_e0511.jn`
- **修法 / 关闭条件**：trait `impl` 签名比对的 `Self` 与形参类型统一经 `resolveImplTargetType` / 别名展开后比较；补 `E0511` 正反例语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 登记；merge-base `484c2a53` 基线副本 1:1 复现，非本单引入；`D396` 方案 A1 只覆盖固有 `impl`）

### D410

> **arena 切片 `get()?` 派生视图经区间下标 / 视图返回调用落入局部绑定时，`jrt` 与 C99 读守卫寿命分歧**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261208-c99-p0-safety` 独立验收留出探针 `docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d410/x01_view_guard_lifetime.jn` 检出（报告 [`2026-12-08_c99_p0_safety_acceptance.md`](../tests/2026-12-08_c99_p0_safety_acceptance.md)）
- **归属**：规范（`R11 §4.2` 第 185 行“来源根存活期间持 `KR`”与 `R08 §4.1` 调用期临时借用的边界）+ `compiler/src/backend/js/`（`jrt` 守卫释放时机）+ `compiler/src/backend/c99/emit_domains.ts`（`Other` 语境作用域级守卫）
- **运行违例**：两后端结果分歧（检查器零错误接受；C99 一侧偏保守，`jrt` 一侧在视图仍存活时已允许 `get_mut()`）
- **现象**：`val v3: []i64 = s1.get()?[0..2]` 或 `val v4: []i64 = head(s1.get()?)`（`fn head(x: []i64) -> []i64 { return x[0..1] }`）后、`v3` / `v4` 仍存活时对同一切片调 `s1.get_mut()`：`jrt` 成功（读守卫已在语句末释放），C99 返回 `ArenaError.Borrowed`（读守卫保持到作用域末）。merge-base `be03cdd7` 基线副本与本单提交表现一致，非本单引入
- **复现**：`cd docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d410 && ../run_probes.sh <树> x01_view_guard_lifetime.jn t3_20 t3_110 t4_20 t4_110`（`jrt` 通过 `t3_20` / `t4_20`，C99 通过 `t3_110` / `t4_110`）
- **修法 / 关闭条件**：先按规范判定这两种写法里派生视图是否延长 `get()?` 读守卫（或检查器是否应拒绝视图经临时借用逃进绑定）；再让落后一侧对齐，补双后端对拍语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 登记；merge-base `be03cdd7` 基线副本 1:1 复现，非本单引入，与本单退回项 `promoteEscapingArenaViewGuards` 过度提升不同根因）

### D411

> **C99 内层块给外层视图变量重绑 arena 视图时，读守卫在内层块出口提前释放**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261208-c99-p0-safety` 返工复核留出探针 `docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d411/x02_outer_view_rebind.jn` 检出（报告 [`2026-12-08_c99_p0_safety_acceptance_rework.md`](../tests/2026-12-08_c99_p0_safety_acceptance_rework.md)）
- **归属**：`compiler/src/backend/c99/emit_stmt.ts`（`emitAssignStmt`：`=` 右值求值期间产生的 arena 读守卫挂在赋值语句所在作用域深度；返工新增的 `adoptViewBindingArenaGuards` 默认也取当前深度，没有改挂到被赋值变量的声明深度）
- **运行违例**：是（C99 运行期借用检查漏报：视图仍存活时放行同一切片的 `get_mut()`；arena 内存本身未释放）
- **现象**：`var v: []i64 = s2.get()?`，在内层 `if` 块内 `v = s1.get()?`（不经控制流壳）或 `v = if c { s1.get()? } else { s2.get()? }`，块外 `v[0]` 仍存活时 `try_mut_slice(s1)`：`jrt` 返回 `ArenaError.Borrowed`，C99 成功。同层作用域重绑（`P0_08` `r01_var_view_rebind`）正确。merge-base `be03cdd7` 基线副本 1:1 复现，非本单引入
- **复现**：`cd docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d411 && ../run_probes.sh <树> x02_outer_view_rebind.jn rb rf`（`jrt` 通过，C99 断言失败）
- **修法 / 关闭条件**：视图类型赋值时，把右值期间新建的 arena 守卫收到被赋值变量的声明作用域深度（同时处理被覆盖的旧视图守卫释放时机）；补跨层重绑双后端对拍语料
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-08 `claude-acceptance` 登记；merge-base `be03cdd7` 基线副本 1:1 复现，非本单引入；不经控制流壳的直接重绑同样复现，与本单 P0-8 控制流壳提升不同根因）
  - → **已修，待独立验收**（2026-12-09 `agy-code` 随 `T-20261208-c99-p1b-codegen` 修复：`var` 视图绑定声明期挂接目标深度 `arenaGuardSlots`，`emitAssignStmt` 按静态候选槽扩充并三步覆写、释放旧守卫，跨层未追踪目标抛 `VIEW_REBIND_GUARD_UNTRACKED` 失败关闭；`x02_outer_view_rebind.jn` `rb`/`rf` 与同层/跨层/循环/早退扩展矩阵在 `jrt` 与 C99 ASan+UBSan+LSan 全部通过）
  - → **已验收（根本，报告 2026-12-08_c99_p1b_codegen_acceptance_rework.md）**（2026-12-09 `claude-acceptance` 返工复核：整变量视图重绑守卫按声明深度移交，同层 / 跨层 / 循环 / `match` 臂 / 无初始守卫扩槽 / `?` 早退全部有常驻锁，撤回变异 V1、V2 均变红；字段路径残余见 [`D426`](#d426)）

### D412

> **编译期整型常量求值器三份并存，待收敛至中立层单一真值源**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 第 0 步核对意见 R2（`agy-code` 登记）
- **归属**：`compiler/src/sema/type_id.ts`、`compiler/src/verify/decl_check/ctfe.ts`、`compiler/src/backend/js/gen.ts`（`evalConstExpr`）
- **运行违例**：否（结构债）
- **现象**：`C99-P1a` 因严守 `E43` 与 `verify/` 零修改红线，在中立层 `sema/type_id.ts` 新增确定性整型常量求值器（接入 `TypeQueryContext.evalConstInt`），语义与 `verify/decl_check/ctfe.ts` 整型子集严格对齐；由此在仓内形成 `ctfe.ts` 整型子集、`backend/js/gen.ts:1572` `evalConstExpr` 与中立层 `evalConstInt` 三份并存局面，长期存在语义漂移风险
- **复现**：对照阅读 `compiler/src/verify/decl_check/ctfe.ts`（`evalConstVal`）、`compiler/src/backend/js/gen.ts:1572`（`evalConstExpr`）与 `compiler/src/sema/type_id.ts`（`evalConstInt`）
- **修法 / 关闭条件**：在允许触碰 `verify/` 与 `backend/js/` 的重构单中，将 `backend/js/gen.ts#evalConstExpr` 整体替换为复用中立层求值器，并将 `verify/decl_check/ctfe.ts` 的整型算术/位运算/移位/内建整型常量求值子集收敛至中立层唯一实现（保留 `ctfe.ts` 诊断发射与浮/字/串/布尔扩展）；回归与 `impact_scan` 零差异后关闭
- **状态轨迹**：
  - 开放（⚪ 结构债，2026-12-08 `agy-code` 随 `T-20261208-c99-p1a-lower` 第 0 步登记）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1d-d412-d419-const-eval` 新建中立层单一真值源 `compiler/src/sema/const_eval.ts` 并纳入 `E43` 双向守卫与反 `sema/type_id.ts` 单向 DAG 守卫；收敛范围：整型元数据/溢出/位宽截断/内建标量整型与 `.BITS`/一元 `-`/`~`/二元算术位运算移位/整型 `.as<T>()` 运算原语及递归整型求值器统一至 `sema/const_eval.ts`，`sema/type_id.ts`、`backend/c99/context.ts` 与 `backend/js/gen.ts#evalConstExpr` 全数改调该中立层入口且零转发壳，`verify/decl_check/ctfe.ts` 委托第 1 层整型原语并保留非整型扩展与 `E0342`/`E0344` 诊断发射遍历）
  - → **已验收（根本，报告 2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md）**

### D413

> **规范与编译器不一致：`R03 §2.2` 仅禁裸 `dyn` 作 `sizeof`/`alignof`，但 `verify` 对含栈 `dyn` 视图字段的聚合类型亦报 `E0340`**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 第 0 步核对意见 R4（`agy-code` 登记，遵循铁律 1 与铁律 5）
- **归属**：规范（[`R03 §2.2`](../design/specs/reference/03_traits_and_generics.md)）+ `compiler/src/sema/type_id.ts`（`evalLayout`）+ `compiler/src/verify/decl_check/check.ts`（`:1469`）
- **运行违例**：否（规范与静态检查器口径不一致，影响 `sizeof<Pair>()` 是否合法；在 `C99-P1a` 中由临时措施 `T20` 隔离）
- **现象**：`R02 §1.5` 与 `R09 §1.1` 明确允许栈 `dyn Trait`（$2P$ 胖指针）作为视图 `struct` 字段或 `enum` 变体载荷（如 `E0512-P2` `struct Pair { d: dyn Show }`、`W0203-P6` `struct Hb { d: dyn Show, k: i64 }` / `enum Ed { A(dyn Show), B }`），且 `R03 §2.2` 条文只禁止“裸 `dyn Trait` / `mut dyn Trait`”作 `sizeof`/`alignof` 目标；但 `sema/type_id.ts:641` `evalLayout` 对 `TypeDyn` 一律返回 `null`，导致 `verify/decl_check/check.ts:1469` 对 `sizeof<Pair>()` 亦报 `E0340`，同时后端需要为 `Pair`/`Hb`/`Ed` 计算真实物理布局（$2P$ `jn_dyn_t`），形成 `verify` 与后端两套布局口径
- **复现**：`struct Pair { d: dyn Show }; trait Show { fn show(self) -> i64 }; fn f() -> usize { return sizeof<Pair>() }` 经 `jenny check` 实测报 `E0340`
- **修法 / 关闭条件**：请用户裁定二选一：① 放行含栈 `dyn` 视图字段的聚合 `sizeof`/`alignof`（仅禁止顶层裸 `dyn Trait`），将 `sema/type_id.ts` 聚合内 `TypeDyn` 布局与 `verify` 统一；② 在 `R03 §2.2` 明文补记含栈 `dyn` 视图字段的聚合同样禁止 `sizeof`/`alignof`，同时保持编译期查询与后端物理布局清晰分界。拍板落地后同步退役临时措施 `T20` 并关闭本条
- **状态轨迹**：
  - 待裁定（⚪ 议题，2026-12-08 `agy-code` 随 `T-20261208-c99-p1a-lower` 第 0 步登记；`C99-P1a` 不改 `verify/`，暂以 `T20` 隔离后端聚合布局）
  - → **已拍板**（2026-12-09 用户拍板 `REF-Q1 = A`，见 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §5：向现行 `R03 §2.2` 看齐，允许聚合字段/枚举载荷内栈 `dyn` 按 `2P` 胖指针布局求 `sizeof`/`alignof`，仅禁顶层裸 `dyn Trait`；排入 `Ref-1b` 落地并退役 `T20`）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1b-d413-t20-agg-dyn-layout` 按 `REF-Q1 = A` 移除 `TypeQueryContext.allowStackDynInAggregate` 与全部 5 处 `TEMP(T20)`，统一 `sema/type_id.ts#evalLayout` 与 `backend/lower/layout.ts#lowerInternal` 仅对顶层裸 `dyn`/`mut dyn` 拒绝、聚合内栈 `dyn` 统一按 `2P` 胖指针计算并同步覆盖 `TypeResult` ok 载荷与 `layout.ts` `TypeSlice` 元素；新增 `E0340-P6`、`E0340-N10`～`N13` 与 `p1a_lower_tests` 64/32 位三端对拍锁）
  - → **已验收（根本，报告 2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md）**

### D414

> **`verify` 与 `jrt` 尚未归约具体关联类型投影，`sizeof`/`alignof<Holder.Item>()` 暂以 `T21` 失败关闭报 `E0340`**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 第 0 步复核（R1⑤）与用户拍板决策单 [`T-20261208-c99-p1a-lower_Q1.md`](../orchestrator/batches/B-20261208-c99-p1a-lower/decisions/T-20261208-c99-p1a-lower_Q1.md)（选项 A）
- **归属**：`compiler/src/verify/decl_check/decl_index.ts`（`:160`）、`compiler/src/backend/js/gen.ts`（`resolveTypeFull`）、`compiler/src/sema/type_id.ts`（`evalLayout`）
- **运行违例**：否（已按 Q1 选项 A 通过 `T21` 转为编译期失败关闭 `E0340`，阻断基线 `jrt` 静默算错）
- **现象**：`verify/decl_check/decl_index.ts:160` 的 `typeQueryContext.resolveType` 与 `backend/js/gen.ts` 只展开类型别名、不归约具体关联类型投影。对于 `trait Tr { type Item }; struct Holder { a: i64, b: i64, c: i64 }; impl Tr for Holder { type Item = u8 }`，基线 `jenny check` 放行 `sizeof<Holder.Item>()`，但 `jrt` 静默退化到宿主 `Holder` 得出 `24`（`C99` 得出 `1`），而 `typeid<Holder.Item>()` 在基线已报 `E0344`。按 Q1 选项 A，在共享中立层 `sema/type_id.ts#evalLayout` 对未归约关联投影直接返回 `null`（临时措施 `T21`），使 `verify` 对 `sizeof`/`alignof<Holder.Item>()` 临时报 `E0340`（`spec_corpus` / `library` / `benchmarks` 实测 0 命中），彻底阻断 `jrt` 静默错值
- **复现**：`trait Tr { type Item }; struct Holder { a: i64, b: i64, c: i64 }; impl Tr for Holder { type Item = u8 }; fn f() -> usize { return sizeof<Holder.Item>() }` 在 `T21` 下 `verify` 报 `E0340`（见 `compiler/tests/c99/p1a_lower_tests.ts` 三条 `Holder.Item` 探针）
- **修法 / 关闭条件**：另排专单（允许修改 `verify/` 与 `backend/js/`），将 `verify/decl_check/decl_index.ts:160` 与 `backend/js/gen.ts` 接入中立层 `sema/type_subst.ts` 的具体关联投影归约器，使 `sizeof`/`alignof`/`typeid<Holder.Item>()` 在 `verify`、`jrt`、`C99` 三处按 `u8` 统一求值并放行；同步退役临时措施 `T21` 后关闭本条
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `agy-code` 按决策单 Q1 选项 A 登记；以临时措施 `T21` 失败关闭阻断 `jrt` 静默算错）
  - → **已排单**（2026-12-09 用户拍板 `REF-Q2 = B`，见 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §5：并入 `Std-Found-2a` 与 `D421` 同单接入中立层 `sema/type_subst.ts` 关联投影归约器并退役 `T21`）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`verify/decl_check/decl_index.ts` 与 `backend/js/gen.ts` 统一接入中立层 `reduceTypeWithAssoc(..., { strict: false })`，`check.ts` 对 `typeid` 归约结果二次校验视图/未归约投影失败关闭，`sema/type_id.ts` 移除 `// TEMP(T21)` 标注，新增 `E0340-P7` / `E0340-N14..N16` 与 `p1a_lower_tests` / `std_found_2a_tests` 三端对拍全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D415

> **多段模块限定路径调用跨模块泛型自由函数：`check` 零诊断放行、`jrt` 报 `unrunnable`“缺检查器实例化注解”**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-cmp` 独立验收跨模块留出探针检出（报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)）
- **归属**：`compiler/src/verify/decl_check/` 与 `compiler/src/backend/js/gen.ts`（L5736 `genericFnLead` 读取 `e.inst?.call`：多段模块路径 `std.cmp.min(...)` / `foo.bar.id(...)` 未回写或未命中实例化注解）
- **运行违例**：否（失败关闭，报 `unrunnable`）
- **现象**：`import std.cmp` 后写 `std.cmp.min(10, 20)` 或 `std.cmp.min_by(...)`（不论是否带 trait bound），`jenny check` 零诊断通过，`jenny run` 报 `unrunnable: 泛型函数 min 缺检查器实例化注解`；改写为短模块名 `cmp.min(10, 20)` 或成员导入 `min(10, 20)` 均正常。此前 `std.mem.swap` / `std.mem.replace` 未触发仅因 `gen.ts:5881` 对 `std.mem` 存在硬编码拦截。在 merge-base `7c404899` 基线副本用自建包 `foo.bar` 泛型函数 `pub fn id<T>(own x: T) -> T` 对照实测，`foo.bar.id(42)` 1:1 复现相同 `unrunnable`，`bar.id(42)` 通过
- **复现**：`import foo.bar` 后分别调用 `foo.bar.id(42)`（`unrunnable`）与 `bar.id(42)`（`pass`）；或 `import std.cmp` 后调用 `std.cmp.min(10, 20)`
- **修法 / 关闭条件**：检查器在多段 `FieldExpr` 模块限定泛型自由函数调用点与短模块路径同口径写入 `e.inst.call` 实例化注解（并确认 `gen.ts` 查表一致）；补跨模块多段路径调用泛型自由函数（无约束 + 有 trait 约束）执行回归锁
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `agy-acceptance` 登记；merge-base `7c404899` 基线副本 1:1 复现，非 `std.cmp` 本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`backend/js/gen.ts#call` 优先按 `c.kind === "FieldExpr" && c.declKey !== undefined` 命中 `this.fns` 直达 `emitGenericFnCall`，移除 `std::std.mem` 与 `"std"`/`"mem"` 字面串硬编码特判；新增 `std_found_2a_tests` 多段模块 `std.cmp`/`demo.foo.bar`/`std.mem` 双端回归锁全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D416

> **`.jni` `jenny_test` 含辅助 `struct` 时，跨模块限定路径构造/调用在 `jrt` 报 `unrunnable`**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-cmp` 独立验收跨模块留出探针检出（报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)）
- **归属**：`compiler/src/backend/js/gen.ts`（L6528 / L5736；`.jni` 文件的 `jenny_decl` 含 `import foo.cmp` 且 `jenny_test` 声明辅助 `struct` 时，模块限定路径在 `jenny_test` 代码生成中丢失模块归属）
- **运行违例**：否（失败关闭，报 `unrunnable`）
- **现象**：`.jni` 的 `jenny_decl` 写 `import std.cmp`（或自建包 `import foo.cmp`），若 `jenny_test` 中未定义 `struct`，`cmp.Reverse<i64> { value: 1 }` 与 `cmp.min(1, 2)` 均正常通过；一旦在 `jenny_test` 顶层增加任意 `struct S { k: i64 }`，`jenny check` 仍零诊断通过，而 `jenny run` 报 `unrunnable: 未知的记录变体 cmp.Reverse` / `泛型函数 min 缺检查器实例化注解`。改用成员导入 `import std.cmp.{Reverse, min}` 时含 `struct` 与 `impl` 均正常通过。已在 merge-base `7c404899` 基线副本用 `foo.cmp` 1:1 复现
- **复现**：`.jni` 内 `jenny_decl` 写 `import foo.cmp`，`jenny_test` 写 `struct S { k: i64 }` + `test "t" { val r = cmp.Rev<i64> { v: 1 }; assert(cmp.f(r.v) == 1) }`，运行 `jenny run`
- **修法 / 关闭条件**：统一 `.jni` 文件 `jenny_decl` 与 `jenny_test` 合并进入 `gen.ts` 时的模块作用域与导入表，避免 `jenny_test` 出现类型声明时污染或隔离外层模块导入；补 `.jni` 跨模块限定路径 + `jenny_test` 辅助 `struct` 执行用例
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `agy-acceptance` 登记；merge-base `7c404899` 基线副本 1:1 复现，非 `std.cmp` 本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`resolve/stamp_package.ts#stampInputs` 改按显式 `fenceKind === "jenny_test"` 识别蓝图测试段（允许辅助 `struct`/`fn`/`impl`）；按用户决策 Q1=A 统一 `jrt`（`GenOptions.testEntryOnly=true` + 同源 `entryFilePathsOf`）与 C99（`C99EntryMode.entryOnly` 默认 `true`）仅收集入口模块自身蓝图测试并保留显式 `false` 全依赖去重；`std_found_2a_tests` 与 `p1b_codegen_tests` 双端全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D417

> **泛型类型别名作路径头调用关联函数（如 `MyWrap.default()`）报 `E0348` 能力缺口**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-cmp` 独立验收跨模块留出探针检出（报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)）
- **归属**：`compiler/src/verify/decl_check/`（关联函数调用 `Alias.assoc()` 路径头展开泛型类型别名与期望类型统一）
- **运行违例**：否（检查器保守误拒，报 `E0348_TYPE_NOT_PROVABLE`）
- **现象**：声明 `pub type MyWrap<T> = Wrap<T>`（其中 `Wrap<T>` 实现 `impl<T: Default> Default for Wrap<T>`）后，写 `val w: MyWrap<i64> = MyWrap.default()` 时 `jenny check` 报 `E0348_TYPE_NOT_PROVABLE: 关联调用宿主：类型在本位置推不出（检查器能力缺口）`；写 `val w: MyWrap<i64> = Wrap.default()` 正常通过。已在 merge-base `7c404899` 基线副本 1:1 复现
- **复现**：`import foo.bar.{Wrap}; pub type MyWrap<T> = Wrap<T>`，在测试体写 `val w: MyWrap<i64> = MyWrap.default()` 运行 `jenny check`
- **修法 / 关闭条件**：关联调用宿主解析遇到泛型类型别名时先展开到目标名义类型再按期望类型推导实参；补 `Default`/固有泛型关联函数经泛型类型别名调用的正例语料与执行测试
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-08 `agy-acceptance` 登记；merge-base `7c404899` 基线副本 1:1 复现，非 `std.cmp` 本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`verify/decl_check/context.ts#resolveNominalHost`、`backend/js/gen.ts#resolveOwnerName`、`backend/lower/gc_guards.ts#resolveOwnerNameInCtx` 与 `sema/type_subst.ts#resolveStaticTypePathHead` 全链路展开单目标泛型值别名并排除类型集与约束别名（FC-4）；新增 `E0348-P6` / `E0343-N10` 与 `std_found_2a_tests` 双端全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D418

> **`jrt` 不执行结构体 `invariant` 运行期断言，与 C99 后端分叉**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 独立验收（报告 [`2026-12-08_c99_p1a_lower_acceptance.md`](../tests/2026-12-08_c99_p1a_lower_acceptance.md)，探针 `H08`、`H08b`）
- **归属**：`compiler/src/backend/js/`（契约织入；`grep InvariantClause/InvariantBlock` 在 `backend/js/` 零命中）
- **运行违例**：是（语义层：违反不变式的值在参考执行里被视为正常，C99 报 `CONTRACT_VIOLATION`；无内存后果）
- **现象**：`R05 §2.2` 规定 `invariant` “构造完成时与任何 `pub fn` 调用前后恒成立”，Debug 构建织入运行期断言、违例触发 `CONTRACT_VIOLATION`。`struct W { v: B  invariant pos(self.v) }` 构造 `W { v: B { y: -4 } }`：`jrt` 判 pass（merge-base 基线 `jrt` 同样 pass），C99 后端（`C99-P1a` 修通 `invariant` 泛型调用入队后）报 `CONTRACT_VIOLATION at …:5:13: invariant`。基线 C99 在此类程序上编译失败（`MONO_FN_NOT_FOUND`），所以分叉此前不可见
- **复现**：`docs/tests/2026-12-08_c99_p1a_lower_probes/h08b_inv_plain.jn`，`jenny run --fn main` 对比 `--backend=c99`
- **修法 / 关闭条件**：`jrt` 在结构体构造完成处（及 `pub fn` 入口 / 出口）织入 `invariant` 断言并报 `CONTRACT_VIOLATION`，与 C99 对拍一致后关闭；`jrt` 作抽象机预言机，修前 C99-3 全量差分须把此类分叉列为已知差异
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 随 `T-20261208-c99-p1a-lower` 验收登记；基线既有，非本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1d-d412-d419-const-eval` 根治 `resolve/resolver.ts:959-962` 对 `ImplDecl` 成员 `ConstDecl` 漏走 `walkExpr` 的第一根因，同步收口 `backend/js/gen.ts:4466,5387`、`backend/c99/emit_expr.ts:1134,2084`、`verify/decl_check/decl_rules.ts:976-981`、`bounds.ts:936`、`ctfe.ts:177` 裸名查表与跨模块限定 `a.K` 消费断口，`h05e/case.jn` 与新增多模块语料 `E0344-P2` 及 `p1a_lower_tests` 双后端执行锁在 `check`/`jrt`/C99 三端均通过）
  - → 更正（2026-12-10 `claude-acceptance` 随 `T-20261209-ref-1d-d412-d419-const-eval` 验收核对，报告 2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md）：上一条“已修，待独立验收”是实施方误贴到本卡片的 `D419` 状态文本，本单未触及`jrt` 结构体 `invariant` 织入；本条目仍开放，总览表状态不变
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：中立层 `sema/type_subst.ts` 新增唯一判定 `structInvariantWeavePolicy`，`jrt`（`INV_<struct>` + `construct` `rt.tmp`/`rt.take` 零泄漏 + `pub fn` 入口/出口/`raise`/`?`）与 C99（`c99/context.ts` 配对 `.jni` 不变式继承 + `c99/emit_expr.ts` / `c99/emit_stmt.ts` `pub fn` 入口/正常出口/`raise`/`?` 编织）双端严格齐平；`std_found_2a_tests` H08/H08b/pub 互调/release 同口径等全绿）
  - → **已修，待独立验收（第 1 轮返工）**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `9d3027ca`〕收口验收发现的 C99 私有方法蓝图查表裸名回退分叉：在中立层 `sema/type_subst.ts` 新增共用辅助函数 `lookupMethodBlueprintDecl`，`backend/c99/emit_stmt.ts#emitMonoFnDef` 与 `backend/js/gen.ts#emitFn` 统一只按 `${ownerKey}.${fnName}` 检索实例方法蓝图声明、不再回退裸名 `fnName`；在 `compiler/tests/c99/std_found_2a_tests.ts` 补常驻双端回归 `D418_private_method_no_bare_name_blueprint_collision`（`pkg5` 形态，双端返回 `-9496`）并经 `M8` 撤回变异杀伤与 `orchestrator.ts verify` `50/50` 实测通过；基线既有 `D443` `collectFnContracts` 本体按验收指引保持不越界）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D419

> **同名异源顶层 `const` 被两侧 `impl` 关联常量引用时，`verify` 误报 `E0344`**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 独立验收（报告 [`2026-12-08_c99_p1a_lower_acceptance.md`](../tests/2026-12-08_c99_p1a_lower_acceptance.md)，探针 `H05e`）
- **归属**：`compiler/src/verify/decl_check/ctfe.ts`（关联常量初始值里的标识符解析）
- **运行违例**：否（误拒）
- **现象**：包内模块 `case.a` 有 `pub const K: i64 = 3` 与 `impl Lim { pub const A: i64 = K * 2 }`，根模块 `case` 另有 `const K: i64 = 5` 与 `impl Lim2 { pub const A: i64 = K + 2 }`，`jenny check` 对 `case` 侧 `K` 报 `E0344_NON_CONST_EXPR`（merge-base 基线同样）；去掉任一侧的 `impl` 常量或把其中一个 `K` 改名后零诊断
- **复现**：`docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn`，`jenny check`
- **修法 / 关闭条件**：关联常量初始值中的标识符按 `declKey` 而非裸名解析（可并入 `D412` 常量求值器收敛）；补同名异源正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 随 `T-20261208-c99-p1a-lower` 验收登记；基线既有，非本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1d-d412-d419-const-eval` 根治 `resolve/resolver.ts:959-962` 对 `ImplDecl` 成员 `ConstDecl` 漏走 `walkExpr` 的第一根因，同步收口 `backend/js/gen.ts:4466,5387`、`backend/c99/emit_expr.ts:1134,2084`、`verify/decl_check/decl_rules.ts:976-981`、`bounds.ts:936`、`ctfe.ts:177` 裸名查表与跨模块限定 `a.K` 消费断口，`h05e/case.jn` 与新增多模块语料 `E0344-P2` 及 `p1a_lower_tests` 双后端执行锁在 `check`/`jrt`/C99 三端均通过）
  - → **已验收（根本，报告 2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md）**

### D420

> **多态递归泛型结构体检查极慢、C99 单态化不终止**

- **来源**：2026-12-08 `T-20261208-c99-p1a-lower` 独立验收（报告 [`2026-12-08_c99_p1a_lower_acceptance.md`](../tests/2026-12-08_c99_p1a_lower_acceptance.md)，探针 `H01`、`H01b`、`H01c`）
- **归属**：`verify`（泛型实例化展开）+ `compiler/src/backend/lower/mono.ts`（单态化无多态递归深度上限）
- **运行违例**：否（编译期耗时 / 不终止）
- **现象**：`struct P<T: Boxable> { a: heap? P<(T, T)>, v: T }` 加一个 `main`：`jenny check` 约 15 秒、`jenny run` 约 18 秒；`struct P<T> { a: heap? P<(T, T)>, b: heap? P<(T, T, T)>, c: heap? P<[1]T>, v: T }` 时 `jenny check` 超 120 秒不终止；`--backend=c99` 单字段版即超 120 秒不终止。merge-base 基线耗时与表现一致（非本单引入；本单 `predicates.ts` 改用实例化键 + 深度 16 后实测耗时无变化）
- **复现**：`docs/tests/2026-12-08_c99_p1a_lower_probes/h01_polyrec.jn`、`h01c_polyrec_ok.jn`
- **修法 / 关闭条件**：规范先定界多态递归（与 `D302` 同批），检查器与单态化按定界报诊断或设硬上限失败关闭；加入 `E38` 检查耗时守卫探针后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 随 `T-20261208-c99-p1a-lower` 验收登记；基线既有，非本单引入）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1d-d412-d419-const-eval` 根治 `resolve/resolver.ts:959-962` 对 `ImplDecl` 成员 `ConstDecl` 漏走 `walkExpr` 的第一根因，同步收口 `backend/js/gen.ts:4466,5387`、`backend/c99/emit_expr.ts:1134,2084`、`verify/decl_check/decl_rules.ts:976-981`、`bounds.ts:936`、`ctfe.ts:177` 裸名查表与跨模块限定 `a.K` 消费断口，`h05e/case.jn` 与新增多模块语料 `E0344-P2` 及 `p1a_lower_tests` 双后端执行锁在 `check`/`jrt`/C99 三端均通过）
  - → 更正（2026-12-10 `claude-acceptance` 随 `T-20261209-ref-1d-d412-d419-const-eval` 验收核对，报告 2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md）：上一条“已修，待独立验收”是实施方误贴到本卡片的 `D419` 状态文本，本单未触及多态递归定界与单态化上限；本条目仍开放，总览表状态不变

### D421

> **泛型函数内将 Trait 关联类型投影（`T.Assoc`）传入受类型集约束的泛型函数：`check` 零诊断放行、`jrt` 报 `unrunnable`“类型集候选失配：字典名 `Assoc` 不在候选中”**

- **来源**：2026-12-08 `agy-code` 于 `Orch-Std-4` Pilot `std.math.int` 跨符号泛型化实测检出（基线 `develop` @ `c6348346`；经 `node tools/ledger_seq.ts alloc D 1 --task T-20261208-std-pilot-math-int` 领号登记）
- **归属**：`compiler/src/backend/js/gen.ts`（泛型调用点实参类型字典与类型集候选分派未将关联类型投影 `T.Assoc` 解析为外层见证/类型字典中的绑定槽，直接把路径末段名 `"Assoc"` 当作类型名传入）
- **运行违例**：否（失败关闭，报 `unrunnable`）
- **现象**：声明 `pub trait HasUnsigned { type Unsigned: UnsignedInt; fn to_uabs(self) -> Self.Unsigned }` 并为 `i32`/`i64` 绑定 `type Unsigned = u32`/`u64`，随后在 `pub fn gcd_signed<T: SignedInt + HasUnsigned>(a: T, b: T) -> T.Unsigned` 体内调用 `gcd_u(a.to_uabs(), b.to_uabs())`（其中 `pub fn gcd_u<U: UnsignedInt>(a: U, b: U) -> U`）。`jenny check` 零诊断通过，而 `jenny run` 报 `unrunnable: 类型集候选失配：字典名 Unsigned 不在候选 [u16, u32, u64, u8] 中`
- **复现**：定义 `HasUnsigned` + `impl HasUnsigned for i64 { type Unsigned = u64; ... }` + `gcd_u<U: UnsignedInt>` + `gcd_signed<T: SignedInt + HasUnsigned>(a: T, b: T) -> T.Unsigned { return gcd_u(a.to_uabs(), b.to_uabs()) }`，调用 `gcd_signed(i64.MIN, -48)` 并执行 `jenny run`
- **修法 / 关闭条件**：在 `gen.ts` 泛型调用点生成实例化字典 `__td` 时，若推导实参类型为受约束形参的关联类型投影 `T.Assoc`，从外层 `__td` / 见证字典中取出该关联类型槽对应的运行时类型字典（而非发射字面名 `"Assoc"`）并正确参与类型集候选分派；补 `T.Assoc` 传入 `SignedInt`/`UnsignedInt`/`Int` 泛型函数的执行回归锁（同步核查 C99 后端单态化路径与 [`G-60`](./spec_gap_ledger.md#g-60) 协同）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `agy-code` 登记，基线 `c6348346` 实测复现）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：中立层 `sema/type_subst.ts` 动态派生封闭内建具体宿主集并导出 `concreteAssocProjDeclSegs`（全仓 0 处裸 `declSegs!`），`tryResolveConcreteAssocProj` 按 `targetPtrBytes` 归一 `isize`/`usize`；`runtime/jrt.ts` 新增 `defineAssoc`/`dictOfAssoc` 复用 `selectDef`/`implDictsOf`（缺失抛 `Unrunnable` FC-11），`gen.ts#dictCode` 对抽象关联投影发射 `rt.dictOfAssoc`；`std_found_2a_tests` 含 `gcd_signed` 64/32 位与泛型 impl 字典解引用全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D422

> **前端 `decl_check` 未按 `R04 §1.1` 拦截非 `error` 类型（如 `i64`）作 `T ! E` 错误通道或 `raise` 操作数**

- **来源**：2026-12-08 用户拍板 `REM-Q2 ①`（[`2026-12-08_c99_3_remediation_plan.md`](../plan/archive/2026-12-08_c99_3_remediation_plan.md) §2），`agy-code` 随 `T-20261208-c99-p1b-codegen` 领号登记
- **归属**：`compiler/src/verify/decl_check/`（函数返回 `ReturnSpec.error`、`TypeResult.error` 与 `RaiseStmt` 类型检查）
- **运行违例**：否（前端静态检查漏报；下游 C99 后端无法将非 `error` 标量编码为 `jn_error_t`）
- **现象**：原 `compiler/tests/spec_corpus/E0313/E0313-P5.jn` 写有 `fn mk_pair(fail: bool) -> (i64, bool) ! i64 { if fail { raise 1 } ... }`，违背 `R04 §1.1`（错误通道仅允许具名 `error` / 错误联合 / `AnyError`），但 `jenny check` 零诊断放行。`E0313-P5.jn` 已按 `REM-Q2 ①` 勘误为合法具名 `error E { Fail }`
- **复现**：`fn f() -> i64 ! i64 { raise 1 }` 执行 `jenny check` 零报错
- **修法 / 关闭条件**：另排 `verify/decl_check/` 专单，择定规范诊断码校验所有 `! E` 错误通道及 `raise` 表达式均为合法 `error` 类型或 `AnyError`，补反例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `agy-code` 按 `REM-Q2 ①` 随 `T-20261208-c99-p1b-codegen` 登记）

### D423

> **`compiler/tools/spec_corpus.ts` 对多 `.jn` 目录语料仅校验入口 `case.jn`，漏检依赖 `.jn` 实现体**

- **来源**：2026-12-08 用户拍板 `REM-Q2 ②`（[`2026-12-08_c99_3_remediation_plan.md`](../plan/archive/2026-12-08_c99_3_remediation_plan.md) §2），`agy-code` 随 `T-20261208-c99-p1b-codegen` 领号登记
- **归属**：`compiler/tools/spec_corpus.ts`
- **运行违例**：否（测试工具覆盖缺口）
- **现象**：多文件目录语料（含 `case.jn` 及依赖模块 `ext.jn` 等）在 `spec_corpus.ts` 中只调用入口 `case.jn` 检查，未检查包内依赖 `.jn` 实现体，导致原 `E0339-P60/ext.jn:20` 的真实 `E0211` 长期逃过 `E16` 语料门禁。`E0339-P60/ext.{jn,jni}` 已按 `REM-Q2 ②` 勘误（加 `TrivialCopy` 约束）且单检 `ext.jn` 0 错误
- **复现**：在任意多文件正例目录语料的依赖 `.jn` 实现体引入 `E0211` 等实现期错误，`node compiler/tools/spec_corpus.ts` 仅验 `case.jn` 不报错
- **修法 / 关闭条件**：另单增强 `compiler/tools/spec_corpus.ts`，对正例多文件目录的包内可达 `.jn` 实现体一并校验零错误，补自测后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `agy-code` 按 `REM-Q2 ②` 随 `T-20261208-c99-p1b-codegen` 登记）

### D424

> **前端 `verify/decl_check/compat.ts:177` 对 `heap T -> dyn Trait` 返回空 `OK` 未挂 `ToDyn` 隐式转换链**

- **来源**：2026-12-09 `agy-code` 于 `T-20261208-c99-p1b-codegen` 实施实测 `E0203-P4` AST 检出（遵循 `step0_notes` 定性要求与架构指南 §5 坑 7）
- **归属**：`compiler/src/verify/decl_check/compat.ts:177`（`!heapUnboxSite(...)` 分支直接返回 `OK` 空链，未像 `arena`/`gc` 一样挂出 `ToDyn`）
- **运行违例**：否（`C99-P1b` 严禁修改 `verify/`，暂在后端以临时措施 [`T22`](#临时措施) 补偿 vtable 收集与 `jn_dyn_t` 包装）
- **现象**：`E0203-P4.jn` 中 `fn show(d: dyn Show)` 调用点 `show(c)`（`c: heap C`）的实参 AST 节点 `e.coerce === undefined`，与 `arena T -> dyn Trait`、`gc T -> gc dyn Trait` 挂有 `ToDyn` 的不对称
- **复现**：对 `E0203-P4.jn` 跑 `prepareCheckedCoreProgram`，打印 `show(c)` 的 `args[0].value.coerce` 得 `undefined`
- **修法 / 关闭条件**：另排 `verify/decl_check/` 专单，在 `compat.ts:177` 为 `heap T -> dyn Trait` 产出 `ToDyn` 隐式转换链，同步删除后端 `// TEMP(T22)` 补偿分支并退役 `T22`
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `agy-code` 随 `T-20261208-c99-p1b-codegen` 登记，暂以 `T22` 隔离）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1a-d424-t22-todyn` 在 `verify/decl_check/compat.ts` 为 `heap T -> dyn Trait` 补挂 `ToDyn` 隐式转换链，移除 `mono.ts` 与 `emit_expr.ts` 全部 `// TEMP(T22)` 补偿并收窄 `coerceValToExpected` 为失败关闭，修正栈 `ToDyn` 非拥有视图 `tempAliveFlag` 与控制流臂尾 `Temp_stmt` 提升；`p1b_codegen_tests` 47/47 通过，含 AST `ToDyn` 锁与双后端矩阵）
  - → **已验收（根本，报告 2026-12-09_ref_1a_d424_t22_todyn_acceptance.md）**（2026-12-10 `claude-acceptance`：撤回变异 5 刀全红；留出探针另证 merge-base 基线因缺 `ToDyn` 漏检 7 类视图失效 / 逃逸（ASan heap-use-after-free），本单一并关闭）

### D425

> **`R08 §2.6` 与 `P-01 v2.2 §4.1` 文本回填：`String`/`String?` 默认只读形参改按 `const jn_str_t*`（`by_const_ptr`）传入**

- **来源**：2026-12-09 `T-20261208-c99-p1b-codegen` 决策单 `Q2=A`（[`T-20261208-c99-p1b-codegen_Q2.md`](../orchestrator/batches/B-20261208-c99-p1b-codegen/decisions/T-20261208-c99-p1b-codegen_Q2.md)）
- **归属**：`docs/design/specs/reference/08_ownership_and_borrowing.md` §2.6、`docs/design/specs/proposal/target_abi_and_32_64_layout_proposal.md` §4.1（代码侧 `abi.ts` 与 `E49 T03` 已在 `C99-P1b` 落地）
- **运行违例**：否（代码侧健全性红线已在 `C99-P1b` 根除，本条仅追踪规范/提案文档同步）
- **现象**：原 `R08 §2.6` 与 `P-01 v2.2 §4.1` 将默认只读 `String`/`String?` 同时定为 `caller_place` 与 16B `by_value` 例外，在 `E0207-P5`（`fn good(p: String) -> dyn Show { return p }`）擦除为 `dyn Show` 时取 `&__arg_0_p` 导致退栈悬垂（ASan `stack-use-after-return`）。按用户拍板 `Q2=A`，`C99-P1b` 已将 `abi.ts` 的 `String`/`String?` 移出按值例外（收敛为仅 `heap U`/`gc U` 两项真指针）并更新 `E49 T03`，实测 ASan+UBSan 全绿
- **复现**：见 `compiler/tests/spec_corpus/E0207/E0207-P5.jn` 及 `compiler/tests/c99/p1b_codegen_tests.ts` `P1F_E0207-P5_wrapped`
- **修法 / 关闭条件**：复工 `C99-3` 时连同 `REM-Q1=A`（`R03` 多态递归上限）同批回填 `R08 §2.6` 与 `P-01 v2.2 §4.1` 条文后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `agy-code` 按决策单 `Q2=A` 随 `T-20261208-c99-p1b-codegen` 登记；代码与 `E49` 已落地，待 `C99-3` 回填规范文本）
  - → **已修，待独立验收**（2026-12-09 `agy-code` 于 `T-20261209-c99-3-diff-exit` 同批回填 `docs/design/specs/reference/08_ownership_and_borrowing.md` §2.6 与 `docs/design/specs/proposal/target_abi_and_32_64_layout_proposal.md` §4.1，将 `String`/`String?` 默认只读传参统一改为 `const jn_str_t*`，按值例外收敛为仅 `heap U`/`gc U` 两项真堆指针，与 `abi.ts` 及 `E49 T03` 1:1 对齐）
  - → **已验收（根本，报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**（2026-12-09 `claude-acceptance` 返工复核：`R08 §2.6` 与 `P-01 v2.2 §4.1` 回填与 `Q2=A` 及 `abi.ts` `by_const_ptr` 实现一致；全量差分 `--full --sanitize` `759 / 92 / 8 / 0` 零消毒器报错）

### D426

> **C99 后端：结构体视图字段（路径左值）重绑 arena 视图时守卫移交不完整（同层旧守卫不释放、跨层失败关闭）**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)）留出探针 [`defect/d426_struct_field_view_rebind.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d426_struct_field_view_rebind.jn)
- **归属**：`compiler/src/backend/c99/emit_stmt.ts`（`emitAssignStmt` 视图赋值分支：`arenaGuardSlots` 三步覆写只覆盖 `s.target.path.length === 0` 的整变量重绑）
- **运行违例**：否（同层为保守误报 `Borrowed`；跨层编译失败关闭）
- **现象**：`struct W { f: []i64 }`，`var w: W = W { f: s2.get()? }` 后同层 `w.f = s1.get()?`：`jrt` 释放 `s2` 读守卫（`probe(s2)` 得 20），C99 仍持有（`probe(s2)` 得 100），同程序结果 `100210` vs `101010`；把 `w.f = s1.get()?` 放进内层 `if` 块，C99 自 `C99-P1b` 起报 `VIEW_REBIND_GUARD_UNTRACKED` 拒绝编译（merge-base `e9f38a7c` 基线编译通过但在内层块出口释放守卫，`get_mut()` 误成功，即 `D411` 同类漏报）
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d426_struct_field_view_rebind.jn --backend=c99 --all`（失败关闭）；去掉 `fw_cross` / `cross_scope` 后对比 `--backend=js` 与 `--backend=c99` 的 `fw` 返回值
- **修法 / 关闭条件**：把 `arenaGuardSlots` 由“具名局部整变量”推广到“含视图字段的局部聚合变量 + 字段路径”，路径赋值时按字段叶释放旧守卫、按目标变量声明深度移交新守卫；补同层/跨层字段重绑双后端对拍后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `claude-acceptance` 登记；同层分歧 merge-base `e9f38a7c` 基线 1:1 复现；跨层基线为漏报、`C99-P1b` 起改为失败关闭；`ledger_seq.ts alloc D 5 --task T-20261208-c99-p1b-codegen` 领号）

### D427

> **`raise` 有载荷错误变体缺实参时 `check` 抛 `TyCoverageError`**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)）编写探针时发现，[`defect/d427_raise_missing_payload_ice.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d427_raise_missing_payload_ice.jn)
- **归属**：`compiler/src/verify/decl_check/`（`RaiseStmt` 对错误变体构造的实参个数 / 载荷校验与定型）
- **运行违例**：否（检查器崩溃，程序不被接受）
- **现象**：`error E1 { A(i64) }`，`fn f(fail: bool) -> i64 ! E1 { if fail { raise E1.A } return 1 }`，`check` 抛 `TyCoverageError: 内部错误：覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（FieldExpr …）`；应报变体实参个数不符的诊断
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d427_raise_missing_payload_ice.jn`
- **修法 / 关闭条件**：`raise` 的操作数按错误变体签名校验实参个数并报规范诊断码，补反例语料后关闭（可与 `D422` 同单）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-acceptance` 登记；merge-base `e9f38a7c` 基线 1:1 复现，与 `C99-P1b` 无关）

### D428

> **`jrt`：无绑定名 `catch <值>` 丢弃的错误值不析构 `String` 载荷，误报 `LEAK`**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)）探针 [`defect/d428_jrt_catch_noname_payload_leak.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d428_jrt_catch_noname_payload_leak.jn)
- **归属**：`compiler/src/backend/js/`（`CatchExpr` 无绑定名分支的错误值析构）
- **运行违例**：参考执行侧误报（被测程序本身无泄漏；C99 `live_allocs == 0`）
- **现象**：`error E2 { B(String) }`，`r2() catch 400` 在 `jrt` 报 `[LEAK] strbuf String … 结束时仍存活`；`r2() catch e { 400 }` 通过；C99 两种写法 `JENNY_AUDIT_LIVE_ALLOCS == 0`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d428_jrt_catch_noname_payload_leak.jn --all`
- **修法 / 关闭条件**：`jrt` 无绑定 `catch` 走与具名绑定相同的错误值析构路径，补双后端泄漏对拍语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-acceptance` 登记；merge-base `e9f38a7c` 基线 1:1 复现）

### D429

> **`jrt`：定长数组派生切片调用用户 `impl Trait for []T` 方法报 `illtyped`**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)）探针 [`defect/d429_jrt_array_slice_trait_method.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d429_jrt_array_slice_trait_method.jn)
- **归属**：`compiler/src/runtime/jrt.ts`（接收者分派把数组派生的 `view` 未归为 `[]T` / `mut []T`；疑与 [`D351`](#d351) `recvNode` 同族）
- **运行违例**：否（参考执行失败关闭 `illtyped`）
- **现象**：`impl Sum for []i64 { fn total(self) -> i64 }`，`val r: []i64 = arr.as_slice(); r.total()`（`arr: [3]i64`）或 `val m: mut []i64 = arr.as_mut_slice(); m.total()`，`check` 零诊断，`jrt` 报 `illtyped：未定义的方法 view.total`；同写法改用 `Vec` 派生切片正常；C99 三例均得正确值
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d429_jrt_array_slice_trait_method.jn --all`
- **修法 / 关闭条件**：`jrt` 接收者分派统一按静态类型 `[]T` / `mut []T` 查用户 `impl`，不依赖运行期载体来源；补数组 / `Vec` 派生成对语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-acceptance` 登记；merge-base `e9f38a7c` 基线 1:1 复现）

### D430

> **C99 后端：`new heap <自由函数名>` 装箱为 `heap fn` 生成非法 C**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)）探针 [`defect/d430_c99_new_heap_fn_item.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d430_c99_new_heap_fn_item.jn)
- **归属**：`compiler/src/backend/c99/emit_expr.ts`（`emitNewExpr` 对 `TypeFn` 操作数未构造 `jn_fn_heap_t { env, call }`）
- **运行违例**：否（原生编译失败关闭）
- **现象**：`val g: heap fn(i64) -> i64 = new heap add3`（`add3` 为顶层函数）在 C99 生成 `jn_fn_heap_t` 被赋 `void*` 的 C，clang 报 `assigning to 'jn_fn_heap_t' from incompatible type 'void *'`；`jrt` 通过；闭包写法 `new heap fn[copy k](x: i64) -> i64 => …` 正常
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d430_c99_new_heap_fn_item.jn --backend=c99 --all`
- **修法 / 关闭条件**：`emitNewExpr` 对函数项操作数复用 `ensureFreeFnClosureThunk` 统一 ABI 适配器构造 `heap fn` 胖指针，补双后端对拍后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `claude-acceptance` 登记；merge-base `e9f38a7c` 基线同样编译失败）

### D431

> **C99 黄金事件流：非托管资源（`box` / `inst` / `buf` / `strbuf` 等）细粒度 `drop_event` 能力缺口**

- **来源**：2026-12-09 `agy-code` 于 `T-20261209-c99-3-diff-exit` 实现双后端黄金事件流比对器 `c99_diff.ts` 时核对基线（`ledger_seq.ts alloc D 4 --task T-20261209-c99-3-diff-exit` 领号）
- **归属**：`compiler/runtime/` + `compiler/src/backend/c99/`（黄金事件流 `drop_event` 仅发射 `gc_drop` 与用户自定义 `drop` 钩子，未对非托管壳释放逐条发射 `drop_event`）
- **运行违例**：否（非健全性；原生资源零泄漏由 `RT-01` `JENNY_AUDIT_LIVE_ALLOCS == 0` 与 Linux ASan/LSan 严格守卫）
- **现象**：`jrt` 在清理 `box` / `inst` / `buf` / `strbuf` 等非托管对象时逐条发射 `drop_event`，而 C99 运行期当前仅记录 `gc` 对象回收（`gc_drop`）与用户自定义 `drop` 钩子；因此 `c99_diff.ts` 在比对黄金流时显式按本台账忽略非托管壳 `drop_event`，并在 JSON 报告中逐用例输出过滤计数（用户自定义 `drop` 与 `gc_drop` 仍严格 1:1 比对）
- **复现**：对比 `compiler/tests/golden_events/gc/02_composite_drop_hook.jn`（`--fn composite_drop`）与 `compiler/tests/golden_events/gc/04_fallback_sweep_cycle.jn`（`--fn sweep_cycle_flow`）在 `jrt --golden-events` 与 `c99 --golden-events` 的 `drop_event` 集合
- **修法 / 关闭条件**：若后续需要双后端非托管壳 `drop_event` 逐条对拍，在 C99 析构点补充 `JN_GOLDEN_DROP_EVENT` 并在 `c99_diff.ts` 撤除非托管 `drop_event` 过滤后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `agy-code` 随 `T-20261209-c99-3-diff-exit` 登记）

### D432

> **静态单态化上限 `MONO_DEPTH_LIMIT = 64` 下无界多态递归（`E0305-P3`）留待 `v0.3` 字典传递**

- **来源**：2026-12-09 `agy-code` 于 `T-20261209-c99-3-diff-exit` 落实 `REM-Q1=A`（[`R03 §3.1`](../design/specs/reference/03_traits_and_generics.md)）与 `c99_diff.ts --full` 全量语料豁免清点时登记
- **归属**：`compiler/src/backend/lower/mono.ts` / `v0.3` 字典传递后端（`R03 §3.2` `JnTypeDict` / `JnWitnessDict`）
- **运行违例**：否（静态单态化超限严格失败关闭）
- **现象**：`E0305-P3` 中泛型函数以嵌套构造类型实参递归调用自身（`f<T>` 递归展开 `f<Wrap<T>>`），在静态单态化深度上限 `64` 下必然触发超限失败关闭；已按 `REM-Q1=A` 在 `R03 §3.1` #3 明确静态单态化深度上限 `64`，并在 `c99_diff.ts` `EXPLICIT_EXEMPTIONS` 显式登记 `E0305-P3`（`poly_rec_v0_3`）
- **复现**：`cd compiler && node src/jenny.ts run tests/spec_corpus/E0305/E0305-P3.jn --backend=c99`
- **修法 / 关闭条件**：`v0.3` 落地 `R03 §3.2` 动态字典传递路径并支持无界多态递归后，移除 `c99_diff.ts` 中 `E0305-P3` 豁免并跑通双后端对拍后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `agy-code` 随 `T-20261209-c99-3-diff-exit` 登记）

### D433

> **`gc_weak(upgrade)` 黄金事件流跨后端双侧根因差异（`jrt` 漏传 `gcHost` + C99 临时副本规范化未写回原变量）**

- **来源**：2026-12-09 `claude-acceptance` 第 0 步复核（`step0_notes` #1）与 `agy-code` 于 `T-20261209-c99-3-diff-exit` 黄金事件流实测登记
- **归属**：双侧根因——① `compiler/src/runtime/jrt.ts:9653`（调用 `gcWeakUpgrade` 漏传 `this.gcHost` 参数）；② `compiler/src/backend/c99/emit_domains.ts`（`tryEmitGcInstanceCall` 对 `upgrade()` 先拷贝弱引用到局部临时 `__gw_` 再传 `&__gw_` 给 `__jn_gc_weak_upgrade`，规范化写回只落在临时副本上、原弱变量未被清零）
- **运行违例**：否（功能语义与返回值双侧一致，仅 `gc_weak(upgrade)` 事件发射与 C15 弱引用就地规范化写回存在上述双侧差异）
- **现象**：对已回收目标调用 `w.upgrade()` 时，① `jrt` 因 `jrt.ts:9653` 漏传 `this.gcHost` 未向黄金事件流发射 `gc_weak(upgrade)`；② C99 发射了 `gc_weak(upgrade)`，但 `emit_domains.ts` 先把弱引用拷贝到 `__gw_` 再规范化，导致原弱变量未原地清零（下次再调用还会再次走失效分支并触发规范化事件）。因此 `c99_diff.ts` 暂按本台账在跨后端比对中排除 `gc_weak(upgrade)` 事件（并在 JSON 报告逐用例计数）
- **复现**：查看 `compiler/src/runtime/jrt.ts:9653` 与 `compiler/src/backend/c99/emit_domains.ts` `tryEmitGcInstanceCall` 中 `upgrade` 分支，并用 `compiler/tests/golden_events/gc/01_lifecycle_shadow_weak.jn`（`--fn lifecycle_weak`）与 `compiler/tests/golden_events/gc/04_fallback_sweep_cycle.jn`（`--fn sweep_cycle_flow`，第 42 行）对比双侧 `--golden-events`
- **修法 / 关闭条件**：**两侧都修好**（① `jrt.ts` 补传 `this.gcHost` 使 `jrt` 正常发射 `gc_weak(upgrade)`；② C99 `emit_domains.ts` 对左值弱引用直接传原槽地址完成就地 C15 规范化写回），**并撤掉 `c99_diff.ts` 里的 `gc_weak(upgrade)` 跨后端排除**，双侧 `01_lifecycle_shadow_weak.jn` 与 `04_fallback_sweep_cycle.jn` 黄金流 1:1 零过滤通过后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `agy-code` 按 `claude-acceptance` 第 0 步核对补充 #1 随 `T-20261209-c99-3-diff-exit` 完整登记双侧根因）

### D434

> **`for_unique_iter` 迭代托管容器时 `gc_guard(Read)` 进入/退出粒度跨后端差异（循环外一次性 vs 逐轮进入）**

- **来源**：2026-12-09 `agy-code` 于 `T-20261209-c99-3-diff-exit` 落实第 0 步设计卡 `R3`（`for_unique_iter` 不得发 `Reserve`/`upgrade`/`Write`）及黄金事件流核对时登记
- **归属**：`compiler/src/backend/c99/emit_stmt.ts`（`for_unique_iter` 托管容器只读守卫作用域位于循环外，而 `jrt` 在迭代每轮内进入/退出）
- **运行违例**：否（C99 与 `jrt` 均严格只持有只读守卫 `Read`、绝不触发 `Reserve`/`upgrade`/`Write`，并发/别名写冲突安全边界等价，已由 `E49 D20-3`（`struct Bag { pub items: Vec<heap Item> }`，`bagGuards.length >= 1` 且全为 `Read` 无 `upgrade`）回归锁死）
- **现象**：`for x in bag.items`（`bag: gc Bag`，其中 `items: Vec<heap Item>` 含 `UniqueMove` 元素触发 `for_unique_iter`）在 C99 于循环开始前一次性进入 `gc_guard(Read)`、循环结束后退出（空容器 1 次、$N$ 元素容器 1 次），而 `jrt` 在每次迭代步内进入/退出（空容器 0 次、$N$ 元素容器 $N$ 次），导致黄金事件流中 `gc_guard(Read)` 次数存在粒度差异
- **复现**：对比 `E49 D20-3`（`compiler/tests/c99/domains_modules_tests.ts` 中 `extra.jn`：`struct Bag { pub items: Vec<heap Item> }` 的 `for x in bag.items`）及空 `Vec` 变体在 `jrt --golden-events` 与 `c99 --golden-events` 下的 `gc_guard` 事件次数
- **修法 / 关闭条件**：若后续要求 `for_unique_iter` 守卫事件次数与 `jrt` 逐轮对齐，统一双侧循环守卫进入/退出位置并补充空容器与多元素容器黄金流对拍后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-09 `agy-code` 随 `T-20261209-c99-3-diff-exit` 登记）

### D435

> **检查器对经类型别名路径头的记录变体构造误拒（`enum` 报 `E0345`，`error` 经 `raise` 报 `E0203`）**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261209-c99-3-diff-exit` 独立验收留出探针 `H03`（报告 [`2026-12-08_c99_3_diff_exit_acceptance.md`](../tests/2026-12-08_c99_3_diff_exit_acceptance.md)）；merge-base `144dde9a` 基线副本同码同位置复现，非本单引入
- **归属**：检查器（`ConstructExpr` 记录变体头 `Alias.Variant { … }` 未先展开类型别名再查变体；`raise` 去向的视图逃逸判定同源误判）
- **运行违例**：否（保守误拒，不涉健全性）
- **现象**：`enum Color { Red, Rec { x: i64 } }`、`type C = Color` 后 `val c: Color = C.Rec { x: 9 }` 报 `E0345_TYPE_MISMATCH`“绑定初值：`C.Rec` 不能进入 `Color` 位置”；`error MyErr { Fail, Rec { code: i64 } }`、`type EA = MyErr` 后 `raise EA.Rec { code: 7 }` 报 `E0203_VIEW_STRUCT_ESCAPE`“视图不得进入错误载荷”。同一别名作元组变体 / 无载荷变体（`C.Val(7)`、`EA.Code(1)`、`EA.Fail`）、作模式头（`match c { C.Rec { x } -> x }`）以及原名构造（`Color.Rec { x: 9 }`、`raise MyErr.Rec { code: 7 }`）均零诊断；模块限定别名 `m1.ColA.Rec { x: 12 }`、`raise m1.ErA.Rec { code: 6 }` 同样误拒。按 `R02` 类型别名透明展开口径与 `D407` 已收口的别名路径头写法，记录变体构造应与原名等价
- **复现**：单文件 `enum Color { Red, Rec { x: i64 } }` / `type C = Color` / `error MyErr { Fail, Rec { code: i64 } }` / `type EA = MyErr` / `fn f() -> i64 { val c: Color = C.Rec { x: 9 } return 0 }` / `fn g() -> i64 ! MyErr { raise EA.Rec { code: 7 } }`，`node compiler/src/jenny.ts check <文件>` 报上述两码；改写为原名后零诊断
- **修法 / 关闭条件**：检查器记录变体构造头与 `raise` 载荷判定前经唯一别名展开入口解析到真实名义类型（与 `D396`/`D407` 同一入口，不另立平行表），补 `spec_corpus` 别名记录变体构造正例（本地别名、成员导入别名、模块限定别名、`error` 别名经 `raise`）并跑通 `jrt` ↔ C99 对拍后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-acceptance` 随 `T-20261209-c99-3-diff-exit` 独立验收登记，基线既有、范围外）

### D436

> **C99 生成码把 `const void **` 传给 `void * const *` 形参，GCC 15 编译失败（Clang 只警告）**

- **来源**：2026-12-09 `claude-acceptance` 于 `T-20261209-v0-2-exit-check` 核对路线图 [`roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md) §5.1 第 3 条“Clang / GCC 消毒器”口径时补测（报告 [`2026-12-09_v0_2_exit_check.md`](../tests/2026-12-09_v0_2_exit_check.md) §3.3）；基线 `22ad8856` 导出副本同样 6 项失败，非 `d0fbcd81` / `7defd11f` 引入；经发号器 `origin/meta/ledger-seq` 领号（用户 2026-12-09 授权推送）
- **归属**：`compiler/src/backend/c99/`：只读形参与合成字典包装用字符串在 C 类型名前拼 `const`（如 `emit_expr.ts:296`/`:301` 只读实参取址、`emit_decl.ts:1079`/`:1328`/`:1701` 可空内层 `Clone`/`Eq` 包装的 `(const ${cTypeName}*)`）。`cTypeName` 本身是指针类型（`void*`）时，结果是“指向 const void 的指针的指针”，不是“指向 const 指针的指针”
- **运行违例**：否（编译期失败关闭，不会生成错误代码；ISO C 下属约束违例，Clang 以警告放行，GCC ≥ 14 默认报错）
- **现象**：Linux `aarch64`、`gcc 15.2.0`，`JENNY_CC=gcc node tools/c99_diff.ts` 常驻档 `69/4/0/6`，`--full` 档 `652/89/8/11`；11 项全部是同一条 `error: passing argument 1 of 'jn_dv_Clone_voidu2a_…' from incompatible pointer type [-Wincompatible-pointer-types]`（`expected 'void * const*' but argument is of type 'const void **'`）。失败用例：`G3:A13-R_8_scenarios`、`G4:01_cyclic_stress`、`G4:01_rc_only_debug`、`G4:01_rc_only_release`、`G4:04_cyclic_stress`、`G4:04_rc_only_debug`、`E0335-P3`、`E0345-P105`、`E0515-P42`、`E0515-P47`、`W0308-P5`。同命令用默认 Clang `21.1.8` 全绿
- **复现**：`node compiler/src/jenny.ts run compiler/tests/spec_corpus/E0335/E0335-P3.jn --all --backend=c99 --cc=gcc`（`val local_h: handle S = null` 处报错）
- **修法 / 关闭条件**：C 类型描述符提供唯一的“只读指针类型”拼写入口（指针类型用 `T * const *` 或 typedef 后再加 `const`），后端各处改读这一入口，不再按字符串前缀拼 `const`；`E48`/`E50` 增加 GCC 档（`JENNY_CC=gcc`，至少常驻档）并全绿后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-acceptance` 随 `T-20261209-v0-2-exit-check` 登记；基线既有、范围外，不计入两笔待验提交的缺陷）
  - → **已修，待独立验收**（2026-12-09 `claude-code` 随 [`T-20261209-d436-gcc-const-ptr`](../log/tasks/T-20261209-d436-gcc-const-ptr.md)：只读指针唯一拼写入口 `cConstPtr`（`backend/lower/layout.ts`，`T const*`），`backend/lower/abi.ts` 形参与 `backend/c99/` 各发射模块改读该入口；去掉 `emit_stmt.ts` 按 `cFieldType.startsWith("const ")` 反推指针捕获的字符串判定，改由生成处记录 `isPtrField`；驱动公共标志加 `-Werror=incompatible-pointer-types`；`E49` T14 静态守卫；`E50` 默认档增 GCC 常驻档）
  - → 补正（2026-12-09 同单）：`-Werror=incompatible-pointer-types` 改为只对 GCC 加；Clang 把本条与基线既有的丢弃 `const` 告警同归一个诊断子组，无法分开升级（后者另登 [`D437`](#d437)）。Clang 宿主上由 `E49` T14 静态守卫拦同类拼写回归
  - → **已验收（根本，报告 2026-12-09_d436_gcc_const_ptr_acceptance.md）**

### D437

> **句柄运行时经只读接收者槽位写回（弱柄归一化），C99 生成码丢弃 `const` 传参**

- **来源**：2026-12-09 `claude-code` 于 [`T-20261209-d436-gcc-const-ptr`](../log/tasks/T-20261209-d436-gcc-const-ptr.md) 自检：试验对 Clang 加 `-Werror=incompatible-pointer-types` 时，`node tools/c99_diff.ts --full --sanitize` 的 `G5:corpus:E0106-P6`、`G5:corpus:E0216-P17` 报 `passing 'const jn_handle_t *' to parameter of type 'jn_handle_t *' discards qualifiers`；经发号器领号（用户 2026-12-09 授权推送 `meta/ledger-seq`）
- **归属**：`runtime/c99/rt_handle.h:50` 起 `__jn_handle_get` / `__jn_handle_get_mut` / `__jn_handle_is_borrowed` / `__jn_handle_eq_weak` 形参为 `jn_handle_t*`；`rt_handle.c` `handle_normalize_weak` 在弱柄失效时写 `*h_slot = JN_HANDLE_NULL`。生成端 `backend/c99/emit_stmt.ts`（`__jn_handle_get_mut(${curPtr}, …)`）对只读接收者传 `const` 指针
- **运行违例**：否（被指对象不是 `const` 定义，C 层面不是未定义行为；两编译器均只告警）。语义层面：按规范只读的接收者绑定，其槽位可能被运行时改写为 `null`
- **现象**：基线即有告警（Clang `-Wincompatible-pointer-types-discards-qualifiers`、GCC `-Wdiscarded-qualifiers`），不影响编译与运行结果。Clang 把这一类与 `D436` 的嵌套指针不兼容同归一个子组，无法只对 `D436` 那类升级为错误，因此 `D436` 修复只对 GCC 加 `-Werror=incompatible-pointer-types`
- **复现**：`cd compiler && node tools/c99_diff.ts --full --filter E0106-P6`，在生成的 `mod_main.c` 编译输出里看到上述告警（加 `-Werror=incompatible-pointer-types` 时 Clang 报错）
- **修法 / 关闭条件**：先定口径：弱柄失效归一化是否允许写回只读接收者槽位。若不允许，运行时只读取用 API 改为 `jn_handle_t const*` 且不写回（失效时只返回错误码）；若允许，在规范写明该写回不算对只读绑定的修改，并在生成端显式转换、注明依据。完成后对 Clang 也加 `-Werror=incompatible-pointer-types`，`c99_diff --full --sanitize` 两编译器全绿后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-09 `claude-code` 随 `T-20261209-d436-gcc-const-ptr` 登记；基线既有，非本单引入）

### D438

> **`heap T` 泛型形参推不出类型实参（`E0345`）**

- **来源**：2026-12-10 `claude-acceptance` 于 `T-20261209-ref-1a-d424-t22-todyn` 独立验收留出探针 [`gap/g2_heap_t_param_infer.jn`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/gap/g2_heap_t_param_infer.jn)（报告 [`2026-12-09_ref_1a_d424_t22_todyn_acceptance.md`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance.md)），经 `ledger_seq.ts alloc` 领号
- **归属**：`compiler/src/verify/decl_check/`（泛型调用实参推断：形参类型 `heap T` 对实参 `heap A` 未把内层 `T ↦ A` 合一）
- **运行违例**：否（保守误拒）
- **现象**：`struct A { pub v: i64 }`，`fn g_heap<T: Boxable>(x: heap T) -> i64`、`fn g_heap_own<T: Boxable>(own x: heap T) -> i64`；`val h: heap A = new heap A { v: 3 }` 后 `g_heap(h)`、`g_heap_own(new heap A { v: 4 })` 均报 `E0345_TYPE_MISMATCH`“调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）”；显式写 `g_heap<A>(h)` 零诊断，`fn g_opt<T>(x: T?)` 以 `A?` 实参推断正常。merge-base `49658e9b` 基线诊断完全相同
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/gap/g2_heap_t_param_infer.jn`
- **修法 / 关闭条件**：泛型实参推断对 `heap` 等引用构造器形参按内层结构合一（与 `T?` / 具名泛型同口径）；补 `heap T` / `own heap T` 形参推断正例后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-10 `claude-acceptance` 随 `T-20261209-ref-1a-d424-t22-todyn` 验收登记；基线既有，非本单引入，与 `D424` 根因独立）

### D439

> **数组长度 / const 泛型实参位的 `.as<T>()` 让 `check` 抛 `TyCoverageError`**

- **来源**：2026-12-10 `claude-acceptance` 于 `T-20261209-ref-1d-d412-d419-const-eval` 独立验收留出探针 [`defect/ice_cast_in_const_arg.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_const_arg.jn)、[`defect/ice_cast_in_array_len.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_array_len.jn)（报告 [`2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md)），经 `ledger_seq.ts alloc` 领号
- **归属**：`compiler/src/verify/decl_check/decl_rules.ts`（S5e 覆盖不变式：类型内嵌常量表达式补型 `typeConstExpr` 只处理 `IdentExpr` / 整数字面量 / 一元负 / 二元算术，其余交 `probeType`，`CastExpr` 内层字面量未被补型）
- **运行违例**：否（检查器内部崩溃，失败关闭）
- **现象**：`struct Gn<const N: i64> { d: [N]u8 }` 下 `assert(sizeof<Gn<((3).as<i64>())>>() == 3)`，或 `val a: [((3).as<isize>())]u8 = [3]u8 { fill: 0 }`，`jenny check` 抛 `TyCoverageError`“覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（LiteralExpr@…）”，没有任何诊断码；同一 `.as<T>()` 写在 `const` 初值里（`const TR: i64 = (300).as<u8>().as<i64>()`）再以 `TR` 作实参则正常。merge-base `54821fb1` 基线报错完全相同（非本单引入）
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_const_arg.jn`（`ice_cast_in_array_len.jn` 同）
- **修法 / 关闭条件**：`typeConstExpr` 对 `CastExpr` 递归补型内层并以目标类型定型（或统一交 `synth` 定型整棵常量子树）；两份探针转为零诊断且 `jrt` / C99 取值一致后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 随 `T-20261209-ref-1d-d412-d419-const-eval` 验收登记；基线既有，非本单引入，与 `D412` / `D419` 根因独立）

### D440

> **类型集泛型内调固定返回 `isize` 的标量内建方法，`jrt` 误按 `T` 定型报 `illtyped`**

- **来源**：2026-12-08 标准库 `std.math` 泛型清障预演（[标准库前置清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N1`），2026-12-10 经 `ledger_seq.ts alloc D 3 --remote github` 正式领号
- **归属**：`compiler/src/backend/js/gen.ts`（类型集接收者 `n: T` 上调用标量内建方法时的返回类型定型）
- **运行违例**：否（`jrt` 失败关闭报 `illtyped`）
- **现象**：在 `fn ilog2<T: UnsignedInt>(n: T) -> isize` 内调用 `n.leading_zeros()`（以及 `count_ones` / `count_zeros` / `trailing_zeros` / `leading_ones` / `trailing_ones` 等 `scalars.jni` 中返回固定类型 `isize` 而非 `Self` 的方法）时，`check` 与 C99 通过，`jrt` 在以 `u8` 等非 `isize` 类型实例化时报 `illtyped: 整数 isize 不能隐式进入 u8`
- **复现**：`fn lz<T: UnsignedInt>(n: T) -> isize { return n.leading_zeros() }` 并以 `u8 { 8 }` 调用跑 `jenny run`
- **修法 / 关闭条件**：`gen.ts` 对类型集接收者的标量内建方法严格按内建签名真实返回类型（非 `Self` 时取固定返回类型，如 `isize` / `bool`）定型，不再无条件按 `__td.T` 做 `coerce`；全族类型集正例在 `jrt` + C99 64/32 位对拍全绿后关闭
- **状态轨迹**：
  - 已排单（🟡 Minor，2026-12-10 正式登记，排入 `v0.3` `Std-Found-2a` `T-20261210-std-found-2a-generics-invariant`）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`backend/js/gen.ts#exprTypeSetParam` 优先信任检查器注解 `e.ty` 并收紧未定型 `CallExpr` 固定非 `Self` 返回方法回退；`std_found_2a_tests` `leading_zeros`/`trailing_zeros`/`count_ones` 全族标量双端对拍全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D441

> **类型集泛型体内读取 `T.BITS` / `T.MIN` / `T.MAX` 等内建关联常量，C99 报 `UNRESOLVED_IDENT`**

- **来源**：2026-12-08 标准库 `std.math` 泛型清障预演（[标准库前置清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N2`），2026-12-10 经 `ledger_seq.ts alloc D 3 --remote github` 正式领号
- **归属**：`compiler/src/backend/c99/emit_expr.ts`（`emitFieldExpr` 对单态化后已绑定为具体标量的类型形参关联常量发射）
- **运行违例**：否（C99 编译期失败关闭）
- **现象**：在 `<T: UnsignedInt>` / `<T: SignedInt>` / `<T: Int>` / `<T: Float>` 泛型体内读取 `T.BITS` / `T.MAX` / `T.MIN`（及浮点关联常量）时，`check` 与 `jrt` 均通过，C99 后端将其掉入普通标识符查找报 `[UNRESOLVED_IDENT] 未解析标识符 T`
- **复现**：`fn bits_of<T: UnsignedInt>(_x: T) -> isize { return T.BITS }` 并以 `u8` / `usize` 实例化跑 `--backend=c99`
- **修法 / 关闭条件**：`emit_expr.ts`（及 `mono.ts` 如需常量替换）在单态化函数体内将已绑定为具体标量的类型形参 `T.CONST` 按具体标量类型发射对应内建关联常量值（含 32/64 位 `isize`/`usize` 的 `BITS`/`MIN`/`MAX`）；双后端 64/32 位对拍全绿后关闭
- **状态轨迹**：
  - 已排单（⚪ 能力缺口，2026-12-10 正式登记，排入 `v0.3` `Std-Found-2a` `T-20261210-std-found-2a-generics-invariant`）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`backend/c99/emit_expr.ts` 与 `backend/lower/mono.ts` 在 `resolveStaticTypePathHead` 改传 `substType`/`subTy`（试探性路径关闭严格关联抛错防误伤 `f64.NAN.is_nan()`）；`std_found_2a_tests` `T.BITS`/`T.MIN`/`T.MAX`/`T.EPSILON` 64/32 位双端全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D442

> **类型集泛型体内调用全体候选成员共有的内建协议关联函数（如 `T.default()`）误报 `E0339`**

- **来源**：2026-12-08 标准库 `std.math` 泛型清障预演（[标准库前置清障计划](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2 `N3`），2026-12-10 经 `ledger_seq.ts alloc D 3 --remote github` 正式领号
- **归属**：`compiler/src/verify/decl_check/`（类型集静态关联调用查找）+ `compiler/src/backend/js/gen.ts` + `compiler/src/backend/lower/mono.ts`
- **运行违例**：否（检查器保守误拒）
- **现象**：在 `<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>` / `<T: Numeric>` 泛型体内直接写 `T.default()` 时，尽管所有候选成员均实现了内建 `Default` 协议，检查器仍误报 `E0339`（必须额外冗余叠写 `<T: Int + Default>` 才能通过）
- **复现**：`fn zero_of<T: Int>() -> T { return T.default() }` 执行 `jenny check`
- **修法 / 关闭条件**：检查器在解析类型集形参静态关联调用时，检查全体候选成员是否共同满足对应内建协议（如 `Default.default()`）且返回/参数型一致；`jrt`（动态字典分发）与 C99（单态化展开）双后端全绿后关闭
- **状态轨迹**：
  - 已排单（⚪ 能力缺口，2026-12-10 正式登记，排入 `v0.3` `Std-Found-2a` `T-20261210-std-found-2a-generics-invariant`）
  - → **已修，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕根治：`verify/decl_check/member_access.ts` 与 `call_sig.ts#typeSetAssocFuncSig` 在全体候选满足 `Default` 时直接放行 `T.default() -> T`，`gen.ts#call` 经 `__td` 动态分派，`mono.ts` 同步登记派生 `Default`；新增 `E0339-P64`/`E0339-N219` 与 `std_found_2a_tests` 双端全绿）
  - → **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**（2026-12-10 `claude-acceptance` 复核：返工提交 `9d3027ca` 去掉实例方法蓝图查表的裸名回退，留出探针 H01～H16 全部符合预期，撤回变异 7 刀全部变红）

### D443

> **C99 按裸函数名回退查找蓝图契约，跨模块同名函数串挂契约**

- **来源**：`T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) §5，探针 `2026-12-10_std_found_2a_generics_invariant_probes/x_d443_pkg_contract_bare_name`）；2026-12-10 经 `ledger_seq.ts alloc D 4` 领号
- **归属**：`compiler/src/backend/c99/context.ts`（`blueprintContracts` 同时按唯一名和裸名登记）与 `compiler/src/backend/c99/emit_stmt.ts`（`collectFnContracts` 先查 `Owner.name` 再回退裸名 `decl.name`）
- **运行违例**：否（代码生成失败关闭；若同名函数形参恰好同名，可能把别的模块的契约织进来，造成误报 `CONTRACT_VIOLATION`）
- **现象**：包内模块 `demo3.util` 定义 `pub fn take(a: i64) -> i64`，入口 `import std.mem` 后调用 `util.take(7)`：`check` 零诊断，`jrt` 返回 `1007`，C99 报 `[UNRESOLVED_IDENT] 未解析标识符 dest (library/std/mem/mod.jni:11:11)`，即把 `std.mem.take` 的 `ensures dest == null` 织进了用户函数。merge-base 基线副本同样复现，与 `Std-Found-2a` 根因独立
- **复现**：`node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d443_pkg_contract_bare_name/demo3.jn m3`
- **修法 / 关闭条件**：契约查找只按声明唯一身份（唯一名或 `Owner.name`）匹配，删除裸名回退；补跨模块同名函数正反例，`jrt` 与 C99 对拍一致后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 登记，基线既有、范围外）

### D444

> **具体关联类型投影写在泛型类型实参位被误拒 `E0347`**

- **来源**：`T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) §5，探针 `2026-12-10_std_found_2a_generics_invariant_probes/x_d444_vec_concrete_proj_typearg.jn`）；2026-12-10 经 `ledger_seq.ts alloc D 4` 领号
- **归属**：`compiler/src/resolve/resolver.ts`（类型实参位点分路径先按关联常量判定）
- **运行违例**：否（保守误拒）
- **现象**：`impl Tr for Holder { type Item = u16 }` 后，`var v: Vec<Holder.Item> = Vec.new()` 报 `E0347`“`Holder.Item` 既不是类型也不是已知的关联常量”；`Vec<i64.U>`（原语宿主）同样被拒。同一投影写在 `val x: Holder.Item`、`sizeof<Holder.Item>()` 位置均正常。R03 §1.1 把具体关联投影当类型，类型实参位应同样接受。merge-base 基线副本同样复现
- **复现**：`node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d444_vec_concrete_proj_typearg.jn conc`
- **修法 / 关闭条件**：类型实参位的点分路径先按类型（含具体关联投影）解析，解析不到再按关联常量；与 [`D218`](#d218) 同一入口一并处理，补正反例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 登记，基线既有、范围外）

### D445

> **C99 对 `Vec<T.U>` 直接 `push(x.to_u())` 报 `EXT_OPAQUE_UNSUPPORTED`**

- **来源**：`T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) §5，探针 `2026-12-10_std_found_2a_generics_invariant_probes/x_d445_c99_vec_assoc_push.jn`）；2026-12-10 经 `ledger_seq.ts alloc D 4` 领号
- **归属**：`compiler/src/backend/c99/emit_expr.ts`（容器方法实参为返回关联投影的 trait 方法调用时的定型）
- **运行违例**：否（代码生成失败关闭）
- **现象**：`fn gen3<T: HasU>(x: T) -> i64 { var v: Vec<T.U> = Vec.new(); v.push(x.to_u()); return v.len().as<i64>() }`，以用户结构体 `MyInt` 实例化时 `check` 零诊断、`jrt` 返回 `1`，C99 报 `[EXT_OPAQUE_UNSUPPORTED] C99-2a 不支持外部不透明表达式（package）`；改成先 `val u: T.U = x.to_u()` 再 `v.push(u)` 则 C99 正常。用户宿主在 merge-base 基线副本同样复现，与本单原语宿主归约无关
- **复现**：`node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d445_c99_vec_assoc_push.jn g_user,g_prim`
- **修法 / 关闭条件**：容器方法实参按单态化后的元素类型定型，不落入外部不透明表达式分支；`jrt` 与 C99 对拍一致后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-10 `claude-acceptance` 登记，基线既有、范围外）

### D446

> **单文件 `import std.*` 后自声明结构体的固有 `impl` 被误报 `E0513`**

- **来源**：`T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) §5，探针 `2026-12-10_std_found_2a_generics_invariant_probes/x_d446_solo/orphan.jn`）；2026-12-10 经 `ledger_seq.ts alloc D 4` 领号
- **归属**：`compiler/src/module/package.ts`（无 `module` 头、无 `Tapestry.toml` 单文件的包归属）+ 检查器孤儿规则
- **运行违例**：否（保守误拒）
- **现象**：单文件 `import std.mem` 后声明 `struct Pt2 { pub x: i64 }` 与 `impl Pt2 { pub fn get(self) -> i64 }`，报 `E0513`“孤儿固有 impl——类型属包 std，不得在包 <目录名> 内编写固有 impl”；删掉 `import std.mem` 后零诊断、`jrt` 返回 `5`。文件自己声明的类型被算进了 `std` 包。merge-base 基线副本同样复现
- **复现**：`node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d446_solo/orphan.jn main_check --no-c99`
- **修法 / 关闭条件**：单文件自身声明的类型归属单文件所在的隐式包，不受导入的 `std` 模块影响；补正反例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 登记，基线既有、范围外）

### D447

> **C99 后端：常量接收者调用带实参的内建方法时实参被重复发射，失败关闭 `GC_EXPR_DUPLICATE_EMIT`**

- **来源**：`T-20261210-std-found-2b-p42-hw-intrinsics` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md) §5，探针 `2026-12-10_std_found_2b_p42_hw_intrinsics_probes/x01_d447_const_recv_args/`）；2026-12-10 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/backend/c99/emit_expr.ts` 方法调用路径头分支（路径头命中 `ctx.constDecls` 时，静态关联函数分支先经 `emitSingleCallArg` 发射全部实参，未命中静态调用后不失败关闭、继续落入“2c 实例方法调用”再次发射同一批实参）
- **运行违例**：否（代码生成失败关闭，拒绝产出二进制）
- **现象**：`const K: u64 = 0xFFFFFFFFFFFFFFFF` 后 `K.rotate_left(1)`、经成员导入的 `LIM.rotate_left(1)`、模块限定 `ar.LIM.wrapping_add(ar.LIM)` 在 `jenny run --backend=c99` 报 `[GC_EXPR_DUPLICATE_EMIT] … 对同一函数体表达式节点（LiteralExpr / FieldExpr）重复调用了 emitExpr`；`P-42` 新增的 `ar.LIM.widening_mul(ar.LIM)` 同样触发。无实参调用（`ar.LIM.count_ones()`）、先绑定局部 `val y: u64 = ar.LIM` 再 `y.rotate_left(1)`、算术 `ar.LIM + 0` 均正常；`check` 零诊断、`jrt` 全部通过。merge-base `f9ea0d63` 基线副本对 `e1`/`e2`/`e6` 1:1 复现，与 `P-42` 改动根因独立
- **复现**：`cd compiler && node src/jenny.ts run ../docs/tests/2026-12-10_std_found_2b_p42_hw_intrinsics_probes/x01_d447_const_recv_args/case.jn --fn e1 --backend=c99`（`e2`、`e6` 同；`e3`～`e5` 为通过对照）
- **修法 / 关闭条件**：路径头为常量值（非类型头）时不进入静态调用实参发射，或静态分支未命中时复用已发射实参而不重发；补 `E49` / `E50` 常量接收者 × 带实参内建方法的双后端回归锁后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-10 `claude-acceptance` 登记，基线既有、范围外）

### D448

> **具名错误 `variant_name()` 在 `jrt` 返回短名、在 C99 返回限定名**

- **来源**：`T-20261210-std-found-5-skill-refresh` 实施线 `agy-code` 双后端核对知识包 `AppError` 样例时顺带发现（任务日志 §6，本单红线禁改台账未登记）；独立验收线 `claude-acceptance` 留出探针 `2026-12-10_std_found_5_skill_refresh_acceptance_probes/H06_domains/h06_err_variant_name.jn` 复现（报告 [`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)）；2026-12-10 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/backend/c99/emit_builtin.ts` 错误方法分支 `variant_name` 取变体描述符 `qualified_name`；`compiler/runtime/jrt.ts` `variant_name` 取变体短名。规范 `R04 §1.1` / `R17 §4` 只写 `variant_name(self) -> str`（静态池字符串切片），未明文规定短名或限定名；`R17` 错误表的 `variantKey` 为短名
- **运行违例**：否（无内存 / 类型违例；同一程序在两后端观察到不同字符串，属双后端行为分歧）
- **现象**：`pub error AppError { NotFound = "item not found", ... }` 后 `val n: str = AppError.NotFound.variant_name()`，`assert(n == "NotFound")` 在 `jenny run`（`jrt`）通过、在 `jenny run --backend=c99` 报 `fault(CONTRACT_VIOLATION)`（C99 得 `"AppError.NotFound"`）；`check` 零诊断
- **复现**：`cd docs/tests/2026-12-10_std_found_5_skill_refresh_acceptance_probes/H06_domains && node <树>/compiler/src/jenny.ts run --all h06_err_variant_name.jn`（2/2 通过）与 `... run --backend=c99 --all h06_err_variant_name.jn`（`probe_vname => fault(CONTRACT_VIOLATION)`）
- **修法 / 关闭条件**：先在 `R04 §1.1` 明写 `variant_name` 返回短名（与 `variantKey` 一致）或限定名，再统一两后端并补 `E50` 双后端差分锁与规范语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 登记；merge-base `2b1631b4` 基线副本 1:1 复现，非本单引入、与本单纯文档改动根因独立）

### D449

> **`run --all` 枚举并执行导入依赖模块 `jenny_test` 围栏内的私有辅助函数**

- **来源**：`T-20261210-std-found-5-skill-refresh` 独立验收线 `claude-acceptance` 留出探针 `2026-12-10_std_found_5_skill_refresh_acceptance_probes/H03_member_import/h03.jn`、`H04_qualified_samename/h04.jn`（报告 [`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)）；2026-12-10 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：CLI `run --all` 入口函数枚举（`compiler/src/jenny_cli.ts` 的 `--backend=js` 与 `--backend=c99` 两路），枚举范围未限定为入口文件自身的顶层自由函数，且未排除依赖模块 `.jni` `jenny_test` 围栏内声明
- **运行违例**：否（`jrt` 误报 `fail`；C99 代码生成后 C 编译失败关闭）
- **现象**：只含 `import std.cmp.{min}` 与一个 `drive()` 的单文件：`jenny run --all` 列 17 项（通过 7、`fail` 1、`unrunnable` 9），`fail` 为 `library/std/cmp/mod.jni` 第 123 行 `jenny_test` 辅助 `must_not_call()`（体内 `assert(false)`）；`jenny run --backend=c99 --all` 报 `[C_COMPILE_FAILED] call to undeclared function 'jn_fn_must_not_call_…'`。`import std.mem` 时 `jrt` 另列 3 条依赖泛型 `unrunnable`、`import std.math` 时 `jrt` 列 5 项，C99 两者正常；`--fn drive` 在两后端均通过
- **复现**：`cd docs/tests/2026-12-10_std_found_5_skill_refresh_acceptance_probes/H03_member_import && node <树>/compiler/src/jenny.ts run --backend=c99 --all h03.jn`（编译失败）与 `... run --backend=c99 --fn drive h03.jn`（退出码 0）
- **修法 / 关闭条件**：`run --all` 只枚举入口文件（或入口模块）自身的顶层非泛型自由函数，排除依赖模块与 `jenny_test` 围栏内声明；两后端补回归用例后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-10 `claude-acceptance` 登记；merge-base `2b1631b4` 基线副本 1:1 复现，非本单引入、与本单纯文档改动根因独立）

## 临时措施

按[实施 SOP](../rules/implementation_sop.md) §4.1 登记：明知是补丁、根本解法在后续某段范围内的修法。到期未退役的由验收线在报告中单列；代码对应位置须标 `// TEMP(<编号>)`，由 `tools/preflight.ts` 第 4 项自动守卫。

| 编号 | 来源 | 位置 | 做了什么 | 为什么是临时的 | 由谁替换 | 用例 | 状态 |
| :-- | :-- | :-- | :-- | :-- | :-: | :-- | :-- |
| **T20** | `T-20261208-c99-p1a-lower` 第 0 步（R4） | `compiler/src/sema/type_id.ts`、`compiler/src/backend/lower/layout.ts`、`compiler/src/backend/c99/context.ts` | 新增 `TypeQueryContext.allowStackDynInAggregate?: boolean`（默认 `false`，仅 `c99`/`mono` 置 `true`），使聚合字段内的栈 `dyn` 降级为 2P `jn_dyn_t`，同时保持 `verify` 侧 `evalLayout` 零变化与顶层 `TypeDyn` 拒绝 | 让同一聚合类型（如 `struct Pair { d: dyn Show }`）在 `verify`（`sizeof<Pair>()` 报 `E0340`）与后端（`jn_dyn_t` 2P）存在双口径，因 `C99-P1a` 红线禁改 `verify/` 且 `D413` 尚未裁定 | `D413` 用户裁定并统一 `verify` 与后端布局口径后删除该开关及 `// TEMP(T20)` | `E0512-P2`、`W0203-P6`、`compiler/tests/c99/p1a_lower_tests.ts` | 在用（已挂标 `// TEMP(T20)`）；用户 2026-12-09 裁定 `T20`～`T22` 选 A：作为 `v0.2` 已知限制，延期到 `v0.3` 退役；→ **已退役，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1b-d413-t20-agg-dyn-layout` 随 `D413` 根治删除 `allowStackDynInAggregate` 开关与全部 5 处 `// TEMP(T20)`，`git grep "TEMP(T20)" compiler/` 与 `git grep "allowStackDynInAggregate" compiler/` 均为 0）；→ **已验收（根本，报告 2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md）** |
| **T21** | `T-20261208-c99-p1a-lower` 决策单 Q1（选项 A） | `compiler/src/sema/type_id.ts`（`evalLayout` `case "TypeName"` 顶部） | 对经 `ctx.resolveType` 后仍为未归约具体关联投影（`isConcreteAssocProj(t)`）的类型返回 `null` 失败关闭，使 `verify` 对 `sizeof`/`alignof<Holder.Item>()` 临时报 `E0340` 阻断 `jrt` 静默退化为宿主 `Holder` 布局 | 按 `R03 §2.2` 具体关联投影应得合法编译期布局，因 `C99-P1a` 红线禁改 `verify/` 与 `backend/js/`，先失败关闭防止 `jrt` 静默算错（24 vs 1） | `D414` 专单将 `verify` 与 `jrt` 接入中立层关联投影归约器后，确认三处按目标类型放行并移除 `// TEMP(T21)` 临时标注（保留防未归约兜底） | `compiler/tests/c99/p1a_lower_tests.ts`（`sizeof`/`alignof`/`typeid<Holder.Item>()` 三条探针） | 在用（已挂标 `// TEMP(T21)`）；用户 2026-12-09 裁定 `T20`～`T22` 选 A：作为 `v0.2` 已知限制，延期到 `v0.3` 退役；→ **已退役，待独立验收**（2026-12-10 `agy-code` 于 `T-20261210-std-found-2a-generics-invariant`〔提交 `2961248a` / `a38d3ed0`〕随 `D414` 根治移除 `// TEMP(T21)` 标注并保留未归约投影失败关闭兜底，`git grep "TEMP(T" compiler/` 为 0）；→ **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）** |
| **T22** | `T-20261208-c99-p1b-codegen` 实施（`step0_notes` 隐式转换定性） | `compiler/src/backend/lower/mono.ts`、`compiler/src/backend/c99/emit_expr.ts`（`coerceValToExpected` `TypeDyn` 分支） | 对无 `e.coerce` 链的 `heap T -> dyn Trait` 实参/去向补充 vtable 收集与 `jn_dyn_t` 包装 | 前端 `verify/decl_check/compat.ts:177` 漏挂 `ToDyn`（`D424`），因 `C99-P1b` 红线禁改 `verify/`，先在后端做最小补偿保 `E0203-P4` 通过 | `D424` 专单在 `compat.ts:177` 补挂 `ToDyn` 后删除两处 `// TEMP(T22)` 补偿分支 | `E0203-P4`、`compiler/tests/c99/p1b_codegen_tests.ts` `P1F_E0203-P4_borrowed_heap_to_dyn_no_double_free` | 在用（已挂标 `// TEMP(T22)`）；用户 2026-12-09 裁定 `T20`～`T22` 选 A：作为 `v0.2` 已知限制，延期到 `v0.3` 退役；→ **已退役，待独立验收**（2026-12-10 `agy-code` 于 `T-20261209-ref-1a-d424-t22-todyn` 随 `D424` 根治删除全部 `// TEMP(T22)` 补偿分支，`git grep "TEMP(T22)" compiler/` 为 0）；→ **已验收（根本，报告 2026-12-09_ref_1a_d424_t22_todyn_acceptance.md）** |
| **T23** | `T-20261210-std-found-3-std-test-gates`（`Std-Found-3`，第 0 步核对补充 6） | `tools/std_test/c99_gate.ts`（`prepareHoldoutC99Input` 路径 3，约第 182–290 行） | 仓外无清单 `--holdout` 探针导入非 `std` 自定义包时，工具侧按物理行号重解析探针各段，借用目标包上下文逐段跑 `checkModuleReport` 注入类型标注，再与目标 `coreFiles` 合并送入 `runC99BlueprintTests`（`entryBlueprintFiles` 只放探针段） | `Std-Found-3` 并行红线禁改 `compiler/src/`，编译器 `prepareCheckedCoreProgram` 没有“借用指定包上下文”的官方入口，只能在工具侧复刻一段装配流程（平行装配路径） | `compiler/src/` 解禁后，`check_file.ts#prepareCheckedCoreProgram` 提供官方包覆盖入口（如 `pkgOverride`），`c99_gate.ts` 改为直接调用并删除路径 3 | `tools/tests/std_test_test.ts` `7b`（仓外 holdout C99 只跑探针 2 条且零分叉）；验收探针 `2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh` H09 | 在用（代码未挂 `// TEMP(T23)` 标注：本单红线与验收线可写范围都不允许回改 `tools/`，由退役单或下一张触碰 `c99_gate.ts` 的单补挂）；2026-12-10 `claude-acceptance` 登记（报告 2026-12-10_std_found_3_std_test_gates_acceptance_rework.md） |
| **T24** | `T-20261210-std-found-3-std-test-gates`（`Std-Found-3`，第 0 步核对补充 3 / 6） | `tools/std_test/c99_gate.ts`（`normalizeCaseKey`，约第 51–70 行） | 双后端对拍时，把 `jrt` 裸蓝图断言用例名 `<file>:<line>` 与 C99 的 `assert#<n>@L<line>` 统一归一成 `assert@L<line>`，再按多重集合计数比较 | 两个后端对同一 `BlueprintAssert` 的命名不一致（`backend/js/gen.ts` 与 `backend/c99/emit_stmt.ts`），并行红线禁改 `compiler/src/`，只能在工具侧按名字形状归一 | `compiler/src/` 解禁后，统一 `jrt` / C99 对 `BlueprintAssert` 的用例命名，`c99_gate.ts` 删除归一化、改为按原名比较 | `tools/tests/std_test_test.ts` `7e`（含同行多断言、计数分布不同反例）、`9b`（真实 `library/std/cmp/mod` 12/12 双端对齐） | 在用（代码未挂 `// TEMP(T24)` 标注，原因同 `T23`）；2026-12-10 `claude-acceptance` 登记（报告 2026-12-10_std_found_3_std_test_gates_acceptance_rework.md） |

_（已退役的 `T1`～`T19` 均已归档至 [`compiler_archive.md`](./compiler_archive.md#临时措施已退役)。）_

## 变更记录

- 2026-11-26：台账拆分（`claude-code`，[任务日志](../log/tasks/T-20261126-ledger-split.md)）：已关闭的 211 条 `D` 条目、已退役的 12 条临时措施和拆分前的全部变更记录整行移到 [`compiler_archive.md`](./compiler_archive.md)，本文件留 57 条开放 `D` 条目（含部分关闭的 `D41`、`D126`、`D127`）与在用的 `T12`、`T14`；`D181` 的验收报告已写明关闭但状态列没回写，按报告补记后归档。
- 2026-11-26：台账格式优化（`agy-code`，[任务日志](../log/tasks/T-20261126-ledger-format-redesign.md)）：将 `compiler.md` 改为“7 列精简总览表 + `### Dxxx` 详情卡片”结构；同步更新 `tools/preflight.ts` 第 7 项与编排器验收回写守卫，支持卡片内 `- **状态轨迹**：` 只追加及总览/详情编号一致性校验；展开 8 处失效“同上”来源，补全 `D170` 历史缺列截断，精简过时 R15 卷首说明。
- 2026-12-07：台账归档（`agy-code`，[任务日志](../log/tasks/T-20261207-compiler-archive-migrate-and-archive.md)）：在先将 [`compiler_archive.md`](./compiler_archive.md) 迁为新版卡片格式（`6b69e6ba`）后，将已验收关闭的 98 条 `D` 条目（含总览行与整张详情卡片）与全部 7 条已退役临时措施（`T12`、`T14`～`T19`）按编号升序归档至 `compiler_archive.md`；本文件留 78 条未完全关闭的 `D` 条目（含部分关闭的 `D126`、`D147` 与暂缓的 `D46`），当前无在用临时措施；顺手转义 `D382` 总览摘要中的 `|`。
