# 语言表面统一：合并迁移切片计划

> **状态**：**已确认；S1 准出**（2026-10-25：首轮第 5 项不成立，S-2 用户裁定选 (a)，提案 v3.1 修订后复推第 2、5 项成立，见 [`../tests/2026-10-25_surface_unification_l0_dry_run.md`](../../tests/archive/2026-10-25_surface_unification_l0_dry_run.md) §5）。S2 已落地（诊断码注册表 next/08，`diag-sync` / `diag-check`）；S3 已落地（基线 tag `pre-surface-unification`）；S4 已落地（语法切换，[`./surface_unification_s4_plan.md`](./surface_unification_s4_plan.md) §9）；S5 已落地（规范回填，编译器语义检查按用户裁定推迟，[`./surface_unification_s5_plan.md`](./surface_unification_s5_plan.md) §9）。**合并迁移计划 S0–S5 完成**；后续：审计第 2 批其余项与第 3–5 批，规范稳定后另立切片补编译器语义检查。四份提案 v3 已通过实施闸口（用户 2026-10-25 “我复核完了，可以开始写合并迁移计划”）；§8 Q1–Q4 用户 2026-10-25 “按建议开始”。
> **上游**：[`./dot_path_unification_proposal.md`](./dot_path_unification_proposal.md)、[`./new_expression_proposal.md`](./new_expression_proposal.md)、[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)、[`./drop_statement_proposal.md`](./drop_statement_proposal.md)（均 v3）；修订计划 [`./surface_proposals_revision_plan.md`](./surface_proposals_revision_plan.md)（D10 注册表、§4 联合正反例、§5 第 5 条）。
> **先例**：命名统一 N1–N3（[`./naming_n1_type_term_baseline.md`](./naming_n1_type_term_baseline.md)、[`./naming_n2_migration_plan.md`](./naming_n2_migration_plan.md)）——拼写无关基线 → 旧解析器定位改写 → 切换编译器 → 结构差分。
> **范围外**（沿用 2026-10-24 用户裁定）：`library/std/`、`README.md`、`ROADMAP.md`、`docs/design/archive/`、`docs/design/next/tests/` 推演报告与全部历史日志 / 计划；N3 指标（TCR 等）实测继续暂缓。

---

## 1. 目标与切片总览

把四份提案落到规范、文法真值源、编译器与语料，满足 AGENTS.md §3.3 第 3 条“同批落地、不留新旧混杂的中间态”。四份提案的内容按**是否改变语法**分成两刀，各自内部同批：

| 切片 | 内容 | 提交 | 前置 |
| :--- | :--- | :--- | :--- |
| **S0** | 本计划 | `docs(plan)` | — |
| **S1** | L0 纸面推演（drop 提案 §8 六项 + 第三轮新增） | `docs(audit)` 报告（含日志与 MEMORY，git 提交规范 §2：只读评审、不改规范） | S0 |
| **S2** | 诊断码注册表与 `diag-check`（审计第 5 批 🟠-1 提前；修订计划 D10） | `feat(spec+compiler)` | S0 |
| **S3** | 拼写无关基线扩展 + tag `pre-surface-unification` | `feat(compiler)` | S2 |
| **S4** | **语法切换**：路径 `.`、`new`、`drop x`、合并构造文法、`for` 标注文法、名字解析器、门禁；全部语料机械迁移 | `feat(spec+compiler)` | S3 |
| **S5** | **语义规则与首版诊断**：各卷规则回填、构造器组合矩阵、声明处类型可见（补标注）、`drop` / `new` 良构诊断、同步析构与 `fiber.scope`、池协议；联合正反例落测试 | `feat(spec+compiler)` | S1、S4 |

每个 feat 之后跟 `docs:` 落地日志（引用 feat 短哈希），里程碑处更新 MEMORY。

**为什么分 S4 / S5 两刀**：S4 之后所有卷在**语法**上一致（旧语义条文用新拼写表述，仍然自洽）；S5 再一次性引入新规则与对应诊断。若合成一刀，单次提交同时包含机械改写、十余卷规则重写和一个新解析器，结构差分无法区分“拼写变化”和“规则变化”，复审也无从下手。拆开后 S4 的验收是纯差分（应零语义变化），S5 的验收是规则 + 正反例。

