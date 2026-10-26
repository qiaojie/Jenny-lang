# 2026-10-25 语言表面统一 S4：语法切换

- 计划：[`../plan/surface_unification_s4_plan.md`](../plan/archive/surface_unification_s4_plan.md)（结果 §9）；实现提交 `d893bae`（本地分支 `s4-surface-switch` 上 7 个 WIP 提交 squash 而成，分支保留未推送）。

## 1. 迁移工具与干跑（步骤 1）

- 工具：`compiler/tools/surface_migrate.ts`（旧解析器下运行，跑一次后冻结）。编辑可嵌套：工厂调用等区间替换的模板引用原文子区间，子区间内的 `::`、前插 `new` 等编辑递归渲染。
- 范围：seed_10 全部 `.jn` / `.jni`、编译器测试语料（lexer / parser / naming / surface）、MVP 与 vNext 规范 `.md`；排除注册表卷 08（其中 `::`、`x.drop()` 是在描述被禁止的写法）。
- 干跑三轮修正：
  1. 残留检测把改好的 `new heap T {…}` 也算成残留 → 检测正则加 `(?<!new )`；
  2. `.jni` 的 Markdown 正文未处理行内代码 → 与 `.md` 同样处理；解析失败的代码段漏位点 → 逐行正则兜底（只换原子形态）；
  3. 正则误改 Rust 写法 `std::ops::*` → 他语言写法排除表补 `::*` 与“Rust 的 / C++”语境；实参为字面量的工厂调用（`shared.new(1)`）改为人工（裸字面量不能作 `new` 操作数）；反例 `impl heap Node { … }`（演示被禁止的写法）被误改为 `impl new heap Node` → 正则加 `(?<!impl )`。
- 干跑结果（第三轮）：代码段 AST 改写 115 / 正则兜底 8，行内代码 AST 改写 42 / 正则兜底 24，人工 8，残留 53 行。
- 人工 8 项：字面量实参工厂 4（naming 语料 3 + `new_atomic` 1）、`new_atomic` 另 2（surface 语料、next/02）、`lock_pair` 2（surface 语料、next/02）。
- 残留 53 行按文件：next/07 11、next/04 9、core/00 6、next/00 6、naming 语料 4、core/02 3、core/03 3、surface/03 3、next/02 3、next/01 2、core/04 1、next/README 1、surface 语料 1。性质：
  - `stack.alloc` / `arena.alloc` 的 API 描述与定名条文（next/07 全卷、next/04、core/00、core/03、surface/03、README）→ 人工改写为 `new stack` / `new arena(mut a)`；
  - EBNF（next/00 附录 A）与附录 B.2 史证 → 文法切换时人工；
  - core/04 LaTeX 哈希串 → 人工；
  - `shared.new_*` 的 `level` 参数说明（next/02 §6.4）→ 人工改为 `new(level: n)`；
  - Rust `<T as Trait>::Item` 等他语言写法、`std::fiber::parallel` 史证 → 保留并登记。
- 已知需人工回改：next/00 §6.1 脚注“旧形式化 §4.5.2 均写 `gc fn[copy k, gc_node](...)`”是对旧文本的引用，工具前插了 `new`，执行后改回原样。

## 2. 文法与编译器（步骤 3–4）

- **文法真值源**：next/00 附录 A 112 → 124 条产生式；§1.2 上下文关键字增 `new` / `stack` / `drop` / `fill`，§1.3 禁用语法增 `::`（E0110）/ `drop(x)`（E0111）/ `own own`（E0223），§1.5 第 2 级、§3.3、§5.1、附录 B.2（第 2 条 `Self` 销项、第 6 条 `PathExpr` 销项、第 7 条抑制清单扩展）同步。
- **grammar-check 漏检**：`ConstructableScalar` 初稿把 `=` 换到下一行，分块器把它静默并入上一条产生式（112 + 12 本应 124，实得 123）。修规范写法，并给 `analyzeSpec` 补“产生式名须与 `=` 同行”的违规检查与反例测试（grammar 套件 11 → 12）。
- **AST**：`TypeName` 改为 `path` + `segArgs`（每段泛型实参，删 `typeArgs` / `projection`，首段可为 `Self`）；删 `PathExpr` / `StructInitExpr` / `AllocLiteralExpr` 与 `ClosureExpr.track`；增 `ConstructExpr`（`RecordHead` / `ScalarHead` / `ArrayHead` + `FieldInits` / `PosInits` / `FillInit`）、`NewExpr`、`DropStmt`、`ForStmt.itemType` / `secondType`。
- **解析器**：标识符原子先试探构造头（完整 `TypePath` 后紧跟 `{` 才成立，否则回溯），数组构造头同理；`::` 在表达式 led、类型路径、模块路径三处报 E0110 后按 `.` 恢复；`drop` 语句在语句开头且后随标识符 / `self` 时生效，否则回落表达式语句（新增 `Parser.parseExprOrAssignStmt`）；`own own` 在 `own` 前缀与调用实参两处报 E0223。
- **新特性模块 `syntax/new_expr`**：`new` 上下文判定（看后随类型头词，或配对 `)` 之后的类型头词，前瞻不跨 ASI 分号）；四条门禁规则覆盖 `NewOption` / `NewHeadRecovery` / 非 heap 类型头 / 堆闭包。
- **名字解析器 `src/resolve/resolver.ts`**：prelude / 模块 / 函数 / 块四层作用域；点分链按首段分类，类型首段只把首个 `FieldExpr` 标 opaque，模块首段把整条链标 opaque；`sema/check.ts` 在 desugar 前运行，desugar 只对 opaque 节点去糖为 opaque 引用。实施中发现 struct 的 `invariant` 子句以 `self` 指代实例，结构体作用域补绑 `self`（否则 seed_10 的 47 条 `self.x` 被判为不可解析）。
- **类型检查**：仓库无 tsc。用 VS Code Server 自带的 TypeScript 6.0 `typescript.js` 编译 API 写了临时检查脚本（scratchpad，加 Node 模块桩声明），以“改动前基线 39 条 + 差集”方式驱动消费者改动；最终无新增类型错误（剩余 1 条是桩声明把 `assert` 当 `any` 导致的收窄缺失，与基线里 parser 测试的同类提示一致）。

