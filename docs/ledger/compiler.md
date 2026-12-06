# 编译器已知问题台账（现行）

> **定位：** 本文件只记录**当前仍需处理**的编译器缺陷/遗留（`Dxxx`）与**在用临时措施**（`Txx`）。已关闭条目、已退役临时措施及 2026-11-26 之前的变更记录见 [`compiler_archive.md`](./compiler_archive.md)。
> **编号规则：** `D`、`T` 编号在本文件与归档文件间统一连号，由远端孤儿分支 `origin/meta/ledger-seq` 统一原子发号（避免多机并行撞号）：实施线或人工登记时运行 `node tools/ledger_seq.ts alloc D [数量] --task <TaskID>` 取号；验收线在无 `.git` 导出副本里新登记时填写占位号 `D_NEW_1` / `D_NEW_2`（锚点 `#d_new_1`），主控回写时自动向远端领出连续正式号并跨文件替换。不再在卷首静态手写“当前最大号”。
> **结构约定（2026-11-26 起）：**
> 1. **总览表（`## 总览`）**：按编号顺序排列，每条严格一行（7 列：`ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期`），`ID` 链向下方详情卡片（`[#dxxx]`）。**状态**、**排期**、**优先级**可随进展直接更新为短标签。
> 2. **条目详情（`## 条目详情`）**：每条一张 `### Dxxx` 卡片，承载来源、归属、运行违例、现象、复现、修法/关闭条件与**状态轨迹**。禁止使用“同上”等相对指代，每张卡片须自包含。
> 3. **状态轨迹只追加（`preflight.ts` 第 7 项守卫）**：卡片内 `- **状态轨迹**：` 下的既有历史行**严禁删除或改写**；推进状态时在总览表更新短状态，并在对应卡片 `- **状态轨迹**：` 末尾追加新的 `- ...` 子项（如 `- → **已修，待独立验收**`、`- → **已验收（根本，报告 …）**`）。总览表与条目详情的编号必须一一对应。
> 4. **维护分工与归档**：实施方新增或推进状态时同步更新总览行与卡片轨迹；只有验收线可追加“已验收”。条目关闭后先留在本文件，按 [归档 SOP](../rules/archive_sop.md) §4 整理时删除总览行并将整张 `### Dxxx` 卡片剪切到 [`compiler_archive.md`](./compiler_archive.md) 的 `## 条目详情（已关闭）` 末尾（状态轨迹原样保留）。
> 5. **总览短标签口径**：优先级用 `🔴 Major` / `🟡 Minor` / `⚪ 结构债` / `⚪ 维护债` / `⚪ 能力缺口` / `⚪ 议题`；状态用 `开放` / `待裁定` / `已拍板` / `已排单` / `部分关闭` / `待验收` / `已验收` / `暂缓`。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**D41**](#d41) | 补丁指标未达 G1，多趟求值归并记账待清零 | S5 验收 | 推导引擎 / borrow_cfg | ⚪ 结构债 | 已验收 | `T-20261205-slice-c-3-single-pass-inst`（切片 C-3 彻底清零，待独立验收） |
| [**D46**](#d46) | 多个基准 `.jni` 用 `jenny` 而非 `jenny_decl` 围栏 | S6 实施报告 | benchmarks/ | ⚪ 维护债 | 暂缓 | 基准维护（暂缓） |
| [**D61**](#d61) | 跨包读写/构造私有字段未强制可见性 | D56 设计 v2 | 规范 + 编译器 | 🟡 Minor | 已验收 | 随 P-26 切片 |
| [**D76**](#d76) | 跨包调用私有/`pkg` 方法未强制可见性 | S2.1c T7 / P-26 | 规范 + 编译器 | 🟡 Minor | 开放 | 另案（待提案） |
| [**D77**](#d77) | 配对 `.jni`/`.jn` 的 `struct` 声明未一致性核对 | S2.1c T7 / P-26 | 规范 + 编译器 | 🟡 Minor | 已验收 | 随 P-26 切片 |
| [**D78**](#d78) | `jrt` 外部函数桩返回 `undefined`（`externTmps` 临时兜底） | S2.1c T5 | gen.ts / jrt | 🟡 Minor | 开放 | 阶段 4 外部成员 |
| [**D79**](#d79) | `gen` 不支持结构体记录模式（`E0319-P4` skip） | S2.1c T4 | backend/js/gen.ts | 🟡 Minor | 开放 | C99 后端前 |
| [**D95**](#d95) | `shared(atomic)` 载荷未限制为原子标量 | formal F1 对账 | 规范 + predicates.ts | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D123**](#d123) | 部分构造表达式在解析层报 `E0105` 而非语义 `E0314`/`E0315` | 规范待补清点 | frontend/rd_parser | 🟡 Minor | 已拍板 | 构造/字面量小单 |
| [**D126**](#d126) | 构造器组合矩阵（① `E0203` 改矩阵；② vNext 各行漏检） | 规范待补清点 | 规范 + decl_check | 🟡 Minor | 部分关闭 | ① 已验收（`T-20261128-next00-matrix-sync`）；② 随 vNext |
| [**D127**](#d127) | 泛型实例化后仅复查签名/字段，不复查函数体内类型 | 规范待补清点 | decl_check 实例化点 | 🔴 Major | 已验收 | B-20261127-s2-4-prep-cleanup（S2.4 前清障） |
| [**D129**](#d129) | `E0313` 浮点字面量溢出 / 下溢漏报 | 规范待补清点 | decl_check 字面量定型 | 🟡 Minor | 开放 | 构造/字面量小单 |
| [**D130**](#d130) | `W0202` 增量构建摘要差分缺少 CLI 驱动入口 | 规范待补清点 | 构建驱动 / CLI | ⚪ 能力缺口 | 开放 | 增量构建（待排期） |
| [**D131**](#d131) | `async fn drop` 与钩子内 `.await` 未报 `E0222` | 规范待补清点 | sema / 钩子检查 | 🟡 Minor | 开放 | 随 vNext（next/02） |
| [**D132**](#d132) | `E0224` 未实现（依赖 `std.fiber`） | 规范待补清点 | sema / 并发检查 | 🟡 Minor | 开放 | 随 vNext（S3 并发库） |
| [**D133**](#d133) | `DropEff` 未计入效果推导 | 规范待补清点 | effect_inferencer.ts | 🟡 Minor | 已验收 | `T-20261112-dropeff-inference` |
| [**D138**](#d138) | 结构体字段模式 `is` 测试在 `jrt` 不可执行 | 检查器小单验收 | backend/js/gen.ts | 🟡 Minor | 开放 | 待排期 |
| [**D139**](#d139) | `checkRulesAt` 左深二元树递归栈深余量小 | 检查器小单验收 | decl_check / 单趟重构 | ⚪ 结构债 | 已验收 | `T-20261205-slice-c-4-explicit-stack-perf`（切片 C-4） |
| [**D143**](#d143) | 评估 `Hash.hash()` 返回类型由 `u64` 改为 `u32` | Batch 2 验收讨论 | 规范（提案） | ⚪ 议题 | 已拍板待落地 | P-40（C99-0 与 std 1A-4 前落地） |
| [**D146**](#d146) | `jrt` 对元组载体内的 `borrow(mut) T` 位不报类型混淆 | S2.2-4 反例验证 | gen.ts / jrt coerce | 🟡 Minor | 开放 | 待排期 |
| [**D147**](#d147) | `gen`/`jrt` 缺 `val` 解构与栈闭包 `own` 捕获（6 反例 skip） | S2.2-4 反例验证 | backend/js/gen.ts | 🟡 Minor | 部分关闭 | val 解构部分已验收（P-29 第一步）；栈闭包 own 捕获待排期 |
| [**D153**](#d153) | 空元组 `() == ()` 被 `E0339` 拒绝且 `TypeTuple` 硬限 8 元 | S2.2 准出修复 | decl_check / satisfiesTrait | 🟡 Minor | 已验收 | T-20261126-p29-tuple-step1（P-29 第一步） |
| [**D154**](#d154) | `fuzz` 取 guard（`get`/`get_mut`）算子规则码占比偏低 | S2.2 准出修复 | tools/fuzz.ts | 🟡 Minor | 开放 | 待排期 |
| [**D161**](#d161) | `i128` / `u128` / `f16` 缺少 `E0109` 门禁规则 | 规范特性清点 | syntax/types 门禁 | 🟡 Minor | 已拍板 | 与 D162 合小单 |
| [**D162**](#d162) | `next/00` 中多处 deferred 状态注释过时 | 规范特性清点 | 规范（next/00） | 🟡 Minor | 已拍板 | 与 D161 合小单 |
| [**D164**](#d164) | 字面量元组作比较操作数：`==` 崩溃，`<` 误报 `E0345` | P-29 提案探针 | decl_check 二元算符 | 🟡 Minor | 已验收 | B-20261126-wave1-tail #1 |
| [**D165**](#d165) | `val` 解构内 `own` 绑定不判宿主是否可消费（漏报 `E0211`） | P-29 提案探针 | borrow_cfg / ownership | 🔴 Major | 已验收 | T-20261126-p29-tuple-step1（P-29 第一步，含 D276） |
| [**D166**](#d166) | `@spin` 只有解析无语义且缺少 `E0109` 门禁 | `@spin` 实测 | 门禁 + next/00 | 🟡 Minor | 开放 | 与 D161/D162/D241 同单 |
| [**D167**](#d167) | 结构体 `val` `own` 解构后宿主未置 `Moved`（漏报 `E0201`） | P-29 v1 评审 | ownership_checker | 🔴 Major | 已验收 | T-20261126-p29-tuple-step1（P-29 第一步） |
| [**D170**](#d170) | `jrt` 字符串长度与切片偏移按标量而非 UTF-8 字节计 | P-31 v2 复审 | runtime/jrt.ts | 🟡 Minor | 已验收 | `Builtin-Prep-2` |
| [**D190**](#d190) | 用户算符调用无 `implId` 注解，检查器外三处各自选提供者 | 用户算符设计卡 R2 | borrow_cfg / gen / jrt | ⚪ 结构债 | 开放 | 跟踪项（未派单） |
| [**D218**](#d218) | 类型实参位关联常量被拒时一律报 `E0347`，原因不准 | D217 返工验收 | resolve/resolver.ts | 🟡 Minor | 开放 | 待排期 |
| [**D223**](#d223) | 泛型 trait 的 `impl` 方法签名未代入 trait 形参被误拒 | P-32 起草实测 | decl_rules.ts sigCompat | 🟡 Minor | 开放 | 另案（待排期） |
| [**D228**](#d228) | 无 `.jni` 模块公开签名引用更窄可见性类型/trait 无规则 | P-32 v2 修订 | 规范（surface/02）+ 编译器 | ⚪ 议题 | 待裁定 | 规范议题（待评估） |
| [**D229**](#d229) | 泛型调用实参不满足约束时同一次调用重复报 3 条 `E0515` | P32-1 验收 | decl_check 泛型调用 | 🟡 Minor | 开放 | 待排期 |
| [**D230**](#d230) | 模块限定类型集候选在跨模块条件 `impl` 匹配中被误拒 | D209 验收 | decl_check/bounds.ts | 🟡 Minor | 开放 | 待排期 |
| [**D232**](#d232) | 泛型 `T?` 实例化为 `handle S` / `dyn Sh` 时实例化点漏报 | P-33 v2 复核 | decl_check 实例化点 | 🔴 Major | 已验收 | B-20261127-s2-4-prep-cleanup（S2.4 前清障） |
| [**D234**](#d234) | `[][]T` 与 `Vec<[]T>` 经路径中段写入元素规范口径待定 | D233 验收 | 规范（core/02）+ ownership | 🟡 Minor | 待裁定 | 待用户确认口径 |
| [**D235**](#d235) | 跨包同名模块（`lib`）成员导入调用时 `FlowImpl` 摘要串号 | D233 验收 | ownership_checker.ts | 🟡 Minor | 开放 | 待排期 |
| [**D237**](#d237) | 嵌套泛型别名代入视图时误报 `E0203` 而非 `E0305` | P-33 验收 | decl_check 别名展开 | 🟡 Minor | 开放 | 待排期 |
| [**D239**](#d239) | `E0515-N44` 多场景混写 & 两处手写内建泛型名单未复用常量 | P-33 验收 | 语料 / bounds / ownership | ⚪ 结构债 | 开放 | 待排期 |
| [**D240**](#d240) | `matchBrokenImport` 另写一份导入路径候选规则，存在漂移风险 | D72/D226 验收 | module/package.ts | ⚪ 结构债 | 开放 | 待排期 |
| [**D241**](#d241) | 语句位 `@spin if` / `@spin expr` 让 `jenny check` 抛内部异常 | S2.3-0 验收 | 门禁 / decl_check | 🟡 Minor | 开放 | 随 D166 |
| [**D242**](#d242) | 结构/变体模式类型头与被测值静态类型不相容漏报 | S2.3-1a 验收 | decl_check/patterns.ts | 🔴 Major | 已验收 | wave1b #3 |
| [**D245**](#d245) | `@tls static` 两处误拒 & `static shared(mutex)` 漏查 `Send` | S2.3-1b 第 0 步 | decl_check/decl_rules.ts | 🔴 Major | 已验收 | wave1b #3 |
| [**D249**](#d249) | 泛型 trait 形参与调用方形参同名时返回值定型误报 `E0345` | D236 验收 | decl_check 方法代入 | 🟡 Minor | 开放 | 待排期 |
| [**D250**](#d250) | 含 `typeid<T>()` 泛型函数显式传视图类型实参漏报 `E0340` | S2.3-1b 验收 | decl_check/check.ts | 🟡 Minor | 开放 | 待排期 |
| [**D251**](#d251) | `jrt` 字符/字符串字面量 `\u{…}` 等转义取值错误 | S2.3-1b 验收 | backend/js/gen.ts | 🟡 Minor | 开放 | 待排期 |
| [**D252**](#d252) | `.jni` 测试段与 `.jn` 实现段对用户 `struct` 求 `typeid` 不一致 | S2.3-1b 验收 | sema/type_id.ts / jrt | 🟡 Minor | 开放 | 待排期 |
| [**D259**](#d259) | 借用层泛型字段关联投影未记 trait，双 trait 误报 `E0211` | assoc-proj 返工 | verify/borrow_cfg/ | 🟡 Minor | 开放 | 待排期 |
| [**D261**](#d261) | `var r = p.get()?` 偏严挂同函数 `BumpArena` 域锁误报 `E0202` | S2.3-2a 第 0 步 | ownership_checker.ts | 🟡 Minor | 已验收 | B-20261126-s2-3-3-arena-closeout #2 |
| [**D263**](#d263) | 配对 `.jni`/`.jn` 的 `impl` 级类型形参约束不一致漏报 `E0114` | D258 第 0 步 | frontend/blueprint_signature.ts | 🟡 Minor | 已验收 | B-20261126-paired-sig-closeout |
| [**D264**](#d264) | 配对 `.jni`/`.jn` 的 `const`/`static` 声明不一致漏报 `E0114` | D258 第 0 步 | blueprint_signature.ts + 规范 | 🟡 Minor | 已验收 | B-20261126-paired-sig-closeout |
| [**D265**](#d265) | 配对比较未归一具体关联投影 `Host.Name` 致误报 `E0114` | D258 验收 | frontend/blueprint_signature.ts | 🟡 Minor | 已验收 | B-20261126-paired-sig-closeout |
| [**D266**](#d266) | 配对 `.jni` 签名含歧义具体投影 `Holder.Item` 声明处漏报 | D258 返工复核 | frontend/blueprint_signature.ts | 🟡 Minor | 已验收 | B-20261126-paired-sig-closeout |
| [**D267**](#d267) | 闭包体内 `expr?` 作语句时检查器抛 `TyCoverageError` 崩溃 | S2.3-2b 验收 | sema 闭包定型 | 🟡 Minor | 已验收 | B-20261126-s2-3-3-arena-closeout #1 |
| [**D268**](#d268) | 自定义顶层 `fn assert` 过检但 `jrt` 静默改调内建断言 | S2.3-2b 验收 | 规范 + gen.ts | 🟡 Minor | 已验收 | B-20261126-s2-3-3-arena-closeout #1 |
| [**D269**](#d269) | `.jn` 中未声明用户 `assert` 时仍暂放行裸 `assert(c)` 作历史驱动测试内建 | D268 Q1 决策 A | 测试迁移 + core/builtin_assert | 🟡 Minor | 开放 | 待排期 |
| [**D270**](#d270) | `fuzz.ts` 仅按多 `.jn` 过滤，漏掉 9 个含异茎纯 `.jni` 兄弟模块的同包目录种子（`D253` 遗漏） | D267/D268 返工 fuzz `775151000` | compiler/tools/fuzz.ts | 🟡 Minor | 已验收 | B-20261126-s2-3-3-arena-closeout #1（返工） |
| [**D271**](#d271) | 以 `.jn` 为入口的 `check` / `run` 不检查配对 `.jni` 的 `jenny_test` 区，测试区类型错误直通 `jrt` | D267/D268 复核验收探针 `a5g` / `a5h` | jenny.ts 入口 / 测试区检查范围 | 🟡 Minor | 已验收 | B-20261126-paired-sig-closeout |
| [**D274**](#d274) | `jrt` 未实现顶层 `static` / `@tls static` 代码生成，运行报未定义名字 | D242/D245 第 0 步 | backend/js/gen.ts | 🟡 Minor | 开放 | 随 vNext（static 运行期） |
| [**D275**](#d275) | `@tls static` 未检查 `TreeOnly` 载荷漏报 `E0335` | D242/D245 第 0 步 | decl_check/decl_rules.ts | 🟡 Minor | 开放 | 待排期 |
| [**D276**](#d276) | `val` 解构里的 `own` 字段模式从不可消费的值（只读形参、静态）移出漏报 `E0211` | D242/D245 复核验收（返工 2） | ownership_checker.ts | 🔴 Major | 已验收 | 并入 D165，T-20261126-p29-tuple-step1 |
| [**D277**](#d277) | `fn[own x = 位置]` 捕获初值基线不移交位置（漏报 `E0201` / `E0211`），已随 D245 返工 3 顺带修复，缺非静态语料锁定 | D242/D245 复核验收（返工 3） | ownership_checker.ts | 🟡 Minor | 开放 | 待排期（补语料） |
| [**D278**](#d278) | `jrt` 不执行内建函数的尺寸 / 下标前置条件（`Vec.with_capacity` 忽略 `cap`、`SlotBuf.new` 负数当 0、`truncate` 负数静默无操作、`reserve` 负数报错码不对） | G-37 裁定前核查 | runtime/jrt.ts | 🟡 Minor | 已验收 | T-20261126-builtin-size-index-faults |
| [**D279**](#d279) | `[]T.slice` 签名返回 `[]T`，`jrt` 越界却返回 `err(BoundsError)` | G-37 裁定前核查 | runtime/jrt.ts + 规范 | 🟡 Minor | 已验收 | T-20261126-builtin-size-index-faults |
| [**D282**](#d282) | `new heap Vec.new()`（next/01 示例写法）让 `check` 抛 `TyCoverageError` 崩溃 | builtin-size-index-faults 验收探针 `d282_heap_vec_new.jn` | sema `new` 定型 | 🟡 Minor | 已验收 | `T-20261205-slice-c-3-single-pass-inst`（切片 C-3 `FC-11` 根本修复，待独立验收） |
| [**D283**](#d283) | 内建前置条件表的宿主名与 `jrt` 分派宿主名有 5 类对不上（`[N]T`、`arena T`、`arena(mut) T`、`arena str`、`literal`），这几类加 `requires` 不会自动生效 | builtin-size-index-faults 返工复核变异 M8 | sema/builtin_sync.ts + runtime/jrt.ts | 🟡 Minor | 已验收 | T-20261126-builtin-size-index-faults（合入前追加） |
| [**D284**](#d284) | `impl` 内 `other: Self` 形参读字段推不出类型（`E0348`），换写 `other: S` 即通过 | P-26 字段可见性验收留出探针 | decl_check 成员访问定型 | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D287**](#d287) | `drop` 掉 `heap fn` 闭包绑定后再调用（`cb()` / `cb()?`）检查器漏报，运行期 `READ_MOVED` | builtin-size-index-faults 定点复核 fuzz `20280030` | ownership_checker（调用被调表达式的移交状态） | 🔴 Major | 已验收 | B-20261126-wave1-tail #1 |
| [**D288**](#d288) | 数组字面量 `[1, 2]` 无条件默认 `[2]i64`，`a: [2]u8` 与 `[1, 2]` 比较误报 `E0345` | D164 正交扫描（`T-20261126-d287-d164-call-moved-tuple-cmp`） | decl_check/synth.ts `ArrayLitExpr` | 🟡 Minor | 已验收 | B-20261126-wave1-tail #3（G-41） |
| [**D289**](#d289) | 结构体字段上的闭包调用 `h.f(...)` 在 `jrt` 被按方法生成报 `未定义的方法 rec.f` | D287 正例验证（`T-20261126-d287-d164-call-moved-tuple-cmp`） | backend/js/gen.ts 调用代码生成 | 🟡 Minor | 已验收 | B-20261127-s2-4-prep-cleanup（S2.4 前清障） |
| [**D290**](#d290) | 配对 `.jn` 调用 `.jni` 声明的无 `self` 关联函数（`Lim.get()`）时 `check` 抛 `TyCoverageError` 崩溃 | paired-sig-closeout 第 0 步核对补充 #7 | decl_check / sema `CallExpr` 定型 | 🟡 Minor | 已验收 | `T-20261129-std-prep-assoc-fn`（`5044797a`，与 `D320` 同单，根本解决） |
| [**D291**](#d291) | 被调表达式是函数返回的 `heap fn` 临时值（`mk(k)()`）时 `jrt` 不析构，报 `[LEAK]` | D287/D164 验收探针（`T-20261126-d287-d164-call-moved-tuple-cmp`） | backend/js/gen.ts 调用代码生成（初判） | 🟡 Minor | 已验收 | B-20261127-s2-4-prep-cleanup（S2.4 前清障） |
| [**D292**](#d292) | 模块限定常量 `a.K` 在 `jrt` 报 unrunnable“未定义的名字 a” | D287/D164 验收探针（`T-20261126-d287-d164-call-moved-tuple-cmp`） | backend/js/gen.ts 名字解析 | 🟡 Minor | 开放 | 待排期 |
| [**D293**](#d293) | 泛型类型实参位的具体关联投影（`Bx<Holder.Item>`）即使唯一绑定也误报 `E0347` | paired-sig-closeout 验收探针 | resolve/resolver.ts 类型实参解析 | 🟡 Minor | 开放 | 待排期 |
| [**D294**](#d294) | `jrt` 不支持模块限定的跨模块常量 `a.K`（同包 `import case.a`），报 `unrunnable`“未定义的名字 `a`” | paired-sig-closeout 验收探针 | backend/js（jrt 代码生成） | ⚪ 能力缺口 | 开放 | 待排期 |
| [**D295**](#d295) | 无约束字面量元组在数组字面量里比较（`[(1, 2)] == [(1, 2)]`）、作 `match` 被匹配值（`match (1, 2)`）及空数组比较 `[] == []` 时 `check` 抛 `TyCoverageError` 崩溃 | G-41 起草实测探针 | decl_check 字面量定型（`TupleExpr` 无期望类型） | 🟡 Minor | 已验收 | B-20261126-wave1-tail #3（G-41） |
| [**D296**](#d296) | 类型集泛型形参方法调用仅取首个候选签名，不核对其他候选的参数类型/模态/元数/返回类型是否相容（运行期 `illtyped`） | P-29 主控 fuzz 种子 `311762004` | decl_check/call_sig.ts（类型集方法调用） | 🔴 Major | 已验收 | `T-20261126-p29-tuple-step1`（Q3=B 扩单） |
| [**D297**](#d297) | `--allow-vnext` 下 `gc` 接收者的方法调用完全不检查（`g.nonexistent(1, 2)` 零诊断） | Wave 2 GC 现状排雷 W2-7 | decl_check 成员调用（`gc` 宿主） | 🟡 Minor | 已验收 | 随 S2.4 放开门禁同批修 |
| [**D298**](#d298) | `D296` 修法比 next/01 §3.3 更严：类型集各候选同名方法须签名逐位相同才放行，形参类型不同但各候选下调用都合法（`i64` / `i32` 收字面量）或 `self` 模态不同的程序报 `E0345` | P-29 第一步验收留出探针 H07f / H07e | decl_check/call_sig.ts（`typeSetMethodSig`）+ 规范 next/01 §3.3 | 🟡 Minor | 已验收 | 已裁定 ①（2026-11-28，改规范写明签名一致）；已回填规范与语料（`T-20261128-d298-typeset-sig-spec`） |
| [**D299**](#d299) | 未窄化的可空函数值（`f: heap? fn(...)` / `h.f`）可直接调用且 `check` 零诊断，`jrt` 运行时为 `null` 报 `illtyped` | `T-20261127-s2-4-prep-cleanup` 第 0 步正交扫描 | decl_check/call_sig.ts（`fnTypeOfBinding` 无条件剥 `TypeNullable`） | 🔴 Major | 已验收 | 已排单：B1 `T-20261127-wave1-tail-mines`（与 `D305` 同入口并修） |
| [**D300**](#d300) | 元组分量上的闭包调用 `t.p0(...)` 被 `member_access.ts` 报 `E0339`“没有方法 `p0`”（未查函数类型分量） | `T-20261127-s2-4-prep-cleanup` 第 0 步正交扫描 | decl_check/member_access.ts（`TypeTuple` 分支） | 🟡 Minor | 开放 | 待排期（Minor 清债池） |
| [**D301**](#d301) | 规范与编译器/语料口径不一致：具体非泛型 `handle(own) TreeOnly` / `ThreadLocal<DomainBound>` 零诊断 vs 泛型实例化后报 `E0335` / `E0713` | `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #1 | 规范 next/05 §5.3、next/02 §7.2 + decl_check | 🟡 Minor | 已验收 | 已裁定 A（2026-11-28）；已修复，待独立验收（`T-20261128-d301-tree-only-type-position`） |
| [**D302**](#d302) | 多态递归泛型实例化超过深度上限 `POST_INST_MAX_DEPTH = 16` 时截断（不崩溃不死循环，深层违例漏报） | `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #3 | decl_check/post_inst.ts（多态递归截断） | ⚪ 已知漏报 | 开放 | 长期已知边界（待单态化/多态递归规范定界） |
| [**D303**](#d303) | 仅含 `.jni` 蓝图、无 `.jn` 实现体的外部依赖泛型函数无法在导入侧复查函数体内类型（签名已覆盖） | `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #4 | decl_check/post_inst.ts + 模块加载架构 | ⚪ 能力缺口 | 开放 | 待跨模块泛型体摘要/单态化阶段 |
| [**D304**](#d304) | `arena(mut) []T` 等 `arena` 守卫值经视图重绑定（`val v: []i64 = m`）复制时 `Runtime.copy` 直接共享同一 `ArenaGuardV`，内层块退出提前析构，外层再析构报 `DOUBLE_DROP` | G-41 主控 fuzz 种子 `311762008`（决策 Q2 选 A） | compiler/runtime/jrt.ts `Runtime.copy`（`arena_rt.ts` 守卫值） | 🔴 Major | 已验收 | 已排单：B1 `T-20261127-wave1-tail-mines` |
| [**D305**](#d305) | 被调为非标识符、非字段的函数值表达式（`a[0]()`、`mk()()`）时 `check` 跳过实参个数校验，少传实参零诊断，`jrt` 报 `READ_UNINIT` | G-41 主控 fuzz 种子 `311762008`（决策 Q2 选 A） | decl_check/call_sig.ts `userCallee`（`E0346` 校验入口） | 🔴 Major | 已验收 | 已排单：B1 `T-20261127-wave1-tail-mines`（与 `D299` 同入口并修） |
| [**D306**](#d306) | 语句位（值被丢弃）的 `if` / `match` 各臂块尾类型不同（如 `i64` / `bool`）时误报 `E0345`“分支类型不兼容” | G-41 复核轮 4 留出探针 H14（决策 Q5 选 A） | decl_check/check.ts `checkShellRules`（无期望位壳合流失败关闭） | 🟡 Minor | 已验收 | 已排单：B1 `T-20261127-wave1-tail-mines`（丢弃位标志下传，含嵌套丢弃位） |
| [**D307**](#d307) | `gen.ts` `forStmt` 区间循环计数丢失非 `i64` 端点位宽（`for i in 0..n` 中 `n: u8` 第 2 轮起变为 `i64`） | B2a 第 0 步跨符号原型扫雷（`E0312-P9.jn:23`） | backend/js/gen.ts `forStmt` | 🟡 Minor | 已验收 | B2b（`T-20261128-jrt-slot-family-tags`） |
| [**D308**](#d308) | `decl_check` 在 `<T: Numeric>` / `<T: Float>` 类型集泛型体内将整数字面量的 `e.ty` 落成 `i64` 而非 `T` | B2a 第 0 步对抗探针（`edge_probes.jn:28,35`） | decl_check/check.ts（类型集二元/方法字面量定型） | 🟡 Minor | 已验收 | `T-20261205-slice-c-3-single-pass-inst`（切片 C-3 `TypeSetLit` 根本修复，待独立验收） |
| [**D309**](#d309) | 检查器不对非空字面量模式做类型与范围/精度校验且不回写 `p.ty`（`match x: i64` 写 `true`/`"a"`/`2.5`/`'c'` 与 `match x: u8` 写 `300` 均零诊断） | B2a 第 0 步核对（决策 Q1 选 A） | verify/decl_check/patterns.ts（`checkPatternShape`） | 🔴 Major | 已验收 | B2a（`T-20261127-jrt-strict-eq-binop`，Q1 选 A 本单修复） |
| [**D310**](#d310) | `jrt.ts` `binopForType` 对移位运算 `<<`/`>>` 右操作数误按左操作数位宽强转（违反 `core/01 §1.4` 移位量除外） | B2b 第 0 步全仓原型扫雷（`E0339-P20.jn:20`、`E0339-P26.jn:16`） | runtime/jrt.ts `binopForType` | 🟡 Minor | 已验收 | B2b（`T-20261128-jrt-slot-family-tags`，§4.3 连带修复） |
| [**D311**](#d311) | `jrt.ts` `call()` / `callForType()` 未循环解开多层 `Loc` 链（`[2]dyn Tq` 数组元素外层 `Loc` 指向内层 `dyn` 胖指针 `Loc`），致方法 `self` 拿到 `Loc` | B2b 第 0 步全仓原型扫雷（E28 `r15s0/sib/sdyn/arr/*` 6 格） | runtime/jrt.ts `call` / `callForType` | 🟡 Minor | 已验收 | B2b（`T-20261128-jrt-slot-family-tags`，§4.3 连带修复） |
| [**D312**](#d312) | `gen.ts` `armTail` 调 `retValue(e)` 将外层函数返回类型 `fn.ret.type` 泄漏为内部 `if`/`match` 臂尾 `want`，掩盖容器臂 `TupleExpr`/`ArrayLitExpr` 自身类型（致 `H13/s3d` 未报溢出） | B2b 第 0 步 H13/s3d 探针定位 | backend/js/gen.ts `armTail` / `retValue` / `ifExpr` / `matchExpr` | 🟡 Minor | 已验收 | B2b（`T-20261128-jrt-slot-family-tags`，§4.3 连带修复） |
| [**D313**](#d313) | 泛型结构体实例（`Bx<f32>`）的 `T` 字段赋浮点字面量 `b.v = 2.5` 误报 `E0313`“不能定型为 `T`”（字段类型未按实例实参代换） | B2b 验收留出探针（`2026-11-27_jrt_slot_family_tags_acceptance.md`，`x_e0313_generic_field.jn`） | verify/decl_check（字段赋值的字面量定型） | 🟡 Minor | 开放 | 待排期 |
| [**D314**](#d314) | `gen.ts` `fieldKeyFor` / `memberTy` 用 `resolveType` 未展开泛型元组别名（`type G<T> = (T, i64)`），致 `t.p0 = v` 写进键 `"p0"` 而非 `"0"`（基线 `pair/case.jn:galias` 断言失败） | B2b 独立验收 N1 与留出探针 `pair/case.jn:galias`（`2026-11-27_jrt_slot_family_tags_acceptance.md` §6） | backend/js/gen.ts `fieldKeyFor`/`memberTy` + runtime/jrt.ts `resolveRecKey` | 🟡 Minor | 已验收 | B2b（`T-20261128-jrt-slot-family-tags` 返工，N1 同源根治） |
| [**D315**](#d315) | `return *p`（`p: heap T`）一般右值读出走了“返回整绑定”分支：只读形参 `heap i64` / `heap String` 上 `return *p` 误报 `E0211`；`own p: heap U`（`U` 为 `UniqueMove`）上 `return *p` 被放行，`jrt` 报 `[UAF]` | `T-20261128-s2-4-1-gc-gate-static` 独立验收（2026-11-28_s2_4_1_gc_gate_static_acceptance.md §6，探针 `H51` / `H52` / `run/R5_baseline_uaf.jn`） | verify/ownership_checker.ts `returnValue`（整绑定分支与投影分支对 `deref` 的分流） | 🔴 Major | 已验收 | `S2.4-1` 返工 R1 补登连带修复并落 `E0211-P17` / `E0211-N94` 锁死，待独立验收 |
| [**D316**](#d316) | 类型同一性 `typeSame` 的 `TypeRef` 分支只比构造器名不比参数：嵌套位置 `handle(own) T` 与 `handle T`、`borrow(mut) T` 与 `borrow T`、`arena(mut) T` 与 `arena T` 被当成同一类型（如 `Vec<handle(own) N>` 进 `Vec<handle N>` 位零诊断） | `T-20261128-s2-4-1-gc-gate-static` 独立验收（2026-11-28_s2_4_1_gc_gate_static_acceptance.md §6，探针 `H53`） | verify/decl_check/compat.ts `typeSame`（`TypeRef` 分支） | 🟡 Minor | 已验收 | `S2.4-1` 返工 R2(a) 补登连带修复并落 `E0345-N411`～`N415` 锁死，待独立验收 |
| [**D317**](#d317) | 引用壳内建闭集与内层同名方法冲突时，`(*p).m(...)` 提示只附在实参个数 / 实参类型不符的 `E0346` / `E0345` 上；冲突表现为返回值进错位置的 `E0345`（如 `val i: i64 = g.weak()`、`val i: i64 = p.get()`）不附提示 | `T-20261128-s2-4-1-gc-gate-static` 独立验收（2026-11-28_s2_4_1_gc_gate_static_acceptance.md §6，探针 `H54`、`pkg/K07`；merge-base 基线 `arena` 同样） | verify/decl_check/check.ts `arenaShadowHintOfCall` 注入点（`arena` 与 `gc` 共用） | ⚪ 诊断提示 | 开放 | 待排期（Minor 清债池；不影响判定，只缺提示文案） |
| [**D318**](#d318) | 类型集泛型形参上的用户 `impl` 关联函数调用 `T.f(...)` 未接入 `call_sig.ts`（`typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS`）：值位置报 `E0348`（无论签名是否一致），语句位置触发 `TyCoverageError` 内部崩溃 | `T-20261128-d298-typeset-sig-spec` §4 矩阵实测（2026-11-28，基线既有） | verify/decl_check/call_sig.ts（`typeSetAssocFuncSig`） | 🟡 Minor | 开放 | 待排期（`T-20261129-std-prep-assoc-fn` 第 0 步定为不同根，未并入；建议进 Minor 清理批） |
| [**D319**](#d319) | 本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 对实际为 `m.Btn` 的 `dyn` / `heap dyn` / `gc dyn` 值不命中（`jrt` 静默走 else 分支） | `T-20261128-s2-4-3-gc-jrt-runtime` 独立验收（2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md §5，探针 `mod_same/case.jn` `h04b_*`；merge-base 基线栈 / `heap` 两族同样复现） | backend/js/gen.ts `pat()` `PatternVariant` 分支（模块限定具体类型路径的下转型模式）+ runtime/jrt.ts 下转型匹配 | 🟡 Minor | 开放 | 待排期（Minor 清债池） |
| [**D320**](#d320) | 用户泛型 `struct` 零参关联函数（`Boxy.new()`）：配对 `.jn` 抛 `TyCoverageError`（同 `D290`），`jenny_test`/单文件过检但 `jrt` 报 `缺检查器实例化注解` | AI 编码先导盲测 `B2`（`T-20261128-ai-coding-skill-v1`） | decl_check 关联调用实例化注解 + backend/js/gen.ts | 🟡 Minor | 已验收 | `T-20261129-std-prep-assoc-fn`（`5044797a`，与 `D290` 同单，根本解决） |
| [**D321**](#d321) | `arena str` 借出的 `str`（`s.get()?`）与字符串字面量做 `==` 过 `check`，`jrt` 误报 `illtyped: 跨族比较 guard == str` | AI 编码先导盲测前置探针（`T-20261128-ai-coding-skill-v1`） | compiler/runtime/jrt.ts（`ArenaStr` 读守卫判等解包） | 🟡 Minor | 已验收 | `T-20261129-std-prep-jrt-fixes`（`6132f759`，根本） |
| [**D322**](#d322) | `Vec<arena T>` 调用 `Vec.new()` 静态过检，`jrt` 报 `unrunnable: 泛型构造注解实参无法发射字典` | AI 编码先导盲测 `B4`（`T-20261128-ai-coding-skill-v1`） | backend/js/gen.ts（泛型构造 `arena T` 实参字典发射） | 🟡 Minor | 已验收 | `T-20261129-std-prep-jrt-fixes`（`6132f759`，根本） |
| [**D323**](#d323) | `jenny_test` 单行断言 `expr => err(Variant)` 作用于 Tier-2 错误并集 `T ! (E1 \| E2)` 时 `jrt` 误判断言不成立 | AI 编码先导盲测 `R3`（`T-20261128-ai-coding-skill-v1`） | backend/js/run.ts / jrt（测试 `=>` 并集错误判等） | 🟡 Minor | 已验收 | `T-20261129-std-prep-jrt-fixes`（`6132f759`，根本；含操作数静态校验缺口 `G-47`） |
| [**D324**](#d324) | 以 `.jni` 为入口的 `check` / `run` 不检查配对 `.jn` 的函数体，`.jn` 里的所有权 / 类型错误直通 `jrt` | `T-20261129-std-prep-jrt-fixes` 验收留出探针 `H07`（`2026-11-28_std_prep_jrt_fixes_acceptance.md`） | check_file.ts `frontendRun`（`.jni` 入口检查范围） | 🔴 Major | 已验收 | `T-20261129-d324-check-scope`（`1987d235`，根本解决；用户定范围 B） |
| [**D325**](#d325) | `jenny check <目录>`（及 `parse` / `run`）未先判定目录路径，直接 `readFileSync` 抛未捕获 `EISDIR` 崩溃 | `T-20261129-d324-check-scope` 交接单起草与第 0 步基线复现（`a01b794e`） | check_file.ts `loadFile` / jenny.ts CLI 路径校验 | 🟡 Minor | 开放 | 待排期（与 D324 根因独立，本单不修） |
| [**D326**](#d326) | 无 `Tapestry.toml` 仅含 `pkg.jni` 的依赖子目录单独跑 `jenny check` 时，`findPkgRoot` 向上逃逸至父包 `Tapestry.toml` 错报 `E0514` 别名冲突 | `T-20261129-d324-check-scope` 第 0 步原型实测（`exec_tests.ts:4334` 夹具形态） | module/package.ts `findPkgRoot` / `loadOne` | 🟡 Minor | 开放 | 待排期（`run` 经 `pkgAnchor` 已隔离，仅独立直检子目录文件触发） |
| [**D327**](#d327) | `decl_check` 对一元解引用 `*<非引用标量>`（如 `1 +* 2`）未报类型错误且未写 `ty`，触发 `assertTyCoverage` `TyCoverageError` 崩溃 | `T-20261129-d324-check-scope` 第 0 步全仓配对扫描（`q05_both_parse_err/case.jn:3:31`，单文件独立复现） | verify/decl_check（`UnaryExpr *` 定型与错误报告） | 🟡 Minor | 已验收 | `T-20261205-slice-c-2-literals-shells`（切片 C-2 `FC-9` 根本修复，待独立验收） |
| [**D328**](#d328) | `tools/tests/preflight_hooks_tickets_test.ts` `case6` 注入锚点仍是 `checkFile` 旧签名，替换落空致 2 条 `impact_scan` 预测外断言失败 | `T-20261130-formal-b2-gc-cycle-audit` 验收（`2026-11-30_formal_b2_gc_cycle_audit_acceptance.md`，`JENNY_PHT_ONLY=6` 基线对照） | tools/tests（preflight 单测夹具锚点） | 🟡 Minor | 开放 | 待排期（基线既有，与 B2 根因独立） |
| [**D329**](#d329) | `jrt` 的 `Result` 值（`T ! E`）存储类恒判 `trivial` 且 `copy()` 按引用共享同一包装对象：被接受程序复制或 `own` 移交 `Result` 后，载荷为 `struct` / `gc` / `heap` 时误报 `READ_MOVED` / `UAF` / `DOUBLE_DROP` | `T-20261201-s2-6-2b-jrt-audit` 独立验收（`2026-12-01_s2_6_2b_jrt_audit_acceptance.md`，探针 `p09` / `p11` / `p13`；merge-base 基线复现） | runtime/jrt.ts `storage()` / `copy()` 的 `res` 分支 | 🔴 Major | 已验收 | `T-20261201-s2-6-2b-jrt-audit`（决策 Q1 选 A 并入返工根治，提交 `a8ff6574`，自检通过待独立验收） |
| [**D330**](#d330) | `run.ts` 自动驱动构造形参样本（`sampleValue` / `driveEx`）时把在建容器里的 `gc` 对象暂存在 JS 局部变量、未登记进 `rt` 五处登记处：`gcTruthCheckOnly` 或审计非 `off` 时第二次 `rt.gcAlloc` 报 `GC_AUDIT_TRUTH_INCONSISTENT [漏记]` | `T-20261201-s2-6-2b-jrt-audit` 返工实施方先报（任务日志需留意事项第 5 条），独立验收复现（`2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md`，探针 `r01_driver_vec_gc`） | backend/js/run.ts `sampleValue` / `driveEx` | 🟡 Minor | 已验收 | `S2.6-3`（翻转 `gcAuditMode` 默认值前必修） |
| [**D331**](#d331) | 泛型 `struct` 字面量的字段初值写 `Vec.new()`（`struct Bag<T: NonView> { items: Vec<T>, n: i64 }`，`Bag<i64>` 注解绑定 `Bag { items: Vec.new(), n: 1 }`）时 `check` 抛 `TyCoverageError` 崩溃（`ConstructExpr` 无类型） | `T-20261201-s2-6-3-gen-integration` 返工复核（`2026-12-01_s2_6_3_gen_integration_acceptance_rework.md`，探针 `k01_generic_struct_vecnew.jn`；merge-base 基线同样崩溃） | verify/decl_check（泛型 `struct` 字面量字段期望类型代入后的 `Vec.new()` 定型） | 🟡 Minor | 已验收 | `T-20261205-slice-c-3-single-pass-inst`（切片 C-3 `FC-11` 根本修复，待独立验收） |
| [**D332**](#d332) | `gcRelease` 归零级联析构遇二次可恢复故障后仍继续排空剩余 `destroyQueue`（`jrt_tests.ts:3524` 锁死），与 `core/04 §7.6` / `B3` `K7-D4` 及 `gcCollectCycles`“二次故障立即升格中止”不一致 | `T-20261201-s2-7-1-fallback-trace` 第 0 步核对补充（`claude-acceptance` 答复 #1） | runtime/gc_rt.ts `gcRelease` + `next/03 §4.2` | 🟡 Minor | 已验收 | 已修复（根本，`T-20261202-d332-release-abort`，待独立验收） |
| [**D333**](#d333) | 首次可恢复故障抛出后，外层 `rt.exit` 栈展开期间若局部析构钩子再发生可恢复故障，尚未在域级升格为 `FAULT_DURING_TEARDOWN`（`next/02 §11.3` 第 1 条 / `core/04 §7.6`） | `T-20261201-s2-7-1-fallback-trace` 第 0 步核对补充（`claude-acceptance` 答复 #1） | runtime/jrt.ts `exit` / `tend` + `gc_rt.ts` 域级故障拆除态 | 🟡 Minor | 已验收 | `S2.7-2`（Q1 选 A 同单关闭） |
| [**D334**](#d334) | 差分模糊检查器已拒变异体（`E0345-P105.jn` 经「形参模态 → mut」变异）在 `run.ts` 绕过检查器强跑时，`mut` 形参被非法 `own` 移交后 `<驱动持有 g>` 槽置 `moved` 但未摘除复合根，后续 `gcAlloc` 审计报 `GC_AUDIT_DANGLING_ROOT [STALE_COMPOSITE_NOT_CLEARED]`（基线既有，两侧 1:1 复现） | `T-20261201-s2-7-1-fallback-trace` 实施期新种子 fuzz（`seed=538787000`） | backend/js/run.ts `driveEx` + runtime/jrt.ts `move` | 🟡 Minor | 开放 | 待排期（检查器已拒 `E0211`，非健全性缺陷） |
| [**D335**](#d335) | 经可变切片绑定（`var s: []T` / `mut s: []T`）写入元素或 `mut` 出借时未对 `Origin(s)` 源根校验其他活跃兄弟视图/借用的冻结冲突，漏报 `E0202` 致 `Vec<Vec<i64>>` 触发 `[STALE_REF]` 悬垂违例 | `P-37` 基线探针 `p1g`（`T-20261202-p37-builtin-foundation-proposal`） | verify/ownership_checker.ts（可变切片写入/出借对 `Origin` 源根冻结检查） | 🔴 Major | **已验收** | `std` Phase 1.1 前置 `Builtin-Prep-3`（随 `P-37` `BG1` 同批根治） |
| [**D336**](#d336) | `jrt` 对定长数组 `[N]T` 经 `.as_slice()` 或 `a[i..j]` 派生的 `[]T` 创建了独立脱钩 `Cell`，导致经可变切片 `mut s: []T` 原地写元素无法回写原数组 `a` | `P-37` 基线探针 `p1a`/`p1d`（`T-20261202-p37-builtin-foundation-proposal`） | runtime/jrt.ts `demote` / 定长数组区间切片 | 🟡 Minor | **已验收** | `std` Phase 1.1 前置 `Builtin-Prep-3`（随 `P-37` `BG1` 同批根治） |
| [**D337**](#d337) | 单点切片下标 `sliceExpr[i]` 派生的模式/位置借用绑定（含内联临时切片得空锁 `{}`）、栈 `dyn` 擦除及复合包裹/闭包捕获初值漏将 `Origin(sliceExpr)` 纳入元素级冻结，触发 `[UAF]`/`[STALE_REF]`/`illtyped` | `P-37` 红队评审探针 `R-01`～`R-04`（`T-20261202-p36-p37-redteam-review`） | verify/ownership_checker.ts（`hostLockTokens`/`erasedOrigin`/`elemFrozen`） | 🔴 Major | **已验收** | `std` Phase 1.1 前置 `Builtin-Prep-3`（与 `D335` 同批统一根治） |
| [**D338**](#d338) | `decl_check` 调用内建方法时从不检查 `BuiltinSig.typeParamBounds`（致 `Vec<UniqueNoClone>.extend_from_slice` 漏放），且只读 `@operator("[]")` 作 `f(mut s[0])` 漏检 `index_mut_place` | `P-37` 红队评审探针 `R-06`/`R-07`/`R-09a`（`T-20261202-p36-p37-redteam-review`） | verify/decl_check（`call_sig.ts` / `check.ts`） | 🔴 Major | **已验收** | `std` Phase 1.1 前置 `Builtin-Prep-1`（内建约束）与 `Builtin-Prep-3`（可变下标） |
| [**D339**](#d339) | `predicates.ts` `WHITE_BOX` 硬编码 `"VecDeque"`/`"HashMap"`/`"LruCache"` 跳过字段归纳致含 `handle(own)` 容器误判 `Send=yes`；`effect_inferencer.ts` 丢弃非 `STD_TAGS` 的 `std.*` 调用边致能力与域事实漏传导 | `P-36` 红队评审探针 `R11b`/`R17`（`T-20261202-p36-p37-redteam-review`） | sema/predicates.ts + verify/effect_inferencer.ts | 🔴 Major | 已验收 | `T-20261202-std-prep-frontend`（`415bdcc2`） |
| [**D340**](#d340) | 配对 `.jni`+`.jn` 含同目标不同约束固有 `impl` 时 `mergePairedAst` 交叉复制方法致 `TyCoverageError` ICE；门面私有 `import` 跨包泄漏 `Trait impl`；`std/mem/mod.jni` 测试段裸调 `swap` 缺 `e.inst` 阻断下游 `run` | `P-36` 红队评审探针 `R09c`/`R01c`/`R11c`（`T-20261202-p36-p37-redteam-review`） | module/package.ts + call_sig.ts + library/std/mem/mod.jni | 🟡 Minor | 已验收 | `T-20261202-std-prep-frontend`（`415bdcc2`） |
| [**D341**](#d341) | 内建构造器 `[]T` 与 `[N]T` 实现用户扩展 Trait 后在 `decl_index`/`member_access`/`gen`/`jrt` 全链路未接通点调用（连同 `P4b` 默认方法遗漏）；模块限定函数值实参 `mod.fn` 在 `gen.ts` 报 `unrunnable` | `P-36` 红队评审探针 `R03b`/`R04b`/`R08b`（`T-20261202-p36-p37-redteam-review`） | decl_check + backend/js/gen.ts + runtime/jrt.ts | 🟡 Minor | **已验收** | `std` Phase 1.1 前置 `Builtin-Prep-3`（随 `BI1` 裁定同批打通） |
| [**D342**](#d342) | 控制流壳（`if` / `match` / `catch`）臂尾是不带 `own` 的 `UniqueMove` 具名绑定时，`consumeInit` / `checkReturn` 既不报 `E0211` 也不置 `moved`，`jrt` 运行期却移交该槽，后续使用报 `[READ_MOVED]`（基线既有） | `T-20261112-dropeff-inference` 第 0 步核对（需留意事项第 1 条） | ownership_checker 控制流壳消费语义 | 🔴 Major | 已验收 | `T-20261202-d342-shell-implicit-move`（根本修复，自检通过待独立验收） |
| [**D343**](#d343) | “传递带钩子”判断有平行实现：`containsUserDrop`、`gc_roots.hasTransitiveUserDrop` 与 `D133` 的 `dropEffOf`，口径不同未合并 | `T-20261112-dropeff-inference` 设计卡 §8 | verify / backend 降级层 | ⚪ 结构债 | 开放 | 后端清债 |
| [**D344**](#d344) | Gate 1b 经门面重导出（`A → B → C`）时查 `edgeMap.get(C)` 查不到就跳过，规范要求取持有方到直接依赖的边（调用边与析构边同） | `T-20261112-dropeff-inference` 设计卡 §8 | effect_inferencer.ts Gate 1b | 🟡 Minor | 开放 | 待排期 |
| [**D345**](#d345) | 蓝图摘要差分工具不存在，`core/04` §5.4 “公开类型 `DropEff` 变化出现在蓝图摘要差分中”无落点（`typeDropEff` 已产出） | `T-20261112-dropeff-inference` 设计卡 §8 | 构建驱动 / 摘要工具 | ⚪ 能力缺口 | 开放 | 随 `.jnsum` / 增量构建（与 `D130` 同批） |
| [**D346**](#d346) | 普通 `std` 方法调用边不进 Gate 1b 的 `std` 配额检查（只有析构边按 `stdGrantsByPkg` 回退） | `T-20261112-dropeff-inference` 设计卡 §10.3 | effect_inferencer.ts Gate 1b | 🟡 Minor | 已验收 | `T-20261202-std-prep-frontend`（`415bdcc2`） |
| [**D347**](#d347) | `null` 实参落泛型形参位、调用结果作比较操作数（`id(null) == null` / `id(null) == 5` / `id(null) == o`）零诊断放行，违反 `D122` | 切片 C 设计卡验收探针 `d347_generic_null_cmp.jn`（`T-20261202-slice-c-solver-design`） | decl_check 泛型实例化 / 比较运算 | 🟡 Minor | 已验收 | `T-20261205-slice-c-3-single-pass-inst`（切片 C-3 `Q1=A` / `FC-5` 根本修复，待独立验收） |
| [**D348**](#d348) | 控制流壳直接作 `.as<T>()` 接收者（`(if c { 1 } else { 2 }).as<i64>()`）时 `check` 抛 `TyCoverageError`（`CastExpr` 缺 `ty`） | 切片 C 设计卡验收探针 `d348_shell_cast_recv.jn`（`T-20261202-slice-c-solver-design`） | decl_check `CastExpr` / 四壳值位 | 🟡 Minor | 已验收 | `T-20261205-slice-c-2-literals-shells`（切片 C-2 `FC-11` 根本修复，待独立验收） |
| [**D349**](#d349) | `null` 与浮点字面量同壳合流后进入可空整数去向（`val r: i64? = if c { null } else { 1.5 }`、`(if c { null } else { 1.5 }) ?? 2` 进 `i64`）`check` 零诊断，`jrt` 运行期 `illtyped` | 切片 C 设计卡复核探针 `rework2/d349_null_float_into_nullable_int.jn`（`T-20261202-slice-c-solver-design`） | decl_check 字面量定型 / 四壳合流 | 🟡 Minor | 已验收 | `T-20261205-slice-c-2-literals-shells`（切片 C-2 `Q3=A` 根本修复，待独立验收） |
| [**D350**](#d350) | 两个包对同一类型各自实现不同 Trait 的同名方法（调用方包 `impl Mine for i64 { fn tag }` 与依赖包 `impl PrivTrait for i64 { fn tag }`）时 `check` 零诊断，`jrt` 运行期按“宿主类型 + 方法名”分派到错误实现（依赖包内部调用取到调用方包的方法），`.jni` 契约也套到另一实现上；单包内同形写法报 `E0317` | `T-20261202-std-prep-frontend` 验收探针 `h02` / `h02b` / `h02c`（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | backend/js/gen.ts 方法表与调用分派、decl_check 跨包重叠判定 | 🟡 Minor | 开放 | 待排期（与 `D341` 扩展 Trait 分派同簇） |
| [**D351**](#d351) | 内建 `str` 上的用户 Trait 方法：字面量初值的 `str` 绑定（`val s: str = "hello"; s.loud()`）`check` 零诊断，`jrt` 运行期报 `illtyped：未定义的方法 str.loud`（`recvNode` 未把裸 JS `string` 归为 `str`） | `T-20261202-std-prep-frontend` 实施日志告知项第 4 条，验收探针 `h12.jn` 复现（[报告](../tests/2026-12-02_std_prep_frontend_acceptance.md)） | runtime/jrt.ts `recvNode` | 🟡 Minor | 开放 | `Builtin-Prep-3`（随 `D341` 内建扩展 Trait 分派同批） |
| [**D352**](#d352) | 故障退栈期外层函数 `try/finally` 已弹影子帧（`gcShadowPop`），但外层 `rt.scopes` 里的 `gc` 局部槽尚未由 `unwindForFaultTeardown` 析构；后续析构钩子内 `new gc` 触发安全点审计时，报 `[GC_AUDIT_MISSED_ROOT]`（真实追踪式 GC 下会误回收外层存活 `gc` 对象导致 UAF） | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（16 次命中，如 `x1_hook_fault_epilogue` / `p7` / `h07_lwrite_field` / `h02_handle_hook`；`develop` 基线既有） | backend/js/gen.ts 异常出口弹帧时机与 `run.ts`/`jrt.ts` 故障退栈次序 | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D353**](#d353) | 析构钩子在 `dropDetachedCells` / 字段覆写 / 句柄析构路径抛可恢复故障中断时，某 `gc` 对象未释放 `rc` 却已脱离 `inFlightOwners`，后续析构钩子再 `new gc` 触发审计报内部断言 `GC_AUDIT_TRUTH_INCONSISTENT [漏记(TrueTotalInDeg < rc)]` | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（42 次命中，如 `v1_stack_truncate` / `h05_box_closure` / `h02_handle_hook` / `p03_ret_ensures`；`develop` 基线既有） | runtime/jrt.ts `dropDetachedCells` / 异常退出 `inFlightOwners` 与 `rc` 释放 | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D354**](#d354) | 故障路径 `new stack` 帧栈缓冲 `stackbuf` 未随 `unwindForFaultTeardown` 释放，可恢复故障完整拆除后泄漏（`[LEAK] stackbuf stack[]`） | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（22 次命中，如 `E0106-P9.jn`；`FC-4` 故障后置泄漏守卫检出，`develop` 基线既有） | runtime/jrt.ts `unwindForFaultTeardown` / `stackbuf` 帧栈回滚 | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D355**](#d355) | `Vec` / `SlotBuf` 析构（`dropValue`）调用 `dropDetachedCells` 时底层缓冲区释放不在 `finally` 中（`jrt.ts:5211`），任一元素析构钩子抛可恢复故障即跳过释放 `buf`，导致容器缓冲区泄漏（`[LEAK] buf Vec<...>` / `SlotBuf`） | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（27 次命中，如 `v6_vec_scope_exit` / `h01_slotbuf_hook`；`FC-4` 故障后置泄漏守卫检出，`develop` 基线既有） | runtime/jrt.ts `dropValue`（`vec`/`slotbuf` 缓冲区释放） | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D356**](#d356) | 带用户 `drop` 钩子的结构体或句柄对象在钩子内抛可恢复故障时，`jrt` 直接跳出而未继续执行合成析构第 2 阶段释放剩余字段/堆盒/句柄载荷（`[LEAK] box`/`inst`/`hobj`），违背 `core/04 §7.6`（17/D-3） | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（56 次命中，如 `E0517-P2.jn` / `h02_phases` / `h03_nested_variants` / `v8_array_scope_exit`；`FC-4` 故障后置泄漏守卫检出，`develop` 基线既有） | runtime/jrt.ts `dropValue` / 钩子异常后第 2 阶段字段合成析构 | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D357**](#d357) | 可空托管闭包字段 `gc? fn() -> void` 调用 `.take()` 时 `jenny check` 零诊断接受，`jrt` 运行期报类型混淆 `illtyped：jrt：gc fn 上没有内建方法 take`（`jrt.ts:3455,7465,7567`） | `T-20261202-fuzz-gc-fault-ops` 3×3000 `--gc-fault` 实测（8 次命中，如 `W0308-P4`/`N12`/`N15`/`N16` 经 G2 变异；`develop` 基线既有） | runtime/jrt.ts `gc fn` 可空方法分派（`.take()`） | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D358**](#d358) | 围栏借用冲突下整体覆写（`rcheck(v) { val g = v[0]; v = Vec.new() }`）先求值分配右值 `Vec.new()`，随后写入 `v` 抛 `RUNTIME_BORROW_VIOLATION` 时未释放已求值的右值 `buf Vec<T>` 导致泄漏 | `T-20261202-fuzz-gc-fault-ops` G4 回归 `E20` `exec_tests.ts:1621`（`NV-2 整体覆写` 经 `FC-4` 故障后置泄漏守卫检出；`develop` 基线既有） | runtime/jrt.ts `write` / 覆写冲突异常路径右值释放 | 🔴 Major | 已验收 | `T-20261203-jrt-fault-teardown-fixes` |
| [**D359**](#d359) | `PropagateExpr`（`o?` / `r?`）作用于具名 `UniqueMove` 绑定时，`peek(o?)` 零诊断放行致 `[UAF]`、`return o?` 检查器记 `moved` 但 `gen.ts` 走 `rt.use` 复制致 `[DOUBLE_DROP]`、`r?.n`（`Res ! E` 经 `D96` 改写为 `FieldExpr(PropagateExpr(r), n)`）致 `[DOUBLE_DROP]` | `T-20261202-d342-shell-implicit-move` 第 0 步全 `BcExpr` 消费点审计（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D359a`/`b`/`c`，基线 `bb865254` 实测） | verify/ownership_checker.ts（`unwrap` / `checkReturn`）+ backend/js/gen.ts（`PropagateExpr` / `retValue`） | 🔴 Major | 已验收 | `T-20261203-controlflow-consume-fixes`（`054f8a1f` + 返工 `2436c445` 自检通过，待独立验收） |
| [**D360**](#d360) | `gen.ts` `block(b, null)`（`:2666`）与 `loopBodyStmts`（`:2680`）对丢弃块尾 `b.tail` 直接发射 `rt.discard(this.gp(b.tail).code)` 而非 `this.exprStmt(b.tail)`：嵌套丢弃控制流壳（无分号块尾 `if true { if true { r1 } else { r2 } } else { r3 }`）走产值路径移交并析构 `r1`，触发 `[READ_MOVED]` | `T-20261202-d342-shell-implicit-move` 第 0 步基线审计（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D360`，基线 `bb865254` 实测） | backend/js/gen.ts `block` / `loopBodyStmts` | 🔴 Major | 已验收 | `T-20261203-controlflow-consume-fixes`（`054f8a1f` 自检通过，待独立验收） |
| [**D361**](#d361) | `val` 解构绑定（`val (a, b) = mk_pair()` / `val (a, b) = if c { ... }`）从语句级临时值派生 `UniqueMove` 借用绑定时既未延长临时寿命也未报 `E0207`，`jrt` 在语句末 `rt.tend` 析构临时后触发 `[UAF]`；且 `borrow_cfg/build.ts:486` 将非消费 `val` 解构宿主降为普通 `ExprStmt`（`dest = "discard"`）致壳宿主绕过消费检查 | `T-20261202-d342-shell-implicit-move` 第 0 步基线审计（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D361`，基线 `bb865254` 实测） | verify/borrow_cfg/build.ts `patternBindStmts` + verify/ownership_checker.ts + backend/js/gen.ts | 🔴 Major | 已验收 | `T-20261203-controlflow-consume-fixes`（`054f8a1f` 自检通过，待独立验收） |
| [**D362**](#d362) | `CatchExpr` 擦除为栈 `dyn`（`val d: dyn Show = r catch _ { r2 }`）时，`gen.ts:4212-4213,4229` 先经 `rt.use` 将 `r` 复制进语句级临时 `$v` 再对 `rt.unwrap($v)` 调 `rt.dynOf`，使胖指针指向语句级临时并在语句出口后触发 `[UAF]`（检查器未报 `E0207`） | `T-20261202-d342-shell-implicit-move` 第 0 步基线审计（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D362`，基线 `bb865254` 实测） | backend/js/gen.ts `CatchExpr` + verify/ownership_checker.ts `originOf` | 🔴 Major | 已验收 | `T-20261203-controlflow-consume-fixes`（`054f8a1f` 自检通过，待独立验收） |
| [**D363**](#d363) | 控制流壳臂尾的 `*p`（`p: heap fn`）栈闭包视图绕过附录 C `R3`：`val f: fn() -> i64 = if c { *p } else { *q }` 与 `f = if c { *p } else { g }` 零诊断，顶层 `val f = *p` 才报 `E0205`（基线既有） | `T-20261202-d342-shell-implicit-move` 独立验收留出探针（报告 [`2026-12-02_d342_shell_implicit_move_acceptance.md`](../tests/2026-12-02_d342_shell_implicit_move_acceptance.md)，探针 `baseline_gap/d363_shell_heapfn_deref_r3.jn`，merge-base 基线同样漏报） | verify/ownership_checker.ts `consumeInitBody` R3 检查 | 🟡 Minor | 已验收 | `T-20261203-controlflow-consume-fixes`（`054f8a1f` 连带修复自检通过，待独立验收） |
| [**D364**](#d364) | `fuzz.ts` `withMain` 剥离包路径后，`import std.mem.{swap, replace}` 被检查器当作未装载外部导入放行，变异「删除实参」得到的 `replace(mut a)` 零诊断送进 `jrt`，报假阳性类型缺陷 `undefined 不能定型为 i64`（真实 `jenny check` 报 `E0346`） | `T-20261202-builtin-prep-1` 批次种子 `598707000` fuzz；验收 [报告](../tests/2026-12-02_builtin_prep_1_acceptance.md) 复核登记 | 测试工具（`compiler/tools/fuzz.ts` 种子包装 / `corpus.ts` 检查器装载） | 🟡 Minor | 开放 | 待排期（与 `D253`/`D270` 同族） |
| [**D365**](#d365) | 类型集泛型形参 `<T: A \| B>` 上所有候选均含同名可见同型字段时，赋值语句左值 `v.x = n` 在 `check.ts:2231` 与 `call_sig.ts:1013` 未接入 `resolveTypeSetField` 误报 `E0339`，与表达式位 `v.x` / `v?.x` / `inc(mut v.x)` 零诊断不对称 | `T-20261202-s2-8-3-next04-cross-sync` 第 0 步 `G-46` 触点实测（基线 `53701647` 复现） | verify/decl_check/check.ts（`AssignStmt`）+ call_sig.ts（`lvalueType`） | 🟡 Minor | 开放 | 待排期（基线既有，不改编译器源码的 `S2.8-3` 不纳入） |
| [**D366**](#d366) | 非 BMP 裸字符字面量（`'🦀'`）被词法 `scanChar` 按 UTF-16 码元计数，误报 `E0105`“字符字面量必须恰好 1 个字符（实得 2 个）”，转义写法 `'\u{1F980}'` 则合法 | `T-20261202-builtin-prep-2` 实施日志告知项第 3 条；验收探针 `baseline_gap_d366_non_bmp_char_literal.jn` 复现（[报告](../tests/2026-12-03_builtin_prep_2_acceptance.md)） | frontend/lexer.ts `scanChar` | 🟡 Minor | 开放 | 待排期（基线既有，与 `D170`/`BG2` 根因独立） |
| [**D367**](#d367) | 只读切片形参与 `mut` 切片形参同源别名传入同一调用（`val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)`），被调方内 `r[0].as_slice()` 元素视图存活期经 `s[0] = …` 覆写元素：`check` 零诊断，`jrt` 报 `[STALE_REF]`（被调方按形参互不别名分析，调用点不按 `Origin` 判两切片实参别名） | `T-20261202-builtin-prep-3` 验收留出探针 `baseline_gap/d367_param_slices_alias.jn`（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)） | verify/ownership_checker.ts 调用点实参排他（`borrowRoots` / 视图实参 `Origin` 重叠）+ core/02 §3.5 / D233 口径 | 🔴 Major | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步已落地，待独立验收） |
| [**D368**](#d368) | 用户类型同时声明 `@operator("[]")` 与 `@operator("[]=")` 时，复合赋值 `s[0] += 2` 运行期不回写（`check` 零诊断，`jrt` 执行后 `s[0]` 仍为原值；直接赋值 `s[0] = 5` 正常） | `T-20261202-builtin-prep-3` 验收留出探针 `baseline_gap/d368_user_index_op_compound_assign.jn`（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)） | backend/js/gen.ts 复合赋值对用户下标算符左值的降级 | 🟡 Minor | 开放 | 待排期（基线既有，与 `D338` 只读下标静态检查根因独立） |
| [**D369**](#d369) | `mut dyn Trait` 独占锁仅锁宿主不锁独占视图绑定自身（`Origin` 拍平 + `core/03 §3.1` 第 2 条按值转发）：经 `mut dyn` 派生只读视图再写、复制 `mut dyn`、跨函数返回转发或闭包捕获转发均 `check` 零诊断，`jrt` 触发 `[STALE_REF]`（并发双独占写更无故障漏过 `jrt`） | `T-20261203-p38-mut-slice-redteam-review`（[P-38 附录 A §A.3 B1](../design/specs/proposal/explicit_mut_slice_proposal.md#b1独占性缺少承载者借链令牌未定义所借鉴的-mut-dyn-基线实测-6-处漏洞)），基线探针 `Q01`/`Q01c`/`Q01d`/`Q04`/`Q05`（`develop` `62df1396` 实测） | verify/ownership_checker.ts（`originOf` 拍平、`exclusiveHit`、闭包/`FlowImpl`）+ core/03 §3.1 第 2 条 | 🔴 Major | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步已落地，待独立验收） |
| [**D370**](#d370) | 泛型形参 `U` 接受 `mut dyn Trait` 实参（隐式推断或显式 `id<mut dyn Tm>`）时，泛型体内对只读形参 `u: U` 的合法多用（`f(u, u)`、`return u`）在实例化后复制出多份并发独占视图：`check` 零诊断，`jrt` 触发 `[STALE_REF]` | `T-20261203-p38-mut-slice-redteam-review`（[P-38 附录 A §A.3 B2](../design/specs/proposal/explicit_mut_slice_proposal.md#b2写权随类型走--泛型替换--在只读形参位上复制出多份独占视图)），基线探针 `Q02`/`Q08`/`Q11`（`develop` `62df1396` 实测） | verify/decl_check（泛型实参 `IsExclusiveView` 检查）+ next/01 泛型实参隐式约束 | 🔴 Major | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步已落地，待独立验收） |
| [**D371**](#d371) | `arena(mut) []i64.get_mut()?` 派生的局部守卫视图 `m: []i64` 在分支内被 `val _ = own m` 移交后，分支外 `bump(mut m[0])` 检查器零诊断接受，运行期触发 `[READ_MOVED]`（`develop` `6b248469` 基线既有 1:1 复现） | `T-20261203-jrt-fault-teardown-fixes` 实施期常规档新种子 fuzz（`seed=675988000`，种子 `E0325/E0325-P2.jn` 经「分支内新绑定（只在分支内用）」变异） | verify/ownership_checker.ts（`own` 对 `[]T` 视图/arena 守卫绑定未标记移交）+ backend/js/gen.ts | 🔴 Major | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步已落地，待独立验收） |
| [**D372**](#d372) | 非 `gc` 宿主位置上的可空托管引用 `.take()`（局部 `var f: gc? fn() -> i64` 或 `var n: gc? Node`、普通结构体字段 `p.cb` / `p.n`）被 `gen.ts` 按 `gc` 载荷方法调用降级（先 `rt.gcRefVal` 解引用再 `rt.call(值, "take")`）：`check` 零诊断，`jrt` 报 `illtyped`（`gc fn 上没有内建方法 take` / `未定义的方法 rec.take`；空值时 `gcRefVal 期望 gc 引用，得到 null`）；经 `gc` 宿主字段路径（`c.cb.take()`、`c.n.take()`）正常 | `T-20261203-jrt-fault-teardown-fixes` 独立验收留出探针 `H05`/`H05b`/`H05c`（[报告](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)），merge-base 基线 `50757e0e` 1:1 复现 | backend/js/gen.ts 方法调用降级（`gc?` 接收者 `Nullable.take` 与 `gc` 载荷自动解引用分派）+ runtime/jrt.ts `gcEnterMethodGuard` | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D373**](#d373) | `while` 条件含模式匹配（`while mk_opt() is some(a)`、`while mk_opt() is some(own a)`、`while true && (mk(), one()) is (a, _)`）时，`gen.ts:3139,3158` 在 `declareMatches` 与循环体 `loopBodyStmts` 之前即发射 `rt.tend(m)` 提前销毁临时被测宿主（且 `IsTestExpr` 路径漏发 `rt.consumeMatchHost`）：`check` 零诊断，`jrt` 报 `[UAF] 位置 <临时> 的存储已释放` | `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D373a`/`b`/`c`，基线 `b76fa84e` 实测） | backend/js/gen.ts `whileStmt` | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D374**](#d374) | `T?` 可选链 `OptChainExpr` 两项内存违例：① `peek_opt(w?.r)`（`w: Wrap?`、`r: Res` 为 `UniqueMove` 字段进只读实参）经 `jrt.optChain` 调 `this.use(this.subLoc)` 浅复制 `UniqueMove` 并放进临时析构，触发 `[DOUBLE_DROP]`；② `mk_wrap()?.n`（临时宿主）在 `gen.ts:4214` 调 `this.gp(e.target)` 而非 `this.gplace(e.target)` 未挂入 `rt.tmp`，触发 `[LEAK]` | `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D374a`/`b`，基线 `b76fa84e` 实测） | backend/js/gen.ts `OptChainExpr` + runtime/jrt.ts `optChain` + verify/ownership_checker.ts | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D375**](#d375) | 带初值的 `heap fn` `own` 捕获（`new heap fn[own x = r]()`）在 `gen.ts:2323` 调 `this.gv(c.init)`（`rt.use` 浅复制）而非 `rt.take` 移交，而检查器已将 `r` 置 `moved`：`check` 零诊断，`jrt` 在函数出口与闭包析构时触发 `[DOUBLE_DROP]` | `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D375`，基线 `b76fa84e` 实测） | backend/js/gen.ts `closure` | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D376**](#d376) | 元组解构左部借用绑定搭配右部 `own` 移交（`val (c, d) = own tmp`，其中 `tmp: (Res, i64)`、`c` 未写 `own`）时，`own tmp` 将宿主移入语句级临时并在语句末销毁，而 `c` 仍借用该临时槽：`check` 零诊断，`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`（`origin/develop` 基线 1:1 复现） | `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` 新种子 fuzz（`seed=180747001`，种子 `E0207/E0207-P38.jn` 经「加上 own」变异；`origin/develop` 基线 1:1 复现） | verify/ownership_checker.ts（模式借用绑定对 `own <place>` 临时宿主漏报 `E0207`） | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D377**](#d377) | 只读 `gc` 句柄形参上显式写 `own c` 传给 `<T: SharedValue>`（`make_cb(own c)`）时，检查器按 `SharedValue` 放行，但 `gen.ts` 发射 `rt.take(c)` 将驱动宿主槽标记为 `moved` 而未清复合根：`--gc-audit=stress` 报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED]`（`origin/develop` 基线 1:1 复现） | `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` 新种子 fuzz（`seed=180747003`，种子 `W0308/W0308-N16.jn` 经「实参模态 → own」变异；`origin/develop` 基线 1:1 复现） | backend/js/gen.ts（`OwnExpr` 对 `gc` / `SharedValue` 句柄按 `rt.take` 而非 `rt.use` 发射） | 🟡 Minor | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D378**](#d378) | `E0106` / `E0202` 诊断文案与修复建议推荐“放入内层块 `{ ... }`”以提前结束独占视图借用，但 Jenny 文法不存在裸块语句（裸 `{ ... }` 报 `E0105`），会误导用户与 AI 自愈（关联 `P38-Q14`） | `T-20261204-p38-2-jrt-oracle-and-formal` 第 0 步核对补充（`claude-acceptance`，2026-12-04） | verify/ownership_checker.ts（`:140`/`:142`/`:3357`/`:3668`） | 🟡 Minor | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D379**](#d379) | 非 `drop` 钩子内对结构性 `SharedValue` 字段/元素（`own b.s`、`own a[0]`、`own w.c`，其中 `s: String`、`c: gc Ctrl`）执行 `own` 时，检查器按 `core/02 §3.3` 与 `E0214-P2` 放行并保持宿主 `Alive`，但 `gen.ts` `OwnExpr` 发射 `rt.take` 调用 `moveField` 将该字段/元素标为已移出：`check` 零诊断，`jrt` 后续读取触发 `[READ_MOVED]` | `T-20261204-wave3-final-red-majors` 第 0 步 `OwnExpr` 全分类审计（基线 `eb381c62` 实测，探针 [`step0_repro.jn`](../tests/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn) `D379a`/`b`/`c`） | backend/js/gen.ts（`OwnExpr` 结构性 `SharedValue` 投影与 `drop` 钩子内 `self.f` 分流） | 🔴 Major | 已验收 | `T-20261204-wave3-final-red-majors` |
| [**D380**](#d380) | `if` / `guard` / `match` 的被测宿主写 `own o`、同时载荷写 `own` 子绑定（`if (own o) is some(own x)`、`guard (own o) is some(own x) else`、`match own o { some(own x) -> … }`，`guard (own t) is (own c, d) else`）一律误报 `E0201`（“绑定 o 已移交，不能再 own”），与 `val (own c, d) = own tmp` 放行不一致；`D376` 新增的 `E0207` 修复建议“改用 `own x`”在 `guard (own o) is some(x)` 形态下因此走不通（可绕行写 `guard o is some(own x)`） | `T-20261204-wave3-final-red-majors` 独立验收留出探针 `A5`（[报告](../tests/2026-12-04_wave3_final_red_majors_acceptance.md)），merge-base 基线 `43f6fb8f` 1:1 复现 | verify/ownership_checker.ts（模式 `own` 子绑定经 `placeRoots` 剥离宿主 `own` 后对已移交宿主重复记移交）；规范 core/02 §4.x 未写明“宿主 `own` + 载荷 `own`”组合是否合法 | 🟡 Minor | 开放 | 待排期（基线既有误拒，不触发运行违例；与本单 `D372`～`D379` 根因独立；是否合法须先核规范，有歧义则请用户裁定） |
| [**D381**](#d381) | `new gc` 构造与函数体内局部 `gc` / `gc?` 类型标注的内层为视图结构体（如 `struct Box { s: []i64 }`）时漏报 `E0203`，视图经 `gc` 宿主逃逸，`jrt` 报 `[STALE_REF]` | `T-20261202-s2-8-z-promotion-closeout` 独立验收（`claude-acceptance`，2026-12-04） | decl_check 构造器组合矩阵（`new gc` / 局部类型标注） | 🔴 Major | 待验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D382**](#d382) | `catch err` 捕获错误联合返回值（`T ! (E1 | AnyError)`）并在处理块内使用 `err` 时，`check` 抛内部错误 `TyCoverageError`（`err` 的 `IdentExpr` 无类型）；单错误 `T ! E` 与全擦除 `T!` 正常 | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | sema `catch` 绑定定型（错误联合） | 🟡 Minor | 开放 | 待排期 |
| [**D383**](#d383) | `uncheck(v) { … }` 围栏块尾表达式（无分号的最后一条，含其内嵌 `if` 块）不做序列结构冻结检查：`v.push(1)` / `v.clear()` 落在块尾时漏报 `E0202`（`bounds_prover.ts` `scanTop` 的 `UncheckStmt` 分支只遍历 `body.stmts`） | `T-20261205-spec-clean-1-foundation` 实施方告知、独立验收复现（`claude-acceptance`，2026-12-05） | verify/bounds_prover.ts | 🟡 Minor | 开放 | 待排期 |
| [**D384**](#d384) | 差分模糊检查器已拒变异体（`E0345/E0345-P105.jn` 经「去掉类型标注」删去 `: gc? Node` 后检查器报 `E0311`/`E0312`/`E0345`）在 `fuzz.ts` 绕过检查器强跑时，未定型局部槽 `o` 未登记影子根而实际接住 `own g`，后续 `new gc` 安全点审计报 `[GC_AUDIT_MISSED_ROOT]`（`develop` 基线 `1182a735` 1:1 复现） | `T-20261205-jrt-profiler-a2` 实施期新种子 fuzz（`seed=289949000`） | backend/lower/gc_roots.ts + tools/fuzz.ts（绕过检查器强跑未定型局部槽） | 🟡 Minor | 开放 | 待排期（检查器已拒 `E0311`/`E0312`/`E0345`，非健全性缺陷） |
| [**D385**](#d385) | `--allow-vnext` 模式下对 `p: raw Node` 在无 `mask [Unsafe]` 的纯函数中直接访问字段 `p.x` 零诊断静默放行（`member_access` 把 `raw` 当普通引用自动脱壳，`FFI-P6`） | `P-02 v3` 基线探针 `FFI-P6` 与独立评审 Minor 5（`T-20261206-p02v3-and-p39-proposals`） | verify/decl_check/member_access.ts（`raw` 引用构造器成员查找） | 🟡 Minor | 开放 | `S4.1a` 关闭（默认模式由 `E0109` 门禁阻断） |
| [**D386**](#d386) | 用户常量泛型结构体 `struct S<T, const N: isize>` 的 `impl<T, const N: isize> S<T, N>` 实例方法在 `borrow_cfg/types.ts` `selectMethodSig` 未绑定 `const N` 返回 `null`，致 `ownership_checker` 全量漏检 `mut self`/`own self`/`FlowImpl`（`E0106`/`E0211`/`E0201`/`E0202`），默认模式零诊断放行，`jrt` 报 `[STALE_REF]` / `[READ_MOVED]` | `P-39 v1.1` `SmallVec<T, const N: isize>` 修订实测探针（`T-20261206-p02v3-and-p39-proposals`） | verify/borrow_cfg/types.ts `selectMethodSig` / `matchCorePattern`（常量泛型形参绑定） | 🔴 Major | 待验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D387**](#d387) | 返回独占视图（`mut []T` / `mut dyn`）的函数带有 `ensures` 后置契约子句时，`gen.ts` / `jrt` 在退出后置契约作用域（`rt.exit`）时提前弹出返回切片的独占借用标签，`check` 零诊断，`jrt` 调用方读写该切片误报 `EXCLUSIVE_VIOLATION: 经已释放的独占借用标签` | `P-39 v1.1` `SmallVec` `as_mut_slice` 修订实测探针（`T-20261206-p02v3-and-p39-proposals`） | backend/js/gen.ts（`ensures` 包装返回值）+ runtime/jrt.ts `exit` 独占标签生命周期 | 🟡 Minor | 待验收 | `T-20261207-pre-c99-red-majors`（已修，待验收线关闭） |
| [**D388**](#d388) | `??` 左侧是全字面量的二元算术（非可空，如 `(1 + 1) ?? 2.5`、`(1 << 1) ?? 2.5`）、右侧是浮点字面量、整体进 `f64` 去向时 `check` 零诊断，`jrt` 运行期 `illtyped`“int 不能定型为 f64”；`1 ?? 2.5`、`x ?? 2.5`（`x: i64`，报 `E0345`）表现正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V01_coalesce_lit_binary_float`；merge-base `23dbe008` 基线同样复现） | decl_check `??` 壳左侧字面量算术定型 / 右侧合流 | 🟡 Minor | 开放 | 待排期（基线既有，与切片 C-2 移位根因独立；建议随切片 C 后续单） |
| [**D389**](#d389) | 字面量左操作数、非字面量移位量的移位（`1 << x`，`x: i64`）放在无期望元组分量 / 数组元素里（`(1 << x, 2).p0`、`[1 << x][0]`）时误报 `E0348` 能力缺口；`(1 << x).as<i64>()`、`val y: i64 = 1 << x` 正常 | `T-20261205-slice-c-2-literals-shells` 复核验收（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/V02_shift_var_amount_tuple`；merge-base `23dbe008` 基线同样复现） | decl_check 字面量容器定型（`solver.ts` 只读求解 / `synth` 元组与数组） | 🟡 Minor | 开放 | 待排期（基线既有误拒，非健全性；建议随切片 C 后续单） |
| [**D390**](#d390) | 移位量是含浮点字面量的 `if`/`match` 壳（`1 << (if c { 2.5 } else { 1.5 })`、`x << (if c { 2.5 } else { 1 })`）时报 `E0345`“右操作数须为整数类型，实得 `f64`”，基线按 `R02 §1.1` 第 4 条对每个浮点字面量叶子报 `E0313`；仍拒绝，仅诊断码漂移 | `T-20261205-slice-c-2-literals-shells` 二轮复核（[`2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md`](../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md)，探针 `rework2/T01`–`T04`；用户决策 Q2 选 A 登记留后续单） | decl_check `solver.ts` `solveBinaryOperandsInfer` 移位量期望下推 | 🟡 Minor | 开放 | 切片 C 后续单（`C-3`/`C-4`，本单引入、经用户同意缩小范围） |
| [**D391**](#d391) | 泛型枚举单元变体两侧都无类型来源时作比较操作数（`Opt.N == Opt.N`，`enum Opt<T> { S(T), N }`）`check` 零诊断放行；同族的元组变体（`P.A(0) == P.A(0)`，载荷不含 `T`）与 `g(Opt.N)` 已报 `E0345` | `T-20261205-slice-c-3-single-pass-inst` 独立验收（[`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md)，探针 `c11_enum_cmp_undet.jn`；merge-base `019fed60` 基线同样复现） | decl_check 泛型单元变体 `FieldExpr` 无期望定型 / 比较运算 | 🟡 Minor | 开放 | 待排期（基线既有误收、无运行违例；建议随切片 C 后续单） |
| [**D392**](#d392) | 非可空实参进泛型 `T?` 形参、调用结果无期望（`wrap(q) == null`、`wrap(q) ?? 0`、`if wrap(q) == null`，`fn wrap<T>(x: T?) -> T?`，`q: i64`）时按实参合一绑不出 `T`：merge-base 靠占位自绑定零诊断放行（被调用到 `T` 字典即运行期 `unrunnable`），切片 C-3 关 `D347` 后改报 `E0345` / `E0348`（失败关闭，误拒） | `T-20261205-slice-c-3-single-pass-inst` 返工复核（[`2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`](../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md)，探针 `rework/r07`、`rework/r08`、`rework/r06`） | decl_check `operators.ts` `instantiateSig` 第 3 步按实参合一（可空形参提升） | 🟡 Minor | 开放 | 待排期（基线既有推断缺口，建议随切片 C-4 或后续单） |
| [**D393**](#d393) | 逐层二元求解对左深链重复收集整棵左子树：纯字面量深链与带错深链检查耗时超线性（约三次方） | C-4 验收 | decl_check / 推导引擎 | ⚪ 结构债 | 开放 | 待排期（推导引擎后续单） |

## 条目详情

### D41

> **补丁指标未达 G1，多趟求值归并记账待清零**

- **来源**：S5 验收
- **归属**：S6
- **运行违例**：否
- **现象**：补丁指标没有达到 G1 目标：对 `r15-s4-accepted` 为 S 49（目标 37）、F 22（17）、T 8（1）、W 100（72）、K 36（28）、G 9（8）；T、W 相对基准净增（+2、+2）。实施方在日志 §11.5 逐项列了“保留且有理由”。本线判定见报告 §11.6：T 中只有 `armOrg`（臂尾来源须在臂作用域内算）理由成立；`branchDest` 是去向的侧信道（与已退役的 T1 同形，可改为传参）；`checkedOnce`、`callInst`/`ctorInst`、`assocAmbig`/`assocOverlap` 都是同一节点被多次求值的去重或归并记账，单趟求值后应当消失；`consumed` 在 S6 复核。S、W、K 的余量主要是 `borrow_cfg` 节点表示上的正常分派
- **复现**：`patch_census.py`
- **修法 / 关闭条件**：S6 改 `borrow_cfg` 节点表示时复测，T、W 不再高于基准
- **状态轨迹**：
  - 部分关闭（`599c78d`；S6 验收（2026-11-09，报告 §12）复核：T 6、W 98，回到 `r15-s4-accepted` 的水平，S6 准出要求满足。G1 目标未达，余量是 `callInst` / `ctorInst` / `assocAmbig` / `assocOverlap` 这一族多趟求值的归并记账，转到 b-4 之后的推导引擎重构）
  - → 已排期（2026-12-02，用户确认）：余项随切片 C“局部双向约束求解器重构”根治，须在 `M0.2.3` `C99-0` 开工前合入；结构设计卡单 [`T-20261202-slice-c-solver-design`](../handoff/T-20261202-slice-c-solver-design.md)（批次 `B-20261202-slice-c-solver-design`），实施窗口按 `S2.8-0` 盘点结果定
  - → **已修，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst`：删除 `context.ts` 中 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`/`instUndet` 及 `noteCall`/`noteCtor`/`mergeArgs`/`notePrio`，移除 `decl_rules.ts` 延后结算与泛型函数值整文件补扫，重写 `post_inst.ts` 直接遍历 Core AST `e.inst`，同步清理 `probe_guard.ts`；`git grep` 0 命中，`patch_census` `decl_check*` `T: 4 → 0`、全仓 `T: 9 → 5`；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md）**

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

### D61

> **字段可见性没有条文**

- **来源**：D56 设计 v2（§6.1 第 5 条、§10 裁定项 5）
- **归属**：规范
- **运行违例**：否
- **现象**：跨包读私有字段、跨包构造含私有字段的结构体今天都接受。实测：`import std.net` 后 `s.fd`（`std.net.TcpStream` 的 `fd` 没有修饰符），以及 `net.TcpStream { fd: 1 }`。规范里没有找到字段可见性的条文（surface/02 §4.3 只在门面重导出处提到“公开字段”）
- **复现**：设计 §6.1 第 5 条
- **修法 / 关闭条件**：字段可见性写进规范（走规范变更），再按条文实现
- **状态轨迹**：
  - **已拍板，待 `S2.2` 后独立切片落地**（2026-11-12，[P-26 附录 C](../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md#附录-c拍板结论)：§9 全部 12 项按建议拍板——方案 B 默认模块内私有、`E0519_FIELD_NOT_VISIBLE`、`FV-5(b)`、`11a`、`12a`；落地时关闭）
  - → **已修，待验收线关闭**（2026-11-26，实施单 `T-20261117-p26-field-visibility`，提交 `67b077a4`：根本解决；更新 `surface/02` §1.1、`next/00` `VariantField`、`next/08` `E0519_FIELD_NOT_VISIBLE`、`next/10` 布局注记；落地 `canSeeInModule`/`isFieldVisible`/`checkFieldVisible` 覆盖七类受控站点与 `parseVariantField`；新增 `E0519-N1`～`N42` / `P1`～`P12`、`E0105-N22`～`N25` / `P3` 共 59 条语料；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-11-26_p26_field_visibility_acceptance.md）**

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

### D77

> **配对 `.jni` / `.jn` 的 `struct` 声明没有核对**

- **来源**：S2.1c T7（P-26 §1.2 第 17～19 行）与 P-26 独立评审 `B2`，实施方请登记
- **归属**：规范（P-26 待裁定项 12）+ 编译器
- **运行违例**：否（今天字段无可见性；P-26 落地后 ③ 会让 `.jn` 单方面改变蓝图承诺的可见性）
- **现象**：① `.jni` 里写无修饰符 `struct` 不报（`surface/02` §1 写“严禁出现”）；② `.jn` 里写 `pub struct` 而 `.jni` 不声明不报；③ 同一 `struct` 在两处各写一份、字段不同时不报重复，而且生效方向不一致：单独检查本模块时以 `.jni` 为准，被别的模块导入时 `mergePairedAst` 丢掉 `.jni` 的、保留 `.jn` 的
- **复现**：P-26 复现件 `probes/pair`；附录 B 的 `B2`
- **修法 / 关闭条件**：随 P-26 v2 的裁定项 12 定规则；①② 可先按 `surface/02` §1 现行条文补检查
- **状态轨迹**：
  - **已拍板，待随 P-26 切片落地**（2026-11-12，[P-26 附录 C](../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md#附录-c拍板结论) `#12`：③ 按 `12a` 拍板——`.jn` 可省略，若写须逐项一致且 `mergePairedAst` 以 `.jni` 为准，不一致复用 `E0317`；①② 按 `surface/02` §1 同切片补检）
  - → **已修，待验收线关闭**（2026-11-26，实施单 `T-20261117-p26-field-visibility`，提交 `67b077a4`：根本解决；按 2026-11-26 用户裁定，③ 沿用现行 `surface/02 §1` 的 `E0114`/`E0115` 口径并在 `blueprint_signature.ts` 补齐 `struct` 字段可见性（禁 `.jn` 对 `.jni` 私有字段单方面加修饰符）、字段默认值与 `invariant` 一致性校验，② 已由现行 `E0115` 覆盖；① 登记 `E0118_PRIVATE_ITEM_IN_BLUEPRINT` 并落地 `checkPrivateInBlueprint` 覆盖 8 类顶层声明、`@builtin` 与结构体私有字段豁免；新增 `E0118-N1`～`N8`/`P1`、`E0114-N36`～`N41`/`P21`、`E0519-P8` 共 17 条语料及直检 `.jni` 单测；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-11-26_p26_field_visibility_acceptance.md）**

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

### D127

> **泛型实例化后只复查签名、字段和类型实参位置，不复查函数体内出现的类型**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2 第 8 项）
- **归属**：编译器（`decl_check` 实例化点；建议与 `D125` 同一切片）
- **运行违例**：否（漏报）
- **现象**：next/01 §3.1 第 4 条、next/00 §1.7.1 第 3 条写“实例化签名、函数体中出现的每个类型（含 `new` 结果类型、局部绑定类型）再过一次矩阵”。`fn boxed<T>(own x: T) -> i64 { val h: heap T = new heap own x … }` 以 `heap U` 调用，零诊断（应在实例化点报 `E0305`）；签名位 `-> heap T`、字段 `Box<heap U>`、别名、显式 / 推断实参、方法实参都已报 `E0305`
- **复现**：`2026-11-15_spec_pending_markers_census_probes/a8_body_only`、`a8_body_opt`（对照 `a8_field_inst`、`a8_boxed_ret`）
- **修法 / 关闭条件**：体内 `new` 结果类型、局部绑定类型代入后过矩阵；语料
- **状态轨迹**：
  - 开放（待排期；用户 2026-11-16 裁定 `D128` 取 A，`D125`、`D127`、`D128` 合成“泛型实例化检查”切片）；
  - → 2026-11-22 用户拍板 `P-33`：范围收窄为“`next/01 §4.1` 第 4 条其余两阶段良构谓词与外层 `T?` 的实例化后复查（含函数体）”，承接 `r06`、`r12`，**不随 `P-33` 关闭**
  - → 2026-11-23 `T-20261123-s2-3-1a-arena-gate-typing` 推进（`P-33 §9`）：`ArenaStorable` 移出两阶段名单改为定义处自动标记约束，范围再缩小，待独立验收（继续开放）
  - → **已验收（根本，报告 2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md；`ArenaStorable` 移出部分，条目继续开放）**
  - → 已排单（2026-11-27 用户拍板 Wave 2 排雷 Q8 取 A：S2.4 前单立清障单；批次 `B-20261127-s2-4-prep-cleanup` `T-20261127-s2-4-prep-cleanup`，P-29 合入后开跑）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-s2-4-prep-cleanup` 提交 `cb917c15`，根本解法：新建唯一入口 `decl_check/post_inst.ts` 表驱动覆盖签名/字段/别名/函数体/闭包体/impl 方法/算符/传递实例化与配对/跨模块，删 `nestedRefAfterSubst` 与 `fnTypeidParams` 旁路，补 39 条语料、`E0305`/`E0335`/`E0340`/`E0713` 65/65 与全量回归 41/41 通过）
  - → **已验收（根本，报告 2026-11-27_s2_4_prep_cleanup_acceptance.md）**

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

### D133

> **`DropEff` 未计入效果推导（已有交接单，原未进台账）**

- **来源**：规范“编译器待补”标记清点（[清点报告](../tests/2026-11-15_spec_pending_markers_census.md) §2；core/04 §5.4 落地状态说明）
- **归属**：编译器（`effect_inferencer.ts`，需 `borrow_cfg` 的 `Moved`）；按已有交接单
- **运行违例**：否（漏报）
- **现象**：lib 授予 `IO`、根包授予 `[]`，`val r: Res = mk()`（`Res` 的钩子里 `io.println`）零诊断，对照根包直接 `io.println` 报 `E0204`。2026-11-12 用户裁定拆成独立任务，计划 §7 表 2″、[`T-20261112-dropeff-inference`](../handoff/T-20261112-dropeff-inference.md)（先交结构设计卡），`S2.2` 已于 2026-11-15 合回 `develop`，可以开工
- **复现**：`2026-11-15_spec_pending_markers_census_probes/de/case.jn`、`de/ctl.jn`
- **修法 / 关闭条件**：交接单“准出”各条
- **状态轨迹**：
  - 开放（已有交接单，等派发）
  - 开放（2026-12-02 `claude-code` 开工，结构设计卡 v1 [`dropeff_inference_design.md`](../plan/archive/dropeff_inference_design.md) 待验收线评审；分支 `DropEff`）
  - → **已修，自检通过待独立验收**（2026-12-02 `claude-code`，[任务日志](../log/tasks/T-20261112-dropeff-inference.md)；根本解决：σ 析构点事实 + `DropEff` 分解 + `dropCalls` 实例化，`core/04` §5.4 第 6 行按用户裁定补“及栈闭包字面量”；语料 `E0204-N11`～`N43`、`P10`～`P25`，单测 `tests/sema/dropeff_tests.ts`）
  - → 验收退回返工（2026-12-02 `agy-acceptance`，[验收报告](../tests/2026-12-02_dropeff_inference_acceptance.md)：`B1` 未认领 `own` / 无 `own` 子绑定的消费解构漏记，`B2` 用户算符 / 模块限定函数值 / `mod.Type.f` 未走泛型实例化管道，`B3` trait 默认体 `Self` 污染上游包且漏 `E0506`，`B4` Gate 1b 提供包取错，`B5` 撤回变异 5 刀存活）
  - → **返工已修，自检通过待独立验收**（2026-12-02 `claude-code`，均为根本解决：`own` 移出未认领计临时值；算符调用点 `inst.opCall`；`mod.Type.f` 按声明身份键沿重导出边查；trait 默认体 `Self` 记 `dropCalls` 参数、调用点与继承 impl 实例化并报 `E0506`；析构边带类型提供包路径 `via` 逐边核对；`T ! E` 上 `?.` 的不可达分支删去。新增语料 `E0204-N44`～`N63`、`P26`～`P34`、`E0506-N2`、`P2`，单测 D133-8～10）
  - → **已验收（根本，报告 [2026-12-02_dropeff_inference_acceptance_rework.md](../tests/2026-12-02_dropeff_inference_acceptance_rework.md)）**（2026-12-02 `agy-acceptance` 复验通过）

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

### D139

> **检查器左深递归的栈深余量小**

- **来源**：检查器小单验收（[验收报告](../tests/2026-11-16_checker_small_acceptance.md) §4）
- **归属**：编译器（单趟推导重构时改迭代或显式栈）
- **运行违例**：否（结构风险）
- **现象**：`checkRulesAt` 沿左深二元树递归，帧上每多一个局部变量可检的最大项数就下降；E38 `add500` 起点极限 509、检查器小单拆函数后 518，阈值 500
- **复现**：E38 `add500`；小单日志 §3.3
- **修法 / 关闭条件**：改为不依赖调用栈深度；在此之前改这条路径的单在日志里写新极限（Batch 2 后可检的最大项数：起点 `f5ddd59c` 519，终态 526，同一台机器同一口径实测）
- **状态轨迹**：
  - 开放（待办）
  - → **已修，待独立验收**（2026-12-07，`T-20261205-slice-c-4-explicit-stack-perf`：`solver.ts` `collectIter`、`synth.ts` `settleOptChains`/`synthSettled`/`isDeferrableLitExpr`/`bindCond`、`check.ts` `runCheckStack`/`checkBinaryExprRules`/`checkRulesAt`/`litFits`、`bounds.ts` `walkTypes`、`post_inst.ts` `walkInstAndOps`、`literals.ts`、`type_utils.ts` `placeKey`、`unprovable.ts` `probeRef` 全面改显式堆工作栈迭代；`decl_check` 左深加法链实测可检上限 2,905 项〔经 `coreOf`〕/ 5,000+ 项〔直造 Core AST〕，端到端 CLI 上限 946 项〔受下游 `ownership_checker.ts:3577` 限制〕；`E47` #45/#46 锁死）
  - → **已验收（根本，报告 2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md）**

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

### D153

> **空元组 `() == ()` 被 `E0339` 拒绝**

- **来源**：[`T-20261117-s2-2-exit-fixes`](../log/tasks/T-20261117-s2-2-exit-fixes.md) §3（D149 探针 `d144/unit_eq`）
- **归属**：`decl_check.ts` `satisfiesTrait` `TypeTuple`
- **运行违例**：否
- **现象**：`satisfiesTrait` 的 `TypeTuple` 分支对 0 个或 8 个以上分量一律返回假，next/01 §1.2 第 2 条只写“匿名元组 `(T1, T2, ...)` 条件内建满足 `Eq` / `Ord` / `Hash`”，没有写 0 元组也没有写分量上限。起点就有，本单未改（不在 `D149` 的 7 格里）
- **复现**：`2026-11-17_s2_2_4_acceptance_probes/d144/unit_eq.jn`（期望表里写“接受”，是验收线按条文推的）
- **修法 / 关闭条件**：**用户 2026-11-17 按建议裁定：并入 `D134` / `P-29` 同批处理**——`()` 在语法层拒绝后 `() == ()` 不再存在；同时删去 `satisfiesTrait` 中硬编码的 8 元数上限，任意 $\ge 2$ 元组按分量递归满足 `Eq` / `Ord` / `Hash`
- **状态轨迹**：
  - 开放（已裁定，随 `D134` / `P-29` 第一步同批落地）
  - → 已排单（2026-11-26，随 P-29 第一步：批次 `B-20261126-wave1-tail` 第 2 单 `T-20261126-p29-tuple-step1`）
  - → **已修，待独立验收**（2026-11-26 `T-20261126-p29-tuple-step1`，根本解决：语法层 `()` 报 `E0105` 并删去 `bounds.ts` 8 元上限，任意 `>= 2` 元组按分量归纳满足 `Eq`/`Ord`/`Hash`/`Default`/`Clone`，补 `E0105-N26`～`N28` 与 `E0515-P41`）
  - → **已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**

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

### D164

> **字面量元组作比较运算符操作数：`==` 检查器内部错误崩溃，`<` 误报 `E0345`（起点就有）**

- **来源**：[`T-20261116-p29-variadic-type-params-proposal`](../log/tasks/T-20261116-p29-variadic-type-params-proposal.md) §1.7（探针 `d01`、`d08`、`d09`）
- **归属**：`decl_check.ts` 二元运算符：元组字面量操作数没有向上提供类型（期望类型定向缺口）
- **运行违例**：否（失败关闭：崩溃不是错放；`<` 是误拒）
- **现象**：`fn r1() -> bool { return (1, 2) == (1, 2) }` 在 `decl_check` 不报错，覆盖断言（`ty_coverage.ts`）抛 `TyCoverageError`：“`decl_check` 未报错，但 2 个值位置的表达式没有类型（`TupleExpr@…`）”，`jenny check` 以栈追踪退出；`(1, 2) < (1, 3)` 报 `E0345`：“`<` 的操作数须为数值类型，实得 `(i64, i64)`”。带类型的绑定 `a == b`、`a < b` 正常（`d07`）；`D144` 的矩阵只用带类型绑定，没有覆盖字面量操作数
- **复现**：`2026-11-17_p29_probes/cases/d01_eq.jn`、`d08_cmp_literal.jn`、`d09_cmp_literal_lt.jn`
- **修法 / 关闭条件**：元组字面量作比较操作数时按另一侧 / 自身分量定型；补 E28 `CMP/` 字面量操作数格；与 `P-29` 无依赖，建议先于其第一步修
- **状态轨迹**：
  - 开放（Minor；失败关闭的内部错误 + 一处误拒）
  - → 已排单（2026-11-26 用户定并入 `D287` 小单，作 P-29 前置；批次 `B-20261126-wave1-tail` 第 1 单 `T-20261126-d287-d164-call-moved-tuple-cmp`）
  - → **已修，待独立验收**（2026-11-26 `T-20261126-d287-d164-call-moved-tuple-cmp` 提交 `29a43b87`，根本解决；按用户决策 Q1 选 B 放宽字面量元组比较按自然型默认 `i64`/`f64`，补语料 10 例与 E28 `CMP/lit_tup` 21 格）
  - → **已验收（根本，报告 2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md）**（2026-11-26 `claude-acceptance`：撤回变异 M4～M6 全红、留出探针 H20～H35 全符；同根因顺带放行标量 `bool`/`str`/`char`/数组字面量有序比较，探针 H20 锁定；规范 core/01 §1.1 回填登记 G-41）

### D165

> **`val` 解构里的 `own` 绑定不判宿主是否可消费（起点就有）**

- **来源**：[`T-20261116-p29-variadic-type-params-proposal`](../log/tasks/T-20261116-p29-variadic-type-params-proposal.md) §5.1 第 18 行（探针 `s10`、`s11`）
- **归属**：`borrow_cfg/build.ts` `val` 解构的绑定产生点（`match` / `is` 前置了 `own` 宿主语句，`val` 路径没有走同一处）或 `ownership_checker` 的 `val` 分支
- **运行违例**：否（`jrt` 无法运行此写法，不会出运行期违例；但检查器放行了“从借用的宿主里移出”）
- **现象**：只读形参 `h: H` 上写 `val H { own v, n } = h`（`v` 是 `Vec`），检查器**接受零诊断**；同一个宿主上的 `match h { H { own v, n } -> … }` 与 `if h is H { own v, n }` 都报 `E0211`：“绑定 h 只是借用，没有可移交的所有权”（core/02 §4.3：消费型 `own` 模式的前提是该位置的值本身可消费）；`own s.v` 的直接写法也报 `E0211`（`s4`、`s5`）。`jrt` 不支持 `val` 解构（`D147`），所以这个漏判在运行级验证里看不到
- **复现**：`2026-11-17_p29_probes/cases/s10_ro_destructure_vec.jn`、`s11_ro_match_own.jn`
- **修法 / 关闭条件**：`val` 解构与 `match` / `is` 走同一个绑定产生点（含 `own` 宿主语句）；补语料 `E0211` 反例；`D147` 补 `jrt` 支持后做运行级验证；元组 `val` 解构（`P-29`）会继承它，建议并入 `P-29` 第一步
- **状态轨迹**：
  - 开放（Major 候选：检查器放行借用宿主上的 `own` 移出；`jrt` 暂不可达，待验收线定级）
  - → 2026-11-26 用户定：[`D276`](#d276)（同一漏报，被测值换成 `static` / `@tls static` 同样零诊断，探针 `r14_own_pattern.jn`）并入本条，随 P-29 第一步一起关；关闭条件追加静态被测值反例（本地 `static`、成员导入、模块限定三种写法，按 `D245` Q5 口径报 `E0211`）
  - → 已排单（2026-11-26，随 P-29 第一步：批次 `B-20261126-wave1-tail` 第 2 单 `T-20261126-p29-tuple-step1`，含并入的 `D276`）
  - → **已修，待独立验收**（2026-11-26 `T-20261126-p29-tuple-step1`，根本解决：`borrow_cfg/build.ts` 统一 `val` / `match` / `is` 消费型模式单产生点 `patternBindStmts`，同时覆盖并入的 `D276` 静态被测值；补 `E0211-N78`～`N90` 与 E29 `TUP/val/*` 格）
  - → **已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**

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

### D167

> **结构体 `own` 解构后宿主没有置 Moved**

- **来源**：P-29 `v1` 独立评审（[提案附录 B](../design/specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md#附录-b评审意见) M2）
- **归属**：检查器（所有权）
- **运行违例**：潜在（`D147` 修好后为是）
- **现象**：`fn f(own h: H) -> i64 { val H { own v, n } = h; return h.v.len() }` 检查器零诊断；`v` 已移走 `h.v`，按 core/02 §4.3 F3 宿主应整体 Moved，读 `h.v` 应报 `E0201`。`jrt` 不支持 `val` 解构（`D147`），所以今天跑不出后果；一旦补上 `val` 解构的运行支持（P-29 第一步计划并入 `D147`），就会变成被接受程序的 `READ_MOVED` / `DOUBLE_DROP`
- **复现**：`2026-11-17_p29_review_probes/cases/r2_struct_val_own_destructure_host_not_moved.jn`
- **修法 / 关闭条件**：`val` 解构写了 `own` 的分量使宿主整体 Moved（与 `match` / `is` 同一处判定），之后读宿主或其字段报 `E0201`；结构体与元组各一条反例；须在 `D147` 落地之前或同批修
- **状态轨迹**：
  - 开放（Major，潜在）；建议随 P-29 第一步
  - → 已排单（2026-11-26，随 P-29 第一步：批次 `B-20261126-wave1-tail` 第 2 单 `T-20261126-p29-tuple-step1`）
  - → **已修，待独立验收**（2026-11-26 `T-20261126-p29-tuple-step1`，根本解决：`val` 含 `own` 解构经 `patternBindStmts` 置宿主 `Moved` 且 `jrt` 经 `consumeMatchHost` 置槽 `moved` 并析构剩余字段；按 Q1=B 拍板同入口对 4 类模式站点混用 `own` + 非 `own` `UniqueMove` 兄弟报 `E0201`；补 `E0201-N73`～`N83`、`exec_tests` #97–#98、`jrt_tests` #97）
  - → **已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**

### D170

> **`jrt` 的字符串长度与切片偏移不按字节计**

- **来源**：P-31 `v2` 复审时验收线实测（2026-11-17，[P-31 附录 E.3](../design/archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md)，分支 `P31-v2`）
- **归属**：编译器（`runtime/jrt.ts` 字符串 `len` 与切片边界检查）
- **运行违例**：否
- **现象**：`val s: str = "éa"`（UTF-8 编码 3 字节）。`s.len()` 在 `jrt` 中得 2，按 core/01 第 157、185 行（`len()` 即 `byte_len`）应为 3；`jrt.ts:2142` 注释写“Unicode 标量数”。`s[0..1]` 在 `jrt` 中通过、得 `"é"`，按 core/01 第 152 行，偏移 1 不在码点边界，应报故障；`checkStrSliceBoundary`（第 2255 行起）只查 UTF-16 代理对。`jrt` 是抽象机的裁判，这里与规范不一致。现有语料多为 ASCII 串，所以没暴露。P-31 裁定项 #5 的 5C、#15 以它为前提。P-31 #15A 的 `jrt` 实测以本项修复为前提（2026-11-17 拍板）。**用户 2026-11-17：暂不修，挂账**
- **复现**：`val s: str = "éa"`，`s.len()` 得 2（应为 3），`s[0..1]` 通过（应在非码点边界报故障）；见 `jrt.ts:2142`、`checkStrSliceBoundary`（:2255）
- **修法 / 关闭条件**：`jrt` 字符串长度与切片偏移改为按 UTF-8 字节计，非码点边界切片报故障；补非 ASCII 正反例（P-31 #15A `jrt` 实测前置）
- **状态轨迹**：
  - 开放（用户 2026-11-17：暂不修，挂账；原表行缺列截断于“否”，2026-11-26 整理台账补全）
  - → 2026-12-02：随标准库前置内建底座提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（`BG2`）纳入 `std` Phase 1.1 前置切片 `Builtin-Prep-2` 同批排期（待 `P-37` 拍板后与 `as_bytes` / `from_utf8` 一并修复关闭）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-2`，根本修复：`jrt.ts` `StrBuf.bytes` + `arena_rt.ts` `ArenaStr.len` 全线统一为 UTF-8 字节长度与 UTF-8 码点边界校验（含 `len`/`builtinLenForPrecond`/`subSlice`/`slice`/`sub_string`/`arenaAllocStr`/`arenaSubSlice`/`makeSliceView`），`gen.ts` `forStmt` 三路径（`@safe arena`/`gc`/普通）改走 `rt.isTextVal` + `rt.strNextChar` UTF-8 字节游标，旧字符串整数下标路径以 `TypeConfusion` 失败关闭，`StrError` 改由 `BUILTIN_ERRORS_ALL` 单一真值派生；`p3_utf8_d170.jn` 与 `jrt_tests` #139、`exec_tests` #161～#162 全绿）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_2_acceptance.md）**（`claude-acceptance`，待验提交 `af4376aa`（含合并 develop `f9d426f6`）：四载体 UTF-8 字节真值、区间切片非码点边界故障与 `for` 三路径 UTF-8 游标经留出探针 `R01` 与撤回变异 V4 复核）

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

### D232

> **泛型 `T?` 实例化为 `handle S` 或 `dyn Sh` 时在实例化点漏报**

- **来源**：`P-33` `v2` 定点复核 C.2 N1（2026-11-22，[评审探针](../tests/2026-11-22_p33_review_probes/results.txt) `v01`、`v02`；起点就有）
- **归属**：编译器（`decl_check` 泛型实例化后复查，含字段、签名与函数体，与收窄后的 `D127` 同属层 2；诊断码依 `P-33` Q4 拍板定 `E0305` 或按原码分报）
- **运行违例**：否（漏报）
- **现象**：`struct N<T> { x: T? }` 以 `N<handle S>`（代入后为 `handle? S`，源码直接写报 `E0301`）与 `N<dyn Sh>`（代入后为 `dyn Sh?`，源码直接写报 `E0302`）实例化均零诊断；现状仅 `borrow?` / `borrow(mut)?` 在签名与字段位被 `E0305` 拦住（`E0305-N3`、`N12`～`N14`）；`arena?` 当前在门禁内，随 `S2.3` 定
- **复现**：`v01_opt_handle`、`v02_opt_dyn`
- **修法 / 关闭条件**：`N<handle S>`、`N<dyn Sh>` 及泛型函数调用/函数体内同类实例化均按 `P-33` Q4 裁定码拒绝并补正反例语料；**不随 `P-33` 关闭**
- **状态轨迹**：
  - 开放（Major；层 2，不随 `P-33` 关闭，与收窄后 `D127` 同归实例化后复查）
  - → 已排单（2026-11-27 用户拍板 Wave 2 排雷 Q8 取 A：S2.4 前单立清障单；批次 `B-20261127-s2-4-prep-cleanup` `T-20261127-s2-4-prep-cleanup`，P-29 合入后开跑）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-s2-4-prep-cleanup` 提交 `cb917c15`，根本解法：唯一入口 `decl_check/post_inst.ts` `outer_nullable` 规则按 P-33 Q4-A1 对实例化后外层 `T?` 撞上 `handle` / `dyn` / `arena` 族 / `gc(weak)` / `borrow` 统一报 `E0305`；`v01`/`v02` 与 39 条新增语料、全量回归 41/41 通过）
  - → **已验收（根本，报告 2026-11-27_s2_4_prep_cleanup_acceptance.md）**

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

### D242

> **结构 / 变体模式的类型头与被测值静态类型不相容时不报错**

- **来源**：`T-20261123-s2-3-1a-arena-gate-typing` 独立验收（2026-11-23，[报告](../tests/2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md) §5.2；探针 [`x01_pattern_mismatch_runtime.jn`](../tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/x01_pattern_mismatch_runtime.jn)、[`h20_pattern_heap_contrast.jn`](../tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h20_pattern_heap_contrast.jn)）
- **归属**：编译器（`verify/decl_check/patterns.ts` `checkPatternShape`）
- **运行违例**：否（`jrt` 拒绝执行，未构成运行期违例；按“接受了应拒的程序”计入该次验收的健全性红线）
- **现象**：`fn fi(n: i64)` 或 `fn fw(n: handle Node)` 里写 `if n is Node { kind: k }`，`check` 0 错误接受（merge-base `f7741b2f` 与 `5bdee34f` 相同）；`verify/decl_check/patterns.ts` 只对 `heap` / `borrow` 壳按 P-28 R2 报 `E0216` / `E0345`，其余被测类型不核对结构模式的类型头。`jenny run` 执行 `fi` 报“不可执行：变体 Node 没有字段 kind”，检查器与执行器口径不一致
- **复现**：
  ```jenny
  struct Node { kind: i64 }
  fn fi(n: i64) -> i64 { if n is Node { kind: k } { return k }; return 0 }
  ```
- **修法 / 关闭条件**：结构 / 变体模式的类型头与被测值静态类型不相容时报 `E0345`；`handle` 等存储壳是否按 P-28 R2 报 `E0216` 先按 next/05 核定；补标量、别名、模块限定、`handle` 壳反例。无品牌 `arena` 壳由 `S2.3-1a` 返工按 `E0216` 单独补（报告 F1）
- **状态轨迹**：
  - 开放（健全性红线计入，修复归属待用户裁定）
  - → 2026-11-25（`claude-acceptance`）：`develop` @ `e433041b` 复现（[探针](../tests/2026-11-25_wave1b_repro/d242.jn)），排入批次 `B-20261125-s2-wave1b`第 3 单 [`T-20261125-d242-d245-decl-rules`](../handoff/T-20261125-d242-d245-decl-rules.md)；状态：开放（已排单）
  - → 2026-11-26（`agy-code`，`T-20261125-d242-d245-decl-rules`）：已修，自检通过待独立验收（`c6aa87dc`、`97ebc50a`；模式类型头相容校验收敛至 `checkPatternShape` 唯一定义处，按用户 Q1 拍板落地 Q1–Q4 口径，补齐 27 条正反例含五维探针）
  - → **已验收（根本，报告 2026-11-26_d242_d245_decl_rules_acceptance_rework2.md）**
  - → 2026-11-26（`agy-design`，`T-20261126-pattern-head-spec-backfill`）：规范已回填（本单，core/01 §1.4、next/00 §5.1、core/02 §2.3.1、next/01 §2.3、next/05 §2.3/§4.1、next/08）
  - → **规范回填已验收（根本，报告 2026-11-26_pattern_head_spec_backfill_acceptance.md）**

### D245

> **`static` / `@tls static` / `shared(mutex)` 宿主路径三处规范空白与基线缺陷**

- **来源**：`T-20261123-s2-3-1b-arena-brand-rules` 第 0 步追加核对 2（2026-11-23，`agy-code` 实测确认）
- **归属**：规范（`next/04 §4.5`）+ 编译器（`verify/arena/arena_brand.ts`、`verify/decl_check/decl_rules.ts`）
- **运行违例**：潜在（① 域拆除期悬垂；③ 跨线程共享 `!Send` `BumpArena` 构成数据竞争）
- **现象**：① `next/04 §4.5` 仅写明经 `gc` 路径读出品牌字段展宽，未规定经 `@tls static` 宿主读出品牌字段是否展宽（`@tls static` 虽只读但为非局部模块级绑定，域结束第 2.3 步逆序析构，不展宽将在域拆除钩子/跨函数路径失去词法锚点）；② 基线 `verify/decl_check/decl_rules.ts:702-710` 误将 `@tls static` 与 `ThreadLocal<T>` 合并报 `E0713`（违背 `next/04 §6.1` L555、`next/00` L247），且 `@tls static` 只读方法报 `E0348`；③ `static G_DOC: shared(mutex) Doc = new shared(mutex) Doc { ... }` 在 `mvp` 与 `--allow-vnext` 均 0 错误通过（漏查 `Send(Doc)` 应报 `E0704`）
- **复现**：任务日志 `T-20261123-s2-3-1b-arena-brand-rules.md` §6.4 探针 `t2_shared_mutex_host`、`h2b`/`h2d`、`tls_read_doc_readonly_method`
- **修法 / 关闭条件**：待用户就 Q4b 裁定：① 经 `static`/`@tls static` 宿主读出品牌字段一律展宽（推荐 2A，对齐 `gc` 路径）；② 确认 `decl_rules.ts:702` 的 `@tls static` 误拒与 `shared(mutex)` 漏报 `E0704` 的修复归属
- **状态轨迹**：
  - 开放（健全性缺口，已触发 `SPEC_RULING` 待裁定）
  - → 2026-11-25（`claude-acceptance`）：① 随 P-35 废除品牌系统前提不复存在（`S2.3-1b` `1d0d8506` 已验收）；② B2（`@tls static` 误报 `E0713`）、B3（`@tls static` 只读方法误报 `E0348`）与 ③ B4（`static shared(mutex)` 漏查 `Send`，应报 `E0704`）规范已有明文（next/00 `static` 条、next/02 §5.2 / §7.2、next/04 §6.1），不再待裁定；`develop` @ `e433041b` 复现（[探针](../tests/2026-11-25_wave1b_repro/README.md)），用户 2026-11-25 定并入批次 `B-20261125-s2-wave1b`第 3 单 [`T-20261125-d242-d245-decl-rules`](../handoff/T-20261125-d242-d245-decl-rules.md)；状态：开放（已排单）
  - → 2026-11-26（`agy-code`，`T-20261125-d242-d245-decl-rules`）：②③ 已修，自检通过待独立验收（`c6aa87dc`、`97ebc50a`；`E0713` 仅约束 `ThreadLocal<T>`、`typeHostNameOf` 统一排除 `statics` 并按 Q5 补齐静态赋值 `E0106` 与 `own`/`drop` `E0211`、全局 `shared` 静态接入 `sendType` 报 `E0704`；补齐 24 条正反例含五维探针；`jrt` 缺 `StaticDecl` 登记 `D274`、`@tls` 漏查 `TreeOnly` 登记 `D275`）
  - → 2026-11-26（`agy-code`，`T-20261125-d242-d245-decl-rules` 返工 2）：按 Q3 拍板修复 F1 模块限定静态根识别（`7900109f`；`resolver.ts` `declRefs` + `declKeyOf` 声明身份统一识别本地/导入/模块限定静态，补齐 11 条跨包与同包兄弟模块语料，撤回变异全红），自检通过待独立验收
  - → 2026-11-26（`agy-code`，`T-20261125-d242-d245-decl-rules` 返工 3）：按 Q4 拍板选 A 完成结构修复（`42c456bc`；静态按声明身份键登记为 `ownership_checker` 顶层只读非拥有绑定，撤除全部四处 `model.statics` 特判，闭包捕获接入声明身份 `srcName`，补齐 10 条 return/own/copy 捕获语料，撤回静态绑定层 M9 使 21/21 静态反例全红），自检通过待独立验收
  - → **已验收（根本，报告 2026-11-26_d242_d245_decl_rules_acceptance_rework2.md）**
  - → 2026-11-26（`agy-design`，`T-20261126-pattern-head-spec-backfill`）：规范已回填（本单，core/02 §3.1/§3.4/§4.6、next/08）
  - → **规范回填已验收（根本，报告 2026-11-26_pattern_head_spec_backfill_acceptance.md）**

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

### D261

> **检查器对 `var r = p.get()?`（单对象）偏严挂同函数 `BumpArena` 域锁报 `E0202`**

- **来源**：`T-20261125-s2-3-2a-arena-jrt-runtime` 第 0 步核对补充（2026-11-25，`claude-acceptance`；分支上原登记为 `D259`，合入 `develop` 时与 `T-20261125-assoc-proj-category` 已登记的 `D259` 撞号，改编为 `D261`；本单验收报告与留出探针里的 `D259` 即本条）
- **归属**：编译器（`verify/ownership_checker.ts` `checkBind` 对 `VarStmt` 取消保留 `D259` 特例分支）
- **运行违例**：否（偏严误拒合法程序，无内存安全后果）
- **现象**：按 `core/02 §2.3.1` 第 4 条与 `specs/tests/37` R12，局部只读借用绑定仅限 `val r = p.get()?`，`var r = p.get()?` 属按位复制进普通局部可变槽（运行期按复制位处理，不持 `active_reads`/`KR`）；但 `verify/ownership_checker.ts` `checkBind`（:1335）对 `val` 与 `var` 一律挂 `arenaDomainLock`，导致 `var r = p.get()?; drop a; return r.kind` 被报 `E0202`（偏严但健全）
- **复现**：`S2.3-2a` R3 一致性守卫（显式列为唯一允许不对称项）
- **修法 / 关闭条件**：移除 `ownership_checker.ts` 中对 `VarStmt` + `get()` 的偏严挂锁保留分支，使检查器与 `core/arena_access.ts` `classifyArenaGetRole`（返回 `copy_slot`）完全一致，并补 `var r = p.get()?; drop a; return r.kind` 正例语料
- **状态轨迹**：
  - 开放（Minor，偏严；`S2.3-2a` 为锁零诊断漂移保留现行行为，待排期收口）
  - 2026-11-26 `T-20261126-s2-3-3-arena-closeout`（`agy-code`）：移除 `ownership_checker.ts` `checkBind` 对 `VarStmt` + `get()` 的偏严域锁例外分支，完全收敛至 `core/arena_access.ts` `classifyArenaGetRole`（`copy_slot`），更新 `jrt_tests.ts` 零非对称守卫并新增正例 `E0202-P26.jn` 与 `E29` `AL/copy/var_get_drop` → **已修，待独立验收**
  - 2026-11-26 独立验收（`claude-acceptance`）→ **已验收（根本，报告 2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md）**

### D263

> **配对 `.jni` / `.jn` 的 `impl` 级类型形参约束不一致漏报 `E0114`**

- **来源**：`T-20261125-d258-paired-assoc-binding` 第 0 步 `ImplDecl` 比较成分清扫（2026-11-25，`agy-code`；`HEAD` `68bf1e50` 实测，与 `D258` 关联类型绑定根因独立）
- **归属**：编译器（`frontend/blueprint_signature.ts` 配对 `ImplDecl` 比较）
- **运行违例**：否（配对声明一致性漏报；合并以 `.jni` 为准）
- **现象**：`.jni` 声明 `impl<T: Eq> Tr for W<T> { pub fn f(self) -> i64 }`，`.jn` 写成 `impl<T> Tr for W<T> { pub fn f(self) -> i64 { return 1 } }`，`jenny check` 零诊断通过。原因：`frontend/blueprint_signature.ts` 只用 `implKeyOf` 按目标模式配对 `ImplDecl`（将 `impl` 形参位置归一），`fnDiffs` 只比较方法级 `bf.typeParams` 约束，未比较 `ImplDecl.typeParams` 约束
- **复现**：任务日志 [`T-20261125-d258-paired-assoc-binding.md`](../log/tasks/T-20261125-d258-paired-assoc-binding.md) §4 `AUDIT_impl_tparam_bound_diff`
- **修法 / 关闭条件**：在配对 `ImplDecl` 比较中复用 `tpKey` 比较 `impl.typeParams` 的个数、顺序与规范约束集合（含约束别名与超 trait 闭包），不一致在 `impl` 处报 `E0114`；补正反例
- **状态轨迹**：
  - 开放（Minor，漏报；`D258` 范围外既有问题，待另行排期）
  - → 已排单（2026-11-26，配对比较收口单：批次 `B-20261126-paired-sig-closeout` `T-20261126-paired-sig-closeout`）
  - → **已修，待独立验收**（2026-11-26，`T-20261126-paired-sig-closeout`，提交 `a65eebbe`，根本解决：`frontend/blueprint_signature.ts` 新增 `implTypeParamDiffs` 比较配对 `impl` 级 `typeParams` 与跨多约束固有 `impl` 失败关闭，补 `E0114-N42`～`N45`、`E0114-P22`）
  - → **已验收（根本，报告 2026-11-26_paired_sig_closeout_acceptance.md）**

### D264

> **配对 `.jni` / `.jn` 的 `ConstDecl`（`impl` 关联常量与顶层 `const`）及 `StaticDecl` 声明不一致漏报 `E0114`**

- **来源**：`T-20261125-d258-paired-assoc-binding` 第 0 步 `ImplDecl` 比较成分清扫（2026-11-25，`agy-code`；`HEAD` `68bf1e50` 实测，与 `D258` 关联类型绑定根因独立）
- **归属**：编译器（`frontend/blueprint_signature.ts`）与规范（surface/02 §1 如需明示 `const`/`static` 重述口径）
- **运行违例**：否（配对声明一致性漏报；合并以 `.jni` 为准）
- **现象**：`.jni` 声明 `impl S { pub const K: i64 = 1 ... }`（或顶层 `pub const K: i64 = 1`），`.jn` 写成 `pub const K: i32 = 2`，`jenny check` 零诊断通过。原因：`frontend/blueprint_signature.ts` 仅将 `ConstDecl`/`StaticDecl` 记入 `bpTopNames` 用于 `E0115`，未对重述的常量/静态声明做类型、可见性与声明属性比较
- **复现**：任务日志 [`T-20261125-d258-paired-assoc-binding.md`](../log/tasks/T-20261125-d258-paired-assoc-binding.md) §4 `AUDIT_impl_const_diff`、`AUDIT_top_const_diff`
- **修法 / 关闭条件**：明确 `.jn` 重述 `const`/`static`（含 `impl` 关联常量）的一致性比较范围（类型、可见性、声明属性、初值是否要求一致）后并入 `blueprint_signature.ts` 报 `E0114`；补正反例
- **状态轨迹**：
  - 开放（Minor，漏报；`D258` 范围外既有问题，待另行排期）
  - → **用户 2026-11-26 裁定**：`.jn` 不需要重述 `.jni` 已声明的 `const` / `static`，改为禁止重述，以简化实现——配对模块中 `.jn` 重述 `.jni` 已声明的顶层 `const` / `static` 或 `impl` 关联常量，一律报 `E0317_DUPLICATE_NAME`（重复声明），不再做逐成分一致性比较；`.jn` 出现 `.jni` 未声明的 `pub const` / `pub static` 仍报 `E0115`。落地时同批改 surface/02 §1（配对规则补一条）与 next/08 `E0317` 说明（`diag-sync`），补正反例，`impact_scan` 核查全仓既有重述；状态：已拍板，待排期
  - → 已排单（2026-11-26，配对比较收口单：批次 `B-20261126-paired-sig-closeout` `T-20261126-paired-sig-closeout`，规范同批改 surface/02 §1 与 next/08 `E0317`）
  - → **已修，待独立验收**（2026-11-26，`T-20261126-paired-sig-closeout`，提交 `ec3e4371` / `338d087b`，根本解决：同批改 `surface/02 §1`、`next/08` `E0317` 与 `blueprint_signature.ts`，禁重述顶层 `const`/`static` 与 `impl` 关联常量报 `E0317`，连带补齐 `impl` 未声明 `pub const` 报 `E0115`；改写 5 处语料并补 `E0317-N23`～`N26`、`P10`、`E0115-N5`～`N7`）
  - → **已验收（根本，报告 2026-11-26_paired_sig_closeout_acceptance.md）**

### D265

> **配对比较把具体关联类型投影 `Host.Name` 当成与其归一结果不同的类型，误报 `E0114`**

- **来源**：`T-20261125-d258-paired-assoc-binding` 独立验收（2026-11-25，`claude-acceptance`，[报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §4；探针 `L15_free_fn_conc_proj_vs_conc`；merge-base `d762e24b` 基线副本实测同样存在）
- **归属**：编译器（`frontend/blueprint_signature.ts` `ser()` 具体投影归一）
- **运行违例**：否（误拒，不放行错误程序）
- **现象**：`.jni` 声明 `pub fn f(h: Holder) -> Holder.Item`，`.jn` 写 `pub fn f(h: Holder) -> str { ... }`，且本模块 `impl Gt for Holder { type Item = str }`，按 next/01 §1.1 `Holder.Item` 归一为 `str`，两侧同型，但 `jenny check` 报 `E0114`。原因：`frontend/blueprint_signature.ts` 的 `ser()` 对宿主不是当前 `impl` 的 `Self` 的具体投影只做字面保真（`@<宿主>.Item`），不查宿主的 `impl` 绑定归一
- **复现**：报告探针 `L15_free_fn_conc_proj_vs_conc`
- **修法 / 关闭条件**：具体投影按 next/01 §1.1 归一（经唯一匹配的 `impl` 绑定，含跨模块宿主）后再比较；补正例；同一处理须与 `D258` 返工的“宿主即本 `impl` 的 `Self`”分支共用一个入口
- **状态轨迹**：
  - 开放（Minor，误拒；基线既有，`D258` 范围外，待另行排期）
  - → 已排单（2026-11-26，配对比较收口单：批次 `B-20261126-paired-sig-closeout` `T-20261126-paired-sig-closeout`，与 `D266` 同一入口）
  - → **已修，待独立验收**（2026-11-26，`T-20261126-paired-sig-closeout`，提交 `63b56f4a`，根本解决：`blueprint_signature.ts` 接入 `decl_index.ts` `resolveAssocChain` 唯一入口做分侧具体关联投影归一，`L15` 探针翻绿，补 `E0114-P23`、`E0114-P24`）
  - → **已验收（根本，报告 2026-11-26_paired_sig_closeout_acceptance.md）**

### D266

> **配对 `.jni` 签名里有歧义的具体投影 `Holder.Item` 在声明处不报错**

- **来源**：`T-20261125-d258-paired-assoc-binding` 返工复核（2026-11-25，`claude-acceptance`，[报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md) §3；探针 `R01_two_traits_conc_proj_in_Gn`、`R01s_two_traits_single_file`、`R02_two_traits_consumer_str`；merge-base `d762e24b` 基线副本实测同样存在）
- **归属**：编译器（配对模式下 `.jni` 签名中具体投影的歧义检查；`frontend/blueprint_signature.ts` 具体投影归一）
- **运行违例**：否（诊断位置与口径问题；使用处失败关闭）
- **现象**：`Holder` 同时实现 `Gt`（`type Item = str`）与 `Gn`（`type Item = i64`），`.jni` 的 `impl Gn for Holder` 里写 `fn b(self) -> Holder.Item`、`.jn` 写 `fn b(self) -> i64`，`jenny check` 零诊断、`run` 通过；同样写法放进单文件时类型检查判 `Holder.Item` 有歧义、报 `E0345`（next/01 §1.1 只在 `impl` 唯一时归一 `ConcreteT.Name`）。跨模块使用方用到 `h.b()` 时失败关闭报 `E0345`，不放行错误程序。`D258` 返工后，配对比较在本 `impl` 内按本 `impl` 绑定展开 `Holder.Item`，与 `Self.Item` 同等对待，因此比较这一步也不报
- **复现**：复核报告探针 `R01`、`R01s`、`R02`
- **修法 / 关闭条件**：具体投影按 next/01 §1.1 统一归一：宿主有多个同名关联类型时，在 `.jni` 声明处报歧义，配对比较不把它当成本 `impl` 的 `Self.Name`；与 `D265` 同一入口一起处理；补正反例
- **状态轨迹**：
  - 开放（Minor，基线既有，`D258` 范围外，建议与 `D265` 同单处理）
  - → 已排单（2026-11-26，配对比较收口单：批次 `B-20261126-paired-sig-closeout` `T-20261126-paired-sig-closeout`，与 `D265` 同一入口）
  - → **已修，待独立验收**（2026-11-26，`T-20261126-paired-sig-closeout`，提交 `63b56f4a`，根本解决：按用户决策 Q1-A 在 `decl_index.ts` 提供三态 `resolveAssocBindingResult`/`resolveAssocChainResult`、`bounds.ts:walkTypes` 对歧义具体投影在声明位报 `E0345`、删除 `blueprint_signature.ts` `base === env.selfType` 与 `decl_rules.ts:100` `selfName` 捷径，同步 `next/01 §1.1` 与 `next/08` `E0345`，补 `E0345-N352`～`N353`、`N356`～`N357`、`E0345-P98`）
  - → **已验收（根本，报告 2026-11-26_paired_sig_closeout_acceptance.md）**

### D267

> **闭包体内以 `expr?` 作语句时检查器内部崩溃**

- **来源**：`T-20261125-s2-3-2b-arena-elide-diff` 独立验收（2026-11-25，`claude-acceptance`；分支上原登记为 `D263`，合入 `develop` 时与 `T-20261125-d258-paired-assoc-binding` 已登记的 `D263`/`D264` 撞号，改编为 `D267`/`D268`，[报告](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) §6；探针 [`s6_closure_propagate.jn`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s6_closure_propagate.jn)；merge-base `6e0b9fd8` 基线副本实测同样崩溃，起点就有，与 Arena 消除无关）
- **归属**：编译器（`sema` 闭包体语句位 `PropagateExpr` 的定型 / `ty` 回写）
- **运行违例**：否（内部崩溃，失败关闭）
- **现象**：`val cb = fn() -> void ! ArenaError { may_fail(1)? }` 让 `jenny check` 抛 `TyCoverageError`“覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（`PropagateExpr`）”；同样的语句写在普通函数 `fn g() -> void ! ArenaError { may_fail(1)? }` 里零诊断通过。P-35 T12b 的回调写法 `fn[p]() -> void ! ArenaError { p.set(...)? }` 因此无法写成过检的程序
- **复现**：探针 `s6_closure_propagate.jn`（`check` 抛 `TyCoverageError`）；对照 `s7_fn_propagate.jn`（普通函数，零诊断）
- **修法 / 关闭条件**：闭包体语句位的 `expr?` 与函数体同样定型，不再崩溃；补闭包体 `?` 语句正例
- **状态轨迹**：
  - 开放（Minor，内部崩溃；基线既有，与本单无关，待排期）
  - → **已修，待独立验收**（2026-11-26，任务 `T-20261126-d267-d268-closure-prop-assert`，提交 `7d24faf6`；根本修复：`decl_check/check.ts` `ClosureExpr` 块体改走 `blockLits(dc, e.body, null, cenv)`，补正交扫描 10 条语料 `E0345-P85`～`P93` 与 `W0305-N3`，清空 `E41` `CHECK_EXEMPTIONS`）
  - → **已验收（根本，报告 2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md）**

### D268

> **用户自定义顶层 `fn assert` 检查器接受，`jrt` 却静默改调内建断言**

- **来源**：`T-20261125-s2-3-2b-arena-elide-diff` 独立验收（2026-11-25，`claude-acceptance`；分支原登记 `D264`，合入改编为 `D268`，[报告](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) §6；探针 [`s5_assert_dispatch.jn`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s5_assert_dispatch.jn)、对照 [`s5b_control.jn`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s5b_control.jn)；merge-base `6e0b9fd8` 基线副本实测同样，起点就有）
- **归属**：规范（`assert` 是否保留）/ 编译器（检查器名字表或 `gen.ts` 调用分派）
- **运行违例**：否（参考执行与检查器对同一名字的解析不一致：用户函数体的副作用与故障被吞掉）
- **现象**：`fn assert(c: bool) -> void { …越界下标… }` 与 `assert(true)` 调用 `check` 零诊断，`run` 结果 `pass`；同一函数体改名 `chk` 后 `run` 报 `INDEX_OUT_OF_BOUNDS`。原因：`backend/js/gen.ts` 对“非局部绑定的 `IdentExpr` 名为 `assert`”一律发射 `rt.assertTrue`，不看是否有同名用户函数；而检查器对 `Vec` / `String` 等内建名报 `E0317`，对 `assert` 不报。规范未写 `assert` 是否属全局保留内建（待裁定）。本单 `arena_elide.ts` 的 `PURE_FREE_FNS` 白名单与生成器口径一致，故开 / 关消除结论相同（探针 `h12`）
- **复现**：探针 `s5_assert_dispatch.jn`（`run` 为 `pass`）、`s5b_control.jn`（改名后报 `INDEX_OUT_OF_BOUNDS`）、`h12_user_assert_cb.jn`
- **修法 / 关闭条件**：规范裁定 `assert` 的地位后二选一：检查器对用户定义 `assert` 报重名，或生成器按决议符号分派到用户函数；同步 `arena_elide.ts` 的 `PURE_FREE_FNS` 口径
- **状态轨迹**：
  - 开放（Minor，参考执行与检查器不一致；基线既有，与本单根因无关，待裁定 / 排期）
  - → **用户 2026-11-26 裁定**：`assert` 不做全局内建，不抢占用户名字。surface/02 §2 已写明 `assert(c)` 只是测试区内建、`.jn` 与 `jenny_decl` 区没有这个名字，所以 `.jn` 里用户定义的 `fn assert` 是普通函数，探针 `s5` 的现象属编译器缺陷（`gen.ts` 按名字而非决议符号分派）；测试区里有用户声明的同名 `assert` 可见时，按用户声明解析、内建让位（按“不抢占用户名字”推出，落地时补进 surface/02 §2 测试区补充规则）。修法：生成器只在名字决议到测试区内建时发 `rt.assertTrue`，其余按决议符号调用户函数；`arena_elide.ts` 的 `PURE_FREE_FNS` 同口径；检查器不对用户 `assert` 报 `E0317`；补正反例（含 `run` 级）；状态：已拍板，待排期
  - → **已修，待独立验收**（2026-11-26，任务 `T-20261126-d267-d268-closure-prop-assert`，提交 `67926ef4`；按用户决策 Q1 选 A 根本修复：新增中立判定 `core/builtin_assert.ts:isBuiltinAssertCall` 归口 `gen.ts` / `arena_elide.ts` / `call_sig.ts` / `check.ts` 四处消费方，补齐 `resolve/stamp_package.ts` `stampInputs` 同文件 `.jni` 围栏配对，落地 `surface/02 §2` 遮蔽让位条文；补 `E0317-P8`/`P9`、`exec_tests.ts` 3 项与 `E41` `d268_user_assert_cb_kill`；`.jn` 裸 `assert` 历史驱动测试兼容另登 `D269`）
  - → **返工 2 已修，待独立验收**（2026-11-26，任务 `T-20261126-d267-d268-closure-prop-assert`，决策 Q3 选 A，提交 `22813fef`；根本修复 R1：`stampInputs` 改为单向配对，仅无 `module` 头测试段以同文件非测试段为蓝图，阻断 `.jn` 私有 `fn assert` 泄漏到 `.jni` 测试区，补 `exec_tests.ts` `a5e`/`a5c` 同构锁；补 R2 `E0345-P94.jn` 锁死 `call_sig.ts`/`check.ts` 未装载外部导入判定）
  - → **已验收（根本，报告 2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md）**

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

### D270

> **`compiler/tools/fuzz.ts` 仅按多 `.jn` 过滤，漏掉 9 个含异茎纯 `.jni` 兄弟模块的同包目录种子（`D253` 遗漏）**

- **来源**：`T-20261126-d267-d268-closure-prop-assert` 返工轮主控 fuzz 种子 `775151000` 排查（2026-11-26，`agy-code`；在 merge-base `dc451210` 导出副本上按 `withMain → checkerVerdict → load → runOne` 100% 复现，与 `D267`/`D268` 无关）
- **归属**：测试工具（`compiler/tools/fuzz.ts:875` 种子过滤；长期可扩 `corpus.ts` 支持内存多模块包装载）
- **运行违例**：否（测试框架假阳性，真实 `jenny check` 对带包程序正确报 4 条错误 `E0203`/`E0345`×2/`E0515`，无清单报 `E0504`）
- **现象**：`D253`（2026-11-24）在 `fuzz.ts:875` 仅过滤 `u.files.filter(f => f.name.endsWith(".jn")).length > 1`，漏掉了仅有 1 个 `.jn` 但含异茎纯 `.jni` 兄弟模块的 9 个同包目录种子（`E0114-N14`/`P5`、`E0207-N62`/`N63`/`P24`、`E0317-N19`/`N20`/`N21`/`P7`）。`withMain` 剥离 `Unit.src` 后 `checkerVerdict` 以 `pkg = null` 运行无法装载 `ext.jni`，将 `ext.Holder` 降级为未装载外部成员放行（`compat.ts:114`），但 `load(asts)` 仍把 `ext.jni` 交给 `jrt`，致 `E0207/E0207-P24` 变异「借用类型（borrow(mut)）」报假阳性 `illtyped: jrt：borrow 位置收到 rec，不是 guard`
- **复现**：种子 `775151000`（`E0207/E0207-P24` 变异「借用类型（borrow(mut)）」）；merge-base `dc451210` 同路径复现
- **修法 / 关闭条件**：参照 `D253` Q2 先例，将 `fuzz.ts:875` 过滤条件补全为按模块茎去重 `new Set(u.files.map(f => f.name.replace(/\.(jn|jni)$/, ""))).size > 1`（保留同茎 `.jni`+`.jn` 配对种子）；长期可升级 `corpus.ts` 支持内存多模块包装载
- **状态轨迹**：
  - 开放（Minor，测试框架假阳性，`D253` 遗漏分支；用户 2026-11-26 决策 Q2 选 A 批准随 `T-20261126-d267-d268-closure-prop-assert` 返工补全过滤）
  - → **已修，待独立验收**（2026-11-26，任务 `T-20261126-d267-d268-closure-prop-assert` 返工轮，提交 `5a6eaabc`；根本修复：`fuzz.ts:875` 改为按模块茎去重 > 1，种子池 `1969 → 1960`，种子 `775151000` 实测 0/0，撤回变异 M4 复现 1 处假阳性；内存多模块包装载长期扩展未排期）
  - → **已验收（根本，报告 2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md）**
  - → **并行重复登记并入本条**（2026-11-26 合入 `T-20261125-d242-d245-decl-rules` 时发现：该分支按其 Q2 拍板以同一修法另登 `D271`（提交 `5415c83b`，种子 `258726002` 0 / 0，种子池 1984 → 1975），已验收（根本，报告 2026-11-26_d242_d245_decl_rules_acceptance_rework2.md）。两侧过滤条件逐字相同，合并后 `fuzz.ts` 只保留一处；分支上的 `D271` 不单列，`develop` 上的 `D271` 是另一条目）

### D271

> **以 `.jn` 为入口的 `jenny check` / `jenny run` 不检查配对 `.jni` 的 `jenny_test` 区，测试区类型错误直通 `jrt`**

- **来源**：`T-20261126-d267-d268-closure-prop-assert` 复核验收留出探针（2026-11-26，`claude-acceptance`，报告 `2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md`，探针 `a5g_foo_sig`、`a5h_private_foo`；merge-base `dc451210` 基线副本实测同样存在，与 `D267` / `D268` 根因独立）
- **归属**：编译器（`compiler/src/jenny.ts` `check` / `run` 子命令以 `.jn` 为入口时的检查范围；测试区检查入口）
- **运行违例**：是（类型层：检查放行后 `jrt` 报 `illtyped`；仅测试区代码）
- **现象**：`case.jni` 的 `jenny_decl` 声明 `pub fn foo(x: i64) -> i64`、`jenny_test` 写 `test "t" { foo(true) }`，配对 `case.jn` 实现 `foo`。`jenny check case.jni` 正确报 `E0345`，但 `jenny check case.jn` 零诊断，`jenny run case.jn` 照样执行该测试并报 `illtyped（jrt：boolean 不能定型为 i64）`。测试区调用 `.jn` 私有 `fn foo` 时，`check case.jni` 报 `E0347`（测试区看不到私有项），`run case.jn` 却照样执行
- **复现**：本条来源栏两个探针目录，分别跑 `check case.jn`、`check case.jni`、`run case.jn`
- **修法 / 关闭条件**：以 `.jn` 为入口装载配对 `.jni` 测试区时，`run` 执行前对测试区做与 `check case.jni` 同口径的检查（或 `check case.jn` 同时覆盖配对测试区），两个入口对同一程序结论一致；补反例
- **状态轨迹**：
  - 开放（Minor，基线既有，与 `D267` / `D268` 根因独立，本单不修，待排期）
  - → 已排单（2026-11-26，配对比较收口单：批次 `B-20261126-paired-sig-closeout` `T-20261126-paired-sig-closeout`）
  - → **已修，待独立验收**（2026-11-26，`T-20261126-paired-sig-closeout`，提交 `145f7533` / `338d087b`，根本解决：`check_file.ts:frontendRun` 对 `.jn` 入口同循环检查配对 `.jni` 的 `jenny_decl` 与 `jenny_test` 全部段，`check`/`run` 共用唯一入口，补 `E0345-N354`、`E0347-N44`、`E0345-N355` 及真实 CLI 入口测试 `tests/diagnostics/run_tests.ts` #23）
  - → **已验收（根本，报告 2026-11-26_paired_sig_closeout_acceptance.md）**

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

### D276

> **`val` 解构模式里的 `own` 字段绑定从不可消费的值移出时不报 `E0211`**

- **来源**：`T-20261125-d242-d245-decl-rules` 复核验收（返工 2，2026-11-26，`claude-acceptance`；[报告](../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework.md) §6 F3；探针 [`r14_own_pattern.jn`](../tests/2026-11-26_d242_d245_rework2_probes/r14_own_pattern.jn)、对照 [`r16_own_pattern_match.jn`](../tests/2026-11-26_d242_d245_rework2_probes/r16_own_pattern_match.jn)）；分支上原编号 `D272`，2026-11-26 合入 `develop` 时与 `T-20261126-d267-d268-closure-prop-assert` 撞号，经 `ledger_seq` 改编
- **归属**：编译器（`verify/ownership_checker.ts` / `borrow_cfg` 的 `val` 解构消费型模式路径）
- **运行违例**：潜在（从只读借用或只读静态槽移出 `NeedsDrop` 字段，原宿主仍可用且出口再析构）
- **现象**：`fn f(d: Doc) { val Doc { n: k, own v } = d }`（`d` 是只读形参、`Doc` 含 `Vec<i64>`）零诊断；同样写法换成 `match d { Doc { n: k, own v } -> … }` 或 `if d is Doc { n: k, own v }` 正确报 `E0211`（“绑定 d 只是借用，没有可移交的所有权”）。被测值换成 `@tls static T_DOC: Doc` 同样零诊断。merge-base `dd856477` 与验收对象 `1376f62b` 结论相同，基线既有，与 `D245` 静态根识别无关（只读形参同样漏）
- **规范**：core/02 §4“`own` 标记的消费型模式绑定……合法前提是该位置的值本身可消费……否则报 `E0211` 的绑定变体”
- **复现**：探针 `r14_own_pattern.jn`（`--allow-vnext`；只读形参那一半不依赖 vNext）
- **修法 / 关闭条件**：`val` 解构的 `own` 绑定与 `match` / `if is` 走同一消费判定入口；补只读形参、`mut` 形参、静态三类反例与本地拥有值正例
- **状态轨迹**：
  - 开放（Major，漏报；基线既有，与 `T-20261125-d242-d245-decl-rules` 根因独立，待排期）
  - → 2026-11-26 用户定并入 [`D165`](#d165)（同一根因：`val` 解构的 `own` 绑定没走 `match` / `if is` 的消费判定入口），随 P-29 第一步一起关，不单独派单
  - → **已修，待独立验收**（2026-11-26 `T-20261126-p29-tuple-step1`，随并入的 `D165` 同根因根本解决；补本地 `static`、`@tls static`、成员导入与模块限定静态反例 `E0211-N83`～`N86`）
  - → **已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**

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

### D278

> **`jrt` 不执行内建函数的尺寸 / 下标前置条件，各方法各自处理、互不一致**

- **来源**：2026-11-26 `claude-code` 为 `G-37` 裁定核查全部内建尺寸 / 下标参数时发现（`develop` @ `dba378e3` 读代码确认，未跑探针）
- **归属**：参考执行（`compiler/runtime/jrt.ts` 内建方法分派；`compiler/runtime/arena_rt.ts` `arenaNew`）
- **运行违例**：是（参考执行与规范不一致：非法实参被放行或报错码不对；`jrt` 是差分基准，会掩盖检查器与后端分歧）
- **现象**：`library/builtin/vec.jni` / `slots.jni` 给 `Vec.with_capacity`、`Vec.reserve`、`Vec.truncate`、`Vec.insert`、`Vec.remove`、`SlotBuf.new` 写了 `requires`，但 `jrt` 没有统一执行：`Vec.with_capacity(cap)` 不看 `cap`（`jrt.ts` 约 3826 行）；`SlotBuf.new(cap)` 把负数当 0（约 3831 行）；`truncateVec` 遇负数静默返回（约 2289 行）；`reserveVec` 遇负数报 `INDEX_OUT_OF_BOUNDS`（约 2273 行，与 surface/03 §2“触发故障”未定码、`.jni` `requires` 应报 `CONTRACT_VIOLATION` 都不一致）；`BumpArena.new` 负数按临时措施 `T14` 报 `OUT_OF_MEMORY`
- **修法 / 关闭条件**：按 `G-37` 裁定（用户 2026-11-26）：尺寸类参数非法报统一故障 `BAD_LENGTH`，下标类越界报 `INDEX_OUT_OF_BOUNDS`，均始终开启；`jrt` 经单一入口执行内建尺寸 / 下标前置条件，不按方法各写一份；每个内建接口补运行级正反例
- **状态轨迹**：
  - 开放（Minor；随 `G-37` 裁定排入 `T-20261126-builtin-size-index-faults`）
  - → **已修，待独立验收**（2026-11-26，`agy-code`，`T-20261126-builtin-size-index-faults`；`builtin-sync` 从 `.jni` `requires` 自动生成 `BUILTIN_PRECONDITIONS`，`jrt` 与 `arena_rt` 共用单一入口 `checkBuiltinPreconditions` / `checkBuiltinSize` / `checkBuiltinIndex`；同步对齐 `SlotBuf.take` 越界返回 `null`，补齐全部接口运行级正反例）
  - → **已验收（根本，报告 2026-11-26_builtin_size_index_faults_acceptance_rework.md）**（2026-11-26 `claude-acceptance` 返工复核；实例方法经 `Runtime.builtin` 分派入口统一执行，守卫测试锁全部键）

### D279

> **`[]T.slice(start, len)` 签名返回 `[]T`，`jrt` 越界时却返回 `err(BoundsError)`**

- **来源**：2026-11-26 `claude-code` 为 `G-37` 裁定核查内建下标参数时发现（读代码确认，未跑探针）
- **归属**：参考执行（`compiler/runtime/jrt.ts` `slice` 分支，约 4362 行）；规范 next/10 表 4 `[]T.slice` 行
- **运行违例**：是（类型层：被接受程序拿到的是错误值而不是 `[]T`）
- **现象**：`library/builtin/scalars.jni` 与 next/10 表 4 写 `slice(self, start: isize, len: isize) -> []T`，`requires 0 <= start && 0 <= len && start + len <= self.len()`；`jrt` 在越界时 `return this.err(BoundsError.OutOfBounds)`，与签名不符
- **修法 / 关闭条件**：按 `G-37` 裁定：`start` / `start + len` 越界报 `INDEX_OUT_OF_BOUNDS`，`len < 0` 报 `BAD_LENGTH`；`jrt` 与签名一致，补运行级反例
- **状态轨迹**：
  - 开放（Minor；随 `G-37` 裁定排入 `T-20261126-builtin-size-index-faults`）
  - → **已修，待独立验收**（2026-11-26，`agy-code`，`T-20261126-builtin-size-index-faults`；`[]T.slice` 经单一入口先检 `len >= 0` 报 `BAD_LENGTH`、再检 `start` / `start + len` 报 `INDEX_OUT_OF_BOUNDS`，正常直接返回裸 `[]T` 不再包 `ok/err`，补齐运行级正反例）
  - → **已验收（根本，报告 2026-11-26_builtin_size_index_faults_acceptance_rework.md）**（2026-11-26 `claude-acceptance` 返工复核；实例方法经 `Runtime.builtin` 分派入口统一执行，守卫测试锁全部键）

### D282

> **`new heap Vec.new()` 让 `check` 抛 `TyCoverageError` 崩溃**

- **来源**：2026-11-26 `claude-acceptance` 验收 `T-20261126-builtin-size-index-faults` 时写留出探针 H03 发现（报告 [`2026-11-26_builtin_size_index_faults_acceptance.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance.md)，探针 `docs/tests/2026-11-26_builtin_size_index_faults_probes/d282_heap_vec_new.jn`）
- **归属**：检查器 `new` 表达式定型（`verify/` 下 `NewExpr` 操作数为无类型实参的关联函数调用时）；覆盖断言 `verify/ty_coverage.ts`
- **运行违例**：否（检查器崩溃，程序无法通过检查）
- **现象**：`fn f() -> i64 { var h: heap Vec<i64> = new heap Vec.new()  h.push(1)  return h.len() }`，`jenny check` 以 `TyCoverageError`“覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（`CallExpr`）”退出，没有诊断码。这正是 next/01 正文“确需把容器本身装盒写 `val v: heap Vec<i64> = new heap Vec.new()`”的写法。先建绑定再 `new heap own v0` 正常
- **基线对照**：基线 `59a0b130` 导出副本同样抛出，与本单无关
- **修法 / 关闭条件**：`new heap` 的操作数按声明处标注 `heap Vec<i64>` 下推期望类型给 `Vec.new()` 定型（或报诊断码），不得抛内部异常；补 spec_corpus 正例
- **状态轨迹**：
  - 开放（Minor；验收线登记，基线既有，与 G-37 根因独立）
  - → **已修，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst`：落实设计卡 `FC-11`，`NewExpr` 向操作数单趟下推剥去 `?`/`! E` 的同域非 `dyn` 内层期望，`call_sig.ts` 为 `Vec.{new,with_capacity}`/`SlotBuf.{new,with_capacity}` 直接构造实例化 `TypeName(host, [[elem]])`；`d282_heap_vec_new.jn` 与新增正例语料 `E0345-P122.jn`（`heap`/`gc`/`handle`/`SlotBuf`/`with_capacity`/`default`）零诊断通过且 `jrt` 实跑通过；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md）**

### D283

> **内建前置条件表的宿主名与 `jrt` 分派宿主名有 5 类对不上**

- **来源**：2026-11-26 `claude-acceptance` 返工复核 `T-20261126-builtin-size-index-faults`，撤回变异 M8（报告 [`2026-11-26_builtin_size_index_faults_acceptance_rework.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework.md)）
- **归属**：`compiler/src/sema/builtin_sync.ts` `normalizePrecondHost`（表键宿主名，取自 next/10 表 4 宿主列）与 `compiler/runtime/jrt.ts` `builtinHostOf`（运行期宿主名）
- **运行违例**：否（现有 11 个键都对得上；这 5 类目前没有任何 `requires`）
- **现象**：`normalizePrecondHost` 只把 `[]T`、`arena []T`、`arena(mut) []T` 映射成运行期名，其余只去尖括号。`[N]T` 生成键 `"[N]T.…"`，运行期查的是 `"Array.…"`；同理 `arena T` / `ArenaRef`、`arena(mut) T` / `ArenaMutRef`、`arena str` / `ArenaStr`、`literal` / `str` 或 `String`。实测给 `[N]T.get_opt` 加 `requires 0 <= i && i < self.len()` 后，`a.get_opt(5)` 静默返回 `null`，不报 `INDEX_OUT_OF_BOUNDS`。`jrt_tests.ts` 的 R1 守卫因键清单不一致会变红，所以不会悄悄合入，但“新增接口免手写检查”对这 5 类不成立
- **另记（同触点）**：`builtinLenForPrecond` 对 `String` / `str` 按 Unicode 码点计长度，与 surface/03 字节长度口径不同（同 `D170`）。这些宿主以后加 `requires` 时要一并对齐
- **修法 / 关闭条件**：宿主名映射只定义一处，表键与运行期共用（例如 `normalizePrecondHost` 输出与 `builtinHostOf` 同一套名字，或由 `builtin-sync` 生成映射表供 `jrt` 读）；`builtin-check` 对表里出现、运行期不认识的宿主名失败关闭；补 M8 形态的自验
- **状态轨迹**：
  - 开放（Minor；验收线登记，本单引入的潜在缺口，当前无行为影响，守卫测试可拦）
  - → 已排单（用户 2026-11-26 定合入前修复，`agy-code` 在本单分支追加，见交接单“追加：合入前修复 `D283`”）
  - → **已修，待独立验收**（2026-11-26 `agy-code`，`T-20261126-builtin-size-index-faults` 返工 2：在零依赖叶子 `compiler/src/core/builtin_precond_hosts.ts` 唯一定义规范宿主名与 next/10 宿主列映射，`builtin_sync.ts` 删特判查表并对未登记宿主失败关闭，`jrt.ts` `builtinHostOf`/`builtinLenForPrecond`/`checkBuiltinPreconditions` 共用常量且对 `selfLen === null` 的 `self.len()` 规则抛内部错误失败关闭；`jrt_tests.ts` 补全 13 类宿主 1:1 对齐与失败关闭守卫，导出副本 M8 实测 `[N]T`、`arena T`、`arena str` 零改 `jrt.ts` 自动生效）
  - → **已验收（根本，报告 2026-11-26_builtin_size_index_faults_acceptance_rework2.md）**（2026-11-26 `claude-acceptance` 定点复核；M8 复做自动生效，宿主映射篡改与 `literal` 误判两刀变异均使守卫变红，`String.slice` 加 `requires` 时按内部错误失败关闭）

### D284

> **`impl` 内 `other: Self` 形参读字段推不出类型（`E0348`）**

- **来源**：2026-11-26 `claude-acceptance` 验收 `T-20261117-p26-field-visibility` 时留出探针 `H35` 顺带发现（[报告](../tests/2026-11-26_p26_field_visibility_acceptance.md) §4，[探针](../tests/2026-11-26_p26_field_visibility_probes/run_probes.mjs)）；`merge-base` `26794597` 基线副本实测同样存在，非本单引入，与字段可见性根因独立
- **归属**：`verify/decl_check` 成员访问定型（初步定位、未逐行确认：`member_access.ts` `checkFieldAccess` 遇 `tname === "Self"` 直接返回，字段读的定型路径疑未把形参类型 `Self` 展开为当前 `impl` 目标）
- **运行违例**：否（失败关闭，只误拒）
- **现象**：同一模块 `impl S { pub fn a(self, other: Self) -> i64 { return other.pub_v } }`、`val n: i64 = other.pub_v`、`return other.pub_v + 1` 均报 `E0348_TYPE_NOT_PROVABLE`（与字面量比较时另报 `E0312`）；把形参写成 `other: S` 或读 `self.pub_v` 均零诊断。P-26 本单只在该分支补了可见性判定（不可见时报 `E0519` 先于 `E0348`），定型缺口仍在
- **修法 / 关闭条件**：在成员访问定型入口把 `Self` 按当前 `impl` 目标展开（与 `self` 接收者同一路径），补 `other: Self` 读字段的正例与跨模块不可见反例
- **状态轨迹**：
  - 开放（能力缺口；2026-11-26 P-26 验收登记，基线既有，不阻塞本单）

### D287

> **`drop` 掉 `heap fn` 闭包绑定后再调用，检查器漏报（运行期 `READ_MOVED`）**

- **来源**：2026-11-26 `claude-acceptance` 定点复核 `T-20261126-builtin-size-index-faults`（`D283`）时跑新种子 `fuzz.ts --n 3000 --seed 20280030` 发现：种子 `E0345/E0345-P87.jn`，变异“插入 drop cb”（报告 [`2026-11-26_builtin_size_index_faults_acceptance_rework2.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework2.md)，复现件 `docs/tests/2026-11-26_builtin_size_index_faults_probes/d287_drop_heap_closure_call.jn`）
- **归属**：所有权检查（`verify/ownership_checker.ts` 一带）：调用表达式的被调者是局部 `heap fn` 绑定时，没有核对它的移交状态
- **运行违例**：是（内存：读已移交槽 `READ_MOVED`，即释放后使用）
- **现象**：`val cb: heap fn() -> i64 = new heap fn[copy k]() -> i64 { return k }` 之后 `drop cb`，再 `return cb()`，`check` 零诊断；带错误通道的 `cb()?` 也一样。`run --unchecked` 两种都报 `[READ_MOVED] 槽 cb 已移交`
- **基线对照**：基线 `59a0b130` 导出副本同一种子同样报 1 例内存健全性缺陷，复现件同样零诊断；与本单（只改 `jrt` 前置条件与生成器）根因无关
- **修法 / 关闭条件**：调用表达式的被调者若是值绑定（`heap fn` / `fn` 值 / `dyn` 可调用），先按“使用”核对移交状态，已 `drop` 或已 `own` 移交报 `E0201`（或规范指定码）；补 spec_corpus 反例两条（普通调用、`?` 调用），E23 / fuzz 复跑该种子 0 缺陷
- **状态轨迹**：
  - 开放（Major，健全性；验收线登记，基线既有，与本单根因独立）
  - → 已排单（2026-11-26，批次 `B-20261126-wave1-tail` 第 1 单 `T-20261126-d287-d164-call-moved-tuple-cmp`，同单带 `D164`）
  - → **已修，待独立验收**（2026-11-26 `T-20261126-d287-d164-call-moved-tuple-cmp` 提交 `4c798998`，根本解决；`ownership_checker.ts:checkCallModes` 统一走 `checkExpr(call.callee)` 与 `reserveAdd(..., "read")`，同源修复 `cb(consume(own cb))`/`h.f(eat(own h))`/`a[0](eat(own a))` 运行期 `STALE_REF`，补语料 17 例，fuzz `20280030` 与 `311762000` 均 0/0 缺陷）
  - → **已验收（根本，报告 2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md）**（2026-11-26 `claude-acceptance`：撤回变异 M1～M3 全红、留出探针 H01～H18 全符；新登记基线既有 `D291`（被调临时 `heap fn` 在 `jrt` 泄漏））

### D288

> **数组字面量 `[1, 2]` 无条件默认 `[2]i64`，带窄整型数组比较 `a == [1, 2]` 误报 `E0345`（起点就有）**

- **来源**：[`T-20261126-d287-d164-call-moved-tuple-cmp`](../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md) `D164` 正交扫描
- **归属**：`verify/decl_check/synth.ts` `ArrayLitExpr`（第 669 行调 `inferLiteralTargetType` 无条件将元素默认成 `i64`）
- **运行违例**：否（误拒）
- **现象**：`fn f(a: [2]u8) -> bool { return a == [1, 2] }` 报 `E0345`（“`==` 两侧类型 `[2]u8` 与 `[2]i64` 没有公共无损拓宽类型”）；同形绑定或数组构造 `[2]u8 { 1, 2 }` 正常
- **修法 / 关闭条件**：与元组字面量一样在比较 / 期望位按对侧元素类型定向（而非无条件默认 `i64`），并补窄整型数组字面量比较正例与越界 `E0313` 反例
- **状态轨迹**：
  - 开放（Minor；2026-11-26 `T-20261126-d287-d164-call-moved-tuple-cmp` 扫描登记，基线既有，与 `D164` 元组范围独立）
  - → 已排单（2026-11-26，随 `G-41`：批次 `B-20261126-wave1-tail` 第 3 单 `T-20261126-g41-literal-natural-type`）；起草实测补充：嵌套写法 `a == [(1, 2)]`（`a: [1](u8, i16)`）同样误报 `E0345`，越界 `a == [1, 300]`（`a: [2]u8`）在 `E0313` 之外多报一条 `E0345`（[探针](../tests/2026-11-26_g41_drafting_probes/README.md)）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261126-g41-literal-natural-type`：`synthRaw` `ArrayLitExpr` 删除无条件 `inferLiteralTargetType`，仅合并已约束兄弟元素；无约束数组/嵌套字面量经统一入口 `resolveExprType` 先按对侧 `hint`/`peer` 定向、无约束时才回退自然型；`a == [1, 2]`、`[1, 2] == a`、`a == [(1, 2)]`、`p == ([1, 2], 3)` 零诊断且 `jrt` 跑通，越界 `a == [1, 300]` 与 `a == [(300, 1)]` 单报 `E0313`；新增 `E0312-P8`、`E0313-N15`/`N16`、E28 `CMP/lit_arr/*` 与 `CMP/lit_nest/*`）
  - → **已验收（根本，报告 2026-11-27_g41_literal_natural_type_acceptance_rework5.md）**（2026-11-27 `claude-acceptance` 复核轮 5；`G-41` 唯一入口 `resolveExprType` / `resolveExprTypeFlex` 收口，留出探针 H01～H13 全部符合期望，主控 `regress --full --with-cli` 41/41、新种子 `311762013` 健全性缺陷 0 / 0）

### D289

> **结构体字段上的闭包调用 `h.f(...)` 在 `jrt` 被按方法生成报 `未定义的方法 rec.f`（起点就有）**

- **来源**：[`T-20261126-d287-d164-call-moved-tuple-cmp`](../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md) `D287` 正例 `jrt` 实测
- **归属**：`backend/js/gen.ts` 调用代码生成（`CallExpr` 的 `FieldExpr` 被调者未区分方法调用与函数类型字段调用）
- **运行违例**：否（`jrt` 报 `illtyped jrt：未定义的方法 rec.f`，非内存健全性违例）
- **现象**：`struct Holder { f: heap fn(i64) -> i64 }`，调用 `h.f(4)` 检查器零诊断通过，但 `jenny run` 报 `illtyped jrt：未定义的方法 rec.f`
- **修法 / 关闭条件**：`gen.ts` 对 `FieldExpr` 被调者按 `callee.ty`（`TypeFn` / `heap fn`）识别字段函数值，生成取字段后调用，补正例 `jrt` 真跑
- **状态轨迹**：
  - 开放（Minor；2026-11-26 `T-20261126-d287-d164-call-moved-tuple-cmp` 正例实测登记，基线既有，与 `D287` 检查器范围独立）
  - → 已排单（2026-11-27 用户拍板 Wave 2 排雷 Q8 取 A：S2.4 前单立清障单；批次 `B-20261127-s2-4-prep-cleanup` `T-20261127-s2-4-prep-cleanup`，P-29 合入后开跑）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-s2-4-prep-cleanup` 提交 `409e64c9`，根本解法：`backend/js/gen.ts` 新增单一入口 `fnCalleeType`，在 `FieldExpr` 方法分派最前方（Arena 内建与 `HANDLE_OBSERVERS` 之前）识别函数类型字段并合流至 `gplace(c)` + `rt.callFn`，同源消除右值接收者双求值并保护 `handle`/`arena` 方法不被劫持；`exec_tests.ts` 100/100 通过）
  - → **已验收（根本，报告 2026-11-27_s2_4_prep_cleanup_acceptance.md）**

### D290

> **配对 `.jn` 调用 `.jni` 声明的无 `self` 关联函数（`Lim.get()`）时 `check` 抛 `TyCoverageError` 崩溃**

- **来源**：`T-20261126-paired-sig-closeout` 第 0 步核对补充 #7（2026-11-26，`claude-acceptance` 发现、`agy-code` 按 `ledger_seq.ts alloc` 领号登记；基线 `9bdcdffb` 既有，与配对签名比较根因独立）
- **归属**：编译器（`verify/decl_check` / `sema` 配对模块下无 `self` 关联函数 `CallExpr` 定型）
- **运行违例**：否（内部崩溃 `TyCoverageError`，失败关闭）
- **现象**：配对 `.jni` 声明 `pub struct Lim { pub x: i64 }` 与 `impl Lim { pub fn get() -> i64 }`，`.jn` 实现 `impl Lim { pub fn get() -> i64 { return 1 } }` 并在 `pub fn good() -> i64 { return Lim.get() }` 中调用时，`jenny check` 抛出内部错误 `TyCoverageError`（`CallExpr` 缺少 `ty`）
- **复现**：配对 `case.jni`（含 `pub struct Lim` + `impl Lim { pub fn get() -> i64 }`）与 `case.jn`（实现 `Lim.get()` 并在 `good()` 中 `return Lim.get()`），执行 `node compiler/src/jenny.ts check case.jn`
- **修法 / 关闭条件**：查清配对模式下无 `self` 关联函数调用 `Lim.get()` 的 `CallExpr` 定型为何未回写 `ty` 并修复；补配对正例（`check` 零诊断且 `jrt` 跑通）
- **状态轨迹**：
  - 开放（Minor，内部崩溃；2026-11-26 `T-20261126-paired-sig-closeout` 范围外登记，待排期）
  - → 2026-11-28 补充互链（`agy-code`，`T-20261128-ai-std-orch-plans`）：同场景若换为用户泛型 `struct` 的无 `self` 关联函数（如 `val b: Boxy<i64> = Boxy.new()`），除配对 `.jn` 同样抛 `TyCoverageError` 外，`jenny_test` 段虽零诊断过 `check` 却在 `jrt` 报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`；泛型实例化注解与 `jrt` 字典传递缺口已登记为 [`D320`](#d320)，建议与本条同单并修
  - → 已排单（2026-11-29 `claude-acceptance` 起草 Phase 1.0 `std` 清障单 [`T-20261129-std-prep-assoc-fn`](../handoff/T-20261129-std-prep-assoc-fn.md)，批次 `B-20261129-std-prep-assoc-fn`，与 `D320` 同单；起草复测 `develop` @ `9aed548e` 现象仍在）
  - → **已修复，待独立验收**（2026-11-29 `agy-code`，`T-20261129-std-prep-assoc-fn` 提交 `5044797a`，根本解决：`decl_index.ts:buildIndex` 复用唯一键函数 `surface_ast.implEntityKey` 按 `(modKey, implEntityKey)` 收敛同模块配对 `.jni` 无体桩与 `.jn` 实现体方法提供者、跳过重复 `viaDefault` 织入并在 `opOfProv` 沿用 `.jni` 蓝图 `@operator`（U1）；抽取 `findImplEntityForMethod` 供 `post_inst.ts` 与 `gc_cycle_graph.ts` 共用优先取有体实现实体；不改 `gen.ts` 消费端；新增 `E0345-P108`～`P116`/`N424`/`N425`、`E0518-P2`、`E0317-N28`/`N29` 与 `exec_tests` #124、`gc_policy_tests` `GC-P11`，`regress` 42/42）
  - → **返工补锁，待独立验收**（2026-11-29 `agy-code`，`T-20261129-std-prep-assoc-fn` 返工提交 `3d3ebc1c`：新增非 `==` 算符配对语料 `E0339-P51` [`@operator("+")` 省略，`.jn` 与 `jenny_test` 双处验证 `2*10+3==23`] 并纳入 `exec_tests` #124，撤回 `opOfProv` U1 回退实测报 `E0339` 变红；全仓 8 处消费者核查确认原 FC-7 `viaDefault` 跳过分支无可观测差异后删除该分支，全部剩余改动 100% 承重且被单点撤回变异击杀；`regress` 42/42、`E16` 2773/2773、`E20` 124/124、`--catalog` 309/309）
  - → **已验收（根本，报告 2026-11-28_std_prep_assoc_fn_acceptance_rework.md）**

### D291

> **被调表达式是函数返回的 `heap fn` 临时值（`mk(k)()`）时，`jrt` 不在语句末析构该临时，运行报 `[LEAK]`（起点就有）**

- **来源**：`T-20261126-d287-d164-call-moved-tuple-cmp` 独立验收（`claude-acceptance`，[验收报告](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)；探针 [`d291_callee_temp_heap_fn_leak.jn`](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/d291_callee_temp_heap_fn_leak.jn)，首见于留出探针 H11 初版 `a.mk(k)()`）
- **归属**：`backend/js/gen.ts` 调用代码生成（初判：被调表达式为右值时未像右值接收者 / 操作数那样放入语句级临时槽，core/03 §3.4；未做代码级定位）
- **运行违例**：是（`jrt` 报 `[LEAK] box fn … 结束时仍存活`；程序按规范合法、`check` 零诊断，属参考执行侧缺陷，若被 fuzz 生成会在 E23 / E24 表现为“接受且违例”）
- **现象**：`fn mk(k: i64) -> heap fn() -> i64 { … }`，`return mk(k)()` 零诊断但 `jrt` 报泄漏；先 `val c: heap fn() -> i64 = mk(k)` 再 `c()` 正常；模块限定写法 `a.mk(k)()` 同样泄漏
- **基线对照**：merge-base `538c63ca` 导出副本同样泄漏（`run`：2 项通过 1、未通过 1（leak 1）），与 `D287`（检查器被调表达式移交状态）根因独立
- **修法 / 关闭条件**：被调表达式为右值（函数返回值等）时按语句级临时处理，调用结束后在语句出口析构；补 `jrt` 正例（`mk(k)()`、`a.mk(k)()`、`mk(k)()?`）断言无泄漏
- **状态轨迹**：
  - 开放（Minor；2026-11-26 `claude-acceptance` 验收登记，基线既有，与本单根因独立，不计入本单健全性缺陷）
  - → 已排单（2026-11-27 用户拍板 Wave 2 排雷 Q8 取 A：S2.4 前单立清障单；批次 `B-20261127-s2-4-prep-cleanup` `T-20261127-s2-4-prep-cleanup`，P-29 合入后开跑）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-s2-4-prep-cleanup` 提交 `409e64c9`，根本解法：`backend/js/gen.ts` 函数值调用入口改用 `this.gplace(c)` 与 `argByParam`，右值被调表达式进入语句级临时槽 `rt.tmp` 在语句出口/`unwindTo` 确定性析构，左值保 `Loc` 零重复析构；`d291_callee_temp_heap_fn_leak.jn` 2/2 与 `exec_tests.ts` 100/100（含多模块 `a.mk(k)()`）通过）
  - → **已验收（根本，报告 2026-11-27_s2_4_prep_cleanup_acceptance.md）**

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

### D295

> **无约束字面量元组出现在数组字面量里比较、作 `match` 被匹配值，以及空数组字面量比较时，`check` 抛 `TyCoverageError` 崩溃**

- **来源**：2026-11-26 `claude-code` 起草 `T-20261126-g41-literal-natural-type` 时实测（[探针](../tests/2026-11-26_g41_drafting_probes/README.md) `nest_at.jn`、`match_t.jn`、`empty_arr.jn`；`develop` @ `b41639ca`）
- **归属**：编译器（`verify/decl_check` 字面量定型：`TupleExpr` 没有期望类型时的处理；`D164` 选 B 只覆盖了比较运算符两侧直接是元组字面量的情形）
- **运行违例**：否（内部崩溃，失败关闭）
- **现象**：`return [(1, 2)] == [(1, 2)]`、`match (1, 2) { _ -> { return 0 } }` 与 `return [] == []` 都让 `jenny check` 以“decl_check 未报错，但 N 个值位置的表达式没有类型”退出；`([1, 2], 3) == ([1, 2], 3)` 与 `(1, 2) == (1, 2)` 正常
- **修法 / 关闭条件**：随 `G-41` 统一字面量定型规则一起修：无约束字面量在任何位置都走同一个定型入口，不再只在比较运算符处特判；补数组套元组、元组套数组、`match` / `for` 被匹配 / 被遍历值的正例；空数组字面量没有自然型，无约束时报 `E0312`
- **状态轨迹**：
  - 开放（Minor，内部崩溃；基线既有）
  - → 已排单（2026-11-26，随 `G-41`：批次 `B-20261126-wave1-tail` 第 3 单 `T-20261126-g41-literal-natural-type`）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261126-g41-literal-natural-type`：整函删除 `resolveCmpTupleOperand` 及 `checkRulesAt` `wants[i] ?? OPAQUE` 静默吞空，由唯一入口 `resolveExprType` 统一处理标量/元组/数组/嵌套、`match`/`is`/`for` 被匹配/迭代源及空数组 `[]`；`[(1, 2)] == [(1, 2)]`、`match (1, 2)`、`for p in [(1, 2), (3, 4)]` 零诊断且通过 `assertTyCoverage` 与 `jrt` 真跑，`[] == []` / `[null] == [null]` / `[[]] == [[]]` 稳定报 `E0312` 零崩溃；新增 `E0312-N3`～`N10`、`E0312-P6`/`P7` 与 E28 `CMP/lit_*`）
  - → **已验收（根本，报告 2026-11-27_g41_literal_natural_type_acceptance_rework5.md）**（2026-11-27 `claude-acceptance` 复核轮 5；`G-41` 唯一入口 `resolveExprType` / `resolveExprTypeFlex` 收口，留出探针 H01～H13 全部符合期望，主控 `regress --full --with-cli` 41/41、新种子 `311762013` 健全性缺陷 0 / 0）

### D296

> **类型集泛型形参的方法调用只取首个候选的签名，不核对其他候选的参数类型、参数模态、元数与返回类型，放行异型方法调用导致运行期 `illtyped`**

- **来源**：`T-20261126-p29-tuple-step1` 验收前主控 fuzz 种子 `311762004`（2026-11-27，`E0339/E0339-P39.jn` 变异「借用类型（borrow）」）；在 `merge-base d757770c`（`origin/develop`）导出副本上实测逐字复现，属基线既有独立缺陷，与 P-29 元组无关
- **归属**：编译器（`verify/decl_check/call_sig.ts:334-383`、`verify/decl_check/member_access.ts:214` 类型集候选方法签名一致性校验；以及 `ownership_checker` 类型集调用的参数三态检查）
- **运行违例**：是（类型健全性缺陷：`check` 零诊断放行，`jrt` 运行 `good()` 报 `illtyped: jrt：borrow 位置收到 rec，不是 guard`）
- **现象**：`impl W<i64> { pub fn m(self, o: W<i64>) -> i64 { ... } }` 与 `impl V { pub fn m(self, o: borrow V) -> i64 { ... } }` 两个候选的方法 `m` 签名不相容（参数 `o` 分别为值 `W<i64>` 与 `borrow V`），但在 `fn g<T: W<i64> | V>(a: T, b: T) -> i64 { return a.m(b) }` 中：`member_access.ts` 仅检查所有候选均有名为 `m` 的方法，`call_sig.ts:350-382` 只取首个候选 `cand0`（`W<i64>`）的签名并代入 `cand0 → T`，完全不校验其余候选（`V`）的形参类型、元数、`self`/参数三态（只读/`mut`/`own`）与返回类型是否与该调用兼容
- **基线对照**：`merge-base d757770c`（`origin/develop`）导出副本上 `jenny check` 零诊断退出 0，`jenny run --fn good` 报 `illtyped: jrt：borrow 位置收到 rec，不是 guard`（与 `7fc8d39c` 逐字相同）
- **修法 / 关闭条件**：对类型集泛型形参的方法/关联函数调用（含内建方法分支 `call_sig.ts:339-348` 与用户 impl 分支 `350-382`），校验所有候选对应方法在将各候选代入为 `T` 后的元数、参数类型、参数三态（含 `self` 模态）及返回类型与实参/期望一致，任一候选不兼容即拒（规范码待裁定 `E0345`/`E0339`）；补正反例语料（含 `borrow` / 异型参数 / 异元数 / 异 `own`/`mut` 模态）并在导出副本复验种子 `311762004` 归零
- **状态轨迹**：
  - 开放（🔴 Major，基线既有类型健全性缺陷；2026-11-27 `agy-code` 于 `T-20261126-p29-tuple-step1` 返工排查经 `ledger_seq.ts alloc` 领号登记，根因与 P-29 独立，呈报高优单开清障单）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261126-p29-tuple-step1` Q3 拍板选 B 扩单修复：`decl_check/call_sig.ts` 抽离 `sigTypeSame` / `canonMethodTp` / `unifyTypeSetSlot` / `resolveTypeSetField` / `typeSetMethodSig` / `typeSetAssocFuncSig`，`bounds.ts` `substCand` 补 `TypeFn`，`member_access.ts` `checkFieldAccess` 接跨候选字段类型校验；跨候选签名/字段不一致统一报 `E0345`；新增 `E0345-N362`～`N369`、`E0345-P99` 共 9 条语料，主控 fuzz 种子 `311762004` 复验 0/0 健全性缺陷）
  - → **已验收（根本，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）**

### D297

> **`--allow-vnext` 下 `gc` 接收者的方法调用完全不检查**

- **来源**：2026-11-26 `claude-code` 写 [Wave 2 GC 现状与开工前排雷](../plan/archive/2026-11-26_wave2_gc_readiness.md) 时实测（W2-7；[探针](../tests/2026-11-26_wave2_gc_probes/README.md) `gc_bogus.jn`、`gc_weak.jn`；`develop` @ `d757770c`）
- **归属**：编译器（`verify/decl_check` 成员调用：`gc` 宿主的方法解析）
- **运行违例**：否（门禁 `E0109` 下不可达；放开门禁后会放行调用不存在的方法）
- **现象**：`fn f(g: gc N) -> i64 { return g.nonexistent(1, 2) }` 在 `check --allow-vnext` 下零诊断；`g.weak()`、`w.is_alive()` 在 `gc` 未进内建真值源时同样零诊断。对照：`gc` 宿主的字段读取已能定型（`return g.v` 到 `str` 位置报 `E0345`）
- **修法 / 关闭条件**：随 S2.4 放开门禁同批修：`g.m(...)` 先匹配 `gc T` 内建方法闭集，未命中再脱壳一层解析 `T` 的方法（用户 2026-11-27 拍板 Q6，见排雷文档 §9.2），未知方法报 `E0339`；补正反例
- **状态轨迹**：
  - 开放（Minor；基线既有，门禁内不可达；随 S2.4）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-s2-4-1-gc-gate-static`：`verify/gc/gc_typing.ts` + `member_access.ts` + `call_sig.ts` 统一经 `BASE_BUILTIN_INDEX` 查 `GcRef`/`GcWeak` 内建闭集，`gc T`/`gc dyn` 未命中再自动脱壳一层，`gc(weak)`/`gc fn` 只查闭集不脱壳，未知方法与弱引用成员访问均报 `E0339`，同名遮蔽冲突报 `E0345`/`E0346` 并附 `(*g).m(...)` 提示；补 `E0339-N193`～`N195`、`E0339-P50`、`E0346-N20`）
  - → **已验收（根本，报告 2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md）**

### D298

> **`D296` 修法比 next/01 §3.3 条文更严：类型集候选方法签名不逐位相同即报 `E0345`，误拒规范允许的调用**

- **来源**：`T-20261126-p29-tuple-step1` 独立验收（报告 [`2026-11-26_p29_tuple_step1_acceptance_rework.md`](../tests/2026-11-26_p29_tuple_step1_acceptance_rework.md) §6、[`2026-11-26_p29_tuple_step1_acceptance_rework2.md`](../tests/2026-11-26_p29_tuple_step1_acceptance_rework2.md)；探针 [`h07f_d296_param_lit.jn`](../tests/2026-11-26_p29_tuple_step1_acceptance_probes/h07f_d296_param_lit.jn)、[`h07e_d296_mut_self.jn`](../tests/2026-11-26_p29_tuple_step1_acceptance_probes/h07e_d296_mut_self.jn)）；用户 2026-11-27 决策 `Q5` 选 A：接受现行严格口径、登记本条、P-29 单收尾
- **归属**：编译器（`verify/decl_check/call_sig.ts` `typeSetMethodSig` / `typeSetAssocFuncSig` 跨候选签名一致性校验）与规范（next/01 §3.3 第 3 条未写跨候选签名不一致的处置与诊断码）
- **运行违例**：否（失败关闭的保守误拒，不是健全性缺陷）
- **现象**：`A.m(self, o: i64)`、`B.m(self, o: i32)`，`fn g<T: A | B>(a: T)` 里调 `a.m(1)` 报 `E0345`“第 1 个参数类型不一致（`i64` vs `i32`）”；`A.m(mut self)`、`B.m(self)` 以 `mut a: T` 调 `a.m()` 报 `E0345`“self 模态不一致”。两例在 merge-base 基线都零诊断，且运行通过（断言值正确）。next/01 §3.3 只要求“对每个候选均合法，且还原为 `T` 后返回类型与错误通道精确相等”
- **修法 / 关闭条件**：先请用户定口径，二选一：① 改规范，写明类型集候选同名方法签名（形参类型、三态、`self` 模态）须一致，并指定诊断码（现实现用 `E0345`），把 H07f / H07e 转成规范反例；② 改编译器，按条文在调用点逐候选检查实参（类型与所有权），只在影响所有权的位置（`self` 模态、形参三态）要求一致，H07f 转成正例。无论哪种，补对应语料
- **状态轨迹**：
  - 开放（🟡 Minor；本单 `D296` 扩单修复引入的保守误拒，2026-11-27 用户 `Q5` 选 A：登记后留后续单）
  - → **已裁定**（用户 2026-11-28 选 ①：改规范，写明类型集候选同名方法 / 关联函数的形参类型（还原为 `T` 后）、形参三态、`self` 模态、泛型形参声明、错误通道与返回类型须一致，不一致在调用点报 `E0345`；编译器维持 `D296` 现行严格实现，H07f / H07e 转规范反例。评估依据：逐候选判形参类型约需 150～250 行且仍须为模态与泛型方法补例外，完全按条文还要改所有权分析与调用约定；实验确认放宽后具体类型实参会在 `jrt` 报 `illtyped`。已排单 `T-20261128-d298-typeset-sig-spec`）
  - → **已回填规范与语料，待独立验收**（T-20261128-d298-typeset-sig-spec）
  - → **已验收（根本，报告 2026-11-28_d298_typeset_sig_spec_acceptance_rework.md）**

### D299

> **未窄化的可空函数值（`f: heap? fn(...)` 或结构体字段 `h.f`）可直接调用且 `check` 零诊断，`jrt` 运行时若为 `null` 报 `illtyped`**

- **来源**：`T-20261127-s2-4-prep-cleanup` 第 0 步正交扫描（2026-11-27，`agy-code`，基线 `70900f3d`；经 `ledger_seq.ts alloc` 领号，与 `D289`/`D291` 的 `gen.ts` 代码生成根因独立）
- **归属**：编译器（`verify/decl_check/call_sig.ts:88-93` `fnTypeOfBinding` 无条件剥离 `TypeNullable`）
- **运行违例**：是（类型健全性缺陷：`check` 零诊断放行，`jrt` 运行报 `illtyped: jrt：被调值不是函数，得到 null`）
- **现象**：`fn bad(f: heap? fn(i64) -> i64) -> i64 { return f(4) }` 与 `struct H { f: heap? fn(i64) -> i64 }; fn bad(h: H) -> i64 { return h.f(4) }` 均未先判空窄化（`if f != null` / `if h.f != null`），但 `jenny check` 零诊断通过；传入 `null` 运行 `jenny run` 报 `illtyped  jrt：被调值不是函数，得到 null`
- **复现**：`fn bad(f: heap? fn(i64) -> i64) -> i64 { return f(4) }` 配 `val f: heap? fn(i64) -> i64 = null; bad(f)`
- **修法 / 关闭条件**：`fnTypeOfBinding` 不再无条件剥离外层 `TypeNullable`（窄化后 `env` 中类型已是 `heap fn` / `fn`），未窄化的可空函数值在调用点报 `E0345`；补局部与字段两类正反例语料（窄化后可调、未窄化拒）
- **状态轨迹**：
  - 开放（🔴 Major，基线既有类型健全性缺陷；2026-11-27 `agy-code` 于 `T-20261127-s2-4-prep-cleanup` 第 0 步扫描发现并领号登记，根因与 `D289`/`D291` 独立，呈报高优排期）
  - → 已排单（2026-11-27 用户拍板：并入加固方案 B1，批次 `B-20261127-wave1-tail-mines` `T-20261127-wave1-tail-mines`，与 `D305` 收成一个函数值调用检查入口；报码依据第 0 步逐字核对）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-wave1-tail-mines` 提交 `2d399b61`、`aea075bf`：按 Q1 选 A 确认报 `E0345` 不改规范；以唯一入口 `resolveCalleeFnValue` 取代 `fnTypeOfBinding`，不再无条件剥离 `TypeNullable`，字段路径优先读 `env.get(placeKey(c))` 窄化类型，覆盖 `TypeNullable(TypeRef(..., TypeFn))` 与 `TypeNullable(TypeFn)`，连带修复语句位非函数调用崩溃 `p4`；补语料 `E0345-N384`～`N391`、`E0345-P100` 及 `exec_tests.ts` 静态诊断矩阵）
  - → **已验收（根本，报告 2026-11-27_wave1_tail_mines_acceptance_rework.md）**（2026-11-27 `claude-acceptance` 返工复核，验收对象 `866f96fc`）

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

### D301

> **规范与编译器 / 语料口径不一致：非泛型具体类型位置 `handle(own) TreeOnly` 与 `ThreadLocal<DomainBound>` 零诊断，而泛型实例化后按两阶段谓词报 `E0335` / `E0713`**

- **来源**：`T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #1（2026-11-27，`claude-acceptance` 提出、`agy-code` 经 `ledger_seq.ts alloc` 领号登记）
- **归属**：规范（next/05 §5.3、next/02 §7.2）与 `verify/decl_check`
- **运行违例**：否（规范与语料口径不一致，待用户裁定）
- **现象**：
  1. next/05 §5.3 非树宿主条文提到句柄载荷，现行编译器仅在 `new handle` 构造点拦 `TreeOnly`，对非泛型具体类型位置（如 `struct H2 { h: handle(own) G }`、`fn f(x: handle G)`）零诊断，且既有语料 `E0106-N63`、`E0227-N35`～`N37` 依赖这一点作为夹具；但 `T-20261127-s2-4-prep-cleanup` 按 P-33 与交接单对泛型实例化后的 `H<G>`（`r12`）在类型位置报 `E0335`，具体与泛型两边口径不一致。
  2. `--allow-vnext` 下具体结构体字段 `ThreadLocal<handle S>` 零诊断，而泛型实例化后 `TL<handle S>` 报 `E0713`，同样不一致。
- **修法 / 关闭条件**：待用户裁定 `TreeOnly` 进 `handle` 与 `DomainBound` 进 `ThreadLocal` 究竟应在“所有类型位置统一拦”还是“仅构造点拦”；拍板后同步规范、编译器与受影响夹具语料
- **状态轨迹**：
  - 开放（🟡 Minor，待用户裁定口径；2026-11-27 `agy-code` 按 `T-20261127-s2-4-prep-cleanup` 第 0 步核对补充 #1 领号登记）
  - → **已裁定**（用户 2026-11-28 裁定 A：`TreeOnly` 进句柄载荷 / `gc` 对象按类型位置统一判（字段、形参、返回、局部、类型实参、别名展开与 `new` 构造点同口径，具体类型与泛型实例化一致），next/05 §5.3 括注与 next/08 `E0335` 同步改写；`ThreadLocal<T>` 具体类型位置漏报 `E0713` 按编译器缺口修（next/02 §7.2 原文已是类型位置）。`S2.4-1` 中 `gc` 宿主与现行 `handle` 严格对齐（具体类型只拦构造点、泛型实例化后照现行 `handle` 规则），类型位置统一随 `D301` 收口单一并落地（`handle` + `gc` + `ThreadLocal`、夹具 `E0106-N63`、`E0227-N35`～`N37` 改写），排在 `S2.4-1` 合入之后（[裁定单](../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)））
  - → **已修复，待独立验收**（2026-11-28 `agy-code` 于 `T-20261128-d301-tree-only-type-position` 落地：`post_inst.ts` 提炼单源 `checkRefCtorTreeOnlyHost` / `checkThreadLocalDomainBound`（按 `TypeName.declKey` 区分内建 `ThreadLocal`）供 `bounds.ts:walkTypes` 与 `POST_INST_TYPE_RULES` 共用，删去 `decl_rules.ts` 重复 `StaticDecl` `E0713` 分支，补同行去重、`Self` 代换、跨模块非泛型别名与 `TypeArray.lenExpr` 覆盖；同步回填 `next/05` §5.3 与 `next/08` `E0335`；新增 30 条单分支语料并改写 `E0106-N63`、`E0227-N35`～`N37` 保住原检验目标）
  - → **已验收（根本，报告 2026-11-28_d301_tree_only_type_position_acceptance.md）**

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

### D304

> **`arena` 守卫值经视图重绑定复制后被提前析构，函数退出时二次析构（`DOUBLE_DROP`）**

- **来源**：`T-20261126-g41-literal-natural-type` 主控 fuzz 种子 `311762008`（种子语料 `E0325/E0325-P2.jn`，变异“分支内新绑定（只在分支内用）”）；实施线定位与用户决策 [`Q2`](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md) 选 A（另登台账分单修复）；独立验收复现见报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md) 与探针 [`H08_d304_arena_guard_rebind.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H08_d304_arena_guard_rebind.jn)
- **归属**：参考执行运行时（`compiler/runtime/jrt.ts` `Runtime.copy` 未处理守卫值；守卫由 `compiler/runtime/arena_rt.ts` 构造）
- **运行违例**：是（内存健全性：`[DOUBLE_DROP] guard（arena_slice_mut）被重复析构`）
- **现象**：`fn good(s: arena(mut) []i64) -> void ! ArenaError` 中 `val m: []i64 = s.get_mut()?`，再在 `if true { val v: []i64 = m }` 内重绑定视图，之后 `bump(mut m[0])`。检查器零诊断接受（next/04 §4.1 / §4.2 允许派生重绑定）；`jrt` 执行时 `Runtime.copy` 对守卫值落入默认分支直接返回同一对象，内层块退出时析构守卫并释放写借用登记，函数退出析构 `m` 时对同一资源二次释放。同一机制可能波及 `arena_slice_read` / `arena_str` / `arena_obj` 守卫
- **复现**：探针 `H08_d304_arena_guard_rebind.jn`，`node compiler/src/jenny.ts run <探针> --fn good`；2026-11-27 验收线在本单待验提交与 merge-base `ec2eff7e` 基线副本上实测结果相同（`check` 通过，`run` 报 `DOUBLE_DROP`）
- **修法 / 关闭条件**：`Runtime.copy` 对守卫值按“派生视图不拥有守卫”语义处理（复制出的视图只借用、不析构，或引用计数），补成对语料（重绑定视图在内层块 / 外层使用各一）并 `jrt` 真跑断言无违例；与 G-41 根因无关
- **状态轨迹**：
  - 开放（🔴 Major；基线既有、与 `G-41` 根因独立，2026-11-27 用户决策 `Q2` 选 A：另登台账分单修复，验收线登记）
  - → 已排单（2026-11-27 用户拍板加固方案 `B-3step`：B1，批次 `B-20261127-wave1-tail-mines` `T-20261127-wave1-tail-mines`，第 0 步先定“派生视图只借用 / 引用计数”修法）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-wave1-tail-mines` 提交 `98d24041`：按 Q1 选 A 采用 `jrt.ts` `Runtime.copy` 候选 (a) 非拥有派生视图复制 + 扩修 `ownership_checker` 局部守卫来源根 `fresh:` → `bind:<name>@<seq>|<tag>` 盖戳与直入构造式/元组 `arenaDomainLocksOfExpr` 域锁传播；补语料 `E0325-P3`、`E0202-N102`～`N104`、`E0203-N47`～`N49` 及 `exec_tests.ts` 回归；矩阵 1 75 格 + 6 格直入构造式/元组全通过）
  - → **返工已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-wave1-tail-mines` 返工提交 `b0810ede`、`279d3547`：将 `bind:<name>@<seq>` 守卫根接入 `ownership_checker.ts` `frozenHit`/`frozenPlace` 根冻结判定，封闭守卫宿主覆写致 `b01`/`b05`/`b09`/`b11` UAF 与提前释放 KR，保持 `a06`/`a10`/`E0325-P3` 合法放行；同步修正 `arenaDomainLocksOfExpr` `branch`（改用 `armTailExpr` + `fallthrough`）与 `seq`（放开 `op === "??"`）两处递归且嵌套传 `allowSingleObjGet = false` 保持单对象复制位不挂域锁，使 `a08`/`a12` 报 `E0202` 且 E18/E29 全绿；补语料 `E0202-N105`～`N108`、`E0202-P29`，`run_probes.sh` 25/25 符合预期）
  - → **已验收（根本，报告 2026-11-27_wave1_tail_mines_acceptance_rework.md）**（2026-11-27 `claude-acceptance` 返工复核，验收对象 `866f96fc`）

### D305

> **函数值表达式被调（`a[0]()`、`mk()()`）时跳过实参个数校验，少传实参零诊断，运行期读未初始化槽**

- **来源**：`T-20261126-g41-literal-natural-type` 主控 fuzz 种子 `311762008`（种子语料 `E0201/E0201-N72.jn`，变异“删除实参”）；实施线定位与用户决策 [`Q2`](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md) 选 A（另登台账分单修复）；独立验收复现见报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md) 与探针 [`H09_d305_fnvalue_call_arity.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H09_d305_fnvalue_call_arity.jn)
- **归属**：编译器（`verify/decl_check/call_sig.ts` `userCallee` 对非 `IdentExpr` / 非 `FieldExpr` 被调一律返回 false，致 `check.ts` 的 `E0346` 实参个数校验被跳过；`sigOf` 已能为任意 `TypeFn` 被调给出签名）
- **运行违例**：是（内存健全性：`[READ_UNINIT] 槽 x 未初始化`）
- **现象**：`val a: [1]heap fn(i64) -> i64 = [new heap fn[copy k](x: i64) -> i64 { return x + k }]` 后 `return a[0]()`（少传 1 个实参），检查器零诊断，`jrt` 执行时形参槽未初始化
- **复现**：探针 `H09_d305_fnvalue_call_arity.jn`，`node compiler/src/jenny.ts run <探针> --fn bad`；2026-11-27 验收线在本单待验提交与 merge-base `ec2eff7e` 基线副本上实测结果相同（`check` 通过，`run` 报 `READ_UNINIT`）
- **修法 / 关闭条件**：被调表达式静态类型为 `TypeFn`（含下标、调用结果、括号表达式等）时一律走 `E0346` 实参个数与类型校验；补反例语料（`a[0]()`、`mk()()` 少传 / 多传实参报 `E0346`）与正例；与 G-41 根因无关
- **状态轨迹**：
  - 开放（🔴 Major；基线既有、与 `G-41` 根因独立，2026-11-27 用户决策 `Q2` 选 A：另登台账分单修复，验收线登记）
  - → 已排单（2026-11-27 用户拍板加固方案 `B-3step`：B1，批次 `B-20261127-wave1-tail-mines` `T-20261127-wave1-tail-mines`，同批并入 `D299`）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-wave1-tail-mines` 提交 `2d399b61`、`aea075bf`：`userCallee` / `sigOf` / `genericArityOf` 统一收口到唯一入口 `resolveCalleeFnValue`，任意非空 `TypeFn` 被调（下标、调用结果、模块限定调用、方法返回闭包、括号等）一律执行 `E0346` 实参个数与 `checkArgs` 校验；`H09` 收口报 `E0346`，补语料 `E0346-N14`～`N19`、`E0346-P3` 及 `exec_tests.ts` 矩阵）
  - → **已验收（根本，报告 2026-11-27_wave1_tail_mines_acceptance_rework.md）**（2026-11-27 `claude-acceptance` 返工复核，验收对象 `866f96fc`）

### D306

> **语句位（值被丢弃）的 `if` / `match` 各臂块尾类型不同时误报 `E0345`（`G-41` 返工引入的保守误拒）**

- **来源**：`T-20261126-g41-literal-natural-type` 返工复核轮 4 留出探针 [`H14_stmt_shell_discard/`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/)（报告 [`2026-11-27_g41_literal_natural_type_acceptance_rework4.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework4.md) §6、[`2026-11-27_g41_literal_natural_type_acceptance_rework5.md`](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework5.md)）；用户决策 [`Q5`](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md) 选 A（登记台账后本单收尾）
- **归属**：编译器（`verify/decl_check/check.ts` `checkShellRules`：`G-41` 返工轮 Q3（`b13d56a8`）加入“无期望位 `if` / `match` 各臂可定型但合并失败即报 `E0345`”的失败关闭，没有排除语句位；同函数 `catch` 一支已按“非表达式语句”区分值位与丢弃位）
- **运行违例**：否（保守误拒，不是健全性缺陷）
- **现象**：`if c { fi() } else { fb() }`（`fi() -> i64`、`fb() -> bool`）、`match c { true -> { fi() } false -> { fb() } }`、`match c { 0 -> { fi() } _ -> { fs() } }`（`i64` / `String`）独立成语句时报 `E0345`；merge-base `827ffb44` 基线零诊断。next/00 §3.2 规定块尾值只在值位置有意义，规范没有要求语句位各臂同型。主控 `impact_scan`（5817 个可比文件）预测外变化 0，仓内无受影响文件
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1.jn`（`stmt_2`、`stmt_3` 同）
- **修法 / 关闭条件**：`checkShellRules` 的无期望位合流失败关闭排除语句位（与 `catch` 一支同口径）；把 H14 三个写法改写为正例语料，并补“同一写法处于值位置仍报 `E0345`”的对照反例
- **状态轨迹**：
  - 开放（🟡 Minor；`G-41` 返工引入的保守误拒，2026-11-27 用户决策 `Q5` 选 A：登记台账后本单收尾，留后续单修；验收线登记）
  - → 已排单（2026-11-27 用户拍板加固方案 `B-3step`：B1，批次 `B-20261127-wave1-tail-mines` `T-20261127-wave1-tail-mines`；`develop @ f787f818` 实测嵌套丢弃位同样误报，按丢弃位标志下传根治，不按 1 行补丁）
  - → **已修，待独立验收**（2026-11-27 `agy-code`，`T-20261127-wave1-tail-mines` 提交 `ec93e580`：保持导出 `check` 5 参数签名不变，引入显式布尔参数 `discarded` 从 `ExprStmt` 与 `blockLits` 沿 `if`/`match`/`catch`/`??` 四壳块臂尾与表达式臂向下传递，删除 `where !== "表达式语句"` 字符串比对，值位子表达式强制复位 `discarded = false`；`H14` 3 例与 `p5` 均转通过，G-41 `H10`/`H13` 零退化；补语料 `E0345-P101`～`P102`、`E0345-N392`～`N396` 及 `exec_tests.ts` 32 格控制流壳核查矩阵）
  - → **已验收（根本，报告 2026-11-27_wave1_tail_mines_acceptance_rework.md）**（2026-11-27 `claude-acceptance` 返工复核，验收对象 `866f96fc`）

### D307

> **`gen.ts` `forStmt` 区间循环计数丢失非 `i64` 端点位宽（`for i in 0..n` 中 `n: u8` 第 2 轮起变为 `i64`）**

- **来源**：`T-20261127-jrt-strict-eq-binop`（B2a）第 0 步跨符号整数原型扫雷实测（[`E0312-P9.jn`](../../compiler/tests/spec_corpus/E0312/E0312-P9.jn) L23；日志 [`T-20261127-jrt-strict-eq-binop.md`](../log/tasks/T-20261127-jrt-strict-eq-binop.md)）
- **归属**：后端代码生成（`compiler/src/backend/js/gen.ts` `forStmt` L2503–2531）
- **运行违例**：否（B2a 暂不拦截跨符号整数比较；但后续 B2b 槽位位宽检查与 `u8.MAX` 边界溢出语义受影响）
- **现象**：`fn check_order(c: bool, x: u8, n: u8) -> u8` 中 `for i in 0..n { s1 = s1 + i }`，起点 `0` 发射为无位宽 `rt.lit("0")`，第 1 轮回边 `i = rt.binop("+", i, rt.lit("1"), st)` 因两端 `w === null` 默认定宽为 `"i64"`；自第 2 轮起循环变量 `i` 在运行期成为 `IntV(w="i64")`，与 `n: u8` 做 `i64 < u8` 比较并与 `s1: u8` 做 `u8 + i64` 运算
- **复现**：[`compiler/tests/spec_corpus/E0312/E0312-P9.jn`](../../compiler/tests/spec_corpus/E0312/E0312-P9.jn) L23（在 `jrt.ts` `binop()` 临时开启跨符号拦截时立即报 `i64 < u8`）
- **修法 / 关闭条件**：`gen.ts` `forStmt` 发射区间循环初值与步进时按 `s.itemType ?? itInner.left.ty ?? itInner.right.ty` 推导端点整型宽度（`rt.coerce` / `rt.binopForType`），保证 `0..n`（`n: u8`）全程以 `u8` 计步并补 `u8.MAX` 边界回归测试
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 在 B2a 第 0 步扫描中实测发现并经 `ledger_seq.ts` 领号登记；不属 B2a 跨族范围，列为 B2b 前置 / Minor 清债项）
  - → 已排单（2026-11-28 `claude-code` 起草 B2b [`T-20261128-jrt-slot-family-tags`](../handoff/T-20261128-jrt-slot-family-tags.md)，同触点 `gen.ts` `forStmt` 同批修）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags`：`gen.ts` `forStmt` 按 `s.itemType ?? s.itemTy ?? nonLitEndTy ?? tyOf(left) ?? tyOf(right)` 推导区间整型宽度，初值/上界经 `coerce` 定宽、步进经 `rt.binopForType` 计步、循环槽记 `rangeSlot`，`..=` 先判出口防 `u8.MAX` 溢出；补 `exec_tests.ts` 5 种写法 `0..n`、`n..10`、`0..=u8.MAX`、`0..=hi`、`for i: u8 in 0..10` 256 轮精确计数与撤回变异 M6 转红验证）
  - → **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**

### D308

> **`decl_check` 在 `<T: Numeric>` / `<T: Float>` 类型集泛型体内将整数字面量的 `e.ty` 落成 `i64` 而非 `T`**

- **来源**：`T-20261127-jrt-strict-eq-binop`（B2a）第 0 步对抗探针实测（[`edge_probes.jn`](../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn) L28–37；日志 [`T-20261127-jrt-strict-eq-binop.md`](../log/tasks/T-20261127-jrt-strict-eq-binop.md)）
- **归属**：类型检查器（`compiler/src/verify/decl_check/check.ts` 类型集二元/方法调用中的字面量 `commitValueTy`）
- **运行违例**：否（B2a 中 `jrt.ts` `binopForType` / `unopForType` 与浮点 `total_cmp` 对 `w === null` 的无位宽整数字面量按当前分支目标浮点定型，运行期正确执行）
- **现象**：在 `fn generic_numeric<T: Numeric>(x: T) -> T { val y: T = x + 1; if x == 1 ... }` 与 `fn generic_float<T: Float>(x: T) -> T { ... x.total_cmp(1) }` 中，检查器给整数字面量 `1` 挂载的 `e.ty` 为具体类型 `i64` 而非类型形参 `T`，使下游 `gen.ts` 无法仅凭 `e.ty` 获知该字面量随 `T` 多态定型
- **复现**：[`docs/tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn`](../tests/2026-11-28_jrt_strict_eq_binop_step0/edge_probes.jn) L27–40；对 `checkDeclRules` 后的 Core AST 检查 `LiteralExpr("1").ty`，实得 `TypeName("i64")`
- **修法 / 关闭条件**：在 `decl_check`（或切片 C `D41` 推导引擎重构）中，将受类型集形参 `T` 约束的字面量节点 `e.ty` 正确提交为 `T`，届时 `gen.ts` 可直接经 `emitTypeSetSwitch` 在字面量产生点定型，消除运行期对 `w === null` 浮点定型的依赖
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 在 B2a 第 0 步对抗探针中实测发现并经 `ledger_seq.ts` 领号登记；不改检查器以遵守 B2a 范围边界，归入 B2b / `D41` 推导引擎重构输入）
  - → B2b 实测复核维持开放（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags` 探针 `run_step0_probes.ts` §3：严格槽位与返回边界下 `<T: Numeric>` / `<T: Float>` 实例化 `i64`/`u8`/`f64`/`f32` 全量零误报，因 `rt.lit` 保持 `w === null` 经 `__tdN.name` 正确定型；本单不改检查器，留切片 C `D41` 推导引擎重构根治）
  - → **已修，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst`：`literals.ts` `literalTyOf` 落地 `TypeSetLit` 定型规则，类型集泛型体内经 `literalCompatCo` 通过的数值字面量提交 `e.ty = TypeName("T")`（含 `x + 1`/`x == 1`/`x.total_cmp(1)`/`-1`/`[1, x]`/`if`）；核验 `gen.ts` `literal()` 原生兼容零改动；补正例语料 `E0345-P124.jn` 与 `E47` `solver_tests.ts` #42 Core AST + `jrt` 断言；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md）**

### D309

> **检查器不对非空字面量模式做类型与范围/精度校验且不回写 `p.ty`（`match x: i64` 写 `true`/`"a"`/`2.5`/`'c'` 与 `match x: u8` 写 `300` 均零诊断）**

- **来源**：`T-20261127-jrt-strict-eq-binop`（B2a）第 0 步核对发现，用户决策 `Q1` 选 A（本单合并修复；日志 [`T-20261127-jrt-strict-eq-binop.md`](../log/tasks/T-20261127-jrt-strict-eq-binop.md)）
- **归属**：类型检查器（`compiler/src/verify/decl_check/patterns.ts` `checkPatternShape` `PatternLiteral` 分支；联动 `core/ast.ts` `PatternLiteral.ty` 与 `backend/js/gen.ts` `pat()` `PatternLiteral`）
- **运行违例**：是（健全性缺陷：严格 `jrt` 下，异族字面量模式经 `matchAt` `lit` → `eq()` 直接触发跨族 `TypeConfusion`；且 `f64` 位置写整数字面量模式 `1` 因无 `p.ty` 发射为 `IntV`，与 `number` 比较触发 `illtyped`）
- **现象**：`checkPatternShape` 的 `PatternLiteral` 分支仅在 `p.litKind === "null"` 时调用 `needNullable("null")`，对其余字面量模式（`int` / `float` / `string` / `char` / `bool`）直接 `return`，既不校验字面量族与被匹配值类型是否相容（`E0345`），也不做数值范围与浮点精度校验（`E0313`），更不在 AST 上记录定型后的 `p.ty` 供后端读取
- **复现**：`match x { true -> { 1 } _ -> { 0 } }` / `match x { "a" -> { 1 } _ -> { 0 } }` / `match x { 2.5 -> { 1 } _ -> { 0 } }` / `match x { 'c' -> { 1 } _ -> { 0 } }`（`x: i64`），以及 `match x { 300 -> { 1 } _ -> { 0 } }`（`x: u8`）在基线均零诊断通过；完整探针见 [`docs/tests/2026-11-28_jrt_strict_eq_binop_step0/run_pattern_lit_probe.ts`](../tests/2026-11-28_jrt_strict_eq_binop_step0/run_pattern_lit_probe.ts)
- **修法 / 关闭条件**：① `core/ast.ts` 为 `PatternLiteral` 新增 `readonly ty?: TypeExpr`（`"ty"` 已在 `NON_CHILD_KEYS`）；② `checkPatternShape` `PatternLiteral` 分支对非空字面量模式复用 `literalCompatCo`（拒绝 `TypeResult` / `TypeDyn` / `TypeSlice` 及异族报 `E0345`，可空位剥一次 `TypeNullable`）与 `litRangeCheck`（浮点进整数位 / 越界 / 浮点精度丢失报 `E0313`），并通过 `effect()` 回写 `p.ty`（类型集形参保留 `T`，具体标量经 `literalTyOf` 定型）；③ `gen.ts` `pat()` `PatternLiteral` 读取 `p.ty` 发射浮点与类型集字面量（`FC-11`）；④ 补齐 `E0345` / `E0313` 正反语料与 `FC-11` 5 格正例 + 撤回变异验证
- **状态轨迹**：
  - 开放（🔴 Major；2026-11-28 B2a 第 0 步核对发现，经 `ledger_seq.ts` 领号登记）
  - → 已排单（2026-11-28 用户决策 `Q1` 选 A：纳入 B2a `T-20261127-jrt-strict-eq-binop` 本单修复）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261127-jrt-strict-eq-binop`：`core/ast.ts` `PatternLiteral` 新增 `ty?: TypeExpr`；`verify/decl_check/patterns.ts` `checkPatternShape` 校验非空字面量模式族与范围/精度、将 `dynDowncast` 下传 `dcast.concrete`、`ErrorUnion` 补字面量校验并经 `effect()` 回写 `p.ty`；`gen.ts` `pat()` 读 `p.ty` 发射浮点与类型集字面量；`jrt.ts` `matchAt` 补 `dyn` 标量向下转型与内层模式递归匹配；补语料 `E0345-N397`～`N406`、`E0345-P103`～`P104`、`E0313-N26`～`N30`、`E0313-P6` 与 `exec_tests.ts` `FC-11` 7 格精确值回归）
  - → **已验收（根本，报告 2026-11-27_jrt_strict_eq_binop_acceptance.md）**（2026-11-28 `claude-acceptance`，验收对象 `8b62f624`；五维留出探针 62 格全部符合、撤回变异 M3/M4/M8 转红）

### D310

> **`jrt.ts` `binopForType` 对移位运算 `<<`/`>>` 右操作数误按左操作数位宽强转（违反 `core/01 §1.4` 移位量除外）**

- **来源**：`T-20261128-jrt-slot-family-tags`（B2b）第 0 步全仓原型扫雷（[`E0339-P20.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P20.jn) L20、[`E0339-P26.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P26.jn) L16；日志 [`T-20261128-jrt-slot-family-tags.md`](../log/tasks/T-20261128-jrt-slot-family-tags.md) §0.5.4 #1）
- **归属**：参考执行运行时（`compiler/runtime/jrt.ts` `binopForType`）
- **运行违例**：否（B2b 收紧 `coerce()` 禁止跨符号转换后在合法语料 `a << s`（`s: u32`）与 `a >> m`（`m: usize`）上暴露）
- **现象**：`binopForType` 对二元运算左右两操作数无差别调用 `this.coerce(..., typeName)`，把移位量（`u32`/`usize`）强转成左操作数位宽（`i64`），违背 `core/01 §1.4` 第 1 条“算术/位/比较（移位量除外）”
- **复现**：严格 `coerce()` 下执行 `E0339-P20.jn` 与 `E0339-P26.jn` 报 `整数 u32/usize 不能隐式进入 i64`
- **修法 / 关闭条件**：`binopForType` 在 `op === "<<" || op === ">>"` 且右操作数为已定宽整数时保持原样直传 `binop()` 校验移位范围，不再强转成左操作数宽度
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 在 B2b 第 0 步扫雷发现，满足实施 SOP §4.3 四项门槛，经 `ledger_seq.ts` 领号登记并纳入 B2b 连带修复）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags`：`jrt.ts` `binopForType` 移位右操作数已定宽整数免强转，`E0339-P20`/`P26` 与 E23 全量零误报）
  - → **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**

### D311

> **`jrt.ts` `call()` / `callForType()` 未循环解开多层 `Loc` 链（`[2]dyn Tq` 数组元素外层 `Loc` 指向内层 `dyn` 胖指针 `Loc`），致方法 `self` 拿到 `Loc`**

- **来源**：`T-20261128-jrt-slot-family-tags`（B2b）第 0 步全仓原型扫雷（E28 `r15s0/sib/sdyn/arr/*` 6 格；日志 [`T-20261128-jrt-slot-family-tags.md`](../log/tasks/T-20261128-jrt-slot-family-tags.md) §0.5.4 #2）
- **归属**：参考执行运行时（`compiler/runtime/jrt.ts` `call` / `callForType`）
- **运行违例**：否（B2b `decl()` 核对 `self` 标量族后在 `g: [2]dyn Tq` 调用 `g[1].q()` 时暴露 `loc 不能定型为 i64`）
- **现象**：数组元素里的栈 `dyn` 胖指针形成两层 `Loc`（外层指向数组元素，内层指向被擦除的具体值），`call()` 此前只解 `Box`/`Guard` 未循环解开内层 `Loc`，导致 `impl Tq for i64` 的 `self` 拿到外层 `Loc`
- **复现**：严格 `decl()` 下运行 E28 `soundness_matrix --matrix=type` 命中 `r15s0/sib/sdyn/arr/*` 6 格报 `loc 不能定型为 i64`
- **修法 / 关闭条件**：`call()` 与 `callForType()` 传 `self` 前循环解开多层 `Loc` 链至最内层位置再做 `Box`/`Guard` 脱壳
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 在 B2b 第 0 步扫雷发现，满足实施 SOP §4.3 四项门槛，经 `ledger_seq.ts` 领号登记并纳入 B2b 连带修复）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags`：`jrt.ts` `call()` / `callForType()` 循环解开多层 `Loc` 链，E28 3601 格异常 0）
  - → **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**

### D312

> **`gen.ts` `armTail` 调 `retValue(e)` 将外层函数返回类型 `fn.ret.type` 泄漏为内部 `if`/`match` 臂尾 `want`，掩盖容器臂 `TupleExpr`/`ArrayLitExpr` 自身类型（致 `H13/s3d` 未报溢出）**

- **来源**：`T-20261128-jrt-slot-family-tags`（B2b）第 0 步 `H13/s3d` 探针根因定位（[`s3d_tuple_300_into_u8.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3d_tuple_300_into_u8.jn)；日志 [`T-20261128-jrt-slot-family-tags.md`](../log/tasks/T-20261128-jrt-slot-family-tags.md) §0.5.4 #4）
- **归属**：后端代码生成（`compiler/src/backend/js/gen.ts` `armTail` / `retValue` / `ifExpr` / `matchExpr` / `TupleExpr`）
- **运行违例**：否（属代码生成漏定型，致 `--unchecked` 下 `s3d` 未触发 `INTEGER_OVERFLOW`）
- **现象**：`armTail(e)`（服务 `if`/`match`/块臂尾）调用 `retValue(e)`，而 `retValue(e)` 无条件把外层函数返回类型 `this.fn.ret.type`（`s3d` 中为 `bool`）作为 `want` 传入 `gv(e, rt0)`，掩盖了 `TupleExpr` 自身的 `(u8, u8)` 类型，导致 `(300, 2)` 未按 `u8` 定型
- **复现**：`s3d(false, (1, 2))` 在基线返回 `pass` 而非 `fault: INTEGER_OVERFLOW`
- **修法 / 关闭条件**：`retValue(e, want = null)` 仅在 `emitReturn` 传 `fn.ret.type`，`ifExpr`/`matchExpr` 向 `block`→`armTail` 透传壳合流类型 `armWant`，且 `TupleExpr`/`ArrayLitExpr` 仅接受同构容器 `want`、其余回退 `this.tyOf(e)`；撤回变异 M8 令 `H13/s3d` 转红
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 在 B2b 第 0 步精修定位，满足实施 SOP §4.3 四项门槛，经 `ledger_seq.ts` 领号登记并纳入 B2b 连带修复）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags`：`gen.ts` 修 `retValue`/`armTail`/`ifExpr`/`matchExpr`/`TupleExpr`，`H13/s3d` 精确锁定 `kind=fault, INTEGER_OVERFLOW`，撤回变异 M8 转红，E23 接受计数与 E41 差分零变化）
  - → **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**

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

### D314

> **`gen.ts` `fieldKeyFor` / `memberTy` 用 `resolveType` 未展开泛型元组别名（`type G<T> = (T, i64)`），致 `t.p0 = v` 写进键 `"p0"` 而非 `"0"`**

- **来源**：`T-20261128-jrt-slot-family-tags`（B2b）独立验收报告 [`2026-11-27_jrt_slot_family_tags_acceptance.md`](../tests/2026-11-27_jrt_slot_family_tags_acceptance.md) §4 & §6 N1（配对留出探针 [`pair/case.jn`](../tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/pair/case.jn) `galias` 在基线断言失败）
- **归属**：后端代码生成（`compiler/src/backend/js/gen.ts` `fieldKeyFor`/`memberTy`）+ 运行时兜底归一（`compiler/runtime/jrt.ts` `resolveRecKey`）
- **运行违例**：否（合法程序逻辑错写：写入落入 `"p0"`，读取读出原 `"0"`，致 `assert` 失败）
- **现象**：对泛型元组别名绑定 `var t: G<i64> = ...` 执行 `t.p0 = 5000000000` 时，`fieldKeyFor` 调用仅展无参别名的 `resolveType` 识别不出 `TypeTuple`，发射了 `rt.subLoc(t, "p0")` 而非 `"0"`
- **复现**：merge-base `b05bf27a` 基线运行 `node compiler/src/jenny.ts run docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/pair/case.jni`，`galias` 测试断言失败
- **修法 / 关闭条件**：`gen.ts` `fieldKeyFor`/`memberTy` 改用 `resolveTypeFull()` 展开泛型别名以在代码生成期发射规范键 `"0"`；`jrt.ts` `resolveRecKey` 复用全仓唯一解析函数 `core/ast.ts` `parseTupleFieldIndex`（拒前导零 `p00`/`p01`），消除第二份正则；固化 `pair/case.jni` 与 `resolveRecKey` 单测
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 按 B2b 独立验收 N1 要求经 `ledger_seq.ts` 领号登记）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-jrt-slot-family-tags` 返工：`gen.ts` `fieldKeyFor`/`memberTy` 改用 `resolveTypeFull()`，`jrt.ts` `resolveRecKey` 复用 `core/ast.ts` `parseTupleFieldIndex`；`pair/case.jni` 7/7 通过，`jrt_tests.ts` 锁定 `p0`/`p00`/`p01`）
  - → **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**

### D315

> **`return *p`（`p: heap T`）一般右值读出走了“返回整绑定”分支：TrivialCopy / SharedValue 误报 `E0211`，`own` 形参上的 UniqueMove 被放行致 `[UAF]`**

- **来源**：`T-20261128-s2-4-1-gc-gate-static` 独立验收报告 [`2026-11-28_s2_4_1_gc_gate_static_acceptance.md`](../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md) §6（留出探针 `check/H51_return_deref_heap_ok.jn`、`check/H52_return_deref_heap_unique.jn`、`run/R5_baseline_uaf.jn`）
- **归属**：`compiler/src/verify/ownership_checker.ts` 返回值检查（整绑定分支 `isWhole(path)` 与投影分支对 `deref` 的分流）
- **运行违例**：是（merge-base `324684f8` 上 `fn d(own p: heap U) -> U { return *p }` 经 `check` 放行，`jenny run` 报 `[UAF] 堆块已释放`）
- **现象**：基线把 `return *p` 当成返回整绑定 `p`：只读形参 `p: heap i64` / `p: heap String` 报“不能把借用的 p 当作拥有值返回”（误拒）；`own p: heap U` 当作移交 `p` 放行（误放）。core/02 §2.3.1 第 4 条：一般右值位置 `return *e` 中 `TrivialCopy` 按位复制、`SharedValue` retain、`UniqueMove` 对 `heap` 报 `E0211`
- **复现**：merge-base 基线 `node compiler/src/jenny.ts run docs/tests/2026-11-28_s2_4_1_gc_gate_static_probes/run/R5_baseline_uaf.jn --fn entry` → `violation [UAF]`；`check` 探针 `H51` 报 `E0211`、`H52` 零诊断
- **修法 / 关闭条件**：`orch/T-20261128-s2-4-1-gc-gate-static` 分支已为 `gc` 的 `return *g` 把 `deref` 从整绑定分支剔出、改走 `copyPlace`（同时修正 `heap`），实测 `H51` 零诊断、`H52` 报 `E0211`；但未在任务日志声明为连带修复，且撤回后只有 `gc` 语料 `E0208-P3` 变红，`heap` 半边无语料锁。关闭条件：补 `heap` 正反例语料锁死并在任务日志登记修法性质后经独立验收
- **状态轨迹**：
  - 开放（🔴 Major；2026-11-28 `claude-acceptance` 按 `S2.4-1` 独立验收经 `ledger_seq.ts` 领号登记，基线既有；本单分支已改对但未声明、未锁死，随本单返工补锁）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-s2-4-1-gc-gate-static` 返工 R1：按 SOP §4.3 补登为 `ownership_checker.ts` 返回值检查同触点根本连带修复，新增 `E0211-P17.jn`（`heap i64`/`heap String` 实跑断言返回值）与 `E0211-N94.jn`（`own p: heap U` 报 `E0211`）锁死；撤回 `deref` 分流两条均变红）
  - → **已验收（根本，报告 2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md）**

### D316

> **类型同一性 `typeSame` 的 `TypeRef` 分支只比构造器名：嵌套位置 `handle(own) T` / `handle T`、`borrow(mut) T` / `borrow T`、`arena(mut) T` / `arena T` 被视为同一类型**

- **来源**：`T-20261128-s2-4-1-gc-gate-static` 独立验收报告 [`2026-11-28_s2_4_1_gc_gate_static_acceptance.md`](../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md) §6（留出探针 `check/H53_typesame_handle_own.jn`）
- **归属**：`compiler/src/verify/decl_check/compat.ts` `typeSame`（`TypeRef` 分支）
- **运行违例**：未观察到（基线 `jrt` 上 `Vec<handle(own) N>` 当 `Vec<handle N>` 返回后执行通过）；属类型身份误放
- **现象**：merge-base `324684f8` 上 `fn a(own v: Vec<handle(own) Node>) -> Vec<handle Node> { return own v }` 与反向写法零诊断；元组内 `borrow(mut) Node` 进 `borrow Node` 位只因另一路径报 `E0345`。P-20 / `type_identity_tests.ts` 已定主柄 `handle(own) S` 与弱柄 `handle S` 是两个类型
- **修法 / 关闭条件**：`orch/T-20261128-s2-4-1-gc-gate-static` 分支在加 `gc` / `gc(weak)` 区分时顺带加了 `handle` 的 `own`、`borrow` / `arena` 的 `mut` 区分，实测 `H53` 报 `E0345`；未声明，撤回这两行后全量语料仍 2646/2646 全绿。关闭条件：补语料锁死并登记修法性质（或撤回、留后续单）后经独立验收
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `claude-acceptance` 按 `S2.4-1` 独立验收经 `ledger_seq.ts` 领号登记，基线既有；本单分支已改对但未声明、未锁死）
  - → **已修，待独立验收**（2026-11-28 `agy-code`，`T-20261128-s2-4-1-gc-gate-static` 返工 R2(a)：按 SOP §4.3 补登为 `compat.ts` `typeSame` 同触点根本连带修复，新增 `E0345-N411.jn`～`N415.jn` 逐格锁死 `Vec<handle(own) N>` ↔ `Vec<handle N>`、`Vec<arena(mut) N>` ↔ `Vec<arena N>` 与 `fn(borrow(mut) N)` → `fn(borrow N)`；撤回对应分支均变红）
  - → **已验收（根本，报告 2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md）**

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

### D320

> **用户泛型 `struct` 零参关联函数（`Boxy.new()`）：配对 `.jn` 抛 `TyCoverageError`，`jenny_test` 过检但 `jrt` 报 `缺检查器实例化注解`**

- **来源**：`T-20261128-ai-coding-skill-v1` 干净沙箱盲测 `B2`（[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6 第 1 项；2026-11-28 `agy-code` 于 `T-20261128-ai-std-orch-plans` 经 `ledger_seq.ts alloc` 领号登记，基线 `318dcbd3` 既有）
- **归属**：`compiler/src/verify/decl_check`（用户泛型类型关联函数按期望类型绑定并回写实例化注解）+ `compiler/src/backend/js/gen.ts`（与 [`D290`](#d290) 关联）
- **运行违例**：否（配对 `.jn` 内部崩溃失败关闭，`jenny_test` 返回 `unrunnable`）
- **现象**：为用户泛型结构体 `pub struct Boxy<T: NonView> { pub x: i64 }` 定义无 `self` 关联函数 `impl<T: NonView> Boxy<T> { pub fn new() -> Boxy<T> }` 后，按绑定期望类型调用 `val b: Boxy<i64> = Boxy.new()`（next/01 §10 第 9 项合法写法，表达式位不写类型实参）：① 在配对 `.jn` 函数体内调用时，`jenny check` 抛 `TyCoverageError`（`CallExpr` 缺类型，与非泛型 `D290` 同形）；② 在配对 `.jni` 的 `jenny_test` 段内调用时，`jenny check` 零诊断通过，但 `jenny run` 报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`（内建 `Vec.new()` 有特判通道，用户泛型关联函数未接通实例化注解与字典发射）
- **复现**：配对 `p1.jni`（声明 `pub struct Boxy<T: NonView> { pub x: i64 }` 与 `impl<T: NonView> Boxy<T> { pub fn new() -> Boxy<T> }`，`jenny_test` 写 `val b: Boxy<i64> = Boxy.new()`）与 `p1.jn`（实现 `new`）：运行 `node compiler/src/jenny.ts run p1.jni` 报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`；在 `p1.jn` 另加函数调 `val b: Boxy<i64> = Boxy.new()` 则 `jenny check p1.jn` 抛 `TyCoverageError`
- **修法 / 关闭条件**：与 [`D290`](#d290) 同单排查配对 `.jn` 及单模块下无 `self` 关联函数调用定型与实例化注解落盘，打通 `gen.ts` 对用户泛型关联函数的类型实参字典传递；补单文件与配对 `.jni + .jn` 正例（`check` 零诊断且 `jrt` 跑通）
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 经 `ledger_seq.ts alloc` 领号登记，排入 Phase 1.0 标准库建设前置清障单）
  - → 已排单（2026-11-29 `claude-acceptance` 起草 [`T-20261129-std-prep-assoc-fn`](../handoff/T-20261129-std-prep-assoc-fn.md)，批次 `B-20261129-std-prep-assoc-fn`，与 `D290` 同单；起草复测 `9aed548e`：配对 `.jn` `TyCoverageError`、配对 `.jni` `jenny_test` `unrunnable` 仍在，单文件 `.jn` 同写法 pass）
  - → **已修复，待独立验收**（2026-11-29 `agy-code`，`T-20261129-std-prep-assoc-fn` 提交 `5044797a`，与 [`D290`](#d290) 同根根本解决：`decl_index.ts:buildIndex` 收敛配对 `.jni`/`.jn` 重复 `ImplEntity` 提供者后，配对 `.jn` 与 `gen.ts:472` 就地定型 `jenny_test` 均不再误落入多候选冲突，`call_sig.ts:sigOf` 正常回写 `e.ty` 与 `e.inst.call`，`gen.ts` 零特判直发字典；新增 `E0345-P108`～`P116`/`N424`/`N425`、`E0518-P2` 及 `exec_tests` #124 断言区分 `sizeof<i32>()==4` / `sizeof<i64>()==8` 全通）
  - → **返工补锁，待独立验收**（2026-11-29 `agy-code`，`T-20261129-std-prep-assoc-fn` 返工提交 `3d3ebc1c`：同步 `D290` 补齐 `E0339-P51` U1 `@operator("+")` 锁死语料与 `exec_tests` #124 运行断言并移除无可观测差异的 FC-7 `viaDefault` 跳过分支，提交态 `regress` 42/42、`--catalog` 309/309 通过）
  - → **已验收（根本，报告 2026-11-28_std_prep_assoc_fn_acceptance_rework.md）**

### D321

> **`arena str` 借出的 `str`（`s.get()?`）或 `@safe *s` 与字符串字面量做 `==` 过 `check`，`jrt` 误报 `illtyped: 跨族比较 guard == str`**

- **来源**：`T-20261128-ai-coding-skill-v1` 干净沙箱盲测前置探针（[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6 第 2 项；2026-11-28 `agy-code` 于 `T-20261128-ai-std-orch-plans` 经 `ledger_seq.ts alloc` 领号登记，基线 `318dcbd3` 既有）
- **归属**：`compiler/runtime/jrt.ts`（`eq` / 槽位族标签对持 `KR` 读者计数的 `ArenaStr` 派生 `str` 守卫值解包）
- **运行违例**：否（静态语义合法、`check` 零诊断通过，属参考执行侧过严误报 `illtyped`；但若被 `fuzz.ts` 生成命中会在 E23 / E24 计入 `typeDefects`）
- **现象**：`val a: BumpArena = BumpArena.new(256); val s: arena str = a.alloc_str("item"); val g: str = s.get()?; return g == "item"`（以及 `@safe` 下 `*s == "item"`）静态 `jenny check` 零诊断通过，但 `jenny run` 报 `illtyped: jrt：跨族比较 guard == str`（`B2a` / `B2b` 收紧 `jrt` 跨族比较后，未将 `arena str` 读出的带 `KR` 守卫包装 `str` 视图在判等/比较入口归入 `str` 值族解包）
- **复现**：单文件 `p2.jn` 写 `pub fn check_arena_str() -> bool ! ArenaError { val a: BumpArena = BumpArena.new(256); val s: arena str = a.alloc_str("item"); val g: str = s.get()?; return g == "item" }`，执行 `node compiler/src/jenny.ts run p2.jn --fn check_arena_str`
- **修法 / 关闭条件**：在 `jrt.ts` 比较与字符串视图读取入口统一解包 `arena str` 派生的读守卫包装（确保判等期间守卫存活校验照常生效且作用域退出正常释放 `KR`）；补 `s.get()? == "..."`、`!=`、`<` 及 `@safe *s == "..."` 的 `jrt` 执行正例
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 经 `ledger_seq.ts alloc` 领号登记，排入 Phase 1.0 标准库建设前置清障单）
  - → 已排单（2026-11-29 `claude-acceptance` 起草 Phase 1.0 `std` 清障单 [`T-20261129-std-prep-jrt-fixes`](../handoff/T-20261129-std-prep-jrt-fixes.md)，批次 `B-20261129-std-prep-jrt-fixes`；起草复测 `9aed548e` 现象仍在）
  - → 已修复，待独立验收（2026-11-29 `agy-code`，[`T-20261129-std-prep-jrt-fixes`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)，提交 `6132f759`，根本：在 `jrt.ts` 新增唯一私有解包入口 `unwrapArenaGuard`，`deref`/`eq`/`ltVal`/`truth`/`cast`/`valClone`/`binopForType`/`unopForType`/`builtin(isArenaPtr.eq)` 共用；保留 `!v.res.live` 与 `arenaChunk.freed` UAF 校验、`KR` 持有与作用域退出释放及 B2a/B2b 跨族防线；新增 `jrt_tests.ts` #108 与 `exec_tests.ts` #124）
  - → 返工补锁测试，待独立验收（2026-11-29 `agy-code`，提交 `44d9f4b6`：新增 `jrt_tests.ts` #109 在 arena 保持存活、仅释放守卫场景下独立锁死 `unwrapArenaGuard` `!v.res.live` 防线——视图守卫与单对象守卫各一条，断言 `Violation("UAF")` 且消息含“读/写守卫”，撤回 `!v.res.live` 变异 M6 两路均变红）
  - → **已验收（根本，报告 2026-11-28_std_prep_jrt_fixes_acceptance_rework.md）**

### D322

> **`Vec<arena T>` 调用 `Vec.new()` 静态过检，`jrt` 报 `unrunnable: 泛型构造注解实参无法发射字典`**

- **来源**：`T-20261128-ai-coding-skill-v1` 干净沙箱盲测 `B4`（[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6 第 3 项；2026-11-28 `agy-code` 于 `T-20261128-ai-std-orch-plans` 经 `ledger_seq.ts alloc` 领号登记，基线 `318dcbd3` 既有）
- **归属**：`compiler/src/backend/js/gen.ts`（泛型构造实例化类型实参为 `arena T` / `arena(mut) T` / `arena str` / `arena []T` 时的运行时字典发射）
- **运行违例**：否（返回 `unrunnable`）
- **现象**：`arena Node`（`Node` 满足 `Boxable + ArenaStorable`）静态满足 `NonView`，因此 `var v: Vec<arena Node> = Vec.new()` 经 `jenny check` 零诊断通过；但执行 `jenny run` 时报 `unrunnable: 泛型构造注解实参无法发射字典`
- **复现**：`pub struct Node { pub x: i64 }; pub fn f() -> isize { val a: BumpArena = BumpArena.new(256); var v: Vec<arena Node> = Vec.new(); val n: arena Node = new arena(a) Node { x: 42 }; v.push(n); return v.len() }`，执行 `node compiler/src/jenny.ts run p3.jn --fn f`
- **修法 / 关闭条件**：补齐 `gen.ts` 字典发射器对 `arena` 引用族类型实参（`arena T`、`arena(mut) T`、`arena str`、`arena []T`）的描述生成，覆盖 `Vec<arena T>` / `SlotBuf<arena T>` 正例并在 `jrt` 实跑通过
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 经 `ledger_seq.ts alloc` 领号登记，排入 Phase 1.0 标准库建设前置清障单）
  - → 已排单（2026-11-29 `claude-acceptance` 起草 [`T-20261129-std-prep-jrt-fixes`](../handoff/T-20261129-std-prep-jrt-fixes.md)，批次 `B-20261129-std-prep-jrt-fixes`；起草复测 `9aed548e` 现象仍在）
  - → 已修复，待独立验收（2026-11-29 `agy-code`，[`T-20261129-std-prep-jrt-fixes`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)，提交 `6132f759`，根本：`gen.ts` `dictCode` `TypeRef` 分支放行 `r.ctor === "arena"`，对齐 `jrt.ts` `valueStorage`/`nameStorage`/`layoutOfName`/`typeId` 兜底与 `sema/type_id.ts` 唯一真值；新增 `jrt_tests.ts` #109、`exec_tests.ts` `tsDictKeyOf` 5 形态同构断言与 #125）
  - → **已验收（根本，报告 2026-11-28_std_prep_jrt_fixes_acceptance_rework.md）**

### D323

> **`jenny_test` 单行断言 `expr => err(Variant)` 作用于 Tier-2 错误并集 `T ! (E1 | E2)` 时 `jrt` 误判断言不成立**

- **来源**：`T-20261128-ai-coding-skill-v1` 干净沙箱盲测 `R3`（[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6 第 4 项；2026-11-28 `agy-code` 于 `T-20261128-ai-std-orch-plans` 经 `ledger_seq.ts alloc` 领号登记，基线 `318dcbd3` 既有）
- **归属**：`compiler/src/backend/js/run.ts` / `compiler/runtime/jrt.ts`（蓝图测试单行 `=>` 断言对并集错误值与具体错误变体构造值的判等逻辑）
- **运行违例**：否（测试断言误判 `fail`）
- **现象**：函数签名为 `pub fn fail_arena() -> i64 ! (MyErr | ArenaError)` 且函数体内 `raise ArenaError.Invalid` 时，在 `test` 块中写 `assert(fail_arena() is err(ArenaError.Invalid))` 运行通过，但在配对 `.jni` 的 `jenny_test` 段写单行断言 `fail_arena() => err(ArenaError.Invalid)` 时，`jenny run` 报 `fail: 蓝图断言不成立`（单错误类型 `i64 ! ArenaError` 下同名断言通过）
- **复现**：配对 `p4.jni`（`jenny_decl` 声明 `pub error MyErr { Bad }` 与 `pub fn fail_arena() -> i64 ! (MyErr | ArenaError)`；`jenny_test` 写 `fail_arena() => err(ArenaError.Invalid)`）与 `p4.jn`（实现 `raise ArenaError.Invalid`），执行 `node compiler/src/jenny.ts run p4.jni`
- **修法 / 关闭条件**：对齐 `=>` 单行测试断言的 `err(...)` 比较逻辑与 Tier-2 / Tier-3 错误并集运行时表示（与 `is err(...)` 模式匹配语义保持一致）；补 Tier-1 / Tier-2 / Tier-3 下 `=> ok(...)` 与 `=> err(...)` 回归用例
- **状态轨迹**：
  - 开放（🟡 Minor；2026-11-28 `agy-code` 经 `ledger_seq.ts alloc` 领号登记，排入 Phase 1.0 标准库建设前置清障单）
  - → 现象更正（2026-11-29 `claude-acceptance` 起草复测，`develop` @ `9aed548e`）：与是否错误并集无关——单错误类型 `i64 ! ArenaError` 下 `fail_arena() => err(ArenaError.Invalid)` 同样报 `fail: 蓝图断言不成立`；只写类型 `=> err(ArenaError)` 在单错误类型与并集下都 pass。根因是 `backend/js/gen.ts` `emitAssert`（约 2088～2091 行）只比错误值类型名（`J.errType(...) === nomName(errorType)`），`err(E.Variant)` 拿 `"E.Variant"` 比类型名恒不成立。另：`err(...)` 中不存在的变体或函数不会抛的类型，`check` 均零诊断（规范未定诊断码，交由修复单另登规范缺口）
  - → 已排单（2026-11-29 `claude-acceptance` 起草 [`T-20261129-std-prep-jrt-fixes`](../handoff/T-20261129-std-prep-jrt-fixes.md)，批次 `B-20261129-std-prep-jrt-fixes`：按 surface/02 §2 `=> err(E.Variant)` 与 `is err(E.Variant)` 同口径修复）
  - → 已修复，待独立验收（2026-11-29 `agy-code`，[`T-20261129-std-prep-jrt-fixes`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)，提交 `6132f759`，根本：`gen.ts` `emitAssert` 经 `variantPathOf` 拆分，对 `=> err(E.Variant)` 构造 `PatternErr(PatternVariant)` 直接复用 `pat()` + `rt.match()`（一并根治用户错误变体假阳性与内建错误变体假阴性），对 `=> err(E)` 保留最外层类型判定并经 `resolveOwnerName` 展开别名，多余路径段失败关闭（FC-8），连带将 `gp` 改 `gplace` 并将 `unwindTo`/`stackRestore` 移至 `TestFail` 之前消除拥有错误载荷 `LEAK`；`err(...)` 操作数静态校验缺口已登记 [`G-47`](./spec_gap_ledger.md)；新增 `exec_tests.ts` #126）
  - → 返工补锁测试，待独立验收（2026-11-29 `agy-code`，提交 `44d9f4b6`：`exec_tests.ts` #126 跨模块段在 `checkFile(mainJni)` 之外补齐 `checkFile(mainJn)` 与 `checkFile(subJn)` 零诊断前置校验，覆盖 `.jn` 实现体）
  - → **已验收（根本，报告 2026-11-28_std_prep_jrt_fixes_acceptance_rework.md）**

### D324

> **以 `.jni` 为入口的 `jenny check` / `jenny run` 不检查配对 `.jn` 的函数体，`.jn` 里的所有权 / 类型错误直通 `jrt`**

- **来源**：`T-20261129-std-prep-jrt-fixes` 独立验收留出探针（2026-11-29，`claude-acceptance`，报告 [`2026-11-28_std_prep_jrt_fixes_acceptance.md`](../tests/2026-11-28_std_prep_jrt_fixes_acceptance.md)，探针 `H07`：[`docs/tests/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry/`](../tests/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry/)；merge-base `395aa38a` 基线副本实测同样存在，与 `D321`～`D323` 根因独立）
- **归属**：编译器（`compiler/src/check_file.ts` `frontendRun`：`D271` 只补了 `.jn` 入口检查配对 `.jni` 测试区，`.jni` 入口没有对称地检查配对 `.jn` 的实现段）
- **运行违例**：是（内存 / 类型层：检查放行后 `jrt` 报 `violation` / `unrunnable`；`run` 说明里“先跑 check，有错误即拒绝执行”的承诺在 `.jni` 入口失效）
- **现象**：`mv.jni` 声明 `pub fn f() -> i64` 并写 `f() => 1`，配对 `mv.jn` 的 `f` 里对同一 `String` 连续两次 `own s`。`jenny check mv.jn` 报 `E0201_USE_AFTER_OWN`，但 `jenny check mv.jni` 零诊断通过，`jenny run mv.jni` 照样执行并报 `violation [READ_MOVED]`。`.jn` 里引用未声明名字（如 `HashMap`）时同样：`check mv.jn` 报 `E0347`，`check *.jni` 零诊断，`run *.jni` 报 `unrunnable`
- **复现**：本条来源栏探针目录，分别跑 `check mv.jn`、`check mv.jni`、`run mv.jni`（待验 `3b80b5bd` 与基线 `395aa38a` 结论相同）
- **修法 / 关闭条件**：以 `.jni` 为入口时，在 `check` / `run` 共用的唯一入口对配对 `.jn` 做与 `check x.jn` 同口径的检查，两个入口对同一程序结论一致；补 CLI 入口反例（`.jn` 侧所有权错误、未声明名字）。另请复核依赖 `checkFile(<x>.jni)` 做“零诊断前置校验”的既有测试夹具（如 `exec_tests.ts` `D323` 跨模块段只检了 `main.jni`），它们实际没覆盖 `.jn` 实现体
- **状态轨迹**：
  - 开放（🔴 Major，基线既有，与 `D321`～`D323` 根因独立，`T-20261129-std-prep-jrt-fixes` 不修，待排期）
  - → 已排单（2026-11-29 `claude-code` 起草 [`T-20261129-d324-check-scope`](../handoff/T-20261129-d324-check-scope.md)，批次 `B-20261129-d324-check-scope`；起草复测 `develop` @ `89b14a10` 现象仍在，并补充发现同类漏洞：**被导入模块的函数体在 `.jn` / `.jni` 两种入口下都不检查**，`run` 却会装载执行（包内 `main.jn` 导入的 `sub.jn` 里 `own` 两次，`check main.jn` / `check main.jni` 均零诊断，`run main.jni` 报 `READ_MOVED @sub.jn`）。用户同日定修复范围 B：`check x.jni` 检查配对 `x.jn`；`run` 执行前检查全部装载文件（入口、配对、导入闭包各模块及其配对）；`check` 不递归检查导入模块）
  - → **已修复，待独立验收**（2026-11-30，`T-20261129-d324-check-scope`，提交 `1987d235`，根本解决：`check_file.ts:frontendRun` 抽取 `checkPairedSide` + `recordSemaDiag` 合并 `D271`/`D324` 双侧配对检查，统一 `E0501`/`E0104`/`T4-M4` 去重并支持 `pkgAnchor` 锚点包视图；`jenny.ts:cmdRun` 抽取 `collectRunFiles` 使前置 `frontendRunAll` 与 VM 装载共用唯一文件清单；同步更新 `gc_policy_tests.ts` `GC-P9`/`GC-P10` 与 `pkg_identity_tests.ts` `FC-8`，`exec_tests.ts` 新增 #128～#129 CLI 回归；提交态 `regress` 42/42、`--catalog` 309/309、fuzz 种子 `576531000` 健全性缺陷 0/0）
  - → **已验收（根本，报告 2026-11-30_d324_check_scope_acceptance.md）**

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

### D327

> **`decl_check` 对一元解引用 `*<非引用标量>`（如 `1 +* 2`）未报类型错误且未写 `ty`，触发 `assertTyCoverage` `TyCoverageError` 崩溃**

- **来源**：`T-20261129-d324-check-scope` 第 0 步全仓配对单元扫描（2026-11-30，`agy-code`，基线 `a01b794e`；扫到 `docs/tests/2026-11-19_checker_paired_minors_acceptance_probes/q05_both_parse_err/case.jn:3:31`，单文件独立复现）
- **归属**：编译器类型检查（`compiler/src/verify/decl_check/` `UnaryExpr *` 定型与 `derefOf` 非引用错误上报）
- **运行违例**：否（触发 `assertTyCoverage` 内部异常崩溃，不放行）
- **现象**：源码 `fn f() -> i64 { return 1 +* 2 }` 被解析为 `1 + (*2)`（无解析错误），`decl_check` 处理 `UnaryExpr("*")` 作用于非引用类型 `i64` 时既未报诊断也未给该表达式写入 `ty`，在 `sema/check.ts:199` 触发未捕获 `TyCoverageError`
- **复现**：`fn f() -> i64 { return 1 +* 2 }` 运行 `node compiler/src/jenny.ts check <file>`
- **修法 / 关闭条件**：在 `decl_check` 的一元 `*` 解引用检查处对非引用/不可解引用操作数稳定发射类型诊断（如 `E0345` / 既有解引用诊断）并填 `OPAQUE` 哨兵，消除 `TyCoverageError`；补反例语料
- **状态轨迹**：
  - 开放（🟡 Minor，基线既有，与 `D324` 根因独立，`T-20261129-d324-check-scope` 不修，待排期）
  - → 已修，待独立验收（2026-12-06 `agy-code`，`T-20261205-slice-c-2-literals-shells`：`check.ts` `UnaryExpr("*")` 落实设计卡 `FC-9`，移除 `literalOnly` 静默早退，任意非引用标量经 `derefOf` 稳定报 `E0345` 并落哨兵，零 `TyCoverageError`；补单分支语料 `E0345-N431.jn`；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md）**（2026-12-06 `claude-acceptance`，`T-20261205-slice-c-2-literals-shells` 第 3 轮复核；用户决策 Q2 选 A 收尾）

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

### D329

> **`jrt` 的 `Result` 值存储类恒判 `trivial`、`copy()` 按引用共享包装对象，被接受程序在 `Result` 复制 / `own` 移交后误报内存违例**

- **来源**：`T-20261201-s2-6-2b-jrt-audit` 独立验收（[`2026-12-01_s2_6_2b_jrt_audit_acceptance.md`](../tests/2026-12-01_s2_6_2b_jrt_audit_acceptance.md) §3，探针目录 `2026-12-01_s2_6_2b_jrt_audit_probes/` 的 `p09` / `p11` / `p13`）
- **归属**：`compiler/runtime/jrt.ts`：`storage()` 对 `k === "res"` 一律返回 `"trivial"`；`copy()` 无 `res` 分支，走 `default` 原样返回同一对象
- **运行违例**：是（参考执行误报：检查器零诊断接受的程序被 `jrt` 判为内存违例，进差分即成假健全性缺陷）
- **现象**：`val r: P ! Er = mk(3)` 后在内层作用域 `val q: P ! Er = r`，内层退出析构 `q` 会改写与 `r` 共享的包装（及其中 `struct` 的 `mv` 移出标记），外层再读 `r is ok(p2)` 报 `READ_MOVED`（`p09`）；载荷为 `gc Node` 时内层析构把共享的 `gc` 引用释放到 0，外层读报 `UAF`（`p11`）；载荷为 `heap Node` 时 `val q = own r` 因 `storage` 判 `trivial` 而按复制处理、源槽不置 `Moved`，两处出口各析构一次报 `DOUBLE_DROP`（`p13`）
- **复现**：merge-base `29e9a665` 导出副本 `node compiler/src/jenny.ts run <探针> --fn main`：`p09` → `violation [READ_MOVED] 字段 P.x 已移出`；`p11` → `violation [UAF] 托管对象 Node#1 … 已析构（DEAD）`；`p13` → `violation [DOUBLE_DROP] 堆块 Node … 被重复释放`
- **与 `S2.6-2b` 的关系**：本缺陷是基线既有；`S2.6-2b` 按设计卡 §4.2 A 机制 4 在 `dropValue` 的 `res` / `enum` 分支新增移出标记后，共享包装被改写的后果扩大到 `int` / `enum` 载荷（`p02` / `p04` / `p07` / `p08` / `p10` 由基线 `pass` 变为 `READ_MOVED`），`p13` 则被意外掩盖为 `pass`
- **修法 / 关闭条件**：`copy()` 对 `res` 产出新包装并复制载荷；`storage()` 对 `res` 按载荷判定（已移出时 `trivial`）。验收线在 `/tmp` 副本原型实测：两处共约 4 行，`p02`～`p13` 全部 `pass`，`jrt_tests` 119、`exec_tests` 129、`ownership_tests` 15、`view_tests` 17 全过（未跑全量回归与 `fuzz`）
- **状态轨迹**：
  - 开放（🔴 Major，基线既有；与 `S2.6-2b` 机制 4 叠加后放大，是否并入该单返工待用户裁定）
  - 2026-12-01 决策 Q1 拍板选 A：并入 `T-20261201-s2-6-2b-jrt-audit` 返工一并根治
  - 待独立验收（2026-12-01，`T-20261201-s2-6-2b-jrt-audit` 返工提交 `a8ff6574`，**根本解决**：`jrt.ts` `copy()` 新增 `res` 分支产出独立包装并复制载荷、`storage()` 对 `res` 按载荷判定（已移出时 `trivial`）；`jrt_tests.ts` 补齐 `p02`/`p04`/`p07`/`p08`/`p09`/`p10`/`p11`/`p13` 回归与 `storage`/`copy` API 断言，17/17 留出探针全 `pass`，`regress` 44/44 全绿；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md）**

### D330

> **`run.ts` 自动驱动构造形参样本时，在建容器里的 `gc` 对象没登记进 `rt` 的任何登记处，守恒校验 / 审计开启时报 `GC_AUDIT_TRUTH_INCONSISTENT [漏记]`**

- **来源**：`T-20261201-s2-6-2b-jrt-audit` 返工轮实施方先报（任务日志“需留意事项（告知）”第 5 条，种子 `217861002` 与 `E23` 在 `JENNY_JRT_TRUTH_CHECK_ONLY=1` 下命中）；独立验收复现（[`2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md`](../tests/2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md) §4，探针 `2026-12-01_s2_6_2b_jrt_audit_probes/r01_driver_vec_gc.jn`）
- **归属**：`compiler/src/backend/js/run.ts` `sampleValue`（`Vec` / `struct` / `enum` / 数组 / 切片 / 元组样本）与 `driveEx`（多个 `own` 实参）
- **运行违例**：否（默认 `gcAuditMode = "off"` 且不开测试开关时零影响；只在守恒校验入口或审计开启时出假失配）
- **现象**：`fn f(xs: Vec<gc Node>) -> i64 { return xs.len() }` 用 `jenny run --fn f` 自动驱动，默认模式与 merge-base 基线都 `pass`；`JENNY_JRT_TRUTH_CHECK_ONLY=1` 时报 `GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#1（分配于 <自动驱动>）rc=1 != TrueTotalInDeg=0 [漏记]`。原因是样本 `Vec` 在装配期间只存在于 JS 局部变量，第二次 `rt.gcAlloc` 的安全点看不到第一个元素的持有者
- **修法 / 关闭条件**：`S2.6-3` 改造 `run.ts` 时把驱动构参中的在建容器与多实参登记到驱动作用域 / 临时槽（或 `inFlightOwners`），不在 `jrt.ts` 侧按 `<自动驱动>` 站点特判绕过；关闭条件为 `JENNY_JRT_TRUTH_CHECK_ONLY=1` 下 `E23` 与新种子 `fuzz` 0 失配，`r01_driver_vec_gc` 通过
- **状态轨迹**：
  - 开放（🟡 Minor，`S2.6-2b` 引入守恒校验后暴露的驱动侧缺口；`run.ts` 属 `S2.6-2b` 禁改范围，归 `S2.6-3` 在翻转 `gcAuditMode` 默认值前处理）
  - 待独立验收（2026-12-01，`T-20261201-s2-6-3-gen-integration` 提交 `b8b6f1e1`，**根本解决**：`run.ts` `sampleValue` / `sampleGcLike` / `sampleHandleLike` / `driveEx` 对在建容器（`Vec` / `struct` / `enum` / 数组 / 切片 / 元组）、`gc`/`handle` 载荷与多 `own` 实参全程经 `driverHoldTmp`（`rt.tmp` + `rt.gcCompLink`）与 `driverTypeIdx` 登记，并在 `driveEx` 构造完成后原子 `driverTakeTmp` 移交、返回值与借出实参同步挂根；`E20` #131 落 `r01_driver_vec_gc` 及 `struct` / `enum` / 元组 / 多 `own` 实参 5 格 `stress` 回归且通过 S8 撤回变异；`ref_exec`（默认与 `stress`）与新种子 `fuzz` `696003000`（默认与 `stress`）均 0 审计缺陷；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md）**（`T-20261201-s2-6-3-gen-integration` 返工 2 轮后独立验收通过；`run.ts` 驱动构参经 `driverHoldTmp` / `driverTakeTmp` 全程登记，探针 `d01_driver_shapes`（struct / enum / 元组 / 数组 / `gc?` / 嵌套 `Vec` / 多 `own` 实参）stress 全 pass，撤回登记（MD）精准报 `GC_AUDIT_MISSED_ROOT`）

### D331

> **泛型 `struct` 字面量里字段初值写 `Vec.new()` 时，`check` 抛 `TyCoverageError` 内部崩溃**

- **来源**：`T-20261201-s2-6-3-gen-integration` 返工复核留出探针（[`2026-12-01_s2_6_3_gen_integration_acceptance_rework.md`](../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework.md)，探针 `2026-12-01_s2_6_3_gen_integration_probes/rework/k01_generic_struct_vecnew.jn`）；merge-base 基线副本实测同样崩溃
- **归属**：`verify/decl_check`（泛型 `struct` 字面量按注解代入字段期望类型后，`Vec.new()` 没有写 `ty`）
- **运行违例**：否（检查器内部崩溃，`jenny check` / `checkerVerdict` 抛 `TyCoverageError`，程序无法过检）
- **现象**：`struct Bag<T: NonView> { items: Vec<T>, n: i64 }`，`var b: Bag<i64> = Bag { items: Vec.new(), n: 1 }` → `TyCoverageError: 内部错误：覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（ConstructExpr@…:3:21）`。非泛型 `struct` 字段写 `Vec.new()` 正常；泛型 `struct` 字段不含 `Vec.new()`（`Bag<T> { items: T }`）正常
- **修法 / 关闭条件**：泛型 `struct` 字面量字段按代入后的期望类型给 `Vec.new()` 定型（与 `D282` `new heap Vec.new()` 的期望类型传递一起排查是否同根）；关闭条件为 `k01` 零诊断通过并能运行
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-01 `S2.6-3` 返工复核发现，基线既有、与本单根因独立，不计入本单 `soundness_defects`）
  - → **已修，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst`：落实设计卡 `FC-11`，`check.ts` `ConstructExpr` 单趟求解泛型实参（过滤 `<opaque>`）、提交 `e.inst.ctor` 并在 `e.ty` 缺失或含 `<opaque>` 时同步提交实例化 `e.ty`，并将实参下推给字段；`k01_generic_struct_vecnew.jn`、`b05_generic_struct_vec.jn` 与新增正例语料 `E0345-P123.jn` 零诊断过检且 `jrt` 实跑通过；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md）**

### D332

> **`gcRelease` 归零级联析构遇二次可恢复故障后仍排空剩余 `destroyQueue`，与 `core/04 §7.6` / `B3` `K7-D4` 及 `gcCollectCycles`“二次故障立即升格中止”不一致**

- **来源**：`T-20261201-s2-7-1-fallback-trace` 第 0 步核对补充（`claude-acceptance` 答复 #1；由 `node tools/ledger_seq.ts alloc D` 领号登记）
- **归属**：`compiler/runtime/gc_rt.ts` `gcRelease`（`:588-600`）与 `next/03 §4.2`
- **运行违例**：否（两条路径最终都抛出 `FAULT_DURING_TEARDOWN`，仅在二次故障后是否继续执行剩余对象析构上行为不同）
- **现象**：`S2.4-3` 实现的 `gcRelease` 在 `destroyQueue` 期间遇二次可恢复故障时，记录 `escalatedTeardownFault = Fault("FAULT_DURING_TEARDOWN")` 后仍把剩余 `destroyQueue` 全部排空（`jrt_tests.ts:3524` 断言 `leaf` 被置 `DEAD`）；而 `core/04 §7.6` C-45、`next/02 §11.3 #4/#6`、`B3` `GcTeardownK7.tla`（`K7-D4`）及 `S2.7-1` 的 `gcCollectCycles` 要求二次可恢复故障**立即升格中止**、不提交当前未完成对象、不继续跑剩余析构
- **复现**：对照 `compiler/tests/runtime/jrt_tests.ts:3502-3527`（`gcRelease` 二次故障仍排空 `leaf`）与 `gcCollectCycles` 二次故障即停用例
- **修法 / 关闭条件**：经用户裁定 `gcRelease` 归零级联二次故障是否统一改为“立即中止”（同步更新 `jrt_tests.ts:3524` 与 `next/03 §4.2` 第 3 条措辞），或明文保留 `destroyQueue` 排空差异
- **状态轨迹**：
  - 待裁定（🟡 Minor，2026-12-01 `S2.7-1` 登记；规范与编译器偏差待用户裁定，本单不动 `gcRelease` 既有行为）
  - → **已裁定（用户 2026-12-02）**：统一为“二次故障立即升格中止”，不保留继续排空的差异；同批改 `gcRelease`、`jrt_tests.ts` 第 4 组与 `next/03 §4.2` 末段第 3 步措辞，排入 [`T-20261202-d332-release-abort`](../handoff/T-20261202-d332-release-abort.md)（批次 `B-20261202-d332-release-abort`）
  - → **已修复（根本，本单 `T-20261202-d332-release-abort`，待独立验收）**：单一判定入口 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 与统一致命落盘 `commitTeardownFatal` 收敛至 `gc_rt.ts`；`gcRelease` 与 `dropValue("rec")` 合并清除旧排空分支，遇二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN`（带原故障名）并中止（`cur` 不入 `pendingFree`、剩余队列留 `destroyQueue`、同步写 `Fatal` 终态且仅首次转入发 1 条 `diag_event`、`finally` 必复位 `destroying` 与 `prevInFinalizer` 并恢复外层拆除态），自身致命故障照报原名即停；同批澄清 `next/03 §4.2` 末段第 3～4 步与说明句；改写 `jrt_tests.ts` 第 4 组并新增 `E18` #134/#135（含 `MR4` V3a/V3b、`prevInFinalizer` V5 与三路径 `diag_event` 去重）及 `E20` #155 端到端双审计档用例
  - → **返工补锁（根本，待独立验收，2026-12-02 `T-20261202-d332-release-abort` 返工轮 R1）**：实现零改动；针对验收报告 `2026-12-02_d332_release_abort_acceptance.md` 指出的 `gcRelease` 本层二次故障分支漏测与 `E20` #155 非内联构造缺口，新增 `E18` #136（带 `drop` 钩子 `gc` 枚举载荷直达 `gcRelease` 本层分支，导出副本实测撤回变异 M1/M7 双红）并将 `E20` #155 改为内联 `new gc`（子对象 `rc=1` 经 `destroyQueue`）同时补入带钩子 `gc` 枚举载荷端到端锁（merge-base 基线对照明确失败）
  - → **已验收（根本，报告 2026-12-02_d332_release_abort_acceptance_rework.md）**

### D333

> **首次可恢复故障抛出后，外层 `rt.exit` 栈展开期间局部析构钩子再次发生可恢复故障尚未在域级升格为 `FAULT_DURING_TEARDOWN`**

- **来源**：`T-20261201-s2-7-1-fallback-trace` 第 0 步核对补充（`claude-acceptance` 答复 #1；由 `node tools/ledger_seq.ts alloc D` 领号登记）
- **归属**：`compiler/runtime/jrt.ts` `exit` / `tend` 与 `compiler/runtime/gc_rt.ts` 域级故障拆除态（`teardownFaulting`）
- **运行违例**：否（通用故障拆除覆盖面缺口：`next/02 §11.3` 第 1 条 / `core/04 §7.6`）
- **现象**：当普通代码、归零级联析构（`gcRelease`）或运行中途后备追踪（`gcCollectCycles`）抛出首次可恢复故障后，调用栈按 `try/finally` 经 `rt.exit` / `rt.tend` 展开局部析构；当前 `gcRelease` / `gcCollectCycles` 在返回前均复位局部 `teardownFaulting`，且 `rt.exit` / `rt.tend` 自身不维护单元级故障拆除标志，导致栈展开期间若某个外层局部变量的 `drop` 钩子再抛可恢复故障，会直接覆盖原故障而非升格为致命级 `FAULT_DURING_TEARDOWN`
- **复现**：任意函数先持有一个析构时抛 `Fault` 的局部 `a`，在后继语句（或 `gcCollectCycles` 钩子）中抛首次可恢复故障，观察 `runOneInner` 捕获的故障码不是 `FAULT_DURING_TEARDOWN`
- **修法 / 关闭条件**：在运行时维护单元级故障拆除态（覆盖 `rt.exit` / `rt.tend` 栈展开与域结束 2～7 步）；点名交 `S2.7-2` 第 0 步第 2 条评估是否同批或另单收口
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-01 `S2.7-1` 登记；点名交 `S2.7-2` 第 0 步第 2 条评估）
  - 已修（根本，待独立验收，2026-12-02 `T-20261201-s2-7-2-domain-end` / `S2.7-2`，用户决策 Q1 选 A：`jrt.ts` `exit`/`tend`/`unwindForFaultTeardown` 在 `teardownFaulting` 态遇二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN`、`run.ts` `runOneInner` 异常出口按异常种类分流第 1 步退栈 + 第 2.1～7 步故障拆除，不触动 `jrt_tests.ts:6571` 基线；锁于 `jrt_tests.ts` #133 与 `exec_tests.ts` `s272_d333_double_fault.jn`）
  - 返工修正（根本，待独立验收，2026-12-02 `T-20261201-s2-7-2-domain-end` 返工轮 R1，提交 `58670f7b`：验收探针 H01/H08/H09 暴露 `exit`/`tend` 仅凭布尔 `teardownFaulting` 将同一在途可恢复故障沿嵌套析构帧上抛误升格为 `FAULT_DURING_TEARDOWN`；已在 `JnGcHeapDomain` 增设 `inFlightTeardownFault: Fault | null` 并在 `Runtime` 统一经 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 按故障对象同一性区分在途续抛与新二次故障，覆盖 `exit`/`tend`/`dropValue(rec 清扫分支)`/`unwindForFaultTeardown`/`endGcDomain`/`drainDestroyQueue`；于 `exec_tests.ts` #154 补锁 H01 `nested_hook_fault`、H08 `outer_only`、H09 `handle_nested` 与真二次嵌套故障 `nested_double_fault`，保持既有 D333 锁与 `jrt_tests.ts:6571` 基线不变）
  - → **已验收（根本，报告 2026-12-01_s2_7_2_domain_end_acceptance_rework.md）**（2026-12-02 `claude-acceptance` 返工复核：`exit`/`tend` 按在途故障对象同一性区分续抛与新二次故障，H01/H08/H09 单次故障保留原故障名、真二次故障仍升格）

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

### D335

> **经可变切片绑定（`var s: []T` / `mut s: []T`）写入元素或 `mut` 出借时未校验 `Origin(s)` 源根上的元素借用/子视图冻结冲突，漏报 `E0202` 致 `Vec<Vec<i64>>` 触发 `[STALE_REF]` 悬垂违例**

- **来源**：2026-12-02 起草标准库内建底座提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 基线实测探针（[`2026-12-02_p37_builtin_probes/p1g_vec_slice_alias_uaf.jn`](../tests/2026-12-02_p37_builtin_probes/p1g_vec_slice_alias_uaf.jn)、[`p1k_callee_rebind_uaf.jn`](../tests/2026-12-02_p37_builtin_probes/p1k_callee_rebind_uaf.jn)；由 `node tools/ledger_seq.ts alloc D 2 --task T-20261202-p37-builtin-foundation-proposal --remote github` 领号登记）
- **归属**：`compiler/src/verify/ownership_checker.ts`（可变切片元素写入 `s[i] = rhs`、`mut self` 方法与 `f(mut s)` 出借对 `Origin(s)` 源根的元素级冻结冲突检查）及 `core/03 §3.2`
- **运行违例**：**是（`violation [STALE_REF]`，无任何 `@safe` / `@unsafe` 的纯安全代码过 `jenny check` 后在 `jrt` 触发悬垂切片访问）**
- **现象**：
  1. **`local` 根形态（`p1g`）**：`var outer: Vec<Vec<i64>>` 先经 `val r = outer.as_slice(); val elem_view: []i64 = r[0].as_slice()` 借出指向第 0 个元素内部堆缓冲的视图 `elem_view`（`Origin(elem_view) = {outer}`），随后建立可变切片绑定 `var s: []Vec<i64> = outer.as_slice()` 并调用 `replace_elem(mut s)` 执行 `s[0] = own empty`。对比直接在根上写 `replace_elem(mut outer[0..1])`（`p1i`）能准确报 `E0202_VIEW_INVALIDATION`，经 `var s` 中转后 `jenny check` 零诊断放行，`jenny run` 在读取 `elem_view[0]` 时触发 `violation [STALE_REF]`；
  2. **`in:xs` 形参根形态（`p1k`）**：在 `fn bad_callee(mut xs: []Vec<i64>)` 内先取 `val elem_view: []i64 = xs[0].as_slice()`（此时直接写 `xs[0] = own empty` 能报 `E0202`），但一旦加一行转存 `var b: []Vec<i64> = xs; b[0] = own empty` 即绕过 `xs` 的冻结检查，零诊断放行并触发同样的 `violation [STALE_REF]`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-02_p37_builtin_probes/p1g_vec_slice_alias_uaf.jn` 与 `p1k_callee_rebind_uaf.jn`
- **修法 / 关闭条件**：`D233`（`Q1 = A`）仅在 `placeWriteError` 中检查了 `Origin(s)` 各根是否声明为可变（`checkOriginWritable`），未检查 `Origin(s)` 源根上是否存在因元素下标投影（`r[i]` 派生的子视图、`UniqueMove` 借用绑定、`for` 遍历或 `mut` 预订）产生的活跃冻结冲突；随 `P-37`（`BG1` / `Builtin-Prep-3`）补齐可变切片元素写入与 `mut` 出借对 `Origin(s)` 源根的元素级冻结冲突检查（统一报 `E0202_VIEW_INVALIDATION`，同时保持 `D233` 验收探针 [`h03_two_hop_mut_run.jn`](../tests/2026-11-22_d233_acceptance_probes/h03_two_hop_mut_run.jn) 纯切片描述符两跳转存写 `i64` 正例通过），并将 `p1g`、`p1k` 固化入规范语料 `E0202`
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-02 `P-37` 基线探针检出；纳入 `std` Phase 1.1 前置切片 `Builtin-Prep-3` 同批根治）
  - Wave 2 出口延期（2026-12-02 用户批准：本条为 Wave 2 以外任务登记的基线既有缺陷，不阻塞 Wave 2 出口；按现排期修复，目标 Wave 3 出口（`S2.8-Z`）前清零；见 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §3）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：在 `ownership_checker.ts` + `arena_ownership.ts` 引入零平行侧表的正交令牌标志 `!ef`（与 `!ro` 并列支持 `[!ro][!ef]`），经 `FlowImpl.retEf`/`destsEf` 跨函数传递、`placeRoots`/`originOfCore`/`erasedOrigin`/`hostLockTokens`/`ForStmt` 统一给单点切片与容器元素下标、元素 `for` 借用盖 `!ef`；新增 `elemFrozenHit` 在可变切片元素写/交换/`mut` 借出/方法 `mut self`（除整变量切片重绑外）双向校验 `Origin` 源根 `!ef` 冻结，覆盖 `local:`、`in:`、`arena_tok:bind:`、`hguard:` 等全部令牌且 100% 保活 `D233` 正例；补 `E0202-N111..N131`/`P30..P31` 固化 `p1g`/`p1k` 及控制流壳/跨函数/同构正例，撤回变异 M1 变红）
  - → 2026-12-03：**返工补锁跨函数用例，待验收线复核关闭**（`T-20261202-builtin-prep-3` 返工补正：上条所述首轮 `E0202-N111..N131` 实际未覆盖 `FlowImpl.retEf`/`destsEf` 跨调用传播边；本轮补入 `E0202-N132` [单模块包装返回 `retEf`]、`E0202-N133/` [跨模块限定 `a.first_view(r)` `retEf`]、`E0202-N134` [`mut` 去向 `destsEf`] 与正例 `E0207-P37` [从只读切片形参合法返回 `r[0].as_slice()` 并实跑断言值，防回退至基线误报 `E0207`]；导出副本撤回 `recordFlowImplEdge` 写 `retEf` 使 `E0202-N132`/`N133` 双红、撤回写 `destsEf` 使 `E0202-N134` 变红）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### D336

> **`jrt` 对定长数组 `[N]T` 经 `.as_slice()` 或区间切片 `a[i..j]` 派生的 `[]T` 创建了独立脱钩 `Cell`，导致经可变切片 `mut s: []T` 原地写元素无法回写原数组 `a`**

- **来源**：2026-12-02 起草标准库内建底座提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 基线实测探针（[`2026-12-02_p37_builtin_probes/p1a_arr_slice_writeback.jn`](../tests/2026-12-02_p37_builtin_probes/p1a_arr_slice_writeback.jn)、[`p1d_arr_range_slice_writeback.jn`](../tests/2026-12-02_p37_builtin_probes/p1d_arr_range_slice_writeback.jn)；由 `node tools/ledger_seq.ts alloc D 2 --task T-20261202-p37-builtin-foundation-proposal --remote github` 领号登记）
- **归属**：`compiler/runtime/jrt.ts`（`:3882` `demote` 及定长数组 `subSlice` 的底层单元共享机制）
- **运行违例**：否（语义写回丢失：`jenny check` 零诊断通过，`jenny run` 断言原定长数组元素已更新时 `fail`）
- **现象**：`var a: [2]i64 = [1, 2]; var s: []i64 = a.as_slice(); write_slice(mut s)`（或 `write_slice(mut a[0..2])`，其中 `write_slice` 执行 `s[0] = 42`）通过静态检查，但执行后 `a[0]` 仍为 `1`（对比 `Vec<i64>` 因 `SliceV.cells` 直接引用 `VecV.cells` 元素单元而回写正常）。根因是 `jrt.ts` 中定长数组以 `Rec`（`f["0"]`、`f["1"]` 值映射）表示，`demote` 时新建了独立的 `new Cell(...)` 快照，未与原 `Rec.f[k]` 建立双向同步或共享 `Cell` 存储
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-02_p37_builtin_probes/p1a_arr_slice_writeback.jn` 与 `p1d_arr_range_slice_writeback.jn`
- **修法 / 关闭条件**：随 `P-37`（`BG1` / `Builtin-Prep-3`）统一 `[N]T` 与 `SliceV` 的单元别名机制（使 `[N]T` 派生的 `SliceV` 对元素的原地写入与 `.swap(i, j)` 100% 实时反映到宿主 `[N]T` 并在含 `gc`/`NeedsDrop` 元素时保持根追踪与析构守恒），补齐 `p1a`、`p1d` 及 `UniqueMove` 定长数组切片原地排序/交换执行回归
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `P-37` 基线探针检出；阻塞 `std.slice` 在 `[N]T` 上的原地算法测试，纳入 `Builtin-Prep-3` 同批根治）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：`jrt.ts` 为定长数组 `Rec` 增加按需懒初始化 `elemCells`（不随 `copy(rec)` 复制防深拷贝串写）与 `Cell.arrayBacking` 回写钩子，统一 `demote` 与 `indexAt` 区间切片走 `ensureArrayElemCells`，在 `lread`/`lwrite` 与 `swapSlice`/`swapArray` 保持 `[N]T` 与 `SliceV` 双向实时同步并守住 `gc`/`NeedsDrop` 析构守恒；补 `jrt_tests` #140 与 `exec_tests` #176 验证 `p1a`/`p1d` 及 `UniqueMove` `[N]T` 原地交换与切片写回）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### D337

> **单点切片下标 `sliceExpr[i]` 派生的模式/位置借用绑定（含内联临时切片得空锁 `{}`）、栈 `dyn` 擦除及复合包裹/闭包捕获初值未将 `Origin(sliceExpr)` 纳入元素级冻结，触发 `[UAF]`/`[STALE_REF]`/`illtyped`**

- **来源**：2026-12-02 `P-37` `v1` 独立红队评审对抗探针（[`2026-12-02_p36_p37_review_probes/p37/`](../tests/2026-12-02_p36_p37_review_probes/README.md) `r01a`～`r04`；由 `node tools/ledger_seq.ts alloc D 5 --task T-20261202-p36-p37-redteam-review --remote github` 领号登记）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`hostLockTokens`、`erasedOrigin`、`originOf`、闭包捕获初值与 `elemFrozen` 传递）及 `core/02 §4.3`、`core/03 §3.2`
- **运行违例**：**是（`violation [UAF]` / `[STALE_REF]` / 枚举载荷变体覆写后 `illtyped`，零 `@safe`/`@unsafe` 纯安全代码过检后崩溃）**
- **现象**：
  1. **`hostLockTokens` 漏穿透切片 `Origin` 与内联临时空锁（`r01a`、`r01b`、`r01c`）**：当载荷满足 `¬IsView`（如 `Vec<i64>`、`heap i64`）时，`if r[0] is Hold(v)`、`if r[0] is some(p)`、`val item = r[0]` 仅调 `placeRoots(r[0])` 锁住 `local:r` 而丢弃 `Origin(r)`（如 `in:xs` 或 `local:outer`），导致 `xs[0] = Empty` 或经另一切片 `s` 覆写零诊断放行；更严重的是内联临时切片 `if outer.as_slice()[0] is Hold(v)` 或 `val item = outer.as_slice()[0]` 因 `placeRoots` 得 `["temp"]` 被过滤使 `lockSrc = {}`，直接 `outer.clear()` / `outer[0] = Empty` 即触发 `[UAF]`；
  2. **栈 `dyn` 擦除漏穿透切片 `Origin`（`r02`、`r04`）**：`erasedOrigin` 对 `val d: dyn Peek = r[0]` 仅取 `local:r` 丢弃 `Origin(r)`，后续覆写 `xs[0]` 或 `ArenaMutSlice` `m[0]` 触发 `[STALE_REF]` 或变体篡改；
  3. **复合值包裹、闭包捕获初值与 `handle` 写守卫（`r03`、`r04`）**：`Holder { s: outer.as_slice() }.s[0].as_slice()`、元组 `t.p0[0].as_slice()`、`fn[ev = r[0].as_slice()]()` 及 `var g: borrow(mut) OuterWrap = h.get_mut()?` 下的双切片覆写均零诊断触发 `[UAF]` / `[STALE_REF]`。
- **复现**：运行 `docs/tests/2026-12-02_p36_p37_review_probes/p37/r01a_pat_borrow_two_slices.jn` ～ `r04_handle_and_arena_slice.jn`
- **修法 / 关闭条件**：在 `P-37 v2` §3.1.2 与 `Builtin-Prep-3` 中与 `D335` 统一根治：凡穿过任意切片表达式 `sliceExpr[idx]`（单点下标）形成的子视图、`hostLockTokens` 位置/模式借用与窄化锁、`erasedOrigin` 栈 `dyn` 擦除及闭包捕获初值，一律并入 `Origin(sliceExpr)` 并给对应根令牌打上可传递的 `elemFrozen` 标记，双向拦截可变切片覆写/交换/`mut` 出借及宿主自身的写入/清空/移交；将 `r01`～`r04` 全部纳入常驻语料
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-02 `P-37` 红队评审检出；与 `D335` 合并纳入 `Builtin-Prep-3` 统一根治）
  - Wave 2 出口延期（2026-12-02 用户批准：本条为 Wave 2 以外任务登记的基线既有缺陷，不阻塞 Wave 2 出口；按现排期修复，目标 Wave 3 出口（`S2.8-Z`）前清零；见 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §3）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：与 `D335` 统一由 `!ef` 令牌标记根治——`placeRoots` 对切片单点下标 `s[i]`/`outer.as_slice()[0]` 透传 `originOf(cur.target)` 并盖 `!ef`，消除内联临时切片得空锁 `{}` 漏洞；`originOfCore`/`erasedOrigin`/`hostLockTokens` 与结构体/元组/闭包捕获初值及 `ArenaMutSlice.get_mut()` 全部继承 `!ef`；补 FC-6 `copyTempSliceIndex` 拦截 `val item = outer.as_slice()[0]` 报 `E0211` 并顺修 `fn[mut s]` 捕获 `checkFrozen`；补 `E0202-N113..N131` 与 `E0211-N112` 固化 `r01a`～`r04` 全量，撤回变异 M1 使 `E0202-N115`（`r01b`）与 `E0202-N116`（`r01c` `some(p)`）双双变红）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### D338

> **`decl_check` 调用内建方法从不检查 `BuiltinSig.typeParamBounds`（致条件固有方法约束失效），且只读 `@operator("[]")` 作 `f(mut s[0])` 漏检 `index_mut_place`**

- **来源**：2026-12-02 `P-37` `v1` 独立红队评审对抗探针（[`2026-12-02_p36_p37_review_probes/p37/`](../tests/2026-12-02_p36_p37_review_probes/README.md) `r06`、`r06b`、`r07` 及进程内探针 `R-09a`；由 `ledger_seq.ts` 领号登记）
- **归属**：`compiler/src/verify/decl_check/{call_sig.ts, check.ts, member_access.ts}`
- **运行违例**：是（若新增 `impl<T: NonView + Clone> Vec<T> { extend_from_slice }` 而未修本项，`Vec<heap i64>.extend_from_slice` 将 `0` 诊断过检并破坏 `UniqueMove` 唯一所有权；只读 `@operator("[]")` 作 `mut` 实参 `0` 诊断过检导致写修改静默丢弃或越权改写）
- **现象**：
  1. `builtin_sync.ts` 虽将内建 `ImplDecl` 上的类型形参约束写入 `BuiltinSig.typeParamBounds`，但 `decl_check` 在调用 `BUILTIN_METHODS` / `BUILTIN_FUNCS` 时完全未读取 `typeParamBounds` 做 `satisfiesTrait` 校验（存量唯一条件固有块 `impl<T: Int> Range<T>` 仅靠 `check.ts:2451` 在 `ForStmt` 处硬编码拦截）；
  2. `check.ts:2260` 仅在直接赋值 `s[i] = v` 时检查 `index_mut_place` / `@operator("[]=")`，对仅实现只读 `@operator("[]")` 的类型写 `bump(mut s[0])`、`s[0].mut_method()` 零诊断放行（`r07`）。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_p36_p37_review_probes/p37/r07_readonly_idx_mut_borrow.jn` 及 `r06_inherent_impl_bounds_hole.jn`
- **修法 / 关闭条件**：① 在 `Builtin-Prep-1` 落地 `Vec.extend_from_slice` 时，在 `decl_check` 内建调用入口通用校验 `BuiltinSig.typeParamBounds`（不满足报 `E0515`，顺带收口 `Range.iterate` 硬编码特判）；② 在 `Builtin-Prep-3` 补齐 `mut` 实参、`mut self` 接收者与字段赋值左值前缀经过下标时的 `index_mut_place` / `@operator("[]=")` 存在性检查
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-02 `P-37` 红队评审检出；分入 `Builtin-Prep-1` 与 `Builtin-Prep-3` 根治）
  - Wave 2 出口延期（2026-12-02 用户批准：本条为 Wave 2 以外任务登记的基线既有缺陷，不阻塞 Wave 2 出口；按现排期修复，目标 Wave 3 出口（`S2.8-Z`）前清零；见 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §3）
  - 部分落地（2026-12-03 `T-20261202-builtin-prep-1`，根本修复前半：`decl_check/bounds.ts` 新增统一入口 `checkBuiltinSigBounds` 校验 `BuiltinSig.typeParamBounds` 方法层额外约束（经 `extractBounds` 走 `E40` 唯一约束展开入口，不满足报 `E0515`），接入 `call_sig.ts` 全部 5 处内建调用出口并收口 `check.ts` `ForStmt` `Range`/`RangeInclusive` `INT_SET` 硬编码；新增 `E0515-N74`～`N79`/`P47` 回归。本条保持开放，后半 `index_mut_place` 校验留 `Builtin-Prep-3` 补齐后关闭）
  - → 2026-12-03：前半（内建方法 / 关联函数 / iter fn 泛型约束通用校验 `checkBuiltinSigBounds`）**已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance.md）**；后半可变下标 `index_mut_place` 校验仍待 `Builtin-Prep-3`，条目保持开放
  - → 2026-12-03：合并 `develop` `e26c5ba5` 后复核，前半 **已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance_rework.md）**；后半仍待 `Builtin-Prep-3`，条目保持开放
  - → 2026-12-03：**后半已修，整条待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：`decl_check/check.ts` 新增 `checkWritableIndexHost`（FC-9 跳过内置可写容器与 `arena` 免误伤）与 `checkWritableIndexChain`，在 `mut` 实参、管道 `mut`、`mut self` 方法调用、非末段左值赋值/复合赋值、`fn[mut]` 捕获及 `mut dyn` 擦除全路径校验下标链写运算符 `@operator("[]=")`/`index_mut_place` 存在性（缺时报 `E0339`），并同步调整 `ownership_checker.ts` `placeWriteError` 查询用户 `@operator("[]")` 去重避免对 `s[0].x = 2` 叠报 `E0106`；补 `E0339-N200..N203` 固化 `r07` 与各写位置，撤回变异 M5 变红）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### D339

> **`predicates.ts` `WHITE_BOX` 按裸名硬编码非内建容器名致含 `handle(own)` 的 `LruCache` 误判 `Send = yes`；`effect_inferencer.ts` 丢弃非 `STD_TAGS` 的 `std.*` 调用边致能力与域事实 100% 漏传导**

- **来源**：2026-12-02 `P-36` `v1` 独立红队评审对抗探针（[`2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/`](../tests/2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/) 与 [`r17_effect_std_probe.mjs`](../tests/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs)；由 `ledger_seq.ts` 领号登记）
- **归属**：`compiler/src/sema/predicates.ts`（`:125` `WHITE_BOX`）+ `next/02 §5.1` 第 8 行 + `compiler/src/verify/effect_inferencer.ts`（`:72-82` `aliasTable`）
- **运行违例**：**是（并发跨线程移交线程私有 `handle(own)` 破坏 L0 内存安全，且绕过 `E0204` 能力门禁与 `AllocHandle` 域事实）**
- **现象**：
  1. `predicates.ts:125` 硬编码 `WHITE_BOX = new Set(["Vec", "SlotBuf", "VecDeque", "HashMap", "LruCache"])`，按裸名跳过结构体字段归纳（甚至连用户包自定义同名 `struct LruCache { h: handle(own) Node }` 亦被误判 `Send = yes`、0 诊断通过 `require_send`）；
  2. `package.ts:1162` 对所有 `import std.<X>` 设非空 `stdTag`，而 `effect_inferencer.ts:72-82` 遇 `e.stdTag !== null` 且不在 `STD_TAGS`（如 `std.collections`、`std.time`、`std.str`）时直接 `continue` 丢弃 `e.target`，导致被调函数内部的宿主能力（如 `IO`）与域局部事实（如 `AllocHandle`）对外部调用方推导结果恒为空集 `[]`。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_p36_p37_review_probes/p36/r11b_lru_clean/app/main.jn` 与 `node docs/tests/2026-12-02_p36_p37_review_probes/p36/r17_effect_std_probe.mjs`
- **修法 / 关闭条件**：在 `Std-Prep-DropEff` 前端清障单中一并根治：① 将 `WHITE_BOX` 收紧至真正的编译器内建原语 `"Vec"` 与 `"SlotBuf"`（并校验内建属主身份，同步核验 `next/02 §5.1` 与 `E42`），使纯 `.jn` 标准库容器诚实走字段归纳；② 修复 `effect_inferencer.ts` `aliasTable`，在 `e.target !== null` 时正常建立模块/成员调用边（支持同一 `std.time` 模块内纯 `Duration` 与带效时钟函数精确分流）
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-02 `P-36` 红队评审检出；纳入 `Phase 1.1` 纯前端清障单 `Std-Prep-DropEff` 根治）
  - Wave 2 出口延期（2026-12-02 用户批准：本条为 Wave 2 以外任务登记的基线既有缺陷，不阻塞 Wave 2 出口；按现排期修复，目标 Wave 3 出口（`S2.8-Z`）前清零；见 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §3）
  - 已修，待验收线关闭（2026-12-02 `T-20261202-std-prep-frontend` 提交 `415bdcc2`，根本修复：`WHITE_BOX` 收紧至内建 `Vec`/`SlotBuf` 并补 `isBuiltinWhiteBox` 用户遮蔽防线，同步清理 `gc_typeinfo`/`gc_guards`/`arena_elide`/`gc_cycle_graph`/`gc_roots` 与 `next/02 §5.1`、`next/03`、`core/05`；`effect_inferencer.ts` `aliasTable` 对非 `STD_TAGS` `std.*` 落回 `e.target` 并补 `mod.Type.f` 与成员导入类型关联调用、`library/std/Tapestry.toml` 收紧至 6 标签并同步 `core/04 §5.2`；新增 `E0704-N12/N13`、`E0515-N72/N73`、`E0317-N30`、`predicates`、`gc_lower`、`dropeff` 及 `exec_tests` #156 `HashMap<i64, gc Node>` stress 档回归；撤回变异 M1/M1b/M2 全红）
  - → **已验收（根本，报告 2026-12-02_std_prep_frontend_acceptance_rework.md）**（2026-12-02 `claude-acceptance` 返工复核：待验提交 `49093ba4`，主控实测 `regress --full --with-cli` 45/45、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `956296002` 缺陷 0/0）

### D340

> **配对 `.jni`+`.jn` 含同目标不同约束固有 `impl` 时 `mergePairedAst` 交叉合并致 `TyCoverageError` ICE；门面私有 `import` 跨包泄漏 `Trait impl`；存量 `std/mem/mod.jni` 测试段裸调 `swap` 缺 `e.inst` 阻断下游 `jenny run`**

- **来源**：2026-12-02 `P-36` `v1` 独立红队评审对抗探针（[`2026-12-02_p36_p37_review_probes/p36/`](../tests/2026-12-02_p36_p37_review_probes/README.md) `r09c`、`r01c`、`r11c`；由 `ledger_seq.ts` 领号登记）
- **归属**：`compiler/src/frontend/surface_ast.ts` `implEntityKey`、`compiler/src/module/package.ts`（`mergePairedAst` / `collectImportedModules`）、`compiler/src/verify/decl_check/call_sig.ts` 及 `library/std/mem/mod.jni`
- **运行违例**：否（编译器 ICE 崩溃、可见性泄漏与测试运行阻断，直接阻塞 `std` 配对多模块建设）
- **现象**：
  1. **双固有 `impl` 配对 ICE（`r09c`）**：单文件下 `impl<K, V: NonView> MyMap<K, V>` 与 `impl<K, V: NonView + Clone> MyMap<K, V>`（无重名方法）工作正常，但在 `.jni`+`.jn` 配对模块下因 `implEntityKey` 不含泛型约束，两块产生相同键致 `mergePairedAst` 互相交叉复制方法并在下游调用 `MyMap.new()` 时抛未捕获 `TyCoverageError`（`gen.ts:1812` `implTagById` 亦有同键覆盖）；
  2. **私有 `import` 泄漏扩展 `impl`（`r01c`）**：门面 `mod.jni` 未 `pub import` 子模块、仅 `mod.jn` 私有 `import` 子模块时，`collectImportedModules` 未按公开重导出过滤，使外部包能直接调用私有子模块内的扩展 Trait 方法；
  3. **`std/mem/mod.jni` 测试段阻断下游 `run`（`r11c`）**：`D324` 使 `jenny run` 执行导入闭包内模块的 `jenny_test`，而 `library/std/mem/mod.jni:18` 裸调同模块泛型 `swap(mut a, mut b)` 未写 `e.inst` 且 `gen.ts:5222` 未走 `rt.memSwap`，导致任何 `import std.mem` 的模块运行测试必报 `unrunnable` 退出码 `1`。
- **复现**：运行 `r09c_dual_inherent_final/app/main.jn`、`r01c_private_import_leak/app/main.jn`、`r11c_lru_take_run/app/main.jn`
- **修法 / 关闭条件**：随 `Std-Prep-DropEff` 前端清障单（及 `gen.ts` 小幅同步）修复：① 在配对合并键与 `implTagById` 中纳入规范化类型形参约束；② 收紧跨包可见 `impl` 收集范围至公开模块表面与显式 `pub import` 链；③ 修复同模块裸调 `std.mem.{swap,replace,take}` 的实例化注解与发射分支（并清理 `mod.jni:21` 冗余 `own 99` 警告）
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `P-36` 红队评审检出；阻塞 `std` 容器双轨 `get`/`with` 与 `std.mem` 依赖运行，纳入 `Phase 1.1` 清障）
  - 已修，待验收线关闭（2026-12-02 `T-20261202-std-prep-frontend` 提交 `415bdcc2`，根本修复：① `sema/bound_alias.ts` 新增单源 `canonImplBoundsKey`/`canonImplBoundsSuffix` 贯通 `package.mergePairedAst`、`decl_index`、`impl_pat`、`borrow_cfg/build`、`gen`（延后 `collectImpl` 至 `classifyTypeAliases()` 之后）；② 按用户裁定 `Q1 = A` 在 `package.ts` 新增 `buildVisibleImplFilter` 仅对跨包 `Trait impl` 按 4 条规则隔离并同步 `surface/02 §4.3`；③ `call_sig.ts` `memCallKind` 补写 `noteCall`、`gen.ts` 识别 `std::std.mem:{swap,replace,take}`、`library/std/mem/mod.jni:21` 删除冗余 `own 99`；新增 `E0114-P25..P27/N46`、`E0339-N196/N197/P52..P54` 与 `exec_tests` #157 CLI 回归；撤回变异 M3/M4 全红）
  - 返工补齐，待验收线关闭（2026-12-02 `T-20261202-std-prep-frontend` 返工提交 `1342aca4`，根本修复：在 `package.ts` `buildVisibleImplFilter` 中按 `surface/02 §4.3` 规则 ③ 以 `visibleTypeMods` 同时记录花括号 `pub import` 重导出用户类型的定义模块与重导出链经过模块，规则 ③ 仅当 `impl` 所在模块落在该集合内时放行；新增 `E0339-N198`（对照 `H01`）、`E0339-P55`（对照 `H01p`）、`E0339-P56`（对照 `H10` 规则 ④）与 `E0339-P57`（三层重导出链中间模块），规则 ③/④ 四组撤回变异全红）
  - → **已验收（根本，报告 2026-12-02_std_prep_frontend_acceptance_rework.md）**（2026-12-02 `claude-acceptance` 返工复核：待验提交 `49093ba4`，主控实测 `regress --full --with-cli` 45/45、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `956296002` 缺陷 0/0）

### D341

> **内建构造器 `[]T` 与 `[N]T` 实现用户扩展 Trait 后在检查器、`gen.ts` 与 `jrt.ts` 全链路未接通点调用（连同 `P4b` 内建宿主默认方法遗漏）；模块限定函数值实参 `mod.fn` 在 `gen.ts` 报 `unrunnable`**

- **来源**：2026-12-02 `P-36` `v1` / `BI1` 独立红队评审对抗探针（[`2026-12-02_p36_p37_review_probes/p36/`](../tests/2026-12-02_p36_p37_review_probes/README.md) `r03`、`r04` 及 `R08b`、`P4b`；由 `ledger_seq.ts` 领号登记）
- **归属**：`compiler/src/verify/decl_check/{decl_index.ts, member_access.ts}`、`compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`
- **运行违例**：否（能力未接通：`check` 报 `E0339`、`run` 报 `unrunnable`/`illtyped`）
- **现象**：
  1. `impl<T: Eq> SeqExt<T> for []T` 与 `impl<T: Eq, const N: isize> SeqExt<T> for [N]T` 声明本身过检，但 `decl_index.ts:242` 仅把 `TypeName` 目标挂入宿主方法表（`TypeSlice`/`TypeArray` 错挂在 Trait 名下），`member_access.ts` 既未对 `[]T`/`[N]T` 查扩展 `impl`、也未对 `BUILTIN_HOSTS` 查未覆写 Trait 默认方法（`P4b`），且 `gen.ts:5138` `emitGenericMethodCall` 跳过非 `TypeName` 接收者、`jrt.ts` 无 `view`/`rec` 扩展方法分派；
  2. 将模块限定函数作为高阶函数值实参传递（如 `apply_fn("hi", str_mod.head2)`）过 `check` 但在 `gen.ts` 报 `unrunnable: 未定义的名字 str_mod`（仅成员导入裸名可执行）。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_p36_p37_review_probes/p36/r03_slice_ext_slice/app/main.jn` 与 `r04_slice_ext_array/app/main.jn`
- **修法 / 关闭条件**：若 `P-36` `Q3`（`BI1`）拍板采纳扩展 Trait 方案，在 `Builtin-Prep-3` 中一并打通 `TypeSlice` / `TypeArray` 的 `decl_index`、`member_access`（含 `BUILTIN_HOSTS` 默认方法查找）、`gen.ts` 静态字典直发与 `jrt.ts` 分派，并补齐模块限定函数值 `mod.fn` 的 `gen.ts` 代码生成
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `P-36` 红队评审检出；随 `BI1` 裁定纳入 `Builtin-Prep-3` 同批落地）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：① `decl_index.ts` 与 `borrow_cfg/build.ts` 补齐 `TypeSlice -> "[]T"` / `TypeArray -> "[N]T"` 宿主键映射；② `member_access.ts` 补齐 `TypeSlice`/`TypeArray`/`TypeTuple`/`TypeNullable` 扩展 Trait 与 `BUILTIN_HOSTS` 未覆写 Trait 默认方法查找（`P4b`）；③ `gen.ts` 补齐 `implOwner`/`emitGenericMethodCall` 切片与定长数组扩展分派，以及 `usedDeclKeys`/`staticPath` 对非泛型与泛型模块限定函数值 `mod.fn` 的发射（同步 `decl_check/{check,post_inst,unprovable}.ts` 经 `modFnOf` 支持泛型 `mod.fn` 作值）；④ `jrt.ts` `recvNode` 补齐定长数组 `{ head: "arr", args, arrLen }` 分派节点；补 `E0207-N83`、`E0339-P60..P63` 多包与单文件实跑验证）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### D347

> **`null` 实参落在泛型形参位、调用结果作比较运算操作数时零诊断放行（违反 `D122` / `core/01` §1.1）**

- **来源**：2026-12-02 `claude-acceptance` 验收 `T-20261202-slice-c-solver-design`（切片 C 结构设计卡）手推合一表时发现（[报告](../tests/2026-12-02_slice_c_solver_design_acceptance.md) §4；探针 [`d347_generic_null_cmp.jn`](../tests/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn)）；merge-base `699aaf6a` 基线副本实测相同（本单纯文档，未改编译器）
- **归属**：`compiler/src/verify/decl_check/`（比较运算操作数为泛型调用时的类型实参推断；`instantiateSig` 的 `D122` 规则在比较两侧未生效）
- **运行违例**：否（误收：规范要求拒绝的程序被接受，`jrt` 可跑通；未见内存后果）
- **现象**：`fn id<T>(x: T) -> T`，`val b: bool = id(null) == null`、`val b: bool = id(null) == 5`、`val b: bool = id(null) == o`（`o: i64?`）三处 `jenny check` 均零诊断；对照 `val b: bool = eqq(null, null)` 与 `val k: i64? = id(null)` 正确报 `E0345`。规范 next/01 §3.5（`D122`）：类型实参只能由 `null` 决定时必须显式写；core/01 §1.1“`eqq(null, null)` 无法推出形参仍报 `E0345`”
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn`（期望 4 条 `E0345`，实得 1 条，仅对照 `f4`）
- **修法 / 关闭条件**：比较运算两侧的泛型调用与其他位置走同一条 `D122` 推断规则（`null` 不绑定类型形参，未定报 `E0345` 并附显式类型实参提示）；探针 `f1`～`f3` 各报 1 条 `E0345`；补 `spec_corpus` 反例。切片 C 设计卡 `FC-5` 按规范会自然改正此行为，属“现行实现与规范不一致”，是否计入切片 C 预期差异白名单待用户裁定
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 切片 C 设计卡验收检出；基线既有，与本单（纯文档）无关，不计入本单 `soundness_defects`）
  - → 已裁定排期（2026-12-02 用户决策 `Q1` 选 A：按 `D122` 改正为报 `E0345`，随切片 C `C-3` 关闭；设计卡 [`slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) v2 已列入 `C-3` 预期差异白名单；`claude-acceptance` 复核补记，报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md)）
  - → **已修，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst`：落实设计卡 `FC-5`（`Q1=A`），`operators.ts` `instantiateSig` 阻止外域占位自绑定（`T := T`），`synth.ts`/`check.ts` 抑制未定外域占位名泄露至 `e.ty` 与比较对侧，并在左侧报非 `E0312` 错误时避免对右侧 `null` 级联 `E0312`；`d347_generic_null_cmp.jn`（`f1`～`f4` 全报 `E0345`、0 `E0312`）、新增单分支语料 `E0345-N433`～`N435` 与 `E47` #43 全部验证通过；自检通过，待独立验收）
  - → **返工补强，待独立验收**（2026-12-06 `agy-code`，`T-20261205-slice-c-3-single-pass-inst` 返工 1：响应独立验收发现，彻底删除基于名字猜测的 `isForeignPlaceholder`/`hasForeignPlaceholder`，改为由 `instantiateSig` 产出的 `undet` 掩码（`retUsesUndet` + `isBareUndetParam`）精确识别未定返回槽并屏蔽同名外层泛型形参（`c12`～`c16` 全报 `E0345`、0 `E0339`），对称消除 `null == id(null)` 左侧 `E0312` 叠报，并补齐 `E0345-N436`～`N441`、`E0345-P125` 与 `E47` #44）
  - → **已验收（根本，报告 2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md）**

### D348

> **控制流壳直接作 `.as<T>()` 接收者时 `check` 抛 `TyCoverageError`（`CastExpr` 缺 `ty`）**

- **来源**：2026-12-02 `claude-acceptance` 验收 `T-20261202-slice-c-solver-design` 时写留出探针发现（[报告](../tests/2026-12-02_slice_c_solver_design_acceptance.md) §4；探针 [`d348_shell_cast_recv.jn`](../tests/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn)）；merge-base `699aaf6a` 基线副本实测同样崩溃
- **归属**：`compiler/src/verify/decl_check/`（`CastExpr` 接收者为无期望的 `if` / `match` 壳时的定型与 `ty` 写入）；覆盖断言 `verify/ty_coverage.ts`
- **运行违例**：否（检查器内部崩溃，程序无法过检）
- **现象**：`fn c1(c: bool) -> i64 { return (if c { 1 } else { 2 }).as<i64>() }` → `TyCoverageError: 内部错误：覆盖不变式不成立——decl_check 未报错，但 1 个值位置的表达式没有类型（CastExpr@…）`；`(if c { 1 } else { 2.5 }).as<i64>()`、`(if c { 1.5 } else { 2.5 }).as<i64>()` 同样崩溃；先绑定 `val y: i64 = if c { 1 } else { 2 }` 再 `y.as<i64>()`、以及 `(1 + 2.5).as<i64>()` 正常
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_slice_c_solver_design_acceptance_probes/d348_shell_cast_recv.jn`
- **修法 / 关闭条件**：壳作 `CastExpr` 接收者时按无期望值位（自然型兜底）定型并写 `ty`，不得抛内部异常；`d348` 零诊断通过并能运行；补 `spec_corpus` 正例。与 `D282` / `D331` / `D327` 同属“值位节点漏写 `ty`”族，建议切片 C 设计卡 A.5 纳入评估
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 切片 C 设计卡验收检出；基线既有，与本单（纯文档）无关，不计入本单 `soundness_defects`）
  - → 已排期（2026-12-02 设计卡 v2 归入切片 C `C-2` 同根关闭清单，设计卡待复核通过；`claude-acceptance` 复核补记，报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md)）
  - → 已修，待独立验收（2026-12-06 `agy-code`，`T-20261205-slice-c-2-literals-shells`：`check.ts` 新增显式 `CastExpr` 分支落实设计卡 `FC-11`，经求解器以 `ShellContext = value` 收集任意接收者（含四壳 `if`/`match`/`catch`/`??`）并提交自身与接收者 `ty`，`d348_shell_cast_recv.jn` 零诊断过检且可运行；补正例语料 `E0345-P117.jn`；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md）**（2026-12-06 `claude-acceptance`，`T-20261205-slice-c-2-literals-shells` 第 3 轮复核；用户决策 Q2 选 A 收尾）

### D349

> **`null` 与浮点字面量同壳合流后进入可空整数去向时 `check` 零诊断放行，`jrt` 运行期 `illtyped`**

- **来源**：2026-12-02 `claude-acceptance` 复核 `T-20261202-slice-c-solver-design`（切片 C 设计卡 v3）对抗探针（[报告](../tests/2026-12-02_slice_c_solver_design_acceptance_rework2.md) §3；探针 [`d349_null_float_into_nullable_int.jn`](../tests/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn)）；merge-base 基线副本实测相同（本单纯文档，未改编译器）
- **归属**：`compiler/src/verify/decl_check/`（壳臂合流 `null` 与浮点字面量后按可空整数期望定型时，浮点字面量漏查 `E0313`）
- **运行违例**：是（类型层：检查放行后 `jrt` 报 `illtyped：number 不能定型为 i64`；未见内存后果）
- **现象**：`val r: i64? = if c { null } else { 1.5 }`、`return (if c { null } else { 1.5 }) ?? 2`（函数返回 `i64`）、`match` 臂同形，`jenny check` 均零诊断；走到 `1.5` 分支时 `jrt` 报 `illtyped`。对照：`val r: i64 = if c { 1 } else { 1.5 }`、`o ?? 1.5`（`o: i64?`）正确报 `E0313`；臂顺序互换（`if c { 1.5 } else { null }`）同样漏报
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn`（期望 3 条 `E0313`，实得 0）；`run` 同文件 `illtyped`
- **修法 / 关闭条件**：可空整数去向（`i64?`、`??` 产整数）下推到壳臂时，浮点字面量按 core/01 §1.1 第 4 条报 `E0313`；探针 `f1`～`f3` 各报 1 条 `E0313`；补 `spec_corpus` 反例。切片 C 设计卡 v3 规则 N.1（`?opt_float` 遇 `i64?` 对浮点叶子报 `E0313`）会自然改正此行为，是否列入 `C-2` 预期差异白名单待用户裁定
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-02 `claude-acceptance` 切片 C 设计卡 v3 复核检出；基线既有，与本单（纯文档）无关，不计入本单 `soundness_defects`）
  - → 已裁定排期（2026-12-02 用户决策 `Q3` 选 A：按规范改正为报 `E0313`，列入切片 C `C-2` 预期差异白名单并随 `C-2` 关闭；`claude-acceptance` 补记，报告 [`2026-12-02_slice_c_solver_design_acceptance_rework3.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework3.md)）
  - → 已修，待独立验收（2026-12-06 `agy-code`，`T-20261205-slice-c-2-literals-shells`：`literals.ts` `litRangeCheck`/`negLitRangeCheck` 经 `unwrapLitTarget` 对齐 `literalTyOf` 解包 `TypeResult`/`TypeNullable`，配合 `solver.ts` 规则 N.1 对可空整数去向中的浮点字面量稳定报 `E0313`；`d349_null_float_into_nullable_int.jn` 精确报 3 条 `E0313`；补单分支反例 `E0313-N36`～`N38`；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md）**（2026-12-06 `claude-acceptance`，`T-20261205-slice-c-2-literals-shells` 第 3 轮复核；用户决策 Q2 选 A 收尾）

### D342

> **控制流壳臂尾隐式移交 `UniqueMove` 绑定未被检查器拦截，运行期 `[READ_MOVED]`（基线既有健全性缺陷）**

- **来源**：`T-20261112-dropeff-inference` 第 0 步核对（[核对报告](../tests/2026-12-02_dropeff_inference_step0_check.md)“需留意事项”第 1 条），基线 `cfec213f` 实测
- **归属**：编译器（`ownership_checker.ts` 的 `consumeInit` / `checkReturn` 遇 `branch` 值）；与 `D133` 根因独立，未混入该单
- **运行违例**：**是**（检查器接受、`jrt` 报 `READ_MOVED`）
- **现象**：`val y: Res = if c { r1 } else { r2 }` 之后再 `own r1`：`check` 零诊断，`jenny run` 报 `violation [READ_MOVED] 槽 r1 已移交`。臂尾不带 `own` 的 `UniqueMove` 具名绑定按规范应报 `E0211`（隐式移交禁止），检查器既不报也不更新状态
- **复现**：核对报告中的最小复现（`struct Res { p: heap i64 }` + `bad(c)`）
- **修法 / 关闭条件**：控制流壳值位的臂尾具名 `UniqueMove` 绑定按 `E0211` 拒绝（或按规范语义置 `moved`，先请用户确认口径），补正反例语料；`D133` 的 σ 透传别名项在同一处，修时一并回归 `E0204-N13` / `P14`
- **状态轨迹**：
  - 开放（2026-12-02 `claude-code` 随 `T-20261112-dropeff-inference` 登记；2026-12-02 经发号器 `origin/meta/ledger-seq` 领号）
  - 排期（2026-12-02 用户裁定：不随 `D133`，另行排期单开健全性小单；已记入[待办总表](../plan/todo.md) §1）
  - Wave 2 出口延期（2026-12-02 用户批准：本条为 Wave 2 以外任务登记的基线既有缺陷，不阻塞 Wave 2 出口；按现排期修复，目标 Wave 3 出口（`S2.8-Z`）前清零；见 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §3）
  - → 口径已拍板（2026-12-02 用户选方案 A：在 `val`/`var` 初始值、实参、字段位等消费位置的控制流壳臂尾出现不带 `own` 的 `UniqueMove` 具名绑定统一报 `E0211`；在 `return if c { r1 } else { r2 }` 对齐 `core/02 §3.1` 第 4 条 `return r1` 免写 `own` 规则，按分支置 `Moved` 并走 $\phi$-Join；待起草独立小单在 `Builtin-Prep-3` 之前合入）
  - → 已修，待验收线关闭（2026-12-03 `agy-code`，`T-20261202-d342-shell-implicit-move`，决策 `Q1 = A`：在 `ownership_checker.ts` 统一收口产值控制流壳（`if`/`match`/`catch`）、`return`/`raise` 壳与可空短路（`??`/`coalesce`）的所有权消费与 `BranchDest` 块级透传，补 `E0211-N95`～`N111` / `P18`～`P25`、`E0201-N84`～`N85`、`E0204-N64`～`N65` / `P35`～`P36`、`E0203-N60`、`E0322-N7` 与 `ownership_tests.ts` 运行回归；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-02_d342_shell_implicit_move_acceptance.md）**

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

### D346

> **普通 `std` 方法调用边的 Gate 1b 配额缺口**

- **来源**：`T-20261112-dropeff-inference` 设计卡 §10.3
- **归属**：编译器（`effect_inferencer.ts` Gate 1b）
- **运行违例**：否（可能漏报 `E0204` 门禁 1）
- **现象**：`D133` 只给析构边（目标钩子在 `std` 包）补了 `stdGrantsByPkg` 配额回退；普通的 `std` 方法调用边沿用现行口径，不查 `std` 依赖边配额
- **复现**：依赖边对 `std` 收窄授予的包里直接调用触及能力的 `std` 方法
- **修法 / 关闭条件**：普通调用边与析构边同口径查 `std` 配额，补语料；先核对与现行授予模型（`stdGrantsByPkg`）是否一致
- **状态轨迹**：
  - 开放（2026-12-02 `claude-code` 随 `T-20261112-dropeff-inference` 登记；2026-12-02 经发号器 `origin/meta/ledger-seq` 领号）
  - 已修，待验收线关闭（2026-12-02 `T-20261202-std-prep-frontend` 提交 `415bdcc2`，根本修复：`effect_inferencer.ts` Gate 1b 普通跨包调用边统一复用 `dropEdgeGrant` 在目标包为 `std` 时按 `[dependencies].std` 配额核对，新增 `dropeff_tests.ts` 正反例锁死收窄单报 `E0204` 不叠报、未收窄放行）
  - → **已验收（根本，报告 2026-12-02_std_prep_frontend_acceptance_rework.md）**（2026-12-02 `claude-acceptance` 返工复核：待验提交 `49093ba4`，主控实测 `regress --full --with-cli` 45/45、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `956296002` 缺陷 0/0）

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

### D352

> **故障退栈期外层影子帧早于 `rt.scopes` 弹出，后续钩子分配触发 `GC_AUDIT_MISSED_ROOT`**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（16 次命中，种子含 `x1_hook_fault_epilogue.jn`、`p7.jn`、`h07_lwrite_field.jn`、`h02_handle_hook.jn`；`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/src/backend/js/gen.ts`（函数体 `try/finally` 异常退出立即 `gcShadowPop`）与 `compiler/src/backend/js/run.ts` / `runtime/jrt.ts`（外层局部槽延至 `runOneInner` 捕获异常后才经 `unwindForFaultTeardown` 逐帧析构）的时序脱节
- **运行违例**：是（GC 审计违例 `[GC_AUDIT_MISSED_ROOT]`；真实追踪式 GC 下会在钩子分配安全点漏扫外层存活 `gc` 槽导致误回收 / UAF）
- **现象**：外层函数持有 `gc` 局部槽（如 `anchor` / `k` / `keep`），子调用或局部析构抛可恢复故障时，外层函数 `finally` 先弹出影子帧，随后故障展开期间内层或同层析构钩子执行 `new gc` 触发审计，真值侧发现外层 `scope[3].anchor` 仍存活但影子帧已不存在，报 `[GC_AUDIT_MISSED_ROOT] 直接根对象 ...（真实持有槽 scope[3].anchor）未被影子帧或复合根登记`
- **修法 / 关闭条件**：统一故障展开与影子帧弹出次序——本帧 `unwindTo`（或局部析构展开）必须先于本帧 `gcShadowPop` 完成，保证任意钩子分配安全点上凡仍在 `rt.scopes` 存活的 `gc` 槽必在对应影子帧中；补 `E20` 回归锁，并用 `fuzz --gc-fault` 复测清零
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：将影子帧直接绑定至 `Runtime.scopes` 根作用域并由 `exit()` / `discardScopesAndTempsTo()` 唯一严格 LIFO 弹出（删除 `gen.ts` 全部提前 `gcShadowPop` JS `finally`）；抽出 `invokeUserDropHook` 在钩子首故障时先展开钩子自身帧；补 `E20` 4 项回归锁与 `3×3000 --gc-fault` 0 审计缺陷验证
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D353

> **析构钩子抛故障中断 `dropDetachedCells`/覆写后 `gc` 对象未释 `rc` 且脱离 `inFlightOwners`，后续审计报 `GC_AUDIT_TRUTH_INCONSISTENT`**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（42 次命中，种子含 `v1_stack_truncate.jn`、`h05_box_closure.jn`、`h02_handle_hook.jn`、`p03_ret_ensures.jn`；`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `dropDetachedCells` / 覆写与句柄析构异常退出路径
- **运行违例**：是（`jrt` 内部断言崩溃：`GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#2 rc=1 != TrueTotalInDeg=0 [漏记(TrueTotalInDeg < rc)]`，实质为故障中断后 `rc` 永久泄漏与真值不变量破坏）
- **现象**：包含 `gc` 字段与带钩子字段的聚合值在 `Vec.truncate` / 局部析构 / 句柄析构中，钩子抛出可恢复故障导致后续同批或同对象其余 `gc` 字段未完成 `gcRelease`，但承载它们的 `inFlightOwners` 帧已被 `finally` 弹出，后续再进入 `new gc` 审计点即触发真值守恒内部断言
- **修法 / 关闭条件**：保证在单次可恢复故障中断时，所有尚未析构的脱离元素与同宿主剩余 `gc` 字段继续按 `core/04 §7.6` 完成清理释放（并在清理期间保持 `inFlightOwners` 镜像登记直到释放结束，二次故障才立即中止），补 `E18`/`E20` 锁并用 `fuzz --gc-fault` 复测清零
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：`dropValue` 统一经 `runTeardownSteps`（不限 `inFinalizer`）、`dropDetachedCells` 与 `slotbuf` 接入首故障续拆并保持 `inFlightOwners` / 镜像根直至每个单元完成析构；`emitReturnCode` 经 `rt.abortReturnOnFault` 析构未交出返值；补 `E18`/`E20` 回归锁与 `3×3000 --gc-fault` 0 缺陷验证
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D354

> **故障路径 `new stack` 帧栈缓冲 `stackbuf` 未随 `unwindForFaultTeardown` 释放**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（22 次命中，种子 `E0106/E0106-P9.jn` 经 F1/F4/F5 故障注入；由 `FC-4` 故障后置泄漏守卫捕获，`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `unwindForFaultTeardown`（`:4055`）与 `stackbuf` 帧栈分配（`:4132`）
- **运行违例**：是（内存泄漏：`[LEAK] stackbuf stack[] 结束时仍存活`）
- **现象**：函数内通过 `new stack [n]i64 { fill: 0 }` 分配帧栈缓冲后触发可恢复故障（如除零、越界、溢出），故障展开调用 `unwindForFaultTeardown` 时未回收作用域关联的 `stackbuf` 资源，导致可恢复故障完整拆除后 `stackbuf` 泄漏
- **修法 / 关闭条件**：让 `unwindForFaultTeardown` 与正常 `exit()` 共用同一作用域资源释放入口回收 `stackbuf`（含关联视图失效标记），补 `E18`/`E20` 用例验证故障路径 0 `stackbuf` 泄漏
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：`Scope` 挂载 `stackMark` 并由 `exit()` / `unwindForFaultTeardown()` / `discardScopesAndTempsTo()` 共用 `stackRestore` 回收 `stackbuf`（含 `runOneInner` `stackMark0` 顶层兜底）；补 `E18`/`E20` 回归锁，`E16` `E0106-P9` 与 `E27` 全绿
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D355

> **`Vec` / `SlotBuf` 元素析构钩子抛故障时跳过释放底层缓冲区 `buf`**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（27 次命中，种子含 `v6_vec_scope_exit.jn`、`h01_slotbuf_hook.jn`；由 `FC-4` 故障后置泄漏守卫捕获，`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `dropValue` 的 `vec`/`slotbuf` 分支（`:5211`）
- **运行违例**：是（内存泄漏：`[LEAK] buf Vec<Wrap> 结束时仍存活` / `[LEAK] buf SlotBuf<?> 结束时仍存活`）
- **现象**：`jrt.ts:5211` 在 `dropDetachedCells` 之后释放 `Vec`/`SlotBuf` 缓冲区但未包 `finally`，当元素析构钩子抛出可恢复故障时，异常直接跳出 `dropValue` 导致容器底层堆缓冲区永久泄漏
- **修法 / 关闭条件**：在保持“先析构脱离元素、再释放底层缓冲区”正常次序不变的前提下，对非致命可恢复故障异常退出补足底层缓冲区 `freeRes`（二次致命故障仍立即中止），补 `E18`/`E20` 回归锁
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：抽出单一 `runThenReleaseOnRecoverable` 统一承接 `vec`/`slotbuf` 底层 `buf` 在首次可恢复故障清理完剩余元素后的 `release`（二次故障致命中止不继续释放，保持正常黄金事件流零漂移）；更新 `E18` 并补 `E20` 回归锁
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D356

> **用户 `drop` 钩子内抛可恢复故障后宿主剩余字段/堆盒/句柄载荷未进入合成析构第 2 阶段**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（56 次命中，种子含 `E0517-P2.jn`、`h02_phases.jn`、`h03_nested_variants.jn`、`v8_array_scope_exit.jn`；由 `FC-4` 故障后置泄漏守卫捕获，`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `dropValue`（带用户钩子的记录与句柄对象析构路径）
- **运行违例**：是（内存泄漏：`[LEAK] box i64` / `[LEAK] inst ...` / `[LEAK] hobj ...`；违背 `core/04 §7.6` 17/D-3“析构钩子内发生故障不在拆除过程中时，该对象尚未析构的字段随后照常按合成析构第 2 阶段析构”）
- **现象**：如 `E0517-P2.jn` 中 `struct Pr<heap i64, i64>` 的 `drop` 钩子在 `drop self.a` 之前抛可恢复故障，`jrt` 抛异常直接跳过宿主尚未析构的 `self.a`（`box i64`），导致资源泄漏；同样现象出现在含钩子字段的数组、结构体与句柄对象中
- **修法 / 关闭条件**：在用户 `drop` 钩子抛首次可恢复故障后，严格按 `core/04 §7.6`（17/D-3）与 `D332` 口径继续执行该宿主尚未析构字段的合成析构第 2 阶段（其间若发生二次故障则升格 `FAULT_DURING_TEARDOWN` 立即中止），补 `E18`/`E20` 回归锁
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：`runTeardownSteps` 覆盖全多步骤值种（`rec`/`enum`/`hfn`）于钩子首故障后按 `core/04 §7.6`（17/D-3）续做第 2 阶段合成析构，并经 `runThenReleaseOnRecoverable` 释放 `box`/`hobj`（第 2 阶段与钩子帧展开期二次故障均立即升格 `FAULT_DURING_TEARDOWN` 中止）；补 `E20` 正反与二次故障边界锁
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D357

> **可空托管闭包字段 `gc? fn() -> void` 调用 `.take()` 检查器接受但 `jrt` 报 `illtyped`**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` 实施期跑 3×3000 `--gc-fault` 新种子实测检出（8 次命中，种子 `W0308-P4`/`N12`/`N15`/`N16` 经 G2「借用期间写 gc 字段」变异；`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `gc fn` 可空方法分派（`:3455, 7465, 7567`）
- **运行违例**：是（类型健全性缺陷：`jenny check` 零诊断接受，`jrt` 运行期报 `TypeConfusion: jrt：gc fn 上没有内建方法 take`）
- **现象**：对 `struct Ctrl { on_ev: gc? fn() -> void = null }` 经 `gc Ctrl` 路径调用 `c.on_ev.take()`，检查器按 `Nullable<T>.take` 零诊断放行，但 `jrt` 解引用到非空 `gc fn` 值后在 `gc fn` 方法分派处未处理 `.take()` 而抛 `TypeConfusion`
- **最小复现**：`struct Ctrl { cb: gc? fn() -> void }`，`fn wire(c: gc Ctrl) -> void { c.cb.take(); }`（检查器接受，驱动构造非空 `cb` 后运行期报 `illtyped`）
- **修法 / 关闭条件**：在 `jrt.ts` 可空位置方法分派（含 `gc` 写检查点与 `gc fn` 载荷）统一承接 `Nullable.take()`（与 `gc? T` / `heap? T` 同口径走 `next/03 §8.6 第 8 条` 写检查），补 `E20` 回归锁
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：合并 `call` / `callForType` 的 `gc` 内建分派为单一 `dispatchGcRefBuiltin` 并同步更新 `gcEnterMethodGuard`，放行 `gc? fn` 位置 `.take()` 走 `memTake` 与 `next/03 §8.6` #8 写检查点（未知方法与右值 `.take()` 仍报 `TypeConfusion`）；补 `E18`/`E20` 回归锁
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D358

> **围栏借用冲突下整体覆写（`v = Vec.new()`）抛 `RUNTIME_BORROW_VIOLATION` 时泄漏已求值右值**

- **来源**：2026-12-03 `agy-code` 在 `T-20261202-fuzz-gc-fault-ops` G4 回归实测 `E20` `exec_tests.ts:1621`（`NV-2 整体覆写`）时由 `FC-4` 故障后置泄漏守卫检出（`develop` @ `3b0c1b13` 基线既有）
- **归属**：`compiler/runtime/jrt.ts` `write` / 整体覆写借用冲突异常退出路径
- **运行违例**：是（内存泄漏：`[LEAK] buf Vec<T>（分配于 t.jn:17:7）结束时仍存活`）
- **现象**：`rcheck(v) { val g: borrow T = v[0]; v = Vec.new(); ... }` 先求值右值 `Vec.new()` 分配底层缓冲区，随后 `write` 检测到 `v` 上有活跃围栏读借用并抛出可恢复故障 `RUNTIME_BORROW_VIOLATION`，但未对已求值的右值执行 `discard` / 暂存进 `rt.temps` 随退栈释放，导致右值 `buf Vec<T>` 永久泄漏
- **修法 / 关闭条件**：在 `write` / `lwrite` 检测到借用冲突或写前检查失败抛异常之前，统一对已接管的右值做 `discard`（或由调用侧停放进 `rt.temps` 随 `unwindForFaultTeardown` 释放）；开启 `checkFaultLeaks` 下 `E20` `NV-2` 与 `E16`/`E27` 全绿并退役 `T19`
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 随 `T-20261202-fuzz-gc-fault-ops` 检出登记；经 `ledger_seq.ts` 领号）
  - → **已修，待验收线关闭（根本，2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`）**：抽出单一 `discardValuesOnRecoverableFault` 接入全写前检查点（`assign`/`lwrite`/`swapWriteLoc(memReplace)`/`indexSet`/`push`/`insertVec`/`slotPut`/`slotSet`/`call`+`callForType` `mut self`），`memSwap` 预检双端写关口且不误释活槽，`gen.ts` `holdRhs` 覆盖全部 `t.path.length > 0`；`E20` `NV-2` 及新增 `E18`/`E20` 矩阵全绿
  - → **已验收（根本，报告 [2026-12-03_jrt_fault_teardown_fixes_acceptance.md](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)）**：2026-12-04 `claude-acceptance` 独立验收，撤回变异与留出探针 `H01`～`H06` 复核通过

### D359

> **`PropagateExpr`（`o?` / `r?`）作用于具名 `UniqueMove` 绑定时检查器漏拦或与 `gen.ts` 脱节，触发 `[UAF]` / `[DOUBLE_DROP]`**

- **来源**：2026-12-03 `agy-code` 执行 `T-20261202-d342-shell-implicit-move` 第 0 步全 `BcExpr` 消费点审计，基线 `bb865254` 实测复现（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D359a`/`b`/`c`）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`checkExpr` `unwrap` 分支 `:4749`、`checkReturn` `rootPath` `:2334`）+ `compiler/src/backend/js/gen.ts`（`PropagateExpr` `:4202`、`retValue` `:4482`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[UAF]` / `[DOUBLE_DROP]`）
- **现象**：
  1. `peek(o?)`（`o: Res?`）：`checkExpr` 的 `unwrap` 分支仅只读检查 `e.inner`，而 `gen.ts:4202` 对 `e.inner` 调 `gv(e.inner)`（`rt.use(o)` 复制 `UniqueMove` 到语句临时并释放），后续再读 `o?` 报 `[UAF]`；
  2. `return o?`（`o: Res?`）：`checkReturn:2334` 经 `rootPath(o?)` 视作整绑定 `o` 置 `moved` 放行，但 `gen.ts:4482` `retValue` 仅识别 `IdentExpr`/`SelfExpr`，回落到 `rt.use(o)` 复制，函数出口析构 `o` 与调用方析构返回值触发 `[DOUBLE_DROP]`；
  3. `r?.n`（`r: Res ! MyErr`，`n: i64`）：`D96` 将 `r?.n` 改写为 `FieldExpr(PropagateExpr(r), n)`，经 `gen.ts:4202` 复制 `r` 进语句临时并释放，触发 `[DOUBLE_DROP]`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`（`D359a`/`b`/`c`）
- **修法 / 关闭条件**：统一 `PropagateExpr` 对具名 `UniqueMove` 绑定的消费规则（区分直接解包值 `o?` 与 `D96` 字段借用 `r?.n`）并对齐 `gen.ts:4202`/`retValue`；补 `spec_corpus/E0211` 与 `run` 正反例。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 于 `T-20261202-d342-shell-implicit-move` 第 0 步全量审计检出；基线既有，与 `D342` 根因独立；经 `ledger_seq.ts` 领号 `D359`）
  - → 已修，待验收线关闭（根本，2026-12-04 `agy-code`，提交 `054f8a1f`，任务 `T-20261203-controlflow-consume-fixes`：`ownership_checker.ts` `unwrap` 直接位置解包纳入 `copyPlace`、`deref`/`index` 投影保持透明；`gen.ts` `PropagateExpr` 位置返回 `rt.unwrapLoc` 并补 `retValue` 拥有移交；`jrt.ts` 增 `unwrapLoc` 并修正 `propagate` 位置拷贝与 `lwrite` `ResV` 就地覆写；新增 `E0211-N113`～`N118` / `P26`～`P27`、`E0204-N66` / `P37` 与 `ownership_tests.ts` #19；M1a/M1b/M1b-ret 撤回变异均翻红；自检通过，待独立验收）
  - → 返工补充，已修待验收线关闭（根本，2026-12-04 `agy-code`，提交 `2436c445`，处理首轮验收退回项 R1：`ownership_checker.ts` 抽出 `returnWholeBinding` 供 `checkReturnConsume` 整绑定返回与 `isViewTy(rt)` 分支下直接整绑定 `unwrap`（非 `await`、非 `ToDyn` 擦除）共用，保留 `D133` 失败边 `notePlaceFailEdges`；新增 `E0211-P28`、`E0211-N121`～`N124` 与 `ownership_tests.ts` #19 泛型实跑，锁定探针 `h02b_ret_prop_generic.jn` 0 诊断、run 通过，M1c 撤回变异翻红；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**（2026-12-04 `claude-acceptance` 返工复核：待验提交 `423978ff`，主控 `regress --full --with-cli` 46/46、fuzz 种子 `675988008` 健全性缺陷 0/0；首轮 8 刀 + 复核 2 刀撤回变异全部翻红，五维留出探针 17 组符合期望）

### D360

> **嵌套丢弃块尾 `IfExpr` / `MatchExpr`（无分号）在 `gen.ts` 错走产值路径，运行期触发 `[READ_MOVED]`**

- **来源**：2026-12-03 `agy-code` 执行 `T-20261202-d342-shell-implicit-move` 第 0 步基线审计，基线 `bb865254` 实测复现（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D360`）
- **归属**：`compiler/src/backend/js/gen.ts`（`block` `:2666` 与 `loopBodyStmts` `:2680`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[READ_MOVED] 槽 r1 已移交`）
- **现象**：`if true { if true { r1 } else { r2 } } else { r3 }`（内层 `if` 省略末尾分号成为外层丢弃块的 `b.tail`），加分号时 `exprStmt` 传 `out = null` 通过，省分号时 `block(b, null)` 调 `rt.discard(this.gp(b.tail).code)` 而不是 `this.exprStmt(b.tail)`，使内层 `IfExpr` 走 `gp` 分配 `$r0` 并经 `rt.retBinding(r1)` 移交并立即析构 `r1`，后续读 `r1` 触发 `[READ_MOVED]`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`（`D360`）
- **修法 / 关闭条件**：`gen.ts` 中 `block(b, null)`（`:2666`）与 `loopBodyStmts`（`:2680`）在丢弃块尾时统一走 `this.exprStmt(b.tail)`，确保嵌套丢弃 `IfExpr`/`MatchExpr` 沿用 `out = null`；补运行回归用例。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 于 `T-20261202-d342-shell-implicit-move` 第 0 步审计检出；基线既有，属 `gen.ts` 独立缺陷；经 `ledger_seq.ts` 领号 `D360`）
  - → 已修，待验收线关闭（根本，2026-12-04 `agy-code`，提交 `054f8a1f`，任务 `T-20261203-controlflow-consume-fixes`：`gen.ts` `block(b, null)` 与 `loopBodyStmts` 对丢弃块尾改走 `this.exprStmt(b.tail)`；新增 `ownership_tests.ts` #20；M2 撤回变异翻红；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**（2026-12-04 `claude-acceptance` 返工复核：待验提交 `423978ff`，主控 `regress --full --with-cli` 46/46、fuzz 种子 `675988008` 健全性缺陷 0/0；首轮 8 刀 + 复核 2 刀撤回变异全部翻红，五维留出探针 17 组符合期望）

### D361

> **`val` 解构从语句级临时值派生 `UniqueMove` 借用绑定未拦且不延寿，`jrt` 触发 `[UAF]`（且壳宿主降为 `discard`）**

- **来源**：2026-12-03 `agy-code` 执行 `T-20261202-d342-shell-implicit-move` 第 0 步基线审计，基线 `bb865254` 实测复现（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D361`）
- **归属**：`compiler/src/verify/borrow_cfg/build.ts`（`patternBindStmts` `:486`）+ `compiler/src/verify/ownership_checker.ts`（`checkBind` 借用解构）+ `compiler/src/backend/js/gen.ts`（`ValStmt` 解构临时宿主寿命）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`）
- **现象**：`val (a, b) = mk_pair()`（`mk_pair() -> (Res, i64)`）或 `val (a, b) = if c { p1 } else { p2 }`：`a` 作为 `UniqueMove` 借用绑定指向语句级临时宿主，`val` 语句末 `rt.tend` 即释放该临时，下一行访问 `a` 触发 `[UAF]`；同时 `build.ts:486` 将非消费解构宿主发成普通 `ExprStmt`，在检查器里以 `dest = "discard"` 求值，导致壳宿主绕过消费检查。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`（`D361`）
- **修法 / 关闭条件**：明确并落实 `val` 借用解构作用于语句级临时值时的规范语义（静态报 `E0207` 或由 `gen.ts` 将临时宿主升级为同作用域隐式槽延长寿命），并修正 `build.ts:486` 使壳宿主按 `"value"` 校验；补正反例与运行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 于 `T-20261202-d342-shell-implicit-move` 第 0 步审计检出；基线既有，与 `D342` 根因独立；经 `ledger_seq.ts` 领号 `D361`）
  - → 已修，待验收线关闭（根本，2026-12-04 `agy-code`，提交 `054f8a1f`，任务 `T-20261203-controlflow-consume-fixes`：`borrow_cfg/build.ts` 为解构与 `guard` 宿主标 `produced: true` 并为出语句借用绑定标 `outlivesStmt: true`；`ownership_checker.ts` `checkStmtBody` 按 `"value"` 校验产值宿主、`checkBind` 对语句级临时宿主/视图报 `E0207`（同根覆盖 `guard is` 临时宿主）；新增 `E0211-N119`～`N120`、`E0207-N84`～`N87` / `P38` 与 `ownership_tests.ts` #21；M3a/M3b 撤回变异均翻红；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**（2026-12-04 `claude-acceptance` 返工复核：待验提交 `423978ff`，主控 `regress --full --with-cli` 46/46、fuzz 种子 `675988008` 健全性缺陷 0/0；首轮 8 刀 + 复核 2 刀撤回变异全部翻红，五维留出探针 17 组符合期望）

### D362

> **`CatchExpr` 擦除为栈 `dyn` 时经语句级临时 `$v` 构造胖指针，离开语句即触发 `[UAF]`**

- **来源**：2026-12-03 `agy-code` 执行 `T-20261202-d342-shell-implicit-move` 第 0 步基线审计，基线 `bb865254` 实测复现（探针 [`baseline_extra_major_repro.jn`](../tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) `D362`）
- **归属**：`compiler/src/backend/js/gen.ts`（`CatchExpr` `:4212-4213, :4229`）+ `compiler/src/verify/ownership_checker.ts`（`originOf` 对 `CatchExpr` 擦除来源）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`）
- **现象**：`val d: dyn Show = r catch _ { r2 }`（`r: Res ! MyErr`、`r2: Res`）：`gen.ts:4212-4213` 将 `r` 经 `rt.use` 复制进语句级临时 `$v`，`:4229` 对 `rt.unwrap($v)` 调 `rt.dynOf` 令胖指针借用该临时；语句结束 `$v` 释放，后续 `d.val_of()` 报 `[UAF]`；检查器未将此路径判为 `Temp_stmt` 报 `E0207`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`（`D362`）
- **修法 / 关闭条件**：对齐 `core/03 §3.4`（语句临时不可借入绑定）与 `P-25 DO-1`：要么 `gen.ts` 支持就地借用 `r` 的成功槽（零临时复制），要么检查器对 `CatchExpr` 成功边擦除记 `temp` 静态报 `E0207`；补正反例与运行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `agy-code` 于 `T-20261202-d342-shell-implicit-move` 第 0 步审计检出；基线既有，与 `D342` 根因独立；经 `ledger_seq.ts` 领号 `D362`）
  - → 已修，待验收线关闭（根本，2026-12-04 `agy-code`，提交 `054f8a1f`，任务 `T-20261203-controlflow-consume-fixes`，按用户裁定 `Q1 = A`：`gen.ts` `CatchExpr` 栈 `dyn` 擦除位对具名位置走 `rt.unwrapLoc` 就地借用，错误路径改走 `rt.copy` 并统一表达式臂尾 `armTail`，同步更新 `docs/design/specs/core/03_views_and_origin.md` §3.1 第 2 条；新增 `E0207-P39` 与 `ownership_tests.ts` #22；M4 撤回变异翻红；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**（2026-12-04 `claude-acceptance` 返工复核：待验提交 `423978ff`，主控 `regress --full --with-cli` 46/46、fuzz 种子 `675988008` 健全性缺陷 0/0；首轮 8 刀 + 复核 2 刀撤回变异全部翻红，五维留出探针 17 组符合期望）

### D363

> **控制流壳臂尾的 `*p`（`p: heap fn`）栈闭包视图绕过附录 C `R3`（`E0205`）**

- **来源**：2026-12-03 `claude-acceptance` 独立验收 `T-20261202-d342-shell-implicit-move` 时的留出探针（报告 [`2026-12-02_d342_shell_implicit_move_acceptance.md`](../tests/2026-12-02_d342_shell_implicit_move_acceptance.md)，探针 [`d363_shell_heapfn_deref_r3.jn`](../tests/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn)）；merge-base `6f7b51f4` 基线副本实测同样漏报，非本单引入
- **归属**：`compiler/src/verify/ownership_checker.ts`（`consumeInitBody` 开头的 P-28 附录 C `R3` 检查只看初始值表达式本身剥 `own` 后是否为 `deref`，不下探控制流壳臂尾）
- **运行违例**：未观测到（`jrt --unchecked` 运行通过；栈闭包视图悬垂目前未被参考执行建模）
- **现象**：顶层 `val f: fn() -> i64 = *p` 报 `E0205_STACK_CLOSURE_ESCAPE`（`E0205-N6`）；同一叶子放进壳臂尾 `val f: fn() -> i64 = if c { *p } else { *q }`，或在内层作用域 `f = if c { *p } else { g }` 把视图赋给更长寿的外层 `var`，检查器零诊断。
- **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn`（期望 `sh`、`sh_assign` 也报 `E0205`，实得仅 `top` 一条）
- **修法 / 关闭条件**：把 `R3` 判定挂到壳臂尾产值叶子上（与 `D342` 的 `evalProducedValue` 同一入口，或抽出共用叶子判定），补 `spec_corpus/E0205` 壳臂尾负例。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-03 `claude-acceptance` 于 `T-20261202-d342-shell-implicit-move` 独立验收检出；基线既有，与 `D342` 根因独立；经 `ledger_seq.ts` 领号 `D363`）
  - → 已修，待验收线关闭（根本，2026-12-04 `agy-code`，提交 `054f8a1f`，任务 `T-20261203-controlflow-consume-fixes` 连带修复：`ownership_checker.ts` `consumeInitBody` 调用 `checkStoredHeapFnDeref(expr)` 沿控制流壳产值叶子检查 `*p`（`p: heap fn`）报 `E0205`；新增 `E0205-N8`～`N12` / `P5` 与 `ownership_tests.ts` #22；M5 撤回变异翻红；自检通过，待独立验收）
  - → **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**（2026-12-04 `claude-acceptance` 返工复核：待验提交 `423978ff`，主控 `regress --full --with-cli` 46/46、fuzz 种子 `675988008` 健全性缺陷 0/0；首轮 8 刀 + 复核 2 刀撤回变异全部翻红，五维留出探针 17 组符合期望）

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

### D367

> **同源只读切片与 `mut` 切片作为两个形参传入同一调用，被调方元素视图 + 覆写触发 `[STALE_REF]`**

- **来源**：2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收留出探针检出（[报告](../tests/2026-12-03_builtin_prep_3_acceptance.md)，探针 `docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn`）；merge-base 基线副本（`d497e46b`）与待验提交（`ddecaa36`）同样 `check` 零诊断、`run` 报 `[STALE_REF]`
- **归属**：`compiler/src/verify/ownership_checker.ts` 调用点实参排他检查（`borrowRoots` 只按实参表达式的根绑定判 `mut×read` 冲突，不比较两个视图实参的 `Origin`）；规范侧 `core/02 §3.5`（`D233` Q1=A 允许同源多切片并存）与 §2 第 2 条调用内同根冲突口径
- **运行违例**：**是（`violation [STALE_REF]`，无 `@safe` / `@unsafe` 的纯安全代码过检后悬垂访问）**
- **现象**：`fn g(r: []Vec<i64>, mut s: []Vec<i64>) -> i64 { val ev: []i64 = r[0].as_slice(); s[0] = own e; return ev[0] }`；调用方 `val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)`。被调方内 `r`、`s` 是两个不同形参根（`in:r` / `in:s`），`P-37` 的过程内 `elemFrozen`（`in:r!ef`）不会与经 `s` 的写入相撞；调用点 `r`、`s` 是两个不同绑定，排他检查不看它们同源 `Origin = {outer}`，于是放行。直传 `g(outer.as_slice(), mut outer.as_mut_slice())` 能报 `E0106`（`as_mut_slice` 穿透），经具名切片绑定转手即漏。元素为 `i64` 等平凡值时只是别名可见，不构成内存违例；元素 `NeedsDrop`（`Vec`、`heap`、含 `drop` 的结构体）时成为悬垂。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn --fn bad`
- **修法 / 关闭条件**：需先请用户裁定调用点规则（候选：① 同一调用内 `mut` 视图实参与其他视图实参 `Origin` 重叠即报 `E0106`，可按元素 `NeedsDrop` 收窄以保活 `D233` 平凡元素多切片写法；② 被调方保守假定同类型视图形参可能别名，把 `!ef` 按类型扩散到同元素类型的 `mut` 视图形参）；落地后补正反例（含平凡元素多切片 `D233` 正例不回归）
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `claude-acceptance` 于 `T-20261202-builtin-prep-3` 独立验收检出；基线既有，与 `D335`/`D337` 过程内 `elemFrozen` 根因独立，需用户裁定调用点口径；经 `ledger_seq.ts alloc D 2` 领号 `D367`）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：随 `P-38` 拆分 `[]T`（恒只读）与 `mut []T`（独占可变）并确立双轨 `Origin`+`Loan` 独占模型与规则 0 统一祖先冲突原则，`E0106-N87` / `E0202-N135` / `E0345-N426` / `E0106-N89`～`N91` 锁定关闭，彻底移除 `!ro`/`!ef` 隐式追踪；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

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

### D369

> **`mut dyn Trait` 独占锁只锁宿主不锁独占视图绑定自身（拍平 `Origin` + 按值转发），经派生只读视图、复制、返回、闭包捕获均可绕检触发 `[STALE_REF]`**

- **来源**：2026-12-03 `claude-acceptance` 于 `T-20261203-p38-mut-slice-redteam-review` 红队评审实测检出（[P-38 附录 A §A.3 B1](../design/specs/proposal/explicit_mut_slice_proposal.md#b1独占性缺少承载者借链令牌未定义所借鉴的-mut-dyn-基线实测-6-处漏洞)，[任务日志](../log/tasks/T-20261203-p38-mut-slice-redteam-review.md)），基线 `develop` @ `62df1396` 实测复现，与 P-38 变更无关
- **归属**：`compiler/src/verify/ownership_checker.ts`（`:2670` 标识符 `originOf` 将视图直接拍平为宿主 `Origin`、`:3462` `exclusiveHit` 仅按宿主命中、闭包捕获与 `FlowImpl` 映射均拍平）+ 规范 [`core/03 §3.1`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 第 2 条（L123 规定源已是 `mut dyn` 时“按值转发胖指针，不叠加 `PlaceRoot(d)`”）
- **运行违例**：**是（`violation [STALE_REF]`，4 个探针 `Q01`/`Q01c`/`Q04`/`Q05` 在无 `@safe`/`@unsafe` 的纯安全代码中零诊断过检后悬垂访问；`Q01d` 并发双独占写因无释放暂未被 `jrt` 检出）**
- **现象**：以 `val d: mut dyn Tw = outer` 为起点的 5 条通道全部 `jenny check` 零诊断：
  1. `Q01c`（单独占视图派生只读视图后立即写）：`val ev = d.peek(); d.wipe(); ev[0]` → `[STALE_REF]`；
  2. `Q01`（复制 `mut dyn` 绑定）：`val d2: mut dyn Tw = d; val ev = d.peek(); d2.wipe(); ev[0]` → `[STALE_REF]`；
  3. `Q01d`（两个同源 `mut dyn` 并发写）：`val d2: mut dyn Tw = d; d.wipe(); d2.wipe()` → 违例存在但无释放，`jrt` 静默通过；
  4. `Q04`（经函数返回拍平转发）：`fn pass(d: mut dyn Tw) -> mut dyn Tw { return d }; val d2 = pass(mut d); val ev = d2.peek(); d.wipe(); ev[0]` → `[STALE_REF]`；
  5. `Q05`（经闭包捕获拍平转发）：`val cb = fn[d]() -> i64 { return d.wipe() }; val ev = d.peek(); cb(); ev[0]` → `[STALE_REF]`。
- **复现**：`bash docs/tests/2026-12-03_p38_review_probes/run_probes.sh .`（其中 `Q01`/`Q01c`/`Q01d`/`Q04`/`Q05` 对应上述 5 条通道）
- **修法 / 关闭条件**：随 `P-38`（`P38-Q9`）引入借链令牌 `loan:x@seq` 与独占视图完整流向分类表，将 `core/03 §3.1` 第 2 条 `mut dyn`“按值转发”改为独占重借，并在 `FlowImpl`/`FlowContract` 记录形参重借边；落地后 `Q01`/`Q01c`/`Q01d`/`Q04`/`Q05` 全部由 `jenny check` 报 `E0106`/`E0202`（同时 `P38-2` 落地 `jrt` 独占标签栈检出 `Q01d` 类运行期违例）
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `claude-acceptance` 于 `T-20261203-p38-mut-slice-redteam-review` 检出，基线既有；2026-12-04 `agy-code` 按 `ledger_seq.ts alloc D 2 --task T-20261204-p38-v2-revision` 领号登记 `D369`，拟随 `P-38` `P38-Q9` 同批根治）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：落地带唯一 `Binding.seq` 的借链令牌 `loan:<name>@<seq>#<gen>`、`Loan` 轨 16 类流向、`FlowImpl`/`FlowSummary` v2 `reborrowRet`/`reborrowDests` 与无 `FlowImpl` 全视图保守重借，`E0106-N88`（`Q05`）、`E0202-N136`（`Q01c`）、`E0202-N137`（`Q01`/`Q01d`）、`E0202-N138`（`Q04`）、`E0202-N139`（`C-B1`）、`E0202-N140`～`N142` 全部检出并通过撤回变异 M1/M3；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

### D370

> **`mut dyn Trait` 作为泛型实参代入只读泛型形参 `U` 时可被合法多用复制出并发独占视图，触发 `[STALE_REF]`**

- **来源**：2026-12-03 `claude-acceptance` 于 `T-20261203-p38-mut-slice-redteam-review` 红队评审实测检出（[P-38 附录 A §A.3 B2](../design/specs/proposal/explicit_mut_slice_proposal.md#b2写权随类型走--泛型替换--在只读形参位上复制出多份独占视图)，[任务日志](../log/tasks/T-20261203-p38-mut-slice-redteam-review.md)），基线 `develop` @ `62df1396` 实测复现，与 P-38 变更无关
- **归属**：`compiler/src/verify/decl_check/`（泛型类型实参实例化未禁止 `IsExclusiveView`）+ 规范 [`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 泛型实参隐式约束
- **运行违例**：**是（`violation [STALE_REF]`，探针 `Q02` 与 `Q11` 均在纯安全代码中零诊断过检后悬垂访问）**
- **现象**：泛型函数体对不透明形参 `u: U` 按“只读借用任意多次皆合法”检查（如 `fn twice<U>(f: fn(U, U) -> i64, u: U) -> i64 { return f(u, u) }` 或 `fn id<U>(x: U) -> U { return x }`）；而 `mut dyn Trait` 的写权随类型携带，实例化 `U = mut dyn Tw`（隐式推断或显式 `id<mut dyn Tm>(d)`，`Q08` 实测可解析并实例化）后，单次调用复制出两份并发可写的 `mut dyn Tw`：`both(a, b)` 内 `val ev = a.peek(); b.wipe(); ev[0]` 触发 `[STALE_REF]`。
- **复现**：`bash docs/tests/2026-12-03_p38_review_probes/run_probes.sh .`（探针 `Q02_mutdyn_generic_dup.jn`、`Q08_generic_explicit_mut_arg.jn`、`Q11_generic_id_mutdyn.jn`）
- **修法 / 关闭条件**：随 `P-38`（`P38-Q10`）确立泛型类型实参隐式约束 `¬IsExclusiveView`（禁止 `mut []T` 与 `mut dyn Trait` 作为泛型类型实参，含隐式推断与显式尖括号，统一报 `E0515`；`fn(mut []T)` / `fn(mut dyn Tr)` 函数类型形参位不受限）；落地后 `Q02`、`Q08`、`Q11` 均报 `E0515`
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-03 `claude-acceptance` 于 `T-20261203-p38-mut-slice-redteam-review` 检出，基线既有；2026-12-04 `agy-code` 按 `ledger_seq.ts alloc D 2 --task T-20261204-p38-v2-revision` 领号登记 `D370`，拟随 `P-38` `P38-Q10` 同批根治）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：在 `sema/predicates.ts` 新增 `isExclusiveViewType`（含元组/可空/结果结构传染），在 `decl_check` 全部泛型类型实参入口强制隐式约束 `¬IsExclusiveView`（`E0515`），由 `E0515-N80`（`Q08`）、`E0515-N81`（`Q02`/`Q11`）、`E0515-N82`～`N85` 锁定并通过撤回变异 M2；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

### D371

> **`arena(mut) []i64.get_mut()?` 派生的守卫视图 `m` 在分支内经 `val _ = own m` 移交后，分支外继续使用检查器零诊断放行，运行期触发 `[READ_MOVED]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261203-jrt-fault-teardown-fixes` 实施期常规档新种子 fuzz（`seed=675988000`，种子 `E0325/E0325-P2.jn` 经「分支内新绑定（只在分支内用）」变异）；在基准 `6b248469` 导出副本 1:1 复现（`verdict=accepted`，`bad=violation [READ_MOVED]`）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`[]i64` 按视图分类，未对 `val _ = own m` 或 `arena(mut) []T.get_mut()?` 守卫绑定标记 `moved` / 拒绝 `own`）+ `compiler/src/backend/js/gen.ts`（`OwnExpr` 发射 `rt.take(m)` 置 `m` 为 `moved`）
- **运行违例**：**是（`violation [READ_MOVED] 槽 m 已移交`，无 `@unsafe` 安全代码过检后触发运行期移交后复读违例）**
- **现象**：`fn good(s: arena(mut) []i64) -> void ! ArenaError { val m: []i64 = s.get_mut()?; match true { _ -> { val __bv: []i64 = own m } }; bump(mut m[0]) }`。`jenny check` 零诊断接受，`jrt` 运行至 `bump(mut m[0])` 报 `[READ_MOVED] 槽 m 已移交`。与已关 `D304`（无 `own` 拷贝重绑定 `val v = m`）根因不同。
- **复现**：`node compiler/tools/fuzz.ts --n 3000 --seed 675988000 --show 1`（基准 `6b248469` 与本单均 1:1 复现同一最小样本）
- **修法 / 关闭条件**：统一 `ownership_checker.ts` 与 `gen.ts` 对视图绑定（含 `arena` 守卫视图）施加 `own` 的语义（静态拒绝 `E0211`/`E0201` 或标记 `moved` 拦住后续复读），补正反例语料与执行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261203-jrt-fault-teardown-fixes` 实施期常规档新种子 fuzz 检出；基准 `6b248469` 1:1 复现，与 `D352`～`D358` 根因独立；经 `ledger_seq.ts alloc D 1` 领号 `D371`）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：`gen.ts` `OwnExpr` 改用与检查器同源的 `isViewType ∧ ¬needsDropType` 谓词对纯视图发射 `rt.use` 而非 `rt.take`（对齐 `D114`/`P38-Q15` `W0203` 空操作），并完成 `gc_roots.ts:705`、`gc_guards.ts`、`arena_elide.ts` 全链路审计对齐；由 `W0203-N8` 与 `exec_tests.ts` D371 端到端回归（含 arena 守卫、`as_mut_slice`、`[]T`、`str`、`own` 形参、`for own` 与 `ViewGc` stress）锁定并通过撤回变异 M6；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

### D372

> **非 `gc` 宿主位置上的 `gc? T` / `gc? fn` `.take()` 被按 `gc` 载荷方法调用降级，检查器接受而 `jrt` 报 `illtyped`**

- **来源**：2026-12-04 `claude-acceptance` 于 `T-20261203-jrt-fault-teardown-fixes` 独立验收五维留出探针检出（[报告](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)，探针 [`H05_gc_fn_take.jn`、`H05b_nullable_take_cmp.jn`、`H05c_gc_t_take_paths.jn`](../tests/2026-12-03_jrt_fault_teardown_fixes_probes/)）；merge-base 基线 `50757e0e` 导出副本 1:1 复现，非本单引入
- **归属**：`compiler/src/backend/js/gen.ts` 方法调用降级——接收者静态类型为 `gc? X`、方法为可空内建 `take` 时，局部与普通结构体字段位置先发 `rt.gcRefVal(<位置>)` 解引用、再对**值**发 `rt.gcEnterMethodGuard` + `rt.call(值, "take")`，落到 `gc` 载荷方法分派（`gc fn` 走 `dispatchGcRefBuiltin` 因 `isLoc(recv)` 为假抛 `TypeConfusion`，`gc T` 走记录方法表报“未定义的方法 rec.take”，空值时 `gcRefVal` 内部报错）；经 `gc` 宿主字段的路径（`gc_guards.ts` Case A，`rt.subLoc(rt.gcPlaceLoc(c), "cb")`）以位置到达，不受影响
- **运行违例**：**是（类型健全性缺陷：`jenny check` 零诊断接受，`jrt` 报 `illtyped`）**
- **现象**：
  1. `var f: gc? fn() -> i64 = new gc fn() -> i64 { return 3 }; val t = f.take()` → `illtyped：jrt：gc fn 上没有内建方法 take`；
  2. `struct Plain { cb: gc? fn() -> i64 }`，`p.cb.take()` → 同上；
  3. `var n: gc? Node = new gc Node { v: 3 }; n.take()` 与普通结构体字段 `p.n.take()` → `illtyped：jrt：未定义的方法 rec.take`；
  4. `var f: gc? fn() -> i64 = null; f.take()` → `illtyped：jrt：gcRefVal 期望 gc 引用，得到 null`；
  5. 对照：`heap? fn` 局部 `.take()` 正常；`gc` 宿主字段 `c.cb.take()`（`D357` 已修路径）与 `c.n.take()` 正常。
- **与 `D357` 的关系**：`D357` 的根因是 `jrt` `gc fn` 内建分派未承接 `.take()`（`gc` 宿主路径），本单已修；本条是 `gen.ts` 对非 `gc` 宿主的 `gc?` 接收者按载荷自动解引用的降级问题，`gc? T`（与 `fn` 无关）同样复现，根因独立。本单为 `D357` 新增的 `gcEnterMethodGuard` `take → Reserve` 分支目前只在本条的失败路径上可达（撤回该分支 `E20` 仍全绿），修本条时一并锁定
- **复现**：`bash docs/tests/2026-12-03_jrt_fault_teardown_fixes_probes/run_probes.sh <compiler 绝对路径>`（`H05` / `H05b` / `H05c` 段）
- **修法 / 关闭条件**：方法调用降级在接收者为 `gc?` 可空位置且方法为 `Nullable` 内建（`take` 等）时按位置（`Loc`）走可空方法，不做载荷自动解引用；局部、普通字段、`gc` 宿主字段三类位置 × `gc? T` / `gc? fn` × 空/非空 补 `E20` 执行回归，并锁定 `gcEnterMethodGuard` `take` 分支
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `claude-acceptance` 于 `T-20261203-jrt-fault-teardown-fixes` 独立验收留出探针检出；merge-base 基线 `50757e0e` 1:1 复现，与本单 `D352`～`D358` 根因独立；经 `ledger_seq.ts alloc D 1 --task T-20261203-jrt-fault-teardown-fixes` 领号）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`gc_guards.ts` Case A 对 `TypeNullable.take()` 无条件置 `handledAsMethod = true` 阻止滑入 Case B；`H05`/`H05b`/`H05c` 100% 通过，补 `E20` #192 12 格+嵌套矩阵与 `--unchecked` `dyn_take` 及 `E18` #144 锁定 `gcEnterMethodGuard` 三处 `take → Reserve` 分支，撤回变异 M1/M1b 全红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D373

> **`while` 模式匹配条件提前 `rt.tend` 销毁临时被测宿主（且漏发 `rt.consumeMatchHost`），触发 `[UAF]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计，基线 `b76fa84e` 实测复现（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D373a`/`b`/`c`）
- **归属**：`compiler/src/backend/js/gen.ts`（`whileStmt` `:3139, :3144, :3158`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`）
- **现象**：
  1. `while mk_opt() is some(a) { ... }`（`D373a`）与 `while mk_opt() is some(own a) { ... }`（`D373b`）：`gen.ts:3139` 在 `this.declareMatches`（`:3144`）与循环体之前执行 `rt.tend(m, st)`，直接销毁 `mk_opt()` 临时槽，导致绑定声明与读取立即 `[UAF]`；且 `IsTestExpr` 分支在 `hasOwnBinding` 时未发 `rt.consumeMatchHost`；
  2. `while true && (mk(), one()) is (a, _) { ... }`（`D373c`）：`gen.ts:3158` 在 `loopBodyStmts`（`:3160`）之前执行 `rt.tend(m, st)`，循环体读借用绑定 `a` 报 `[UAF]`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（`D373a`/`b`/`c`）
- **修法 / 关闭条件**：梳理 `while ... is ...` / `&&` 条件临时寿命与 `core/02 §3.4` 第 9 条（普通 `while` 条件临时每轮后析构）边界，在含模式绑定时将临时清理移至本轮作用域出口（含 `break`/`continue` 展开），补齐 `rt.consumeMatchHost` 与运行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计检出；基线 `b76fa84e` 复现，与 `D359`～`D362` 根因独立；经 `ledger_seq.ts alloc D 3 --task T-20261203-controlflow-consume-fixes` 领号 `D373`）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`gen.ts` `whileStmt`/`seqCond` 区分含绑定（双层作用域延寿 + `rt.consumeMatchHost` + `unwindTo` LIFO 清理）与无绑定（条件末 `rt.tend`，对齐 `core/02 §3.4` 第 9 条）；拆分正例探针 `d373_d374b_d375_pos_repro.jn` 与 `E20` #193（含嵌套带标签 `break`/`continue`、`return`、`raise`/`?` 与故障拆除）全绿，M2 撤回变红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D374

> **`T?` 可选链 `OptChainExpr` 浅复制 `UniqueMove` 字段触发 `[DOUBLE_DROP]`，且临时宿主未入 `rt.tmp` 触发 `[LEAK]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计，基线 `b76fa84e` 实测复现（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D374a`/`b`）
- **归属**：`compiler/src/backend/js/gen.ts`（`OptChainExpr` `:4213-4219`）+ `compiler/runtime/jrt.ts`（`optChain` `:4783-4786`）+ `compiler/src/verify/ownership_checker.ts`（`field` `optional === true`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[DOUBLE_DROP]` / `[LEAK]`）
- **现象**：
  1. `peek_opt(w?.r)`（`w: Wrap?`、`r: Res` 为 `UniqueMove` 字段，`D374a`）：`check` 零诊断放行，`jrt.optChain` 调用 `this.use(this.subLoc(p, name))` 浅复制 `UniqueMove` 字段为右值后被实参位封装进 `rt.tmp` 析构，退出时宿主 `w` 再次析构 `r` 报 `[DOUBLE_DROP]`；
  2. `mk_wrap()?.n`（`mk_wrap() -> Wrap?`，`D374b`）：`gen.ts:4214` 对 `e.target` 调 `this.gp(e.target).code` 而非 `this.gplace(e.target)`，未把临时宿主注册到 `rt.tmp`，测试结束报 `[LEAK] box ? 结束时仍存活`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（`D374a`/`b`）
- **修法 / 关闭条件**：`gen.ts:4214` 改经 `this.gplace(e.target)` 托管临时宿主生命周期；明确并落实 `T?` 可选链读 `UniqueMove` 字段在只读实参位的语义（静态拒 `E0211` 或支持不复制的只读位置传递），补正反例与执行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计检出；基线 `b76fa84e` 复现，与 `D359`～`D362` 根因独立；经 `ledger_seq.ts alloc D 3 --task T-20261203-controlflow-consume-fixes` 领号 `D374`）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：按用户 Q1 拍板方案 A2，在 `ownership_checker.ts` 对最外层结果为 `UniqueMove` 的 `T?` 可选链一律报 `E0211`，多跳链终点非 `UniqueMove`（如 `w?.r?.n`、`mk_wrap()?.r?.n`）经 `gen.ts` `gplace(root)` + `jrt.ts` `optChainPath` 零拷贝下钻且消除临时宿主泄漏；补 `E0211-N125/N126/N127`、`E0211-P29`、`E20` #194 及拆分探针 `d374a_neg_repro.jn` / `d373_d374b_d375_pos_repro.jn`，M3a/M3b 撤回全红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D375

> **带初值的 `heap fn` `own` 捕获（`new heap fn[own x = r]()`）在 `gen.ts:2323` 走 `rt.use` 复制而非 `rt.take` 移交，触发 `[DOUBLE_DROP]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计，基线 `b76fa84e` 实测复现（探针 [`step0_new_majors_repro.jn`](../tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) `D375`）
- **归属**：`compiler/src/backend/js/gen.ts`（`closure` `:2320-2329`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[DOUBLE_DROP]`）
- **现象**：`val r: Res = mk(); val f: heap fn() -> i64 = new heap fn[own x = r]() -> i64 { return peek(x) }`：检查器正确将 `r` 置 `moved`，但 `gen.ts:2322-2323` 在 `c.init !== null` 时调 `this.gv(c.init)`（发射 `rt.use(r)` 浅复制）而非 `rt.take(this.gplace(c.init))`（及清 GC 根），导致 `r` 未置 `moved`、作用域出口与闭包析构双重释放堆块，触发 `[DOUBLE_DROP]`。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（`D375`）
- **修法 / 关闭条件**：`gen.ts:2322-2329` 在 `c.mode === "own"` 且 `c.init !== null` 时，若 `c.init` 求值返回位置（`isPlace`）且非 `OwnExpr`，统一走 `rt.take` 移交并清理对应 GC 影子/复合根（对齐无初值 `own x` 分支与 `D277`），补运行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261203-controlflow-consume-fixes` 第 0 步全 `BcExpr` 审计检出；基线 `b76fa84e` 复现，与 `D359`～`D362` 根因独立；经 `ledger_seq.ts alloc D 3 --task T-20261203-controlflow-consume-fixes` 领号 `D375`）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`gen.ts` 闭包带初值 `own` 捕获仅对位置型初值（`IdentExpr`/`SelfExpr`/`FieldExpr`/`IndexExpr`/`*p`）包 `OwnExpr` 走 `rt.take`（右值初值保持 `gv`），`gc_roots.ts` 补齐 `IdentExpr`/`SelfExpr` 置空点；补 `E0214-N11`/`E0214-P4`、`E20` #195（含 `heap fn` / `gc fn` stress）与 `d373_d374b_d375_pos_repro.jn`，M4 撤回变红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D376

> **元组解构借用绑定搭配右部 `own` 移交（`val (c, d) = own tmp`）致借用指向语句末即销毁的临时宿主，`check` 零诊断、`jrt` 触发 `[UAF]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` 新种子 fuzz（`seed=180747001`，种子 `E0207/E0207-P38.jn` 经「加上 own」变异；`origin/develop` 基线 1:1 复现）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`val` / `guard` 解构借用绑定对 `own <place>` 临时宿主漏报 `E0207`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[UAF] 位置 <临时> 的存储已释放`）
- **现象**：`val tmp: (Res, i64) = mk_pair(); val (c, d) = own tmp; return peek(c) + d`：`c` 是借用模式绑定（未写 `own`），而右值 `own tmp` 把 `tmp` 移入语句级临时槽并在分号处释放，检查器未将 `own tmp` 视作语句级临时宿主报 `E0207`（或要求 `own c`），导致 `peek(c)` 触发 `[UAF]`；`origin/develop` 基线完全同现象复现。
- **复现**：最小复现 `struct Res { p: heap i64 }; fn mk() -> Res { return Res { p: new heap 42 } }; fn mk_pair() -> (Res, i64) { return (mk(), 1) }; fn peek(r: Res) -> i64 { return *r.p }; pub fn good() -> i64 { val tmp: (Res, i64) = mk_pair(); val (c, d) = own tmp; return peek(c) + d }`
- **修法 / 关闭条件**：在 `ownership_checker.ts` 解构借用绑定判定中将 `own <place>` 视作语句级临时宿主（同调用返回值 `mk_pair()` 一致，无 `own` 模式绑定时拒收 `E0207`），补正反例与运行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` fuzz `seed=180747001` 检出；`origin/develop` 基线 1:1 复现，与 `P-38` 切片/独占视图根因独立；经 `ledger_seq.ts alloc D 1 --task T-20261204-p38-1-mut-slice-core` 领号 `D376`）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`ownership_checker.ts` `placeRoots` 在 `cur.kind === "own"` 且 `ownMoves(cur.inner)` 为真时返回 `["temp"]`，统一拦截 `val (c, d) = own tmp` 与 `guard (own opt) is some(x)` 借用临时宿主（`E0207`）；补 `E0207-N89`/`E0207-N90`/`E0207-P40`，M5 撤回变红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D377

> **只读 `gc` 句柄形参上 `own c` 传给 `<T: SharedValue>` 时 `gen.ts` 走 `rt.take` 置 `moved` 且未清复合根，触发 `[GC_AUDIT_DANGLING_ROOT]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` 新种子 fuzz（`seed=180747003`，种子 `W0308/W0308-N16.jn` 经「实参模态 → own」变异；`origin/develop` 基线 1:1 复现）
- **归属**：`compiler/src/backend/js/gen.ts`（`OwnExpr` 对只读 `gc` 句柄 / `SharedValue` 未按 `rt.use` 复制而是发射 `rt.take`）与 `compiler/src/backend/lower/gc_roots.ts`
- **运行违例**：**是**（GC 审计缺陷，`check` 零诊断放行；`jrt --gc-audit=stress` 报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #4(stack_local:<驱动持有 c>) 宿主槽 <驱动持有 c> 已移交（moved），但 trace_fn 仍返回 1 条残留强边`）
- **现象**：`fn wire(c: gc Ctrl) -> void { c.on_ev = make_cb(own c) }`（`make_cb<T: SharedValue>(c: T)`）：`gc Ctrl` 属 `SharedValue`，`own c` 在语义层不移交只读形参，但 `gen.ts` `OwnExpr` 仍发射 `rt.take(c)` 将驱动侧槽标记为 `moved` 且未同步清理根登记，导致 `stress` 审计报残留强边；`origin/develop` 基线 1:1 同现象复现。
- **复现**：`struct Ctrl { on_ev: gc? fn() -> void = null }; fn make_cb<T: SharedValue>(c: T) -> gc fn() -> void { return new gc fn[copy c]() -> void { return } }; fn wire(c: gc Ctrl) -> void { c.on_ev = make_cb(own c) }`（`run.ts` `drive(..., { gcAudit: "stress" })`）
- **修法 / 关闭条件**：统一对齐 `OwnExpr` 对 `SharedValue`（含 `gc T` / `gc fn`）的语义与 `gen.ts` 降级（对不移交的 `Copy`/`SharedValue` `own` 统一发射 `rt.use` 而非 `rt.take`，或禁止对只读 `gc` 形参写 `own`），补 `--gc-audit=stress` 回归。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-04 `agy-code` 于 `T-20261204-p38-1-mut-slice-core` 实施期 `--gc-audit=stress` fuzz `seed=180747003` 检出；`origin/develop` 基线 1:1 复现，与 `P-38` 切片/独占视图根因独立；经 `ledger_seq.ts alloc D 1 --task T-20261204-p38-1-mut-slice-core` 领号 `D377`）
  - → **事实核正与已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：第 0 步实测核正原卡片误读——基线 `jenny check` 已按 `core/02 §3.1` 第 4 条对 `make_cb(own c)` 报 `E0211` 拒绝（非“零诊断放行”），复现种子实为 `seed=180747009`（`180747003` 因语料扩充种子偏移不再命中）；审计缺陷根因为 `gen.ts` `OwnExpr`（及闭包无初值 `own` 捕获）对借入形参仅清本帧影子槽而未对 `rt.place(c)` 底层宿主槽调 `J.compUnlinkIfMoved`，已改为无条件调用 `J.compUnlinkIfMoved` 并在 `jrt.ts` 新增 `gcClearMovedCellRoot` 同步清理外层/驱动宿主根；补 `E0211-N128` 与 `E20` #196（含被拒程序 `stress` 驱动与合法 `own c: gc Ctrl` `stress` 正例），`seed=180747009` `stress` 实测 0 审计缺陷，M6 撤回变红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D378

> **`E0106` / `E0202` 诊断与修复建议引导将独占视图放入不存在的裸块语句 `{ ... }`（关联 `P38-Q14`）**

- **来源**：2026-12-04 `T-20261204-p38-2-jrt-oracle-and-formal` 第 0 步核对补充（`claude-acceptance`）
- **归属**：`compiler/src/verify/ownership_checker.ts`（`:140`、`142`、`3357`、`3668`）
- **运行违例**：否（仅诊断文案 / AI 自愈引导失真；不触发内存违例）
- **现象**：`ownership_checker.ts` 的 `E0106_READONLY_PARAM_MUTATION`（`:140`）、`E0202_VIEW_INVALIDATION`（`:142`）修复建议及冻结/独占借用报错消息（`:3357`、`:3668`）均建议用户“将独占视图/绑定放入内层块 `{ ... }`”以提前结束借用；而 Jenny 现行文法无独立块语句（写裸 `{ ... }` 立即报 `E0105`），会导致用户或 AI 编排自愈环按建议修改后坠入语法错误（`P38-Q14` 拍板暂不新增块语句，编码知识包已先改为优先推荐行内临时传参 `sort(v.as_mut_slice())` 或抽成小函数）。
- **复现**：任意触发 `E0106` 独占读锁或 `E0202` 视图冻结的 `.jn` 文件执行 `node compiler/src/jenny.ts check <file> --ai-json`，可见 `fixRecipe` 与诊断消息含“放入内层块 `{ ... }`”。
- **修法 / 关闭条件**：将 `ownership_checker.ts` 上述 4 处文案改为推荐“行内临时值传参（如 `f(v.as_mut_slice())`）或抽成小函数缩窄独占借用作用域”，消除对不存在的裸块 `{ ... }` 的引导，并同步受影响的文案断言（如有）。
- **状态轨迹**：
  - 开放（🟡 Minor，2026-12-04 `agy-code` 按 `T-20261204-p38-2-jrt-oracle-and-formal` 第 0 步核对补充经 `ledger_seq.ts alloc D 1 --task T-20261204-p38-2-jrt-oracle-and-formal` 领号 `D378` 登记；本单按交接单 §3 不改静态检查器源码）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`ownership_checker.ts` 4 处（`E0106`/`E0202` `fixRecipe` 与冻结/独占借用正文）全部改为推荐行内临时传参或抽成小函数，`compiler/src/` 与 `docs/tests/` 检索“放入内层块”/裸块 `{ ... }` 0 命中，补 `E20` #197 文案断言）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

### D379

> **非 `drop` 钩子内对结构性 `SharedValue` 字段/元素写 `own`（`own b.s` / `own a[0]` / `own w.c`），检查器放行而 `jrt` 标为已移出触发 `[READ_MOVED]`**

- **来源**：2026-12-04 `agy-code` 执行 `T-20261204-wave3-final-red-majors` 第 0 步 `OwnExpr` 全分类审计检出（基线 `eb381c62` 实测，探针 [`step0_repro.jn`](../tests/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn) `D379a`/`b`/`c`）
- **归属**：`compiler/src/backend/js/gen.ts`（`OwnExpr` `:4223-4245`）
- **运行违例**：**是**（`check` 零诊断放行；`jrt` 报 `[READ_MOVED] 字段 BoxS.s 已移出` / `[READ_MOVED] 字段 [].0 已移出` / `[READ_MOVED] 字段 WrapGc.c 已移出`）
- **现象**：按 `core/02 §3.3` 第 1 条及现行正例语料 `E0214-P2.jn`，`E0214` 只约束 `UniqueMove` 结构性位置，非 `drop` 钩子内对 `SharedValue` 字段/元素（`String`、`gc T` 等）写 `own` 被检查器放行且不标记宿主或字段为 `Moved`（仅 `drop` 钩子内 `own self.f` 标记部分移出以让第 2 阶段跳过）；但 `gen.ts:4236` 无区分地发射 `rt.take(p)`，`jrt.ts:7324` 调 `moveField` 把字段/元素加入 `r.mv`，导致同函数后续再读该字段/元素触发 `[READ_MOVED]`（现有 `E0214-P2.jn` 因 `return own x.s` 后未再读 `x.s` 而未暴露）。
- **复现**：`node compiler/src/jenny.ts run docs/tests/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn`（`D379a`/`b`/`c`）
- **修法 / 关闭条件**：`gen.ts` `OwnExpr` 复用 `sema/predicates.ts` `sharedValueType` 与 `core/drop_hook.ts` `isDropHook`：当 `e.inner` 含投影（`FieldExpr` / `IndexExpr`）、类型满足 `SharedValue` 且非当前 `drop` 钩子的 `self` 字段路径时，发射 `rt.use(p, st)`（retain 复制，保持宿主存活、引用计数净零平衡）；仅 `drop` 钩子内 `own self.<field>` 继续走 `rt.take` 标记部分移出；补 `String` 字段、`[N]String` 元素、`gc T` 字段与 `drop` 钩子对照执行回归。
- **状态轨迹**：
  - 开放（🔴 Major，2026-12-04 `agy-code` 于 `T-20261204-wave3-final-red-majors` 第 0 步 `OwnExpr` 全分类审计检出；基线 `eb381c62` 1:1 复现；经 `ledger_seq.ts alloc D 1 --task T-20261204-wave3-final-red-majors` 领号 `D379`；满足 SOP §4.3 全部 4 项门槛，拟作本单连带修复项一并关闭）
  - → **已修，待独立验收**（2026-12-04 `agy-code`，`T-20261204-wave3-final-red-majors`，提交 `d73ba929`，根本解决：`gen.ts` `OwnExpr` 复用 `sema/predicates.ts` `sharedValueType`，对非 `drop` 钩子 `self` 且不跨越强 `gc` 边（跨越 `gc` 边属 `E0208`，绕检保持 `rt.take` 与 `S2.8-4` 对齐）的 `SharedValue` 投影（结构体/元组/定长数组/`Vec`/`gc` 字段/非 `drop` `own self.s`）发射 `rt.use`，`drop` 钩子内 `own self.<field>` 保持 `rt.take`；补 `E0214-P4` 与 `E20` #198（含 `stress` 审计），M7 撤回变红）
  - → **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**（2026-12-04 `claude-acceptance`：五维留出探针 + 11 刀撤回变异独立复核通过）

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

## 临时措施

按[实施 SOP](../rules/implementation_sop.md) §4.1 登记：明知是补丁、根本解法在后续某段范围内的修法。到期未退役的由验收线在报告中单列；代码对应位置须标 `// TEMP(<编号>)`，由 `tools/preflight.ts` 第 4 项自动守卫。

| 编号 | 来源 | 位置 | 做了什么 | 为什么是临时的 | 由谁替换 | 用例 | 状态 |
| :-- | :-- | :-- | :-- | :-- | :-: | :-- | :-- |
| **T15** | `T-20261128-s2-4-1-gc-gate-static`（交接单 §2.7 失败关闭） | `compiler/src/backend/js/gen.ts`（`collectGcNominalDecls` / `findRuntimeGcUsage`，代码标 `// TEMP(T15)`） | 放开 `gc` 静态门禁后，JS 后端生成期遇到运行期 `gc` 构造、类型标注或含 `gc` 字段的名义型声明（含 `dependencyInputs`）经既有 `Unsupported` 通道产出 `J.Unrunnable("gc 托管堆运行时未实现，随 S2.4-3 落地")`，同时豁免编译期 `TypeQueryExpr`（如 `sizeof<gc fn()>`） | `S2.4-1` 仅落地 `gc` 静态定型与静态规则，托管堆 `jrt` 运行时与 `KA/KB` 守卫分属 `S2.4-3` / `S2.5`，中间态须阻止 `gc` 程序静默按普通对象执行 | `S2.4-3` 落地 `gc` 托管堆运行时与代码生成后移除 `// TEMP(T15)` 守卫并切换正例执行 | `compiler/tests/runtime/exec_tests.ts`（原 #108 `TEMP(T15)` 锁死用例已随 `S2.4-3` 转为 T15 退役回归，断言 `new gc`、含 `gc` 名义型与 `sizeof<gc fn>` 均正常执行通过） | 在用（2026-11-28 `T-20261128-s2-4-1-gc-gate-static` 已落地于 `compiler/src/backend/js/gen.ts`，自检通过待独立验收；计划随 `S2.4-3` 退役） → **已验收（临时措施，报告 2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md）** → **已退役（本单，`T-20261128-s2-4-3-gc-jrt-runtime`；已删 `verify/gc/gc_runtime_guard.ts` 与 `gen.ts` 全部 `// TEMP(T15)` 守卫，落地 `runtime/gc_rt.ts` + `jrt.ts` / `gen.ts` / `run.ts` 托管堆运行时，自检通过待独立验收）** → **已验收（退役，报告 2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md）** |
| **T16** | `T-20261128-s2-4-3-gc-jrt-runtime`（Wave 2 拆分过渡窗口 1：KA/KB 守卫归 `S2.5`） | `compiler/runtime/gc_rt.ts` `gcPlaceLoc` 与 `compiler/src/backend/js/gen.ts` `forStmt` §8.4 分支（代码标 `// TEMP(T16)`） | 经 `gc` 路径的只读/可变借用与 `UniqueMove` 元素 `for` 槽位借用在 `S2.4-3` 期不登记 `KA/KB` 隐式借用守卫，由 `gcCheckAlive` / 底层 `Cell.dead` 对已销毁对象兜底报 `UAF` / `STALE_REF` | 按 Wave 2 拆分，`KA/KB` 隐式守卫、`RUNTIME_BORROW_VIOLATION` 与 `T05`–`T07`/`T13`–`T14`/`T16`–`T20` 10 条守卫轨迹归 `S2.5`；窗口期允许合法程序运行且保证悬垂必报 `UAF`/`STALE_REF` 而非静默读脏数据 | `S2.5` 落地 `KA/KB` 隐式借用守卫与 10 条守卫轨迹后删除 `// TEMP(T16)`，并将锁死探针切换为写处即报 `RUNTIME_BORROW_VIOLATION` | `compiler/tests/runtime/exec_tests.ts`（#112 窗口 1a `t16_window1a_alias_clear.jn` 与窗口 1b `t16_window1b_for_unique_clear.jn`，已随 `S2.5` 改为零静态诊断并断言运行期写检查点/写登记报 `RUNTIME_BORROW_VIOLATION`） | 在用（2026-11-28 `T-20261128-s2-4-3-gc-jrt-runtime` 已落地于 `gc_rt.ts` / `gen.ts`，自检通过待独立验收；计划随 `S2.5` 退役） → **已验收（临时措施，报告 2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md）** → **已退役（本单，`T-20261128-s2-5-gc-ka-kb-guards`；已删 `gc_rt.ts` 与 `gen.ts` 全部 `// TEMP(T16)`，落地 `KA/KB` 访问侧表、全写路径检查点、§8.4 `UniqueMove` `for` 读登记与 20/20 轨迹回放，两条探针已切换为断言 `RUNTIME_BORROW_VIOLATION`，自检通过待独立验收）** → **已验收（根本，报告 2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md）** |
| **T17** | `T-20261128-s2-4-3-gc-jrt-runtime`（Wave 2 拆分过渡窗口 2：后备追踪与域结束第 2～7 步归 `S2.7`） | `compiler/runtime/gc_rt.ts` `endGcDomain` 与 `compiler/src/backend/js/run.ts` `runOneInner`（代码标 `// TEMP(T17)`） | 正常域结束执行 `pending_free` 排空与残余存活 `gc` 对象检出；若存在残余强环对象，`runOneInner` 显式归 `TestOutcome.kind = "fail"`（提示残余对象与 `S2.7`，不归 `leak` 且不静默通过）并封闭域 | 按 Wave 2 拆分，shadow frame 扫描、`trace_fn`/`detach_fn`、后备标记清除与完整域结束第 2～7 步归 `S2.6`/`S2.7`；窗口期防止强引用环静默泄漏或跨 test 残留 | `S2.7` 落地后备追踪与同步域结束第 2～7 步后删除 `// TEMP(T17)`，切换为 `GC_CYCLE_LEAK_DETECTED` 轻微事件 + 完整环回收 | `compiler/tests/runtime/exec_tests.ts`（#112 窗口 2 `t17_window2_cycle.jn`，断言 2 节点强环正常返回归 `fail` 含“残余”与 `S2.7`）与 `compiler/tests/runtime/jrt_tests.ts`（#105 残余强环与关域跨 test `UAF` 断言） | 在用（2026-11-28 `T-20261128-s2-4-3-gc-jrt-runtime` 已落地于 `gc_rt.ts` / `run.ts`，自检通过待独立验收；计划随 `S2.7` 退役） → **已验收（临时措施，报告 2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md）** → **已退役（本单，`S2.7-2`，`T-20261201-s2-7-2-domain-end`；已删除 `gc_rt.ts`/`run.ts` 全部 `// TEMP(T17)` 段及残余判失败逻辑，`git grep "TEMP(T17)" compiler/` 0 命中，切换为完整同步域结束第 2～7 步与 `rc_only` 第 5 步 `GC_CYCLE_LEAK_DETECTED` + `--strict-gc-cycles`，`K7` 16/16 与 35 号 `M5` 8 条 `A13-R` 全绿，待独立验收）** → **已验收（根本，报告 2026-12-01_s2_7_2_domain_end_acceptance_rework.md）** |
| **T12** | `T-20261119-p31-2`（`31f9f3b6`） | `decl_check/bounds.ts` `satisfiesTrait` 中的 `TypeTuple` 分支（代码标 `// TEMP(T12)`） | 匿名元组 `(T1, ..., Tn)` 按分量递归判 `Eq`/`Ord`/`Hash`/`Default`/`Clone` | 匿名元组是可变参数构造器，当前 `scalars.jni` 尚无 `Tuple<...T>` 声明，暂无法走 `BASE_BUILTIN_INDEX.traitImpls` | `P-29` 将 `Tuple<...T>` 的 5 个 `impl` 块并入 `scalars.jni` 后删除本分支 | 既有元组 `Eq`/`Ord`/`Hash` 语料与 `T25` | 在用（2026-11-19 验收线核对属实：`bounds.ts` 标 `TEMP(T12)`；随 `P-29` 退役） → 2026-11-23 用户裁定：转为正式规则（元组按分量归纳满足 `Eq` / `Ord` / `Hash` / `Default` / `Clone`，写进 next/01 §1.2），随 P-29 第一步去掉 `TEMP(T12)` 标记并退役本条（P-29 附录 E 第 3 项） → **已转正退役（本单，`T-20261126-p29-tuple-step1`；按分量归纳写入 `next/01 §1.2`，已删 `bounds.ts` `// TEMP(T12)` 标记与 8 元上限，补 `E0515-P41`，待独立验收）** → **已验收（转正退役，报告 2026-11-26_p29_tuple_step1_acceptance_rework2.md）** |
| **T14** | `T-20261125-s2-3-2a-arena-jrt-runtime`（第 0 步返工预登记，决策 Q1 A5(ii)） | `compiler/runtime/arena_rt.ts` `arenaNew` 的 `cap < 0` 分支（代码标 `// TEMP(T14)`） | `BumpArena.new(cap: isize)` 传入 `cap < 0` 时先按失败关闭抛 `Fault("OUT_OF_MEMORY")`，不静默吞负值 | 对应规范缺口 [`G-37`](./spec_gap_ledger.md)（`next/04 §3.4` 与 `arena.jni` 未定义负 `cap` 处置），用户尚未裁定，验收线与实施方均不得代为定规 | 用户裁定 `G-37` 后按拍板结果（定故障码 / 钳位 / 改签名为 `usize`）同步规范与 `arena_rt.ts`，并删除 `// TEMP(T14)` | 仅 `jrt_tests.ts` 内部临时失败关闭自检（**不写任何把负 `cap` 行为锁死为规范的语料**） | 预登记（2026-11-25 `S2.3-2a` 第 0 步返工，决策 Q1 批准按失败关闭临时措施落地；随 `G-37` 裁定退役） → 在用（2026-11-25 `T-20261125-s2-3-2a-arena-jrt-runtime` 已落地于 `compiler/runtime/arena_rt.ts:324`，仅 `jrt_tests.ts` 内部自检覆盖，未写规范语料，自检通过待独立验收） → **已验收（临时措施，报告 2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md）** → 2026-11-26 `G-37` 已拍板（负 `cap` 报统一故障 `BAD_LENGTH`），随 `T-20261126-builtin-size-index-faults` 退役 → **已退役（本单，`T-20261126-builtin-size-index-faults`；已删 `arena_rt.ts` `// TEMP(T14)`，统一经 `checkBuiltinPreconditions` 报 `BAD_LENGTH`，待独立验收）** → **已验收（退役，报告 2026-11-26_builtin_size_index_faults_acceptance_rework.md）** |
| **T18** | `T-20261201-s2-6-2a-lower-layer`（`S2.6-2a → S2.6-3` 过渡窗口：交接单 §2.2） | `compiler/src/backend/js/gen.ts` 11 个旧分析方法（`asStrongGcForProjection` / `peelLastGcEdge` / `peelGcForIter` / `peelGcForPrefix` / `resolveMethodSelfMode` / `findTraitNamesMethodSelfMode` / `advanceLValueTy` / `peelLastGcEdgeInLValue` / `isNarrowPlacePath` / `extractGcNarrowTarget` / `closureHasGcBorrowCaptures`）与 `compiler/src/backend/lower/gc_guards.ts` 文件头（代码标 `// TEMP(T18)`） | `S2.6-2a` 将 11 个纯分析型 `O` 定位与方法 `self` 模态判定函数原样迁入 `backend/lower/gc_guards.ts` 供共用降级层消费，`gen.ts` 暂保留原 11 个私有方法副本不动以保证 `S2.6-2a` 与 `S2.6-2b` 并行零耦合 | 按 `S2.6` 四单拆分，`S2.6-2a` 不改 `gen.ts` 代码逻辑，使 `O` 定位逻辑在 `S2.6-2a` 与 `S2.6-3` 之间短暂并存两份 | `S2.6-3` 让 `gen.ts` 改读 `LoweredGcProgram.guardSites` 并删除 `gen.ts` 11 个旧副本与全部 `// TEMP(T18)` 注释 | `compiler/tests/lower/gc_lower_tests.ts`（`E44` 守卫点位断言与 `S2.5` 对照）与 `E20` 既有 `S2.5` 守卫用例 | 在用（2026-12-01 `T-20261201-s2-6-2a-lower-layer` 已落地于 `lower/gc_guards.ts` 与 `gen.ts` 11 处注释，自检通过待独立验收；计划随 `S2.6-3` 退役） → **已验收（临时措施，报告 2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md）** → **已退役（`S2.6-3`，`T-20261201-s2-6-3-gen-integration` 提交 `b8b6f1e1`：`gen.ts` 全量改读 `guardSites`，已删除 11 个旧方法及 `gen.ts`/`lower/gc_guards.ts` 全部 `// TEMP(T18)` 注释，`git grep 'TEMP(T18)' compiler/` 0 命中，`E20` U5 守卫报告与生成代码调用点 1:1 校验通过，待独立验收）** → **已验收（根本，报告 2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md）** |
| **T19** | `T-20261202-fuzz-gc-fault-ops`（2026-12-03 用户批准选项 A + 门控方案） | `compiler/src/backend/js/run.ts` `Loaded.checkFaultLeaks` 与 `runOneInner` 故障后置泄漏守卫（代码标 `// TEMP(T19)`） | `runOneInner` 可恢复故障拆除后的 `leakedGuards`/`rt.leaks(mark)` 守卫（`FC-4`）暂由 `ld.checkFaultLeaks === true` 门控：`fuzz.ts --gc-fault` 与 `E46` 显式开启，常规 `runOne` 默认关闭 | `develop` 基线尚存 `D354`（`new stack` `stackbuf` 泄漏）与 `D358`（`NV-2` 覆写冲突泄漏右值），全局默认开启会阻塞既有 `E16`（`E0106-P9`）、`E20`（`NV-2`）、`E27`（`new_stack`）；按选项 A 先交付 `--gc-fault` 供清障单使用 | `D354`～`D358` 故障拆除清障单合入 `develop` 后删除 `checkFaultLeaks` 门控与全部 `// TEMP(T19)`，全量默认开启故障后置泄漏守卫并同步开启固定种子 `--gc-fault` 回归项 | `compiler/tests/runtime/fuzz_ops_tests.ts`（`E46` `FC-4a`～`FC-4d` 测开启态、`FC-4e` 锁默认门控态，退役时删除 `FC-4e`） | 在用（2026-12-03 `T-20261202-fuzz-gc-fault-ops` 经用户批准落地，自检通过待独立验收；计划随 `D354`～`D358` 清障单退役） → **已验收（临时措施，报告 2026-12-03_fuzz_gc_fault_ops_acceptance_rework.md）** → **已退役，待验收线确认（2026-12-04 `agy-code` `T-20261203-jrt-fault-teardown-fixes`：已全量删除 `run.ts`/`fuzz.ts`/`fuzz_ops_tests.ts` 全部 `checkFaultLeaks` 与 `// TEMP(T19)` 及 `E46` `FC-4e`，`compiler/` 内 `TEMP(T19)` 与 `checkFaultLeaks` 均 0 命中，`runOneInner` 默认全量开启故障后置泄漏守卫，`E16`/`E18`/`E20`/`E23`/`E24`/`E27`/`E46`(19/19) 全绿；注：原退役条件中的“同步开启固定种子 `--gc-fault` 回归项”按交接单 §3 由后续 `gates.ts` 手动小单承接，本单未做）** → **已验收（退役，报告 2026-12-03_jrt_fault_teardown_fixes_acceptance.md）** |

## 变更记录

- 2026-11-26：台账拆分（`claude-code`，[任务日志](../log/tasks/T-20261126-ledger-split.md)）：已关闭的 211 条 `D` 条目、已退役的 12 条临时措施和拆分前的全部变更记录整行移到 [`compiler_archive.md`](./compiler_archive.md)，本文件留 57 条开放 `D` 条目（含部分关闭的 `D41`、`D126`、`D127`）与在用的 `T12`、`T14`；`D181` 的验收报告已写明关闭但状态列没回写，按报告补记后归档。
- 2026-11-26：台账格式优化（`agy-code`，[任务日志](../log/tasks/T-20261126-ledger-format-redesign.md)）：将 `compiler.md` 改为“7 列精简总览表 + `### Dxxx` 详情卡片”结构；同步更新 `tools/preflight.ts` 第 7 项与编排器验收回写守卫，支持卡片内 `- **状态轨迹**：` 只追加及总览/详情编号一致性校验；展开 8 处失效“同上”来源，补全 `D170` 历史缺列截断，精简过时 R15 卷首说明。