**为什么 S1 先于 S5 而不必先于 S4**：S4 不改语义，L0 推演的对象（析构同一性、池协议、结构化并发例外、消费式解壳）全部在 S5 落地。但建议 S1 最先做——推演若发现缺陷要退回提案，越早越好；S1 与 S2、S3 互不依赖，可交错进行。

## 2. S1：L0 纸面推演

报告 `docs/tests/2026-10-2x_surface_unification_l0_dry_run.md`，方法沿用 v2.0 六步推演与 04 品牌专项的格式（场景 → 规则引用 → 推导 → 结论），每项至少一正一反。

| # | 对象 | 出处 |
| :---: | :--- | :--- |
| 1 | `drop x` 与作用域出口动作的同一性：φ-Join（一支 `drop` 一支不 `drop`）、循环内 `drop`、`?` 出口、`break` / `continue` | drop §1、§8 第 1 项 |
| 2 | 钩子内 `drop self` 拒绝与 `own self.f` 豁免的边界 | drop §2、§8 第 2 项 |
| 3 | 池 `invalidate` 协议（重入 `get`、析构期 panic、freelist 复用）与 `Destroying` 期（重入分配、工作集内 / 已处理槽的 `invalidate`、钩子 panic），恰好析构一次 | drop §5.2、§5.2.1 |
| 4 | 消费式解壳（`new shared own raw`）后旧壳恰好释放一次，含解壳中途 panic | new §2.2、drop §8 第 4 项 |
| 5 | 同步析构公理 + `fiber.scope` 取消路径；结构化并发闭包例外：捕获 Origin 判定（含逐层接力）、借用延长到汇合点后的冲突检查、取消路径下借用源存活 | drop §6、§8 第 5 项 |
| 6 | `rcheck` 借出期间的 `drop` | drop §2、§8 第 6 项 |
| 7 | 泛型实例化后检查：派生事实的传递闭包（`f<T>` 调 `boxed<T>`）、三种泛型编译模式下检查结果一致、`dyn` 擦除不绕过检查 | new §5.4（L1，但它关闭 R3 的 L0 结论，一并推演） |

**准出**：七项结论为“成立”或“成立但需补规则”（补的规则回到对应提案，以 v3.x 修订记录登记，再进 S5）；出现“不成立”则停在 S1，回提案重开。

## 3. S2：诊断码注册表

### 3.1 位置与机制（待确认 Q1）

- **建议**：新卷 `docs/design/next/specs/08_diagnostics_registry.md`，与 next/00 文法真值源同级，MVP 与 vNext 共用一张表。审计 §4 第 5 批原建议“码表放入 next/00 或独立 `diagnostics` 卷”，next/00 已承载关键字 / 优先级 / EBNF，再塞码表过长，故取独立卷。
- 表结构：码号、全名（`E0201_USE_AFTER_OWN` 形式）、严重度（E / W）、码族、定义处（卷 §）、状态（现行 / deferred / 退役）、一句话判定。运行期 panic 名（`HANDLE_STALE_INVALIDATE`、`HANDLE_POOL_DESTROYING` 等）单列一节，不占编译期码号。
- 编译器侧：`node src/jenny.ts diag-sync` 由注册表生成 `src/diagnostics/registry.gen.ts`，`diag-check` 校验三件事：生成物与注册表一致；编译器源码中出现的每个 `[EW]\d{4}_` 全名都在表中且状态非退役；规范正文出现的每个裸码都在表中。`tools/spec_audit.ts` 的 D2 维度改为读注册表。

### 3.2 现有码登记与冲突处置

- 规范中 45 个码（含仅有裸码的 22 个）与编译器中 19 个全名全部登记；仅有裸码的按定义句补全名。
- 一码多义（审计 🟠-2）：`E0202` 保留 `VIEW_INVALIDATION`，next/04 的 `E0202_ARENA_INVALIDATION` 标退役并改写为引用现行规则；`E0209` 的 `ARENA_PTR_ESCAPE` / `LOCAL_ARENA_ESCAPE` 两名均已废止，整码标退役。`E0208` / `E0214` 覆盖面重叠是语义问题，留审计第 4 批，注册表只登记现状并互相标注。