## 3. 人工改写与对账（步骤 5–6）

- **人工 8 项**：字面量实参工厂（naming 语料 4 处）改为类型构造 `new shared… i64 { 1 }`；`new_atomic` 2 处（surface 语料、next/02 §6 示例）改为 `new shared(atomic) i64 { 0 }`；`lock_pair` 2 处改为 `sync.lock_pair` 并补 `import std.sync`（示例即规范，不用注释代替导入）。
- **规范条文**：next/07 全卷 API 名改为 `new stack [n]T { fill: v }`、附录第 1 条关闭；next/04 `new arena(mut a)`、附录第 4 条关闭、D.10 示例改 `var arena` + `new arena(mut arena)`；next/02 §6.2 / §6.4（`level` 改为 `new(level: n)` 选项）；next/05 操作名 `release` → `invalidate`（36 处，保留“release 构建”这类构建模式含义）、`HANDLE_STALE_RELEASE` → `HANDLE_STALE_INVALIDATE`；core/00、core/03、surface/03、next/README 的 `stack.alloc` / `arena.alloc` 现状描述；`mem::` → `std.mem`；core/04 哈希串改 `"pkg.mod.ErrorName"` 并注明码值一次性变化与对照表位置；core/02 `drop x` 措辞。
- **新增规范节**：surface/02 §7“路径与名字解析”（八条：`.` 唯一分隔符、名字四类、唯一性、逐段解析、泛型附着、解析先于去糖、外部成员、构造器词），附录 A 增 E0110 / E0316–E0318。
- **注册表**：E0110 / E0111 / E0223 / E0316 / E0317 / E0318 → 现行；`HANDLE_STALE_RELEASE` → 退役，`HANDLE_STALE_INVALIDATE` → vnext。
- **围栏外剩余旧写法**（逐条核对均为史证 / 他语言 / 删除说明，登记于 `accepted_diffs.json`）：core/00 附录 B 第 3 条（2026-10-23 记录）、core/03 页首 2026-10-23 横幅、next/00 §1.3 与附录 A 注释（说明 `::` 已删除）、§6.1 脚注（引用旧形式化原文）、附录 B.2 第 3 条与 C1.4 销项（史证）、next/02 §7 改写脚注（旧 07 卷原文）、next/04 第五轮第 18 条 / 历轮对照表 / 附录第 4 条史证、next/07 页首与附录第 1 条史证、注册表 §4 退役名说明。

## 4. 差分（步骤 8）

- **结构差分**（`compareSurface` 迁移模式）：39 条，全部登记理由。类别：围栏外旧写法计数变化 27、新文法下段解析更完整（诊断数下降 6 段及其多出的位点 / 错位 5 条）、补 `import std.sync` 导致的 path 流错位 2 条。
- **resolved AST 差分**：旧 `::` 路径在新侧无一落为字段链；`.` 链改判为路径 20 条（seed_10 的 `Type.new()`、`Vec.new` / `String.from` / `BumpArena.new`、规范原写 `.` 的变体 1 条）；首段不可解析 4 条（`http` 未导入、片段未声明的 `local` / `node`、`HashMap` 不在 prelude）。
- **ABI 串**：25 个具名错误，新串 = 旧串 `::` → `.`，码值全部变化，写入 `compiler/tests/surface/abi_strings.json`（`tests/surface/export_abi.ts` 生成，自检校验一致）。
- **naming 交接**：第 5 项改为断言 `pre-naming-unification` 基线与其 `accepted_diffs.json` 的 sha256 不变；第 3 / 4 项按新写法更新。

## 5. 摩擦点

- 反向确认中误用 `git checkout` 把新写的 surface 自检恢复成上一个 WIP 版本，按原内容重写；之后确认：删掉一条已确认差异时迁移差分测试失败，去掉 `::` 时 E0110 用例失败。
- 改写措辞时把旧写法字面量写进说明文字（“取代 `x.drop()`”），围栏外盘点随即多计一处并被差分测试拦下，改为不含旧写法的说法。
- 迁移工具对解析失败段的漏位点靠逐行正则兜底，正则改动全部在干跑 diff 中逐条过目。

## 6. 验收

c1_gate 6（往返 34/34）、grammar 12、lexer 28、naming 6、parser 24、sema 50、diagnostics 13、surface 21 全过；`grammar-check`、`diag-check` 退出 0；seed_10 20/20；审计 D1 8（既有深层引用提示）/ D2 0 / D3 35 → 34。

## 7. 下一步

S5：语义规则回填（组合矩阵、声明处类型可见与补标注、`new` / `drop` 良构诊断、同步析构与 `fiber.scope`、池协议、L0 推演补充规则），按迁移计划 §6。开工前先写 S5 实施细化。
