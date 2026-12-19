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
| [**D95**](#d95) | `shared(atomic)` 载荷未限制为原子标量 | formal F1 对账 | 规范 + predicates.ts | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D123**](#d123) | 部分构造表达式在解析层报 `E0105` 而非语义 `E0314`/`E0315` | 规范待补清点 | frontend/rd_parser | 🟡 Minor | 已拍板 | 构造/字面量小单 |
| [**D126**](#d126) | 构造器组合矩阵（① `E0203` 改矩阵；② vNext 各行漏检） | 规范待补清点 | 规范 + decl_check | 🟡 Minor | 部分关闭 | ① 已验收（`T-20261128-next00-matrix-sync`）；② 随 vNext |
| [**D129**](#d129) | `E0313` 浮点字面量溢出 / 下溢漏报 | 规范待补清点 | decl_check 字面量定型 | 🟡 Minor | 开放 | 构造/字面量小单 |
| [**D130**](#d130) | `W0202` 增量构建摘要差分缺少 CLI 驱动入口 | 规范待补清点 | 构建驱动 / CLI | ⚪ 能力缺口 | 开放 | 增量构建（待排期） |
| [**D131**](#d131) | `async fn drop` 与钩子内 `.await` 未报 `E0222` | 规范待补清点 | sema / 钩子检查 | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D132**](#d132) | `E0224` 未实现（依赖 `std.fiber`） | 规范待补清点 | sema / 并发检查 | 🟡 Minor | 开放 | 随 vNext（S3 并发库） |
| [**D146**](#d146) | `jrt` 对元组载体内的 `borrow(mut) T` 位不报类型混淆 | S2.2-4 反例验证 | gen.ts / jrt coerce | 🟡 Minor | 开放 | 待排期 |
| [**D147**](#d147) | `gen`/`jrt` 缺 `val` 解构与栈闭包 `own` 捕获（6 反例 skip） | S2.2-4 反例验证 | backend/js/gen.ts | 🟡 Minor | 部分关闭 | val 解构部分已验收（P-29 第一步）；栈闭包 own 捕获待排期 |
| [**D154**](#d154) | `fuzz` 取 guard（`get`/`get_mut`）算子规则码占比偏低 | S2.2 准出修复 | tools/fuzz.ts | 🟡 Minor | 开放 | 待排期 |
| [**D161**](#d161) | `i128` / `u128` / `f16` 缺少 `E0109` 门禁规则 | 规范特性清点 | syntax/types 门禁 | 🟡 Minor | 已拍板 | 与 D162 合小单 |
| [**D162**](#d162) | `next/00` 中多处 deferred 状态注释过时 | 规范特性清点 | 规范（next/00） | 🟡 Minor | 已拍板 | 与 D161 合小单 |
| [**D166**](#d166) | `@spin` 只有解析无语义且缺少 `E0109` 门禁 | `@spin` 实测 | 门禁 + next/00 | 🟡 Minor | 已验收 | T-20261211-s3-spin-1-platform-if-d166-d241 |
| [**D190**](#d190) | 用户算符调用无 `implId` 注解，检查器外三处各自选提供者 | 用户算符设计卡 R2 | borrow_cfg / gen / jrt | ⚪ 结构债 | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D218**](#d218) | 类型实参位关联常量被拒时一律报 `E0347`，原因不准 | D217 返工验收 | resolve/resolver.ts | 🟡 Minor | 开放 | 待排期 |
| [**D223**](#d223) | 泛型 trait 的 `impl` 方法签名未代入 trait 形参被误拒 | P-32 起草实测 | decl_rules.ts sigCompat | 🟡 Minor | 开放 | 另案（待排期） |
| [**D228**](#d228) | 无 `.jni` 模块公开签名引用更窄可见性类型/trait 无规则 | P-32 v2 修订 | 规范（surface/02）+ 编译器 | ⚪ 议题 | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：禁止公开签名泄漏更窄可见性类型/Trait（对齐 `.jni` 口径），待排期落规范与检查 |
| [**D229**](#d229) | 泛型调用实参不满足约束时同一次调用重复报 3 条 `E0515` | P32-1 验收 | decl_check 泛型调用 | 🟡 Minor | 开放 | 待排期 |
| [**D230**](#d230) | 模块限定类型集候选在跨模块条件 `impl` 匹配中被误拒 | D209 验收 | decl_check/bounds.ts | 🟡 Minor | 开放 | 待排期 |
| [**D234**](#d234) | `[][]T` 与 `Vec<[]T>` 经路径中段写入元素规范口径待定 | D233 验收 | 规范（core/02）+ ownership | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：维持只读拒绝 `E0106`（不绕过内层 `[]T` 只读约束），待补规范条款与语料后关闭 |
| [**D235**](#d235) | 跨包同名模块（`lib`）成员导入调用时 `FlowImpl` 摘要串号 | D233 验收 | ownership_checker.ts | 🟡 Minor | 开放 | 待排期 |
| [**D237**](#d237) | 嵌套泛型别名代入视图时误报 `E0203` 而非 `E0305` | P-33 验收 | decl_check 别名展开 | 🟡 Minor | 开放 | 待排期 |
| [**D239**](#d239) | `E0515-N44` 多场景混写 & 两处手写内建泛型名单未复用常量 | P-33 验收 | 语料 / bounds / ownership | ⚪ 结构债 | 开放 | 待排期 |
| [**D240**](#d240) | `matchBrokenImport` 另写一份导入路径候选规则，存在漂移风险 | D72/D226 验收 | module/package.ts | ⚪ 结构债 | 开放 | 待排期 |
| [**D241**](#d241) | 语句位 `@spin if` / `@spin expr` 让 `jenny check` 抛内部异常 | S2.3-0 验收 | 门禁 / decl_check | 🟡 Minor | 已验收 | T-20261211-s3-spin-1-platform-if-d166-d241 |
| [**D249**](#d249) | 泛型 trait 形参与调用方形参同名时返回值定型误报 `E0345` | D236 验收 | decl_check 方法代入 | 🟡 Minor | 开放 | 待排期 |
| [**D250**](#d250) | 含 `typeid<T>()` 泛型函数显式传视图类型实参漏报 `E0340` | S2.3-1b 验收 | decl_check/check.ts | 🟡 Minor | 开放 | 待排期 |
| [**D251**](#d251) | `jrt` 字符/字符串字面量 `\u{…}` 等转义取值错误 | S2.3-1b 验收 | backend/js/gen.ts | 🟡 Minor | 已验收 | `T-20261214-p06-1-backtick-raw-multiline-string` 统一收归 `core/string_lit.ts` 编解码真值源并补 `jrt`+C99 回归，自检通过，待独立验收 |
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
| [**D344**](#d344) | Gate 1b 经门面重导出（`A → B → C`）时查 `edgeMap.get(C)` 查不到就跳过，规范要求取持有方到直接依赖的边（调用边与析构边同） | `T-20261112-dropeff-inference` 设计卡 §8 | effect_inferencer.ts Gate 1b | 🟡 Minor | 开放 | 待排期 |
| [**D345**](#d345) | 蓝图摘要差分工具不存在，`core/04` §5.4 “公开类型 `DropEff` 变化出现在蓝图摘要差分中”无落点（`typeDropEff` 已产出） | `T-20261112-dropeff-inference` 设计卡 §8 | 构建驱动 / 摘要工具 | ⚪ 能力缺口 | 开放 | 随 `.jnsum` / 增量构建（与 `D130` 同批） |
| [**D350**](#d350) | 两个包对同一类型各自实现不同 Trait 的同名方法（调用方包 `impl Mine for i64 { fn tag }` 与依赖包 `impl PrivTrait for i64 { fn tag }`）时 `check` 零诊断，`jrt` 运行期按“宿主类型 + 方法名”分派到错误实现（依赖包内部调用取到调用方包的方法），`.jni` 契约也套到另一实现上；单包内同形写法报 `E0317` | `T-20261202-std-prep-frontend` 验收探针 `h02` / `h02b` / `h02c`（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | backend/js/gen.ts 方法表与调用分派、decl_check 跨包重叠判定 | 🟡 Minor | 已验收 | `T-20261218-front-r2a-canonical-module-q5-q8` |
| [**D351**](#d351) | 内建 `str` 上的用户 Trait 方法：字面量初值的 `str` 绑定（`val s: str = "hello"; s.loud()`）`check` 零诊断，`jrt` 运行期报 `illtyped：未定义的方法 str.loud`（`recvNode` 未把裸 JS `string` 归为 `str`） | `T-20261202-std-prep-frontend` 实施日志告知项第 4 条，验收探针 `h12.jn` 复现（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | runtime/jrt.ts `recvNode` | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-1-slice-str-contract-cli`（已修，待独立验收） |
| [**D364**](#d364) | `fuzz.ts` `withMain` 剥离包路径后，`import std.mem.{swap, replace}` 被检查器当作未装载外部导入放行，变异「删除实参」得到的 `replace(mut a)` 零诊断送进 `jrt`，报假阳性类型缺陷 `undefined 不能定型为 i64`（真实 `jenny check` 报 `E0346`） | `T-20261202-builtin-prep-1` 批次种子 `598707000` fuzz；验收 [报告](../tests/2026-12-02_builtin_prep_1_acceptance.md) 复核登记 | 测试工具（`compiler/tools/fuzz.ts` 种子包装 / `corpus.ts` 检查器装载） | 🟡 Minor | 开放 | 待排期（与 `D253`/`D270` 同族） |
| [**D365**](#d365) | 类型集泛型形参 `<T: A \| B>` 上所有候选均含同名可见同型字段时，赋值语句左值 `v.x = n` 在 `check.ts:2231` 与 `call_sig.ts:1013` 未接入 `resolveTypeSetField` 误报 `E0339`，与表达式位 `v.x` / `v?.x` / `inc(mut v.x)` 零诊断不对称 | `T-20261202-s2-8-3-next04-cross-sync` 第 0 步 `G-46` 触点实测（基线 `53701647` 复现） | verify/decl_check/check.ts（`AssignStmt`）+ call_sig.ts（`lvalueType`） | 🟡 Minor | 开放 | 待排期（基线既有，不改编译器源码的 `S2.8-3` 不纳入） |
| [**D366**](#d366) | 非 BMP 裸字符字面量（`'🦀'`）被词法 `scanChar` 按 UTF-16 码元计数，误报 `E0105`“字符字面量必须恰好 1 个字符（实得 2 个）”，转义写法 `'\u{1F980}'` 则合法 | `T-20261202-builtin-prep-2` 实施日志告知项第 3 条；验收探针 `baseline_gap_d366_non_bmp_char_literal.jn` 复现（[报告](../tests/2026-12-03_builtin_prep_2_acceptance.md)） | frontend/lexer.ts `scanChar` | 🟡 Minor | 开放 | 待排期（基线既有，与 `D170`/`BG2` 根因独立） |
| [**D368**](#d368) | 用户类型同时声明 `@operator("[]")` 与 `@operator("[]=")` 时，复合赋值 `s[0] += 2` 运行期不回写（`check` 零诊断，`jrt` 执行后 `s[0]` 仍为原值；直接赋值 `s[0] = 5` 正常） | `T-20261202-builtin-prep-3` 验收留出探针 `baseline_gap/d368_user_index_op_compound_assign.jn`（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)） | backend/js/gen.ts 复合赋值对用户下标算符左值的降级 | 🟡 Minor | 开放 | 待排期（基线既有，与 `D338` 只读下标静态检查根因独立） |
| [**D380**](#d380) | `if` / `guard` / `match` 的被测宿主写 `own o`、同时载荷写 `own` 子绑定（`if (own o) is some(own x)`、`guard (own o) is some(own x) else`、`match own o { some(own x) -> … }`，`guard (own t) is (own c, d) else`）一律误报 `E0201`（“绑定 o 已移交，不能再 own”），与 `val (own c, d) = own tmp` 放行不一致；`D376` 新增的 `E0207` 修复建议“改用 `own x`”在 `guard (own o) is some(x)` 形态下因此走不通（可绕行写 `guard o is some(own x)`） | `T-20261204-wave3-final-red-majors` 独立验收留出探针 `A5`（[报告](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)），merge-base 基线 `43f6fb8f` 1:1 复现 | verify/ownership_checker.ts（模式 `own` 子绑定经 `placeRoots` 剥离宿主 `own` 后对已移交宿主重复记移交）；规范 core/02 §4.x 未写明“宿主 `own` + 载荷 `own`”组合是否合法 | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：合法（同 `val` 解构口径，宿主 `own` 移入语句临时后子绑定从该临时移出、不重复记移交），待排期修复 |
| [**D382**](#d382) | `catch err` 捕获错误联合返回值（`T ! (E1 \| AnyError)`）并在处理块内使用 `err` 时，`check` 抛内部错误 `TyCoverageError`（`err` 的 `IdentExpr` 无类型）；单错误 `T ! E` 与全擦除 `T!` 正常 | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | sema `catch` 绑定定型（错误联合） | 🟡 Minor | 开放 | 待排期 |
| [**D383**](#d383) | `uncheck(v) { … }` 围栏块尾表达式（无分号的最后一条，含其内嵌 `if` 块）不做序列结构冻结检查：`v.push(1)` / `v.clear()` 落在块尾时漏报 `E0202`（`bounds_prover.ts` `scanTop` 的 `UncheckStmt` 分支只遍历 `body.stmts`） | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | verify/bounds_prover.ts | 🟡 Minor | 开放 | 待排期 |
| [**D384**](#d384) | 差分模糊检查器已拒变异体（`E0345/E0345-P105.jn` 经「去掉类型标注」删去 `: gc? Node` 后检查器报 `E0311`/`E0312`/`E0345`）在 `fuzz.ts` 绕过检查器强跑时，未定型局部槽 `o` 未登记影子根而实际接住 `own g`，后续 `new gc` 安全点审计报 `[GC_AUDIT_MISSED_ROOT]`（`develop` 基线 `1182a735` 1:1 复现） | `T-20261205-jrt-profiler-a2` 实施期新种子 fuzz（`seed=289949000`） | backend/lower/gc_roots.ts + tools/fuzz.ts（绕过检查器强跑未定型局部槽） | 🟡 Minor | 开放 | 待排期（检查器已拒 `E0311`/`E0312`/`E0345`，非健全性缺陷） |
| [**D385**](#d385) | `--allow-vnext` 模式下对 `p: raw Node` 在无 `mask [Unsafe]` 的纯函数中直接访问字段 `p.x` 零诊断静默放行（`member_access` 把 `raw` 当普通引用自动脱壳，`FFI-P6`） | `P-02 v3` 基线探针 `FFI-P6` 与独立评审 Minor 5（`T-20261206-p02v3-and-p39-proposals`） | verify/decl_check/member_access.ts（`raw` 引用构造器成员查找） | 🟡 Minor | 已验收 | `FFI-1`（`T-20261211-ffi-1-raw-phantom-unsafe-api`）已实施修复，待独立验收 |
| [**D388**](#d388) | `??` 左侧是全字面量的二元算术（非可空，如 `(1 + 1) ?? 2.5`、`(1 << 1) ?? 2.5`）、右侧是浮点字面量、整体进 `f64` 去向时 `check` 零诊断，`jrt` 运行期 `illtyped`“int 不能定型为 f64”；`1 ?? 2.5`、`x ?? 2.5`（`x: i64`，报 `E0345`）表现正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V01_coalesce_lit_binary_float`；merge-base `23dbe008` 基线同样复现） | decl_check `??` 壳左侧字面量算术定型 / 右侧合流 | 🟡 Minor | 开放 | 待排期（基线既有，与切片 C-2 移位根因独立；建议随切片 C 后续单） |
| [**D389**](#d389) | 字面量左操作数、非字面量移位量的移位（`1 << x`，`x: i64`）放在无期望元组分量 / 数组元素里（`(1 << x, 2).p0`、`[1 << x][0]`）时误报 `E0348` 能力缺口；`(1 << x).as<i64>()`、`val y: i64 = 1 << x` 正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V02_shift_var_amount_tuple`；merge-base `23dbe008` 基线同样复现） | decl_check 字面量容器定型（`solver.ts` 只读求解 / `synth` 元组与数组） | 🟡 Minor | 开放 | 待排期（基线既有误拒，非健全性；建议随切片 C 后续单） |
| [**D390**](#d390) | 移位量是含浮点字面量的 `if`/`match` 壳（`1 << (if c { 2.5 } else { 1.5 })`、`x << (if c { 2.5 } else { 1 })`）时报 `E0345`“右操作数须为整数类型，实得 `f64`”，基线按 `R02 §1.1` 第 4 条对每个浮点字面量叶子报 `E0313`；仍拒绝，仅诊断码漂移 | `T-20261205-slice-c-2-literals-shells` 二轮复核（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/T01`–`T04`；用户决策 Q2 选 A 登记留后续单） | decl_check `solver.ts` `solveBinaryOperandsInfer` 移位量期望下推 | 🟡 Minor | 开放 | 切片 C 后续单（`C-3`/`C-4`，本单引入、经用户同意缩小范围） |
| [**D391**](#d391) | 泛型枚举单元变体两侧都无类型来源时作比较操作数（`Opt.N == Opt.N`，`enum Opt<T> { S(T), N }`）`check` 零诊断放行；同族的元组变体（`P.A(0) == P.A(0)`，载荷不含 `T`）与 `g(Opt.N)` 已报 `E0345` | `T-20261205-slice-c-3-single-pass-inst` 独立验收（[`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md)，探针 `c11_enum_cmp_undet.jn`；merge-base `019fed60` 基线同样复现） | decl_check 泛型单元变体 `FieldExpr` 无期望定型 / 比较运算 | 🟡 Minor | 开放 | 待排期（基线既有误收、无运行违例；建议随切片 C 后续单） |
| [**D392**](#d392) | 非可空实参进泛型 `T?` 形参、调用结果无期望（`wrap(q) == null`、`wrap(q) ?? 0`、`if wrap(q) == null`，`fn wrap<T>(x: T?) -> T?`，`q: i64`）时按实参合一绑不出 `T`：merge-base 靠占位自绑定零诊断放行（被调用到 `T` 字典即运行期 `unrunnable`），切片 C-3 关 `D347` 后改报 `E0345` / `E0348`（失败关闭，误拒） | `T-20261205-slice-c-3-single-pass-inst` 返工复核（[`2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md)，探针 `rework/r07`、`rework/r08`、`rework/r06`） | decl_check `operators.ts` `instantiateSig` 第 3 步按实参合一（可空形参提升） | 🟡 Minor | 开放 | 待排期（基线既有推断缺口，建议随切片 C-4 或后续单） |
| [**D394**](#d394) | 返回独占视图（`mut []T`）的函数在 `ensures` 中不经 `old(...)` 直接读宿主（`ensures result.len() == self.v.len()` / 自由函数 `ensures result.len() == v.len()`）时 `check` 零诊断，`jrt` 报 `EXCLUSIVE_VIOLATION`“宿主载体在活跃独占标签存活期发生冲突读访问”；同样的读放在函数体内（返回前 `assert(r.len() == self.v.len())`）被检查器以 `E0106` 拒绝 | `T-20261207-pre-c99-red-majors` 独立验收留出探针 `d387/R03_ensures_reads_host_D394.jn`（[`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)），merge-base `6c8cd984` 基线 1:1 复现 | 规范（`R05 §2.2`）+ `backend/js/gen.ts` + `compiler/runtime/jrt.ts`（出口契约求值期只读观察豁免） | 🟡 Minor | 已验收 | 已随 `T-20261211-p39-1-inline-buf-d394-d395` 落地 `R05 §2.2` + `jrt.ts`/`gen.ts`（`contractReadDepth`），自检通过，待独立验收 |
| [**D395**](#d395) | 具体常量值 `impl<T> CB<T, 4>` 上的方法，经具名常量实参 `CB<i64, K>`（`const K: isize = 4`）或括号常量表达式实参 `CB<i64, (2 + 2)>` 调用时误报 `E0339`“类型 `CB<i64, 4>` 没有方法 `clear`（已声明的 impl 目标不覆盖本实例）”；字面量实参 `CB<i64, 4>` 正常 | `T-20261207-pre-c99-red-majors` 独立验收留出探针 `d386/K10b`、`d386/K10c`（[`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)），merge-base `6c8cd984` 基线 1:1 复现 | decl_check 方法查找的 impl 目标覆盖判定 + `borrow_cfg/build.ts` + `core/types.ts`（常量实参统一按 `sema/const_eval` 求值） | 🟡 Minor | 已验收 | 已随 `T-20261211-p39-1-inline-buf-d394-d395` 统一 `impl_pat`/`decl_index`/`borrow_cfg`/`core/types`/`gen` 常量求值口径，自检通过，待独立验收 |
| [**D399**](#d399) | 结构体与同名枚举变体并存时，检查器把记录模式头 `R { .. }` / `m1.R { .. }` 按枚举变体解析：被测值为枚举 `E` 时裸写 `R { b }`（`E` 有变体 `R { b }`，另有 `struct R { a }`）零诊断放行（规范要求变体模式写 `E.R`，裸 `R` 是类型路径，应报 `E0345`）；被测值为 `m1.R` 结构体、`m1` 同时声明 `enum E { R { a } }` 时 `m1.R { a, b }` 误报 `E0345`/`E0319` | `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H01`、`H02`（[`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)），merge-base 基线副本 1:1 复现 | 检查器模式类型头解析（按变体名先于类型路径查找） | 🟡 Minor | 开放 | 待排期（基线既有；本单 `gen.ts` 改按结构体优先后，`H01/h01`、`h06` 这类被误放行程序在 `jrt` 与 C99 上结果分歧） |
| [**D400**](#d400) | C99 后端：泛型自由函数以泛型结构体为形参（`fn first<T>(p: Pair<T>) -> T`）时编译失败关闭 `LAYOUT_UNRESOLVED`“结构体 `Pair` 含未解析字段布局”（单模块即复现；同结构体的泛型 `impl` 方法正常） | `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H07/gp2.jn`（[`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)），merge-base 基线副本 1:1 复现 | backend/c99 单态化后形参类型代换 / `lowerLayout` | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随 `C99-3` 准出前处理） |
| [**D401**](#d401) | C99 后端：泛型枚举（`enum Op<T> { Has { v: T }, No }`）即使只用具体实例 `Op<i64>`（构造 `Op.Has { v: a }`、`match`），也编译失败关闭 `LAYOUT_UNRESOLVED`“枚举 `Op` 含未解析载荷布局”（单模块即复现） | `T-20261207-c99-2b-domains-modules` 返工复核留出探针 `RW03_generic_enum_c99/`（[`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md)），merge-base 基线副本 1:1 复现 | backend/c99 泛型枚举实例布局求值 | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；与 `D400` 同属 C99 泛型用户类型，建议并单处理） |
| [**D408**](#d408) | `impl Trait for 别名`（`type A = S; impl Eq for A { pub fn eq(self, o: S) -> bool }`）方法形参写展开后的真实类型 `S` 时误报 `E0511`“未满足 trait 方法 `eq`（缺失或签名不符）”；形参写 `A` 则通过；`type T = String; impl Eq for T { fn eq(self, o: String) }` 因此在 `E0513` 之外叠报 `E0511` | `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/n06_string_trait_builtin.jn`、`baseline/x02_trait_impl_alias_sig_e0511.jn`（[`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)），merge-base `484c2a53` 基线 1:1 复现 | decl_check trait impl 方法签名比对（`Self` 与别名展开） | 🟡 Minor | 开放 | 待排期（基线既有、检查器保守误拒；`D396` 只覆盖固有 `impl`，trait `impl` 签名比对未展开别名） |
| [**D410**](#d410) | arena 切片 `s.get()?` 派生视图经区间下标（`s.get()?[0..2]`）或视图返回调用（`head(s.get()?)`）落入局部绑定后，`jrt` 在语句末释放读守卫、C99 保持到作用域末，同一程序两后端结果不同（`get_mut()` 一侧成功、一侧 `ArenaError.Borrowed`）；哪一侧符合规范待定 | `T-20261208-c99-p0-safety` 验收 | 规范 + backend/js + c99/emit_domains | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：以 C99 / `R11 §4.2` 为准（读守卫保持到派生视图绑定作用域末），待修 `jrt` 对齐并补 `E50` 双后端锁 |
| [**D420**](#d420) | 多态递归泛型结构体（`struct P<T: Boxable> { a: heap? P<(T, T)>, v: T }`）检查耗时约 15～18 秒，字段增至 3 个递归分支时 `jenny check` 超 120 秒不终止；C99 后端单字段即超 120 秒不终止（基线同样） | `T-20261208-c99-p1a-lower` 验收（探针 `H01`/`H01b`/`H01c`） | verify（实例化展开）+ backend/lower/mono.ts（单态化无多态递归上限） | 🟡 Minor | 开放 | 待排期（与 `D302` 多态递归定界同批） |
| [**D422**](#d422) | 前端 `decl_check` 未按 `R04 §1.1` 拦截非 `error` 类型（如 `i64`）出现在 `T ! E` 错误通道或 `raise 1` 中，导致非法写法零诊断漏过（原 `E0313-P5.jn` 暴露，按 `REM-Q2 ①` 已先勘误语料） | `T-20261208-c99-p1b-codegen`（`REM-Q2 ①`，`ledger_seq.ts alloc` 领号） | verify/decl_check（错误通道类型与 `raise` 操作数校验） | 🟡 Minor | 开放 | 待排期（另单择定诊断码并在 `verify/decl_check/` 补齐拦截） |
| [**D423**](#d423) | `compiler/tools/spec_corpus.ts` 对多 `.jn` 目录语料仅校验入口 `case.jn` 未校验依赖 `.jn` 实现体，导致依赖模块中的真实静态错误（如原 `E0339-P60/ext.jn:20` 的 `E0211`）长期漏过回归门禁 | `T-20261208-c99-p1b-codegen`（`REM-Q2 ②`，`ledger_seq.ts alloc` 领号） | compiler/tools/spec_corpus.ts（多 `.jn` 包目录语料校验） | 🟡 Minor | 开放 | 待排期（另单补强 `spec_corpus.ts` 依赖 `.jn` 全量校验） |
| [**D426**](#d426) | C99 后端：给外层结构体变量的视图字段重绑 arena 视图（路径左值 `w.f = s1.get()?`）——同层时旧视图读守卫不释放（`jrt` 释放，同程序 `probe(s2)` 一侧 `Borrowed` 一侧成功，保守误报）；跨层时自 `C99-P1b` 起编译失败关闭 `VIEW_REBIND_GUARD_UNTRACKED`（merge-base 基线为 `D411` 同类漏报） | `T-20261208-c99-p1b-codegen` 独立验收留出探针 [`defect/d426_struct_field_view_rebind.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d426_struct_field_view_rebind.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线对照 | c99/emit_stmt（`emitAssignStmt` 路径左值视图守卫移交，`arenaGuardSlots` 仅覆盖整变量重绑） | ⚪ 能力缺口 | 开放 | 待排期（`D411` 残余：整变量重绑已根治，字段路径目前失败关闭或保守，非健全性；建议随 `C99-3` 全量差分前处理） |
| [**D427**](#d427) | `raise` 有载荷的错误变体却不写实参（`error E1 { A(i64) }` 下 `raise E1.A`）时 `check` 抛内部错误 `TyCoverageError`（`FieldExpr` 无类型），而非报诊断 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d427_raise_missing_payload_ice.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d427_raise_missing_payload_ice.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | verify/decl_check（`RaiseStmt` 错误变体实参个数校验） | 🟡 Minor | 开放 | 待排期（基线既有、检查器崩溃失败关闭；可与 `D422` 错误通道校验同单） |
| [**D428**](#d428) | `jrt`：`expr catch <值>`（不写绑定名）丢弃的错误值不析构其 `String` 载荷，运行报 `LEAK`；写 `catch e { … }` 正常，C99 后端两种写法均无泄漏 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d428_jrt_catch_noname_payload_leak.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d428_jrt_catch_noname_payload_leak.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | backend/js（无绑定 `catch` 丢弃错误值的析构） | 🟡 Minor | 开放 | 待排期（基线既有、参考执行误报泄漏，C99-3 全量差分前处理） |
| [**D429**](#d429) | `jrt`：定长数组派生的切片（`[N]T.as_slice()` / `.as_mut_slice()`）调用用户 `impl Trait for []T` 方法时运行报 `illtyped`“未定义的方法 view.total”；`Vec` 派生切片正常，`check` 零诊断，C99 得正确值 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d429_jrt_array_slice_trait_method.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d429_jrt_array_slice_trait_method.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线 1:1 复现 | runtime/jrt.ts 接收者分派（数组派生 `view` 未归为 `[]T`，疑与 `D351` 同族） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-1-slice-str-contract-cli`（已修，待独立验收） |
| [**D430**](#d430) | C99 后端：`new heap <自由函数名>`（`val g: heap fn(i64) -> i64 = new heap add3`）生成非法 C（`jn_fn_heap_t` 被赋 `void*`），原生编译失败关闭；`jrt` 通过，闭包写法 `new heap fn[copy k](…) => …` 正常 | `T-20261208-c99-p1b-codegen` 独立验收探针 [`defect/d430_c99_new_heap_fn_item.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d430_c99_new_heap_fn_item.jn)（[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)），merge-base `e9f38a7c` 基线同样编译失败 | backend/c99 `emitNewExpr`（函数项装箱为 `heap fn` 的胖指针构造） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随 `C99-3` 准出前处理） |
| [**D431**](#d431) | C99 黄金事件流 `drop_event` 当前仅覆盖托管对象 / `gc_drop` 及用户自定义 `drop` 钩子；非托管资源（`box` / `inst` / `buf` / `strbuf` 等原生分配释放）未按 `jrt` 细粒度发 `drop_event`（资源零泄漏由 `RT-01` `live_allocs == 0` + ASan/LSan 守卫） | `T-20261209-c99-3-diff-exit`（`c99_diff.ts` 黄金事件流对拍设计与 `ledger_seq.ts alloc D 4` 领号） | `compiler/runtime/` + `compiler/src/backend/c99/` 黄金事件流 `drop_event` 细粒度补齐 | ⚪ 能力缺口 | 开放 | 待排期（非健全性；`c99_diff.ts` 仅忽略非托管壳 `drop_event` 且报告逐用例计过滤数） |
| [**D432**](#d432) | 静态单态化深度上限 `MONO_DEPTH_LIMIT = 64` 下，无界多态递归（如 `E0305-P3` 中 `f<T>` 递归实例化 `f<Wrap<T>>`）失败关闭，需留待 `v0.3` `R03 §3.2` 动态字典传递（`JnTypeDict` / `JnWitnessDict`）支持 | `T-20261209-c99-3-diff-exit`（`REM-Q1=A` 规范化落地与 `c99_diff.ts` 全量语料对拍） | `v0.3` 字典传递泛型后端（`R03 §3.2`） | ⚪ 能力缺口 | 开放 | 排期 `v0.3`（`E0305-P3` 登记在 `c99_diff.ts` `EXPLICIT_EXEMPTIONS`） |
| [**D433**](#d433) | `gc_weak(upgrade)` 黄金事件流跨后端双侧根因差异：① `jrt` `compiler/src/runtime/jrt.ts:9653` 调用 `gcWeakUpgrade` 漏传 `this.gcHost`，致 `jrt` 侧未向黄金流发射 `gc_weak(upgrade)`；② C99 `compiler/src/backend/c99/emit_domains.ts` `tryEmitGcInstanceCall` 先将弱引用拷贝到临时 `__gw_` 再调 `__jn_gc_weak_upgrade(&__gw_, ...)`，规范化清零仅落在临时副本上未写回原弱变量（但仍发射了 `gc_weak(upgrade)`） | `T-20261209-c99-3-diff-exit` 第 0 步复核（`claude-acceptance` `step0_notes` #1）与黄金事件流实测 | `compiler/src/runtime/jrt.ts`（`gcWeakUpgrade` 传 `this.gcHost`）+ `compiler/src/backend/c99/emit_domains.ts`（弱引用原地传址规范化写回） | ⚪ 能力缺口 | 开放 | 待排期（双侧都修好并撤掉 `c99_diff.ts` 的 `gc_weak(upgrade)` 跨后端排除后关闭） |
| [**D434**](#d434) | `for_unique_iter` 迭代托管容器时，C99 在循环外一次性进入/退出 `gc_guard(Read)`（空容器 1 次），而 `jrt` 在迭代每轮各自进入/退出（空容器 0 次、$N$ 轮 $N$ 次），属可观察 `gc_guard` 事件粒度差异（C99 绝不发 `Reserve`/`upgrade`/`Write`，与 `jrt` 安全语义等价） | `T-20261209-c99-3-diff-exit` 第 0 步设计卡 `R3` 与黄金流对拍实测 | `compiler/src/backend/c99/emit_stmt.ts`（`for_unique_iter` 守卫作用域粒度） | ⚪ 能力缺口 | 开放 | 待排期（非健全性；安全不变量已由 `E49 D20` 锁死） |
| [**D435**](#d435) | 检查器对经类型别名路径头的**记录变体**构造误拒：`type C = Color; C.Rec { x: 9 }` 报 `E0345`“`C.Rec` 不能进入 `Color` 位置”，`type EA = MyErr; raise EA.Rec { code: 7 }` 报 `E0203`“视图不得进入错误载荷”（元组/无载荷变体 `C.Val(7)`、`EA.Code(1)` 与原名 `Color.Rec { … }` 均正常） | `T-20261209-c99-3-diff-exit` 独立验收留出探针（[`2026-12-08_c99_3_diff_exit_acceptance.md`](../tests/2026-12-08_c99_3_diff_exit_acceptance.md) `H03`），merge-base `144dde9a` 基线 1:1 复现 | 检查器（构造表达式记录变体头的别名展开） | 🟡 Minor | 开放 | 待排期 |
| [**D437**](#d437) | 句柄运行时 `__jn_handle_get` / `__jn_handle_get_mut` / `__jn_handle_is_borrowed` 在弱柄失效时经 `h_slot` 写回 `JN_HANDLE_NULL`（`rt_handle.c` `handle_normalize_weak`），而 `get_mut` 等的接收者按规范是默认只读形式：C99 生成码把只读接收者的 `const jn_handle_t*` 传给 `jn_handle_t*` 形参（丢弃 `const`），Clang / GCC 均只告警；语义上是运行时改写只读绑定的槽位 | `T-20261209-d436-gcc-const-ptr` 自检（Clang `-Werror=incompatible-pointer-types` 试验时 `c99_diff --full` 的 `E0106-P6`、`E0216-P17` 报 `-Wincompatible-pointer-types-discards-qualifiers`） | `runtime/c99/rt_handle.{h,c}` 句柄取用 API 签名与弱柄归一化；`backend/c99/emit_stmt.ts` / `emit_domains.ts` 句柄调用点 | 🟡 Minor | 开放（已裁定选 B） | 2026-12-12 用户拍板选 **B**：允许弱柄失效写 `null` 作为下次判活的内部惰性归一快路径，规范明文不视为修改只读绑定，C99 生成端显式转型消告警并对 Clang 启用 `-Werror=incompatible-pointer-types` |
| [**D438**](#d438) | 泛型形参类型写成 `heap T`（`fn g<T: Boxable>(x: heap T)`）时，以 `h: heap A` 实参调用 `g(h)` / `g(own …)` 推不出 `T`，报 `E0345`“存在始终未定的类型形参”；显式写 `g<A>(h)` 正常，`T?` 形参同类推断正常 | `T-20261209-ref-1a-d424-t22-todyn` 独立验收留出探针 [`gap/g2_heap_t_param_infer.jn`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance_probes/gap/g2_heap_t_param_infer.jn)（[`2026-12-09_ref_1a_d424_t22_todyn_acceptance.md`](../tests/2026-12-09_ref_1a_d424_t22_todyn_acceptance.md)），merge-base `49658e9b` 基线 1:1 复现 | decl_check 泛型实参推断（引用构造器 `heap` 形参内层未参与合一） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、检查器保守误拒、非健全性；与 `D424` 根因独立） |
| [**D439**](#d439) | 数组长度位或 const 泛型实参位写 `.as<T>()` 转换（`[((3).as<isize>())]u8`、`sizeof<Gn<((3).as<i64>())>>()`）时，`check` 抛内部错误 `TyCoverageError`（转换内层 `LiteralExpr` 无类型），而非求值或报诊断 | `T-20261209-ref-1d-d412-d419-const-eval` 独立验收留出探针 [`defect/ice_cast_in_const_arg.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_const_arg.jn)、[`defect/ice_cast_in_array_len.jn`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/defect/ice_cast_in_array_len.jn)（[`2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md`](../tests/2026-12-09_ref_1d_d412_d419_const_eval_acceptance.md)），merge-base `54821fb1` 基线 1:1 复现 | verify/decl_check/decl_rules.ts（S5e 类型内嵌常量表达式补型 `typeConstExpr` 未覆盖 `CastExpr`） | 🟡 Minor | 开放 | 待排期（基线既有、检查器崩溃失败关闭、非健全性；与 `D412` / `D419` 根因独立） |
| [**D443**](#d443) | C99 后端按**裸函数名**回退查找 `.jni` 蓝图契约（`blueprintContracts.get(decl.name)`），跨模块同名函数会被挂上别的模块的 `requires`/`ensures`：用户模块 `demo.util.take(a: i64)` 与 `import std.mem` 同时出现时，C99 把 `std.mem.take` 的 `ensures dest == null` 织进用户函数，代码生成失败关闭报 `UNRESOLVED_IDENT dest`；`jrt` 正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d443_pkg_contract_bare_name`） | backend/c99/context.ts + emit_stmt.ts（`collectFnContracts`） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-1-slice-str-contract-cli`（已修，待独立验收） |
| [**D444**](#d444) | 具体关联类型投影写在泛型类型实参位（`Vec<Holder.Item>`、`Vec<i64.U>`）被误拒 `E0347`“既不是类型也不是已知的关联常量”；同一投影写在 `val x: Holder.Item`、`sizeof<Holder.Item>()` 位置均正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d444_vec_concrete_proj_typearg`） | resolve/resolver.ts（类型实参位点分路径判定） | 🟡 Minor | 开放 | 待排期 |
| [**D445**](#d445) | C99 后端对 `var v: Vec<T.U>` 直接 `v.push(x.to_u())`（实参是返回关联投影的 trait 方法调用）代码生成报 `EXT_OPAQUE_UNSUPPORTED`“不支持外部不透明表达式（package）”；先绑定 `val u: T.U = x.to_u()` 再 `push(u)` 正常；`jrt` 两种写法都正常 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d445_c99_vec_assoc_push`） | backend/c99/emit_expr.ts（容器方法实参定型） | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D446**](#d446) | 无 `module` 头、无 `Tapestry.toml` 的单文件只要 `import std.mem`（或其他 `std` 模块），文件内自己声明的 `struct` 写固有 `impl` 就被误报 `E0513`“孤儿固有 impl——类型属包 std”；去掉 `import` 后零诊断 | `T-20261210-std-found-2a-generics-invariant` 独立验收留出探针（[报告](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) `x_d446_solo/orphan.jn`） | module/package.ts + decl_check 孤儿规则（单文件包归属） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-1-slice-str-contract-cli`（已修，待独立验收） |
| [**D447**](#d447) | C99 后端：顶层 / 模块限定常量作接收者调用**带实参**的内建标量方法（`K.rotate_left(1)`、`LIM.rotate_left(1)`、`ar.LIM.wrapping_add(ar.LIM)`，`P-42` 新方法 `ar.LIM.widening_mul(ar.LIM)` 同样）时代码生成失败关闭 `GC_EXPR_DUPLICATE_EMIT`“对同一函数体表达式节点重复调用了 emitExpr”；无实参（`ar.LIM.count_ones()`）或先绑定局部再调用正常；`check` 零诊断、`jrt` 通过 | `T-20261210-std-found-2b-p42-hw-intrinsics` 独立验收留出探针 `x01_d447_const_recv_args/`（[`2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md`](../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md)），merge-base `f9ea0d63` 基线 1:1 复现 | backend/c99/emit_expr.ts（路径头为常量时静态调用分支先发射实参、未命中后落入 2c 实例调用再次发射实参） | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；建议随批 C `Ref-3` `emit_expr.ts` 拆分一并处理） |
| [**D448**](#d448) | 具名错误合成方法 `variant_name()` 双后端口径分歧：`AppError.NotFound.variant_name()` 在 `jrt` 返回短名 `"NotFound"`（与 `R17` 错误表 `variantKey` 一致），`--backend=c99` 返回限定名 `"AppError.NotFound"`；断言 `== "NotFound"` 在 `jrt` 通过、C99 报 `CONTRACT_VIOLATION`；`check` 零诊断 | `T-20261210-std-found-5-skill-refresh` 实施线顺带发现（任务日志 §6），独立验收留出探针 `H06_domains/h06_err_variant_name.jn` 复现（[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)），merge-base `2b1631b4` 基线 1:1 复现 | backend/c99/emit_builtin.ts（`variant_name` 取 `qualified_name`）；规范 R04 §1.1 未写明短名 / 限定名 | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：统一返回短名 `"NotFound"`（对齐 `jrt` 与 `R17`），待补 `R04 §1.1` 明文、改 C99 并加 `E50` 差分锁 |
| [**D449**](#d449) | `jenny run --all` 把导入依赖模块 `.jni` 中 `jenny_test` 围栏内的私有辅助函数也当入口枚举：单文件只要 `import std.cmp`（含成员导入），`jrt` `--all` 执行 `std/cmp/mod.jni` 测试辅助 `must_not_call()` 报 `fail`（另列 9 条依赖模块泛型/构造不出实参的 `unrunnable`），`--backend=c99 --all` 生成对未定义函数 `jn_fn_must_not_call_*` 的调用，C 编译失败关闭；`--fn <名>` 正常 | `T-20261210-std-found-5-skill-refresh` 独立验收留出探针 `H03_member_import/h03.jn`、`H04_qualified_samename/h04.jn`（[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)），merge-base `2b1631b4` 基线 1:1 复现 | CLI `run --all` 入口枚举（`jenny_cli.ts` js / c99 两路） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-1-slice-str-contract-cli`（已修，待独立验收） |
| [**D450**](#d450) | `jrt`：`arena []T` / `arena(mut) []T` 经 `.get()?` / `.get_mut()?` 派生的切片视图缺少元素字典 `dicts`，调用用户 `impl Trait for []T` / `mut []T` 报 `illtyped：未定义的方法 view.*`；`check` 零诊断、C99 正常 | `T-20261211-std-bugfix-1-slice-str-contract-cli` 第 0 步触点全扫（[`slice_sources.jn`](../tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn)） | compiler/runtime/arena_rt.ts（`ArenaPtrV` + `makeSliceView`）+ backend/js/gen.ts | 🟡 Minor | 开放 | 待排期（基线既有、跨 `arena_rt.ts` 数据结构，按 SOP §4.3 另案登记） |
| [**D451**](#d451) | `develop` `f062e498`（S0 冻结 `std.mem` 英文蓝图）给 `library/std/mem/mod.jni` 的 `jenny_test` 增至 3 个测试块后，两处写死旧计数的回归断言过期：`E20` `exec_tests.ts`「D340 #3 std.mem CLI」仍断言 `通过 1，未通过 0`（实得 `通过 3`），`E49` T13 `p1b_codegen_tests.ts`「P2B_E0339-P54」仍断言全依赖收集 2 条（实得 4 条）；`regress --full` 48 / 50 | `T-20261211-ffi-1-raw-phantom-unsafe-api` 独立验收主控实测（[`2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md`](../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md)），merge-base `c3fb906e` 基线副本 1:1 复现 | compiler/tests/runtime/exec_tests.ts、compiler/tests/c99/p1b_codegen_tests.ts（回归断言期望值） | 🟠 Medium | 已验收 | 已按用户决策 `Q2 = A` 随 `T-20261211-ffi-1-raw-phantom-unsafe-api` 顺带修复（提交 `89a4f150`），待独立验收 |
| [**D452**](#d452) | 经句柄或原生指针给内层字段赋值（`h.x = 3`，`h: handle(own) T` / `handle T`；`p.x = 3`，`p: raw(mut) T`）报 `E0348_TYPE_NOT_PROVABLE`「赋值目标类型推不出（检查器能力缺口）」，而 `R08 §2.5` 第 7 条要求对句柄值 / 原生指针直接写 `T` 的字段一律报 `E0339`；拒绝结论正确，仅诊断码与提示偏离 | `T-20261211-ffi-1-raw-phantom-unsafe-api` 独立验收留出探针 `H14b`、`H14c`（[`2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md`](../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md)），merge-base `c3fb906e` 基线句柄形态 1:1 复现 | verify/decl_check（赋值目标 `LValue` 成员路径定型） | 🟡 Minor | 开放 | 随 `FFI-2` 或赋值目标定型簇 |
| [**D453**](#d453) | 所有权检查器按**裸函数名**取调用签名：本模块（或无清单单文件）自声明的只读形参自由函数 `take(dest: i64)` 与导入模块的同名函数 `take(mut dest: …)` 并存时，非限定调用 `take(7)` 被误报 `E0106`“调用 mut 形参 dest 必须写 mut”（同类 `own` 场景报错里的形参名也串成对方的 `p0`）；限定调用 `util.take(x)` 正常 | `T-20261211-std-bugfix-1-slice-str-contract-cli` 独立验收留出探针（[报告](../tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md) `h08_d453_sig_bare_name`），merge-base `c3fb906e` 基线 1:1 复现 | compiler/src/verify/ownership/call.ts（`checkCallModes` / `callSig` 回退 `ctx.in.model.sigs.get(call.callee.name)`）及签名表建表处 | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（`f957055c` / `8ba890e6`） |
| [**D454**](#d454) | 非泛型类型别名指向已实例化的泛型结构体（`type BI = Bx<i64>`）后经别名调用该结构体的泛型关联函数（`BI.make()`，`impl<T> Bx<T> { fn make() -> Bx<T> }`），检查器报 `E0345`“调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）”，别名携带的类型实参 `i64` 没有代入 `T` | `T-20261211-ffi-1-raw-phantom-unsafe-api` 复核验收留出探针 `R03`（[`2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md`](../tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md)），merge-base `3059f917` 基线 1:1 复现 | verify/decl_check（关联调用宿主经别名展开时的泛型实参代入） | ⚪ 能力缺口 | 已验收 | `T-20261216-d494-alias-head-args` 同根一并修复，自检通过，待独立验收 |
| [**D455**](#d455) | 可空类型作 trait `impl` 目标时，方法返回类型写具体可空类型（`impl FromJ for i64? { pub fn make() -> i64? }`）报 `E0511`“未满足 trait 方法（缺失或签名不符）”，写 `-> Self` 却零诊断；两种写法在 `Self = i64?` 下等价 | `T-20261211-metaprog-proposals-review` 定点复核探针 `q02` / `q02b`（[README](../tests/2026-12-11_metaprog_rereview_probes/README.md)） | verify/decl_check（trait `impl` 方法签名比对时 `Self` 与可空目标的代换） | 🟡 Minor | 开放 | 待排期（保守误拒；`G-63` 若选 A 开放泛型可空目标，须先修本条） |
| [**D456**](#d456) | `jrt`：带约束泛型助手以可空类型实参调用关联函数（`fn g<T: FromJ>() -> T { return T.make() }`，`g<i64?>()`）报 `illtyped`“未定义的关联函数 `T?.make`”；`check` 零诊断，C99 `--rt-audit=alloc` 返回 `0`、`LIVE_ALLOCS=0` | `T-20261211-metaprog-proposals-review` 定点复核探针 `q03c`（[README](../tests/2026-12-11_metaprog_rereview_probes/README.md)） | backend/js/gen.ts + runtime/jrt（可空类型实参的见证 / 关联函数分派） | 🟡 Minor | 开放 | 待排期（检查器与参考执行不一致；`G-63` 若选 A 须先修本条） |
| [**D457**](#d457) | 同构值层变参 `fn f(...xs: i64)` 声明零诊断（`R14` 第 196、200 行有 `VariadicParam` 产生式），调用 `f(1, 2)` 却报 `E0346`“签名要求 0 个实参”：变参形参被静默丢弃，既未实现也未以 `E0109` 门禁 | `T-20261211-metaprog-proposals-review` 评审探针 `p25`（[README](../tests/2026-12-11_metaprog_review_probes/README.md)） | frontend（`VariadicParam` 解析后丢弃）+ verify/decl_check（调用元数） | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：声明处先补 `E0109` 门禁并在 `R14` 注明门禁，不急着实现，与 `P-29b v1.2` 区分规则衔接 |
| [**D458**](#d458) | 外部包（含有清单包与无清单单文件）直接 `import std.slice.ops.{first}` 零诊断：`std` 内 `vis = "pkg"` 子模块未按 `R05` 报 `E0504_UNEXPORTED_MODULE`，`R-Std-5` 子模块 `pkg` 封装对外失效 | `T-20261211-s0-slice-ops` 独立验收探针（[报告](../tests/2026-12-11_s0_slice_ops_acceptance.md) `x_d458_std_pkg_vis`） | module/package.ts（`checkModuleGraph` 的 `E0504` 判定对 `stdTag !== null` 的边整体跳过） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（`f957055c` / `8ba890e6`） |
| [**D459**](#d459) | `std_test` 规模探针对不终止（或极慢）目标逐点跑满 `--scale-budget`：同组较小规模点已 `timeout` 仍继续跑更大 N，且无墙钟上限，最坏耗时约为“点数 × 单点预算 × 约 1.5 s/百万步”；M3 变异（循环置换删收尾）在 40 点规模探针、预算 2 亿步下空转 47 分钟仍未结束 | `T-20261211-s0-slice-sort` 独立验收变异脚本卡住（2026-12-11 `claude-code` 排查实测） | tools/std_test/runner.ts（Step 3b 规模探针逐点循环） | 🟡 Minor | 已修，待验收线关闭 | `S0` 工具清障收口（2026-12-11，已补组内早停 + `--scale-time-limit` + `9d` 回归锁） |
| [**D460**](#d460) | 同模块直接调用**定义在调用者之后**的具名函数时，所有权检查器查不到被调方 `FlowImpl`，回退 `FlowContract`，对“`mut` 视图形参 + 另一个局部 `mut` 视图实参”的调用误报 `E0203`（诊断注“此处使用签名契约”）；同样的函数挪到调用者之前即零诊断，与 `R09 §4.1`“直接调用选用 `FlowImpl`、调用图强连通分量求不动点”不符 | `T-20261211-s0-slice-sort` 独立验收（编码器首轮 `E0203` 自愈归因；[报告](../tests/2026-12-11_s0_slice_sort_acceptance.md)，探针 `x_d460_forward_ref_e0203`） | verify/ownership/origin.ts（无 `FlowImpl` 时回退契约）+ verify/ownership/flow.ts（按源码顺序逐函数登记 `ledger.impls`） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（`f957055c`） |
| [**D461**](#d461) | `preflight` 第 2 项“台账点名”过宽：交接单“要做什么”部分出现的任意 `Dxxx`（含排期依赖、验收附加条件等非本单处理对象）都要求本单改台账或在任务日志写豁免；`frozen` 模式 std 编码器只能写 `.jn`，遇到即无法闭环，只能 `REPORT_ISSUE` 停单并耗掉预检重试 | `T-20261211-s0-slice-mod` 决策单 Q1（交接单两处提到已关闭的 `D429`；2026-12-11 `claude-code` 排查） | tools/preflight.ts（第 2 项“台账点名”，约第 845–853 行） | 🟡 Minor | 已修，待验收线关闭 | `S0` 工具清障收口（2026-12-11，已收紧 `extractNamedLedgerIds` + 回归锁） |
| [**D462**](#d462) | `preflight` 第 2 项豁免判定对任务日志全文做字面匹配 `/无需更新\s*(R15\s*)?台账/`，引述或条件语境（编码器 `REPORT_ISSUE` 原文“……就在任务日志中写明「无需更新台账」”）也会命中而误放行；实测 `orch/T-20261211-s0-slice-mod` @ `cae0ce20` 未作任何声明即“全部通过” | `T-20261211-s0-slice-mod` 决策单 Q1 排查（2026-12-11 `claude-code` 实测） | tools/preflight.ts（第 2 项 `exempt` 判定，约第 850 行） | 🟡 Minor | 已修，待验收线关闭 | `S0` 工具清障收口（2026-12-11，已改 `hasStructuredLedgerExemption` + 回归锁） |
| [**D463**](#d463) | `jrt`：本地顶层函数**作为函数值**传递时，若与已加载 `std` 模块树中任一函数同名（含 `sort.jn` 私有助手 `heapsort_range`、`sort.jni` 测试块助手 `cmp_desc` / `abs_i64`），报 `unrunnable`“未定义的名字”；直接调用不受影响，`check` 零诊断，C99 结果正确 | `T-20261211-s0-slice-mod` 独立验收留出探针（[报告](../tests/2026-12-11_s0_slice_mod_acceptance.md)，探针 `x_d463_jrt_fn_value_name_collision`），merge-base `4ef7d073` 基线 1:1 复现 | backend/js（`jrt` 函数值名字解析；疑把被导入模块同名函数计入遮蔽 / 外部集合） | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（`f957055c`） |
| [**D464**](#d464) | Trait 方法声明上的 `requires` / `ensures` 不作用于实现方法：`R03 §1.4` 规定实现方法默认继承 Trait 的 `requires`、Trait 的 `ensures` 织入实现返回路径，实测 `jrt` 与 C99 对直接点调用和泛型约束调用都不检查（违例实参、违例返回值均 pass） | `T-20261211-s0-slice-mod` 独立验收（[报告](../tests/2026-12-11_s0_slice_mod_acceptance.md)，探针 `x_d464_trait_contract_not_woven`），merge-base `4ef7d073` 基线 1:1 复现 | 前端契约收集（impl 方法未并入 Trait 契约）+ backend/js、backend/c99 契约织入 | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（`f957055c`） |
| [**D465**](#d465) | 空块盖章 `impl Trait for Type {}` 的 Trait 契约织入口径待裁定（直接调用固有方法是否触发 Trait 契约），同时 C99 `backend/lower/mono.ts:1326` 虚表构建在空块 `impl` 下未回查固有方法导致槽位缺失 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` 第 0 步核对补充（`claude-acceptance`，2026-12-11） | `backend/lower/mono.ts`（`recordVTable` 虚表方法槽查找）+ `sema/type_subst.ts` / `backend/{js,c99}` 空块盖章契约织入 | 🟡 Minor | 开放（已裁定选 A） | 2026-12-12 用户拍板选 **A**：Trait 契约仅在经该 Trait 视角调用（泛型/`dyn`/限定路径）时经转发检查，不污染直接固有调用；同步修 C99 `recordVTable` 回查固有方法 |
| [**D466**](#d466) | 同一行两条语句之间不写 `;` 也被接受（`val x: i64 = 2 decreases = decreases + x` 零诊断）：`R14 §1.4` 正文要求“同一行书写多条语句时才使用 `;` 分隔”，但附录 A `Block = "{" , { Stmt } , [ Expr ] , "}"` 不含分隔记号，`rd_parser.ts` `parseBlock` 按 EBNF 宽松接受；规范正文与 EBNF 自相矛盾，编译器随 EBNF | `T-20261211-p41-and-fv-mvp-review` 联合评审探针 [`x17`](../tests/2026-12-11_p41_fv_mvp_review_probes/x17_same_line_two_stmts_no_semi.jn)（`f1aef1080` 实测） | 规范（`R14 §1.4` / 附录 A）+ frontend/rd_parser | 🟡 Minor | 已验收 | `T-20261212-fvm-1-frontend-attrs-guards-d466`（2026-12-13 依 Q1=B 落地：块结尾 `}` 自终结免 `;`，非块语句同行无 `;` 报 `E0105`） |
| [**D467**](#d467) | `decl_check` 按**裸名**把局部绑定（闭包值）`take` / `swap` / `replace` 认作 `std.mem` 原语：`val take = fn(d: i64) -> i64 { … }` 后 `take(2)` 报 `E0348`（`swap` / `replace` 报 `E0345` / `E0346`“签名要求 2 个”），改名 `tk` 即零诊断；与是否 `import std.mem` 无关 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` 独立验收留出探针（[报告](../tests/2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md)，`d453/d467_*`），merge-base `f2290d27` 基线 1:1 复现（基线另叠报所有权层 `E0106`，已由本单 `D453` 消除） | compiler/src/verify/decl_check/call_sig.ts（`memCallKind` 对 `IdentExpr` 仅查 `idx.fns`，局部绑定落空后按裸名返回原语） | 🟡 Minor | 开放 | 待排期（基线既有、检查器保守误拒；与 `D453` 所有权层根因独立） |
| [**D468**](#d468) | 普通泛型 `@spin if T is ArenaStorable` / `Send` / `Sync` 分支内，`decl_check` 尚未将谓词约束精化下推至 `bounds.ts`（分支内调用 `<U: ArenaStorable>` / `<U: Send>` / `<U: Sync>` 泛型或使用 `arena T` 仍保守报 `E0515`）；所有权层 `TrivialCopy` / `SharedValue`（及 `NonView`）精化已由 `S3-Spin-2` 落地 | `T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #4） | `verify/decl_check/bounds.ts` + `check.ts` | ⚪ 能力缺口 | 开放 | 待排期（需在类型约束层接入分支临时 `typeParamBounds` 精化） |
| [**D469**](#d469) | `core/safe_scope.ts` `isForbiddenExprStmt` 仅排除 `IfExpr` / `MatchExpr` 未含 `SpinExpr`，导致语句级 `@safe("...") @spin if T is <Pred> { ... }` 会为整个 `@spin if` 语句建立语句级 `@safe` 作用域，与 `@safe("...") if ...` 语义口径不一致 | `T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #8） | `compiler/src/core/safe_scope.ts`（`isForbiddenExprStmt`） | 🟡 Minor | 开放 | 待排期（是否将 `SpinExpr` 并入 `isForbiddenExprStmt` 待独立排期统一对齐 `IfExpr`） |
| [**D470**](#d470) | `compiler/runtime/jrt.ts` `nameStorage` 未覆盖 `handle(own)<...>` / `borrow<...>` / `borrow(mut)<...>`，按名构造字典时其 `trivialCopy` / `needsDrop` 字段回落为 `"trivial"`（`pred_mask` 走 `typeQuery.predMask` 唯一真值不受影响） | `T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #11） | `compiler/runtime/jrt.ts`（`nameStorage`） | 🟡 Minor | 开放 | 待排期（与 `S3-Spin-2` 谓词位图根因独立，可并入 Minor 清债池） |
| [**D471**](#d471) | 条件位内的**圆括号不复位构造表达式抑制**：`R14 §1.4.1` 第 2 条与 `R01 §2.3` 规定“确需在条件位书写构造表达式时须外加圆括号”，但 `while (B { v: n }).v > 0 { … }`、`if (B { v: 1 }).v > 0 { … }`（本单起含 `invariant (B { v: i }).v >= 0`）仍报 `E0105`（“期望 `)`，得到 `{`”） | `T-20261212-fvm-1-frontend-attrs-guards-d466` 独立验收留出探针（[报告](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)，`i01_d471_paren_construct_in_cond.jn`），merge-base `54cb428a` 基线 1:1 复现 | compiler/src/frontend/rd_parser.ts（`parseCondExpr` 置 `suppressStructInit = true`，括号 / 实参列表等嵌套分组未复位） | 🟡 Minor | 开放 | 待排期（基线既有、保守误拒；与本单 `D466` / 循环子句根因独立） |
| [**D472**](#d472) | C99 后端 `Vec<T>` 辅助函数族按元素 C 类型名起前缀（`__jn_vec_<cTypeName>`），而缓存键按布局键区分：同一程序里同时出现 `Vec<gc Node>` 与 `Vec<heap i64>`（两者 `cTypeName` 都是 `void*`）时生成两份同名 `__jn_vec_void__*` 定义，C 编译报 `redefinition`，整程序无法构建（失败关闭，不产生运行期违例） | `T-20261212-s3-spin-2-generic-pred-mask` 独立验收留出探针（[报告](../tests/2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md)，`r6` / `r7`），merge-base `54cb428a` 基线 1:1 复现 | `compiler/src/backend/c99/emit_builtin.ts`（`ensureVecHelperPrefix`：前缀取 `sanitizeCIdent(elemDesc.cTypeName)`，缓存键取 `elemDesc.key`） | 🟡 Minor | 开放 | 待排期（基线既有，与 `S3-Spin-2` 根因独立） |
| [**D473**](#d473) | `E0506` 未覆盖**内建 trait** 的实现：包 `allow_effects = ["IO"]` 时 `impl Eq for V { fn eq(…) { io.println(…) … } }` 零诊断。`R03 §1.4` 推导集子集律要求实现方法效果集 ⊆ trait 定义包的 `allow_effects`，内建 trait 定义包允许集为空，应报 `E0506`；连带泛型 `T: Eq` 的 `a == b` 写进 `invariant` 时 `E0801` 漏报（`spec_purity` 把内建 trait 上界视为空，本身合规） | `T-20261212-fvm-1-frontend-attrs-guards-d466` 复核 2 留出探针（[报告](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md)，`s05_builtin_trait_eq_impl_io_pkg/`），merge-base `feb56355` 基线复现（去掉循环子句的对照版） | `compiler/src/verify/decl_check`（实现方法效果集子集律检查未取内建 trait 的定义包允许集） | 🟡 Minor | 开放 | 待排期（基线既有，与本单 `D466` / `E0801` 被调单源化根因独立） |
| [**D474**](#d474) | `jrt` 在返回点按当前词法作用域求值 `ensures`：函数体内层块遮蔽同名形参时，`ensures` 中的形参名被内层局部劫持（`mut` 形参实写 7、`ensures x == 2` 仍判通过） | `T-20261213-fvm-2-scalar-loop-smt-z3` 验收探针 `jrt/s08rt.jn` | backend/js/gen.ts（+ C99 + fv） | 🟡 Minor | 开放 | 已拍板（2026-12-14 选推荐：`requires`/`ensures` 非 `result` 名字一律锚定签名层形参），待排期修 `jrt`/C99 并放宽 `fv` 遮蔽失败关闭 |
| [**D475**](#d475) | 顶层 / 成员 `const` 初值中一元负号直接作用于整数字面量的类型最小值（`const M: i8 = -128`、`const M3: i64 = -9_223_372_036_854_775_808`）被直接常量求值误报 `E0344` 溢出；`R02 §1.1` 第 3 条规定先在任意精度域组合负值再查范围（运行期 `val e: i8 = -128` 合法） | `T-20261213-s3-spin-3-const-fn-eval-g65` 独立验收探针 `defect/l01_d475_neg_lit_direct_const.jn`（merge-base `a569bf44` 基线 1:1 复现） | sema/const_eval.ts（`evalConstIntExpr` 的 `UnaryExpr` 分支先按目标类型拟合字面量再取负） | 🟡 Minor | 已验收 | `T-20261213-s3-spin-3-const-fn-eval-g65` 返工轮经共用 `evalNegIntLiteral` 根治并补 `E0355-P3.jn` |
| [**D476**](#d476) | C99 后端消费式 `for own` 迭代 `Vec<T>` / `[N]T`（含 `heap` 壳）在循环体提前 `return` / `?` / 故障退出时绕过 `brkLbl:` 后置清理段，导致剩余未消费元素与缓冲区泄漏（ASan/LSan 实测 64B / 5 allocations 泄漏） | `T-20261214-p23b-p39-2-iter-fn-into-iterate` 第 0 步核对补充 #7 基线复现（`develop` `6db3d8469` 实测确认） | `compiler/src/backend/c99/emit_stmt.ts`（`emitForStmt` `ownVecCleanup`/`ownArrayCleanup`/`ownHeapShellCleanup` 未托管进 `__fr` 清理帧） | 🔴 Major | 已验收 | `T-20261214-p23b-p39-2-iter-fn-into-iterate` 经 `__fr` 自定义游标析构槽 `ensureOwnDrainHelper` 根治（同步覆盖 `InlineBuf<T, N>` 与 GC 复合根），自检通过，待独立验收 |
| [**D477**](#d477) | `trait` 默认体 `@operator("==")` 被无 `@operator("==")` 的固有同名 `fn eq` 遮蔽时，静态检查器（`decl_index.ts:640` `IT-4` `inherentCover` 过滤默认体）与 `jrt`/C99 运行期存在三方分歧 | `T-20261214-fvm-3a-aggregates-invariant-calls` Q1 第 0 步核对（`claude-acceptance` 实测） | 规范（`R03 §1.5 IT-4`）+ `decl_index.ts` / `jrt` / C99 | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table`（P4 选 A） |
| [**D478**](#d478) | `sema/const_eval.ts#buildConstIntIndex` 独立维护第三份 `explicitEqTypes`（不识别 trait 默认体织入与带引号 `@operator("==")`），尚未收敛至统一提供者表 | `T-20261214-fvm-3a-aggregates-invariant-calls` Q1 第 0 步核对（R4） | `compiler/src/sema/const_eval.ts` + `compiler/tools/lower_import_guard.ts` | ⚪ 结构债 | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D479**](#d479) | `fv` 规约表达式跳过良定义性检查且 `vir_call.ts` 按调用方编码档位（`Int` vs `BitVec`）重译被调方契约：`BitVec` 档被调方证毕的回绕契约（`x == MAX ⟹ x + 1 < 0`）被 `Int` 档调用方 `assume` 为无界整数假前提，在 **TCB = 0** 下直接证出 `ensures false`（反方向 `p05` 与 `requires` 方向 `p07` 同理，单函数内亦静默放行 `ensures x / 0 == x / 0` `p02`） | `T-20261214-fv-hardening-and-audit-review` 独立红队评审 `FB1`（`claude-acceptance` 在 `develop @ 5986b05e1` 实测复现，探针 `p02`–`p05`/`p07`） | `compiler/src/fv/{vir_lower,vir_call,loop_cut,smt_emit}.ts` | 🔴 Major | 已验收 | `T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`（`FVM-4`）经组件 1B + `RC2`/`RC3` 根治，自检通过，待独立验收 |
| [**D480**](#d480) | 调用实参内的块式表达式（`if` / `match` 臂块）对同一调用中已被兄弟实参借出视图或 `mut` 预约的位置**赋值**（`g2(v.as_mut_slice(), if c { v = Vec.new(); 1 } else { 0 })`、`hd.v = …`、`hd = Hd { … }`）零诊断放行：赋值语句不查外层调用预约，被调方经旧视图写入已释放缓冲（C99 ASan heap-use-after-free，`jrt` `EXCLUSIVE_VIOLATION`） | `T-20261215-p06-2-stringbuf-fmt-interp-literals` 返工复核留出探针（[报告](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md)，`sound/s04_block_assign_in_arg.jn`），merge-base `498ef641` 基线 1:1 复现 | `compiler/src/verify/ownership/bind.ts`（`checkAssign` 未对 `callReserve` 链做冲突检查） | 🔴 Major | 已验收 | 本单返工提交 `4be704c20` 在 `checkAssign` 增加外层调用预约冲突检查已顺手修复，返工 2 提交 `204e27d59` 已补齐 `E0106-N112`～`N116` 5 条反例锁并击杀撤回变异 V4，待独立验收 |
| [**D481**](#d481) | `jenny verify` 跨模块调用一律失败关闭：同包 `import pkg.mod.{f}` 成员导入调用 `f()` 与 `import pkg.mod` 后模块限定调用 `mod.f()` 均报 `FV_UNSUPPORTED_CONSTRUCT`“找不到被调函数 `f` 的模块索引记录”，调用方整函数 `unsupported`（即使以目录为目标、被调模块同批纳入验证）；与 `formal_verifier_mvp_design.md` §1.2 `Tier V-Core-MVP`“模块内与跨模块纯函数/方法调用”口径不符 | `T-20261215-fvm-5-vacuity-check-deny-vacuous` 独立验收留出探针（[报告](../tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md)，`pkg/src/main.jn`），merge-base `2b829d49` 基线 1:1 复现 | `compiler/src/fv/vir_call.ts`（`lowerCallExpr` 按 `resolved.fn` 对象查 `callPlan.fnByDecl`）+ `compiler/src/fv/call_graph.ts`（`fnByDecl` 建表） | ⚪ 能力缺口 | 开放 | 待排期（Phase 2 `std` 验证前） |
| [**D487**](#d487) | 单态化收集器 `backend/lower/mono.ts` 对 `impl` 索引与查找全部直接调用无字长参数的 `implTargetHeadKey(t)`，未按 `ptrBytes` 将透明目标别名 `isize`/`usize` 规范化为底层定宽整型（`i32`/`i64` 与 `u32`/`u64`），导致经 `isize`/`usize` 调用定义在 `i64`/`i32`/`u64`/`u32` 上的扩展 Trait 方法、用户 `@operator`、`Display`/`Debug`、`dyn` 虚表或静态关联函数时全部被宿主头键预过滤漏收集，C99 后端报 `BUILTIN_METHOD_UNSUPPORTED` 等编译失败（阻塞 `std.math` 批次 S1-1 `T-20261215-s1-1-math-mod`） | `B-20261215-s1-1` `T-20261215-s1-1-math-mod` Q1 核查（`library/std/math/mod.jni:244` `isize { 16 }.is_power_of_two()` 在 C99-2a 报 `BUILTIN_METHOD_UNSUPPORTED (i64.is_power_of_two)`） | `compiler/src/sema/type_subst.ts`（`implTargetHeadKey`）+ `compiler/src/backend/lower/mono.ts`（10 处头键索引/查找点） | 🟡 Minor | 已验收 | `B-20261215-d487-mono-isize-headkey`（`T-20261215-d487-mono-isize-headkey`，提交 `57d826b6c` 自检通过，待独立验收） |
| [**D488**](#d488) | `jrt` 参考执行不按目标字长建模 `isize`/`usize`（`RuntimeOptions` 无 `targetPtrBytes`，`normHead` 与整数宽度固定按 64 位）：`run --target-bits=32` 下 `isize` 实参传入 `i32` 形参报 illtyped、经 `isize` 调用 `impl … for i32` 报“未定义的方法”、`isize { 2147483647 } + isize { 1 }` 不报溢出；`D487` 后 `jrt` 方法表按固定 64 位并桶，仅 32 位合法的“同一 Trait 同时 `impl … for isize` 与 `impl … for i64`”程序在 32 位 `jrt` 下由通过变为误分派 | `T-20261215-d487-mono-isize-headkey` 独立验收留出探针 `defect/f1_*.jn`（[`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)）；前三项 merge-base `80ee7103` 基线 1:1 复现，误分派一项为本单使其显现 | `compiler/runtime/jrt.ts`（`normHead` / `intInfo` / 运行期整数宽度）+ `compiler/src/backend/js/{run,gen}.ts`（目标字长未下传运行时、字典头固定 `isize→i64`） | 🟡 Minor | 开放 | 待排期（32 位 `jrt` 建模；当前 32 位覆盖以 C99 单态化 / 代码生成为准） |
| [**D489**](#d489) | C99 后端：`dyn Trait` 擦除时，若 Trait 含签名提及 `Self` 的方法（返回 `Self` / `Self?`，或静态关联函数 `fn mk(v: Self) -> Self`），即使只经 `dyn` 调用不涉 `Self` 的方法，也编译失败关闭 `LAYOUT_UNRESOLVED`“无法解析类型 `Self` 的物理布局”；`check` 与 `jrt` 均通过 | `T-20261215-d487-mono-isize-headkey` 独立验收留出探针 `defect/f2_*.jn`（[`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)），merge-base `80ee7103` 基线以 `u64` / `i64` 1:1 复现（与 `isize` 无关） | `compiler/src/backend/lower/mono.ts`（`recordVTable` 方法槽收集）+ `backend/c99` 虚表布局 | ⚪ 能力缺口 | 开放 | 待排期（基线既有、失败关闭、非健全性；需先按 `R03` 确认含 `Self` 方法的 `dyn` 兼容口径） |
| [**D490**](#d490) | 标量构造表达式直接擦除进栈 `dyn` 绑定（`val d: dyn E = u64 { 64 }`）检查器零诊断放行，`jrt` 随后经 `d` 调用报 `[UAF] 位置 <临时> 的存储已释放`，C99（含 ASan/UBSan/LSan）正常；同形的结构体构造 `val d: dyn E = P { v: 64 }` 检查器报 `E0207` | `T-20261215-d487-mono-isize-headkey` 独立验收留出探针 `defect/f3_*.jn`（[`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)），merge-base `80ee7103` 基线 1:1 复现（与 `isize` 无关） | `compiler/src/verify/ownership`（栈 `dyn` 擦除临时判定）或 `compiler/src/backend/js/gen.ts`（标量构造擦除落语句临时） | 🟡 Minor | 开放 | 待排期（基线既有；需按 `P-25 §3` 判定标量构造是否按字面量取静态头，再定检查器补 `E0207` 还是 `jrt` 去临时） |
| [**D491**](#d491) | C99 后端 `emit_call.ts` `2b` 静态类型头分支拦截模块常量（`PI.to_degrees()` / `mod.PI.to_degrees()`）、关联常量（`f64.MAX.to_degrees()` / `S.K.m()`）与枚举/错误无载变体（`Ordering.Less.m()`）等非局部变量值接收者，且 L842 `tryFindMonoMethod` 未过滤 `isSelf` 实例方法直接传 `recv = null` 触发 `[MISSING_SELF_RECV]` 崩溃；同分支 L850–853 在未确认命中内建静态方法前即求值 `e.args`，落空回退 `2c` 会二次求值实参（阻塞 `std.math` 批次 S1-1 `T-20261215-s1-1-math-mod`） | `B-20261215-s1-1` `T-20261215-s1-1-math-mod` 合入 `D487` 后实测（`std/s1-1-cmp-math` 分支 `library/std/math/mod.jni:258` `PI.to_degrees().approx_eq(180.0, 1e-12)` 在 C99 报 `MISSING_SELF_RECV`） | `compiler/src/backend/c99/emit_call.ts`（L771–884 `2b` 静态/实例分流与实参求值时机）+ `compiler/src/backend/c99/emit_agg.ts`（L152–246 同类 `staticPath` 入口守卫复核） | 🟡 Minor | 已验收 | `B-20261216-d491-c99-const-recv-method`（`T-20261216-d491-c99-const-recv-method`，阻塞 `S1-1 std.math` 收尾） |
| [**D493**](#d493) | `.jni` / `.jn` 两侧常量泛型形参改名（尤其互换名）时，蓝图 `requires` / `ensures` 按名字而非位置织入，普通 `fn` 违约调用静默通过 | `S3-Spin-4` 第 3 轮复核（基线既有） | sema/type_subst.ts | 🔴 Major | 开放 | 待排期 |
| [**D494**](#d494) | 经“指向已实例化泛型的别名”作类型头访问静态成员时丢掉类型实参：`type B = Bx<bool>` 后 `B.C` 会取到 `impl Bx<i64>` 的常量 | `S3-Spin-4` 第 4 轮复核（基线既有） | decl_check / jrt / C99 类型头解析 | 🔴 Major | 已验收 | `T-20261216-d494-alias-head-args`（同根顺手关闭 `D454`），自检通过，待独立验收 |
| [**D495**](#d495) | `impl` 目标重叠判定忽略函数类型的形参模态与错误域：`impl W<fn(i64) -> i64>` 与 `impl W<fn(i64) -> i64 ! E>` 误报 `E0317` | `S3-Spin-4` 第 4 轮复核（基线既有） | decl_check `impl` 目标合一 | 🟡 Minor | 已验收 | `T-20261216-d495-fn-type-impl-overlap`（自检通过，待独立验收） |
| [**D496**](#d496) | Trait 方法的常量泛型形参在 `impl` 侧改名后，继承的 `requires` / `ensures` 仍引用旧名，`check` 零诊断但两个后端都不可执行 | `S3-Spin-4` 第 4 轮复核（基线既有） | sema/type_subst.ts | 🟡 Minor | 已验收 | `T-20261216-d496-trait-const-param-rebind`（自检通过，待独立验收） |
| [**D497**](#d497) | `.jni` / `.jn` 签名比对的类型序列化有歧义：`[]? i64`（可空切片）与 `[](i64?)`（元素可空）序列化后相同，漏报 `E0114` | `S3-Spin-4` 第 4 轮复核（基线既有） | frontend/blueprint_signature.ts | 🔴 Major | 已验收 | `T-20261216-front-r1-2-r05-checks-d497` |
| [**D498**](#d498) | 配对模块双侧检查（`check_file.ts#checkPairedSide` / 直检 `.jni`）时，未被本遍 `[core, ...coreBps]` 覆盖的入口 `.jn` 函数体无 `instByPos`，`effect_inferencer.ts#instantiateDropCalls` 误按缺失 `tyMapping` 触发 FC-5 保守展开假报 `E0204` | `T-20261216-front-r1-1-pkg-jni-stubs` Q1 实测（`E0204-P32/sub.jn` 与 `E0506-P2/case.jn` 双点复现） | verify/effect_inferencer.ts + sema/check.ts + check_file.ts | 🟡 Minor | 已验收 | `T-20261216-front-r1-1-pkg-jni-stubs`（Q1=A + Q2=A 结构修法根治，待独立验收） |
| [**D499**](#d499) | `.jni` 内 trait 默认体的循环规约调用 `.jn` 实现的函数时，该函数的非泛型析构点效果（`DropEff`）不可见，漏报 `E0801` | `T-20261216-front-r1-1-pkg-jni-stubs` 验收探针 `H06`（基线既有） | sema/check.ts、check_file.ts、verify/spec_purity.ts | 🟡 Minor | 已验收 | `T-20261216-front-r1-1-pkg-jni-stubs`（Q2=A 结构修法覆盖 `jenny_decl` 与 `jenny_test`，待独立验收） |
| [**D500**](#d500) | `.jn` 内循环规约调用本模块已在 `.jni` 声明的 `pub` 函数时查不到该函数的效果集，漏报 `E0801`（改成私有函数即正常报出） | `T-20261216-front-r1-1-pkg-jni-stubs` 验收探针 `H07`（基线既有） | verify/spec_purity.ts（`effectTagsOf` 查键） | 🟡 Minor | 开放 | 待排期 |
| [**D501**](#d501) | 循环规约内直接调用泛型函数并给出带析构钩子的类型实参（`invariant scratch<Res>(i) >= 0`）时，实例化后的析构效果不计入，漏报 `E0801` | `T-20261216-front-r1-1-pkg-jni-stubs` 复核探针 `H15`（基线既有） | verify/spec_purity.ts（`checkFnDeclPure` 只读 `sets`，不实例化 `dropCalls`） | 🟡 Minor | 开放 | 待排期 |
| [**D502**](#d502) | 经类型别名作类型头调用关联函数（`type A = S; A.f(a)`、`type BB = Bx<bool>; BB.f(a)`）时不做所有权检查：漏写 `own` / `mut`、移交后再用、返回视图逃逸都零诊断 | `T-20261216-d494-alias-head-args` 独立验收探针 `S01`、`S03`、`S05`、`S07`、`S11`、`S14`、`S15`、`H25`（基线既有） | verify/borrow_cfg/types.ts（`assocFnCandidate`） | 🔴 Major | 已验收 | `T-20261216-d494-alias-head-args` 返工 2 统一 `computeImplId` 并加失败关闭 `E0348`，自检通过，待独立验收 |
| [**D503**](#d503) | 包内两个模块（或入口与依赖模块）有同名类型时，`jrt` 找不到其方法实现体或结构体，报 `unrunnable`“外部蓝图方法 `S~pk·a.f` 无实现体” / “未知的结构体 `S`”；`check` 零诊断，C99 正常 | `T-20261216-d494-alias-head-args` 独立验收探针 `H41`、`J01`、`J02`（对照 `J03`）（基线既有） | backend/js/gen.ts（类型归属解析） | 🟡 Minor | 开放 | 待排期 |
| [**D504**](#d504) | 常量求值位调用实例 `const fn` 时按裸头名取方法体：`impl Bx<bool>` 与 `impl Bx<i64>` 各有 `const fn m(self)`，`const K: isize = Bx<bool> { v: true }.m()` 会取到另一个 `impl` 的返回值，双后端一致地错 | `T-20261216-d494-alias-head-args` 独立验收探针 `K07`、`K08`（基线既有） | verify/decl_check/ctfe.ts、sema/const_eval.ts（`lookupConstMethod`） | 🔴 Major | 已验收 | `T-20261216-d494-alias-head-args` 返工 2 补齐未实例化多 `impl` 失败关闭与 `I03` 实参类型透传，自检通过，待独立验收 |
| [**D505**](#d505) | 裸头读泛型 `impl` 的关联常量（`impl<T> Bx<T> { pub const C: i64 = 11 }`，`Bx.C`）时 `jrt` 报 `unrunnable`“未定义的名字 `Bx`”；`check` 零诊断，C99 正常 | `T-20261216-d494-alias-head-args` 独立验收探针 `C07`（基线既有） | backend/js/gen.ts（`staticPath` 关联常量兜底） | 🟡 Minor | 开放 | 待排期 |
| [**D506**](#d506) | 所有权侧与检查器各用一套写法拼 `implId`，目标含常量泛型、`isize` 或 `heap` 时对不上：多个 `impl` 提供同名关联函数时取错签名或取不到签名，漏掉 `own` / `mut` / 返回视图检查 | `T-20261216-d494-alias-head-args` 返工复核探针 `T01`、`T02`、`T03`（基线既有） | verify/borrow_cfg/build.ts（`coreImplId` / `serCore`）、verify/borrow_cfg/types.ts（`assocFnCandidate`） | 🔴 Major | 已验收 | `T-20261216-d494-alias-head-args` 返工 2 按 Q1=A 根治（共用 `computeImplId` + 守卫 + `E0348` 失败关闭），自检通过，待独立验收 |
| [**D507**](#d507) | 经枚举别名构造变体时视图来源判定失效：`type OV = Op<[]i64>` 后 `return OV.Yes(a.as_slice())` 返回局部视图零诊断；无载荷变体 `OV.No` 反而误报 `E0207` | `T-20261216-d494-alias-head-args` 返工复核探针 `E02`、`E04`（对照 `E03`）（基线既有） | verify/ownership/origin.ts | 🔴 Major | 已验收 | `T-20261216-d494-alias-head-args` 返工 2 按 Q1=A 根治（`origin.ts` 三处改走 `resolveBcAssocOwner`），自检通过，待独立验收 |
| [**D508**](#d508) | 常量求值位调用 `const fn` 的两种误拒：经泛型别名头（`type My<T> = Bx<T>; My.cf()`）调用，以及顶层常量作接收者（`const B: S = …; const K = B.m()`），都报 `E0355`“未标记为 `const fn`” | `T-20261216-d494-alias-head-args` 返工复核探针 `F02`、`F03`、`F04`、`F05`、`I04`、`I05`（基线既有） | sema/const_eval.ts（`evalCallExprRt` 宿主解析） | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D509**](#d509) | 泛型结构体的常量（顶层、关联、模块限定）作接收者调用实例方法时，`jrt` 报 `illtyped`“未定义的方法 `rec.m`”；`check` 零诊断，C99 正常 | `T-20261216-d494-alias-head-args` 第 2 次返工复核探针 `Z01`～`Z06`、`C02`、`W01`、`W02`、`W04`、`W10`（基线既有） | backend/js（常量值的类型信息） | 🟡 Minor | 开放 | 待排期 |
| [**D510**](#d510) | 常量泛型实参为负数（`Bx<-4>`）时 C99 报 `MONO_UNRESOLVED_CONST_ARG`；`check` 零诊断，`jrt` 正常 | `T-20261216-d494-alias-head-args` 第 2 次返工复核探针 `Y_cneg_inst`、`Y_cneg_single`、`Y_cneg_bare`、`Y_cneg_expected`、`B_cneg_ok`（基线既有） | backend/lower/mono.ts | 🟡 Minor | 开放 | 待排期 |
| [**D511**](#d511) | 布尔常量泛型（`struct Bx<const N: bool>`）支持不全：`val b: Bx<true> = Bx<true> { … }` 与返回位误报 `E0345`；关联函数调用 `check` 零诊断而 C99 报 `UNKNOWN_STATIC_CALL` | `T-20261216-d494-alias-head-args` 第 2 次返工复核探针 `Y_cbool_inst`、`Y_cbool_expected`、`Y_cbool_single`、`Y_cbool_bare`、`B_cbool_ok`（基线既有） | verify/decl_check（类型相等）、backend/c99（关联函数查找） | 🟡 Minor | 开放 | 待排期 |
| [**D512**](#d512) | `jrt` 运行期选 `impl` 时不区分只读切片与可变切片、也不比较 `dyn` 目标：`impl W<fn([]i64) -> i64>` 与 `impl W<fn(mut []i64) -> i64>`、`impl W<heap dyn A>` 与 `impl W<heap dyn B>` 同时存在时，`check` 零诊断而 `jrt` 静默调到写在前面的那个；C99 正常 | `T-20261216-d495-fn-type-impl-overlap` 独立验收探针 `K01`、`K02`、`K03`（基线既有） | compiler/runtime/jrt.ts（`matchRPat`）、backend/js/gen.ts（`rpatCode`） | 🔴 Major | 已验收 | `T-20261218-d512-jrt-rpat-slice-dyn` |
| [**D513**](#d513) | `.jni` / `.jn` 的 `impl` 配对键按源码文字比较类型名：`.jni` 写 `impl W<m.S1>`、`.jn` 写成员导入的 `impl W<S1>` 时配不上，`run` 报 `E0104` | `T-20261216-d495-fn-type-impl-overlap` 独立验收探针 `K04`（基线既有） | frontend/surface_ast.ts（`implEntityKey`）、verify/syntax_checker.ts、module/canonical_merge.ts | 🟡 Minor | 已验收 | `T-20261218-front-r2a-canonical-module-q5-q8` |
| [**D514**](#d514) | 蓝图契约查键不认函数类型：`.jni` 里 `impl W<fn(i64) -> i64>` 与 `impl W<fn(bool) -> i64>` 的同名方法各写 `requires` 时，两份契约共用一个键、后写的盖掉先写的；`check` 零诊断，双后端都按别人的契约检查，违约调用静默通过 | `T-20261216-d495-fn-type-impl-overlap` 返工复核探针 `Q15`、`Q18`（基线既有）；`Q01`、`Q02`、`Q17` 经该单放行后同样命中 | sema/type_subst.ts（`blueprintImplTargetKey`） | 🔴 Major | 已验收 | `T-20261216-d495-fn-type-impl-overlap`（Q1 选 A 并入，自检通过，待独立验收） |
| [**D515**](#d515) | `.jni` 只要带解析期警告（如 `W0304`），从 `.jn` 入口检查时就整个跳过蓝图一侧：契约里的类型错误 `check` 不报，带契约的正确程序在 C99 上报 `MISSING_EXPR_TYPE` | `T-20261216-d495-fn-type-impl-overlap` 返工 2 复核探针 `V8`、`V11`（基线既有） | check_file.ts（配对侧检查的放行条件） | 🟡 Minor | 已验收 | `T-20261218-front-r2a-canonical-module-q5-q8` |
| [**D516**](#d516) | Trait 契约里引用的模块常量（`requires a <= LIM`），若 `impl` 侧恰有同名的常量形参或值形参，双后端都取成形参的值：违约调用静默通过，或合法调用被拦；`check` 零诊断 | `T-20261216-d496-trait-const-param-rebind` 验收探针 `F01`～`F03`、`B01`（基线既有） | backend/js/gen.ts、backend/c99/emit_expr.ts（标识符求值） | 🔴 Major | 已验收 | `T-20261218-d516-trait-contract-const-shadow` |
| [**D517**](#d517) | `trait Tr<const N: isize>` 的默认方法没有被 `impl Tr<5> for S {}` 覆写时，契约和函数体里的 `N` 都没有代换成 `5`：`check` 零诊断，双后端不可执行 | `T-20261216-d496-trait-const-param-rebind` 验收探针 `A06`、`A07`、`A36`（基线既有） | Trait 默认体织入（backend/js/gen.ts、backend/lower/mono.ts） | 🟡 Minor | 开放 | 待排期 |
| [**D518**](#d518) | Trait 方法的泛型形参在 `impl` 侧改名且出现在值形参类型里时（`fn f<T>(self, t: T)` 对 `fn f<U>(self, u: U)`；`[A]u8` 对 `[B]u8`），误报 `E0511` | `T-20261216-d496-trait-const-param-rebind` 验收探针 `A35`、`A40`（基线既有） | verify/decl_check/decl_rules.ts（`sigCompat`） | 🟡 Minor | 已拍板 | 已排单 `B-20261218-const-generic-and-jrt32` |
| [**D519**](#d519) | 函数 `fn f<const A: isize>()` 内的闭包使用 `A` 时，`check` 零诊断、C99 正常，`jrt` 报“未定义的名字 `A`” | `T-20261216-d496-trait-const-param-rebind` 验收探针 `G01`、`D13`、`D14`（基线既有） | backend/js/gen.ts（闭包作用域） | 🟡 Minor | 开放 | 待排期 |
| [**D520**](#d520) | 非 `isize` 的常量泛型形参（`const N: u8`）实参不按形参类型定型：`check` 零诊断，`jrt` 调用即报 `illtyped`；C99 把字面量实参当 64 位，`N.leading_zeros()` 对 `5` 得不到 `5` | `T-20261216-d496-trait-const-param-rebind` 返工复核探针 `H36`～`H38`（基线既有） | 常量泛型实参定型（decl_check / backend/js/gen.ts / backend/c99） | 🟡 Minor | 开放 | 待排期 |
| [**D521**](#d521) | 固有 `impl` 里写 `type It = i64` 并在方法签名用 `Self.It` 时，`check` 零诊断、`jrt` 正常，C99 报 `ASSOC_PROJ_UNRESOLVED`“无法解析具体关联类型投影 `P.It`” | `T-20261218-front-r2a-canonical-module-q5-q8` 独立验收探针 `A03`、`A07`（基线既有） | backend/c99（固有 `impl` 关联类型投影归一） | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D522**](#d522) | `.jni` 的 `impl Trait for T` 显式列出一个有默认体的方法、`.jn` 不写函数体时，`check` 零诊断，但调用该方法 `jrt` 报 `unrunnable`“外部蓝图方法无实现体”，C99 报 `BUILTIN_METHOD_UNSUPPORTED` | `T-20261218-front-r2a-canonical-module-q5-q8` 独立验收探针 `C04`、`C08`（基线既有） | Trait 默认体织入（无体方法声明挡住默认体） | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D523**](#d523) | `impl` 方法的错误域与 trait 声明不同（trait 写 `-> i64`，`impl` 写 `-> i64!Er`）时 `check` 零诊断，经 trait 约束调用时 `jrt` 报 `illtyped` | `T-20261218-front-r2a-canonical-module-q5-q8` 返工复核探针 `M02`、`M03`、`L08`（基线既有） | verify/decl_check/decl_rules.ts（`sigCompat`） | 🔴 Major | 开放 | 待排期（建议 `R2p` 后另立 `sigCompat` 小单与 `D527` 同治） |
| [**D524**](#d524) | 下游模块能直接调用 `.jn` 里没写 `pub` 的固有方法和关联函数，`check` 零诊断且双后端可运行 | `T-20261218-front-r2a-canonical-module-q5-q8` 返工复核探针 `K04`、`N03`（基线既有） | 成员查找（未按声明模块过滤私有成员） | 🟡 Minor | 已验收 | `T-20261218-front-r2a-canonical-module-q5-q8` |
| [**D525**](#d525) | 跨模块 `@verify` 函数调用配对依赖模块的 `pub fn` 时，`check` 零诊断，但 `jenny verify` 报 `FV_UNSUPPORTED_CONSTRUCT`“找不到被调函数的模块索引记录” | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 核对补充 #9 实测（`develop` 基线既有） | check_file.ts（`prepareCheckedCoreProgram` 对依赖重复 `runFrontendCore` 生成新 `FnDecl` 对象，与 `fv/call_graph.ts` `fnByDecl` 对象身份脱节） | 🟡 Minor | 已排单 | `T-20261218-front-r2c-backend-fv-cleanup` |
| [**D526**](#d526) | 两个包各有同名 trait、各自的 `impl` 为同一类型绑定关联类型时，C99 报 `ASSOC_PROJ_UNRESOLVED` | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 复核探针 `T22`、`T51`（基线既有） | C99 关联类型投影查找（据现象判断） | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D527**](#d527) | 空块 `impl G for W<i64> {}` 由泛型固有方法 `impl<T> W<T> { fn get(self) -> T }` 满足时，误报 `E0511` | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 复核探针 `T31`、`T46`（基线既有） | verify/decl_check/decl_rules.ts（`sigCompat` 及其调用处） | 🟡 Minor | 开放 | 待排期（建议 `R2p` 后与 `D523` 同单） |
| [**D528**](#d528) | 依赖包的类型没有自定义 `==` 时，下游经自己的 trait（默认体带 `@operator("==")`）给它盖章，依赖包内部的比较也改用下游的实现 | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核探针 `V23`（基线既有） | 规范（`R03 §1.2`）+ `ImplProviderTable` + `E0513` | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table`（P2 选 A） |
| [**D529**](#d529) | `impl Eq for W<K>` 写在依赖包的另一个模块、下游未导入该模块时，下游比较 `W<i64>` 不报 `E0339` | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核探针 `V05`（基线既有） | verify/decl_check/decl_index.ts（显式 `Eq` 类型头的收集范围） | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D530**](#d530) | 公开 trait 默认体带 `@operator("==")`、`.jn` 写 `impl Df for W<K> {}`（`K` 私有）时，下游比较 `W<i64>` 漏报 `E0339` / `E0515` | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核探针 `V02`、`V04`、`V07`、`V31`～`V33`（该单引入） | module/canonical_merge.ts（`recordHiddenExplicitImpl`） | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table` |
| [**D531**](#d531) | 目标是对外类型、只有 trait 实参是 `.jn` 私有类型时，`@operator("==")` 只写在 `.jn` 不报 `E0115`，`R05 §1` 豁免与 `R03 §1.2` 冲突 | `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核探针 `V12`、`V13`、`V35`、`V36`（`V35` 漏报 `E0801` 为该单引入） | frontend/blueprint_signature.ts、module/canonical_merge.ts、`R05 §1`、`R15` | 🟡 Minor | 待验收 | `T-20261219-front-r2p-impl-provider-table`（P3 选 A） |
| [**D532**](#d532) | 元组、定长数组、结构体的自动相等不计入分量 `==` 的效果：分量 `==` 带 `IO` 时写进循环 `invariant` 漏报 `E0801`（可空类型与直接比较正常报出） | `T-20261219-front-r2p-impl-provider-table` 验收探针 `H17`、`H43`、`H44`、`H47`、`H49`（基线既有） | verify/effect_inferencer.ts（`BinaryExpr` 分支） | 🟡 Minor | 开放 | 待排期 |
| [**D533**](#d533) | 空块盖章由另一模块的固有方法满足时，签名按源码写法比较：同一类型在定义处写 `P`、盖章处写 `bx.P` 即误报 `E0511` | `T-20261219-front-r2p-impl-provider-table` 验收探针 `H41`、`H42`（基线既有） | verify/decl_check/decl_rules.ts（`keyNorm` / `sigCompat`） | 🟡 Minor | 开放 | 待排期 |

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
  - → 2026-12-12 `T-20261211-s3-spin-1-platform-if-d166-d241`（`3ba5773ef`）落地 `R19` 专章与第一类静态/平台 `@spin if` 裁剪遍，正式退役 `@spin expr`（`E0105` 提示 `const {}`），全部未放开形态（`@spin fn`/`@spin for`/`const fn`/`const {}`/`T is`/`spin.feature`）纳入 `E0109` 门禁并修复 `parseAtDecl` 保留 `vis`；自检通过，待独立验收
  - → **已验收（根本，报告 2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance_rework.md）**

### D190

> **用户算符调用没有 `implId` 注解，检查器之外三处各自选提供者**

- **来源**：设计卡 `R2` 取 A 的下游跟踪（2026-11-18，`claude-code`，[`T-20261118-user-op-call-impl`](../log/tasks/T-20261118-user-op-call-impl.md) 第 2 段；[设计卡](../plan/archive/user_op_call_unification_design.md) §3.10）
- **归属**：编译器（后端、所有权检查）
- **运行违例**：否（未观察到 wrong-code）
- **现象**：方法调用由检查器写 `noteCall`（`implId`），后端按注解定位发射体；算符调用没有这条注解，所有权检查（`borrow_cfg/types.ts` `selectOperator`）、后端（`gen.ts` `rt.defineOperator`）、`jrt`（按接收者值 `selectDef`）各自选。目前没有观察到选错（`c1`～`c3` 运行期选对；`D188` 修复后同一 `(算符, 元数)` 在可合一目标上至多一个提供者）。两处口径差异：(a) `autoDeref`（`borrow_cfg/types.ts:30`～`:36`）会剥可空与 `borrow`，检查器的算符站点只剥 `heap`（P-28 规定的分歧，被检查器拒绝的程序不进下游）；(c) `effect_inferencer` 按 `拥有者.算符` 取并集（过近似，偏保守）。附录 A.5 的 (b)（trait 默认体算符）已随 `R6` 消除
- **复现**：[`c1_two_impls_op.jn`](../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_probes/c1_two_impls_op.jn) 等
- **修法 / 关闭条件**：给算符节点写 `implId` 注解，后端与所有权检查改读注解（设计卡 `R2` 的 B 方案，要改 AST）；在出现选错或需要统一发射时排期
- **状态轨迹**：
  - 开放（Minor，跟踪项，未派单）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：统一算符与方法调用挂接 `CallInst.providerFn`（稳定 `FnKey`），`borrow_cfg`、`effect_inferencer`、C99 `mono`/`emit_call`、`gen.ts`/`jrt.ts` 全链路消费 `ImplProviderTable` 与 `providerFn`；常驻单测 `impl_provider_table_tests.ts` #7 + 全量 `regress 52/52` 通过。

### D218

> **类型实参位的关联常量被拒时诊断不准**

- **来源**：`T-20261119-d217-assoc-const-arg` 返工验收留出探针（2026-11-19，[报告](../tests/2026-11-19_d217_acceptance.md) §5）
- **归属**：编译器（`resolve/resolver.ts` 的 `resolveTypeArgAsConstExpr`）
- **运行违例**：否（诊断质量）
- **现象**：依赖模块里非 `pub` 的关联常量（`Gn<Lim.H>`）和泛型 `impl` 上的关联常量（`Gn<W<i64>.C>`）都报 `E0347`“既不是类型也不是已知的关联常量”。前者的原因是不可见，后者是暂不支持，提示会让人以为名字写错了。拒绝本身正确
- **复现**：[`2026-11-19_typeset_const_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/) `s25_dep_private_assoc`、`s22_generic_impl_assoc`
- **修法 / 关闭条件**：不可见时报可见性诊断，或在 `E0347` 消息里写明“不可见”；泛型 `impl` 关联常量写明“暂不支持当常量实参”，规范没写的先登记请用户裁定
- **状态轨迹**：
  - 开放（Minor）

### D223

> **泛型 trait 的 `impl` 被误拒**

- **来源**：`P-32` 起草时实测、评审核实（2026-11-19，[探针](../design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/) `c04_ctrl_generic_trait_inline`；起点就有）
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

- **来源**：`P-32` `v2` 修订查证（2026-11-19，按附录 B M3；[探针](../design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/) `c08_ctrl_pub_sig_priv_type`；起点就有）
- **归属**：规范（`surface/02`、`next/08`）与编译器
- **运行违例**：否（规范未定义；跨模块无法写出私有类型名）
- **现象**：单文件中 `pub struct PubWrap { pub inner: PrivS }`、`pub type PubAlias = PrivS`、`pub fn pub_take(x: PrivS) -> PrivS`、`pub fn pub_gen<T: PrivTr>(x: T)` 引用私有 `PrivS`/`PrivTr` 均零诊断（配对模块靠 `.jni` 天然隔离报 `E0347`）；`next/08` 中 `E0504` 仅覆盖跨模块导入，没有“公开签名泄漏私有类型”的通用诊断码
- **复现**：`c08_ctrl_pub_sig_priv_type`
- **修法 / 关闭条件**：待作为一般性语言议题统一评估：是否禁止无 `.jni` 模块的 `pub`/`pkg` 签名引用更窄可见性声明及对应诊断码（`P-32` #7 按 7B 不为约束别名单开特例）
- **状态轨迹**：
  - 开放（规范议题，待评估）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：禁止无 `.jni` 模块的公开签名泄漏更窄可见性类型/Trait，即 `pub` 不得暴露 `pkg`/私有、`pkg` 不得暴露私有，对齐配对 `.jni` 口径；待排期补规范与检查）

### D229

> **泛型调用的实参不满足约束时，同一次调用报 3 条 `E0515`**

- **来源**：`P32-1` 验收留出探针（2026-11-20，[报告](../tests/2026-11-20_p32_1_acceptance.md) §2 `q03b_inline_ctrl`；起点就有）
- **归属**：编译器（`decl_check` 泛型调用的实例化检查与逐实参检查）
- **运行违例**：否（诊断噪声）
- **现象**：`fn fa<T: Eq + Hash>(x: T, y: T)` 以只实现 `Eq` 的 `P` 调用，报“`fa` 的泛型实参 `P` 不满足”1 条，加“泛型调用 `fa` 的实参类型 `P` 不满足”每个实参各 1 条。拒绝本身正确，只是重复
- **复现**：[`2026-11-20_p32_1_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-20_p32_1_acceptance_probes/) `q03b_inline_ctrl`、`q03`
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
- **复现**：[`2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn`](../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn)
- **修法 / 关闭条件**：用户确认 `[][]T` / `Vec<[]T>` 维持按视图路径只读拒绝或放行；确认后补规范条款与对应语料
- **状态轨迹**：
  - 开放（Minor；规范口径待确认）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：维持 `[][]T` / `Vec<[]T>` 经路径中段写入元素按只读视图拒绝报 `E0106`，严禁外层 `mut` 绕过内层 `[]T` 只读约束；待补规范条款与语料后关闭）

### D235

> **跨包两个同名模块（均叫 `lib`）经成员导入调用时 `FlowImpl` 摘要建键串号**

- **来源**：`D233` 独立验收留出探针（2026-11-22，[报告](../tests/2026-11-22_d233_readonly_view_write_acceptance.md) §3 / §6 `H20`；用户 Q4 指示记录台账；起点就有）
- **归属**：编译器（`ownership_checker.ts` `calleeKey` / `FlowImpl` 摘要表按模块身份建键）
- **运行违例**：否（诊断来源文案失真，方向仍保守拒绝）
- **现象**：`H20` 跨包存在两个 `lib` 模块时，`case.jn` 经成员导入调用 `id(xs)` 回流视图回退契约并把诊断文案里的只读来源写成 `static`（单包 `H21` 正常），拒绝方向仍正确但来源文案失真
- **复现**：[`2026-11-22_d233_acceptance_probes/h20_pkg/`](../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h20_pkg/case.jn)
- **修法 / 关闭条件**：`FlowImpl` 与函数签名表建键改按决议后的模块/声明身份（`DeclKey`），消除跨包同名模块串号
- **状态轨迹**：
  - 开放（Minor）

### D237

> **嵌套泛型别名代入视图时诊断码与规范不一致**

- **来源**：`T-20261122-p33-nonview-boxable` 独立验收提示 1（2026-11-22，[报告](../tests/2026-11-22_p33_nonview_boxable_acceptance.md) §6，留出探针 `h28`）
- **归属**：编译器（`decl_check` 别名展开：多层别名展开后再判定组合矩阵）
- **运行违例**：否（程序照样被拒，只是码不对）
- **现象**：`type HB<T> = heap T; type HB2<T> = HB<T>; struct S { b: HB2<str> }` 报 `E0203`；next/00 §1.7.1 第 3 条与 next/08 `E0305` 规定经无约束泛型别名代入视图在实例化点报 `E0305`。单层 `HB<str>` 正确报 `E0305`（`E0305-N15`）
- **复现**：[`2026-11-22_p33_nonview_boxable_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/) `h28`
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

- **来源**：`T-20261122-s2-3-0-arena-spec` 独立验收（2026-11-23，[报告](../tests/2026-11-23_s2_3_0_arena_spec_acceptance.md) §6；探针 [`h09_spin_not_hijacked.jn`](../design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn)）
- **归属**：编译器（门禁 / decl_check）
- **运行违例**：否（内部异常，退出码非 0，失败关闭）
- **现象**：函数体里以 `@spin if c { 1 } else { 2 }` 或 `@spin expr { 3 }` 开头的表达式语句，`check` 抛 `TyCoverageError`（覆盖不变式不成立，SpinExpr 及其子表达式没有类型），没有任何诊断码；写在 `val` 初值位则报 `E0348`（`D166` 已记）。在临时副本撤掉 S2.3-0 新增的 `"@"` 语句分支后照样抛，起点就有。属 `D166`“`@spin` 只有解析、没有门禁”的另一种表现
- **复现**：`fn g(cond: bool) -> i64 { @spin if cond { 1 } else { 2 }\n return 0 }`
- **修法 / 关闭条件**：随 `D166` 一并处理：`SpinDecl` / `SpinExpr` 进门禁报 `E0109` 后，语句位不再走到定型覆盖断言；补语句位探针
- **状态轨迹**：
  - 开放（Minor，关联 `D166`）
  - → 2026-11-25 `T-20261124-s2-3-1d-safe-direct-access` 第 0 步扫描在基线 `ee3f6252` 复现同一 `TyCoverageError`，与本单根因无关，继续开放
  - → 2026-12-12 `T-20261211-s3-spin-1-platform-if-d166-d241`（`3ba5773ef`）在 `mergePairedAst`/`scanEdges`/`resolveModule` 前裁剪第一类 `@spin if` 并加零残留断言 `assertNoUnprunedSpinIf`，同时将裁剪期 `E0109` 纳入 `moduleGated`、退役 `@spin expr`，语句位 `p02b`/`p15` 与全部 `@spin` 形态零 `TyCoverageError` ICE；自检通过，待独立验收
  - → **已验收（根本，报告 2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance_rework.md）**

### D249

> **泛型 trait 的类型形参与调用方函数的类型形参同名时，方法返回值定型误报 `E0345`**

- **来源**：`T-20261123-d236-temp-arg-view-origin` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md) §4；[探针](../design/archive/v0.2-acceptance-probes/2026-11-24_d236_acceptance_probes/run_probes.mjs) `H15a_trait_tp_same_name_T` / `H15b_trait_tp_renamed_U`、`H16a_dyn_gen_T_shadow_ok` / `H16b_dyn_gen_renamed_ok` 成对同构；基线 `ab00da31` 实测起点就有）
- **归属**：编译器（`verify/decl_check` 方法调用签名代入：trait 级类型形参与调用方类型形参未区分作用域）
- **运行违例**：否（误拒）
- **现象**：`trait Get<T> { fn get(self) -> T }` 配 `fn via_get<T: Get<str>>(t: T) -> str { return t.get() }` 报“返回值：`T` 不能进入 `str` 位置”；把 trait 形参改名为 `U`（`H15b`）零定型诊断。经 `dyn Get<i64>` 调用同样（`H16a` 误报、`H16b` 通过）。trait 级形参 `T := str` 的代入结果被调用方同名形参 `T` 遮蔽，属按名字字符串误判
- **复现**：探针 `H15a`/`H15b`、`H16a`/`H16b`
- **修法 / 关闭条件**：同构对结论一致：`H15a` 只报所有权码 `E0207, E0202`，`H16a` 零诊断
- **状态轨迹**：
  - 开放（Minor，误拒）

### D250

> **含 `typeid<T>()` 的泛型函数以显式类型实参实例化为视图类型时漏报 `E0340`**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h12_typeid_view_neg`、`h13b_shadow_generic_renamed`；merge-base `b51630c7` 基线副本实测起点就有，与 `D243` 不同根因）
- **归属**：编译器（`verify/decl_check/check.ts` 泛型调用两阶段 `typeid` 复查）
- **运行违例**：否（误收违反良构约束的程序；视图类型 `typeid` 无内存后果）
- **现象**：`fn tid<T>() -> u64 { return typeid<T>() }`，`tid<str>()`、`tid<[]i64>()` 零诊断；同一函数改为值实参推断 `fn tidv<T>(x: T)`、`tidv(s)`（`s: str`）正确报 `E0340`（`h12b` 对照）。next/01 §3.2 第 1 条要求“在每个实例化点校验具体实参满足 `¬IsView(T)`”。原因：`decl_check/check.ts` 调用分支的两阶段 `typeid` 复查（`fnTypeidParams`，:1054～:1086）只遍历形参类型为裸类型形参的值实参，不看调用表达式的显式 `typeArgs`
- **复现**：探针 `h12`（基线与待验提交同为 2 条 `E0340`，第 9、10 行漏报）、`h13b`
- **修法 / 关闭条件**：显式类型实参与推断类型实参走同一条实例化点复查（按类型形参名代换后统一判 `IsView`），`h12` 报 4 条 `E0340`、`h13b` 报 1 条；补显式实参 / 模块限定被调 / 方法级类型形参的正反例语料
- **状态轨迹**：
  - 开放（Minor，漏报；与本单根因独立，待排期）

### D251

> **`jrt` 字符字面量的 `\u{…}` 转义取值错误**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h03_char_literals_run` 的 `c3` / `c4`；基线副本实测起点就有，与品牌移除无关）
- **归属**：编译器（`backend/js/gen.ts` `unquote` 与 `char` / `string` 字面量生成）
- **运行违例**：否（参考执行取值错误，检查器侧正确）
- **现象**：`val z: char = '\u{5A}'` 后 `assert(z == 'Z')` 失败，`'\n' == '\u{A}'` 也失败（基线与待验提交相同）。原因：`backend/js/gen.ts` `unquote`（:308）用 `JSON.parse` 解码字面量，JSON 不认 `\u{…}`（以及 `\'`、`\0`），解析失败后退回原样切片，运行期得到的是 `\u{5A}` 这几个字符而不是码点；字符串字面量走同一函数，推测同样受影响（待实测）
- **复现**：探针 `h03`（`c3`、`c4` 两处 `assert` 失败）
- **修法 / 关闭条件**：按词法器 `scanEscape` 的转义全集（`\\ \" \' \n \t \r \0 \u{1..6 位}`）写一个专用解码函数，字符与字符串字面量共用；补 `run` 模式正例逐个转义断言码点
- **状态轨迹**：
  - 开放（Minor，参考执行取值错误；与本单无关，待排期）
  - → **已修，待独立验收**（2026-12-14 `agy-code` 于 `T-20261214-p06-1-backtick-raw-multiline-string` 核实 `backend/js/gen.ts` 早期已改手动循环但 `sema/const_eval.ts` 仍残留 `JSON.parse` 漂移且 `backend/c99/context.ts` `unquoteJennyChar` 存在 `'\"'` 缺陷；全仓 10 处已统一收归 `compiler/src/core/string_lit.ts` 编解码唯一真值源，并在 `tests/lexer/run_tests.ts` #30 与 `E50` `G5:p06_1_backtick_raw_multiline_string` 补 `jrt` + C99 回归锁覆写 `'\u{10FFFF}'`/`'\u{5A}'`/`'\0'`/`'"'`/`'\''` 与含 `\u{…}`/`\0`/`\'` 的字符串，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md）**

### D252

> **`.jni` 蓝图 `jenny_test` 段里对用户 `struct` 求 `typeid` 与 `.jn` 实现里求得的值不一致**

- **来源**：`T-20261124-s2-3-1b-brandless-cleanup` 独立验收留出探针（2026-11-24，[报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §5；[探针](../design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/run_probes.mjs) `h34_paired_typeid_plain`、`h31_paired_ok`；基线副本实测起点就有，与 Arena 无关）
- **归属**：编译器（`sema/type_id.ts` `canonicalTypeParts` 在蓝图测试段的 `PkgModKey` 来源，或 `jrt` 测试段装载）
- **运行违例**：否（取值不一致；可能使蓝图测试里的 `typeid` / `dyn_type_id()` 比较结论错误）
- **现象**：配对包 `case`，`.jn` 里 `pub fn node_id() -> u64 { return typeid<Node>() }`，`.jni` 测试段 `assert(node_id() == typeid<Node>())` 失败；内建类型 `typeid<i64>()` 两边一致（同一探针对照通过）；跨包 `typeid<acme.Doc>()` 与包内求值一致（`h11` 通过）。next/01 §3.2 第 2 条规定同一名义类型只有一个 `(PkgModKey, CanonicalTypeKey)`，推测蓝图测试段取到的 `PkgModKey` 与实现段不同（待定位）
- **复现**：探针 `h34`（`user struct typeid matches impl` 失败，`builtin typeid matches impl` 通过）
- **修法 / 关闭条件**：蓝图测试段与实现段对同一名义类型给出同一 `type_id`；补配对正例（用户 `struct` / `enum` / 泛型实例）
- **状态轨迹**：
  - 开放（Minor，取值不一致；与本单无关，待排期）

### D259

> **借用层里泛型类型字段上的关联类型投影没有记录所属 trait，宿主或形参同时满足两个都声明同名关联类型的 trait 时被判为歧义，复制误报 `E0211`**

- **来源**：`T-20261125-assoc-proj-category` 返工复核留出探针（2026-11-25，`claude-acceptance`，[报告](../tests/2026-11-25_assoc_proj_category_acceptance_rework.md) §4；[探针](../design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/) `r07_two_traits_host_tc_ok.jn`、`r07d_dup_two_traits_bound_A_B.jn`；merge-base `858c2d49` 基线两格都是零诊断，那是靠投影落到默认 `trivial` 的不健全路径碰巧放行；用户 Q2 选 A 定登记留后续单）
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
  - → 开放（2026-12-11，`claude-acceptance`，`T-20261211-s0-slice-ops` 验收补记）：影响已外溢到标准库生产代码——编码器在 `library/std/slice/ops.jn` 写了裸 `assert(chunk_size > 0)` 充当防线，`check` 零诊断放行；擦除 `requires` 后 `jrt` 报测试断言失败、C99 报 `CONTRACT_VIOLATION`，两后端归类不一致。本单已按实现缺陷退回改写，摩擦另登 [`AF5`](./ai_friction.md#af5)；收紧前建议先扫 `library/` 下 `.jn` 有无裸 `assert`

### D274

> **`jrt`（`backend/js/gen.ts`）未实现顶层 `static` / `@tls static` 代码生成，运行时报“未定义的名字”**

- **来源**：`T-20261125-d242-d245-decl-rules` 第 0 步核查（2026-11-26，`agy-code`；基线 `HEAD` `3f6feb03` 实测复现）；分支上原编号 `D269`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
- **归属**：编译器（`backend/js/gen.ts`：顶层 `StaticDecl` 发射与初始化）
- **运行违例**：否（失败关闭，报 `unrunnable`：“未定义的名字 `T_DOC`”）
- **现象**：`backend/js/gen.ts` 仅在 `:604` 将 `StaticDecl` 纳入声明名集合，缺少 `case "StaticDecl"` 的发射与初始化逻辑；访问 `@tls static T_DOC: Doc = ...` 的程序在 `jenny run --unchecked --fn main` 中直接报 `unrunnable`（未定义的名字 `T_DOC`）。因此 `D245` 正例语料暂时标注 `exec: skip`
- **复现**：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d245_tls_ro.jn --unchecked --fn main`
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

- **来源**：`T-20261125-d242-d245-decl-rules` 复核验收（返工 3，2026-11-26，`claude-acceptance`；[报告](../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md) §5、§6；探针 [`s1_own_init_capture.jn`](../design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework3_probes/s1_own_init_capture.jn)；撤回变异 M10c）；分支上原编号 `D273`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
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

- **来源**：2026-11-26 `claude-acceptance` 验收 `T-20261117-p26-field-visibility` 时留出探针 `H35` 顺带发现（[报告](../tests/2026-11-26_p26_field_visibility_acceptance.md) §4，[探针](../design/archive/v0.2-acceptance-probes/2026-11-26_p26_field_visibility_probes/run_probes.mjs)）；`merge-base` `26794597` 基线副本实测同样存在，非本单引入，与字段可见性根因独立
- **归属**：`verify/decl_check` 成员访问定型（初步定位、未逐行确认：`member_access.ts` `checkFieldAccess` 遇 `tname === "Self"` 直接返回，字段读的定型路径疑未把形参类型 `Self` 展开为当前 `impl` 目标）
- **运行违例**：否（失败关闭，只误拒）
- **现象**：同一模块 `impl S { pub fn a(self, other: Self) -> i64 { return other.pub_v } }`、`val n: i64 = other.pub_v`、`return other.pub_v + 1` 均报 `E0348_TYPE_NOT_PROVABLE`（与字面量比较时另报 `E0312`）；把形参写成 `other: S` 或读 `self.pub_v` 均零诊断。P-26 本单只在该分支补了可见性判定（不可见时报 `E0519` 先于 `E0348`），定型缺口仍在
- **修法 / 关闭条件**：在成员访问定型入口把 `Self` 按当前 `impl` 目标展开（与 `self` 接收者同一路径），补 `other: Self` 读字段的正例与跨模块不可见反例
- **状态轨迹**：
  - 开放（能力缺口；2026-11-26 P-26 验收登记，基线既有，不阻塞本单）

### D292

> **模块限定常量 `a.K` 在 `jrt` 报 unrunnable“未定义的名字 a”（起点就有）**

- **来源**：`T-20261126-d287-d164-call-moved-tuple-cmp` 独立验收（`claude-acceptance`，[验收报告](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)；探针 [`d292_qualified_const_jrt/`](../design/archive/v0.2-acceptance-probes/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/d292_qualified_const_jrt/case.jn)，首见于留出探针 H29 初版 `(a.K, 1) == (1, 1)`）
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
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry`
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

- **来源**：2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 留出探针（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md) §4；探针 [`h02/`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h02/case.jn)、[`h02b/`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h02b/case.jn)、[`h02c.jn`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h02c.jn)）；merge-base 基线副本（`41148229`）实测结果相同，基线既有，与本单根因独立
- **归属**：`compiler/src/backend/js/gen.ts`（方法表按宿主类型 + 方法名登记、调用点未按 `implId` 精确分派）；`decl_check` 的 `E0317` 重叠判定只看同包
- **运行违例**：是（语义层：取到错误实现的返回值，或把另一实现的 `.jni` 契约套上来报 `CONTRACT_VIOLATION`；未见内存后果）
- **现象**：调用方包 `case` 声明 `trait Mine { fn tag(self) -> i64 }` 与 `impl Mine for i64`（返回 100），依赖包 `pkga` 的子模块声明 `trait PrivTrait` 与 `impl PrivTrait for i64`（返回 1），`pkga.ping()` 内部调 `s.tag()`。`jenny check` 零诊断；`jenny run --fn good` 时，`h02` 报 `CONTRACT_VIOLATION: ensures 不成立 @case.jn:6:25`（`PrivTrait.tag` 的 `ensures result == 1` 套到了 `Mine.tag` 上），去掉契约的 `h02b` 报 `pkga/mod.jn:5:3` 的 `ensures` 不成立（`pkga.ping` 分派到了 `Mine.tag`）。同一份程序放进单包（`h02c.jn`）报 `E0317`
- **复现**：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h02b/case.jn --fn good`（期望 pass，实得 fault）
- **修法 / 关闭条件**：二选一需先定口径：① 规范允许跨包同名（两个 Trait 都是本地 Trait，孤儿规则不禁止），则后端方法表与调用点按 `CallInst.implId` 精确分派，契约按实体键登记；② 规范要求跨包同名也算重叠，则 `E0317` 判定覆盖跨包可见 impl。`h02` / `h02b` 按定下的口径转为正例或反例并补 `spec_corpus` 多包用例
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 检出；基线既有，与本单根因独立，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）
  - → 现象补充，仍开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 复核，报告 [`rework2`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md) 探针 `X01`）：依赖包 `.jn` 的私有固有方法与下游 trait `impl` 写出的方法同名时，后端同样按名分派。返回类型不同则 `check` 零诊断、`jrt` 报 `illtyped`、C99 得到错误的值，属类型健全性问题；merge-base `dbb629e5` 同样复现。建议优先级改为 🔴，待用户定。复现：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_xpkg.mjs compiler`
  - → **已修，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 提交 `f0d9f4cb1` 按用户决策 Q3 = A 根本解决：`CallInst` 写入稳定 `implModKey`/`traitDeclKey`/`viaDefault`，`jrt`（`backend/js/gen.ts` + `runtime/jrt.ts`）与 C99（`backend/lower/mono.ts` + `backend/c99/emit_call.ts` + `emit_decl.ts`）统一按已解析的 `impl` 与 `core/ast.ts#inherentMethodCoversTraitImpl` / `sema/type_subst.ts#inherentImplCoversTraitImpl` 三段式派发并按实体携带契约；`h02`/`h02b` 与 `X01`～`X05` 已锁入 `canonical_module_tests.ts` #24～#25 双端通过，关闭与严重等级留待独立验收与用户定）
  - → 复核：大部分已修，有残留，不关闭（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 复核，报告 [`rework3`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md)）：`h02`、`h02b` 与 `X01` 双端正确；但依赖包写私有 `@operator("==")` 时，下游直接比较在 C99 上仍取到它（`T47`），比较外层结构体时 `jrt` 也取到它（`T15`）。只见到值错误。复现：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=T15,T47`
  - → **返工 4 清除跨包私有 `==` 残留，已修待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 4 提交 `41bfac0a3`：`mono.ts` 向 `recordDerivedTrait` 透传 `callerModKey` 并将模块私有固有算符隔离至 `|priv|<modKey>` 槽不污染 `baseOpKey`，`c99/emit_decl.ts` 的 `tryFindMonoOperator`/`ensureEqFn` 按调用方模块键过滤跨包私有 `==`，`runtime/jrt.ts#eq` 与 `builtin("eq")` 透传 `recHint` 至外层结构/枚举/视图/元组字段递归；`T47`/`T15` 及同程序内外并存双端通过并锁入 `canonical_module_tests.ts` #30，导出副本撤回变异 `M-Eq-Mono`/`M-Eq-Jrt` 击杀，关闭与严重等级留待独立验收与用户定）
  - → 复核：点名格已修，但修法引入回退，不关闭（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 4 复核，报告 [`rework4`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework4.md)）：`T15`、`T47` 双端通过；但类型自己的私有 `==` 经别的包的 `T: Eq` 泛型比较时不再生效（`U42`、`U43` 零诊断后 `jrt` 报 `illtyped`，基线正确），两个包都比较同一外层类型时 C99 串值（`U31`、`U33`）。私有 `==` 跨包是否有效待用户裁定。复现：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=U`
  - → **返工 5 按决策 Q5 = A 做减法并彻底消除 H3/H4，已修待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 提交 `1b11f0ee5`：对外可见名义类型的 2 参 `@operator("==")`（固有 `impl` 与 `.jn` 私有 Trait 两路径）与 `impl Eq` 同等纳入 Q8 `E0115` 并同步 `R03`/`R05`/`R15`；删除 `mono.ts`/`c99/emit_decl.ts`/`runtime/jrt.ts` 对 `==` 与派生 `Eq` 的按调用方包过滤及 `::pkg@` 缓存拆分，完整保留普通方法与非 `==` 算符的 Q3 = A 语义；`U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47` 7 格 H3 双端全通，`T15`/`T47`/`U01`–`U04`/`U08`/`U29`/`U31`–`U36`/`U44`–`U46`/`U48`/`U50`/`U51` 共 20 格按 Q5 = A 精准报 `E0115`（`U44`/`U46` 报 `E0115,E0339`），锁入 `canonical_module_tests.ts` #30/#33，导出副本 7/7 撤回变异击杀；关闭留待独立验收）
  - → **已验收（根本，报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）**（2026-12-19 `claude-acceptance`）

### D351

> **字面量初值的 `str` 绑定上调用用户 Trait 方法运行期报未定义**

- **来源**：`T-20261202-std-prep-frontend` 实施日志“需留意事项（告知）”第 4 条（实施方观察，未登记）；2026-12-02 `claude-acceptance` 验收以探针 [`h12.jn`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h12.jn) 复现并登记（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md) §4）；merge-base 基线副本实测结果相同
- **归属**：`compiler/runtime/jrt.ts` `recvNode`（对 `{ k: "view" }` 返回 `"str"`，对裸 JS `string` 未归为 `str`）
- **运行违例**：是（类型层：检查放行后 `jrt` 报 `illtyped`；未见内存后果）
- **现象**：`trait Shout { fn loud(self) -> i64 }`、`impl Shout for str { ... }`、`val s: str = "hello"; s.loud()`，`jenny check` 零诊断，`jenny run --fn good` 报 `illtyped  jrt：未定义的方法 str.loud`
- **复现**：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h12.jn --fn good`
- **修法 / 关闭条件**：`jrt` 接收者宿主判定把裸 `string` 归为 `str`，与视图形态同判；`h12.jn` 运行通过并补 `exec_tests` 用例。涉及 `compiler/runtime/*`，与 `D341` 的内建扩展 Trait 分派同批处理
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 验收 `T-20261202-std-prep-frontend` 登记；基线既有，与本单根因独立，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）
  - → **已修，待独立验收**（2026-12-11 `agy-code`，`T-20261211-std-bugfix-1-slice-str-contract-cli`，根本修复：`StrV.lit` 区分 `literal` 与 `String` + `slotTyCode`/`normalizeSlotTy`/`Runtime.coerce`/`dynHintArg` 统一三态边界转换 + `recvNode` 精确分派与 `typeof string` 防御分支；回归 `std_bugfix_1_tests` `D351_1..3` 接入 E49 T17）
  - → **已验收（根本，报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md）**（2026-12-11 `claude-acceptance`，验收对象 `ecbc5fb5`）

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
  - 仍开放，新增同根实例（2026-12-13 `claude-acceptance`，`T-20261212-fvm-1-frontend-attrs-guards-d466` 复核 2，[报告](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md)）：批次种子 `741214003` 把 `E0106-P32` 变异「增加实参」为 `util.take(mut x, mut x)`，fuzz 包装后检查器看不到包内兄弟模块 `case.util` 而放行，记成类型缺陷；用真实 CLI 在带 `Tapestry.toml` 的临时包里，merge-base `feb56355` 基线与待验 `3438d478` 都报 `E0346_ARG_COUNT_MISMATCH`。说明同根问题不限于 `std.*` 导入，凡依赖包上下文的种子都会触发；关闭条件相应扩为“fuzz 保留种子所在包上下文”
  - 仍开放，新增同根实例（2026-12-14 `claude-acceptance`，`T-20261214-fvm-3a-aggregates-invariant-calls` 第 2 轮返工复核，[报告](../tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)）：批次种子 `382505002` 把 `E0106-P32` 变异「删除实参」为 `util.take()`，fuzz 包装看不到兄弟模块 `case.util` 而放行，记成类型缺陷；主控基线重放判为基线既有；验收线复制种子目录（含 `Tapestry.toml` 与 `util/`）用真实 CLI 复核，待验 `dd3931b4` 与 merge-base `1abf6583` 都报 `E0346_ARG_COUNT_MISMATCH`（调用实参 0 个，签名要求 1 个），确认为测试工具假阳性
  - 仍开放，新增同根实例（2026-12-15 `claude-acceptance`，`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout` 验收，[报告](../tests/2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance.md)）：批次种子 `278148000` 把 `E0106-P32` 变异「实参替换为异类字面量」为 `util.take(true)`，fuzz 包装看不到兄弟模块 `case.util` 而放行，`jrt` 报“boolean 不能定型为 i64”，记成类型缺陷；主控基线重放判为基线既有；验收线复制种子目录（含 `Tapestry.toml` 与 `util/`）用真实 CLI 复核，待验 `9877d88b` 与 merge-base `37f12f19` 都报 `E0345_TYPE_MISMATCH`，确认为测试工具假阳性
  - 仍开放，新增同根实例（2026-12-18 `claude-acceptance`，`T-20261216-d496-trait-const-param-rebind` 返工复核，[报告](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md)）：批次种子 `862887021` 把 `E0106-P32` 变异「增加实参」为 `util.take(mut x, mut x)`，fuzz 包装看不到兄弟模块 `case.util` 而放行，记成类型缺陷；主控基线重放判为基线既有；验收线复制种子目录（含 `Tapestry.toml` 与 `util/`）用真实 CLI 复核，待验 `7bf5243f` 与 merge-base `2c736dda` 都报 `E0346_ARG_COUNT_MISMATCH`，确认为测试工具假阳性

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

- **来源**：2026-12-03 `agy-code` 实施 `T-20261202-builtin-prep-2` 编写 `exec_tests` 时发现（任务日志“需留意事项（告知）”第 3 条，未登记台账）；`claude-acceptance` 独立验收在 merge-base 基线副本与待验提交上同样复现后领号登记（[报告](../tests/2026-12-03_builtin_prep_2_acceptance.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/baseline_gap_d366_non_bmp_char_literal.jn`）
- **归属**：`compiler/src/frontend/lexer.ts` `scanChar()`（按 UTF-16 码元逐个 `advance()` 计数）
- **运行违例**：否（保守误拒）
- **现象**：`char` 是 Unicode 标量值（`core/01 §1.3`），`val c: char = '🦀'` 应零诊断；实测词法报 `E0105_JN_PARSE_ERROR [词法] 字符字面量必须恰好 1 个字符（实得 2 个）`。转义写法 `'\u{1F980}'` 合法，两种写法口径不一致。
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/baseline_gap_d366_non_bmp_char_literal.jn`，基线 `f9d426f6` 与待验提交 `af4376aa` 均报 `E0105`。
- **修法 / 关闭条件**：`scanChar` 按码点（`codePointAt` / 代理对合并）计数；补非 BMP 裸字符字面量正例（解析 + `jrt` 实跑断言 `.as<u32>() == 0x1F980`）与多字符反例。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-2` 独立验收复现登记；基线既有，与 `D170`/`BG2` 根因独立；经 `ledger_seq.ts alloc D 1` 领号 `D366`）

### D368

> **用户 `@operator("[]")` + `@operator("[]=")` 宿主上的复合赋值 `s[i] op= v` 运行期不回写**

- **来源**：2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收编写 `D338` 正例时检出（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d368_user_index_op_compound_assign.jn`）；merge-base 基线副本（`d497e46b`）与待验提交（`ddecaa36`）行为相同
- **归属**：`compiler/src/backend/js/gen.ts` 复合赋值（`AssignStmt` 带 `op`）对用户下标算符左值的降级（疑似只经 `[]` 读出临时值后改写临时值，未调用 `[]=` 写回）
- **运行违例**：否（静默错误结果：`check` 零诊断，`run` 断言失败）
- **现象**：`struct RW { inner: Vec<i64> }` 声明 `@operator("[]") fn idx(self, i: isize) -> i64` 与 `@operator("[]=") fn set_idx(mut self, i: isize, v: i64)`；`var s = RW { … }; s[0] += 2` 后 `s[0]` 仍为原值 `1`（期望 `3`）；直接赋值 `s[0] = 5` 正常回写。
- **复现**：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d368_user_index_op_compound_assign.jn --fn a2`
- **修法 / 关闭条件**：复合赋值左值为用户下标算符时按 `s.[]=(i, s.[](i) op v)` 降级（下标表达式只求值一次）；补执行正例（`+=`、`-=`、字段复合赋值不适用时的诊断）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收检出；基线既有，与 `D338` 只读下标静态检查根因独立；经 `ledger_seq.ts alloc D 2` 领号 `D368`）

### D380

> **`if` / `guard` / `match` 宿主写 `own o` 且载荷写 `own` 子绑定时误报 `E0201`，与 `val (own c, d) = own tmp` 放行不一致**

- **来源**：2026-12-04 `claude-acceptance` 于 `T-20261204-wave3-final-red-majors` 独立验收留出探针 `A5` 检出（[报告](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)，探针目录 [`2026-12-04_wave3_final_red_majors_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_acceptance_probes/)）；merge-base 基线 `43f6fb8f`（`/tmp` 只读导出副本）1:1 复现
- **归属**：`compiler/src/verify/ownership_checker.ts`（模式 `own` 子绑定对被测宿主记移交时，宿主表达式已是 `own <place>`）
- **运行违例**：否（静态误拒；不触发内存违例）
- **现象**：`val o: Res? = mk()` 之后写 `if (own o) is some(own x) { … }`、`guard (own o) is some(own x) else { … }`、`match own o { some(own x) -> … null -> 0 }` 或 `guard (own t) is (own c, d) else { … }`（`t: (Res, i64)`），检查器都在宿主 `o` / `t` 处报 `E0201_USE_AFTER_OWN`（“绑定 o 已移交，不能再 own”）；而同构的 `val (own c, d) = own tmp`（`E0207-P40`）放行并正常运行。`D376` 落地后 `guard (own o) is some(x)` 正确报 `E0207`，其修复建议第一条“改用 `own x` 移交所有权”在该形态下会继续撞上本条 `E0201`；第二条（先绑定局部再解构）及去掉宿主 `own` 写 `guard o is some(own x)` 可用。
- **复现**：把下列函数放进任意 `.jn` 执行 `node compiler/src/jenny.ts check <file>`：`struct Res { p: heap i64 }`、`fn mk() -> Res { return Res { p: new heap i64 { 42 } } }`、`fn g() -> i64 { val o: Res? = mk(); guard (own o) is some(own x) else { return 0 }; return *x.p }`（分号处换行）。
- **修法 / 关闭条件**：先核 `core/02 §4.2`～`§4.3` 是否允许“宿主 `own` + 载荷 `own` 子绑定”组合（规范未明文写；若有两种解读须请用户裁定）；若合法，则让 `if` / `guard` / `match` 与 `val` 解构同口径（宿主已移入语句 / 分支临时时，`own` 子绑定从该临时移出而不再对原绑定记第二次移交），补正反例；若不合法，改报更准确的诊断并同步 `E0207` 修复建议文案，避免引导到死路。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-04 `claude-acceptance` 于 `T-20261204-wave3-final-red-majors` 独立验收检出；merge-base 基线 `43f6fb8f` 1:1 复现，与本单 `D372`～`D379` 根因独立；经 `ledger_seq.ts alloc D 1 --task T-20261204-wave3-final-red-majors` 领号）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：允许 `if` / `guard` / `match` 宿主 `own` + 载荷 `own` 子绑定合法，与 `val (own c, d) = own tmp` 同口径——宿主 `own` 已将原绑定移入语句临时，载荷 `own` 子绑定从该临时移出不再对原绑定记第二次移交；待排期修复）

### D382

> **`catch err` 捕获错误联合返回值时，处理块内使用 `err` 让 `check` 抛 `TyCoverageError`**

- **来源**：2026-12-05 `agy-code` 于 `T-20261205-spec-clean-1-foundation` 誊写 `R04 §3` 示例时发现并在任务日志“需留意事项（告知）”第 1 条报告；`claude-acceptance` 独立验收复现（[报告](../tests/2026-12-05_spec_clean_1_foundation_acceptance.md) §5，探针 [`defect/D382_catch_union_err_ty_coverage.jn`](../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn)）；merge-base 基线 `6e720213` 导出副本同样崩溃，属基线既有，与本单（只新建规范文档）无关
- **归属**：`compiler/src/sema/`（`catch` 处理块绑定 `err` 的定型；错误联合 `T ! (E1 | AnyError)` 分支）
- **运行违例**：否（检查器崩溃，程序不被接受，失败关闭）
- **现象**：`fn authenticate(n: i64) -> i64 ! (AuthError | AnyError)`，调用方写 `authenticate(n) catch err { if err is AuthError.Denied { … } … }`，`check` 抛 `TyCoverageError: 内部错误：覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（IdentExpr …）`。把返回类型改成单错误 `i64 ! AuthError` 或全擦除 `i64!` 均零诊断通过。规范 `R04 §4`（源 `core/04 §4`）允许对任意错误通道 `catch`，处理块内 `err` 的类型应为该通道的错误类型（错误联合时为联合本身，可 `is` 向下还原）
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D382_catch_union_err_ty_coverage.jn`（期望零诊断，实测抛 `TyCoverageError`）
- **修法 / 关闭条件**：`catch` 绑定按被捕获表达式的错误通道写入 `err` 类型（覆盖错误联合），与单错误 / 全擦除走同一入口；补错误联合 `catch err` + `is` 向下还原的正例语料；修好后可把 `R04 §3` 示例中为绕开本缺陷加的 `authenticate_any` 包装层还原为直接捕获（需走规范修订流程）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-05 `claude-acceptance` 于 `T-20261205-spec-clean-1-foundation` 独立验收复现；merge-base 基线 `6e720213` 1:1 复现，属基线既有、与本单根因独立，不计入本单缺陷；经 `ledger_seq.ts alloc D 2 --task T-20261205-spec-clean-1-foundation` 领号）
  - 补充表现（2026-12-09 `claude-acceptance` 于 `T-20261208-c99-p1b-codegen` 独立验收，[`2026-12-08_c99_p1b_codegen_acceptance.md`](../tests/2026-12-08_c99_p1b_codegen_acceptance.md)，探针 [`defect/d382_c99_union_catch_binding.jn`](../tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d382_c99_union_catch_binding.jn)）：处理块内不使用 `err` 时 `check` 通过、`jrt` 通过，但 C99 后端报 `LAYOUT_UNRESOLVED`“无法解析类型 `<opaque>` 的物理布局”，疑同根（错误联合 `catch` 绑定未定型）；merge-base `e9f38a7c` 基线 1:1 复现，仍开放

### D383

> **`uncheck` 围栏块尾表达式漏做序列结构冻结检查（漏报 `E0202`）**

- **来源**：2026-12-05 `agy-code` 于 `T-20261205-spec-clean-1-foundation` 誊写 `R04 §7.9` 反例时发现并在任务日志“需留意事项（告知）”第 1 条报告；`claude-acceptance` 独立验收复现并扩充（[报告](../tests/2026-12-05_spec_clean_1_foundation_acceptance.md) §5，探针 [`defect/D383_*.jn`](../design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/)）；merge-base 基线 `6e720213` 导出副本结果一致，属基线既有
- **归属**：`compiler/src/verify/bounds_prover.ts`（`scanTop` 的 `UncheckStmt` 分支只遍历 `s.body.stmts`，未对 `s.body.tail` 调用 `walkFreezeBlock`）
- **运行违例**：验收线探针未构造出越界访问——块尾之后围栏内已无语句，且证明器在 `clear` / `pop` 后自行作废长度事实（`D383_control_nontail_if_reports.jn` 同类写法与先 `clear` 后下标的写法仍报 `E0711` / `E0202`），目前判为规则漏报（假接受），不是已证实的内存违例
- **现象**：`R04 §5.3`（源 `core/04 §5.3`）规定 `uncheck(v)` 列出的序列在围栏内结构冻结，禁 `push` / `clear` 等改长度操作（`E0202`）。实测：① `uncheck(v) { v.push(1) }`、② `uncheck(v) { out = 1  v.clear() }`（`clear` 为块尾）、③ 块尾 `if v.len() > 0 { out = v[0]  v.clear() }` 均零诊断；同样的 `if c { v.clear() }` 放在非块尾位置正确报 `E0202`
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-05_spec_clean_1_foundation_acceptance_probes/defect/D383_uncheck_tail_push.jn`（及 `D383_uncheck_tail_clear.jn`、`D383_uncheck_tail_nested_if.jn`；期望各 1 处 `E0202`，实测零诊断）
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
  - 已实施修复，待独立验收（2026-12-11 `T-20261211-ffi-1-raw-phantom-unsafe-api` 提交 `9e5db8b4` / `4a4edd3e`：在 `member_access.ts` 与 `verify/ffi/raw_typing.ts` 将 `raw` / `raw(mut)` 排除出自动脱壳分支，成员查找只认 `RawPtr` / `RawMutPtr` 内建方法闭集，直接写 `p.x` / `p.foo()` / `p?.x` 一律报 `E0339`；已补正反例语料 `E0339-N226`～`N229` 与导出副本撤回变异 M1 自证，全量 `verify` 50/50 通过，待独立验收）
  - → **已验收（根本，报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）**（2026-12-11 `claude-acceptance` 复核，验收对象 `717e6476`：读字段、调内层方法、`p?.x`、多级 `raw`，以及别名 / 成员导入 / 模块限定 / 泛型路径的五维探针全部报 `E0339`；`regress --full` 50 / 50）

### D388

> **`??` 左侧为全字面量二元算术、右侧为浮点字面量时进 `f64` 去向零诊断放行，`jrt` illtyped**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 返工复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/V01_coalesce_lit_binary_float.jn`）
- **归属**：`compiler/src/verify/decl_check/`（`??` 壳：左侧非可空字面量算术的定型与右侧浮点合流）
- **运行违例**：是（类型层：`check` 接受、`jrt` 报 `illtyped`）
- **现象**：`fn h() -> f64 { return (1 + 1) ?? 2.5 }` 与 `return (1 << 1) ?? 2.5` 零诊断，`jenny run` 报 `illtyped  jrt：int 不能定型为 f64`；`return 1 ?? 2.5`、`return (if true { 1 } else { 2 }) ?? 2.5` 可执行通过；`return x ?? 2.5`（`x: i64`）报 `E0345`
- **复现**：merge-base `23dbe008` 与 `T-20261205-slice-c-2-literals-shells` 待验树 `d01a29f7` 两侧相同
- **修法 / 关闭条件**：`??` 左侧算术结果与整体去向的定型须一致（左侧字面量算术若定型为整数，则整体与右侧浮点按 `R02 §1.1` 合流规则拒绝；若随期望定型为 `f64`，则写入 Core 的类型须同为 `f64`），补 `check` 反例或可执行正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 返工复核检出；基线既有，与切片 C-2 移位根因独立，不计入本单 `soundness_defects`）

### D389

> **字面量移位 `1 << x`（`x` 非字面量）在无期望元组分量 / 数组元素位误报 `E0348`**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 返工复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/V02_shift_var_amount_tuple.jn`）
- **归属**：`compiler/src/verify/decl_check/`（无期望容器字面量里的移位定型）
- **运行违例**：否（合法程序被拒，能力缺口）
- **现象**：`return (1 << x, 2).p0`、`return [1 << x][0]`（`x: i64`）报 `E0348_TYPE_NOT_PROVABLE`；`(1 << 3, 2).p0`、`(x << 1, 1 << 1).p1`、`(1 << x).as<i64>()`、`val y: i64 = 1 << x` 均正常
- **复现**：merge-base `23dbe008` 与待验树 `d01a29f7` 两侧相同（`(1 << x).as<i64>()` 在基线也报 `E0348`，待验树已通过）
- **修法 / 关闭条件**：无期望元组 / 数组元素位的字面量左操作数移位按左操作数自然型定型，补正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 返工复核检出；基线既有误拒，不计入本单 `soundness_defects`）

### D390

> **移位量为含浮点字面量的 `if`/`match` 壳时报 `E0345` 而非 `E0313`（诊断码漂移）**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-2-literals-shells` 二轮复核检出（报告 [`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T01`–`T04`）；用户决策 Q2 选 A：本单收尾，登记留切片 C 后续单
- **归属**：`compiler/src/verify/decl_check/solver.ts` `solveBinaryOperandsInfer`（移位量只在右操作数直接是浮点字面量时留空交 `litRangeCheck` 报 `E0313`，按 `literalFamily` 语法形状判断，壳包起来不生效）
- **运行违例**：否（程序仍被拒，仅诊断码与条数不同）
- **现象**：`return 1 << (if x > 0 { 2.5 } else { 1.5 })`、`1 << (match …)`、`x << (if … { 2.5 } else { 1 })`、`(1 << (if …), 1).p1` 报 1 条 `E0345`；merge-base `23dbe008` 对每个浮点字面量叶子各报 1 条 `E0313`。直接写法 `1 << 2.5`、`1 << -2.5`、`1 << (2.5)`、`1 << (o ?? 2.5)`、`x << 2.5` 已报 `E0313`
- **复现**：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/run.sh <仓库根> docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T0[1-4]*.jn`（切片 C-2 首轮 `d7848fb8` 起即如此）
- **修法 / 关闭条件**：不论右操作数语法形状，统一把整数期望下推给移位量（与基线一致），由浮点字面量叶子按 `R02 §1.1` 第 4 条报 `E0313`，去掉按 `literalFamily` 判断的形状补丁；补 `if`/`match` 壳移位量语料锁，探针 `T01`–`T04` 符合后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 登记；本单引入的非健全性码漂移，用户决策 Q2 选 A 同意本单收尾、留切片 C 后续单）

### D391

> **泛型枚举单元变体两侧都无类型来源时作比较操作数零诊断放行（`Opt.N == Opt.N`）**

- **来源**：2026-12-06 `claude-acceptance` 于 `T-20261205-slice-c-3-single-pass-inst` 独立验收写留出探针检出（报告 [`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c11_enum_cmp_undet.jn`）；merge-base `019fed60` 基线副本实测同样零诊断
- **归属**：`compiler/src/verify/decl_check/check.ts` `checkRulesAt` 的 `FieldExpr` 泛型单元变体分支（只在有期望类型时写 `e.inst.ctor`，无期望时既不写也不报未定）与比较运算操作数定型
- **运行违例**：否（误收；`jrt` 按变体标签比较可跑通，未见内存后果）
- **现象**：`enum Opt<T> { S(T), N }`，`fn f() -> bool { return Opt.N == Opt.N }` 零诊断；同一程序里 `P.A(0) == P.A(0)`（`enum P<T> { A(i64), B(T) }`，`T` 同样无来源）与 `g(Opt.N)`（`fn g<T>(o: Opt<T>)`）均报 `E0345`“存在始终未定的类型形参”，口径不一致
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/c11_enum_cmp_undet.jn`
- **修法 / 关闭条件**：泛型单元变体在无期望、对侧也定不出属主实参时与元组变体同规报 `E0345`；补 `spec_corpus` 反例与对照正例（一侧已标注 `val a: Opt<u8> = Opt.N`，`a == Opt.N` 合法）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-06 `claude-acceptance` 登记；基线既有，与本单 `D347` 的 `null` 实参自绑定根因不同路径，不计入本单 `soundness_defects`）

### D392

> **非可空实参进泛型 `T?` 形参、调用结果无期望时绑不出 `T`（`wrap(q) == null`）**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261205-slice-c-3-single-pass-inst` 返工复核写留出探针检出（报告 [`2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md)，探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r07_nonnull_arg_into_nullable_param.jn`、`r08_nonnull_arg_dict_run.jn`、`r06_fwd_tp_nonnull.jn`）
- **归属**：`compiler/src/verify/decl_check/operators.ts` `instantiateSig` 第 3 步（按实参合一）：形参模式 `T?`、实参静态类型 `i64`（或调用方形参 `K`）时 `unifyForParam` 不穿过可空提升绑定 `T`，只有期望类型（第 2 / 3′ 步）能补
- **运行违例**：否（merge-base 上为“检查器放行、`jrt` 失败关闭”：`r08` 被调体用 `sizeof<T>()` 时运行期 `unrunnable`“类型字典 T 求不出 size”，说明放行靠的是占位字典；本单起改为编译期拒绝）
- **现象**：`fn wrap<T>(x: T?) -> T?`，`q: i64`，`wrap(q) == null`、`if wrap(q) == null`、`fn fk2<K>(a: K) -> bool { return wrap(a) == null }` 报 `E0345`“存在始终未定的类型形参”，`wrap(q) ?? 0` 与 `(wrap(q) ?? 1) + 1` 报 `E0348`；有期望的 `val r: i64? = wrap(q)` 与 `q: i64?` 实参均正常。merge-base `e5a752f3` 全部零诊断（经 `D347` 同一占位自绑定机制）；`mk(own a).v`（`a: K` 进 `T?`，`r06`）merge-base 也报 `E0345`
- **复现**：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/run_probes.sh <仓库根> <基线根> docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r0[678]*.jn`
- **修法 / 关闭条件**：`instantiateSig` 按实参合一时，实参类型 `A`（非可空）对形参模式 `T?` 按值提升合一出 `T = A`（与 `R02` 隐式 `T → T?` 提升、`R03 §3.5` 第 3 条一致）；`r07` 全部零诊断、`r08` 零诊断且实跑 `pass`、`r06` 零诊断；补 `spec_corpus` 正例；`null` 实参仍按 `D122` 不参与（`D347` 反例不回退）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；推断缺口基线既有（merge-base 靠占位自绑定掩盖，属 `D347` 同一漏洞的副作用），本单关 `D347` 后显形为失败关闭的误拒，不计入本单 `soundness_defects`）

### D394

> **返回独占视图的函数在 `ensures` 中直接读宿主（未经 `old`）：`check` 零诊断、`jrt` 报 `EXCLUSIVE_VIOLATION` 冲突读**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-pre-c99-red-majors` 独立验收写 `D387` 留出探针检出（报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)，探针 [`d387/R03_ensures_reads_host_D394.jn`](../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/d387/R03_ensures_reads_host_D394.jn)）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`ensures` 子句未按活跃的 `result` 独占借用做冲突检查），或 `compiler/src/backend/js/gen.ts` + `compiler/runtime/jrt.ts`（契约求值期对宿主读的标签口径）——取哪一侧取决于规范裁定
- **运行违例**：是（检查器接受的程序在 `jrt` 报 `EXCLUSIVE_VIOLATION`；契约只读、无写入，无实际内存损坏）
- **现象**：`pub fn ms(mut self) -> mut []i64 ensures result.len() == self.v.len() { return self.v.as_mut_slice() }` 与自由函数 `fn free_ms(mut v: Vec<i64>) -> mut []i64 ensures result.len() == v.len()` 均 `check` 零诊断；调用后 `jrt` 报 `fault EXCLUSIVE_VIOLATION: 宿主载体（buf）在活跃独占标签 #1 存活期发生冲突读访问`（位置在 `ensures` 读宿主处）。同样的读写在函数体内（`val r: mut []i64 = self.v.as_mut_slice(); assert(r.len() == self.v.len()); return r`）被检查器以 `E0106`“位置 self 正被独占视图 r 借用，借用期禁只读访问”拒绝。改写为 `ensures result.len() == old(self.v.len())` 则 `check` 与 `run` 均通过
- **复现**：`node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/d387/R03_ensures_reads_host_D394.jn --fn method_form`（及 `--fn free_form`）；merge-base `6c8cd984` 与验收提交 `9c64a7ea` 两侧输出一致
- **与 `D387` 的关系**：`D387` 是 `ensures` 作用域退出时提前释放返回值的独占标签（报“经已释放的独占借用标签”），已由 `preserveExcl` 修复；本条是 `ensures` 求值期间返回值标签仍活跃（正确），而契约表达式读了被它独占借用的宿主（报“活跃独占标签存活期发生冲突读访问”），撤回 `preserveExcl` 前后表现相同，根因独立
- **修法 / 关闭条件**：先请用户裁定 `R05 §2.2` 口径——`ensures` 中直接读被 `result` 独占借用的宿主是否合法：若不合法，检查器在 `ensures` 子句上按活跃 `result` 独占借用报 `E0106`（或 `E0202`）并在修复建议里指向 `old(...)`；若合法（契约观察视作只读快照），`jrt` 在契约求值期豁免该读冲突。补正反例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；merge-base `6c8cd984` 基线 1:1 复现，非本单引入，与 `D387` 根因独立；规范未写明口径，修前须用户裁定）
  - → **已拍板（2026-12-10 用户裁定选 B：契约纯观察豁免）**：出口 `ensures` 与 `invariant` 契约求值属纯只读逻辑观察，在活跃 `result` 独占借用尚未交回调用方期间允许对宿主执行只读访问（`jrt.ts` 仅当 `contractReadDepth > 0 && mode === "read"` 时豁免活跃独占读冲突，仍严拦 `!accessTag.alive` 失效读与一切写访问；`gen.ts` 包裹出口 `invariant`/`ensures` 求值块；前端与 C99 0 改动）；落地时按铁律 3 同批补写 `R05 §2.2`、实现 `jrt`/`gen` 并补齐正反例语料与双后端回归锁
  - → **🔎 自检通过，待独立验收（2026-12-12 `agy-code`，单 `T-20261211-p39-1-inline-buf-d394-d395`）**：已按选项 B 更新 `R05 §2.2`，在 `jrt.ts` 新增独立 `contractReadDepth`（与 `internalReadDepth` 隔离，仅在 `!accessTag.alive` 与写校验之后豁免活跃独占读冲突），并在 `gen.ts` 用 `try/finally` 包裹出口 `structInv`/`ensures` 及 `raiseExit` 路径 `structInv`；已补正反例与 `jrt`/C99 双后端回归，原 `d387/R03_ensures_reads_host_D394.jn` 两侧均通过
  - → **已验收（根本，报告 2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md）**

### D395

> **具体常量 `impl<T> CB<T, 4>` 经具名常量 / 括号常量表达式实参调用误报 `E0339`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-pre-c99-red-majors` 独立验收写 `D386` 留出探针检出（报告 [`2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)，探针 [`d386/K10b_concrete_const_impl_expr_arg.jn`](../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10b_concrete_const_impl_expr_arg.jn)、[`d386/K10c_concrete_const_impl_named.jn`](../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10c_concrete_const_impl_named.jn)）
- **归属**：`compiler/src/verify/decl_check/` 方法查找的 impl 目标覆盖判定（报错消息已把 `K` 显示为 `4`，但覆盖判定仍未命中具体常量 impl 目标）
- **运行违例**：否（误拒合法程序）
- **现象**：`impl<T: NonView> CB<T, 4> { pub fn clear(mut self) }`；`var b: CB<i64, K> = …; b.clear()`（`const K: isize = 4`）或 `CB<i64, (2 + 2)>` 报 `E0339`“类型 `CB<i64, 4>` 没有方法 `clear`（已声明的 impl 目标不覆盖本实例）”；字面量实参 `CB<i64, 4>` 正常解析到该方法
- **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/d386/K10c_concrete_const_impl_named.jn`（探针为只读绑定调 `mut self`，期望只报 `E0106`，实得 `E0106` + `E0339`）；merge-base `6c8cd984` 与验收提交 `9c64a7ea` 两侧输出一致
- **修法 / 关闭条件**：impl 目标覆盖判定对常量实参按求值后的值比较（与 `post_inst` / 单态化的常量求值共用一个入口）；同步核对 `borrow_cfg` 的 `CoreType { kind: "const" }` 规范键（`constExprKey` 目前按语法拼键，`K` 与 `4`、`(2 + 2)` 与 `4` 不等），避免 decl_check 修好后 `borrow_cfg` 方法选择返回 `null` 静默跳检；补具名常量 / 括号表达式正反例后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-07 `claude-acceptance` 登记；merge-base `6c8cd984` 基线 1:1 复现，非本单引入，误拒非健全性）
  - → **🔎 自检通过，待独立验收（2026-12-12 `agy-code`，单 `T-20261211-p39-1-inline-buf-d394-d395`）**：已在 `impl_pat.ts`、`decl_index.ts`、`call_sig.ts`、`solver.ts`、`post_inst.ts`、`gc_cycle_graph.ts`、`borrow_cfg/build.ts`、`core/types.ts`、`decl_rules.ts` 与 `gen.ts` 统一经 `sema/const_eval.ts` 求值常量泛型实参（含 `K`、`(2+2)`、`S.K`、`m.K`、`sizeof<U>().as<isize>()` 及同名形参遮蔽守卫与 `E0317` 重叠判定）；`K10b`/`K10c` 仅报 `E0106`（误报 `E0339` 清零），`borrow_cfg` 与 `jrt`/C99 双后端均补齐正反例回归
  - → **已验收（根本，报告 2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md）**

### D399

> **结构体与同名枚举变体并存时，记录模式头被按枚举变体解析**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 独立验收留出探针 `H01_record_pat_collision/`、`H02_xmod_record_pat_collision/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)）
- **归属**：检查器模式类型头解析（裸 / 模块限定的记录模式头先按同名枚举变体查找，未按 R01 §4.1“含 `.` 的才是变体路径、变体模式写 `E.A { .. }`”解析）
- **运行违例**：否（无内存 / 类型违例；误放行程序在 `jrt` 与 C99 上走不同分支）
- **现象**：① `struct R { a: i64 }` + `enum E { R { b: bool }, S }`，`match e { R { b } -> .. }`（`e: E`）零诊断（`h06.jn`）；无撞名时同写法 `e is R { a: 5 }` 正确报 `E0345`（`h05.jn`）；② 模块 `m1` 同时声明 `pub struct R { a, b }` 与 `pub enum E { R { a } }`，对 `m1.R` 值写 `m1.R { a, b }` 误报 `E0345`“模式 `m1.R` 的类型 `E` 与被测值类型 `m1.R` 不相容”与 `E0319`
- **复现**：`cd docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/H01_record_pat_collision && node <树>/compiler/src/jenny.ts check h06.jn`（应报 `E0345`，实为零诊断）；`cd ../H02_xmod_record_pat_collision && node <树>/compiler/src/jenny.ts check src/main.jn`（应零诊断，实报 2 错误）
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
- **复现**：`cd docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/H07_generic_fn_generic_struct_c99 && node <树>/compiler/src/jenny.ts run gp2.jn --backend=c99 --all`
- **修法 / 关闭条件**：泛型自由函数实例化时对形参 / 返回类型按实例实参代换后再求布局；补 `E49` 回归
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-07 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）

### D401

> **C99 后端：泛型枚举具体实例 `LAYOUT_UNRESOLVED`**

- **来源**：2026-12-07 `claude-acceptance` 于 `T-20261207-c99-2b-domains-modules` 返工复核留出探针 `RW03_generic_enum_c99/` 检出（报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md)）
- **归属**：`compiler/src/backend/c99/`（泛型枚举实例的载荷布局求值）
- **运行违例**：否（失败关闭，`jrt` 正常）
- **现象**：`enum Op<T> { Has { v: T }, No }`；`fn wrap(a: i64) -> Op<i64> { return Op.Has { v: a } }`；`fn opv(o: Op<i64>) -> i64 { match o { .. } }`，`run --backend=c99` 报 `LAYOUT_UNRESOLVED`；跨模块写法同样失败
- **复现**：`cd docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW03_generic_enum_c99 && node <树>/compiler/src/jenny.ts run genum.jn --backend=c99 --all`
- **修法 / 关闭条件**：泛型枚举实例按实参代换后求载荷布局；补 `E49` 回归（单模块与跨模块各一）
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-07 `claude-acceptance` 登记；merge-base 基线副本 1:1 复现，非本单引入）

### D408

> **`impl Trait for 别名` 方法签名写展开类型时误报 `E0511`**

- **来源**：2026-12-08 `claude-acceptance` 于 `T-20261208-pre-c99-3-red-majors` 独立验收留出探针 `d396/n06_string_trait_builtin.jn` 检出（报告 [`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)）
- **归属**：`compiler/src/verify/decl_check/`（trait `impl` 方法签名与 trait 声明比对时，`Self` 取未展开的别名目标，形参写真实类型即判不符）
- **运行违例**：否（检查器保守误拒）
- **现象**：`struct S { pub v: i64 }`、`type A = S`、`impl Eq for A { pub fn eq(self, o: S) -> bool { .. } }` 报 `E0511`；把形参写成 `o: A` 零诊断、`jrt` 正常；按 `R03 §1.5 IT-1(f)` 别名先展开，`A` 与 `S` 是同一类型，两种写法应等价。`type T = String; impl Eq for T { pub fn eq(self, o: String) -> bool }` 因此在 `E0513` 之外叠报 `E0511`（写 `o: T` 只报 `E0513`）
- **复现**：`cd docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_3_red_majors_acceptance_probes && node <树>/compiler/src/jenny.ts check baseline/x02_trait_impl_alias_sig_e0511.jn`
- **修法 / 关闭条件**：trait `impl` 签名比对的 `Self` 与形参类型统一经 `resolveImplTargetType` / 别名展开后比较；补 `E0511` 正反例语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-08 `claude-acceptance` 登记；merge-base `484c2a53` 基线副本 1:1 复现，非本单引入；`D396` 方案 A1 只覆盖固有 `impl`）
  - → 现象补充，仍开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 复核，报告 [`rework2`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md) 探针 `R24`、`S06`）：`impl` 目标不是别名、只有普通形参写别名时也误报，例如 `type S2 = S`，trait 写 `s: S`、`impl` 写 `s: S2`；merge-base `dbb629e5` 同样复现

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
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：以 C99 与 `R11 §4.2` 为准，arena 切片 `get()?` 派生视图落入局部绑定时读守卫必须保持到该视图绑定作用域末，待修 `jrt` 对齐 C99 并补 `E50` 双后端锁）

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
  - → **已修，待独立验收**（2026-12-11 `agy-code`，`T-20261211-std-bugfix-1-slice-str-contract-cli`，根本修复：`backend/js/gen.ts` + `run.ts` 定长数组构造/定型统一挂载元素 `TypeDict`、`jrt.ts` `arr`/`demote`/`arrayElemDicts`/`defaultOfType` 整数组字典解包且无启发式首元素遮蔽，连带修复 `new stack` `allocStack` 与 `as_bytes()`；回归 `std_bugfix_1_tests` `D429_1..3` 接入 E49 T17）
  - → **已验收（根本，报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md）**（2026-12-11 `claude-acceptance`，验收对象 `ecbc5fb5`）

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
  - 开放（已裁定选 B，2026-12-12 用户拍板选 **B**：允许弱柄失效写 `null` 作为下次判活走快路径的运行时内部惰性归一化，在 `R12` 规范明文该内部写回不视为修改只读绑定，在 C99 生成端做显式转型并附注释消告警，随后对 Clang 一并启用 `-Werror=incompatible-pointer-types`）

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
  - → **已修，待独立验收**（2026-12-11 `agy-code`，`T-20261211-std-bugfix-1-slice-str-contract-cli`，根本修复：在 `sema/type_subst.ts` 建立唯一中立入口 `blueprintContractKey` / `lookupFnBlueprintDecl`，统一对齐 `backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/context.ts` 与 `emit_stmt.ts`，彻底删除裸名登记与回退并区分多 Trait / 具体切片特化键；回归 `std_bugfix_1_tests` `D443_1..2` 接入 E49 T17）
  - → **已验收（根本，报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md）**（2026-12-11 `claude-acceptance`，验收对象 `ecbc5fb5`）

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
  - → **已修，待独立验收**（2026-12-11 `agy-code`，`T-20261211-std-bugfix-1-slice-str-contract-cli`，根本修复：`module/package.ts:declOwner` 先查 `pkg.moduleByKey.get(mod)` 再于 `mod === "<main>"` 回退 `pkg.entry`，消除 `pkgAnchor` 切视图误把 `<main>` 归给 `std` 且零失败放行；回归 `std_bugfix_1_tests` `D446_1..2` 接入 E49 T17）
  - → **已验收（根本，报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md）**（2026-12-11 `claude-acceptance`，验收对象 `ecbc5fb5`）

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
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：具名错误 `variant_name()` 统一返回短名如 `"NotFound"`，对齐 `jrt` 与 `R17`；待在 `R04 §1.1` 补明文、修改 C99 后端并补 `E50` 差分锁）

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
  - → **已修，待独立验收**（2026-12-11 `agy-code`，`T-20261211-std-bugfix-1-slice-str-contract-cli`，根本修复：`jenny_cli.ts`（js）与 `c99/context.ts` + `emit_stmt.ts`（c99 `all_fns`）双路均严格限定枚举入口模块非 `.jni`/`jenny_test` 的顶层非泛型带体自由函数，同步更新 `type_identity_tests.ts` 2 条历史断言；回归 `std_bugfix_1_tests` `D449_1..3` 接入 E49 T17）
  - → **已验收（根本，报告 2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md）**（2026-12-11 `claude-acceptance`，验收对象 `ecbc5fb5`）

### D450

> **`jrt`：`arena []T` / `arena(mut) []T` 派生切片视图调用用户 `impl Trait for []T` / `mut []T` 报 `illtyped`**

- **来源**：`T-20261211-std-bugfix-1-slice-str-contract-cli` 第 0 步触点全扫（`agy-code`，探针 [`docs/tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn`](../tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn) `from_arena_slice`）；2026-12-11 经 `node tools/ledger_seq.ts alloc D 1 --task T-20261211-std-bugfix-1-slice-str-contract-cli` 领号
- **归属**：`compiler/runtime/arena_rt.ts`（`ArenaPtrV`、`arenaAllocSlice`、`arenaAllocSliceFill`、`arenaEmptySlice`、`makeSliceView`）+ `compiler/src/backend/js/gen.ts`（`BumpArena` 泛型切片分配方法下发元素字典）
- **运行违例**：否（参考执行失败关闭 `illtyped`）
- **现象**：`val a: BumpArena = BumpArena.new(256); val p: arena []i64 = a.alloc_slice(src.as_slice()); (p.get() catch _ { return -1 }).total()`（其中 `impl Sum for []i64`）：`check` 零诊断、C99 返回 `30`，`jrt` 报 `illtyped：jrt：未定义的方法 view.total`（`makeSliceView` 构造的 `View` 缺少元素 `dicts`，与 `D429` 同族但跨 `arena_rt.ts` 与 `ArenaPtrV` 结构）
- **复现**：`node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn from_arena_slice`
- **修法 / 关闭条件**：在 `ArenaPtrV` 挂载可选元素 `dicts`，`arenaAllocSlice` / `arenaAllocSliceFill` / `arenaEmptySlice` 写入元素字典（分别由源视图或调用点 `mdicts` 透传），`makeSliceView` 透传到 `View.dicts`；补 `arena []T` / `arena(mut) []T`（含空切片）双后端回归对拍后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `agy-code` 于 `T-20261211-std-bugfix-1-slice-str-contract-cli` 第 0 步登记；基线 `6f2670e8c` 1:1 复现，跨 `arena_rt.ts` 不满足 SOP §4.3 小改动门槛，另案排期）

### D451

> **`std.mem` 蓝图增测后两处回归断言的测试计数过期（`E20` / `E49` 红）**

- **来源**：`T-20261211-ffi-1-raw-phantom-unsafe-api` 独立验收（报告 [`2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md`](../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md)）；主控在合并基准 `develop` `c3fb906e` 后的提交 `7c138054` 上实测 `regress --full --fast` 48 / 50，验收线在 merge-base `c3fb906e` 只读基线副本 `/tmp/jenny_orch_export_g0WKpB` 上 1:1 复现；2026-12-11 经 `ledger_seq.ts alloc D 2` 领号
- **归属**：回归断言期望值（`compiler/tests/runtime/exec_tests.ts` 第 9493–9510 行「D340 #3 std.mem CLI」；`compiler/tests/c99/p1b_codegen_tests.ts`「P2B_E0339-P54_blueprint_tests_parity_and_dedup」）；编译器与运行时本身无缺陷
- **运行违例**：否
- **现象**：`develop` 提交 `f062e498`（`[agy-design] feat(std): freeze Batch S0 English blueprints for std.mem and std.slice`）把 `library/std/mem/mod.jni` 的 `jenny_test` 从 1 个测试块扩为 3 个（`swap, replace, and take on TrivialCopy scalars and structs` 等），`jenny run library/std/mem/mod.jni` 实得「3 项，通过 3，未通过 0」；`exec_tests.ts` 仍断言输出含「通过 1，未通过 0」→ `E20` 红；`p1b_codegen_tests.ts` 对 `E0339-P54` 的 `entryOnly=false` 仍断言收集 2 条，实得 4 条（`d340_std_mem_downstream` + 3 个 `std.mem` 测试块）→ `E49` T13 红（15 / 16）
- **复现**：`cd compiler && node tests/runtime/exec_tests.ts`（`AssertionError`：`run：3 项，通过 3，未通过 0`）；`node tests/c99/p1b_codegen_tests.ts`（`[FAIL] P2B_E0339-P54_blueprint_tests_parity_and_dedup：… 应收集全依赖 2 条，实得 4`）
- **修法 / 关闭条件**：把两处断言改为不依赖 `std.mem` 测试块数量的写法（如断言「未通过 0」且项数 ≥ 1，或按名字集合包含 `d340_std_mem_downstream`），或同步更新为当前计数；`regress --full` 回到 50 / 50 后关闭。属 `S0` 批次（`B-20261211-s0-slice`）同源遗漏，宜由 `develop` 侧修复，修好后各在途单重新合入基准即恢复
- **状态轨迹**：
  - 开放（🟠 Medium，2026-12-11 `claude-acceptance` 登记；merge-base `c3fb906e` 基线副本 1:1 复现，非 `FFI-1` 引入、与 `FFI-1` 根因独立）
  - 已实施修复，待独立验收（2026-12-11 `T-20261211-ffi-1-raw-phantom-unsafe-api` 按用户决策 `Q2 = A` 授权顺带修复，提交 `89a4f150`：`exec_tests.ts` 改为断言 `通过 N，未通过 0` 且 `N >= 1`，`p1b_codegen_tests.ts` 改为断言 `suiteAll.total > suiteDefault.total` 且包含全部入口测试且 0 失败；提交态 `orchestrator verify` 实测 `regress 50/50`、`exec_tests.ts 201 passed`、`p1b_codegen_tests.ts 47/47`，待独立验收）
  - → 合并基准说明（2026-12-11 `claude-acceptance`，合并 `develop` `3059f917` 进本单分支）：`develop` 上 `T-20261211-std-bugfix-1-slice-str-contract-cli` 已独立修复同两处断言（`2e5634c3` 改 `p1b_codegen_tests.ts`、`77d1aa79` 改 `exec_tests.ts`，均改为按实际测试项动态计数）；两文件冲突取 `develop` 版本（比本单 `89a4f150` 更严格：`exec_tests.ts` 要求项数 = 通过数且 ≥ 1，`p1b_codegen_tests.ts` 按蓝图测试项精确计数），本单那两处改动随之被替换；待合并后 `regress --full` 实测确认 50 / 50
  - → **已验收（根本，报告 2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md）**（2026-12-11 `claude-acceptance` 复核，验收对象 `717e6476`：最终代码为合并基准时取用的 `develop` 版本（`2e5634c3` / `77d1aa79`，按实际测试项动态精确计数），`E20` 201 passed、`E49` 17 / 17，`regress --full` 50 / 50）

### D452

> **经句柄 / 原生指针给内层字段赋值报 `E0348` 能力缺口，而非 `R08 §2.5` 规定的 `E0339`**

- **来源**：`T-20261211-ffi-1-raw-phantom-unsafe-api` 独立验收留出探针 `2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/H14b`（`raw(mut)`）、`H14c`（`handle(own)` / `handle`）（报告 [`2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md`](../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md)）；2026-12-11 经 `ledger_seq.ts alloc D 2` 领号
- **归属**：类型检查器赋值目标定型（`compiler/src/verify/decl_check/` `AssignStmt` 目标为 `ident.field` 且 `ident` 为不自动脱壳的引用构造器时的成员路径）
- **运行违例**：否（结论为拒绝，正确；只是诊断码与修复建议偏离）
- **现象**：`fn d4(mut p: raw(mut) Pt) { p.x = 3 }`、`fn h1(mut h: handle(own) Pt) { h.x = 3 }` 均报 `E0348_TYPE_NOT_PROVABLE`「赋值目标 `p` 的类型在本位置推不出（检查器能力缺口）」；同形读取 `p.x` / `h.x` 正确报 `E0339`。`R08 §2.5` 第 7 条：对句柄值或原生指针直接写 `T` 的字段一律报 `E0339`（原生指针提示在 `mask [Unsafe]` 内用 `.read()` / `.write()`）。句柄形态在 merge-base `c3fb906e` 基线同样报 `E0348`，`raw(mut)` 形态因 `FFI-1` 放开 `raw` 才可达，与读取路径（`member_access.ts`，`D385` 已修）根因独立
- **复现**：`cd compiler && node src/jenny.ts check <探针目录>/H14b/case.jn` 与 `.../H14c/case.jn`
- **修法 / 关闭条件**：赋值目标成员路径在首段接收者为 `handle(own)` / `handle` / `raw` / `raw(mut)`（含可空）时走与读取路径同一的成员解析入口，报 `E0339` 并给对应提示；补 `handle` / `raw(mut)` 字段赋值成对语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；句柄形态 merge-base `c3fb906e` 基线 1:1 复现，非本单引入）

### D453

> **所有权检查器按裸函数名取调用签名，本模块同名自由函数被导入模块同名函数的形参模态误报 `E0106`**

- **来源**：`T-20261211-std-bugfix-1-slice-str-contract-cli` 独立验收（`claude-acceptance`，[报告](../tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md)，探针 [`tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name`](../tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name)）；merge-base `c3fb906e` 基线副本与验收提交 `ecbc5fb5` 两侧输出一致
- **归属**：`compiler/src/verify/ownership/call.ts`（`checkCallModes`，约第 511 行 `callSig(ctx, call) ?? (call.callee.kind === "ident" ? ctx.in.model.sigs.get(call.callee.name) : undefined)`）及 `model.sigs` 建表处（疑似以裸名为键，导入模块同名函数覆盖本模块函数；未逐行核实建表顺序）
- **运行违例**：否（检查器保守误拒，程序被拒绝执行）
- **现象**：无清单单文件 `import std.mem` 后自声明 `fn take(dest: i64) -> i64`，非限定调用 `take(7)` 报 `E0106_READONLY_PARAM_MUTATION`“调用 mut 形参 dest 必须写 mut”（取的是 `std.mem.take(mut dest: T?)` 的模态）；有清单包内本模块 `fn take(dest: i64)` + `import pk.util`（`util.take(mut dest: i64)`）同样误报；改为限定调用 `util.take(x)` 或本模块函数改名后零诊断。`own` 场景下（本模块 `eat(own b)`、`util.eat(b)`）报错仍是正确的 `E0211`，但形参名显示为 `p0` 而非 `b`，说明签名来源同样串了
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/solo.jn`；`node compiler/src/jenny.ts check docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/pkg/mod.jn`
- **修法 / 关闭条件**：所有权检查器的调用签名改按名字解析写入的声明唯一身份（`declKey` / 唯一名）取，删除裸名回退；补成对同构语料（同名本模块函数 vs 导入模块函数，`mut` / `own` / 只读三种模态各一正一反）后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；经发号器领号；基线既有、与本单 `D443`（C99 / `jrt` 后端契约键）根因独立，不在本单范围）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：`borrow_cfg/{ir,build,types}.ts` 与 `ownership/{call,origin}.ts` 统一按 `declKey`（`unameOfKey`）与精确 `std::std.mem:{swap,replace,take}` 判定签名并彻底删除四处裸名/末段回退（保留无 `declKey` 内存单检路径的 `mem.*` 识别与 `headKey` 兜底）；新增 `E0106-P31`/`P32` 与 `flow_summary_tests.ts` `T67` 锁死，撤回变异 `M3a`/`M3b` 均被击杀（提交 `f957055c` / `8ba890e6`）
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### D454

> **经“指向已实例化泛型的非泛型别名”调用泛型关联函数报 `E0345` 推不出类型形参**

- **来源**：`T-20261211-ffi-1-raw-phantom-unsafe-api` 复核验收留出探针 `2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/R03`（报告 [`2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md`](../tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md)）；2026-12-11 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：类型检查器关联调用宿主解析（`compiler/src/verify/decl_check/`，路径头为类型别名、别名目标为带实参的泛型名义类型时，实参未代入关联函数的类型形参）
- **运行违例**：否（检查器保守误拒，程序被拒绝执行）
- **现象**：`struct Bx<T> { pub v: i64 }`、`impl<T> Bx<T> { fn make() -> Bx<T> { … } }`、`type BI = Bx<i64>` 后 `BI.make().v` 报 `E0345_TYPE_MISMATCH`“调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）”；与 `@unsafe_api` 无关（不带该属性时同样复现），merge-base `3059f917` 基线副本输出逐字一致。已归档 `D417` 修的是“泛型别名不带实参作路径头”（`MyWrap.default()`），本条是“非泛型别名带实参”形态
- **复现**：`cd compiler && node src/jenny.ts check <探针目录>/R03/case.jn`（第 14 行 `BI.make()` 同时报 `E0345` 与本单正确的 `E0611`）；去掉 `@unsafe_api` 的最小形同样报 `E0345`
- **修法 / 关闭条件**：关联调用宿主经别名展开时，把别名目标的类型实参代入被调关联函数所属 `impl` 的类型形参；补 `type BI = Bx<i64>; BI.make()` 正例与跨模块别名形态正例后关闭
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-11 `claude-acceptance` 登记；merge-base `3059f917` 基线 1:1 复现，非本单引入、与本单根因独立）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 随 `D494` 同根一并根治：经 `resolveTypeHost` + `filterStaticAssocProviders` 保留具体值别名实参并经 `matchPat` 绑定 `impl<T>` 形参 `theta`，已补单文件与跨模块 `BI.make()` 双后端用例，自检通过，待独立验收）
  - → 返工待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工闭环：同步在 `borrow_cfg/types.ts#assocFnCandidate` 根治泛型 `impl` 别名头所有权检查漏检 `D502`/`F1`，补齐 `E0211-N136`、`E0201-N90` 等规范语料，自检通过，待独立验收）
  - → 返工 2 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 按 Q1=A 统一 `borrow_cfg` 与 `decl_check` 的 `implId` 序列化并补齐守卫与 `E0348` 失败关闭，推进 `D502`/`D506`/`D507`/`D504`，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D455

> **可空类型作 trait `impl` 目标时，方法返回类型写具体可空类型报 `E0511`，写 `Self` 却通过**

- **来源**：`T-20261211-metaprog-proposals-review`（`claude-acceptance` 对 `P-16 v2.1` 定点复核，[附录 C.5](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md#c5-复核中观察到的现行缺口不属本提案缺陷供登记参考)）；探针 [`q02_impl_nullable_explicit_ret.jn`](../tests/2026-12-11_metaprog_rereview_probes/q02_impl_nullable_explicit_ret.jn) / [`q02b_impl_nullable_self_ret.jn`](../tests/2026-12-11_metaprog_rereview_probes/q02b_impl_nullable_self_ret.jn)；2026-12-11 经 `ledger_seq.ts alloc D 3` 领号；用户同日确认登记
- **归属**：类型检查器 trait `impl` 方法签名比对（`compiler/src/verify/decl_check/`，目标为 `T?` 时 `Self` 代换）
- **运行违例**：否（检查器保守误拒）
- **现象**：`pub trait FromJ { fn make() -> Self }` 下，`impl FromJ for i64? { pub fn make() -> i64? { return null } }` 报 `E0511_IMPL_TRAIT_METHOD_MISSING`（诊断里目标打印为内部结构 `{inner:{kind:"TypeName",…},kind:"TypeNullable"}`）；同一 `impl` 改写 `-> Self` 零诊断。按 `R03 §1.5 IT-3`，方法体内 `Self` 等于目标，两种写法等价
- **复现**：`cd compiler && node src/jenny.ts check ../docs/tests/2026-12-11_metaprog_rereview_probes/q02_impl_nullable_explicit_ret.jn`；对照 `q02b`
- **修法 / 关闭条件**：签名比对前把 trait 声明中的 `Self` 代换为 `impl` 目标（含可空、元组、数组目标），再与实现签名比较；顺带让 `E0511` 文案按源码形式打印目标类型。补 `-> i64?` 正例与签名真不符的反例后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；编译器自 `df7d0c6eb` 起无改动，复跑结果一致）

### D456

> **`jrt` 对“以可空类型实参调用泛型关联函数”报 `illtyped`，`check` 与 C99 均通过**

- **来源**：`T-20261211-metaprog-proposals-review`（`P-16` 附录 C.5）；探针 [`q03c_bounded_helper.jn`](../tests/2026-12-11_metaprog_rereview_probes/q03c_bounded_helper.jn)；2026-12-11 经 `ledger_seq.ts alloc D 3` 领号；用户同日确认登记
- **归属**：`jrt` 参考执行（`compiler/src/backend/js/gen.ts` / `runtime/jrt`：类型形参实例化为 `T?` 时的关联函数查找）
- **运行违例**：否（参考执行拒绝运行检查器已接受的程序）
- **现象**：`impl FromJ for i64? { pub fn make() -> Self { return null } }`、`fn g<T: FromJ>() -> T { return T.make() }`，`main` 中 `val a: i64? = g<i64?>()`：`check` 零诊断；`jrt` 报 `✗ main：illtyped  jrt：未定义的关联函数 T?.make`；`--backend=c99 --rt-audit=alloc` 返回 `0`、`JENNY_AUDIT_LIVE_ALLOCS(main)=0`
- **复现**：`cd compiler && node src/jenny.ts run --fn main ../docs/tests/2026-12-11_metaprog_rereview_probes/q03c_bounded_helper.jn`
- **修法 / 关闭条件**：`jrt` 关联函数分派按实例化后的具体类型（含可空包装）查 `impl` 见证，与 C99 及 `R03 §1.5 IT-9` “结果必须与静态路径相同”对齐；`q03c` 在 `jrt` 通过并纳入回归后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；编译器自 `df7d0c6eb` 起无改动，复跑结果一致）

### D457

> **同构值层变参 `fn f(...xs: i64)` 被静默丢弃：声明零诊断，调用报 `E0346`**

- **来源**：`T-20261211-metaprog-proposals-review`（`P-29b v1` 评审 [附录 A](../design/specs/proposal/user_variadic_type_params_proposal.md#附录-a独立红队评审报告claude-acceptance2026-12-11) M6，`P-16` 附录 C.5）；探针 [`p25_homog_variadic.jn`](../tests/2026-12-11_metaprog_review_probes/p25_homog_variadic.jn)；2026-12-11 经 `ledger_seq.ts alloc D 3` 领号；用户同日确认登记
- **归属**：前端 `VariadicParam` 处理（`compiler/src/frontend/`）与调用元数检查（`verify/decl_check/`）
- **运行违例**：否（程序被拒绝执行；但声明处零诊断，错误位置偏离根因）
- **现象**：`R14` 第 196 行 `ParamList = … [ "," , VariadicParam ] | VariadicParam`、第 200 行 `VariadicParam = "..." , Ident , ":" , TypeExpr`。`fn f(...xs: i64) -> i64 { return 0 }` 声明零诊断；`f(1, 2)` 报 `E0346`“签名要求 0 个实参”——变参形参在签名中被丢弃，既没有实现，也没有按特性门禁报 `E0109`
- **复现**：`cd compiler && node src/jenny.ts check ../docs/tests/2026-12-11_metaprog_review_probes/p25_homog_variadic.jn`
- **修法 / 关闭条件**：先定口径——现行不开放时在声明处报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（并在 `R14` 第 200 行注明门禁）；开放时实现同构变参的签名、调用与形参体内类型。须与 `P-29b v1.2` §3.2 “`...xs: T`（包名）与 `...xs: i64`（具体类型）按名字解析区分”的规则衔接。补正反例后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；编译器自 `df7d0c6eb` 起无改动，复跑结果一致）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：同构值层变参 `fn f(...xs: i64)` 现行不开放，先在声明处补 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 门禁并在 `R14` 注明门禁，与 `P-29b v1.2` 区分规则衔接；待排期落地）

### D458

> **`std` 内 `vis = "pkg"` 子模块可被外部包直接导入，未报 `E0504_UNEXPORTED_MODULE`**

- **来源**：`T-20261211-s0-slice-ops` 独立验收（[报告](../tests/2026-12-11_s0_slice_ops_acceptance.md)）；探针 [`x_d458_std_pkg_vis/probe.jn`](../tests/2026-12-11_s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn)；2026-12-11 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/module/package.ts`（`checkModuleGraph` 的 `E0504` 两级可见性判定）
- **运行违例**：否（只放宽了导入可见性，不产生运行期越界；但 `R-Std-5` 要求的“严禁暴露内部物理拆分子路径”对外失效，用户代码可绑定到 `std` 内部拆分路径）
- **现象**：`library/std/Tapestry.toml` 把 `std.slice.ops` 登记为 `vis = "pkg"`，按 `R05`“模块级可见性缺省规则”外部包直接导入未导出子模块应报 `E0504_UNEXPORTED_MODULE`。实测有清单包 `probe` 与无清单单文件写 `import std.slice.ops.{first}` 均零诊断。`package.ts` 跨包判定循环里对 `e.stdTag !== null` 的边直接 `continue`，`std` 导入整体不进可见性判定
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn`（期望 `E0504`，实得零诊断）
- **修法 / 关闭条件**：`std` 边也按目标模块 `vis` 与 `std` 门面 `pub import` 判定 `E0504`（`std` 包自身内部互见不受影响）；补 `std` `pkg` 子模块被外部导入的反例与经门面导入的正例。修后 `std` 子模块的验收留出探针需改经门面或包内路径导入
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；验收对象提交 `d9515abb` 实测）
  - 仍开放（2026-12-11 `claude-acceptance` 于 `T-20261211-s0-slice-mod` 验收复现：`std.slice` 门面已落地，外部有清单包与无清单单文件直接导入 `std.slice.ops` / `search` / `sort` 三个 `pkg` 子模块仍零诊断；反例探针 `neg/N11`～`N13`、`pkg_e0504_{ops,search,sort}` 见[报告](../tests/2026-12-11_s0_slice_mod_acceptance.md)，修后可直接转回归锁）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：`module/package.ts` 补齐 `visMap` 短键匹配（`relDirDotted` 仅限 `mod`/`pkg` 门面文件）、`effectiveMemberVis` 整模块 `pub import` 子模块名登记，统一 `checkImportEdgeVisibility` 打通有/无清单路径对 `std` 跨包 `pkg` 子模块的 `E0504` 门禁（保留 `std` 内部互见、`import std.slice`、`import std.{io}` 与 `import std.io.{nope}` 仅报 `E0347`）；新增 `E0504-N4..N10`/`P4..P6` 与 `flow_summary_tests.ts` `T64`，撤回变异 `M1` 被击杀（提交 `f957055c` / `8ba890e6`）
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### D459

> **`std_test` 规模探针遇不终止目标时逐点耗尽步数预算，无组内早停、无墙钟上限**

- **来源**：`T-20261211-s0-slice-sort` 独立验收的变异脚本 `docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/run_mutations.py`（验收分支 `orch/T-20261211-s0-slice-sort-acc`）在 M3 上卡死，2026-12-11 `claude-code` 应用户要求排查；经 `ledger_seq.ts alloc D 1` 领号
- **归属**：`tools/std_test/runner.ts`（Step 3b 专用 `@N=` 规模探针，第 408 行起的逐点循环）
- **运行违例**：否（超时点记 `timeout`、所在组 `aborted_timeout`，C5 判“无法验证、拒绝放行”，结论正确；问题只在耗时）
- **现象**：规模探针对每个规模点都重新 `load()` 并以 `opts.scaleBudget` 跑到 `StepLimit`，同组较小 N 已经超时也照跑更大 N，进程也没有墙钟上限。目标一旦不终止（如变异 M3 删掉 `sort_by` 循环置换收尾的 `order[cur] = cur`，稳定排序在 `cur == start` 上自旋），每个受影响的规模点都会跑满整份预算。蓝图与留出用例走 `DEFAULT_FUNC_BUDGET = 1_000_000`，超时很快，不受此影响
- **实测**（验收工作区 `orch-T-20261211-s0-slice-sort-acc` 的临时副本，仅施加 M3 变异）：
  - M3 变异只跑留出 `holdout_slice_sort_a.jni`：15～17 s（4 条 `timeout`）；未变异基线 9.5～9.8 s，折合约 1.5 s/百万步（含超时后重建 `Loaded` 的开销；留出未开 profile，规模探针开 profile 只会更慢）
  - M3 变异只跑规模探针 `scale_slice_sort.jni`（40 点、10 组），默认预算 `--scale-budget 20000000`：500 s 内未结束（被 `timeout 500` 杀掉）
  - 验收脚本实际用 `--scale-budget 200000000`：单个 `std_test` 进程 100% CPU 空转 47 分钟仍未结束，脚本自身的 `timeout=3000` 又不捕获 `TimeoutExpired`，最终由人工终止（脚本已改为 300 s 超时记 `timeout`，见该探针目录）
- **复现**：在导出副本把 `library/std/slice/sort.jn` 中 `sort_by` 末尾 `    order[cur] = cur\n`（循环置换 `while` 之后那句）删去，执行 `node tools/std_test.ts library/std/slice/sort --stage accepting --no-c99 --scale-probe docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/scale_slice_sort.jni`（规模探针文件在 `T-20261211-s0-slice-sort` 合入后可用）
- **修法 / 关闭条件**：① Step 3b 同组某点 `timeout` 后，该组更大 N 的点不再执行，直接记 `timeout`（标注“组内早停”），组判定不变；② 可选：加单点或整进程墙钟上限（如 `--time-limit`），超限记 `timeout`；③ `tools/tests` 补一条“不终止目标 + 多点规模探针”回归用例，锁定总耗时与判定。关闭条件：不终止目标在默认预算下的规模探针耗时与“每组一个超时点”同量级，判定与现状一致
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-code` 登记；实测基于 `orch/T-20261211-s0-slice-sort` @ `3e036d18f` 的 `tools/std_test`，与 `develop` @ `b1739069e` 同）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`）**：`tools/std_test/runner.ts` Step 3b 改为按 `(group, n 升序)` 执行，同组较小 N 超时后更大 N 直接组内早停记 `timeout`，并新增 `--scale-time-limit <sec>`（默认 300s）墙钟上限；同步在 `tools/tests/std_test_test.ts` 新增 `9d` 回归锁（并顺手补 `9e` 逐用例步数预算隔离与 `9f` `--holdout` 静态检查）

### D460

> **同模块前向直接调用回退签名契约，误报 `E0203`（定义顺序依赖）**

- **来源**：`T-20261211-s0-slice-sort` 独立验收（[报告](../tests/2026-12-11_s0_slice_sort_acceptance.md)）：编码器 `primary-claude-sonnet-high` 首稿在 `sort_by` 里调用定义在其后的 `apply_permutation(s, order.as_mut_slice())`，`check` 报 `E0203`，第 2 轮把置换内联后通过；探针 [`x_d460_forward_ref_e0203/probe.jn`](../tests/2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn)；2026-12-11 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/verify/ownership/origin.ts`（调用点 `ctx.ledger.impls.get(calleeKey)` 未命中即走 `FlowContract`，注释明写“无 FlowImpl 的调用（前向引用 / …）”）、`compiler/src/verify/ownership/flow.ts`（函数检查完才 `ctx.ledger.impls.set`，按源码顺序登记，没有调用图拓扑序或强连通分量不动点）
- **运行违例**：否（只多拒，不漏报）
- **现象**：`R09 §4.1` 调用点摘要选用规则写明“直接调用具名函数 → 目标的 `FlowImpl`”，`FlowImpl` 在调用图强连通分量上求最小不动点；“已接受后果”只列了 `dyn` / 函数值 / 类型形参约束调用三类保守误拒，没有“前向引用”。实测：`fn caller(s: mut []str) { var order: Vec<isize> = Vec.new(); perm(s, order.as_mut_slice()) }` 后接 `fn perm(s: mut []str, order: mut []isize) { s.swap(0, 1) }`，`check` 报 `E0203_VIEW_STRUCT_ESCAPE`“写入 mut 去向 s 的视图含非法令牌 local:order@1；…此处使用签名契约”；把 `perm` 挪到 `caller` 之前即零诊断。泛型版本（`fn perm<T>(s: mut []T, order: mut []isize)`）同样复现；被调方形参不含视图（如 `mut []i64`）时契约边在实例化后被丢弃，不复现。合并基线 `b1739069` 的 `compiler/src` 与本单一致，属既有缺陷
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn`（期望零诊断；实得第 8、17 行两处 `E0203`，第 31 行同形但被调方在前的调用零诊断）
- **修法 / 关闭条件**：所有权检查前先按模块内调用图拓扑序（强连通分量内迭代到不动点）推导 `FlowImpl`，或对前向引用先推导被调方摘要，保证直接调用结果与定义顺序无关；补“前向引用 + 局部 `mut` 视图实参”正例语料（泛型与非泛型各一）。另：误报诊断的修复建议（“改用拥有值 / 在调用点先取视图”）对本场景无效，修复时一并核对诊断文案
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；验收对象提交 `3e036d18` 实测）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：`verify/ownership/flow.ts` 按 `R09 §4.1` 实现模块内调用图 + Tarjan SCC 逆拓扑序 + 四字段（`ret`/`dests`/`reborrowRet`/`reborrowDests`）单调最小不动点推导与完整干跑回滚（触顶回退保守 `FlowContract`），并细化 `E0203` 签名契约回退路径 `fixRecipe`；新增 `E0203-P18`/`N86`/`N87` 与 `flow_summary_tests.ts` `T65`/`T66`（含 D236 覆盖转移与 SCC 上限回退），撤回变异 `M2` 被击杀（提交 `f957055c`）
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### D461

> **`preflight` 第 2 项把交接单里任意 `Dxxx` 都当作本单须更新的台账，`frozen` std 单无法闭环**

- **来源**：`T-20261211-s0-slice-mod` 决策单 Q1（编码器 `primary-claude-sonnet-high-pfretry1` 以 `SPEC_FRICTION` 上报后停单 `BLOCKED_HUMAN`）；2026-12-11 `claude-code` 应用户要求排查；经 `ledger_seq.ts alloc D 2` 领号
- **归属**：`tools/preflight.ts` 第 2 项“三件套闭环”的台账点名（约第 845–853 行：截取交接单“完成情况汇总 / 验收结论 / 复核结论”之前的全部文本，`/\bD\d+\b/g` 收集编号）
- **运行违例**：否（流程停单，不影响产物正确性）
- **现象**：交接单只在“分支和起点”（“建议在 `B-20261211-std-bugfix-1` 关闭 `D429` 之后执行”）和验收要点（“若 `D429` 已合入，额外验证……”）里提到 `D429`，本单并不处理它，`D429` 也早已验收关闭。预检仍要求 `docs/ledger/` 有改动或任务日志写“无需更新台账”。`std_factory` + `blueprint_mode: "frozen"` 的编码器执行边界只允许写 `library/std/slice/mod.jn`，看不到也改不了台账与任务日志，预检自修重试注定在同一项失败；编排器随后套用 frozen 单的通用决策模板（A 修订冻结蓝图 / B 重试 / C 终止），选项与实际问题不对应
- **复现**：`orch/T-20261211-s0-slice-mod` @ `92b6b96c`（实现提交，任务日志尚无上报原文）上执行 `node tools/preflight.ts --task T-20261211-s0-slice-mod --base develop --skip-impact --skip-census`，第 2 项 FAIL“交接单点名了台账编号（D429）……”
- **修法 / 关闭条件**：台账点名只认显式字段（如交接单头部 `- **处理的台账：**` 一行，或带“关闭 / 修复 / 推进”动词的条目），依赖说明与验收附加条件不计；或由编排器在 `std_factory` 单开工时把交接单点名、但已关闭的编号自动写入任务日志豁免；同步更新交接单模板。补 `tools/tests` 用例：依赖提及不触发、显式点名仍触发
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-code` 登记；本单以任务日志补“## 台账闭环”声明临时解套，提交 `7ae280fc`）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`）**：`tools/preflight.ts` 新增 `extractNamedLedgerIds`，支持头部显式 `- **处理的台账：**` 字段优先，否则按动作语境逐子句提取并排除前置依赖、不在本单范围与验收条件提及；在 `tools/tests/preflight_hooks_tickets_test.ts` 补齐单测与端到端回归锁

### D462

> **`preflight` 第 2 项“无需更新台账”豁免是全文字面匹配，引述也会误放行**

- **来源**：同 `D461` 排查（`T-20261211-s0-slice-mod` 决策单 Q1）；2026-12-11 `claude-code` 实测；经 `ledger_seq.ts alloc D 2` 领号
- **归属**：`tools/preflight.ts` 第 2 项 `exempt` 判定（约第 850 行：`/无需更新\s*(R15\s*)?台账/.test(logText)`）
- **运行违例**：否（门禁误放行：未经声明的台账闭环被当作已闭环）
- **现象**：编排器把编码器 `REPORT_ISSUE` 原文追加进任务日志（提交 `945bdf08`），原文含“如果确实不影响，就在任务日志中写明「无需更新台账」及理由”。之后在 `cae0ce20` 上重跑预检，第 2 项 PASS、结果“全部通过”，而此时任务日志并没有任何真实豁免声明
- **复现**：`orch/T-20261211-s0-slice-mod` @ `cae0ce20` 上执行同 `D461` 的预检命令，第 2 项 PASS
- **修法 / 关闭条件**：豁免只认结构化声明（如任务日志 `## 台账闭环` 节下以 `- 无需更新台账：` 开头、带理由的行），不扫编码器上报、引用块与其他节；补“引述不放行 / 结构化声明放行”两条用例。宜与 `D461` 同批修
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-code` 登记）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`）**：`tools/preflight.ts` 新增 `hasStructuredLedgerExemption`，忽略代码围栏、引用块、`REPORT_ISSUE` 章节与句中引述，仅认可结构化声明行；在 `tools/tests/preflight_hooks_tickets_test.ts` 补齐正反回归锁

### D463

> **`jrt`：函数值与已导入 `std` 模块内同名函数冲突时报“未定义的名字”**

- **来源**：`T-20261211-s0-slice-mod` 独立验收（[报告](../tests/2026-12-11_s0_slice_mod_acceptance.md)）：留出探针里的比较器助手 `cmp_desc` 经 `is_sorted_by(cmp_desc)` 传入时 `jrt` 报 `unrunnable`，C99 通过；最小复现 [`x_d463_jrt_fn_value_name_collision/probe.jn`](../tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d463_jrt_fn_value_name_collision/probe.jn)；2026-12-11 经 `ledger_seq.ts alloc D 2` 领号
- **归属**：`compiler/src/backend/js/`（`jrt` 代码生成对函数值标识符的名字解析）
- **运行违例**：否（`jrt` 失败关闭报 `unrunnable`，不产出错误值；但与 C99 分叉，作为抽象机预言机时该程序无法判定）
- **现象**：`import std.slice`（或 `import std.slice.sort.{is_sorted}`）后，本地 `fn heapsort_range(a: i64, b: i64) -> Ordering` 作为函数值传给 `apply(f: fn(i64, i64) -> Ordering)`，`check` 零诊断，`jrt` 报“未定义的名字 heapsort_range”，C99 返回正确值 1。冲突名包括被加载的 `std` 模块树中任一函数：私有函数（`sort.jn` 的 `heapsort_range`）和蓝图测试块助手（`sort.jni` 的 `cmp_desc`、`abs_i64`）；只导入 `std.slice.sort` 时，`ops.jni` 测试助手 `same_mod10`、`mod.jni` 测试助手 `cmp_desc_i64` 不冲突，改为 `import std.slice`（门面加载 `ops` / `search` / `sort` 全部子模块）后这两个名字也冲突。同名函数直接调用 `heapsort_range(1, 2)` 正常。未测用户包之间是否同样冲突
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d463_jrt_fn_value_name_collision/probe.jn --fn main`（期望 pass；实得 unrunnable），`--backend=c99` 输出 1；merge-base 基线副本同样复现
- **修法 / 关闭条件**：`jrt` 按声明身份键（模块键 + 名字）解析函数值，本模块声明优先、被导入模块的非导出函数与测试块助手不进入调用方名字空间；补“函数值与被导入模块私有函数 / 测试助手同名”双后端正例语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；验收对象提交 `8b144245` 实测，`compiler/src` 与基线一致）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：`backend/js/gen.ts` 将 `gpPlain` `IdentExpr` 函数值查询改为按 `unameOfKey(e.declKey)` 定位（同步以 `FnInfo.key` 统一 `this.contracts` 查表并移除 `:6372`/`:6586` 在 `declKey` 非空时的裸名回退）；新增双后端回归 `std_bugfix_2_tests.ts` 用例 1–2（覆盖 `std.slice` 私有函数、`.jni` 测试助手与用户跨模块同名/泛型函数值），撤回变异 `M4` 被击杀（提交 `f957055c`）
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### D464

> **Trait 方法的 `requires` / `ensures` 不作用于实现方法（两后端均不检查）**

- **来源**：`T-20261211-s0-slice-mod` 独立验收（[报告](../tests/2026-12-11_s0_slice_mod_acceptance.md)）：经门面点调用触发 `rotate_left(6)` 等违例时，故障位置总是 `ops.jni` 的自由函数 `requires`，从未落在 `mod.jni` Trait 声明的 `requires`；最小复现 [`x_d464_trait_contract_not_woven/probe.jn`](../tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d464_trait_contract_not_woven/probe.jn)；2026-12-11 经 `ledger_seq.ts alloc D 2` 领号
- **归属**：前端契约收集（实现方法未并入所实现 Trait 方法的 `requires` / `ensures`）与 `backend/js`、`backend/c99` 的契约织入
- **运行违例**：否（不产生内存不安全；但 Trait 契约声明的前置 / 后置条件在运行期完全不检查，违例静默通过）
- **现象**：`R03 §1.4` 写明“实现方法的 `requires` … 默认直接继承 `Trait` 的 `requires`”“编译器自动将 `Trait` 的 `ensures` 断言织入具体方法返回路径与契约测试中”。实测 `trait Pick { fn pick(self, i: isize) -> isize requires i >= 0 ensures result >= 0 }` + `impl Pick for Holder { pub fn pick(self, i: isize) -> isize { return self.n + i } }`：`h.pick(-1)`（违反 `requires`）返回 2、`Holder { n: -10 }.pick(1)`（违反 `ensures`）返回 -9、泛型 `fn generic_case<T: Pick>(x: T)` 内 `x.pick(-1)` 返回 2，`jrt` 与 C99 全部 pass；Trait 与 impl 写在 `.jni`（impl 无体桩）+ `.jn` 配对时同样不检查。对 `std.slice` 门面无实际影响：38 个转发目标自带相同 `requires`，违例在 `ops.jni` 处报 `CONTRACT_VIOLATION`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d464_trait_contract_not_woven/probe.jn --fn req_case`（及 `ens_case`、`gen_req_case`；各加 `--backend=c99`），期望 `CONTRACT_VIOLATION`，实得 2 / -9 / 2；merge-base 基线副本同样复现
- **修法 / 关闭条件**：实现方法无自有 `requires` 时继承 Trait 方法的 `requires`（有自有 `requires` 时按 `E0507` 口径取实现方的较弱前置），并把 Trait 的 `ensures` 与实现方自有 `ensures` 合取后织入返回路径；两后端对直接点调用、泛型约束调用（与 `dyn` 调用）一致检查；补正反例语料。若规范本意是 Trait 契约只作静态核验、不在运行期织入，则需先请用户裁定并改 `R03 §1.4` 措辞
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-11 `claude-acceptance` 登记；验收对象提交 `8b144245` 实测，`compiler/src` 与基线一致）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：在中立层 `sema/type_subst.ts` 新增唯一入口 `resolveEffectiveFnContracts` / `rebindTraitContractExpr` / `mergeTraitDeclContracts`（处理位置对齐形参改名、词法遮蔽、`Self`/类型形参代换、剥离抽象 `Self` 过期 `ext: "package"`、`requires` 继承不叠加更强前置与 `ensures` 恒合取），接入 `backend/js/gen.ts`、`backend/lower/mono.ts`（含 `crossModCalledFnKeys` 保障跨 TU 契约私有助手链接）、`backend/c99/{context,emit_stmt}.ts`（`fnState.contracts` 保障 `old(...)` 身份一致）与连带小修 `decl_rules.ts` `E0507`/`E0508` 改名比较；新增 `std_bugfix_2_tests.ts` 用例 3–8 及 `E0507-P8`/`N2`、`E0508-N2`，撤回变异 `M5` 被击杀（提交 `f957055c`）
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### D465

> **空块盖章 `impl Trait for Type {}` 的 Trait 契约织入口径待裁定，且 C99 虚表构建在空块 `impl` 下未查固有方法**

- **来源**：`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` 第 0 步核对补充（`claude-acceptance`，2026-12-11，见交接单确认项 1）；2026-12-11 `agy-code` 经 `node tools/ledger_seq.ts alloc D 1` 原子领号登记
- **归属**：`compiler/src/backend/lower/mono.ts`（`recordVTable` 约第 1326 行虚表方法槽查找未在空块 `impl Trait for Type {}` 下回查固有方法）+ `compiler/src/sema/type_subst.ts` / `compiler/src/backend/{js/gen,c99/emit_stmt}.ts`（空块盖章 `impl` 契约织入）
- **运行违例**：否（空块盖章 `impl` 的 Trait 契约尚未织入固有方法；C99 在 `dyn Trait` 擦除空块盖章类型时可能因虚表槽缺失固有方法而构建失败）
- **现象**：按 `R03 §1.4` 第 2、3 条，Trait 的 `requires` / `ensures` 应作用于实现方法；当类型通过空块盖章 `impl Trait for Type {}` 复用已有固有方法实现 Trait 时：① 若把 Trait 契约直接织入固有方法，直接通过固有方法路径调用是否也应触发 Trait 契约，现行规范尚未明文裁定（反之经泛型/虚表包装转发则需为盖章生成独立转发体）；② C99 侧 `lower/mono.ts:recordVTable` 查找虚表槽时仅查 `traitImpls` 成员与 Trait 默认方法，尚未在空块盖章下回查 `inherentMethods`
- **复现**：构造带 `requires`/`ensures` 的 `trait T { fn f(self, x: isize) -> isize requires x > 0 }`、结构体固有方法 `impl S { pub fn f(self, x: isize) -> isize { return x } }` 及空块盖章 `impl T for S {}`，分别经固有调用、泛型约束与 `dyn T` 在 `jrt` / C99 运行
- **修法 / 关闭条件**：先请用户裁定空块盖章 `impl Trait for Type {}` 的契约作用域（直接调固有方法是否受 Trait 契约约束，还是仅经 Trait 视图/泛型/dyn 路径检查）；拍板后统一补齐 `mono.ts:recordVTable` 空块固有方法解析与双后端契约织入并加回归锁后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，待裁定，2026-12-11 `agy-code` 依 `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` 第 0 步核对补充 #1 经发号器领号登记）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A**：空块盖章 `impl Trait for Type {}` 的 Trait 契约仅在经该 Trait 视角调用〔泛型约束 / `dyn Trait` / 限定调用〕时经薄转发检查，不污染直接固有方法调用；待排期同批补齐 C99 `mono.ts:recordVTable` 回查固有方法与双后端契约转发）

### D466

> **同一行两条语句之间不写 `;` 也被接受（规范正文与 EBNF 矛盾，编译器随 EBNF）**

- **来源**：`T-20261211-p41-and-fv-mvp-review`（`P-41` / FV MVP 联合独立评审）。在导出副本中把 `decreases` 加入词法续行集 `LINE_START_CONTINUE` 做变异时，行首 `decreases = …` 被并到上一行后仍零诊断，追查到本问题；最小复现 [`x17_same_line_two_stmts_no_semi.jn`](../tests/2026-12-11_p41_fv_mvp_review_probes/x17_same_line_two_stmts_no_semi.jn)；2026-12-12 经 `ledger_seq.ts alloc D 1` 领号
- **归属**：规范（`R14 §1.4` 正文与附录 A `Block` 产生式）+ `compiler/src/frontend/rd_parser.ts` `parseBlock`
- **运行违例**：否（不产生内存不安全；影响的是“漏写分号 / 换行被续行吞掉”时能否在解析期报错）
- **现象**：
  - `R14 §1.4` 正文：“语句以换行符 `\n` 自然终结；同一行书写多条语句时才使用 `;` 分隔”。
  - `R14` 附录 A：`Block = "{" , { Stmt } , [ Expr ] , "}"`，整个 EBNF 不含 `;` 记号，语句之间没有分隔要求。
  - `rd_parser.ts` `parseBlock` 每条语句前只 `skipSemis()`，不要求语句之间存在分号（显式或 ASI 注入）。
  - 实测 `x17`：函数体内同一行写 `val x: i64 = 2 decreases = decreases + x`（`decreases` 为前一行声明的 `var`），`check` 零诊断。
  - 影响：漏写分号或误加续行触发词时，相邻语句会被静默拼接而不是报 `E0105`。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-11_p41_fv_mvp_review_probes/x17_same_line_two_stmts_no_semi.jn`，现行零诊断；按 `R14 §1.4` 正文应报 `E0105`
- **修法 / 关闭条件**：先请用户裁定口径。
  - **A（严格）**：语句之间须有分隔（显式 `;` 或 ASI 注入的换行分号），附录 A 补分隔记号，`parseBlock` 对同一行无分隔的相邻语句报 `E0105`；补正反例语料，并对全语料、`library/` 与规范示例跑一次回归，确认无现存写法依赖宽松行为。
  - **B（放宽）**：保留现行解析行为，把 `R14 §1.4` 正文改为与 EBNF 一致。
  - 两案都须同批改规范、生成物与语料（铁律 3）。
- **状态轨迹**：
  - 待裁定（🟡 Minor，2026-12-12 `claude-acceptance` 登记；`develop` @ `f1aef1080` 实测）
  - 开放（已裁定选 A，2026-12-12 用户拍板选 **A 严格报错 `E0105`**，待并入车道 B 语法切片同批修改 `R14` 附录 A EBNF、`rd_parser.ts` `parseBlock` 与语料）
  - 已修，待独立验收（2026-12-13 `agy-code`，`T-20261212-fvm-1-frontend-attrs-guards-d466`，依用户决策 Q1 选 **B**：块结尾 `}` 语句自终结免 `;`，非块语句同行无 `;` 严报 `E0105`；同步更新 `R14 §1.4` / 附录 A `Block`、`rd_parser.ts#parseBlock`，修复 17 个历史同行漏 `;` 的 `E0345` 语料并补正反例 `E0105-N40` / `E0105-P6`）
  - → **已验收（根本，报告 2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md）**

### D467

> **`decl_check` 按裸名把局部闭包绑定 `take` / `swap` / `replace` 当作 `std.mem` 原语，误报类型错误**

- **来源**：`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` 独立验收（`claude-acceptance`，2026-12-12，[报告](../tests/2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md)，探针 `d453/d467_local_take_noimport.jn`、`d467_local_take_with_import.jn`、`d467_local_swap_noimport.jn`、`d467_local_replace_noimport.jn`，对照 `d467_ctrl_renamed.jn`）；经 `node tools/ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/verify/decl_check/call_sig.ts`（`memCallKind`：`IdentExpr` 名为 `swap` / `replace` / `take` 时只查 `dc.in.idx.fns`，查不到即按原语处理，未先排除局部绑定 / 形参 / 闭包值）
- **运行违例**：否（保守误拒）
- **现象**：`fn ok() -> i64 { val take = fn(d: i64) -> i64 { return d + 1 }; return take(2) }` 报 `E0348_TYPE_NOT_PROVABLE`；同形 `swap` 报 `E0345` + `E0346`（“签名要求 2 个”），`replace` 报 `E0346`；把绑定改名为 `tk` 零诊断；有无 `import std.mem` 结论相同。基线 `f2290d27` 同样复现（另叠报所有权层 `E0106`，该层由本单 `D453` 改按 `declKey` 后已消失）
- **修法 / 关闭条件**：`memCallKind` 与所有权层同口径：带 `declKey` 的被调只认 `std.mem` 的三个声明键；无 `declKey` 时先查局部绑定，命中即非原语；补“局部闭包同名 / 改名”成对同构语料
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-12 `claude-acceptance` 登记；基线既有，与 `D453` 所有权层根因独立，不阻塞本单）

### D468

> **普通泛型 `@spin if T is ArenaStorable` / `Send` / `Sync` 分支内 `decl_check` 尚未下推约束精化，调用受约束泛型仍保守报 `E0515`**

- **来源**：`T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #4，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 3` 领号
- **归属**：`compiler/src/verify/decl_check/bounds.ts`、`compiler/src/verify/decl_check/check.ts`
- **运行违例**：否（保守误拒，不放过非法程序）
- **现象**：`S3-Spin-2` 在所有权层（`verify/borrow_cfg/build.ts` + `verify/ownership/*`）落地了 `T is TrivialCopy` / `T is SharedValue`（含 `NonView`）的德摩根分支精化；但 `decl_check` 尚未为 `@spin if T is ArenaStorable` / `Send` / `Sync` 维护分支内临时 `typeParamBounds` 精化栈，因此在分支内直接调用 `<U: ArenaStorable>` / `<U: Send>` / `<U: Sync>` 或使用 `arena T` 仍按外层未约束 `T` 保守报 `E0515`。
- **复现**：`fn need_send<U: Send>(x: U) -> i64 { return 1 }; fn f<T>(x: T) -> i64 { @spin if T is Send { return need_send(x) } else { return 0 } }` 报 `E0515_TRAIT_BOUND_UNSATISFIED`
- **修法 / 关闭条件**：在 `decl_check` 中复用 `sema/predicates.ts#extractSpinPredRefinements` 扩展支持 `ArenaStorable` / `Send` / `Sync` / `NonView` 精化，进入 `SpinExpr(form === "if")` 两臂时压栈合并至 `dc.state.ctx.typeParamBounds` 并在离臂 `finally` 弹栈（含 `walkTypes` 对分支内 `arena T` 的检查同步感知），补齐正反例与析取不误精化用例
- **状态轨迹**：
  - 开放（⚪ 能力缺口，2026-12-13 `agy-code` 按 `S3-Spin-2` 第 0 步核对补充 #4 经发号器领号登记；不改变 `R03 §4.1` 规范承诺）

### D469

> **`core/safe_scope.ts` `isForbiddenExprStmt` 未包含 `SpinExpr`，语句级 `@safe("...") @spin if` 与 `@safe("...") if` 行为不对称**

- **来源**：`T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #8，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 3` 领号
- **归属**：`compiler/src/core/safe_scope.ts`（`walkAstForStmtSafe` L108–L111 `isForbiddenExprStmt`）
- **运行违例**：否（语句级 `@safe` 覆盖面偏宽于 `IfExpr` / `MatchExpr`）
- **现象**：`core/safe_scope.ts:108-111` 仅对 `IfExpr` 与 `MatchExpr` 禁止作为语句级 `@safe("...")` 目标（使其退回分支内逐句标注），未列出 `SpinExpr`。随着 `S3-Spin-2` 放开普通泛型 `@spin if` 保留至验证阶段，语句级 `@safe("...") @spin if T is <Pred> { ... }` 会为整条 `SpinExpr` 建立语句级 `@safe` 作用域，与 `@safe("...") if ...` 语义不对称。
- **复现**：在泛型函数内写 `@safe("reason") @spin if T is TrivialCopy { ... } else { ... }`，对比同形 `@safe("reason") if cond { ... } else { ... }` 在 `collectSafeScopes` 中的作用域集合差异
- **修法 / 关闭条件**：明确语句级 `@safe` 是否同样禁止直接附着于 `SpinExpr(form === "if")`（与 `IfExpr` / `MatchExpr` 对齐），并在 `core/safe_scope.ts` 与 `R16` / 单测中同步落地
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `agy-code` 按 `S3-Spin-2` 第 0 步核对补充 #8 经发号器领号登记；本单不改动 `core/safe_scope.ts` 原语义）

### D470

> **`jrt.ts` `nameStorage` 未覆盖 `handle(own)<...>` / `borrow<...>` / `borrow(mut)<...>`，按名构建字典时回落为 `"trivial"`**

- **来源**：`T-20261212-s3-spin-2-generic-pred-mask`（`S3-Spin-2` 第 0 步核对补充 #11，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 3` 领号
- **归属**：`compiler/runtime/jrt.ts`（`nameStorage` L5898）
- **运行违例**：否（`pred_mask` 由 `typeQuery.predMask` 经 `sema/predicates.ts#computePredMask` 计算不受影响；仅 `TypeDict.trivialCopy` / `TypeDict.needsDrop` 字段在按名构造时偏松）
- **现象**：`jrt.ts:5898` `nameStorage` 仅按前缀识别 `Vec<` / `SlotBuf<` / `InlineBuf<` / `heap ` / `AnyError` 为 `"unique"`，未覆盖 `handle(own)<` / `borrow<` / `borrow(mut)<` / `BumpArena`，导致这些类型的运行期 `TypeDict` 在初始构造时 `trivialCopy=true, needsDrop=false`（尽管 `pred_mask` 槽 10 经 `typeQuery.predMask` 准确给出 `UniqueMove | NeedsDrop`）。
- **复现**：`rt.dictOfInst("handle(own)", [rt.dictOfType("i64", ...)], ...)` 生成的 `TypeDict` 中 `predMask` 含 `UniqueMove | NeedsDrop`，但 `trivialCopy === true`、`needsDrop === false`
- **修法 / 关闭条件**：在 `jrt.ts#nameStorage` 显式将 `handle(own)<` / `borrow<` / `borrow(mut)<` / `BumpArena` 归为 `"unique"`，或直接从 `withTy` 算得的 `pred_mask` 同步回写 `trivialCopy` / `needsDrop`（单一真值源），并补 `jrt` 单测
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `agy-code` 按 `S3-Spin-2` 第 0 步核对补充 #11 经发号器领号登记；基线既有，与 `S3-Spin-2` `pred_mask` 根因独立）

### D471

> **条件位内圆括号不复位构造表达式抑制：加括号的构造表达式仍报 `E0105`**

- **来源**：`T-20261212-fvm-1-frontend-attrs-guards-d466` 独立验收（`claude-acceptance`，2026-12-13，[报告](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)，探针 [`i01_d471_paren_construct_in_cond.jn`](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/i01_d471_paren_construct_in_cond.jn)）
- **归属**：`compiler/src/frontend/rd_parser.ts`（`parseCondExpr` 置 `suppressStructInit = true` 后，括号分组 `( … )` 内未复位，`syntax/expr_core/index.ts` 的构造表达式入口因此一律让位给块起始）
- **运行违例**：否（保守误拒）
- **现象**：`while (B { v: n - i }).v > 0 { i = i + 1 }` 与 `if (B { v: 1 }).v > 0 { … }` 报 `E0105`“期望 `)`，得到 `{`”并级联；`R14 §1.4.1` 第 2 条、`R01 §2.3` 明文“确需在条件位书写构造表达式时须外加圆括号”，按规范应零诊断。本单新增的 `invariant` / `decreases` 规约位沿用同一 `parseCondExpr`，同样受影响。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/i01_d471_paren_construct_in_cond.jn`；merge-base `54cb428a` 基线前两处同样报错。
- **修法 / 关闭条件**：进入圆括号分组（及实参列表、索引等显式定界的子表达式）时保存并复位 `suppressStructInit = false`，出组恢复；补条件位 / 规约位加括号构造表达式的正例语料与“未加括号仍按块起始”的反例。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `claude-acceptance` 登记；基线既有，与本单 `D466` / 循环子句根因独立，不阻塞本单）

### D472

> **C99 `Vec<T>` 辅助函数族前缀按 C 类型名生成，`Vec<gc Node>` 与 `Vec<heap i64>` 同存时 `__jn_vec_void__*` 重复定义**

- **来源**：`T-20261212-s3-spin-2-generic-pred-mask` 独立验收留出探针（[报告](../tests/2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md) H-RT 组 `r6` / `r7`，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/backend/c99/emit_builtin.ts`（`ensureVecHelperPrefix`）
- **运行违例**：否（C 编译期报 `redefinition of '__jn_vec_void__with_cap'` 等，整程序构建失败，失败关闭）
- **现象**：`ensureVecHelperPrefix` 以 `elemDesc.key` 作缓存键、以 `__jn_vec_${sanitizeCIdent(elemDesc.cTypeName)}` 作函数族前缀；`gc Node` 与 `heap i64` 的布局键不同但 `cTypeName` 都是 `void*`，两次生成同一前缀 `__jn_vec_void`，`jn_common.c` 出现 9 组重复定义。
- **复现**：同一文件内 `pub fn s2() -> i64 { var out: Vec<gc Node> = Vec.new() … }` 与 `pub fn s4() -> i64 { var out: Vec<heap i64> = Vec.new() … }`，`jenny run --backend=c99 --all` 报 `redefinition`；merge-base `54cb428a` 基线同样复现（与是否使用 `@spin if` 无关）。
- **修法 / 关闭条件**：函数族前缀改由布局键（或类型指纹）派生、保证与缓存键一一对应；补 C99 回归（`Vec<gc T>` + `Vec<heap U>` + `Vec<String>` 同程序）。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `claude-acceptance` 登记；基线既有，与 `S3-Spin-2` 根因独立，不阻塞本单）

### D473

> **`E0506` 未覆盖内建 trait 的实现：允许 IO 的包里 `impl Eq` 做 IO 零诊断**

- **来源**：`T-20261212-fvm-1-frontend-attrs-guards-d466` 复核 2 留出探针（[报告](../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md) `s05_builtin_trait_eq_impl_io_pkg/`，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/verify/decl_check`（实现方法效果集对 trait 定义包 `allow_effects` 的子集律检查）
- **运行违例**：否（效果纪律缺口；不产生内存不安全，但纯度相关推断会因此失真）
- **现象**：
  - `R03 §1.4`：实现方法的效果集必须是 trait 方法效果上界的子集，上界取 trait 定义包的 `allow_effects`，违例报 `E0506`。
  - 内建 trait（`Eq`、`Ord` 等）的定义包允许集为空；用户包 `Tapestry.toml` 设 `allow_effects = ["IO"]` 后，`impl Eq for V { fn eq(a: V, b: V) -> bool { io.println("eq"); a.x == b.x } }` 零诊断；把 `allow_effects` 改为空时只报 `E0204`，同样没有 `E0506`。
  - 连带影响：泛型 `fn f<T: Eq>(a: T, b: T)` 里 `invariant a == b` 不报 `E0801`。`spec_purity` 按规范把内建 trait 上界视为空集，这一判断本身合规，漏报的根因在 `E0506`。
- **复现**：`cd docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/s05_builtin_trait_eq_impl_io_pkg && node <repo>/compiler/src/jenny.ts check case.jn`，零诊断。基线不认识循环子句，对照时去掉含 `invariant` 的 `g`、改为 `pub fn r() -> bool { return V { x: 1 } == V { x: 1 } }`：merge-base `feb56355` 基线与待验 `3438d478` 都零诊断。
- **修法 / 关闭条件**：子集律检查对内建 trait 取空上界（与用户 trait 同一路径取定义包允许集），实现方法效果集非空即报 `E0506`；补 `E0506` 反例语料（内建 `Eq` / `Ord` / `Hash` 等各 1 条）与 `E0801` 泛型 `T: Eq` 的联动反例。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `claude-acceptance` 登记；基线既有，与本单根因独立，不阻塞本单，不计入 `soundness_defects`）

### D474

> **`jrt` 返回点 `ensures` 名字被函数体内层同名局部劫持**

- **来源**：`T-20261213-fvm-2-scalar-loop-smt-z3` 独立验收留出探针（[报告](../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md)，探针 `2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/jrt/s03rt.jn`、`jrt/s08rt.jn`，`claude-acceptance` 2026-12-13）；经 `node tools/ledger_seq.ts alloc D 1` 领号
- **归属**：`compiler/src/backend/js/gen.ts`（返回点 `ensures` 运行期断言，约第 2886–2893 行按当前词法环境求值契约表达式）；规范口径待裁定
- **运行违例**：否（不产生内存不安全；契约运行期检查漏报，且与形式化验证器语义口径相关）
- **现象**：
  - `R05`（`05_modules_blueprints_and_stdlib_surface.md` 第 20 行签名一致性条）要求 `.jni` / `.jn` 形参名一致“以便织入按名引用形参的 `requires` / `ensures` 契约”；同卷第 190 行 `E0317` 条写明“函数形参与函数体为两层作用域”，内层块遮蔽形参合法。契约表达式按此应引用**形参**。
  - `jrt` 在返回点内联生成 `ensures` 检查，契约里的名字按返回点所在作用域解析：`fn f(mut x: i64) requires x == 1 ensures x == 2 { x = 7; if true { val x: i64 = 2; return 0 } return 0 }`，调用后实参实为 `7`，`jrt` 却判 `ensures` 通过（`s08rt.jn`：`n_call：pass`）；只读形参同理（`s03rt.jn`：`ensures result == x`，内层 `val x = 2; return x`，形参 `x == 1`，仍判通过）。
  - merge-base `453b9ec0` 基线与待验 `ab3bc9cc` 实测一致，属基线既有，与 `FVM-2` 新增代码根因独立（`FVM-2` 验证器在同一口径上另有本单缺陷 A，已随本单返工按失败关闭处理，见报告）。C99 后端未实测。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/jrt/s08rt.jn --all`，`f` 与 `n_call` 均 `pass`。
- **修法 / 关闭条件**：先请用户裁定契约名字作用域（推荐：`requires` / `ensures` 中的非 `result` 名字一律解析到函数签名层形参绑定，不受函数体遮蔽影响）；拍板后在 `jrt` 与 C99 后端统一实现（返回点对形参另存稳定引用，或对遮蔽绑定改名），补 `s03rt` / `s08rt` 反例语料，并同步放宽 `src/fv` 中按本口径设置的失败关闭。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `claude-acceptance` 登记；基线既有，与本单根因独立，不计入本单 `soundness_defects`；规范口径待用户裁定）
  - → 本单范围已验收（报告 2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md），条目仍开放：`src/fv` 侧 `ensures` 已锚定签名层形参，返回点被遮蔽且被引用的形参按 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭（`vir_lower.ts` `emitReturnEnsures`），口径裁定后须同步放宽；`jrt` 侧未改
  - → **用户拍板（2026-12-14，按推荐）**：`requires` / `ensures` 中的非 `result` 名字**一律解析到函数签名层形参绑定**（不受函数体内层同名遮蔽影响，与 `R05` 一致）。待排期落地：`jrt` 与 C99 后端在返回点统一按签名层形参求值 `ensures`（另存稳定引用或对遮蔽绑定改名），补 `s03rt` / `s08rt` 回归锁，并同步放宽 `compiler/src/fv/vir_lower.ts` 中的遮蔽失败关闭。

### D475

> **直接常量求值对“负号 + 整数字面量”的类型最小值误报 `E0344` 溢出**

- **来源**：`T-20261213-s3-spin-3-const-fn-eval-g65` 独立验收留出探针（[报告](../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md)，探针 [`defect/l01_d475_neg_lit_direct_const.jn`](../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/l01_d475_neg_lit_direct_const.jn)）
- **归属**：`compiler/src/sema/const_eval.ts` `evalConstIntExpr` 的 `UnaryExpr` 分支（先以目标类型 `fitConstIntVal` 拟合操作数字面量 `128`，再取负）
- **运行违例**：否（保守误拒，失败关闭）
- **现象**：`const M: i8 = -128` 报 `E0344_NON_CONST_EXPR`“`128` 超出 `i8` 表示范围”，`const M3: i64 = -9_223_372_036_854_775_808` 同样误报；同一文件中运行期 `val e: i8 = -128` 零诊断。`R02 §1.1` 第 3 条：一元负号直接作用于整数字面量时先在任意精度整数域组合为负值再检查范围（`val x: i8 = -128`、`i64` 最小值均合法）
- **基线对照**：merge-base `a569bf44` 基线副本与待验 `1038bca6` 对两条顶层 `const` 报同样的 `E0344`，属基线既有。本单新增的 `ConstEval` 解释器（`evalExprRt` 的 `UnaryExpr` 分支）照搬了同一写法，`const fn` 实参与 `const { ... }` 内的同形写法改报 `E0355`，那部分已列入本单返工清单
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/l01_d475_neg_lit_direct_const.jn`
- **修法 / 关闭条件**：`UnaryExpr("-", LiteralExpr int)` 先取负再按目标类型拟合（与 `R02 §1.1` 第 3 条口径一致，`-(128)` 括号形式按 `R01 §2.7` 仍按取负运算处理）；补 `i8` / `i16` / `i32` / `i64` / `isize` 最小值正例语料后关闭
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-13 `claude-acceptance` 验收 `T-20261213-s3-spin-3-const-fn-eval-g65` 登记；基线既有，不计入本单 `soundness_defects`；经 `ledger_seq.ts` 领号）
  - 已修，待独立验收（2026-12-13 `agy-code` 于 `T-20261213-s3-spin-3-const-fn-eval-g65` 返工轮在 `sema/const_eval.ts` 新增共用助手 `evalNegIntLiteral` 同时修复 `evalConstIntExpr` 直接常量路径与 `evalExprRt` `const fn`/`const {}` 路径：未加括号的 `-<IntLit>` 按 `R02 §1.1` 第 3 条先取负再查目标范围，加括号 `-(128)` 仍按 `R01 §2.7` 走常规取负；补齐 `E0355-P3.jn` 覆盖 `i8`/`i16`/`i32`/`i64`/`isize` 最小值并在 `E50` 双端验证通过）
  - → **已验收（根本，报告 2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md）**（2026-12-14 `claude-acceptance`，`T-20261213-s3-spin-3-const-fn-eval-g65` 返工复核 2，验收对象 `834f75cc`；共用助手 `evalNegIntLiteral` 同时覆盖直接常量与 `const fn` / `const {}` 路径，探针 `defect/l01`、`defect/d4`、`rework/pos/r01` 与 `rework/neg/r02`–`r06` 均符合 `R02 §1.1` 第 3 条）

### D476

> **C99 后端消费式 `for own`（`Vec<T>` / `[N]T` 及 `heap` 壳）在提前 `return` / `?` / 故障退出时跳过后置清理导致内存泄漏**

- **来源**：`T-20261214-p23b-p39-2-iter-fn-into-iterate` 第 0 步核对补充 #7 基线复现（`develop` `6db3d8469`，`agy-code` 2026-12-14 经 `node tools/ledger_seq.ts alloc D 1` 领号）
- **归属**：`compiler/src/backend/c99/emit_stmt.ts`（`emitForStmt` 将 `ownVecCleanup` / `ownArrayCleanup` / `ownHeapShellCleanup` 放在 `brkLbl:` 之后而非托管于函数 `__fr` 同步清理帧）
- **运行违例**：是（C99 原生执行期内存泄漏：剩余未消费元素析构与 `Vec` 缓冲区 / `heap` 壳释放未执行）
- **现象**：对 `Vec<heap Box>` 或 `[3]heap Box` 执行 `for own b in own v { if b.v == 20 { return b.v; } }` 时，提前 `return` 走 `emitScopeExitDrops(0)` 直接返回，跳过 `brkLbl:` 之后的残余元素清理与缓冲区释放。`develop` 基线在 `--sanitize=address,undefined` 下 LSan 实测报告泄漏 64 字节（5 allocations）；中途 `?` 早退或可恢复故障拆栈同样泄漏。
- **复现**：构造 `Vec<heap Box>` 装入 3 个元素，在 `for own b in own v` 第 2 项处 `return b.v`，以 `jenny build --sanitize=address,undefined` 编译运行，基线即触发 LeakSanitizer 报 64B 泄漏。
- **修法 / 关闭条件**：将消费式 `for own`（统一覆盖 `Vec<T>`、`[N]T`、`InlineBuf<T, N>` 及其 `heap` 壳）托管为 `__fr` 清理帧的自定义游标析构槽（`ensureOwnDrainHelper`，持有容器缓冲/存储与 `[cur, len)` 游标，移出第 `i` 项前推进 `cur = i + 1`，在 MODE=3 含强 GC 元素时同步挂接游标感知复合根），保证正常结束、`break`、提前 `return`、`raise`/`?` 与故障拆栈全路径零泄漏、零双释放；补齐 ASan/UBSan/LSan 端到端用例（含提前 `return` 与 E46 故障注入）后关闭。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-14 `agy-code` 于 `T-20261214-p23b-p39-2-iter-fn-into-iterate` 第 0 步核对补充 #7 基线实测登记）
  - → **已修，待独立验收**（2026-12-14 `agy-code` 于 `T-20261214-p23b-p39-2-iter-fn-into-iterate` 在 `compiler/src/backend/c99/emit_stmt.ts` 新增 `ensureOwnDrainHelper`，将 `Vec<T>` / `[N]T` / `InlineBuf<T, N>` 及 `heap` 壳消费迭代统一托管至 `__fr` 自定义游标析构槽并支持 MODE=3 游标复合根，移除 `brkLbl:` 后置散落清理；`--sanitize=address,undefined` 实测提前 `return` 与故障退出零泄漏零双释放，待独立验收）
  - → **已验收（根本，报告 2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md）**

### D477

> **`trait` 默认体 `@operator("==")` 被固有同名 `fn eq` 遮蔽时，静态检查器 `IT-4` 过滤与 `jrt`/C99 运行期调用分歧**

- **来源**：`T-20261214-fvm-3a-aggregates-invariant-calls` Q1 决策 A 第 0 步核对（`claude-acceptance` 实测，2026-12-14）；经 `node tools/ledger_seq.ts alloc D 2 --task T-20261214-fvm-3a-aggregates-invariant-calls` 领号
- **归属**：规范（`R03 §1.5 IT-4`）+ `compiler/src/verify/decl_check/decl_index.ts`（`:640` `inherentCover`）+ `compiler/src/backend/{js,c99}/`（`==` 算符分派与默认体织入）
- **运行违例**：否（不产生内存不安全；语义分歧导致检查器 `explicitEq` / 算符表与运行期实际调用目标不一致）
- **现象**：
  - 构造 `trait AlwaysEq { @operator("==") fn eq(self, other: Self) -> bool { return true } }`、`struct C { v: i64 }`、`impl AlwaysEq for C {}`、`impl C { fn eq(self, other: C) -> bool { return false } }`。
  - `R03 §1.5 IT-4` 规定提供者次序为“① impl 写出 → ② 涵盖 `τ` 的固有方法 → ③ trait 默认体”；静态检查器 `decl_index.ts:640` 据此在 `inherentCover(e, "eq") !== null` 时过滤掉 trait 默认体，不将其记入 `opCands` / `explicitEq`。
  - 但 `jrt`（对 `(C{v:1}, 0) == (C{v:2}, 0)`）与 C99（顶层 `C == C`）运行期均实际调用了 trait 默认体 `@operator("==")` 返回 `true`（既不是固有 `eq` 的 `false`，也不是结构相等的 `false`）。
- **复现**：运行上述含 `ensures result == false` 的程序，`jenny run` 与 C99 均触发 `CONTRACT_VIOLATION: ensures`（结果为 `true`）。
- **修法 / 关闭条件**：请用户裁定在 `IT-4` 与算符分派语义下“不带 `@operator` 的固有同名方法是否应遮蔽 trait 默认体 `@operator`”：① 若按 `IT-4` 遮蔽，则修正 `jrt`/C99 算符分派使其不调用被遮蔽的默认体；② 若 `@operator` 槽位与普通方法槽位独立（固有无 `@operator` 不遮蔽 trait 默认 `@operator`），则同步修订 `R03 §1.5 IT-4` 与 `decl_index.ts`；闭环后补双端语料。注：`FVM-3a` 在 `fv` 侧已通过保守视图（不做 `inherentCover` 过滤）对此情形一律失败关闭，确保验证健全性。
- **状态轨迹**：
  - 待裁定（🟡 Minor，2026-12-14 `agy-code` 于 `T-20261214-fvm-3a-aggregates-invariant-calls` Q1 第 0 步据验收线实测登记；基线既有三方分歧，不在本单修复）
  - → 现状更正：`R2a` 合入后 `jrt` 不再执行默认体，改报 `unrunnable: coverInh bridge`，属 `R2a` 引入的回归（探针 `CA1`～`CA4`、`CA6`；`dbb629e5` 基线副本双端通过），C99 仍执行默认体。同根的必需方法场景 `OA4`：`T: Q` 泛型用 `+`，`check` 零诊断，双端都不能执行，基线也不能执行。待用户拍板，选项见[设计](../plan/2026-12-19_impl_provider_table_design.md) §1 P4（2026-12-19 `claude-code`，`T-20261219-front-r2a-post-provider-debt-design`）
  - → **已拍板（选 A）**：2026-12-19 用户拍板 P4 = **A**——trait 方法带 `@operator`、由不带 `@operator` 的固有方法满足时，算符属性随 trait 声明，算符调用该固有方法；排入 `T-20261219-front-r2p-impl-provider-table` 落地（`agy-design`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`ImplProviderTable` 结算固有覆盖槽位时经 `operatorOf(covHit.fn, tm)` 继承 trait `@operator`，检查器、`jrt`（彻底退役 `coverInh bridge` 改为真实转发函数）、C99 与 `fv` 同步消费；新增 `E0339-P71.jn`、`impl_provider_table_tests.ts` #2 与探针 `CA1`–`CA7`/`OA3`–`OA5` 全绿。

### D478

> **`sema/const_eval.ts#buildConstIntIndex` 仍独立维护第三份 `explicitEqTypes`，尚未收敛至 `sema/user_eq.ts`**

- **来源**：`T-20261214-fvm-3a-aggregates-invariant-calls` Q1 决策 A 第 0 步核对（R4，2026-12-14）；经 `node tools/ledger_seq.ts alloc D 2 --task T-20261214-fvm-3a-aggregates-invariant-calls` 领号
- **归属**：`compiler/src/sema/const_eval.ts`（`:593, 747-763` `explicitEqTypes`）与 `compiler/tools/lower_import_guard.ts`（`LOWER_ALLOWED_SEMA_FILES` / `NEUTRAL_SEMA_GUARDED_FILES`）
- **运行违例**：否（`decl_check/ctfe.ts` 路径已改走 `decl_index.ts` → `sema/user_eq.ts` 单一真值源；仅独立调用 `buildConstIntIndex` 且未注入 `hasExplicitEq` 时受影响）
- **现象**：
  - `sema/const_eval.ts:593, 747-763` 在 `buildConstIntIndex` 中自行扫描 `ImplDecl` 构建 `explicitEqTypes`：未覆盖 trait 默认体织入的 `@operator("==")`，且 `:758` 用 `x.text === "=="` 比较带引号的原字符串字面量（实际应经 `core/operator_attr.ts#ownOperatorOf` 去引号）。
  - `const_eval.ts` 列在 `compiler/tools/lower_import_guard.ts` 的 `NEUTRAL_SEMA_GUARDED_FILES` 中，规则 8 仅允许其导入 `LOWER_ALLOWED_SEMA_FILES`；因 Q1 决策 A 授权范围不含 `compiler/tools/**`，`FVM-3a` 本单不能将 `src/sema/user_eq.ts` 加入 `LOWER_ALLOWED_SEMA_FILES`，故无法在本单让 `const_eval.ts` 直接导入 `user_eq.ts`。
- **修法 / 关闭条件**：将 `src/sema/user_eq.ts` 登记入 `compiler/tools/lower_import_guard.ts` 的 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`（锁死反向隔离），并将 `sema/const_eval.ts#buildConstIntIndex` 的 `explicitEqTypes` 替换为复用 `sema/user_eq.ts`（删除 `:593, 747-763` 自建扫描），补独立 CTFE 含 trait 默认体织入与固有 `@operator("==")` 的单测后关闭。
- **状态轨迹**：
  - 开放（⚪ 结构债，2026-12-14 `agy-code` 于 `T-20261214-fvm-3a-aggregates-invariant-calls` Q1 第 0 步登记；受本单不改 `compiler/tools/lower_import_guard.ts` 边界限制，待后续统一收敛）
  - → 补充记录（2026-12-14 `agy-code` 于 `T-20261214-fvm-3a-aggregates-invariant-calls` Q1 返工实施轮，按第 0 步核对补充 A）：`compiler/src/verify/decl_check/decl_index.ts:459-469` 的 `constPrivateExplicitEq` 在本单保持逐位不动以零改变 CTFE 行为，后续随本条目一并收敛至 `sema/user_eq.ts` 检查器视图。
  - → 实测 const 块与数组长度位共 4 格都已拒绝（`EA1`～`EA3` 报 `E0355`，`EA4b` 报 `E0344`），未见放行错误值，仍作结构债开放（2026-12-19 `claude-code`，`T-20261219-front-r2a-post-provider-debt-design`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：删除 `sema/user_eq.ts` 与 `const_eval.ts` 自建 `explicitEqTypes` 及 `decl_index.ts` `constPrivateExplicitEq`，`buildConstIntIndex` 直接消费 `ImplProviderTable`；`lower_import_guard.ts` 登记 `sema/impl_pat.ts` 与 `sema/impl_providers.ts` 并新增第 10 条单源守卫；探针 `EA1`–`EA4b` 与 `impl_provider_table_tests.ts` #7 全绿。

### D479

> **形式化验证器（`fv`）规约跳过良定义性检查且跨函数重译契约语义随 `Int`/`BitVec` 编码档分裂，可在 `TCB = 0` 下证出 `ensures false`（健全性缺陷）**

- **来源**：[`T-20261214-fv-hardening-and-audit-review`](../handoff/T-20261214-fv-hardening-and-audit-review.md) 独立红队评审 Blocker `FB1`（`claude-acceptance` 在 `develop @ 5986b05e1` + Z3 5.4.1 实测复现，见 [`fv_hardening_and_contract_audit_design.md` 附录 A](../design/tools/fv_hardening_and_contract_audit_design.md#fb1f2-实际是验证器内部不健全契约按调用方编码档重新降级可证出-ensures-false1221-组件-1b3fvh-q1fvh-q6实测) 与探针 [`docs/tests/2026-12-14_fv_hardening_review_probes/`](../tests/2026-12-14_fv_hardening_review_probes/README.md)）；经 `node tools/ledger_seq.ts alloc D 1 --remote github --task T-20261214-fv-hardening-and-audit-review` 领号
- **归属**：`compiler/src/fv/vir_lower.ts`（`:713, 745, 859, 897` `inSpecExpr`）、`compiler/src/fv/vir_call.ts`（`:599` 按调用方编码档重译被调方契约）、`compiler/src/fv/loop_cut.ts`、`compiler/src/fv/smt_emit.ts`（`:174-186, 229-254`）
- **运行违例**：是（形式化验证器内部 Soundness 缺陷：在 `TCB = 0` 下证出恒假命题 `ensures false` 及伪证溢出安全；`jrt` / C99 常规编译本身不受影响）
- **现象**：
  - `vir_lower.ts` 在 `inSpecExpr == true` 时跳过了除零、移位、取负与加减乘溢出目标生成，且规约中的 `+`/`-`/`*` 未标 `mathOnly`：在 `Int` 档按无界数学整数解释，在 `BitVec` 档按机器位宽回绕解释；
  - `vir_call.ts:599` 按**调用方**当前编码档重新降级被调方的 `requires` / `ensures` Core AST：
    1. `p04`：`BitVec` 档被调方证毕 `requires x == i64.MAX; ensures x + 1 < 0`（64 位回绕为真），`Int` 档调用方调用后 `assume(i64.MAX + 1 < 0)`（无界整数恒假），直接证成 `ensures false`（退出码 `0`，`TCB = 0`）；
    2. `p05`：`Int` 档引理证毕 `ensures x + 1 > x`，`BitVec` 档 `panic_free` 调用方 `assume` 后反推 `x != i64.MAX`，误证自身 `x + 1` 不溢出（`jrt` 与 C99 `--release` 传 `MAX` 均报 `INTEGER_OVERFLOW`）；
    3. `p07`（`requires` 跨档不一致）、`p03`（函数体加一行无关 `&` 翻转契约真伪）、`p02`（`ensures x / 0 == x / 0` 自反证毕，运行期报 `DIVIDE_BY_ZERO`）全部实测复现。
- **复现**：在 `compiler/` 下运行 `node src/jenny.ts verify ../docs/tests/2026-12-14_fv_hardening_review_probes/p04_f2_cross_mode_bv_to_int.jn --json`，返回 `verified`、`tcb.total == 0`。
- **修法 / 关闭条件**（2026-12-14 用户按 `FVH-Q1`、`FVH-Q6`、`FVH-Q7` 推荐方案拍板，排入 **`FVM-4` 必做**）：
  1. **运行期求值且跨边界子句（`requires`、`ensures`、`struct invariant`）**：统一按有界机器求值语义生成带短路路径保护（`&&`/`||`/`if`）的良定义性目标 `GoalKind = "spec_wf"`（覆盖 `/`、`%`、`<<`、`>>`、下标 `s[i]` 与有界 `+`/`-`/`*`/一元 `-`），使良定义契约在 `Int` 档、`BitVec` 档与 `jrt` Debug 运行期具有 100% 同一真值语义；对未经 `>= contracts` 证毕的被调方（`@trusted`/未验/仅 `panic_free`），调用方 `assume(wf(E) ∧ E)` 而非裸 `assume(E)`；
  2. **运行期擦除且局部子句（循环 `invariant`、循环/函数 `decreases`）**：`Int` 与 `BitVec` 两档统一将 `+`/`-`/`*`/一元 `-` 标 `mathOnly`（130 位无界算术，消除双档翻转与溢出误报）；`/`、`%`、移位、下标的 `spec_wf` 在循环 Havoc 点按声明顺序逐条检查后再 `assume` 前一条，`decreases` 的 `spec_wf` 在循环头存布尔快照、仅在进入 `bodyBlock` 时断言；
  3. 将 `p02`、`p03`、`p04`、`p05`、`p07`（及 `cs04`）锁入 `E52` 常驻 Z3 健全性套件并经撤回变异击杀后关闭。
- **状态轨迹**：
  - 开放 → **已拍板**（🔴 Major 健全性缺陷，2026-12-14 `agy-design` 据 `claude-acceptance` 红队评审 `FB1` 实测登记并记录用户 `FVH-Q1`/`FVH-Q6` 拍板结论，排入 Phase 1 收官单 `FVM-4` 必做）
  - → **待验收**（2026-12-15 `agy-code` 于 `T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout` / `FVM-4` 根本解决：落地 `fv_hardening v2.1` 组件 1B + `RC2`/`RC3`——① `fv/types.ts` 新增 `GoalKind = "spec_wf"`（全三档强制），`vir_ctx.ts`/`vir_lower.ts`/`vir_pat.ts`/`views.ts` 建立 `specWfStack` 短路守卫收集，入口 `requires`、出口 `ensures`、构造/调用/出口 `struct invariant` 与调用点 `callee_requires`（含未证被调方 `RC3`）均先检 `spec_wf`，调用方 `callee.ensures`（已证与未证）对称注入 `assume(wf(E') ∧ E')`；② Class II 循环 `invariant`/`decreases` 与函数 `decreases` 走统一 `mathOnly` 通道并由 `vir.ts#inferMathBitWidth` + `smt_emit.ts#emitMathBv` 落地动态有符号补码位宽（上限 512 位，取代固定 130 位），`loop_cut.ts` 落地 Havoc 点按序 `spec_wf`、`bodyBlock` 门控 `wf0_i`、`Fm2` 删收尾非负与 `Fm6` 隐式不变式 Base/Latch 自检；③ 全套锁与 10 刀撤回变异入库 `E51`/`E52` 常驻门禁，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md）**（2026-12-15 `claude-acceptance` 返工复核：实现首轮已核对正确，返工补齐分支 `spec_wf` 负例锁与 `RC2` `i64.MIN / -1` 除法位宽锁，首轮存活的 4 刀撤回变异全部被 `E52` 击杀）

### D480

> **调用实参内块式表达式对同调用已借出 / 已预约位置赋值不受检，致悬垂视图写入（健全性缺陷，基线既有）**

- **来源**：[`T-20261215-p06-2-stringbuf-fmt-interp-literals`](../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) 返工复核留出探针 [`sound/s04_block_assign_in_arg.jn`](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s04_block_assign_in_arg.jn)（[报告](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md)）；经 `node tools/ledger_seq.ts alloc D 1 --task T-20261215-p06-2-stringbuf-fmt-interp-literals` 领号
- **归属**：`compiler/src/verify/ownership/bind.ts`（`checkAssign`）
- **运行违例**：是（merge-base `498ef641` 基线：`g2(v.as_mut_slice(), if c { v = Vec.new(); 1 } else { 0 })` 零诊断，C99 `--sanitize=asan` 报 heap-use-after-free，`jrt` 报 `EXCLUSIVE_VIOLATION`；`hd.v = Vec.new()`、`hd = Hd { … }`、`match` 臂块内赋值同样零诊断）
- **现象**：调用实参左到右求值时，先求值的视图实参（`v.as_mut_slice()`）已进入本次调用的预约，后续实参中的块式表达式对同一位置赋值，旧缓冲被释放后被调方经视图写入。同形的 `mut` 实参 / `own` 移交在基线已报 `E0106` / `E0201`，只有赋值语句漏检。
- **修法 / 关闭条件**：`checkAssign` 对左值位置查外层 `callReserve` 链冲突并报 `E0106`（本单返工 `4be704c20` 已落地，覆盖普通实参与插值槽两条路径）；在 `spec_corpus` `E0106` 目录补普通实参块内赋值（变量、字段、整体重绑、`match` 臂各一）与插值槽内赋值的反例，撤回变异须被击杀后关闭。
- **状态轨迹**：
  - 开放（2026-12-15 `claude-acceptance` 返工复核登记；本单返工已顺手修复，待补锁测试后随本单验收关闭）
  - → **已修，待独立验收**（2026-12-15 `agy-code` 于 `T-20261215-p06-2-stringbuf-fmt-interp-literals` 返工 `4be704c20` 在 `bind.ts#checkAssign` 顺手根本修复，返工 2 提交 `204e27d59` 补齐 `E0106-N112`～`N116` 5 条单分支反例锁并经撤回变异 V4 击杀自证，主控 `verify` 52/52 全绿）
  - → **已验收（根本，报告 2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md）**（2026-12-15 `claude-acceptance`：撤回变异 V4 被 `E0106-N112`～`N116` 击杀；留出探针 `sound/s04`、`rework/r03`、`rework/r05` 全部报 `E0106`）

### D481

> **`jenny verify` 跨模块函数调用找不到被调方模块索引，调用方整函数失败关闭为 `unsupported`（能力缺口，基线既有，非健全性）**

- **来源**：[`T-20261215-fvm-5-vacuity-check-deny-vacuous`](../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) 独立验收五维留出探针（[报告](../tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_acceptance.md)，[`pkg/src/main.jn`](../tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/pkg/src/main.jn)，维度 2 成员导入 / 维度 3 模块限定）
- **归属**：`compiler/src/fv/vir_call.ts`（`lowerCallExpr` `case "fn"`：`ctx.callPlan.fnByDecl.get(resolved.fn)` 未命中即抛 `FV_UNSUPPORTED_CONSTRUCT`）、`compiler/src/fv/call_graph.ts`（`fnByDecl` 以本次模块索引中的 `implFn` / `bpFn` 对象为键）
- **运行违例**：否（失败关闭：调用方报 `unsupported`、退出码 `1`，不会误判 `verified`）
- **现象**：包 `vacpkg` 内 `src/axioms.{jni,jn}` 声明 `pub fn bogus()`（`@trusted`）、`pub fn fine(x)`（`@trusted`）、`pub fn calc(x)`（`@verify`）；`src/main.jn` 以 `import vacpkg.axioms.{bogus}` 调 `bogus()`、以 `import vacpkg.axioms` 调 `axioms.fine(x)` / `axioms.bogus()` / `axioms.calc(x)`，`jenny check` 零诊断；`jenny verify src/main.jn` 与 `jenny verify src`（被调模块同批纳入）均报“找不到被调函数 `bogus` / `fine` / `calc` 的模块索引记录”，调用方全部 `unsupported`。merge-base `2b829d49` 基线输出逐行一致，与 `FVM-5` 改动无关。推测前端决议出的被调 `FnDecl` 与 `call_graph.ts` 模块索引里登记的 `FnDecl` 不是同一对象（未定位确认）。
- **复现**：`node compiler/src/jenny.ts verify docs/tests/2026-12-15_fvm_5_vacuity_check_deny_vacuous_probes/pkg/src --json`（或用同目录 `run.mjs`）
- **修法 / 关闭条件**：定位跨模块调用的被调 `FnDecl` 身份失配根因，让 `fnByDecl` 以决议符号身份（而非解析实例对象）命中被导入模块函数；补 `E52` 跨模块成员导入、模块限定、`@trusted` 被调方 TCB 归因与 `@verify` 被调方契约复用正反例后关闭。
- **状态轨迹**：
  - 开放（2026-12-15 `claude-acceptance` 于 `T-20261215-fvm-5-vacuity-check-deny-vacuous` 验收登记；基线既有、与本单根因独立，不阻塞本单）

### D487

> **单态化收集器 `mono.ts` 宿主头键 `implTargetHeadKey` 未按字长规范化 `isize`/`usize`，导致 C99 后端丢失底层定宽整型 `impl` 实例（阻塞 `std.math` 批次 S1-1）**

- **来源**：`B-20261215-s1-1` 任务 [`T-20261215-s1-1-math-mod`](../handoff/T-20261215-s1-1-math-mod.md) Q1（编码器上报 `SPEC_FRICTION` 实测核查）；经 `node tools/ledger_seq.ts alloc D 1 --task T-20261215-d487-mono-isize-headkey` 领号
- **归属**：`compiler/src/sema/type_subst.ts`（`implTargetHeadKey` L486）+ `compiler/src/backend/lower/mono.ts`（L651/L690/L701/L1139/L1339/L1468/L1765/L1767/L1858/L2405 宿主头键索引与预过滤）
- **运行违例**：否（C99 代码生成阶段失败关闭报 `BUILTIN_METHOD_UNSUPPORTED` / 缺失实例；`jrt` 正常通过）
- **现象**：对 `i64`/`i32`/`u64`/`u32` 定义扩展 Trait `impl`（例如 `impl SignedMathExt for i64` 与 `impl SignedMathExt for i32`）后，调用点以透明目标别名 `isize`（或 `usize`）作为接收者（如 `isize { 16 }.is_power_of_two()`）且此前未在 `i64`（32 位下 `i32`）上直接调用过同一方法时：
  1. `mono.ts` 登记 `impl` 时 `targetKey = implTargetHeadKey(i64) = "i64"`，扫描调用点时 `ownerKey = implTargetHeadKey(isize) = "isize"`；
  2. `x.targetKey === candOwnerKey` 预过滤把所有 `i64`（/ `i32`）候选滤空，导致已支持 `targetPtrBytes` 的 `pickMatchingImpl` 根本未执行，该方法未进入 `ctx.mono.fns`；
  3. C99 代码生成 `emit_call.ts#tryFindMonoMethod` 经 `serializeTypeKey(isize)` 规范化为 `"i64"` 去查 `ctx.mono.fns` 未命中，跌落内建方法表报 `[BUILTIN_METHOD_UNSUPPORTED] C99-2a 暂不支持 i64.is_power_of_two`。
  4. 同一头键失配同时波及 `mono.ts` 中的固有/Trait 方法调用、静态关联函数（L1776 `structs.has(ownerKey)`）、用户 `@operator`（L690/L701/L1139）、`Display`/`Debug`/`FmtWrite`（L1339）、`dyn` 虚表（L1468）及 `iter` 展开（L2405）；反方向（`impl Trait for isize` 经 `i64` 调用）同理。
- **复现**：在 `std/s1-1-cmp-math` / `orch/T-20261215-s1-1-math-mod` 运行 `node tools/std_test.ts library/std/math/mod --stage preflight --c99 --english-only on`，或构造独立程序声明 `trait Ext { fn f(self) -> bool }`、`impl Ext for i64 { pub fn f(self) -> bool { return self > 0 } }` 并在 `main` 中仅调用 `isize { 16 }.f()`，C99 后端失败（`jrt` 通过）。
- **修法 / 关闭条件**：在单一真值定义处 `sema/type_subst.ts#implTargetHeadKey` 支持可选 `targetPtrBytes?: 4 | 8`（复用同文件 `canonScalarForMatch` 将 `isize→i32/i64`、`usize→u32/u64`），并在 `mono.ts` 全部宿主头键索引与查找入口统一按 `ctx.implMatchOpts.targetPtrBytes ?? 8` 传入；补齐 `E49`（64 位与 32 位单态化单测，覆盖实例方法、静态关联函数、用户 `@operator`、`dyn` 虚表、双向别名及 `usize`）与 `E50`（`jrt ↔ C99` 原生双端差分）正例，且撤回变异被击杀后关闭。
- **状态轨迹**：
  - 开放 / 已排单（2026-12-15 `agy-design` 登记并起草修复批 `B-20261215-d487-mono-isize-headkey` / `T-20261215-d487-mono-isize-headkey`）
  - → **已修，待独立验收**（2026-12-16 `agy-code`，提交 `57d826b6c`，依决策 Q1 选 A 同批根治 `type_subst.ts`、`mono.ts`（10 处头键 + L1776 内建标量 `effectiveSelfTy`）、`compiler/runtime/jrt.ts`、`verify/decl_check/call_sig.ts` 与 `backend/c99/emit_expr.ts`；`E49` T22 7/7、`E50` D487 Clang+ASan/GCC 1/1、`regress` 52/52、撤回变异 5/5 击杀、fuzz 种子 `226118000` 零健全性缺陷）
  - → **已验收（根本，报告 2026-12-15_d487_mono_isize_headkey_acceptance.md）**（2026-12-16 `claude-acceptance`，待验提交 `49d2d48d`：留出探针 10/10 通过〔基线 0/10〕，撤回变异 6/6 击杀，主控 `regress --full --fast` 52/52；范围外新登记 `D488`～`D490`）

### D488

> **`jrt` 参考执行不按目标字长建模 `isize`/`usize`（32 位目标下按固定 64 位运行）**

- **来源**：`T-20261215-d487-mono-isize-headkey` 独立验收（`claude-acceptance`，2026-12-16，报告 [`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)，探针 [`defect/`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/) 下 `f1_*.jn`）；经 `node tools/ledger_seq.ts alloc D 3 --task T-20261215-d487-mono-isize-headkey` 领号
- **归属**：`compiler/runtime/jrt.ts`（`normHead` 固定 `isize→i64`/`usize→u64`、`intInfo` 中 `isize` 固定 64 位、`RuntimeOptions` 无目标字长）+ `compiler/src/backend/js/run.ts`（`targetPtrBytes` 未下传 `Runtime`）+ `compiler/src/backend/js/gen.ts`（字典头 `isize→i64` 固定归一）
- **运行违例**：`jrt` 在 32 位目标下对合法程序误报 illtyped 或静默按 64 位计算（不报 `isize` 溢出）；C99 后端不受影响
- **现象**（`node compiler/src/jenny.ts run <f> --fn main --target-bits=32`）：
  1. `f1_jrt32_isize_to_i32_param.jn`：`fn f(x: i32)` 以 `isize` 实参调用，32 位 `check` 零诊断，`jrt` 报 `illtyped：整数 isize 不能隐式进入 i32`（基线同）；
  2. `f1_jrt32_isize_on_i32_impl.jn`：`impl E32 for i32` 经 `isize` 调用，`jrt` 报 `未定义的方法 int.e`（基线同）；
  3. `f1_jrt32_isize_overflow.jn`：`isize { 2147483647 } + isize { 1 }`，`jrt` 通过且返回 2147483648，未按 32 位 `isize` 报溢出（基线同）；
  4. `f1_jrt32_isize_i64_dual_impl.jn`：同一 Trait 同时 `impl Ov for isize` 与 `impl Ov for i64`（64 位报 `E0317`，32 位合法），基线 `jrt` 恰好按声明名分桶而通过；`D487` 修复把 `jrt` 方法 / 算符表统一经固定 64 位 `normHead` 归一后，两份 `impl` 并入 `i64` 桶，`i64` 接收者误分派到 `isize` 实现，断言失败。
- **复现**：`bash docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/run_defects.sh <仓库根>`
- **修法 / 关闭条件**：`Runtime` 接收目标字长（经 `run.ts` / 包 `targetConfig` 下传），`normHead`、整数宽度与 `gen.ts` 字典头归一统一复用按字长的单一规范化口径（与 `impl_pat.ts#normHead(n, ptrBytes)`、`type_subst.ts#canonScalarForMatch` 同口径）；补 32 位 `jrt` 正反例（上述 4 例）后关闭。若决定 `jrt` 只支持 64 位语义，则改为 `run --target-bits=32` 明确拒绝或告警，并在规范 / CLI 说明写明。
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261215-d487-mono-isize-headkey` 验收登记；第 1～3 项 merge-base `80ee7103` 基线 1:1 复现，第 4 项为本单 `jrt.ts` 归一使其显现，根因同为 `jrt` 无目标字长建模）

### D489

> **C99 后端：`dyn Trait` 擦除含 `Self` 签名方法的 Trait 时 `LAYOUT_UNRESOLVED`**

- **来源**：`T-20261215-d487-mono-isize-headkey` 独立验收（`claude-acceptance`，2026-12-16，报告 [`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)，探针 `defect/f2_c99_dyn_trait_self_ret.jn`、`defect/f2_c99_dyn_trait_self_static.jn`）
- **归属**：`compiler/src/backend/lower/mono.ts`（`recordVTable` 对 Trait 全部方法建槽，未跳过或未代换含 `Self` 的签名）+ `backend/c99` 虚表与布局
- **运行违例**：否（C99 失败关闭；`jrt` 通过）
- **现象**：`trait T2 { fn pw(self) -> bool  fn nx(self) -> Self? }` + `impl T2 for u64` 后 `val du: dyn T2 = x` 并只调 `pw`；或 `trait Mk { fn mk(v: Self) -> Self  fn vv(self) -> i64 }` + `impl Mk for i64` 后 `val da: dyn Mk = a; da.vv()`；`check` 零诊断、`jrt` 通过，`run --backend=c99` 报 `[LAYOUT_UNRESOLVED] 无法解析类型 Self 的物理布局`。merge-base 基线以 `u64` / `i64` 1:1 复现，与 `isize` 无关。
- **复现**：`node compiler/src/jenny.ts run --backend=c99 docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/f2_c99_dyn_trait_self_ret.jn --fn main`
- **修法 / 关闭条件**：先按 `R03` 确认含 `Self` 签名方法的 Trait 能否作 `dyn`（不能则检查器应拒并给诊断；能则虚表构建跳过不可经 `dyn` 调用的方法或按具体类型代换 `Self`）；补 C99 正 / 反例后关闭。
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261215-d487-mono-isize-headkey` 验收登记；merge-base `80ee7103` 基线 1:1 复现）

### D490

> **标量构造表达式擦除进栈 `dyn` 绑定：检查器放行、`jrt` 报 `UAF <临时>`**

- **来源**：`T-20261215-d487-mono-isize-headkey` 独立验收（`claude-acceptance`，2026-12-16，报告 [`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)，探针 `defect/f3_dyn_from_scalar_ctor_jrt_uaf.jn`，对照 `defect/f3_dyn_from_struct_ctor_e0207_ref.jn`）
- **归属**：`compiler/src/verify/ownership`（栈 `dyn` 擦除来源的临时判定）或 `compiler/src/backend/js/gen.ts`（标量构造擦除落语句级临时）
- **运行违例**：`jrt` 报 `UAF`（C99 含 ASan/UBSan/LSan 运行正常），检查器与参考执行口径不一致
- **现象**：`val du: dyn E = u64 { 64 }` 后 `via_dyn(du)`：`check` 零诊断，`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`；同形 `val du: dyn E = P { v: 64 }`（结构体）检查器报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`。先绑定 `val x: u64 = 64` 再擦除则双端正常。merge-base 基线 1:1 复现，与 `isize` 无关。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/f3_dyn_from_scalar_ctor_jrt_uaf.jn --fn main`
- **修法 / 关闭条件**：按 `P-25 §3`（字面量在绑定位取静态头、非字面量右值临时语句结束后失效）判定标量构造 `T { v }` 属哪一类：属字面量则 `gen.ts` 不落语句临时；属临时则检查器补报 `E0207`；补正 / 反例后关闭。
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261215-d487-mono-isize-headkey` 验收登记；merge-base `80ee7103` 基线 1:1 复现）

### D491

> **C99 后端 `emit_call.ts` `2b` 静态类型头分支劫持常量/无载变体等值接收者并误以 `recv = null` 调用实例方法报 `MISSING_SELF_RECV`（且存在落空二次求值实参风险）**

- **来源**：`B-20261215-s1-1` 任务 `T-20261215-s1-1-math-mod` 合入 `D487` 修复后在 worktree 实测（`std/s1-1-cmp-math` 分支 `library/std/math/mod.jni:258` `PI.to_degrees().approx_eq(180.0, 1e-12)` 报 `[MISSING_SELF_RECV]`）；经 `node tools/ledger_seq.ts alloc D 1 --task T-20261216-d491-c99-const-recv-method` 领号
- **归属**：`compiler/src/backend/c99/emit_call.ts`（L771–884 `2b` 静态类型头调用分流、`tryFindMonoMethod` 静态/实例区分、`bArgs` 求值时机）+ `compiler/src/backend/c99/emit_agg.ts`（L152–246 同类 `tryExtractStaticTypePath` 值接收者入口复核）
- **运行违例**：否（C99 代码生成阶段失败关闭报 `MISSING_SELF_RECV`；但若落入 `2b` 内建静态探测落空回退 `2c`，L850–853 提前求值的实参会触发二次求值；`jrt` 正常通过）
- **现象**：
  1. `emit_call.ts` L771 的 `tryExtractStaticTypePath(targetExpr)` 匹配任意非局部变量的 `IdentExpr` / `FieldExpr` 链——模块常量（`PI`、`mod.PI`）、关联常量（`f64.MAX`、`S.K`）、枚举/错误无载变体（`Ordering.Less`、`MyErr.V`）均无局部绑定，全部进入 `2b` 静态类型头分支；
  2. `2b` L835 取 `hostTy = e.inst.call.recvTy`（此处为接收者值类型 `f64`），L842 调 `tryFindMonoMethod` 未过滤 `userStatic.decl.params[0]?.isSelf === true`，直接命中实例方法 `FloatMathExt.to_degrees(self: f64)` 并以 `recv = null` 调 `emitCallWithNamedReorder`，抛出 `[MISSING_SELF_RECV] C99 代码生成内部失败关闭：实例方法 to_degrees 缺少接收者`；
  3. L874 的 `isModuleConstHead` 写在 L842 与 L850 之后，既拦不住 L842 的 `MISSING_SELF_RECV`，也拦不住 L850–853 在未确认命中静态调用前就提前发射实参求值语句 `bArgs`（若随后回退到 `2c` 会导致实参被二次求值）。
- **复现**：构造独立程序声明 `pub const PI: f64 = 3.141592653589793`、`trait Ext { fn double(self) -> f64 }`、`impl Ext for f64 { pub fn double(self) -> f64 { return self * 2.0 } }`，在 `main` 中调用 `PI.double()`（或 `f64.MAX.double()` / `Ordering.Less.m()` / `PI.clamp(0.0, side_effect())`），`jenny run --backend=c99` 报 `MISSING_SELF_RECV`（或实参二次求值），`jrt` 通过。
- **修法 / 关闭条件**：
  1. 在 `emit_call.ts` `2b` 入口按类型检查器权威标记排除值接收者（`targetExpr.ty !== undefined` 或已知模块常量 `isModuleConstHead`）——模块常量、关联常量、枚举/错误无载变体一律直通 `2c` 实例方法分派（同时保持 `T.default()` / `T.make()`、`Struct.new()`、`Enum.Variant(...)`、`Err.Variant(...)`、`BumpArena.new(...)`、`i64.mk(...)` 等 `targetExpr.ty === undefined` 静态头路径零退化）；
  2. `2b` 纵深防线：`userStatic` 仅放行非实例方法（`!(userStatic.decl.params[0]?.isSelf === true)`），且 `2b` 绝不在未确认命中静态目标前发射实参求值语句（消除落空回退 `2c` 的实参二次求值漏洞）；
  3. 同类路径同步复核 `emit_agg.ts` L152–246（结构体/元组模块常量与无载变体上的成员访问 `CONST_S.field` / `mod.CONST_S.field` 不误入静态类型头路径）；
  4. 补齐 `E50`（`jrt ↔ C99` 黄金差分，覆盖模块常量、跨模块限定常量、标量/结构体关联常量、枚举/错误无载变体作接收者调扩展/固有/内建方法、以及含副作用实参恰好求值一次锁）且撤回变异击杀后关闭。
- **状态轨迹**：
  - 开放 / 已排单（2026-12-16 `agy-design` 登记并起草修复批 `B-20261216-d491-c99-const-recv-method` / `T-20261216-d491-c99-const-recv-method`）
  - → **已修，待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-d491-c99-const-recv-method` 提交 `fe75b1c11` 根治：`emit_common.ts#tryExtractStaticTypeHead` 统一入口收口 `emit_call.ts` / `emit_agg.ts` + `tryFindMonoMethod` 静态/实例区分 + `tryEmitBumpArenaStaticCall` / `tryEmitBuiltinStaticCall` 惰性实参求值；`E49` T23 9/9 与 `E50` D491 Clang+ASan/GCC 1/1 全绿，撤回变异 4/4 击杀，`patch_census` 0 净增）
  - → **已验收（根本，报告 2026-12-15_d491_c99_const_recv_method_acceptance.md）**

### D493

> **`.jni` / `.jn` 两侧常量泛型形参改名（尤其互换名）时，蓝图契约按名字而非位置织入，普通 `fn` 的违约调用静默通过**

- **来源**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 第 3 轮复核，报告 `2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework.md`（位于暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），探针 `b01_baseline_contract_rename`；在 merge-base `07e5ac1d` 的基线副本上实测复现，不是该单引入
- **归属**：`compiler/src/sema/type_subst.ts` 的 `resolveEffectiveFnContracts`（`jrt` / C99 / 单态化共用）
- **运行违例**：是（契约漏检：`check` 零诊断，`jrt` 与 C99 都不报违约；未见内存违例）
- **现象**：`.jni` 写 `pub fn f<const A: isize, const B: isize>(n: i64) -> i64 requires A < B`，`.jn` 写 `pub fn f<const B: isize, const A: isize>(n: i64) -> i64`。`R05 §1` 规定类型形参按位置对应、改名不算不一致，因此 `f<2, 1>(0)` 应违反 `2 < 1`。实测按名字求值成 `1 < 2`，静默通过。两侧同名的对照程序正常报 `CONTRACT_VIOLATION`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b01_baseline_contract_rename/b01_baseline_contract_rename.jn --fn main`（期望违约故障，实得通过；加 `--backend=c99` 相同）
- **修法 / 关闭条件**：该函数对 trait 契约已按位置重绑定，对 `blueprintDecl.contracts` 则直接拼接。应在拼接前把蓝图侧类型 / 常量形参（含 `impl` 形参）按位置重绑定到实现侧名字；补“改名”“互换名”两种形态的双后端用例，并撤回变异击杀后关闭
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 登记；`@spin fn` 编织器里的同类问题由 `S3-Spin-4` 返工处理，不在本条范围）
  - → 迁回 `develop`（2026-12-16 `agy-code` 于 `T-20261216-front-r0-ledger-stdmath` 迁回台账与复现探针，当前基线实测复现）
  - → 本单范围已验收（报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md），条目仍开放（2026-12-16 `claude-acceptance`：只验收台账与探针迁回，待验树与 merge-base `98c15314` 均复现）
  - → 触发条件已由 `R1-2` Q1 消除，待 `R2c` 删除双侧契约合取后彻底关闭（2026-12-16 `agy-code` 于 `T-20261216-front-r1-2-r05-checks-d497` 实测 `b01_baseline_contract_rename` 现于检查期即报 `E0114`，条目按总计划保留开放直至 `R2c`）
  - → 本单范围已验收（报告 2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md），条目仍开放（2026-12-17 `claude-acceptance`：待 `R2c` 删除双侧契约合取后关闭）

### D494

> **经“指向已实例化泛型的别名”作类型头访问关联常量 / 关联函数时丢掉类型实参，选中别的 `impl`**

- **来源**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 第 4 轮复核，报告 `2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework2.md`（位于暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），探针 `b02_alias_head_drops_args`；在 merge-base `07e5ac1d` 的基线副本上实测复现，不是该单引入
- **归属**：`compiler/src/verify/decl_check/` 类型头成员解析，以及 `jrt` / C99 的同名路径；与 `D454`（同样丢实参，但表现为误报 `E0345`）相邻，宜一并修
- **运行违例**：是（取到不该可见的成员，程序静默算出错误的值；未见内存违例）
- **现象**：只有 `impl Bx<i64> { pub const C: i64 = 77; pub fn tg() -> i64 { … } }` 时，`type B = Bx<bool>` 后 `B.C`、`B.tg()` 应报成员不存在，实测 `check` 零诊断。`B.C` 在 `jrt` 与 C99 都得 77；`B.tg()` 在 `jrt` 通过，C99 报 `UNKNOWN_STATIC_CALL`。另外 `impl<T> Bx<T> { pub const C … }` 经别名访问时 C99 正常，`jrt` 报“未定义的名字 `B`”。两个不相交 `impl` 都有 `C` 时报 `E0518`，属保守拒绝。`@spin fn` 体内 `T.C`（`T = Bx<bool>`）展开后走同一条路，表现相同
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b02_alias_head_drops_args/b02_alias_head_drops_args.jn --fn main`（期望报错，实得返回 77）
- **修法 / 关闭条件**：类型头解析保留别名展开后的类型实参，并据此筛选 `impl`；`jrt` 与 C99 复用同一结果；补“唯一但不匹配的 `impl`”“两个不相交 `impl`”“泛型 `impl` 常量”三种形态的双后端用例后关闭
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 登记）
  - → 迁回 `develop`（2026-12-16 `agy-code` 于 `T-20261216-front-r0-ledger-stdmath` 迁回台账与复现探针，当前基线实测复现）
  - → 本单范围已验收（报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md），条目仍开放（2026-12-16 `claude-acceptance`：只验收台账与探针迁回，待验树与 merge-base `98c15314` 均复现）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 根本修复：`decl_check` 唯一入口 `resolveTypeHost` + `resolveStaticAssocConst` / `filterStaticAssocProviders` 保留别名展开后完整类型实参并写入 `implId`/`implArgs`，`ctfe` / `sema/const_eval` / `jrt` / C99 同步按完整目标类型匹配固有 `impl` 常量与函数；补全不匹配 `E0339`、两不相交 `impl`、泛型 `impl<T>`、跨模块 `dep.BB.C` 与 `E50` 双后端差分用例并同步推进同根 `D454`，自检通过，待独立验收）
  - → 返工待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工补全 F1/F2/F3 与测试锁：根治 `borrow_cfg` 别名头所有权检查（推进 `D502`）、`lookupConstMethod` 按完整宿主类型选 `impl`（覆盖静态与实例 `const fn`，推进 `D504`）、C99 `emit_agg.ts` 优先复用检查器写入的 `implId`、删除 V2 不可达死代码并补拆 `E0515`/泛型别名常量锁用例，自检通过，待独立验收）
  - → 返工 2 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 按 Q1=A 根治 F4：所有权侧统一复用 `computeImplId` 并内置与 `implIdOf` 逐条守卫，删去 `coreImplId` 与 `implIdMatches` 正则归一；失配 `implId` 不退回且报 `E0348`；`origin.ts` 三处改走 `resolveBcAssocOwner`；`lookupConstMethod` 补齐不带实参多 `impl` 失败关闭并覆盖 `I03`；128 格探针不符 0，推进 `D502`/`D504`/`D506`/`D507`，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D495

> **`impl` 目标重叠判定忽略函数类型的形参模态与错误域，误报 `E0317`**

- **来源**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 第 4 轮复核，报告 `2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework2.md`（位于暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），探针 `b03_fn_type_impl_overlap`；在 merge-base `07e5ac1d` 的基线副本上实测复现，不是该单引入
- **归属**：`compiler/src/verify/decl_check/` 的 `impl` 目标合一与诊断打印（诊断里两个目标显示成同一串文字）
- **运行违例**：否（误拒）
- **现象**：`impl W<fn(i64) -> i64>` 与 `impl W<fn(mut i64) -> i64>`，或与 `impl W<fn(i64) -> i64 ! E1>`，是不同的目标类型，各自提供同名方法应当允许；实测报“目标 `W<fn(i64) -> i64>` 与 `W<fn(i64) -> i64>` 重叠”
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn --fn main`（期望零诊断，实得 `E0317`）
- **修法 / 关闭条件**：合一时比较 `paramModes` 与错误域，诊断打印补全这两项；补模态、有无错误域、不同错误域三组正例后关闭
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 登记）
  - → 迁回 `develop`（2026-12-16 `agy-code` 于 `T-20261216-front-r0-ledger-stdmath` 迁回台账与复现探针，当前基线实测复现）
  - → 本单范围已验收（报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md），条目仍开放（2026-12-16 `claude-acceptance`：只验收台账与探针迁回，待验树与 merge-base `98c15314` 均复现）
  - → **已修，待独立验收**（2026-12-17 `agy-code` 于 `T-20261216-d495-fn-type-impl-overlap` 根本解决：在中性层 `sema/type_subst.ts` 建立单一真值 `canonicalErrorSpecKey` / `fnParamModesEqual` / `formatFnErrorSuffix`，贯通 `decl_check/impl_pat.ts`、`ctfe.ts#showType`、`compat.ts`、`context.ts`、`decl_index.ts`、`surface_ast.ts#implEntityKey`、`type_id.ts`、`lower/layout.ts`、`lower/mono.ts`、`c99/context.ts`+`emit_call.ts` 与 `jrt` 侧 `fnDictHead`/`matchRPat`；补齐 `E0317-P11..P13`、`E0317-N52..N56`、`tests/c99/d495_fn_type_impl_overlap_tests.ts`（接入 E49 `T25`）与 `c99_diff.ts` `G5:D495-fn-type-impl-overlap`）
  - → **返工已修，待独立验收**（2026-12-17 `agy-code` 于 `T-20261216-d495-fn-type-impl-overlap` 返工根治 F1–F4：统一 `formatFnParamKey`（`mut:`/`own:` 冒号分隔）消除 `fn(mut []i64)` 与 `fn(mut ([]i64))` 六处键撞车；`type_subst.ts#canonicalImplPairKey` 按 `declKey` + 别名展开重构 `.jni`/`.jn` 配对实体键（未改 `blueprint_signature.ts`）；`ctfe.ts#showType` 补齐 `TypeDyn` 并对 `mut` 模态下切片/`dyn` 套括号；补齐 `E0317-P14..P15`、`E0104-N3..N4`、`E0104-P4`、`E0211-N143`、`E0201-N93` 7 条语料并将 `d495_fn_type_impl_overlap_tests.ts` 扩至 9 项）
  - → **返工 2 已修，待独立验收**（2026-12-17 `agy-code` 按 Q1 选 A 并在本单根治 `D514`，同步逐一排查修齐 `normPatternKey`、`user_eq.ts#serializeTypeExprKey`、`bound_alias.ts`、`type_id.ts#layoutInstKey`、`predicates.ts#predInstKey`、`context.ts#tyNoteKey`、`decl_index.ts#assocBoundKey`、`layout.ts#fallbackTypeKey`，并将 `d495_fn_type_impl_overlap_tests.ts` 扩至 11 项锁住 `D514` 及 `W5`/`W6`）
  - → **已验收（根本，报告 2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md）**（2026-12-18 `claude-acceptance`）

### D496

> **Trait 方法的常量泛型形参在 `impl` 侧改名后，继承的契约仍引用旧名，程序通过检查却不可执行**

- **来源**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 第 4 轮复核，报告 `2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework2.md`（位于暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），探针 `b04_trait_contract_const_rename`；在 merge-base `07e5ac1d` 的基线副本上实测复现，不是该单引入
- **归属**：`compiler/src/sema/type_subst.ts` 的 `buildTraitContractRebindOptions`（方法级常量形参只进 `typeParams`，没有进 `paramRename`，契约里值位置的名字因此没改）
- **运行违例**：否（失败关闭）
- **现象**：`trait Tr { fn f<const A: isize>(self) -> isize requires A > 5 }`，`impl` 写 `fn f<const B: isize>`。`s.f<9>()` 应当通过；实测 `check` 零诊断，`jrt` 报“未定义的名字 `A`”，C99 报 `UNRESOLVED_IDENT`。两侧同名的对照程序正常
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn --fn main`（期望通过，实得不可执行）
- **修法 / 关闭条件**：与 `@spin fn` 配对契约的重绑定（`buildPairedFnContractRebindOptions`）同口径，把常量形参同时写入 `paramRename`；补改名、互换名双后端用例后关闭。由 `S3-Spin-4` 返工 3 实施方发现，用户 Q5 裁定不扩入该单
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 登记）
  - → 迁回 `develop`（2026-12-16 `agy-code` 于 `T-20261216-front-r0-ledger-stdmath` 迁回台账与复现探针，当前基线实测复现）
  - → 本单范围已验收（报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md），条目仍开放（2026-12-16 `claude-acceptance`：只验收台账与探针迁回，待验树与 merge-base `98c15314` 均复现）
  - → **已修，待独立验收**（2026-12-18 `agy-code` 于 `T-20261216-d496-trait-const-param-rebind` 根本解决：在 `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 与 `rebindTraitContractExpr` 按外到内作用域序将 Trait 级与方法级 `const` 泛型形参同步写入 `paramRename` / `constExprSubst`，以单张词法映射做并行单遍查表替换（覆盖改名、双参互换、三参轮换、Trait 级字面量/模块常量/改名 `impl` 形参/复合表达式、交叉互换、`requires`/`else`/`ensures`，尊重局部阴影并保护结构体字段名与模块 `declKey`）；补齐 `tests/c99/d496_trait_const_param_rebind_tests.ts`（接入 E49 `T26`）、E50 `G5:D496-trait-const-param-rebind` 与 `E0507-P9..P10`/`E0507-N3..N4`/`E0508-N3..N4`）
  - → **返工已修，待独立验收**（2026-12-18 `agy-code` 于 `T-20261216-d496-trait-const-param-rebind` 返工根治 `R1`/`R2`：`rebindTraitContractExpr` 替换常量表达式替身时逐点深拷贝独立子树（`cloneAstTree`）消除 C99 `GC_EXPR_DUPLICATE_EMIT`；在全部 10 类局部绑定入口（`val`/`var`/`match`/记录模式简写/`if is`/`guard is`/`while is`/`for`/`catch`/闭包形参与显式捕获项）经统一 `enterBinders` + `rwCondWithIsBinds` 执行捕获规避 α-重命名，常量形参与值形参同处修复；将 `d496_trait_const_param_rebind_tests.ts` 扩至 10 项补齐多引深拷贝、全绑定捕获规避、非 `isize` 字面量保型与 `coerce` 继承锁，81 格验收探针计分格 69/69 全部符合）
  - → **已验收（根本，报告 2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md）**（2026-12-18 `claude-acceptance`）

### D497

> **`.jni` / `.jn` 签名比对的类型序列化有歧义，`[]? T` 与 `[](T?)` 不报 `E0114`**

- **来源**：`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 第 4 轮复核，报告 `2026-12-16_s3_spin_4_spin_fn_for_spun_pipeline_acceptance_rework2.md`（位于暂停分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），探针 `b05_signature_nullable_slice`；在 merge-base `07e5ac1d` 的基线副本上实测复现，不是该单引入
- **归属**：`compiler/src/frontend/blueprint_signature.ts` 的 `ser`（`TypeNullable` / `TypeSlice` / `TypeArray` / `TypeRef` 等复合类型不加括号）
- **运行违例**：是（调用方按可空切片传值，实现按元素可空读取：`jrt` 报 illtyped，C99 取到错误的值）
- **现象**：`.jni` 写 `pub fn f(x: []? i64) -> i64`，`.jn` 写 `pub fn f(x: [](i64?)) -> i64`，应报 `E0114`，实测 `check` 零诊断；对照 `[]i64` 与 `[](i64?)` 正常报 `E0114`
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-16_baseline_d493_d497_probes/b05_signature_nullable_slice/b05_signature_nullable_slice.jn --fn main`（期望 `E0114`，实得零诊断）
- **修法 / 关闭条件**：复合类型序列化时加括号，与 `canonicalImplTargetKey` 在 `S3-Spin-4` 返工 3 的改法同口径；逐类补“可空在内 / 在外”成对反例后关闭。由 `S3-Spin-4` 返工 3 实施方发现，用户 Q5 裁定不扩入该单
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 登记）
  - → 迁回 `develop`（2026-12-16 `agy-code` 于 `T-20261216-front-r0-ledger-stdmath` 迁回台账与复现探针，当前基线实测复现）
  - → 本单范围已验收（报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md），条目仍开放（2026-12-16 `claude-acceptance`：只验收台账与探针迁回，待验树与 merge-base `98c15314` 均复现）
  - → **已修，待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-2-r05-checks-d497` 根本解决：在 `compiler/src/frontend/blueprint_signature.ts#ser` 对 `TypeNullable`/`TypeRef`/`TypeArray`/`TypeSlice`/`TypeDyn`/`TypeTuple`/`TypeFn`/`TypeResult` 全部复合类型括号化并全程透传 `(env, seen)`，补齐 `E0114-N65..N72` 与 `syntax_tests.ts` 专项锁；`b05_signature_nullable_slice` 实测由零诊断变为精准报 `E0114`）
  - → **已验收（根本，报告 2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md）**（2026-12-17 `claude-acceptance`）

### D498

> **配对模块双侧检查时，未被本遍 `[core, ...coreBps]` 覆盖的入口 `.jn` 函数体无 `instByPos`，`effect_inferencer.ts` 误按缺失 `tyMapping` 触发 FC-5 假报 `E0204`**

- **来源**：`T-20261216-front-r1-1-pkg-jni-stubs` 实施期 `verify` 实测（`E49` T12 `p1a_lower_tests` → `E0204-P32/sub.jn`）及 525 例对拍（`E0506-P2/case.jn`）；基线既有缺陷（此前因该两文件无配对 `.jni` 未触发 `checkPairedSide`）
- **归属**：`compiler/src/verify/effect_inferencer.ts`（`applyNodeDropFacts` 已以 `sigma.entry.covered(body.span)` 跳过未覆盖入口函数体，但 `backfillEntryInst`、`instantiateDropCalls` 与 `linkTraitDefault` 遗漏同一守卫）
- **运行违例**：否（保守误拒：对无副作用的纯 `Cell<i64>` 算符调用或无钩子 `WP` 继承默认体假报 `E0204_EFFECT_GRANT_VIOLATION`）
- **现象**：对配对模块运行 `jenny check sub.jn`（经 `check_file.ts#checkPairedSide` 复查 `sub.jni`）或直接运行 `jenny check sub.jni` 时，`.jni` 遍的 `instByPos` 不含 `.jn` 函数体内的 `inst.call`/`inst.opCall`；`inferEffects` 仍对 `pkg.entry` 的 `.jn` 函数体执行 `instantiateDropCalls`，命中 `mapped === undefined` 后走 FC-5 保守展开 `eff.any = true`，将同包依赖中无关类型（如 `lib.io.Res.drop`）的 `IO` 副作用错误归罪于 `sub.jn:7:24`（`a + b`）
- **复现**：`cd compiler && node src/jenny.ts check tests/spec_corpus/E0204/E0204-P32/sub.jn` 与 `sub.jni`（修复前双方向均报 `E0204`，`E49` T12 `p1a_lower_tests` 62/63 失败）
- **修法 / 关闭条件**：在 `compiler/src/verify/effect_inferencer.ts` 抽取单一守卫 `isUncoveredEntryNode(node, sigma)`，统一对齐 `applyNodeDropFacts`、`backfillEntryInst`、`instantiateDropCalls` 与 `linkTraitDefault` 对未覆盖入口函数体的跳过口径（覆盖该体的 `.jn` 遍照常以完整 `instByPos` 检查并保留真实 FC-5 兜底）；在 `compiler/tests/sema/dropeff_tests.ts` 补齐泛型算符与 trait 默认体双方向（`.jn` / `.jni`）正反例回归锁，全量回归与撤回变异通过后关闭；【返工补充】为保证 `EffectReport` 的两个消费方均消费完整效果集，在 `compiler/src/sema/check.ts#checkModuleReport` 顺带记录带默认方法体且含规约的配对 `coreBps`（`bpSpecTargets`），在 `.jn` 遍 `inferEffects` 产出完整效果集后对 `core` 与 `bpSpecTargets` 一并执行 `checkSpecPurity`，并清理 `effect_inferencer.ts` 中 `backfillEntryInst` 与 `linkTraitDefault` 两处冗余守卫（仅保留 `applyNodeDropFacts` 与 `instantiateDropCalls` 两处实效守卫）。效果集两消费方分工：① `E0204`/`E0506`（效果配额/掩码）：由覆盖 `.jn` 函数体与 `.jni` trait 默认体的 `.jn` 遍以完整 `entryFacts` + `instByPos` 负责，`.jni` 遍对未覆盖 `.jn` 体跳过析构事实与泛型析构实例化、不触发假 FC-5；② `E0801`（规约纯度）：`.jn` 自身规约由 `.jn` 遍查 `core`，配对 `.jni` trait 默认体规约由 `.jn` 遍用同一完整效果集查 `bpSpecTargets`（`.jni` 遍仍查 `core` 负责独立蓝图及非效果类纯度错误，重复跨文件 `E0801` 由 `check_file.ts#recordSemaDiag` 去重）；【返工 2 结构修法（Q2=A）】删除上述仅覆盖 trait 默认体的 `bpSpecTargets` 补查，改为在 `compiler/src/sema/check.ts#checkModuleReport` 增加 `deferSpecPurity` 选项并回传 `runSpecPurity(overrideEffects?)` 闭包，由 `compiler/src/check_file.ts#runFrontendCore` 将全部 `.jni` 围栏段（`jenny_decl` 与 `jenny_test`）的规约纯度检查统一推迟至 `.jn`/`.jni` 两侧查完后，以 `.jn` 遍产出的完整 `jnEffects` 统一执行（无配对 `.jn` 或 `.jn` 阻断时自动退回该 `.jni` 段自身效果集），`H01`～`H06`、`H08`～`H14` 全符合
- **状态轨迹**：
  - 开放（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 实测发现并依 `ledger_seq.ts alloc` 领号；用户决策 Q1 选 A 批准随本单根治）
  - → **已修，待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 在 `compiler/src/verify/effect_inferencer.ts` 统一 `isUncoveredEntryNode` 根本解决，补齐 `dropeff_tests.ts` 双方向正反例锁）
  - → **返工闭合 F1，待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 返工：在 `compiler/src/sema/check.ts#checkModuleReport` 对配对 `coreBps` 规约用本遍完整效果集执行 `checkSpecPurity`，移除 `effect_inferencer.ts` 两处冗余守卫，补齐 `dropeff_tests.ts` `D498/D499 返工锁` 锁定 `H01`/`H02`/`H06` 双入口对称；`H01`～`H06` 全符合）
  - → **返工 2 结构修法（Q2=A），待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 返工 2：删除 `bpSpecTargets`，改在 `sema/check.ts` + `check_file.ts` 将 `.jni` 各段（`jenny_decl` 与 `jenny_test`）规约纯度检查推迟至两侧查完后统一消费 `.jn` 遍完整 `EffectReport`，补齐 `H10`～`H12` 常驻锁与撤回变异；`H01`～`H06`、`H08`～`H14` 全符合）
  - → **已验收（根本，报告 2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md）**

### D499

> **`.jni` 内 trait 默认体的循环规约调用 `.jn` 实现的函数时，该函数的非泛型析构点效果不可见，漏报 `E0801`**

- **来源**：[`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md) 探针 `H06_jni_spec_hook_only`；merge-base `4999cbd3` 基线副本同样零诊断
- **归属**：`compiler/src/sema/check.ts`（`checkSpecPurity` 只传 `core`，`.jni` 的循环规约只在 `.jni` 遍检查）与 `compiler/src/verify/effect_inferencer.ts#applyNodeDropFacts`（`.jni` 遍对未覆盖的 `.jn` 体不计析构点事实）
- **运行违例**：否（规约纯度漏报；不产生内存不安全）
- **现象**：`.jni` 的 trait 默认体写 `while i < n invariant pred(i)`，`pred` 的 `.jn` 体持有带 `IO` 析构钩子的 `Res`。按 `R04 §5.4` 与 `R05 §2.2`，`pred` 的 `EffectSummary` 非空，应报 `E0801`，实际零诊断
- **复现**：`node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`，看 `H06` 行
- **修法 / 关闭条件**：规约纯度检查必须消费完整的效果集（例如由覆盖 `.jn` 体的一遍连同 `coreBps` 的规约一起检查）；`H06` 从 `case.jn`、`case.jni` 两个入口均报 `E0801`，`H02` 保持零诊断；【返工 2 结构修法（Q2=A）】在 `compiler/src/sema/check.ts#checkModuleReport` + `compiler/src/check_file.ts#runFrontendCore` 将全部 `.jni` 围栏段（`jenny_decl` 与 `jenny_test`）的规约纯度检查统一推迟至两侧查完后消费 `.jn` 遍完整 `EffectReport`，同步闭合 `H06`（`jenny_decl` 默认体）与 `H12`（`jenny_test` 测试块）两处同源漏报，`H02`/`H11` 保持零诊断
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 验收发现，基线既有；与该单引入的 `E0801` 回归（`H01`、`H03`～`H05`）是同一消费点，建议随返工一并闭合）
  - → **已修，待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 返工随 `D498` 同触点根本修复：`compiler/src/sema/check.ts#checkModuleReport` 在 `.jn` 遍用完整效果集对配对 `coreBps` 执行 `checkSpecPurity`，`H06` 双入口均报 `E0801`、`H02` 零诊断，已写入 `compiler/tests/sema/dropeff_tests.ts` `D498/D499 返工锁`）
  - → **返工 2 补齐 `jenny_test` 位置（`H12`），待独立验收**（2026-12-16 `agy-code` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 返工 2 按 Q2=A 结构修法：删除 `bpSpecTargets`，改在 `check_file.ts` 推迟全部 `.jni` 段规约纯度检查至两侧查完后统一消费 `.jn` 遍完整 `EffectReport`，`H06` 与 `H12` 双入口均报 `E0801`、`H02`/`H11` 零诊断，已扩充写入 `dropeff_tests.ts` `D498/D499 返工锁`）
  - → **已验收（根本，报告 2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md）**

### D500

> **`.jn` 内循环规约调用本模块已在 `.jni` 声明的 `pub` 函数时查不到该函数的效果集，漏报 `E0801`**

- **来源**：[`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md) 探针 `H07_jn_spec_paired_callee`（对照 `H08_jn_spec_private_callee`）；merge-base `4999cbd3` 基线副本同样零诊断
- **归属**：`compiler/src/verify/spec_purity.ts`（`effectTagsOf` 按 `FnDecl` 对象或声明位置查效果集；`module/package.ts#mergePairedAst` 合并出的函数声明沿用 `.jni` 侧位置，`.jn` 遍的被调声明是 `.jn` 侧位置，两个键都对不上时按“无记录”放行）
- **运行违例**：否（规约纯度漏报；不产生内存不安全）
- **现象**：配对模块的 `pub fn pred` 直接调用 `io.println`，同一 `.jn` 内 `while i < n invariant pred(i)` 零诊断；把 `pred` 改成私有（`H08`）立即报 `E0801`。包内模块补齐 `.jni` 后，这种写法更常见
- **复现**：`node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`，看 `H07`、`H08` 行
- **修法 / 关闭条件**：效果集按声明身份查询（配对两侧归到同一键），查不到时失败关闭而不是放行；`H07` 两个入口均报 `E0801`，补入规范语料
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 验收发现，基线既有、与该单根因独立）

### D501

> **循环规约内直接调用泛型函数并给出带析构钩子的类型实参时，实例化后的析构效果不计入，漏报 `E0801`**

- **来源**：[`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md) 探针 `H15_jn_spec_generic_direct`；merge-base `4999cbd3` 基线副本同样零诊断
- **归属**：`compiler/src/verify/spec_purity.ts`（`checkFnDeclPure` 只读取 `EffectReport.sets`；依赖类型形参的析构效果记在 `EffectReport.dropCalls`，没有按调用点实参实例化）
- **运行违例**：否（规约纯度漏报；规约在运行期擦除，不产生内存不安全）
- **现象**：`lib.scratch<T>` 内有 `Vec<T>` 局部量，`Res` 的析构钩子有 `IO`。`.jn` 内 `while i < n invariant scratch<Res>(i) >= 0` 零诊断；把同一调用包进普通函数再由规约调用（`H01`）则应报 `E0801`
- **复现**：`node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`，看 `H15` 行
- **修法 / 关闭条件**：规约纯度检查对泛型被调按调用点实参实例化 `dropCalls` 后再判空；`H15` 两个入口均报 `E0801`，实参为 `i64` 的对照保持零诊断，补入规范语料
- **状态轨迹**：
  - 开放（2026-12-16 `claude-acceptance` 于 `T-20261216-front-r1-1-pkg-jni-stubs` 返工复核发现，基线既有、与该单根因独立）
  - → 现象补充，仍开放（2026-12-19 `claude-acceptance` 于 `T-20261219-front-r2p-impl-provider-table` 首轮验收，报告 [`2026-12-19_front_r2p_impl_provider_table_acceptance.md`](../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md) 探针 `H16`、`H45`）：不限析构效果，规约直接调用泛型函数时，约束方法或约束算符按实参解析出的 `IO` 也漏计；包进普通函数再调用（`H46`）正常报 `E0801`；merge-base `45dbc1fa` 同样复现

### D502

> **经类型别名作类型头调用关联函数（`type A = S; A.f(a)`、`type BB = Bx<bool>; BB.f(a)`）时不做所有权检查：漏写 `own` / `mut`、移交后再用、返回视图逃逸都零诊断**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance.md`](../tests/2026-12-17_d494_alias_head_args_acceptance.md) 探针 `S01`、`S03`、`S05`、`S07`、`S11`、`S14`、`S15`、`H25`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/verify/borrow_cfg/types.ts` 的 `assocFnCandidate`：拿别名原名查按底层宿主名建键的 `methodSigs`，查不到即返回 `null`，调用方按无签名放行
- **运行违例**：是（`check` 接受，`jrt` 报 `READ_MOVED` / `STALE_REF`）
- **现象**：`impl Bx<bool> { pub fn f(own x: Vec<i64>) -> i64 }`、`type BB = Bx<bool>`，`BB.f(own a)` 之后读 `a[0]` 零诊断；`f(x: []i64) -> []i64` 经 `BB.f` 返回局部 `Vec` 的切片零诊断。写成裸头 `Bx.f` 分别报 `E0211`（漏写 `own`）与 `E0207`。非泛型别名 `type A = S` 同样漏检。本单关闭 `D454` 后，泛型 `impl` 与不相交 `impl` 形态由基线的误拒变为同样漏检（报告 F1，计入该单返工）
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `S01`、`S03`、`S05`、`S07`、`S11`、`S14`、`S15`、`H25` 行
- **修法 / 关闭条件**：在 `assocFnCandidate` 唯一入口展开宿主别名或按 `implId` 取签名，取不到签名时失败关闭；上列探针全部报对应诊断并补入规范语料
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 独立验收发现，基线既有；同一修复点上由本单新放行的形态计入该单返工 F1）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 F1 根本修复：`verify/borrow_cfg/types.ts#assocFnCandidate` 唯一入口展开宿主别名（含嵌套、泛型、跨模块、非名义别名）并按 `implId` 精准选定 `impl`，`ownership/context.ts#variantPayload` 同步展开枚举别名，`ownership/call.ts` 对已解析类型头缺失签名时失败关闭记录 `capability` 跳过；探针 `S01`～`S17`、`H04`～`H06`、`H25` 全过并补入 `E0211-N135`/`N136`、`E0201-N90`、`E0106-N117`、`E0207-N94`、`E0202-N163` 规范语料，自检通过，待独立验收）
  - → 复核未通过，仍开放（2026-12-17 `claude-acceptance`，[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md)：首轮探针全部修好；目标含常量泛型、`isize`、`heap` 且有多个 `impl` 时仍漏检，探针 `R_constg_*`、`R_constK_*`、`R_isize_*`、`R_heap_*`，根因见 `D506`）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 2 按 Q1=A 彻底根治：`borrow_cfg/build.ts` 统一复用 `computeImplId` 并加 `implIdOf` 逐条守卫，删去 `coreImplId` 与 `implIdMatches` 正则归一；`assocFnCandidate` 失配 `implId` 不退回且由 `ownership/call.ts` 报 `E0348`；探针 `R_*`（含常量泛型/`isize`/`heap`）与首轮探针全部通过并补齐规范语料 `E0211-N137`～`N140`、`E0201-N91`、`E0207-N95`～`N97`，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D503

> **包内两个模块（或入口与依赖模块）有同名类型时，`jrt` 找不到其方法实现体或结构体，报 `unrunnable`“外部蓝图方法 `S~pk·a.f` 无实现体” / “未知的结构体 `S`”；`check` 零诊断，C99 正常**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance.md`](../tests/2026-12-17_d494_alias_head_args_acceptance.md) 探针 `H41`、`J01`、`J02`（对照 `J03`）；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/backend/js/gen.ts` 的类型与 `impl` 归属解析（同名类型跨模块时归属失败，具体分支待定位）
- **运行违例**：否（失败关闭）
- **现象**：`pk.a` 与 `pk.b` 各有 `pub struct S` 和关联函数，入口调用 `a.S.f()` 时 `jrt` 不可执行；把其中一个类型改名（`J03`）即通过。与别名无关，裸头同样复现；与 `D319`（向下转型模式不命中）现象不同
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `H41`、`J01`、`J02`（对照 `J03`） 行
- **修法 / 关闭条件**：`jrt` 按声明身份归属类型与 `impl`；`J01`、`J02`、`H41` 双端通过并补入回归
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 独立验收发现，基线既有、与该单根因独立）

### D504

> **常量求值位调用实例 `const fn` 时按裸头名取方法体：`impl Bx<bool>` 与 `impl Bx<i64>` 各有 `const fn m(self)`，`const K: isize = Bx<bool> { v: true }.m()` 会取到另一个 `impl` 的返回值，双后端一致地错**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance.md`](../tests/2026-12-17_d494_alias_head_args_acceptance.md) 探针 `K07`、`K08`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/verify/decl_check/ctfe.ts` 与 `compiler/src/sema/const_eval.ts` 的 `lookupConstMethod`：入参只有宿主名，查按裸头建键的扁平表，先登记者胜出
- **运行违例**：否（结果错误，不产生内存违例）
- **现象**：两个不相交 `impl` 的 `m` 分别返回 2 和 3，顶层常量 `K`、`K2` 中总有一个取错，`check` 零诊断，运行期断言在 `jrt` 与 C99 均失败；`impl` 顺序对调后出错的一方随之对调
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `K07`、`K08` 行
- **修法 / 关闭条件**：`lookupConstMethod` 按接收者的完整类型选 `impl`，不唯一时失败关闭；`K07`、`K08` 双端通过并补入回归
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 独立验收发现，基线既有；静态别名头形态由该单新放行，计入返工 F2）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 F2 同源自然覆盖：`lookupConstMethod` 新增完整宿主类型参数，在 `verify/decl_check/ctfe.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts` 统一按完整目标类型经 `pickMatchingImplDecl(..., { strictMatch: true })` 选 `impl`，`RtVal` 结构体与枚举保留具体 `typeExpr` 供实例 `const fn` 透传接收者完整类型；探针 `K03`、`K04`、`K07`、`K08` 双端全过并补入 `E0339-P70`、`d494_alias_head_args_tests` Case 8 与 `E50` 差分，自检通过，待独立验收）
  - → 复核未通过，仍开放（2026-12-17 `claude-acceptance`，[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md)：`K07`、`K08` 已通过；接收者由省略类型实参的构造得来时仍静默取错值，探针 `I03`）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 2 闭环：`ctfe.ts` / `sema/const_eval.ts` / `sema/spin_prune.ts` 三处 `lookupConstMethod` 遇不带实参的泛型宿主且有多个 `impl` 时失败关闭（不再跳过多 `impl` 检查落入旧扁平表），并经 `const_eval.ts#coerceToExpected` 为参数/局部绑定透传具体泛型 `typeExpr`；探针 `K07`、`K08` 与 `I03` 双端全过，并补 `d494_alias_head_args_tests` Case 10 锁定 W5/W6 与裸宿主多 `impl` 失败关闭，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D505

> **裸头读泛型 `impl` 的关联常量（`impl<T> Bx<T> { pub const C: i64 = 11 }`，`Bx.C`）时 `jrt` 报 `unrunnable`“未定义的名字 `Bx`”；`check` 零诊断，C99 正常**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance.md`](../tests/2026-12-17_d494_alias_head_args_acceptance.md) 探针 `C07`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/backend/js/gen.ts` 的 `staticPath`：裸头没有实参，检查器不写 `implId`，兜底只处理带实参的类型头与非泛型 `impl`
- **运行违例**：否（失败关闭）
- **现象**：经别名头 `B.C` / `My.C` 访问同一常量已由 `T-20261216-d494-alias-head-args` 修好，裸头 `Bx.C` 仍不可执行
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `C07` 行
- **修法 / 关闭条件**：裸头唯一候选为泛型 `impl` 时双端结论一致（常量值不依赖 `T` 时可执行；依赖时由检查器拒绝）；`C07` 补入回归
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 独立验收发现，基线既有，不在该单范围内）

### D506

> **所有权侧与检查器各用一套写法拼 `implId`，目标含常量泛型、`isize` 或 `heap` 时对不上：多个 `impl` 提供同名关联函数时取错签名或取不到签名，漏掉 `own` / `mut` / 返回视图检查**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md) 探针 `T01`、`T02`、`T03`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/verify/borrow_cfg/build.ts` 的 `serCore` 与 `compiler/src/verify/decl_check/impl_pat.ts` 的 `serPat` 写法不同（常量实参 `#4` / `##4`、`isize` 是否归一、`*T` / `heap T`）；`assocFnCandidate` 对不上时退回其他候选或返回 `null`
- **运行违例**：是（`check` 接受，`jrt` 报 `READ_MOVED`，C99 加 ASan 报 `heap-use-after-free`）
- **现象**：`impl Bx<8>` 的 `f` 形参只读、`impl Bx<4>` 的 `f` 形参为 `own`，`val b: Bx<4> = Bx.f(own a)` 之后读 `a[0]` 零诊断。不经别名即可触发
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `T01`、`T02`、`T03` 行
- **修法 / 关闭条件**：两侧共用同一个 `implId` 序列化入口；有 `implId` 却找不到签名时报诊断，不退回其他候选；`T01`～`T03` 与 `R_*` 各格符合期望并补入规范语料
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 返工复核发现，基线既有；经别名头新放行的形态计入该单 F4）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 2 按 Q1=A 根本修复：`verify/borrow_cfg/build.ts` 删除 `coreImplId` 改用中立层 `computeImplId` 并内置与 `decl_check#implIdOf` 逐条比对守卫（覆盖 `TypeDyn`/表达式结构键，64/32 位全等），`borrow_cfg/types.ts` 删除 `implIdMatches` 正则归一且有 `implId` 失配时不再退回其他候选，`ownership/call.ts` 必报 `E0348`；探针 `T01`～`T03` 与 `R_*` 全部通过并补齐规范语料 `E0106-N118`、`E0211-N137`～`N141`、`E0201-N91`～`N92`、`E0207-N95`～`N97` 及 Case 11 守卫，自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D507

> **经枚举别名构造变体时视图来源判定失效：`type OV = Op<[]i64>` 后 `return OV.Yes(a.as_slice())` 返回局部视图零诊断；无载荷变体 `OV.No` 反而误报 `E0207`**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md) 探针 `E02`、`E04`（对照 `E03`）；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/verify/ownership/origin.ts` 三处 `model.enums.get(...)` 直接用路径里的别名原名查表
- **运行违例**：是（`check` 接受，`jrt` 报 `STALE_REF`，C99 加 ASan 报 `heap-use-after-free`）
- **现象**：同一程序写裸头 `Op.Yes(...)` 正确报 `E0207`，换成别名头即零诊断
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `E02`、`E04`（对照 `E03`） 行
- **修法 / 关闭条件**：枚举查表经 `resolveBcAssocOwner` 展开别名；`E02` 报 `E0207`、`E04` 零诊断，补入规范语料
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 返工复核发现，基线既有）
  - → 待验收（2026-12-17 `agy-code` 于 `T-20261216-d494-alias-head-args` 返工 2 按 Q1=A 根本修复：`verify/ownership/origin.ts` 三处枚举查表（`loanOf`、`originOf` 调用、`originOf` 单元变体）统一经 `resolveBcAssocOwner` 展开别名；探针 `E02` 报 `E0207`、`E04` 零诊断双端通过，并补入规范语料 `E0207-N98`、`E0207-P43`、`E0202-N164`（及 `E01` 对应 `E0211-N142` 锁 W3），自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-17_d494_alias_head_args_acceptance_rework3.md）**（2026-12-17 `claude-acceptance`）

### D508

> **常量求值位调用 `const fn` 的两种误拒：经泛型别名头（`type My<T> = Bx<T>; My.cf()`）调用，以及顶层常量作接收者（`const B: S = …; const K = B.m()`），都报 `E0355`“未标记为 `const fn`”**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md) 探针 `F02`、`F03`、`F04`、`F05`、`I04`、`I05`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/sema/const_eval.ts` 的 `evalCallExprRt`：静态宿主解析只展开无形参别名；标识符接收者未按顶层常量求值，落到内建方法分支
- **运行违例**：否（保守误拒）
- **现象**：同一函数在运行期位置调用正常；非泛型类型的常量接收者（`I05`）也会触发。诊断文案说函数未标记 `const fn`，与实际不符
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `F02`、`F03`、`F04`、`F05`、`I04`、`I05` 行
- **修法 / 关闭条件**：两种形态按被调函数的实际声明求值；上列探针双端通过并补入回归
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 返工复核发现，基线既有、与该单根因独立）
  - → 补充形态，仍开放（2026-12-17 `claude-acceptance`，[`2026-12-17_d494_alias_head_args_acceptance_rework2.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md)：可空包装的接收者同样误拒，探针 `K19`、`K30`，基线既有；另外 `D504` 改为失败关闭后，多个 `impl` 且构造省略类型实参时也报同一条“未标记为 `const fn`”，文案与实际原因不符，探针 `K20`～`K22`）

### D509

> **泛型结构体的常量（顶层、关联、模块限定）作接收者调用实例方法时，`jrt` 报 `illtyped`“未定义的方法 `rec.m`”；`check` 零诊断，C99 正常**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework2.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md) 探针 `Z01`～`Z06`、`C02`、`W01`、`W02`、`W04`、`W10`；merge-base `58863233` 基线副本同样复现
- **归属**：`jrt` 侧常量值的类型信息；先绑定局部（`val d: Bx<bool> = BB.D; d.m()`，`Z05`）同样失败，非泛型结构体（`Y_assocconst_single`）正常。具体位置待定位
- **运行违例**：否（`jrt` 不可执行，非内存违例）
- **现象**：`const G: Bx<bool> = Bx<bool> { v: 2 }`，`G.m()` 在 `jrt` 报未定义的方法，C99 返回正确值
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `Z01`～`Z06`、`C02`、`W01`、`W02`、`W04`、`W10` 行
- **修法 / 关闭条件**：`jrt` 能按常量的完整类型找到实例方法；上列探针双端通过并补入双后端差分
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 第 2 次返工复核发现，基线既有、与该单根因独立）

### D510

> **常量泛型实参为负数（`Bx<-4>`）时 C99 报 `MONO_UNRESOLVED_CONST_ARG`；`check` 零诊断，`jrt` 正常**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework2.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md) 探针 `Y_cneg_inst`、`Y_cneg_single`、`Y_cneg_bare`、`Y_cneg_expected`、`B_cneg_ok`；merge-base `58863233` 基线副本同样复现
- **归属**：`compiler/src/backend/lower/mono.ts` 的常量泛型实参求值
- **运行违例**：否（C99 失败关闭）
- **现象**：`struct Bx<const N: isize>`、`impl Bx<-4> { pub fn m(self) … }`，实例方法、裸头与别名头调用都触发
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `Y_cneg_inst`、`Y_cneg_single`、`Y_cneg_bare`、`Y_cneg_expected`、`B_cneg_ok` 行
- **修法 / 关闭条件**：负数常量实参按值求值；上列探针双端通过并补入双后端差分
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 第 2 次返工复核发现，基线既有、与该单根因独立）

### D511

> **布尔常量泛型（`struct Bx<const N: bool>`）支持不全：`val b: Bx<true> = Bx<true> { … }` 与返回位误报 `E0345`；关联函数调用 `check` 零诊断而 C99 报 `UNKNOWN_STATIC_CALL`**

- **来源**：[`2026-12-17_d494_alias_head_args_acceptance_rework2.md`](../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md) 探针 `Y_cbool_inst`、`Y_cbool_expected`、`Y_cbool_single`、`Y_cbool_bare`、`B_cbool_ok`；merge-base `58863233` 基线副本同样复现
- **归属**：检查器的类型相等判断与 C99 的关联函数查找；具体位置待定位
- **运行违例**：否（保守误拒与 C99 失败关闭）
- **现象**：`R03 §3.3` 第 4 条允许 `bool`、`char` 作常量形参类型，声明处也不报错，但两个相同的 `Bx<true>` 被判为不同类型。`char` 未实测
- **复现**：`node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`，看 `Y_cbool_inst`、`Y_cbool_expected`、`Y_cbool_single`、`Y_cbool_bare`、`B_cbool_ok` 行
- **修法 / 关闭条件**：相同布尔值的实例判为同一类型，双后端可调用；上列探针双端通过并补入回归，同时补测 `char`
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d494-alias-head-args` 第 2 次返工复核发现，基线既有、与该单根因独立）

### D512

> **`jrt` 运行期选 `impl` 时不区分只读切片与可变切片、也不比较 `dyn` 目标，静默调到另一个 `impl`**

- **来源**：[`2026-12-17_d495_fn_type_impl_overlap_acceptance.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md) 探针 `K01`（切片）、`K02`（不同 trait 的 `heap dyn`）、`K03`（`mut dyn` 与只读 `dyn`）；merge-base `7bd61a86` 基线副本同样复现，不是该单引入
- **归属**：`compiler/runtime/jrt.ts` 的 `matchRPat`（只读切片模式同时接受 `[]` 与 `mut []`）；`compiler/src/backend/js/gen.ts` 的 `rpatCode`（`dyn` 等归入 `oth` 的目标一律发射成 `any` 模式，什么都能匹配）
- **运行违例**：否（未观察到内存违例；表现为返回值错误、双后端分叉）
- **现象**：`R03 §1.5` `IT-2` 要求 `impl` 只对匹配其目标的实例生效。上列两个目标互不重叠，`check` 零诊断、C99 分派正确，`jrt` 总是选中写在前面的 `impl`
- **复现**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=K0`，看 `K01`～`K03` 行的 `jrt=FAIL`
- **修法 / 关闭条件**：运行期模式精确比较切片可变性与 `dyn` 的 trait 身份和模式；剩余归入 `any` 的目标形态逐一列清，能区分的补齐，不能区分的失败关闭。`K01`～`K03` 双端通过，并补 `impl` 书写次序对调的用例后关闭
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d495-fn-type-impl-overlap` 独立验收发现，基线既有、与该单根因独立）
  - → **待验收（根本）**（2026-12-18 `agy-code` 于 `T-20261218-d512-jrt-rpat-slice-dyn` 根本修复：`jrt.ts#matchRPat` 精确匹配只读/可变切片并彻底移除 `any` 通配；`ImplPat`/`RPat` 新增一等 `dyn` 与 `res` 变体，单源抽取 `dynDictHead`/`refDictHead`/`resDictHead` 对齐 `rpatCode`/`dictCode`/`tsDictKeyOf`/`sampleDict`，未知形态失败关闭发 `{k:"never"}`；同步补齐 `type_subst.ts`/`type_id.ts`/`layout.ts` 对 `dyn` 泛型实参、`heap/gc mut dyn` 与 `TypeResult` 错误域区分；新增常驻双端套件 `d512_jrt_rpat_slice_dyn_tests.ts` 接入 `E49` T27，`K01`～`K03` 与 `R11a` 双端全绿）
  - → **已验收（根本，报告 2026-12-18_d512_jrt_rpat_slice_dyn_acceptance.md）**

### D513

> **`.jni` / `.jn` 的 `impl` 配对键按源码文字比较类型名，同一类型换写法就配不上**

- **来源**：[`2026-12-17_d495_fn_type_impl_overlap_acceptance.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md) 探针 `K04`；merge-base `7bd61a86` 基线副本同样复现。函数类型错误域位置的同类现象（探针 `P01`、`P10`）是该单引入的退步，由该单返工处理，不在本条
- **归属**：`compiler/src/frontend/surface_ast.ts` 的 `implEntityKey`（名字按源码路径拼接，不看声明身份与别名），消费方含 `verify/syntax_checker.ts`、`module/package.ts`、`verify/decl_check/decl_index.ts`
- **运行违例**：否（误拒）
- **现象**：`R05 §1` 规定 `impl` 按完整目标模式配对。`.jni` 写 `impl W<m.S1>`，`.jn` 经 `import pk.m.{S1}` 写 `impl W<S1>`，目标是同一类型；实测 `run` 报 `E0104`“没有函数体”
- **复现**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=K04 --verbose`
- **修法 / 关闭条件**：配对键改按声明身份（展开别名后）计算；`K04` 双端通过，并补类型别名写法的用例后关闭
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d495-fn-type-impl-overlap` 独立验收发现，基线既有）
  - → 本单范围已验收（报告 2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md），条目仍开放（2026-12-18 `claude-acceptance`：`D495` 返工改按声明身份配对后，`K04` 与别名写法 `Q05`、`Q22` 双端通过，`Q22` 已入常驻单测；`module/package.ts` 的合并仍用按文字的 `implEntityKey`，未见可观察问题，是否关闭留台账整理时定）
  - → **已修（根本解决），待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8`：删除 `module/package.ts#mergePairedAst` 及其源码文字 `implEntityKey` 合并与“规则 B”兜底，由 `module/canonical_merge.ts#buildCanonicalModule` 经 `canonicalImplPairKey + canonImplBoundsSuffix` 唯一语义合并；同步将 `verify/syntax_checker.ts#implOwner` 改为缺失 `Core ImplDecl` 时失败关闭抛错；新增 `canonical_module_tests.ts` #3 直接锁住跨模块限定/别名 `impl` 合并为唯一 `ImplDecl` 并保留 M10 私有关联 `const` 与 `mask`/`decreases`）
  - → **返工补全约束实参别名展开（根本解决），待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 1 处置 F2：统一 `sema/bound_alias.ts#canonImplBoundsSuffix` 与 `E0114` `tpKey` 口径，递归展开 `impl` 约束实参及错误域中的普通类型别名并按 `declKey` 比较；`E12`/`E12a` 与 D495 141 格探针（含 `R15`/`R18`/`S1a`/`S1b`/`S2a`/`S2b`）全部 0 不符，补锁 `canonical_module_tests.ts` #11）
  - → **返工 2 架构重验通过，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 提交 `0c9b09e0`：落地不变量 A/B 与 G1～G3 结构方案后重放 D495 141 格探针仍 0 不符，导出副本撤回变异 `Y8` 击杀）
  - → **返工 3 架构重验通过，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 提交 `f0d9f4cb1`：Q3 = A 单一提供者判定与双后端按已解析 `impl` 派发落地后，重放 D495 141 格探针仍 0 不符，主控 `verify` 52/52 全绿）
  - → **返工 4 复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 4 提交 `41bfac0a3`：主控 `verify` 52/52 全绿，重放 D495 141 格探针仍 0 不符）
  - → **返工 5 复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 提交 `1b11f0ee5`：主控 `verify` 52/52 全绿，重放 D495 141 格探针仍 0 不符）
  - → **已验收（根本，报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）**（2026-12-19 `claude-acceptance`）

### D514

> **蓝图契约查键不认函数类型，同名方法的 `requires` / `ensures` 串到别的 `impl` 上**

- **来源**：[`2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md) 探针 `Q15`（形参类型不同）、`Q18`（`Vec<heap fn …>` 内）；merge-base `7bd61a86` 基线副本同样复现。`Q01`、`Q02`、`Q17`（模态或错误域不同）在基线上报 `E0317`，经 `T-20261216-d495-fn-type-impl-overlap` 放行后命中同一缺陷
- **归属**：`compiler/src/sema/type_subst.ts` 的 `blueprintImplTargetKey`：没有 `TypeFn` 分支，函数类型实参一律变成 `?`，于是 `W<fn(i64) -> i64>` 与 `W<fn(bool) -> i64>` 的键都是 `W<?>.f`。`jrt`（`backend/js/gen.ts`）、C99（`backend/c99/context.ts`）与形式化验证（`fv/call_graph.ts`）共用这个键；形式化验证一侧只读了代码，未实测。`TypeDyn`、`TypeResult` 也落在同一个缺省分支，未实测
- **运行违例**：否（未观察到内存违例）；但契约检查丢失，违反 `R05 §1`“契约唯一定义于 `.jni`，自动织入函数入口与出口”
- **现象**：两个 `impl` 分别写 `requires n > 100` 与 `requires n < 10`，对前者传 `5` 应触发 `CONTRACT_VIOLATION`，实测双后端都通过；传 `200` 合法，却会被后者的契约拦下
- **复现**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=Q15`
- **修法 / 关闭条件**：给 `blueprintImplTargetKey` 补函数类型（形参类型、模态、返回类型、错误域），复用 `formatFnParamKey` 与 `canonicalErrorSpecKey`；其余落入缺省分支的类型一并补齐或失败关闭。`Q01`、`Q02`、`Q15`、`Q17`、`Q18` 双端符合并补入回归后关闭
- **状态轨迹**：
  - 开放（2026-12-17 `claude-acceptance` 于 `T-20261216-d495-fn-type-impl-overlap` 返工复核发现，根因基线既有；是否并入该单待用户裁定）
  - → **已修，待独立验收**（2026-12-17 `agy-code` 按用户决策 Q1 选 A 并入 `T-20261216-d495-fn-type-impl-overlap` 返工 2 根本解决：`sema/type_subst.ts#blueprintImplTargetKey` 改为全 10 种 `TypeExpr` 穷尽分支并透传 `typeAliases` 展开嵌套别名，复用 `formatFnParamKey` 与 `canonicalErrorSpecKey`；同步补齐其余 7 处类型键的函数类型/动态对象/结果类型分支；新增 `d495_fn_type_impl_overlap_tests.ts` T10 锁住 `Q01`/`Q02`/`Q15`/`Q17`/`Q18` 双端契约违约与 T6 `blueprintImplTargetKey` 不撞车断言）
  - → **已验收（根本，报告 2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md）**（2026-12-18 `claude-acceptance`：`Q01`、`Q02`、`Q15`、`Q17`、`Q18` 双端符合，另加 `R01`～`R12`、`V3`～`V7` 加压通过；`R11a` 的 `jrt` 失败属 `D512`）

### D515

> **`.jni` 带解析期警告时，从 `.jn` 入口检查会跳过整个蓝图一侧**

- **来源**：[`2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md) 探针 `V8`、`V11`（`V1a`、`V1b`、`V2a`、`V2b` 同因）；merge-base `7bd61a86` 基线副本同样复现
- **归属**：`compiler/src/check_file.ts` 检查配对侧（`checkPairedSide`）前的条件要求配对文件 `parseDiagnostics.length === 0`，把警告也当成了阻断；同文件其他位置用 `isWarningCode` / `blocksSema` 排除警告
- **运行违例**：否（未观察到内存违例）；但漏报诊断，且正确程序不能用 C99 运行
- **现象**：① `.jni` 里有 `pub struct Z { pub v: [2]i64? }`（`W0304`）和 `pub fn f(n: i64) -> i64 requires n > 100` 时，`jrt` 正常，C99 报 `MISSING_EXPR_TYPE`；字段改写成 `[2](i64?)` 后两端都通过（`V9`）。② 契约误写成 `requires n` 时，`check bx.jn` 零诊断；没有警告时正确报 `E0345`（`V12`）
- **复现**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=V8 --verbose`，`--only=V11` 同理
- **修法 / 关闭条件**：该条件改为只看非警告诊断。已在临时副本上试改，`V1`～`V12` 全部符合，未跑全量回归。`V8`、`V11` 补入回归后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d495-fn-type-impl-overlap` 返工 2 复核发现，基线既有，与 `D495`、`D514` 根因独立）
  - → **已修（根本解决），待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8`：删除 `check_file.ts#segmentFileAst` 二次解析并统一单次物理坐标解析；`package.ts#parseRawModuleFileWithAdapter` 将 `W*` 警告分离至 `parseWarnings` 不阻断 `clean`，`check_file.ts` 同源三处 `:259`/`:286`/`:434` 改为 `!isWarningCode(d.code)`；新增 `canonical_module_tests.ts` #4 锁住 `W0304` + `@spin if` / `V8` / `V9` / `V11` / `V12` 双端实跑）
  - → **返工更正并补齐原始 `V8`/`V11` 常驻回归锁（根本解决），待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 1 处置 F8/F9：更正上条轨迹表述——首轮 #4 中 `v8`/`v9` 为自写夹具，非 D495 原始 `V8`/`V11`；返工已将原始 `V8`（双端 jrt/C99）、原始 `V11`（双入口 `E0345`+`W0304`）与 `H04`（锁死 `X1`）补入 `canonical_module_tests.ts` #4，且重放 D495 141 格确认原始 `V8`/`V9`/`V11`/`V12` 全部符合）
  - → **返工 2 架构重验通过，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 提交 `0c9b09e0`：重放 D495 141 格与 `canonical_module_tests.ts` #4 全绿，原始 `V8`/`V9`/`V11`/`V12` 保持符合）
  - → **返工 3 架构重验通过，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 提交 `f0d9f4cb1`：重放 D495 141 格与 `canonical_module_tests.ts` #4 全绿，主控 `verify` 52/52 全绿）
  - → **返工 4 复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 4 提交 `41bfac0a3`：主控 `verify` 52/52 全绿，重放 D495 141 格与 `canonical_module_tests.ts` #4 全绿）
  - → **返工 5 复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 提交 `1b11f0ee5`：主控 `verify` 52/52 全绿，重放 D495 141 格与 `canonical_module_tests.ts` #4 全绿）
  - → **已验收（根本，报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）**（2026-12-19 `claude-acceptance`）

### D516

> **Trait 契约引用的模块常量会被 `impl` 侧同名形参劫持，违约调用静默通过**

- **来源**：[`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md) 探针 `F01`～`F03`，merge-base `2c736dda` 基线副本同样复现；`B01` 是方法级常量形参改名的同类写法，基线上因 `D496` 本来就不可执行
- **归属**：`compiler/src/backend/js/gen.ts` 与 `compiler/src/backend/c99/emit_expr.ts` 的 `IdentExpr` 求值：先按裸名查局部与常量形参，之后才看 `declKey`。契约织入到另一个模块的方法后，带 `declKey` 的模块常量因此被同名形参截走（据代码顺序判断，未试改）
- **运行违例**：否（未观察到内存违例）；但违约调用静默通过
- **现象**：模块 `m` 写 `pub const LIM: isize = 5` 与 `trait Tr { fn f(self, a: isize) -> isize requires a <= LIM }`；`main.jn` 只导入 `Tr`，写 `impl<const LIM: isize> Tr for Bx<LIM>`。`Bx<500>` 上调用 `f(100)` 应违约，实测 `jrt` 与 C99 都通过（`F03`）；形参改名为 `Z` 后正确报 `CONTRACT_VIOLATION`（`F04`）。值形参改名为 `LIM` 时合法调用被拦（`F02`）
- **复现**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=F0 --verbose`
- **修法 / 关闭条件**：标识符带 `declKey` 时直接按声明身份求值，不再先查局部；`F01`～`F03`、`B01` 双后端符合后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d496-trait-const-param-rebind` 验收发现，基线既有，与 `D496` 根因独立）
  - → **待验收（自检通过）**（2026-12-18 `agy-code`，`T-20261218-d516-trait-contract-const-shadow`：根本修复 `backend/js/gen.ts`、`backend/c99/emit_expr.ts`、`emit_call.ts`、`emit_common.ts` 及 `sema/const_eval.ts`，带 `declKey` 的 `IdentExpr` 严格按模块声明身份优先求值、未命中失败关闭不回退局部；新增常驻双端套件 `d516_trait_contract_const_shadow_tests.ts` 9/9 接入 E49 T28，验收探针 `F01`–`F04`/`B01` 双端全绿）
  - → **已验收（根本，报告 2026-12-18_d516_trait_contract_const_shadow_acceptance.md）**（2026-12-18 `claude-acceptance`：D496 探针 `F01`～`F04`、`B01` 双端符合并转正为常驻期望；五维留出探针 25/25（基线不符 5 格全部转正）；撤回变异 8/9 击杀，核心入口全中）

### D517

> **Trait 默认体未被覆写时，Trait 级常量形参在契约和函数体里都不可用**

- **来源**：[`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md) 探针 `A06`、`A07`、`A36`；merge-base `2c736dda` 基线副本同样复现
- **归属**：Trait 默认体织入 `impl` 时没有代换 Trait 级常量形参的值位引用。`resolveEffectiveFnContracts` 遇到默认方法自身（`traitMember === fnDecl`）直接返回原契约，函数体也没有代换；与 `D496`（覆写方法继承契约）不是同一条路径
- **运行违例**：否（失败关闭）
- **现象**：`trait Tr<const N: isize> { fn f(self, x: isize) -> isize { return x + N } }` 加 `impl Tr<5> for S {}`，`s.f(6)` 应得 11；实测 `jrt` 报“未定义的名字 `N`”，C99 报 `UNRESOLVED_IDENT`（`A36`）。只有契约引用 `N` 时相同（`A06`）；方法被覆写时正常（`A08`）
- **复现**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=A36 --verbose`，`--only=A06` 同理
- **修法 / 关闭条件**：默认体织入时把 Trait 级常量形参绑定到 `impl` 给出的实参，契约与函数体同一口径；`A06`、`A07`、`A36` 双后端符合后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d496-trait-const-param-rebind` 验收发现，基线既有，与 `D496` 根因独立）

### D518

> **Trait 方法的泛型形参在 `impl` 侧改名，且出现在值形参类型里时误报 `E0511`**

- **来源**：[`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md) 探针 `A35`、`A40`；merge-base `2c736dda` 基线副本同样复现
- **归属**：`compiler/src/verify/decl_check/decl_rules.ts` 的 `sigCompat` 比较签名时没有把方法级泛型形参按位置对应（与 `D223` 同函数；`D223` 是 Trait 级类型实参未代入）
- **运行违例**：否（误拒）
- **现象**：`trait Tr { fn f<T>(self, t: T) -> isize }` 加 `impl Tr for S { fn f<U>(self, u: U) -> isize }` 报 `E0511`“未满足 trait 方法 `f`”；常量形参 `<const A>` / `<const B>` 出现在 `[A]u8` / `[B]u8` 时相同（`A40`），同名对照 `A41` 正常。常量形参没有出现在形参类型里时可以改名
- **复现**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=A35 --verbose`，`--only=A40` 同理
- **修法 / 关闭条件**：签名比较前把两侧方法级泛型形参按位置对应；`R03` 没有明文写 Trait 与 `impl` 之间方法泛型形参可否改名，修前先确认口径。`A35`、`A40` 符合后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d496-trait-const-param-rebind` 验收发现，基线既有，与 `D496` 根因独立）
  - → **已拍板（选 A）**（2026-12-18 用户拍板：允许 `impl Trait` 侧对 Trait 方法级类型/常量泛型形参按位置改名，与 `D496` Trait 契约按位置重绑定口径一致，与 `Q1`“同一函数 `.jni`/`.jn` 配对禁止改名”分界清晰；随单在 `R03` 补明文并排入 `T-20261218-d518-trait-method-generic-rename`）

### D519

> **`jrt` 的闭包体读不到外层函数的常量泛型形参**

- **来源**：[`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md) 探针 `G01`，merge-base `2c736dda` 基线副本同样复现；`D13`、`D14` 是契约内的同类写法，基线上因 `D496` 本来就不可执行
- **归属**：`compiler/src/backend/js/gen.ts` 生成闭包体时的名字查找没有带上外层函数的常量形参
- **运行违例**：否（失败关闭）
- **现象**：`fn f<const A: isize>() -> bool { val g = fn(b: isize) -> bool { return A < b }` 后 `return g(100) }`，`f<9>()` 在 C99 正常，`jrt` 不可执行；契约内的闭包相同（`D14`）
- **复现**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=G01 --verbose`
- **修法 / 关闭条件**：闭包体可见外层常量形参（常量不是捕获项，不应要求写捕获列表）；`G01`、`D14` 双后端一致后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d496-trait-const-param-rebind` 验收发现，基线既有，与 `D496` 根因独立）

### D520

> **非 `isize` 的常量泛型形参，实参没有按形参类型定型**

- **来源**：[`2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md`](../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md) 探针 `H36`～`H38`，merge-base `2c736dda` 基线副本同样复现；`H30`、`H33` 是 Trait 级常量的同类写法，基线上因 `D496` 本来就不可执行
- **归属**：常量泛型实参定型，以及两个后端对常量形参的求值。`jrt` 固定按 `isize` 传递常量（实施方首轮日志已提到，未登记）；C99 把字面量实参展开后没有带上形参类型（据现象判断，未试改）
- **运行违例**：否（未观察到内存违例）；`jrt` 报错不可用，C99 对宽度敏感的运算会静默算错
- **现象**：① `fn f<const N: u8>(x: u8) -> bool { return x >= N }`，`f<5>(6)` 在 `jrt` 报“整数 isize 不能隐式进入 u8”，C99 正常（`H38`）。② `N.leading_zeros()` 在 `N = 5`（`u8`）时应为 5，C99 结果不符（`H37`）；实参写成 `u8` 模块常量时 C99 正确。③ Trait 契约 `requires N.leading_zeros() == 5` 配 `impl Tr<5>`，C99 正确而 `jrt` 误报违约（`H30`）；`impl Tr<(2 + 3)>` 双后端都误报（`H33`）
- **复现**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler --only=H3 --verbose`
- **修法 / 关闭条件**：检查阶段把常量泛型实参（含字面量与复合表达式）按形参声明类型定型，两个后端按该类型传递；`H30`、`H33`、`H36`～`H38` 双后端符合后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261216-d496-trait-const-param-rebind` 返工复核发现，基线既有，与 `D496` 根因独立）

### D521

> **固有 `impl` 的关联类型在 C99 上不能归一**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md) 探针 `A03`（配对模块）、`A07`（单文件），merge-base `dbb629e5` 基线副本同样复现
- **归属**：C99 后端对具体关联类型投影的归一，只看 trait `impl` 的绑定（据现象判断，未试改）
- **运行违例**：否；C99 生成阶段失败关闭
- **现象**：`impl P { type It = i64  fn h(self) -> Self.It { … } }`，`check` 零诊断，`jrt` 结果正确，C99 报 `ASSOC_PROJ_UNRESOLVED`。单文件同样出现，与配对合并无关
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=A03,A07 --verbose`
- **修法 / 关闭条件**：C99 归一具体投影时同时查固有 `impl` 的关联类型；`A03`、`A07` 双端通过后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 独立验收发现，基线既有，与该单根因独立）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`assocIndexFromProviderTable` 同时收录固有 `impl` 与 trait `impl` 的关联类型绑定，C99/`jrt`/检查器共享同源索引；探针 `A03`/`A07` 与 `impl_provider_table_tests.ts` #7 双端通过。

### D522

> **`.jni` 显式列出有默认体的 trait 方法、`.jn` 省略函数体时，双后端都不能执行**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md) 探针 `C04`（同模块 trait）、`C08`（外部模块 trait），merge-base `dbb629e5` 基线副本同样复现
- **归属**：Trait 默认体织入。`impl` 里已有同名的无体方法声明，后端据此认为方法已提供，不再回落到默认体（据现象判断，未试改）
- **运行违例**：否；双后端都报错，不会静默算错
- **现象**：`pub trait Df { fn f(self) -> i64 { return 7 } }`，`.jni` 写 `impl Df for P { fn f(self) -> i64 }`，`.jn` 不写。决策单 Q1（选 A）与 `R05 §1` 明确这种写法不报 `E0104`，`check` 也是零诊断，但 `P.f()` 在 `jrt` 报 `unrunnable`，C99 报 `BUILTIN_METHOD_UNSUPPORTED`。空块盖章 `impl Df for P {}` 不在此列
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=C04,C08 --verbose`
- **修法 / 关闭条件**：合并后仍无函数体的 trait `impl` 方法按“未覆写”处理，回落到 trait 默认体；`C04`、`C08` 双端通过后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 独立验收发现，基线既有，与该单根因独立）
  - → 现状更正：当前 `develop` 上 `C04`、`C08` 的 C99 已通过，只剩 `jrt` 报 `illtyped`“未定义的方法”，仍开放（2026-12-19 `claude-code`，`T-20261219-front-r2a-post-provider-debt-design`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`ImplProviderTable` 对无函数体且 trait 有默认体的方法不记 `own`、直落 `default` 槽位，`gen.ts` 同步按 `slot.kind === "default"` 发射默认体；探针 `C04`/`C08` 与 `impl_provider_table_tests.ts` #7 双端通过。
  - → **返工补齐，待独立验收**（2026-12-19 `agy-code`，提交 `f9889012b`）：无函数体且 trait 有默认体的声明桩按 `R03 §1.5 IT-4` 依次回落 ② 固有方法 → ③ 默认体（`H34` 无默认体维持现状等 `G-67`），检查/借用/效果/`jrt`/C99 同步对齐；探针 `H31`/`H33` 双端得 5，新增 `impl_provider_table_tests.ts` #9 与 `R2_stub_inherent` 变异击杀。

### D523

> **`impl` 方法的错误域与 trait 不同时不报错**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md) 探针 `M02`（单文件，多出错误域）、`M03`（单文件，错误类型不同）、`L08`（配对模块），merge-base `dbb629e5` 基线副本同样复现
- **归属**：`compiler/src/verify/decl_check/decl_rules.ts` 的 `sigCompat` 只比较返回类型，没有比较 `ret.error`（与 `D223`、`D518` 同函数，根因不同）
- **运行违例**：是（类型）；`jrt` 报 `illtyped`“res 不能定型为 i64”，C99 编译失败
- **现象**：`trait Nm { fn f(self) -> i64 }` 配 `impl Nm for P { fn f(self) -> i64!Er { … } }`，`check` 零诊断；泛型函数按 `i64` 使用 `x.f()` 的结果，实际得到的是结果类型
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=M02,M03,L08 --verbose`
- **修法 / 关闭条件**：`sigCompat` 按声明身份比较错误域（展开别名），不一致报 `E0511`；`M02`、`M03`、`L08` 报 `E0511` 且错误域一致的正例双端通过后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工复核发现，基线既有，与该单根因独立）

### D524

> **下游模块能调用 `.jn` 的私有固有方法**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md) 探针 `K04`（私有方法）、`N03`（私有关联函数），merge-base `dbb629e5` 基线副本同样复现
- **归属**：方法与关联函数的成员查找没有按声明模块过滤私有成员（据现象判断，未试改）
- **运行违例**：否；属可见性漏报
- **现象**：`.jn` 写 `impl P { fn hid(self) -> bool { … } }`，`.jni` 没有声明；另一模块 `import pk.bx.{P}` 后调用 `P { v: 1 }.hid()`，`check` 零诊断，双后端正常运行。`R05 §1` 规定无修饰项为模块内私有
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=K04,N03 --verbose`
- **修法 / 关闭条件**：成员查找对非本模块的调用方只给出 `pub` / 同包 `pkg` 成员；`K04`、`N03` 报错，本模块内调用不受影响后关闭。`R2a` 返工若采用成员来源标记，可一并处理
- **状态轨迹**：
  - 开放（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工复核发现，基线既有，与该单根因独立）
  - → **已修（根本解决），待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 提交 `0c9b09e0` 随架构不变量 A `CanonicalModule.externalView` 一并根治：下游经 `externalViewOf` 仅消费 `.jni` 声明的固有成员，彻底剥除 `.jn` 私有固有方法与私有关联函数；`K04`/`N03` 实测均报 `E0339` 并锁入 `canonical_module_tests.ts` #17，导出副本撤回变异 `M-G2b` 击杀；是否关闭由独立验收复核决定）
  - → 本条现象已核对修复，暂不关闭（2026-12-18 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 复核，报告 [`rework2`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md)）：`K04`、`N03` 与 `R07`、`R09`、`R50`、`R51`、跨包 `X05` 都报 `E0339`；但同一改动引入健全性缺陷 H1（检查器看不到私有方法，后端仍按名派发到它），整单未通过
  - → **返工 3 消除 H1 并复验通过，待独立验收**（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 提交 `f0d9f4cb1`：在保持 `K04`/`N03`/`R07`/`R09`/`R50`/`R51`/`X05` 全部报 `E0339` 且 `W<u8>.hid()` 不扩大可见范围的前提下，落地 Q3 = A 单一提供者判定与双后端按 `impl` 派发彻底消除 H1；主控 `verify` 52/52 全绿，跨包 5/5 + 200 格 199/200 除预期 `R04` 外 0 不符）
  - → **返工 4 消除 H2 并复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 4 提交 `41bfac0a3`：放开 `samePkgInherentFilesFor` 至非本模块有包全集彻底消除 H2 同时不破 `K04`/`N03`/`X05` 报 `E0339`；主控 `verify` 52/52 全绿，241 格 + 跨包 5 格全部 0 不符）
  - → **返工 5 落地 Q5 = A 与 `R03 IT-8` 修复并复验通过，待独立验收**（2026-12-19 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 提交 `1b11f0ee5`：保持 `K04`/`N03`/`X05` 报 `E0339` 不退化，同步为 `externalView` 仅收 Q8 豁免目标的 `hiddenExplicitEqDeclKeys`/`hiddenExplicitDebugDeclKeys` 修复 `W<K>` 下游 `R03 IT-8` 回退；主控 `verify` 52/52 全绿，291 格中除 Q5 = A 预期 20 格外 271 格 0 不符，跨包 5/5 全通）
  - → **已验收（根本，报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）**（2026-12-19 `claude-acceptance`）

### D525

> **跨模块 `@verify` 函数调用配对依赖 `pub fn` 时，`jenny verify` 报 `FV_UNSUPPORTED_CONSTRUCT`**

- **来源**：[`T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) 第 0 步核对补充 #9 实测；`develop` 基线导出副本同探针复现
- **归属**：`compiler/src/check_file.ts` 的 `prepareCheckedCoreProgram` 对依赖模块重新运行 `runFrontendCore` 生成新的 `FnDecl` 对象，与入口定型写入 `e.inst.callee.fn` 的 `FnDecl` 对象身份不一致，导致 `fv/call_graph.ts` 按对象身份建表后 `fv/vir_call.ts:1134` 查 `fnByDecl.get(resolved.fn)` 返回 `undefined`
- **运行违例**：否（形式化验证入口失败关闭）
- **现象**：包内配对依赖 `dep.jni`/`dep.jn` 声明 `pub fn inc(x: i64) -> i64`，入口 `main.jn` 写 `@verify fn f(x: i64) -> i64 { return inc(x) }`；`jenny check main.jn` 返回 0 诊断，但 `jenny verify main.jn` 报 `FV_UNSUPPORTED_CONSTRUCT`“找不到被调函数 `inc` 的模块索引记录”
- **复现**：构造含 `Tapestry.toml`、配对 `dep.jni`/`dep.jn`（`pub fn inc`）与 `main.jn`（`@verify fn f` 调 `inc`）的临时包，运行 `node compiler/src/jenny.ts verify main.jn`
- **修法 / 关闭条件**：让 `prepareCheckedCoreProgram` 复用同一批已定型模块 `CoreModuleFile`（或 `fv/call_graph.ts` 按 `declKey` / 语义键而非跨次解析 `FnDecl` 对象身份解析跨模块被调函数）；跨模块 `@verify` 调用配对依赖 `pub fn` 通过 `jenny verify` 并补入常驻回归后关闭
- **状态轨迹**：
  - 开放（2026-12-18 `agy-code` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 2 核查核对补充 #9 时确认属 `develop` 基线既有，领号登记留后续单）

### D526

> **两个包的同名 trait 各自绑定关联类型时 C99 无法解析投影**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md) 探针 `T22`（trait 与关联类型都同名）、`T51`（只有 trait 同名），merge-base `dbb629e5` 基线副本同样复现
- **归属**：C99 一侧的关联类型投影查找没有区分不同包的同名 trait（据现象判断，未试改）
- **运行违例**：否；C99 失败关闭
- **现象**：依赖包与下游包各写 `trait It { type … }` 并为依赖包的类型 `P` 实现，`check` 零诊断、`jrt` 正确，C99 报 `ASSOC_PROJ_UNRESOLVED`“无法解析具体关联类型投影 `P.Item`（trait=It）”。两个 trait 不同名时正常（`T50`）
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=T22,T50,T51 --verbose`
- **修法 / 关闭条件**：投影按 trait 声明身份查找；`T22`、`T51` 双端通过后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 复核发现，基线既有，与该单根因独立）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`assocIndexFromProviderTable`、`decl_check` 写入 `projTrait` 以及 `gen.ts` `rt.defineAssoc`/`rt.dictOfAssoc` 全部统一按稳定 `traitDeclKey` 索引与匹配；探针 `T22`/`T51` 与 `impl_provider_table_tests.ts` #7 双端通过。

### D527

> **泛型固有方法给具体实例盖章时误报 `E0511`**

- **来源**：[`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md) 探针 `T46`（单文件）、`T31`（配对模块），merge-base `dbb629e5` 基线副本同样复现
- **归属**：`compiler/src/verify/decl_check/decl_rules.ts` 比较签名时没有把固有 `impl` 的类型形参代入为盖章目标的实参（据现象判断，未试改；`D223` 是 trait 级形参、`D518` 是方法级形参，同函数）
- **运行违例**：否（检查器保守误拒）
- **现象**：`impl<T: TrivialCopy> W<T> { fn get(self) -> T }` 加 `trait G { fn get(self) -> i64 }`、`impl G for W<i64> {}`，报 `E0511`。`R03 §1.5 IT-4(e)` 只要求固有 `impl` 的目标涵盖 `W<i64>`，本例满足
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=T31,T46 --verbose`
- **修法 / 关闭条件**：比较前按目标匹配结果代入固有 `impl` 的类型形参；`T31`、`T46` 双端通过、代入后仍不符的反例报 `E0511` 后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 3 复核发现，基线既有，与该单根因独立）

### D528

> **下游经自己的 trait 给依赖包类型加 `==`，会改变依赖包内部的比较结果**

- **来源**：[`2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md) 探针 `V23`，merge-base `aab29a0a` 基线副本同样复现
- **归属**：`backend/lower/mono.ts` 与 `runtime/jrt.ts` 按类型选择 `==`，不区分来源包（据现象判断，未试改）
- **运行违例**：否（只见值错误，双端一致）
- **现象**：依赖包有 `pub struct P`，没有自定义 `==`，内部函数按逐字段比较。下游写 `trait My { @operator("==") fn my(self, o: Self) -> bool { return true } }` 和 `impl My for P {}`，`check` 零诊断，依赖包内部的比较也变成恒真。直接写 `impl Eq for P` 会报 `E0513`，经自己的 trait 则绕过。`R03 §1.2` 写明全程序至多一个 `==` 提供者，与此写法不符
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=V23 --verbose`
- **修法 / 关闭条件**：先定口径：禁止下游经 trait 给外部类型提供 `==`，或允许但只在下游生效；定后 `V23` 按口径更新期望并符合
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核发现，基线既有）
  - → 按用户决策 Q6=B 交 `T-20261219-front-r2a-post-provider-debt-design` 处理，仍开放（2026-12-19 `claude-acceptance`）
  - → 补充证据：① 给 `i64` 经 trait 加 `==`，`jrt` 与 C99 结果不同（`BA4`）；② 依赖包函数经 `jenny verify` 为 `verified`，下游加 `==` 后其 `ensures` 在运行期不成立（`2026-12-19_impl_provider_table_probes/fv_h2`）。待用户拍板，见[设计](../plan/2026-12-19_impl_provider_table_design.md) §1 P2（2026-12-19 `claude-code`，`T-20261219-front-r2a-post-provider-debt-design`）
  - → **已拍板（选 A）**：2026-12-19 用户拍板 P2 = **A**——禁止下游经自定义 trait 给外部类型或内建类型提供 2 参 `@operator("==")`，与直接写 `impl Eq` 同报 `E0513`（不影响 `+` 等其他算符）；排入 `T-20261219-front-r2p-impl-provider-table` 落地（`agy-design`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`ImplProviderTable` Pass 3 统一判定 P2 违例（含三边界 (a)/(b)/(c) 与单 `impl` 单 `E0513` 去重）并同步更新 `R03`/`R05`/`R15`/`R17`；新增语料 `E0513-N19`–`N22`/`P3`、`impl_provider_table_tests.ts` #1，探针 `BA1`–`BA10`/`V22`–`V24`/`fv_h2` 全通过。

### D529

> **显式 `Eq` 写在下游没有导入的模块时，`IT-8` 漏拒绝**

- **来源**：[`2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md) 探针 `V05`，merge-base `aab29a0a` 基线副本同样复现
- **归属**：`verify/decl_check/decl_index.ts` 只从入口可达的文件收集显式 `Eq` 类型头（据 `V05` 与 `V06` 的差别判断，未试改）
- **运行违例**：否（漏拒绝；双端按逐字段比较执行，结果正确）
- **现象**：依赖包 `bx.jni` 有 `pub struct W<T>`，`c3.jn` 写 `impl Eq for bx.W<K>`（`K` 私有）。下游只导入 `bx` 时比较 `W<i64>` 零诊断；同时导入 `c3` 则报 `E0339`（`V06`）。`R03 §1.5 IT-8` 要求 `W` 的全部实例都不再自动合成 `Eq`
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=V05 --verbose`
- **修法 / 关闭条件**：显式 `Eq` 的存在性按类型所在包汇总，不依赖下游导入哪些模块；`V05` 报 `E0339` 后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核发现，基线既有）
  - → 按用户决策 Q6=B 交 `T-20261219-front-r2a-post-provider-debt-design` 处理，仍开放（2026-12-19 `claude-acceptance`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`ImplProviderTable.autoDeriveBlocked` 在整包结算阶段汇总包内全部已装载模块（含隐藏 `impl` 与未导入模块），检查器与后端统一消费；探针 `V05`/`V16` 报 `E0339` 且撤回变异 M7 击杀。
  - → **返工补锁，待独立验收**（2026-12-19 `agy-code`，提交 `f9889012b`）：补充 `impl_provider_table_tests.ts` #10（未导入依赖模块 `c3` 写 `impl Eq for W<K>`，下游直比与聚合分量 `Outer` 均报 `E0339`）并经真实“只收已导入模块”撤回变异 `R3_D529_imported_only` 击杀（更正首轮 `M7` 实锁 `D530`）。

### D530

> **公开 trait 提供的 `==` 没有进入对外视图的显式 `Eq` 标记**

- **来源**：[`2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md) §3.1，探针 `V02`、`V04`、`V07`、`V31`～`V33`；merge-base `aab29a0a` 基线副本报 `E0339`（`V32` 报 `E0515`），属该单引入的回退
- **归属**：`module/canonical_merge.ts#recordHiddenExplicitImpl` 只认 `.jn` 私有 trait 的 `==` 或 `impl` 块里直接带 `@operator("==")` 的方法，没有查公开 trait 的声明
- **运行违例**：否（漏拒绝；双端按逐字段比较执行，未见错误结果）
- **现象**：`bx.jni` 有 `pub struct W<T>` 和默认体带 `@operator("==")` 的 `pub trait Df`，`bx.jn` 写 `struct K` 与 `impl Df for W<K> {}`。按 `R03 §1.5 IT-8`，`W` 的全部实例都不再自动合成 `Eq` 和 `Hash`，下游比较 `W<i64>` 却零诊断。trait 在另一个模块、同包另一模块比较、作 `T: Eq` / `T: Hash` 实参时相同；单模块写法（`V34`）正确报错
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=V02,V04,V07,V31,V32,V33 --verbose`
- **修法 / 关闭条件**：标记收集时查全部蓝图里 trait 声明的 2 参 `==`。已在临时副本与 `D531` 一起试改：专项套件 34/34、相关 57 格不符 0，未跑全量回归。`V02`、`V04`、`V07`、`V31`、`V33` 报 `E0339`，`V32` 报 `E0515`，并进常驻回归后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核发现；用户决策 Q6=B 同意登记后交 `T-20261219-front-r2a-post-provider-debt-design`，收尾报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：退役 `hiddenExplicitEqDeclKeys`/`hiddenExplicitDebugDeclKeys` 旁路字段，改由 `ImplProviderTable.autoDeriveBlocked` 基于已结算槽位（含 trait 默认体 `==`）统一登记；探针 `V02`/`V04`/`V07`/`V31`–`V33` 全通过。

### D531

> **只有 trait 实参含私有类型时，对外类型的 `==` 仍可藏在 `.jn`**

- **来源**：[`2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md) §3.2，探针 `V12`、`V13`、`V35`、`V36`。merge-base `aab29a0a` 基线副本上 `V35` 报 `E0801`，该单之后零诊断；`V12`、`V36` 基线相同
- **归属**：`frontend/blueprint_signature.ts` 的 Q8 判定与 `module/canonical_merge.ts` 的标记收集条件；`R05 §1` 与 `R15` 的 `E0115` 行
- **运行违例**：否（规约纯度漏检与值不一致，未见内存或类型后果）
- **现象**：`.jni` 有 `pub struct P` 和默认体带 `==` 的 `pub trait Tx<X>`，`.jn` 写 `struct K` 与 `impl Tx<K> for P {}`，不报 `E0115`。下游检查器按逐字段相等处理，双后端却执行 `Tx` 的 `==`：`V35` 的 `==` 有 `IO`，用在循环 `invariant` 里不报 `E0801`；`V36` 比较两个相同的值得到假。决策 Q5 只豁免目标含私有类型，`R05 §1` 却写“目标类型或 Trait 实参”含私有类型都豁免，与 `R03 §1.2` 的唯一提供者要求冲突。`V13`（私有 trait 带私有实参）能报 `E0115`，但多报一个 `E0339`
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --only=V12,V13,V35,V36 --verbose`
- **修法 / 关闭条件**：提供 2 参 `==` 且目标为对外可见名义类型时，仅 trait 实参含私有类型不豁免；标记只在目标含私有类型时收集；同步 `R05 §1` 与 `R15`。试改结果见 `D530`。四格都只报 `E0115` 并进常驻回归后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261218-front-r2a-canonical-module-q5-q8` 返工 5 复核发现；用户决策 Q6=B 同意登记后交 `T-20261219-front-r2a-post-provider-debt-design`，收尾报告 2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md）
  - → **已拍板（选 A）**：2026-12-19 用户拍板 P3 = **A**——目标类型对外可见时，即使只有 trait 实参含私有类型，2 参 `@operator("==")` 亦不得藏于 `.jn`（报 `E0115`）；同步 `R05 §1` 与 `R15` 并排入 `T-20261219-front-r2p-impl-provider-table` 落地（`agy-design`）
  - → **已修，待独立验收**（2026-12-19 `agy-code`，`T-20261219-front-r2p-impl-provider-table`，提交 `08965a990`）：`blueprint_signature.ts` 消费 `implDeclProvidesOpEq` 对对外可见目标的 `.jn` 未配对 2 参 `==` 统一报 `E0115`（同步更新 `R05 §1`/`R15`）；新增语料 `E0115-N25`/`N26`，探针 `V12`/`V13`/`V35`/`V36` 全部单报 `E0115`。

### D532

> **聚合类型自动相等不计入分量 `==` 的效果，规约纯度漏报 `E0801`**

- **来源**：[`2026-12-19_front_r2p_impl_provider_table_acceptance.md`](../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md) §5，探针 `H17`、`H43`、`H44`（元组）、`H47`（结构体）、`H49`（定长数组）；merge-base `45dbc1fa` 基线副本同样零诊断
- **归属**：`compiler/src/verify/effect_inferencer.ts` 的 `BinaryExpr` 分支只登记左操作数类型自身的 `==`，没有展开到自动相等会调用的分量（据代码判断，未试改）
- **运行违例**：否（规约纯度漏报，未见内存或类型后果）
- **现象**：`struct C` 的 `@operator("==")` 会打印。`invariant (a, 1) == (b, 1)` 零诊断；包进普通函数再由规约调用也零诊断，说明函数本身的效果集就少了 `IO`。对照 `H50`（直接 `a == b`）与 `H48`（`C?` 比较）正常报 `E0801`
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --file=$PWD/docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp --only=H17,H43,H44,H47,H48,H49,H50`
- **修法 / 关闭条件**：自动相等的效果按分量递归并入，与双后端实际调用的 `==` 同源；`H17`、`H43`、`H44`、`H47`、`H49` 报 `E0801`，分量 `==` 无效果的对照保持零诊断，并进常驻回归后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261219-front-r2p-impl-provider-table` 首轮验收发现，基线既有，与该单根因独立）

### D533

> **空块盖章比较签名时按源码写法区分同一类型，误报 `E0511`**

- **来源**：[`2026-12-19_front_r2p_impl_provider_table_acceptance.md`](../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md) §5，探针 `H41`（私有固有方法）、`H42`（公开固有方法）；merge-base `45dbc1fa` 基线副本同样报 `E0511`
- **归属**：`compiler/src/verify/decl_check/decl_rules.ts` 的 `keyNorm` 序列化类型名的源码路径，没有归一到声明身份（与 `D408` 的别名展开、`D527` 的固有形参代入同在签名比较处，触发条件不同）
- **运行违例**：否（检查器保守误拒）
- **现象**：模块 `bx` 写 `impl P { pub fn add(self, o: P) -> i64 }`，模块 `c2` 写 `import pk.bx` 与 `impl AP for bx.P {}`，trait 成员形参为 `Self`，报 `E0511`。形参改写 `Self`（`H11`）或盖章处按名导入后写 `impl AP for P {}`（`H51`）都通过
- **复现**：`node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --file=$PWD/docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp --only=H11,H41,H42,H51`
- **修法 / 关闭条件**：签名比较前把类型名归一到稳定声明键，可与 `D408`、`D527` 一并处理；`H41`、`H42` 双端通过，同名异源类型仍报 `E0511` 后关闭
- **状态轨迹**：
  - 开放（2026-12-19 `claude-acceptance` 于 `T-20261219-front-r2p-impl-provider-table` 首轮验收发现，基线既有，与该单根因独立）

## 临时措施

按[实施 SOP](../rules/implementation_sop.md) §4.1 登记：明知是补丁、根本解法在后续某段范围内的修法。到期未退役的由验收线在报告中单列；代码对应位置须标 `// TEMP(<编号>)`，由 `tools/preflight.ts` 第 4 项自动守卫。

| 编号 | 来源 | 位置 | 做了什么 | 为什么是临时的 | 由谁替换 | 用例 | 状态 |
| :-- | :-- | :-- | :-- | :-- | :-: | :-- | :-- |
| **T23** | `T-20261210-std-found-3-std-test-gates`（`Std-Found-3`，第 0 步核对补充 6） | `tools/std_test/c99_gate.ts`（`prepareHoldoutC99Input` 路径 3，约第 182–290 行） | 仓外无清单 `--holdout` 探针导入非 `std` 自定义包时，工具侧按物理行号重解析探针各段，借用目标包上下文逐段跑 `checkModuleReport` 注入类型标注，再与目标 `coreFiles` 合并送入 `runC99BlueprintTests`（`entryBlueprintFiles` 只放探针段） | `Std-Found-3` 并行红线禁改 `compiler/src/`，编译器 `prepareCheckedCoreProgram` 没有“借用指定包上下文”的官方入口，只能在工具侧复刻一段装配流程（平行装配路径） | `compiler/src/` 解禁后，`check_file.ts#prepareCheckedCoreProgram` 提供官方包覆盖入口（如 `pkgOverride`），`c99_gate.ts` 改为直接调用并删除路径 3 | `tools/tests/std_test_test.ts` `7b`（仓外 holdout C99 只跑探针 2 条且零分叉）；验收探针 `2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh` H09 | 在用（代码未挂 `// TEMP(T23)` 标注：本单红线与验收线可写范围都不允许回改 `tools/`，由退役单或下一张触碰 `c99_gate.ts` 的单补挂）；2026-12-10 `claude-acceptance` 登记（报告 2026-12-10_std_found_3_std_test_gates_acceptance_rework.md） |
| **T24** | `T-20261210-std-found-3-std-test-gates`（`Std-Found-3`，第 0 步核对补充 3 / 6） | `tools/std_test/c99_gate.ts`（`normalizeCaseKey`，约第 51–70 行） | 双后端对拍时，把 `jrt` 裸蓝图断言用例名 `<file>:<line>` 与 C99 的 `assert#<n>@L<line>` 统一归一成 `assert@L<line>`，再按多重集合计数比较 | 两个后端对同一 `BlueprintAssert` 的命名不一致（`backend/js/gen.ts` 与 `backend/c99/emit_stmt.ts`），并行红线禁改 `compiler/src/`，只能在工具侧按名字形状归一 | `compiler/src/` 解禁后，统一 `jrt` / C99 对 `BlueprintAssert` 的用例命名，`c99_gate.ts` 删除归一化、改为按原名比较 | `tools/tests/std_test_test.ts` `7e`（含同行多断言、计数分布不同反例）、`9b`（真实 `library/std/cmp/mod` 12/12 双端对齐） | 在用（代码未挂 `// TEMP(T24)` 标注，原因同 `T23`）；2026-12-10 `claude-acceptance` 登记（报告 2026-12-10_std_found_3_std_test_gates_acceptance_rework.md） |
| **T25** | `T-20261216-temp-d487-bits32-gate`（`B-20261215-s3-spin-4` Q3 选 A 后用户拍板先用临时措施解除 `x86_64` 基线阻塞）；`T-20261216-front-r0-ledger-stdmath`（Q1 选 A 扩覆同源 `G5:D491`） | `compiler/tools/c99_diff.ts`（`G5:D487-isize-usize-headkey` 约第 3312 行、`G5:D491-const-recv-method` 约第 3396 行） | 将 `G5:D487-isize-usize-headkey` 与 `G5:D491-const-recv-method` 的 `alsoBits32Native` 由 `has32` 暂改为 `false`，保留 64 位 `jrt ↔ C99` 双端黄金差分，跳过 32 位原生双端运行 | 32 位 `jrt` 尚未按目标字长建模 `isize`/`usize`（开放台账 `D488`）；`D487` 与 `D491` 在无 32 位链的 `aarch64` 验收跳过该路径，但在 `x86_64` 宿主触发 32 位 `jrt` 必报 `illtyped` 阻塞 `develop` 基线与后续批次 | `D488` 修复单（为 `jrt` 补齐 32 位 `isize`/`usize` 字长建模或明确 32 位 `jrt` 口径）合入时，将两处 `alsoBits32Native` 恢复为 `has32` 并移除两处 `// TEMP(T25)` | `cd compiler && node tools/c99_diff.ts --filter D487` 与 `--filter D491`（64 位双端通过）；32 位单态化/代码生成继续由 `E49` T22/T23 守卫 | 在用（代码已挂 `// TEMP(T25)`）；2026-12-16 `agy-code` 登记（`T-20261216-temp-d487-bits32-gate`）；2026-12-16 `agy-code` 按用户决策 Q1 选 A 扩覆 `G5:D491-const-recv-method`（`T-20261216-front-r0-ledger-stdmath`）；→ `T-20261216-front-r0-ledger-stdmath` 扩覆 `G5:D491` 部分 **已验收（临时措施，报告 2026-12-16_front_r0_ledger_stdmath_acceptance.md）**，仍在用，待 `D488` 修复单退役；2026-12-18 `claude-acceptance` 补记（报告 2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md）：`T-20261216-d496-trait-const-param-rebind` 返工时 `G5:D496-trait-const-param-rebind` 同样把 `alsoBits32Native` 设为 `false`，代码未挂 `// TEMP(T25)`（验收线不能改代码）；验收线在临时副本改回 `has32` 实测报“整数 isize 不能隐式进入 i32”，同属 `D488`，`D488` 修复单须一并恢复这一处 |

_（已退役的 `T1`～`T22` 均已归档至 [`compiler_archive.md`](./compiler_archive.md#临时措施已退役)。）_

## 变更记录

- 2026-11-26：台账拆分（`claude-code`，[任务日志](../log/tasks/T-20261126-ledger-split.md)）：已关闭的 211 条 `D` 条目、已退役的 12 条临时措施和拆分前的全部变更记录整行移到 [`compiler_archive.md`](./compiler_archive.md)，本文件留 57 条开放 `D` 条目（含部分关闭的 `D41`、`D126`、`D127`）与在用的 `T12`、`T14`；`D181` 的验收报告已写明关闭但状态列没回写，按报告补记后归档。
- 2026-11-26：台账格式优化（`agy-code`，[任务日志](../log/tasks/T-20261126-ledger-format-redesign.md)）：将 `compiler.md` 改为“7 列精简总览表 + `### Dxxx` 详情卡片”结构；同步更新 `tools/preflight.ts` 第 7 项与编排器验收回写守卫，支持卡片内 `- **状态轨迹**：` 只追加及总览/详情编号一致性校验；展开 8 处失效“同上”来源，补全 `D170` 历史缺列截断，精简过时 R15 卷首说明。
- 2026-12-07：台账归档（`agy-code`，[任务日志](../log/tasks/T-20261207-compiler-archive-migrate-and-archive.md)）：在先将 [`compiler_archive.md`](./compiler_archive.md) 迁为新版卡片格式（`6b69e6ba`）后，将已验收关闭的 98 条 `D` 条目（含总览行与整张详情卡片）与全部 7 条已退役临时措施（`T12`、`T14`～`T19`）按编号升序归档至 `compiler_archive.md`；本文件留 78 条未完全关闭的 `D` 条目（含部分关闭的 `D126`、`D147` 与暂缓的 `D46`），当前无在用临时措施；顺手转义 `D382` 总览摘要中的 `|`。
- 2026-12-11：台账归档（`agy-code`，[任务日志](../log/tasks/T-20261211-ledger-archive.md)）：将已验收关闭的 33 条 `D` 条目（含总览行与整张详情卡片，状态轨迹一字不改）与已退役且已验收的 3 条临时措施（`T20`～`T22`）按编号升序归档至 [`compiler_archive.md`](./compiler_archive.md)；本文件留 100 条未完全关闭的 `D` 条目（开放 🔴 Major = 0，含部分关闭的 `D126`/`D147` 与暂缓的 `D46`）及 2 条工具侧在用临时措施（`T23`/`T24`，编译器源码 `TEMP = 0`）。