### 3.3 四提案新码（暂定，S2 以 `diag-check` 校验后定稿）

| 码族 | 码号（暂定） | 全名 | 首版交付 |
| :--- | :--- | :--- | :--- |
| E01xx 他语言写法 / 门禁 | E0110 | `FORBIDDEN_COLONCOLON_PATH` | S4 |
| | E0111 | `FORBIDDEN_FN_STYLE_DROP` | S4 |
| E02xx 所有权 | E0219 | `DROP_HOOK_CONSUMES_SELF`（drop v3.1 取代 `DROP_SELF_IN_DROP_HOOK`，含整体覆写） | S5 |
| | E0220 | `DIRECT_DROP_HOOK_CALL` | S5（接收者声明类型可见时）/ C3+ 全量 |
| | E0221 | `DROP_NOTHING_TO_RELEASE` | S5 |
| | E0222 | `ASYNC_DROP_FORBIDDEN` | 随 `async fn` 文法（审计 🟠-3）交付，S5 只写规范 |
| | E0223 | `OWN_REPEATED`（`own own`，提案只给了规则，名称本计划补） | S4 |
| | E0224 | `SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL`（drop v3.1 §6.2，L0 推演 S-1） | 随 next/02 `fiber.scope` 交付，S5 只写规范 |
| E03xx 良构 / 定型 / 名字解析 | E0304 | `NESTED_REF_CTOR` | S5 |
| | E0305 | `NESTED_REF_CTOR_IN_INSTANTIATION` | C3+（需泛型实例化），S5 写规范 |
| | E0306 | `NEW_REDUNDANT_HEAP_BOX` | S5（操作数绑定声明类型可见时）/ C3+ 全量 |
| | E0307 | `NEW_NOT_CONSTRUCTIBLE` | S5 |
| | E0308 | `NEW_UNKNOWN_OPTION` | S5 |
| | E0309 | `NEW_STACK_REQUIRES_FILL_ARRAY` | S5 |
| | E0310 | `NEW_STACK_ELEMENT_NOT_PLAIN` | S5 |
| | W0303 | `NEW_STACK_CONSTANT_LENGTH` | S5（长度为整数字面量时；具名常量 C3+） |
| | E0311 | `DECL_TYPE_NOT_VISIBLE` | S5 |
| | E0312 | `LITERAL_TYPE_UNDETERMINED` | C3+ |
| | E0313 | `LITERAL_OUT_OF_RANGE` | S5 简单情形 / C3+ 全量 |
| | E0314 | `CONSTRUCT_INIT_MISMATCH` | S5 |
| | E0315 | `CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` | S5 |
| | E0316 | `NAME_SHADOWS_OUTER_NAME` | S4 |
| | E0317 | `DUPLICATE_NAME` | S4 |
| | E0318 | `GENERIC_ARGS_ON_MODULE` | S4 |
| 运行期 panic | — | `HANDLE_STALE_INVALIDATE`（更名自 `HANDLE_STALE_RELEASE`）、`HANDLE_POOL_DESTROYING` | 规范；随运行时 |

“首版交付”中 S5 的条件式判定只用名字解析 + 声明处写出的类型，不做推导；条件不满足时不报，留给 C3+ 类型检查器，不得误报。

### 3.4 准出

`diag-check` 退出 0；全量套件、`grammar-check`、seed_10 20/20 不变；审计脚本 D2 未登记码 0 条。S2 只登记，不改任何诊断的行为。

**结果（2026-10-25）**：注册表 77 码（现行 31 / 已分配 24 / vnext 15 / 预留 3 / 退役 3 / 待重定 1）、5 个别名（变体 2、退役 3）、4 个 panic 名；新增 `tests/diagnostics`（13 项）；审计 D2 33 → 0。与 §3.3 暂定表的差异：E0224 由 S1 新增；`E0219` 改名 `DROP_HOOK_CONSUMES_SELF`；其余码号按暂定表定稿。E0105 在编译器中按文件种类用两个变体名，注册表以 `E0105_PARSE_ERROR` 为全名并登记两个变体。

## 4. S3：拼写无关基线

扩展 N1 的 `type_terms` / `term_export`，导出**表面语义项**，打 tag `pre-surface-unification`（本地，不推送）。

| 流 | 旧侧投影（S3 用旧解析器） | 新侧投影（S4 后） |
| :--- | :--- | :--- |
| 类型项 | 沿用 N1；`TypePath` 段以 `.` 连接 | 同左（`PathSeg` 每段实参归一） |
| 路径 | `PathExpr` → `path(A.B, syn=::)`；`.` 链 → `chain(a.b)` | resolver 分类后的 `path(A.B, kind)` / `chain(a.b)` |
| 创建 | 分配字面量 `heap T{…}` → `new(heap, T)`；工厂 `shared.new_mutex(x)` 等按映射表 → `new(shared[mutex], …)`；`handle.alloc` → `new(handle)`；`a.alloc(T{…})` → `new(arena)`；`stack.alloc<T>(n)` → `new(stack, [n]T)`；`heap fn` → `new(heap, closure)` | `NewExpr` 直接投影 |
| 释放 | `x.drop()` → `drop(x)`；`.release()` → `invalidate` | `DropStmt`、`.invalidate()` |
| 声明 | `decl(name, annotated)` | 同左 |
| ABI 串 | 语料全部具名错误的 `"pkg::mod::E"` 与 fnv1a 码值 | `"pkg.mod.E"` 与新码值 |

- **专用映射语料** `tests/surface/corpus_old.jn`：覆盖每类旧写法、零诊断解析，是映射正确性的主证据（规范代码块 35 段解析失败，只能容错导出）。
- **段定位**以“文件 + 段序号”：S4 提交不得增删代码块。
- **围栏外旧写法盘点**（S3 实施时增补）：结构差分只覆盖 jenny 围栏，而规范中多数旧写法写在正文、表格与行内代码里（`::` 围栏内 5 行、围栏外 48 行）。基线为每个 `.md` 另记围栏外各类旧写法计数（`::`、分配字面量、工厂、`heap` / `gc` 闭包、`.drop()`、`.release()`、`[v; N]`）；S4 迁移后逐类对账：归零，或逐条登记理由（史证语境、他语言写法、LaTeX 哈希串等）。
- **命名基线的交接**：S4 起 naming 套件第 5 项改为对 `pre-surface-unification` 的类型项流比对（新基线包含类型项流，继承其职责），`pre-naming-unification` 基线冻结归档，`accepted_diffs.json` 随之迁移。

**结果（2026-10-25）**：`compiler/src/frontend/surface_terms.ts`（五流 + ABI + 围栏外盘点）；`tests/surface/`（专用映射语料零诊断、10 项自检）；基线 `tests/surface/baseline/pre_surface_unification.json` = 45 文件 / 89 段（53 段零诊断）/ type 601、path 409、new 27、drop 2、decl 176 位点 / ABI 25 条；围栏外盘点 `::` 87、工厂 36、分配字面量 9、`.drop()` 7、`heap` / `gc` 闭包 5、`[v; N]` 1。旧文法把 `stack.alloc<T>(n)` 解析为比较式 `(stack.alloc < T) > (n)`，投影按该形状识别。编译器测试 `tests/sema` 里以 TypeScript 字符串内联的 `.drop()` 片段不在语料清单内，S4 随测试同步改写。

## 5. S4：语法切换（一次提交）

### 5.1 规范与文法真值源

- **next/00 附录 A**：`ModulePath` / `ImportDecl` / `TypePath` = `PathHead {"." PathSeg}`；删 `PathExpr`、`AllocLiteral`、`StructInitExpr`、`TypeExpr` 投影后缀；增 `NewExpr` / `NewOption` / `NewHead` / `NewHeadRecovery` / `NewOperand`、`ConstructExpr` / `ConstructHead` / `ConstructableScalar` / `ArrayHead` / `InitList` / `FieldInit` / `PosInit`、`DropStmt`、`ForBinding`；`ClosureExpr` 去 `heap` / `gc` 前缀。§1.2 上下文关键字增 `new` / `stack` / `drop`；§1.5 第 2 级注 `new`；附录 B.2 第 7 条抑制清单扩展；B.2 末段 C1.4 `::` 销项改写。产生式总数以 `grammar-sync` 实测为准写进提交主题。
- **名字解析规则**写入 surface/02（模块与蓝图）新节，next/00 正文引用之：名字四类、唯一性、逐段解析、resolved AST 分类（路径提案 §3）。
- **全卷机械迁移**：`::` → `.`；分配字面量 / 工厂 / `heap fn` → `new`；`x.drop()` → `drop x`；`.release()` → `.invalidate()`（含诊断名）；`stack.alloc<T>(n)` → `new stack [n]T { fill: v }`（填充值按上下文人工选，逐处登记）；`[0; 256]` → `[256]u8 { fill: 0 }`；`shared.lock_pair` / `lock_all` → `sync.lock_pair`（补 `import std.sync`）；core/04 哈希串改 `"pkg.mod.ErrorName"`；surface/01 的第二份 EBNF 同步迁移（删除仍归审计第 5 批）。史证语境（“原 / 旧 / 更名自”）保留原拼写。
- **S4 不做**：不加类型标注、不写新规则条文、不改 `FiberScope` 形态（均为 S5）。

### 5.2 编译器

| 模块 | 改动 |
| :--- | :--- |
| lexer | 保留 `::` 记号，仅用于门禁：解析器遇之报 `E0110` 并按 `.` 恢复 |
| `rd_parser` / `syntax/*` | 路径与导入（`expr_core`、`core_decl`、`types`、`patterns`）；`new` nud 取代 `closures` 的 `heap` / `gc` 前缀；构造表达式与数组构造头试探解析、构造头泛型实参试探解析；`DropStmt` 与 `ForBinding` 标注（`core_stmt`、`control_flow`）；`own` 连续叠用 `E0223` |
| `surface_ast` | 增 `NewExpr` / `ConstructExpr` / `DropStmt`，`ForBinding.type`；删 `PathExpr` / `AllocLiteralExpr` / `StructInitExpr` |
| **新增 `src/resolve/resolver.ts`** | 作用域表、prelude（`Vec` / `String` / `SlotBuf` / `BumpArena` / `some` / `null` 等现行内建名）、唯一性诊断 `E0316` / `E0317` / `E0318`、resolved AST 五类；在 desugar 之前运行 |
| `desugar` / `ownership_checker` | 只消费 resolved AST；`DropStmt` 走与作用域出口相同的析构织入，σ → Moved；`NewExpr` 的 `own` 操作数按移交处理 |
| 门禁 | `syntax/*` 门禁规则：`new heap`（非闭包）为 MVP，`new heap fn`、其他类型头、`new(...)` 选项、`NewHeadRecovery` 为 vnext（E0109）；`drop(x)` 在 resolver 确认未命中用户函数后报 `E0111` |
| 其余消费者 | `ast_printer`、`type_terms` / `term_export`、`jenny.ts` 摘要（`.` 连接）、`ebnf_sync` 上下文关键字与标点白名单、`coverage_table`；生成物重新生成 |

**外部导入成员的种类（待确认 Q2）**：resolver 需要知道 `import std.io.{read}` 的 `read` 是函数、类型还是常量，正规来源是被导入模块的 `.jni` 蓝图；`library/std` 暂缓，蓝图不存在。**建议**：蓝图缺失时把该名字登记为“外部成员（种类未知）”——唯一性检查不受影响（E4 后任何内层名字都不得与它同名，与种类无关）；以它为首段的路径解析为 resolved 种类“外部路径”，所有权检查按 opaque 处理（与现行 `PathExpr` 去糖为 opaque 一致，不误报）。蓝图可用后自动精确化。seed_10 无 `import`，不受影响。

### 5.3 迁移工具

`compiler/tools/surface_migrate.ts`，**在切换解析器之前**用旧解析器定位，跑一次后冻结留档（同 `naming_migrate.ts`）：

1. 代码段：按旧 AST span 改写 `PathExpr` / 导入 / `TypePath` 的 `::`、分配字面量、`heap fn` 闭包、工厂调用、`.drop()` 语句、`.release()`；工厂实参为具名绑定且非字面量时补 `own`（规范示例逐处人工复核 `TrivialCopy` 例外）；
2. 行内代码：完整解析的才替换；
3. 残留扫描：`::`、`heap T{`、`shared.new`、`handle.alloc`、`.alloc(`、`stack.alloc`、`.release()`、`.drop()`、`[v; N]`，清单交人工处置；EBNF、LaTeX、表格手工改写。

### 5.4 验收

1. `grammar-check` 退出 0；`diag-check` 退出 0；全量套件全绿；seed_10 20/20；
2. **结构差分**：新侧导出与 `pre-surface-unification` 基线逐流比较，差异恰好等于 `accepted_diffs` 清单，每条附理由。预期类别：`stack.alloc` 补的填充值、规范原写 `.` 的变体（审计 🔴-1，25 处）、`lock_pair` 迁移；
3. **resolved AST 差分**：旧侧每个 `path(…, syn=::)` 在新侧必须分类为模块成员 / 变体 / 关联成员 / 值声明之一，**不得**落为字段链；旧侧 `chain` 的首段若是值绑定，新侧必须仍为字段链。旧侧以 `.` 书写而新侧分类为类型成员的（`Vec.new()`、规范 25 处变体）按类别登记；
4. **ABI 串差分**：编译器尚无后端，ABI 串只出现在规范（core/04 §1 第 2 条）。以脚本对语料全部具名错误生成“旧串 → 新串 → 新码值”对照表，存为 `tests/surface/abi_strings.json`，差异恰好等于具名错误清单；C3 后端以此表验收；
5. 残留扫描清零或逐条登记；围栏外旧写法盘点逐类对账（§4）；声明流 `decl(…, annotated)` 与基线完全相同（S4 不加标注）；
6. 正反例（语法层，来自修订计划 §4）：`::` 门禁、`drop(x)` 门禁、`own own`、`import std.io.{read}` 后 `read()` 与局部 `read`（拒）、`fn f<http>`（拒）、`std<i64>.codec.Foo`（拒）、`Self.Frame` / `T.Iter.Item` / `Foo<T>.Output` / `m.Foo<T>.Output`（准）、嵌套作用域与模式绑定遮蔽（拒）、条件位置四种花括号形态抑制、`[a][0]` 与 `[3]i64 { … }` 消歧、`new gc(weak)` 被门禁拦截（E0109；S5 起非 MVP 下报 `E0307`）。

## 6. S5：语义规则与首版诊断（一次提交）

### 6.1 规范回填

| 卷 | 回填内容 |
| :--- | :--- |
| next/00 | §1.7 构造器组合矩阵（new §5.2）与“不得直接嵌套”结构规则、实例化后检查；声明处类型可见规则一与诊断登记；`StaticDecl` 缺口登记；`fn(TypeList)` 不能写形参模式的缺口登记 |
| core/00 | §1 域表与 §9 创建 / 释放写法；§4.1 持有矩阵补 `arena` / `shared` / `borrow` 三列并注明“经字段 / 容器组合” |
| core/01 | §2 字面量约束求解（13 种约束来源、联合定型、合流、`bigint`、浮点）；类型构造与数组构造；§3.2 `String` 三态的 `drop`；§6 `heap` 行矩阵 |
| core/02 | §2.5 / §3.2：`drop x` 定义、钩子不可直接调用、钩子内禁 `drop self`、同步析构公理；`new` 接管操作数规则 |
| core/03 | §1.1 参数层规则注明 `spawn_local` 受控例外；`new stack` 衔接 |
| core/04 | §5 推导诊断事实增“类型形参不得为引用构造器类型” |
| surface/01–03 | surface/03 §1 改为“`new` 表达式”，新增“释放与取出”小节；示例按规则一补标注 |
| next/01 | §3 泛型实例化后检查与派生事实；§4.2 容器矩阵按“容器是值”重写 |
| next/02 | §1.4 删异步析构；§4 `FiberScope` 改 `fiber.scope` 作用域函数与 `spawn_local` 例外；§6 `shared` / 弱引用的 `drop` 语义、`new(level: n)`；附录 B-2 缩小；§10 正例 1 改写 |
| next/03 | `gc T` 的 `drop` 语义；池载荷含 `gc` 字段时的边移除 |
| next/04 | §1.3 `new arena(mut a)` 与结果类型规则（品牌化结果须标注），附录第 4 条关闭；§2 `BumpArena` 显式 `drop`；§8.2 / 附录第 20 条加注 |
| next/05 | §2.2 `invalidate` 协议与 `Destroying` 协议；§4 guard 的 `drop`；`rcheck` 借出中的 `drop`；附录 A-14 改述 |
| next/07 | 附录第 1 / 3 后半 / 4 条关闭；`new stack` 元素限定与求值次序 |
| 命名统一提案 | §5.2 / §6.2 / §6.3 加注“已由 new 提案取代” |

S1 若补了规则，一并回填并在日志指向推演报告。

### 6.2 声明处类型可见的补标注

规则一是 S5 唯一会大面积改动代码块内容的项。做法：S5 的编译器先实现 `E0311 DECL_TYPE_NOT_VISIBLE`，对全部语料运行，得到缺标注清单，人工逐处补类型（无类型检查器，不能自动推出）。

- **规模（2026-10-25 粗计，S5 开工前复测）**：seed_10 `.jn` 20 处、`.jni` 验收 / 测试区 **54 处**（类型可见提案 §6 只统计了 `.jn` 的 24 个 `val`，漏计 `.jni`，S5 随回填更正提案 §6）；规范 `val` / `var` 无标注约 64 行；编译器测试语料另计。
- **示例改写**：`fiber.scope` 两个范例、next/02 §10 正例 1 为内容重写，按清单登记。

### 6.3 编译器首版诊断

按 §3.3 表“S5”列实现，条件式判定只用名字解析与声明处写出的类型：`type_wellformed` 增 `E0304`（源码嵌套）；新 `verify/construct_checker.ts`（或并入 `syntax_checker`）承担 `E0307`–`E0310`、`W0303`、`E0314`、`E0315`、`E0311`、`E0313` 简单情形；`ownership_checker` 增 `E0219`–`E0221` 与 `E0306` 的可判情形。`E0305`、`E0312` 与派生事实输出只写规范，随 C3+ 类型检查器交付。

### 6.4 验收

1. 全量套件、`grammar-check`、`diag-check`、seed_10 20/20；
2. **联合正反例**（修订计划 §4 全集中可执行部分）落入 `tests/surface/`：每条有预期诊断码或“零诊断”；C3+ 才能判定的条目以 `pending: C3` 标记留在语料中，不计入通过数；
3. 基线差分：S5 相对 S4 的导出差异只允许声明流 `annotated: false → true` 与 §6.2 登记的示例重写；
4. 不可执行项（池运行期、`fiber.scope` 运行期）以 S1 推演报告为证据，正反例写入规范示例。

## 7. 风险

| 风险 | 处置 |
| :--- | :--- |
| resolver 是全新组件，影响所有路径的含义 | resolved AST 差分以旧 `::` 语法为真值核对；S4 单独提交便于回退 |
| 规范 35 段代码块无法干净解析，迁移工具定位不全 | 容错导出 + 残留扫描 + 人工清单；结构差分只对能解析的段作强约束，其余登记 |
| 补标注无类型检查器辅助，人工可能写错类型 | 标注错误在 C3 类型检查器上线后由类型不匹配诊断兜底；S5 日志登记所有补标注位置供复核 |
| 外部导入种类未知导致分类不精确 | Q2 opaque 退路；只影响有 `import` 的规范片段 |
| 一次提交过大 | 按 §1 两刀拆分；每刀内部按“规范 / 文法 / 编译器 / 语料”在日志分节记录 |

## 8. 待用户确认

| # | 问题 | 建议 |
| :---: | :--- | :--- |
| Q1 | 注册表位置 | 新卷 `next/specs/08_diagnostics_registry.md`，`diag-sync` / `diag-check` 生成与校验 |
| Q2 | 外部导入成员种类未知时的处理 | 登记为“外部成员”，路径按 opaque 处理，唯一性照常检查 |
| Q3 | 切片划分 | S4 语法切换、S5 语义规则两刀（§1 理由）；S1 推演最先做 |
| Q4 | §3.3 暂定码号 | 按表分配，S2 校验后定稿 |

**裁定（2026-10-25）**：用户“按建议开始”——Q1–Q4 全部按建议。
