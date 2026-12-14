# 任务日志：`T-20261124-s2-3-1b-brandless-cleanup`

- **任务**：S2.3-1b 无品牌清理（P-35 第 1 步前半）：删除 Arena 品牌系统，退役 6 个品牌码，修复 `D243`
- **批次**：`B-20261122-s2-wave1`
- **Agent**：`agy-code`（实施线，第 0 步 + 编码实施 + 返工 1 + 返工 2/Q2）
- **分支 / 基准**：`orch/T-20261124-s2-3-1b-brandless-cleanup`（起点 `HEAD 1f9d0200`；对照基准 `origin/develop` `b51630c7`；实现提交 `a6c33acc`；返工 1 提交 `8aa8c6ff`；返工 2 / Q2 提交 `b586c532`）
- **交接单**：[`docs/handoff/T-20261124-s2-3-1b-brandless-cleanup.md`](../../handoff/T-20261124-s2-3-1b-brandless-cleanup.md)
- **依据提案**：[`P-35`（已拍板 2026-11-24，Q1～Q14 全部按推荐）](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)
- **状态**：🔎 自检通过，待独立验收

---

## 0. 结构设计卡总览（SOP §4.2）

### 0.1 改什么（进入 `IMPLEMENTING` 后的完整范围）

1. **词法与文法清理（纯删减 + 迁移诊断）**：
   - `compiler/src/frontend/lexer.ts`：删除 `TokenKind` 中的 `"brand"` 及 `scanBrand()`；保留原 `atBrand()` 的精确识别条件（`'` 后紧跟 `Ident` 且其后不是 `'`），改写为消费该字面片段后直接发射词法诊断（经 `check_file.ts` 归码 `E0105_JN_PARSE_ERROR`）并附 P-35 迁移提示：`"Arena 品牌语法已由 P-35 移除，请删去 '<ident>"`；不推入 `"brand"` 记号。闭合字符字面量（`'a'`、`'\n'`、`'_'` 等）与非标识符未闭合字符（如 `v07` `'1x`）行为完全不变。
   - `docs/design/specs/next/00_syntax_and_control_flow.md` 附录 A：删除词法产生式 `Brand` 与语法产生式 `ArenaArgs`；`RefCtor` 改为 `"arena" , [ "(" , "mut" , ")" ]`；`TypeArg` 删去 `Brand` 分支；运行 `grammar-sync`（产生式总数 143 → 141）。
   - `compiler/src/frontend/rd_parser.ts`：删除 `parseTypeArgs` 的 `"brand"` 分支与 `parseRefType` 中 `arena('a)` / `arena(mut, 'a)` 分支，仅留 `arena` / `arena(mut)`。
2. **AST 与类型表示单一化（消除 `TypeBrand` 与 `TypeRef.brand`）**：
   - `compiler/src/frontend/surface_ast.ts`、`compiler/src/core/ast.ts`：删除 `TypeBrand` 接口与联合体成员，删除 `TypeRef.brand` 字段。
   - 同步删除打印、蓝图签名、项导出、规范键、序列化中的全部分支：`ast_printer.ts`、`blueprint_signature.ts`、`surface_terms.ts`、`type_terms.ts`、`backend/js/gen.ts`（含 `:117` 与 `:541` 移除 `ArenaError.BrandMismatch`）。
3. **语义、谓词、定型与门禁清理**：
   - `compiler/src/syntax/types/index.ts`：删除 `ArenaArgs` 产生式注册、删除 `TypeRef(arena)` 门禁回调与 `TypeBrand` 门禁条目。
   - `compiler/src/verify/type_wellformed.ts`：删除 `E0303` 常量/提示/分支与 `brandOk` 参数；`E0331` 直接对所有 `arena?` 触发（不再判 `brand === null`）并清理文案中的品牌措辞。
   - `compiler/src/verify/predicates.ts`、`resolve/resolver.ts`、`verify/borrow_cfg/build.ts`、`sema/builtin_index.ts`、`sema/builtin_sync.ts`、`verify/arena/arena_typing.ts`、`verify/decl_check/{bounds,call_sig,check,codes,compat,context,ctfe,literals,member_access,patterns,synth,type_utils,unprovable}.ts`：
     - 删除全部 `TypeBrand` 分支、`t.brand === null / !== null` 条件与 branded `gated` 跳过；
     - 删除 `narrow_to` 在 `arena_typing.ts:374-384` 与 `call_sig.ts:205` 的特判，使 `p.narrow_to(...)` 自然落入 `E0339`（未知方法，P-35 §5 N15）；
     - 清理诊断文案与修复建议中的品牌措辞（`E0304`、`E0329`、`E0331`、`E0340`、`E0216` 等）；
     - 保留 `arena_typing.ts` 全部 6 处 `// TEMP(T13)`（无品牌直访继续报 `E0329`，到 1d 退役）。
4. **修复 `D243`（`compiler/src/sema/type_id.ts` 两处基线偏差）**：
   - 删除 `containsBrand` 及其在 `decl_check/check.ts`、`decl_check/ctfe.ts` 的全部调用与提示文案中的 `含 ~brand`；`typeid<T>()` 仅对 `IsView(T)` / `void` / `never` / 开放泛型复合类型报 `E0340`，`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` 均合法；
   - `evalLayout`（`type_id.ts:512-518`）补判 `inner.kind === "TypeSlice"`：`arena []T` 与 `arena(mut) []T` 返回 `[u32, u32, ptr, ptr]`（64 位 24B / align 8，32 位 16B / align 4），对齐 `next/04 §1.2`（需递归确认元素 `evalLayout(inner.elem)` 非 `null`）。
5. **真值源、内建与规范卷同批切换**：
   - `library/builtin/domains.jni` 删 `ArenaError.BrandMismatch`；`library/builtin/arena.jni` 清理文档表中的品牌形态；`sema/builtin_sync.ts:1465` 删 `¬ContainsBrand(T)`；跑 `builtin-sync`。
   - `docs/design/specs/next/08_diagnostics_registry.md`：按 §5 第 3 条退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`（状态改 `退役`，全名列改 `—`，6 个全名移入 §3 退役名表）；清理 `E0216`、`E0304`、`E0325`、`E0331`、`E0340`、`E0345`、`W0306` 中的品牌措辞；跑 `diag-sync`。
   - 规范卷改写：`next/04`（§0.1 新增第十三轮 P-35 及 supersede 注记、§1.1–§1.3、§4.1–§4.7、§5、§6.1、§6.5–§6.6、§9.2、附录 D）、`next/00`、`next/01`、`core/00`、`core/01`、`core/03`、`core/05`、`next/02`、`next/03`、`next/05`、`specs/README.md`、`runtime/03_arena_and_handle_rt.md`（每处改写注“P-35，2026-11-24 拍板，`S2.3-1b` 落地”）。
6. **语料、单测、台账与提案状态**：
   - 按既有退役码先例删除 6 个退役码语料目录（12 文件）；清理其余写了品牌的语料并新增先红用例（`E0105` 品牌移除迁移、`E0339` `narrow_to` 移除、`E0340` `D243` `typeid` 与 `sizeof<arena []T>`）；同步更新受影响的 9 个单测文件与 `regression_catalog.md`。
   - 台账只许追加：关闭 `D243`、`D244`、`G-34`；`T13` 追加退役时点改由 `T-20261124-s2-3-1d-safe-direct-access` 承接。
   - P-35 卷首状态行与 `docs/design/specs/proposal/README.md` P-35 行追加“第 1 步前半已落地（`S2.3-1b`），待独立验收”。

### 0.2 不改什么（明确排除范围）

- **归 `S2.3-1d`（`T-20261124-s2-3-1d-safe-direct-access`）**：
  - `@safe` 放行 `E0329`、`W0307` 计入 `E0329`、函数级 `@safe` 闭包边界；
  - `W0204` 退役；局部域产物溯源与 `E0322` 实现；
  - 接收者穿透与同名解析（Q8/Q13）；`get()` 借用/复制位置分类（Q12/Q14）；
  - `next/04 §4.2` 第 ① 类窄化禁令改码 `E0345`；`D246`（arena 切片下标路径中间段类型推导）；
  - `ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess`、`ARENA_STALE_ACCESS` 恢复登记；
  - `next/09`、`core/02`、`core/04` 的语义改写；`P-07 §3.3`/`§3.4` 推翻注记（可与 1d 语义切换同批落）；
  - `T13` 保留（无品牌直访继续按 `T13` 报 `E0329`，到 1d 退役）。
- **归 `S2.3-2`**：`jrt` Arena 运行时（`BumpArena`、`ArenaTable`、`active_reads`、`active_slice_reads`、`ARENA_STALE_ACCESS` 等）。
- **另行排单（不同根因，不扩大本单范围）**：
  - `D245` ②③（`@tls static` 误报 `E0713` / `E0348`、`static shared(mutex)` 漏报 `E0704`）；
  - `D242`（结构/变体模式类型头不相容漏报）；
  - `D127` / `D232`（层 2 泛型实例化后复查）；
  - `B6`（类型位裸泛型名不查实参个数，`r03`）。
- **严禁触碰**：
  - `docs/design/archive/`、`library/archive/`（只读历史归档，`preflight` 硬拦截）；
  - `docs/tests/` 下的历史探针与验收报告（只读证据存档）；
  - `compiler/tests/naming/baseline/`、`compiler/tests/naming/accepted_diffs.json`、`compiler/tests/surface/baseline/`（冻结 SHA256 快照）；
  - 编排器与钩子脚本（`tools/`）。

---

## 1. 台账扫描（坑 5）

在起点 `HEAD 1f9d0200` 上以 `品牌|brand|Brand|'a|BumpArena<|narrow_to|ContainsBrand|E0303|E0321|E0330|E0332|E0333|E0334|W0204|arena|Arena|D243|D244|D245|D246|T13` 检索 `docs/ledger/compiler.md` 与 `docs/ledger/spec_gap_ledger.md` 全部开放条目，逐条处置如下：

| 台账文件 / 编号 | 当前状态 | 归属结论 | 理由 |
| :--- | :--- | :---: | :--- |
| `compiler.md` **`D243`** | 开放（已拍板随 `S2.3-1b` 修复） | **本单关闭** | P-35 Q7 明确并入本单：`sema/type_id.ts` 删 `containsBrand`（修 `typeid<BumpArena>()` / `typeid<Document>()` 误报 `E0340`）并修 `evalLayout` `arena []T` 24B |
| `compiler.md` **`D244`** | 开放（品牌宿主 `mut` 传参 UAF 缺口） | **本单关闭** | P-35 Q1 废除品牌系统后，品牌宿主免检 UAF 前提不复存在；删完品牌代码与规范条款后追加关闭轨迹 |
| `spec_gap_ledger.md` **`G-34`** | 待裁定（原 P-34 节点结构体品牌形参缺口） | **本单关闭** | P-35 Q1 取代并撤回 P-34、取消 `S2.3-1c`，无品牌体系下 `AstNode` 直接持 `arena` 字段，缺口消亡 |
| `compiler.md` **`T13`** | 在用（已验收，原计划随旧 `S2.3-1b` 退役） | **1d**（本单仅追加退役时点说明） | 2026-11-24 拆单为 1b / 1d：本单保留 6 处 `TEMP(T13)` 维持无品牌直访报 `E0329`，台账状态列追加“退役时点改为 `T-20261124-s2-3-1d-safe-direct-access`（P-35，用户 2026-11-24 拆单）” |
| `compiler.md` **`D246`** | 开放（`arena(mut) []T` 下标路径中间段推不出类型误报 `E0106`） | **1d** | 交接单明确划归 `S2.3-1d`（随 `@safe` 直访门控落地修复） |
| `compiler.md` **`D245`** | 开放（① `@tls static` 品牌展宽空白；② `@tls static` 误报 `E0713`/`E0348`；③ `shared(mutex)` 漏报 `E0704`） | **不相关（部分随品牌消亡，②③ 另行排单）** | ① 品牌展宽随本单废除品牌自动消亡（已在 2026-11-24 变更日志注记）；②③ 与品牌无关，不同根因，交接单明确另行排单，本单不动 |
| `compiler.md` **`D126`** | 开放（`arena`/`arena(mut)` 行已随 1a 验收，余 `gc`/`shared`/`raw` 行与 ① 矩阵 `E0203`） | **不相关** | `arena` 行已在 1a 落地；本单仅在 `next/00 §1.7.1` 矩阵删去 `arena('a)` 品牌表头，不碰 ① 及其他域 |
| `compiler.md` **`D127`** | 开放（层 2 泛型实例化后复查；`ArenaStorable` 已于 1a 移出） | **不相关** | 与品牌无关；本单不改泛型两阶段复查架构 |
| `compiler.md` **`D232`** | 开放（层 2 泛型 `T?` 实例化为 `handle`/`dyn` 漏报） | **不相关** | 与品牌无关（`arena?` 已无品牌例外） |
| `compiler.md` **`D242`** | 开放（结构/变体模式类型头不相容漏报） | **不相关** | 1a 已为无品牌 `arena` 壳补 `E0216`，本单删去 `ty.brand === null` 冗余条件后该防线照常生效；其余类型归属待定 |
| `compiler.md` **`D146`** | 开放（`jrt` 元组载体 `borrow(mut) T` 缺类型混淆检查） | **不相关** | 属 `jrt` 句柄 guard 范畴，与品牌及本单无关 |
| `compiler.md` **`D241`** | 开放（语句位 `@spin` 抛 `TyCoverageError`） | **不相关** | 随 `D166`，与 Arena 品牌无关 |
| `spec_gap_ledger.md` **`G-05`** | 待落地（14 个混合正反例块拆分） | **不相关** | 随各卷升格，与品牌无关 |
| `spec_gap_ledger.md` **`G-33`** | 待落地（`val` 解构绑定方式，归 P-29） | **不相关** | 随 P-29 第一步落地 |

（注：已关闭的 `D202` 原为区分带品牌/无品牌的 `E0304` 修复建议，本单移除品牌后 `E0304` 统一按无品牌处理并删除 `syntax_tests.ts` 中带品牌分支断言，不重开 `D202`。）

---

## 2. 全链路触点清单（在 `HEAD 1f9d0200` 逐条复核）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 流水线与旧 1b 任务日志 §2.2 / §2.3 / §3.2，在新起点 `1f9d0200` 重新全仓 `git grep` 复核完毕。**确认全链路零新增平行状态表、零模块级可变状态（`E37` 安全）、零按裸名索引的第二张表。**

### 2.1 编译器源码触点（手写文件 33 个）

| 流水线阶段 | 文件与行号（`HEAD 1f9d0200`） | 处置 | 具体改动 |
| :--- | :--- | :---: | :--- |
| **1. 词法** | `compiler/src/frontend/lexer.ts:36,207,358-373` | **删/改** | 删 `TokenKind` 的 `"brand"` 与 `scanBrand()`；保留 `atBrand()` 判定，命中 `'` + `Ident` + 非 `'` 时消费片段并发词法错误（归码 `E0105`）附迁移提示 `"Arena 品牌语法已由 P-35 移除，请删去 '<ident>"` |
| **1. 解析** | `compiler/src/frontend/rd_parser.ts:785,791-794,886-944` | **删/改** | 删 `parseTypeArgs` 的 `"brand"` 分支；`parseRefType` 删 `brand` 局部变量与 `arena('a)`/`arena(mut, 'a)` 解析逻辑，更新 `:900` 报错提示为只接受 `arena(mut)`；`:944` 构造 `TypeRef` 不再写 `brand` |
| **1. AST** | `compiler/src/frontend/surface_ast.ts:23,83-84,112-119` | **删** | 删 `TypeBrand` 定义与联合体成员、`TypeRef.brand` 字段及 `typeKey` 序列化中的 `brand`/`TypeBrand` 分支 |
| **1. 打印/项导出** | `compiler/src/frontend/ast_printer.ts:122,151` | **删** | 删 `case "TypeBrand"` 与 `t.brand !== null` 分支 |
| **1. 蓝图签名** | `compiler/src/frontend/blueprint_signature.ts:115-116` | **删** | 删 `TypeRef` 中的 `t.brand` 拼接与 `case "TypeBrand"` |
| **1. 迁移项导出** | `compiler/src/frontend/surface_terms.ts:40`、`type_terms.ts:30,46,86` | **删** | 删 `"TypeBrand"` 类型名集合项、`t.brand !== null` 分支与 `case "TypeBrand"` |
| **1. 文法同步与探针** | `compiler/src/grammar/ebnf_sync.ts:46,172`、`production_probes.ts:88,192` | **删** | 删 `"Brand"` 词法项白名单、`"TypeArg"` 的 Brand deferred 说明、`ArenaArgs` 与 `Brand` 探针条目 |
| **1. 特性门禁** | `compiler/src/syntax/types/index.ts:14,21-37`、`new_expr/index.ts:126` | **删/改** | `types/index.ts` 删 `"ArenaArgs"`、删 `TypeRef(arena)` `ref.brand !== null` 门禁条目、删 `TypeBrand` 门禁条目；`new_expr/index.ts:126` 注释去品牌说明（标 P-35 已移除） |
| **2. Core AST** | `compiler/src/core/ast.ts:124,138,147,265,268-272` | **删** | 删 `TypeBrand` 定义/联合体成员/`childTypes` 分支与 `TypeRef.brand` 字段 |
| **2. 名字解析** | `compiler/src/resolve/resolver.ts:496` | **删** | 删 `case "TypeBrand"` |
| **3. 内建索引与同步** | `compiler/src/sema/builtin_index.ts:400`、`sema/builtin_sync.ts:1465` | **改** | `builtin_index.ts:400` 改为 `if (t.ctor === "arena")`；`builtin_sync.ts:1465` 删 `∧ ¬ContainsBrand(T)` 改为 ``"`T` *(`¬IsView(T)` 且非 `void`/`never`，否则报 `E0340`)*"`` |
| **3. 类型查询（`D243`）** | `compiler/src/sema/type_id.ts:150-223,486,511-518,587,688` | **删/改** | ① 删除整个 `containsBrand` 函数（`:150-223`）及 `case "TypeBrand"`（`:486,688`）与 `:587` 的 `a.kind !== "TypeBrand"` 过滤；② `:511-518` `evalLayout` 对 `t.ctor === "arena"` 增加 `inner.kind === "TypeSlice"` 分支：先检查 `evalLayout(inner.elem, ctx, typeParams, seen) !== null`，再返回 `evalFieldsLayout([u32Field, u32Field, ptrField, ptrField])`（64 位 24B / align 8，32 位 16B / align 4）；更新 `:511` 注释去品牌 |
| **3. 结构良构** | `compiler/src/verify/type_wellformed.ts:19,30,32,37,51-65,96-99` | **删/改** | 删 `E0303` 常量、`FIX[E0303]`、`"TypeBrand"`、`case "TypeBrand"`、`brandOk` 参数及 `BumpArena` 特判；`:63` `E0331` 去掉 `&& t.inner.brand === null`；清理 `:32`、`64` 文案里的品牌措辞 |
| **3. 谓词封闭表** | `compiler/src/verify/predicates.ts:159-161,193,199,336,370,401,435,467,501,533,574,629` | **删/改** | 删所有 `case "TypeBrand"` 与 `a.kind !== "TypeBrand"`，更新注释 |
| **3. Arena 定型** | `compiler/src/verify/arena/arena_typing.ts:5,53-61,215-235,373-384,503-504` | **删/改** | ① `ArenaRefType` 删 `readonly brand: null`，`isUnbrandedArena` 简化为仅判 `t.kind === "TypeRef" && t.ctor === "arena"`（可保留导出名或重命名并同步调用点；为最小化扰动可保留 `isArenaRef` / 清理注释）；② 删除 `:373-384` 的 `if (methodName === "narrow_to")` 分支（让其自然落到 `:420` 报 `E0339`）；③ 清理文案中“无品牌”冗余措辞（不改码）；④ **保留 6 处 `// TEMP(T13)` 不动** |
| **3. Arena 所有权** | `compiler/src/verify/arena/arena_ownership.ts` | **不动** | `W0204` 保留至 1d 退役；本文件未引用 `TypeBrand` 或 `.brand` |
| **3. `decl_check` 诊断码** | `compiler/src/verify/decl_check/codes.ts:179,203-204` | **改** | `:179` `FIX[E0340]` 删 `与含 ~brand 的类型`；`:203` `FIX[E0329]`、`:204` `FIX[E0331]` 删品牌措辞（不提前写 `@safe` 放行，留 1d） |
| **3. `decl_check` 兼容** | `compiler/src/verify/decl_check/compat.ts:41,99-108,116,133,139,167-173,372-373,478-482,527` | **删/改** | 删 `act.brand === null` 条件、删 `:101-104` branded `gated` 跳过、删 `:168-170` `TypeBrand` 分支（`:172` skip 标签改 `"compat/const_arg"`）、删 `:372-373` `typeSame` `case "TypeBrand"`、清理 `:482` 文案 |
| **3. `decl_check` 约束/类型树** | `compiler/src/verify/decl_check/bounds.ts:1040-1042,1061,1068,1072` | **改** | `:1041` 删 `t.brand !== null` 分支，对 `arena` 报 `E0304` 时给出准确建议（`arena` 已内建 null，不可写 `arena? T`，要装可空值经具名 struct 字段）；`:1068` 删 `&& innerResolved.brand === null`；`:1061,1072` 删外层 `?` 合法列表里的 `arena('a)` |
| **3. `decl_check` 合成与调用** | `compiler/src/verify/decl_check/synth.ts:564-588`、`call_sig.ts:204-210`、`context.ts:567,634`、`unprovable.ts:84` | **删/改** | `synth.ts` 删 `arenaBrand` 提取与 `TypeRef` 构造里的 `brand: arenaBrand`；`call_sig.ts` 删 `:204-210` `c.name === "narrow_to"` 特判；`context.ts:634` 改为 `if (t.ctor === "arena") return deferredOwnerIn(t.inner, d + 1);`；`unprovable.ts:84` 删 `\|\| (tt.ctor === "arena" && tt.brand !== null)` |
| **3. `decl_check` 主检查/CTFE** | `compiler/src/verify/decl_check/check.ts:21,614,619,1084-1085`、`ctfe.ts:7,193` | **删/改** | 移除 `containsBrand` 导入与全部调用，清理 `E0340` 报错文案里的 `含 ~brand 的类型` |
| **3. `decl_check` 字面量/模式/工具** | `compiler/src/verify/decl_check/literals.ts:148`、`patterns.ts:181,295,297`、`type_utils.ts:42,69,331,493,496`、`member_access.ts`、`dyn_downcast.ts:52,55` | **删/改** | `literals.ts:148` 改为 `if (want.ctor === "arena") return OK;`；`patterns.ts:181,295` 删 `brand === null` 判断；`type_utils.ts` 删 `"TypeBrand"` / `case "TypeBrand"` 与 `:493,496` 的 `brand: null`；`dyn_downcast.ts:52,55` 删 `brand: null` |
| **3. BorrowCFG 与所有权** | `compiler/src/verify/borrow_cfg/build.ts:139,170`、`ownership_checker.ts:1460` | **删/改** | `build.ts:139` 去掉 `&& t.brand === null`、`:170` 删 `case "TypeBrand"`；`ownership_checker.ts:1460` 更新注释去品牌说明（`W0204` 逻辑保留至 1d） |
| **4. 参考后端** | `compiler/src/backend/js/gen.ts:117,541`、`backend/js/run.ts` | **改 / 不动** | `gen.ts:117` 删 `brand: r.brand`；`:541` `ArenaError` 变体表从 `["Invalid", "BrandMismatch"]` 改为 `["Invalid"]`（`Borrowed` 留 1d）；`run.ts` 无品牌字样，不动 |
| **工具** | `compiler/tools/p22_impact.ts:34` | **删** | 删 `"TypeBrand"` 字符串（避免与已删除 AST 节点名漂移） |

#### 附：`TypeRef` / `TypeBrand` 全仓构造与浅拷贝触点复核（对照旧日志 §2.3 & §3.2）

- **旧日志 §2.3 的 14 组 25 处构造/浅拷贝点**：
  - 全部 `TypeBrand` 构造点（`rd_parser.ts:793`）→ **删除**；
  - 全部显式写入 `brand:` 的 `TypeRef` 构造点（`rd_parser.ts:944`、`verify/dyn_downcast.ts:52,55`、`verify/decl_check/synth.ts:583,587`、`verify/decl_check/type_utils.ts:493,496`）→ **删去 `brand` 属性**（`tsc --strict` 静态保证无遗漏写入点与无残留读取点）；
  - 全部 `{ ...t, inner }` 浅拷贝点（`borrow_cfg/build.ts`、`predicates.ts`、`bounds.ts`、`ctfe.ts`、`type_utils.ts`、`type_id.ts`、`run.ts`、`gen.ts`）→ 因 `brand` 字段从类型定义删除，浅拷贝自动干净，无需额外改动。
- **旧日志 §3.2 的 12 处类型相等/比较/键化/序列化入口**：
  - 删去 `TypeBrand` 与 `TypeRef.brand` 后，所有 12 处入口均不存在品牌维度；其中 #1（`compatCo`）、#2（`TypeBrand`）、#8（`builtin_index`）、#9（`containsBrand`）、#10（`evalLayout` 24B）、#11（`blueprint_signature`）、#12（`borrow_cfg`）均按上表精确清理或修复。

### 2.2 真值源与生成物触点

| 真值源 | 修改内容 | 同步命令 | 受影响的生成物（禁手改） |
| :--- | :--- | :--- | :--- |
| `docs/design/specs/next/00_syntax_and_control_flow.md` 附录 A | 删 `Brand`、`ArenaArgs`、`TypeArg` 中的 `Brand`；`RefCtor` 改 `"arena" , [ "(" , "mut" , ")" ]` | `node src/jenny.ts grammar-sync` | `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts` |
| `docs/design/specs/next/08_diagnostics_registry.md` §2、§3 | 退役 `E0303`/`E0321`/`E0330`/`E0332`/`E0333`/`E0334`（状态改 `退役`，全名入 §3）；清理 `E0216`/`E0304`/`E0325`/`E0331`/`E0340`/`E0345`/`W0306` 品牌措辞 | `node src/jenny.ts diag-sync` | `compiler/src/diagnostics/registry.gen.ts` |
| `library/builtin/domains.jni`、`library/builtin/arena.jni`（+ `sema/builtin_sync.ts:1465`） | `domains.jni` 删 `BrandMismatch`；`arena.jni` 删全部品牌形态说明；`builtin_sync.ts` 删 `¬ContainsBrand(T)` | `node src/jenny.ts builtin-sync` | `docs/design/specs/next/10_builtins_registry.md`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts` |
| `docs/design/specs/next/09_attributes_registry.md` | **不动**（`@safe` 扩放行 `E0329` 与删 `W0204` 归 `S2.3-1d`） | 仅验证 `attr-check` | 无变化 |

### 2.3 规范卷与内建触点（按节列出品牌条款与 supersede 注记）

每处改写均标注“（P-35，2026-11-24 拍板，`S2.3-1b` 落地）”。**核查确认**：逐卷检查全部品牌条款后，**不存在“删去品牌条款后改变无品牌语义或留下 P-35 未覆盖缺口”的情形**；涉及 `@safe` 放行 `E0329`、`W0204` 退役、`E0322` 局部溯源、`active_reads`/`ArenaError.Borrowed`/`ARENA_STALE_ACCESS` 的段落在本单仅删去品牌字样，保持无品牌既有语义，留给 1d 统一改写。

| 规范卷 | 章节与行号（`HEAD 1f9d0200`） | 处置 | 具体改写与 supersede 注记 |
| :--- | :--- | :---: | :--- |
| **`next/04`** | 卷首注记（L4–L10、L19–L20） | **改（首轮部分完成，返工 1 补全）** | 首轮 `a6c33acc` 顶部增 **2026-11-24 P-35 注记**（L4）并更新成熟度（L3），漏加 L6～L8/L19～L20 指向；**返工 1 `8aa8c6ff`** 按验收报告 §7 补全 L6（M-S2）、L7（第十一轮）、L8（第七轮）、L10（验证状态）、L19（命名纪律）、L20（第五/六轮）六条历史注记的 P-35 supersede 指向（L5 `S2.3-0` 仅提 `W0204`，归 1d 且已在 L4 覆盖，不重复加注） |
| **`next/04`** | §0.1（L59–L123） | **改（首轮部分完成，返工 1 补全）** | 首轮 `a6c33acc` 新增第十三轮（第 49–51 条）并为第十二轮（第 48 条）加 supersede，遗漏第四～十一轮逐条加注；**返工 1 `8aa8c6ff`** 按验收报告 §7 补全第四轮（#16–17）、第五轮（#18–19、L67 配套候选）、第六轮（标题及 #20–26）、第七轮（#30、#32）、第八轮（#34、#35）、第十轮（#43）、第十一轮（#46、#47）全部含品牌条目的 supersede 注记（保留历史原文；第 11 条已有 M-S2 恢复注记不重复加注） |
| **`next/04`** | §0.4（L142）、§1.1（L156,157,161）、§1.2（L170）、§1.3（L183–200）、§2（L221） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：§1.1/§1.2 删品牌变体；§1.3 示例 `parse_expr`/`compile_unit` 改为无品牌形态，说明改为 `new arena(a) T { ... }` 恒产出 `arena(mut) T` 且一律免标注（P-35 R6） |
| **`next/04`** | §4 引言（L302）、§4.1（L306–345） | **改（首轮改 §4.1，返工 1 补 L302）** | 首轮 `a6c33acc` 完成 §4.1 删带品牌段落、`ArenaError.BrandMismatch` 与品牌存活/非空分支；**返工 1 `8aa8c6ff`** 补全 §4 引言 L302 对第六轮品牌参数与瘦指针的 P-35 supersede 注记 |
| **`next/04`** | §4.2（L350,361,390） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：删 `arena(mut, 'a) T`、`带品牌 Eq + Hash` 与 `或品牌给出同寿证明`（不提前改语义，留 1d） |
| **`next/04`** | §4.3（L397） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：子原则 1 删 `（品牌失配报 E0321，附录第 14 条）` |
| **`next/04`** | §4.4～§4.6（L402–427） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：整三节注明已由 P-35 废除品牌体系取代，移除品牌参数表与品牌代码块，保留 `from`、`E0322` 与 `(idx, gen)` 存续说明 |
| **`next/04`** | §4.7（L428–449） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：删带品牌段落与表末行，清理对比措辞（`W0204`/`E0322` 留 1d） |
| **`next/04`** | §5（L455–485） | **改（首轮改正文，返工 1 补 L455/L472/L476）** | 首轮 `a6c33acc` 删品牌形态 `Document` 段落及代码块，漏清理 L455 与 L472/L476 注释；**返工 1 `8aa8c6ff`** 补全 L455 验证状态行 supersede 注记并删去 L472/L476 注释中的“不带品牌”对比措辞（不改代码语义） |
| **`next/04`** | §6.1（L493–510） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：去掉与品牌对照的“不带品牌的”限定语（保留 `W0204`/`@safe` 现行说明至 1d） |
| **`next/04`** | §6.5（L534–558）、§6.6（L560–625） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：表格删品牌变体，§6.5/§6.6 示例代码改无品牌形态，确保 `spec_audit` 零新增失败 |
| **`next/04`** | §9.2（L674–679） | **改（首轮完成）** | 首轮 `a6c33acc` 完成：删品牌参数体系与虚假品牌措辞，注后端消除前提留 `S2.3-1d` |
| **`next/04`** | 附录 A/B（L698–704,722–724）、附录 D（L737–887） | **改（首轮改附录 D，返工 1 补附录 A/B）** | 首轮 `a6c33acc` 完成附录 D 废止注记与 2 处历史代码块改 `text` 围栏，遗漏附录 A/B 历史条目短注；**返工 1 `8aa8c6ff`** 按验收报告 §7 补全附录 A L698～L704（7 条品牌条目）与附录 B #14～#16（`E0321`、品牌标注传播、收窄联动）的 P-35 supersede 短注 |
| **`next/00`** | §1.3(L60)、§1.7(L154–155)、§1.7.1(L166,175–176,184)、§2.1(L203)、§5.2(L379)、§9 #2(L555)、附录 A(L648,652,659,675,802) | **改/删** | §1.3 与 §9 #2 恢复为“严禁 `view struct` 与 `<'a>` 生命周期标注（无例外）”；§1.7 删 `E0303` 行、改 `E0331` 行去品牌；§1.7.1 外层 `?` 合法列表删 `arena('a)`、矩阵表头删 `/ arena('a)` 与 `/ arena(mut, 'a)` 及内文品牌注、L184 删品牌句；§2.1 L203 改写为所有 `new arena(a) ...` 均免标注（P-35 R6）；§5.2 L379 删`/品牌`；附录 A 删 `ArenaArgs`、`Brand` 与 `TypeArg` 的 `Brand` 分支 |
| **`next/01`** | §1.2(L102,107)、§2.2(L338,366,369)、§4.1(L527)、§4.3(L559) | **改/删** | §1.2 统一 `arena` 族为 C15 规范化 `Eq`、禁 `Hash`/`Ord`（删带品牌 `Eq + Hash` 支）；§2.2 删“品牌”原因词与 `ContainsBrand(T)` 约束；§4.1 删 `ContainsBrand(T)`；§4.3 删“品牌”整行 |
| **`next/08`** | §2(L66,81,82,99,103,108–112,118,123,166)、§3 | **改** | 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`（状态改 `退役`，全名移入 §3）；删去 `E0216`、`E0304`、`E0325`、`E0331`、`E0340`、`E0345`、`W0306` 中的品牌措辞（注：`E0301`/`E0322`/`E0329` 在 `next/08` 原文已无品牌措辞，核对确认不动；`W0204` 与 `ARENA_STALE_ACCESS` 留 1d） |
| **`core/00`** | §1(L22,36)、§3.2(L92–95)、§4.1(L114,118,120)、§5(L196–197,199)、§6(L221)、§9(L332)、§11(L568)、附录(L652,716) | **改/删** | 删 L93 `arena('a) T` 行、L197 带品牌可空行与 L568 `E0303/E0321/E0332–E0334` 品牌规则行；清理其余各行品牌旁注并加 P-35 supersede 注记（保留历史记录段 L36 史证并补第十三轮注） |
| **`core/01`** | §6(L261) | **改** | 外层 `?` 合法列表删 `arena('a)`（仅留 `heap`、`gc`、`handle(own)`、`raw`） |
| **`core/03`** | 卷首(L13)、§3.2(L91)、§4(L317,351,369,381,392–393) | **改** | 清理各处 Arena 品牌参数旁注，加注“P-35 已废除 Arena 品牌系统，视图 `from` 逃生舱独立维持 deferred” |
| **`core/05`** | §6(L133,140,144,147,151) | **改** | L140 删品牌形参禁 `mut` 句；L144 删品牌匹配/`E0321`/`gc` 路径品牌展宽；L151 删 `E0321`/`E0330`/`E0332`/`E0333`/`E0334` 与 `ArenaError.BrandMismatch` |
| **`next/02`** | §5.1(L338) | **改** | 域绑定表第 3 行删 `arena('a) U`、`arena(mut, 'a) U`、`arena('a) str`、`BumpArena<'a>`，补 `arena []U`、`arena(mut) []U` 对齐现行 5 形态 |
| **`next/03`** | §8.6(L564,588–590) | **改/删** | L564 删品牌宿主旁注；删除第 6 条“品牌字段展宽”（加注已由 P-35 废除） |
| **`next/05`** | §1.2(L89)、§4.1(L350) | **改** | 两处引用 `next/00 §1.7.1` 外层 `?` 合法列表删去 `arena('a)` |
| **`specs/README.md`** | §2 卷表(L54) | **改** | `next/04` 摘要删“品牌参数” |
| **`runtime/03_arena_and_handle_rt.md`** | §2(L34,37) | **改/删** | 删 L37 带品牌 `arena('a) T` 免检条目，L34 去“无品牌”限定语 |
| **`library/builtin/arena.jni`** | 文档表(L11–16,22–27,34,43,49) | **改** | 删全部品牌形态说明（`BumpArena<'a>`、`arena('a)`、`arena(mut, 'a)` 等）；不提前改 `get()`/`set()` 运行期借用说明（留 1d） |
| **`library/builtin/domains.jni`** | `ArenaError`(L78) | **删** | 删 `BrandMismatch = "arena brand token does not match"`（`Borrowed` 留 1d） |
| **`next/10`** | 生成物 | **自动同步** | 经 `builtin-sync` 自动更新 |

---

## 3. 退役码语料处置（先例核查）

在 Git 历史中查得 **3 次已退役诊断码的语料处置先例**，口径完全一致：

1. **`E0905` 退役**（`94d16f38`，2026-10-31，`G-22`）：直接**删除整个 `compiler/tests/spec_corpus/E0905/` 目录**。
2. **`W0301` 退役**（`142b8346`，2026-11-09，台账 `D25`）：直接**删除整个 `compiler/tests/spec_corpus/W0301/` 目录**（相关场景改入目标新码 `E0304/`）。
3. **`E0706` 退役**（`f7395599`，2026-11-22，`G-04`）：直接**删除整个 `compiler/tests/spec_corpus/E0706/` 目录**并清空 `EXEMPT.md`。
4. 另：`E0712`、`E0509`、`E0209`、`E0503`、`E0708` 等已退役码在 `compiler/tests/spec_corpus/` 中均无目录；`tools/spec_corpus.ts` 解析 `next/08` 时自动排除状态为 `退役` 的码。

**结论（有明确先例，无需 `NEED_HUMAN`）**：照先例**整目录删除 6 个退役品牌码的 12 个语料文件**：
- 删除 `compiler/tests/spec_corpus/E0303/`（`E0303-N1.jn`、`E0303-P1.jn`）
- 删除 `compiler/tests/spec_corpus/E0321/`（`E0321-N1.jn`、`E0321-P1.jn`）
- 删除 `compiler/tests/spec_corpus/E0330/`（`E0330-N1.jn`、`E0330-P1.jn`）
- 删除 `compiler/tests/spec_corpus/E0332/`（`E0332-N1.jn`、`E0332-P1.jn`）
- 删除 `compiler/tests/spec_corpus/E0333/`（`E0333-N1.jn`、`E0333-P1.jn`）
- 删除 `compiler/tests/spec_corpus/E0334/`（`E0334-N1.jn`、`E0334-P1.jn`）

同步在 `compiler/tests/spec_corpus/E0105/` 新增品牌移除反例（覆盖 `BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) []T` 等，期望 `E0105`），在 `E0339/` 新增 `p.narrow_to(a)` 反例（期望 `E0339`），在 `E0340/` 新增 `D243` 正反例（`typeid<BumpArena>()` / `typeid<Document>()` / `typeid<arena Node>()` 接受）。`spec_corpus --strict` 覆盖率将从 `128/128` 洁净更新为 `122/122`。

---

## 4. 全仓品牌写法文件清单与逐项处置

### 4.1 `compiler/tests/`（语料与单测）

| 文件 | 现状品牌写法 | 处置 |
| :--- | :--- | :--- |
| `spec_corpus/{E0303,E0321,E0330,E0332,E0333,E0334}/*`（12 文件） | 6 个退役品牌码正反例 | **删除**（照 §3 先例） |
| `spec_corpus/E0109/E0109-N17.jn`、`E0109-N18.jn` | `BumpArena<'a>`、`arena('a)`、`arena(mut, 'a) []AstNode` | **删除**（品牌已废除，不再属 `E0109` 延迟门禁；品牌移除测试改入 `E0105/`） |
| `spec_corpus/E0109/E0109-N19.jn` | `p.narrow_to(a)?` | **删除**（`narrow_to` 已移除，改入 `E0339/` 测未知方法） |
| `spec_corpus/E0329/E0329-P1.jn` | `mode: gap`，`a: BumpArena<'a>, n: arena('a) Node` | **删除**（`E0329` 已有 `E0329-P2.jn` `mode: run` 覆盖无品牌正例；`@safe` 直访正例归 1d） |
| `spec_corpus/E0331/E0331-P1.jn` | `mode: gap`，`n: arena('a)? Node` | **删除**（`arena('a)?` 例外已废除；`E0331` 已有 `E0331-P2.jn` `mode: run` 覆盖无品牌正例） |
| `spec_corpus/W0204/W0204-P1.jn` | `mode: gap`，`keep_branded(a: BumpArena<'a>)` | **删除**（品牌豁免已废除；`W0204` 已有 `W0204-P2.jn` `mode: run` 覆盖 `@safe` 正例；`W0204` 整体归 1d 退役） |
| `spec_corpus/E0322/E0322-N1.jn` | 无品牌源码，仅 `// known:` 注释指向旧 1b | **改注释**（`known` 改指 `T-20261124-s2-3-1d-safe-direct-access`） |
| `tests/lexer/run_tests.ts:94-98` | 测 `'a`/`'arena` 产出 `"brand"` token | **改期望为 `E0105`**：断言 `'a` / `'arena` 报含迁移提示的词法错误且不产出 `"brand"`，`'a'` / `'\n'` / `'_'` 正常产 `"char"`，`'1x` 仍报未闭合字符字面量 |
| `tests/parser/coverage_table.ts:64,65,72,160` | `RefCtor`/`ArenaArgs`/`TypeArg` 含 `'a`、`LEXICAL` 含 `"Brand"` | **改无品牌 / 删**：`RefCtor` 改 `arena(mut) Node`、`TypeArg` 改 `BumpArena`、删 `ArenaArgs` 行与 `"Brand"` |
| `tests/parser/run_tests.ts:163-176` | 测 `BumpArena<'a>` / `TypeBrand` / `ArenaArgs` 顺序 | **改无品牌 / 改期望为 `E0105`**：保留嵌套泛型 `Vec<Vec<i64>>` 与 `arena(mut) Cell` 往返，新增 `arena('a) Node` / `BumpArena<'a>` 报 `E0105` 断言 |
| `tests/grammar/run_tests.ts:38-39` | 断言产生式数 = `143` | **改计数**：删 `ArenaArgs` 与 `Brand` 后更新为 `141` |
| `tests/c1_gate/run_tests.ts:120,156,169` | 测品牌 `arena('a)` / `BumpArena<'a>` 报 `E0109` | **删品牌用例**：仅测剩余未放开域 `gc`/`shared`/`raw`/`new gc` |
| `tests/naming/run_tests.ts:79-85` | 断言 `termOf("arena('a) Node")`、`termOf("BumpArena<'a>")` | **删两行品牌断言**（保留 `Handle<Node>`、`Shared<Node, Mutex>`、`(i64, bool)`；冻结基线与 `accepted_diffs.json` **不动**） |
| `tests/predicates/run_tests.ts:215-216,236` | 数组含 `arena('a) Vec3`、`arena(mut, 'a) Vec3`、`arena('a) str`、`BumpArena<'a>` | **删品牌项**（保留无品牌 5 形态与 `BumpArena`） |
| `tests/diagnostics/run_tests.ts:47-51,80-87` | 断言总码 137（退役 8）、别名 21、编译器使用 110 码 | **更新计数**：退役 8 → 14、别名 21 → 27、编译器使用 110 → 109（删 `E0303`）；`landing` 表补 6 退役码核验 |
| `tests/sema/syntax_tests.ts:565,578-579,732-752` | 测 `E0303` 及 `D202` `arena('a) ([]u8)?` 修复建议 | **删/改**：删 `E0303` 用例；`D202` 测试改为断言无品牌 `arena ([]u8)?` 报 `E0304` 且不建议冗余 `arena? T`（引导具名 struct 包装） |
| `tests/naming/accepted_diffs.json`、`tests/surface/baseline/*.json` | 历史冻结基线快照 | **不动**（SHA256 冻结校验） |

### 4.2 `library/` 与 `benchmarks/`

| 路径 | 现状 | 处置 |
| :--- | :--- | :---: |
| `library/builtin/arena.jni` | 文档表 15 处品牌形态说明 | **改**（删全部品牌形态说明，跑 `builtin-sync`） |
| `library/builtin/domains.jni` | L78 `BrandMismatch` 变体 | **删**（删 `BrandMismatch`，跑 `builtin-sync`） |
| `library/std/` | 实扫 0 处品牌写法 | **不动** |
| `library/archive/v2.0_std/*` | v2.0 只读归档目录 | **不动**（`preflight` 禁止修改） |
| `benchmarks/seed_10/B02_http_parser/http_parser.jni`、`stage2_mem/B14.../http_view.jni`、`eval/jenny_syntax_card.md` | 仅在说明文字中提及“消除 Rust `<'a>` / NEVER write `<'a>`”，无 Jenny 品牌代码 | **不动** |
| `benchmarks/**/*.rs` | Rust 对照参考实现（生命周期 `'a`） | **不动** |

### 4.3 规范示例与历史探针

- **规范示例（`docs/design/specs/`）**：§2.3 全部列出，`next/04` §1.3、§4.4、§5、§6.5、§6.6 示例全部改为无品牌形态或移除品牌对照块（附录 D 历史伪代码转 `text` 围栏），确保 `spec_audit` D3 零新增失败。
- **`docs/tests/` 下的历史探针（不动，只列出）**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/{m2a_arena_brand,m2e_arena_brand_nullable}.jn`（2 个）
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h202.jn`（1 个）
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/{r01,r02,r05,r05b,r06,r06b,r06c,r07,r08,r09,r12,r13,r14,r15,s01,s03,s04}_*.jn`（17 个）
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/{v09_hash_branded,v11_branded_slice_ro_binding_write}.jn`（2 个）
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/{h08_brand_gate_still_closed,h14_narrow_to_gate,h17_brand_closure_param}.jn`（3 个）
  - 另：`docs/design/specs/tests/` 下的历史推演报告均只读不动；仅 `regression_catalog.md` 按需同步门禁基线说明（不删历史 ID，确保 `regress --catalog` 一致）。

---

## 5. 失败关闭（FC）防线清单（按 AST 消费点系统清点）

按 `implementation_sop.md §4.2 #4` 与本单要求，按全链路 **AST / 词法 / 语义消费点** 穷举所有可能消费品牌写法、`arena` 指针或类型查询的位置，确保删除品牌后**不存在任何静默滑入 `external` / `gated` 放行的漏洞**：

| 编号 | 消费点类别 | 覆盖的具体阶段 / AST 节点 | 失败关闭防线（未识别或非法形态必拒） | 目标诊断 / 断言 |
| :-: | :--- | :--- | :--- | :--- |
| **FC-1** | **词法单引号消费点** | `Lexer` 遇到 `'` 起始的任意输入：`'a`（品牌残留）、`'a'`（正常字符）、`'\n'`/`'\u{41}'`（转义字符）、`'ab'`（多字符）、`''`（空字符）、`'1x`（非标识符未闭合） | ① `'` + `Ident` + 非 `'`：不产出 `"brand"` token，直接发带 P-35 迁移提示的词法错误；② 其余一律走 `scanChar()`：合法单字符/转义产 `"char"`，长度 ≠ 1 或未闭合按既有逻辑发词法错误；全仓不再存在 `kind === "brand"` 记号 | `E0105`（带迁移提示 / 原未闭合文案） |
| **FC-2** | **语法类型头与实参消费点** | `rd_parser`: `RefCtor`（`arena(...)`）、`TypeArg`（`T<...>`）、`NewExpr`（`new arena(a) ...`）、`TypeFn`、`TypeTuple`、`TypeArray`、`TypeSlice`、`TypeNullable`、`StructDecl`/`EnumDecl`/`TypeAliasDecl`/`FnDecl`/`ImplDecl`/`ValStmt`/`VarStmt`/`ClosureExpr` 内一切类型位 | ① `arena(...)` 括号内仅接受单个 `"mut"`，任何其他参数（含逗号第二参）直接报语法错；② `TypeArg` 不再接受品牌分支；③ `TypeRef` 与 `TypeExpr` 联合体静态删除 `brand` / `TypeBrand`，由 `tsc --strict` 编译期封死任何下游构造或访问 | `E0105` + `tsc` 静态类型检查 |
| **FC-3** | **引用构造器良构消费点** | `type_wellformed.ts` 与 `decl_check/bounds.ts` 的 `TypeNullable`、`TypeRef`（含括号分组、类型别名展开、泛型实例化点 `E0305`） | ① 所有 `arena? T` / `arena(mut)? T` / `arena? str` / `arena? []T` / `arena(mut)? []T`（含别名展开后）无例外报 `E0331`（不再有品牌例外）；② `arena T?` / `arena(mut) T?`（含分组与别名展开）报 `E0304`（泛型代入报 `E0305`）；③ `arena(mut) str` 报 `E0323`；④ `arena dyn` / `arena fn` 报 `E0304`；⑤ `arena` 内层非 `ArenaStorable` 具体类型报 `E0327`、缺约束泛型形参报 `E0515` | `E0331` / `E0304` / `E0305` / `E0323` / `E0327` / `E0515` |
| **FC-4** | **类型兼容与隐式脱壳消费点** | `decl_check/compat.ts`（`compatCo` / `typeSame` / `heapUnboxSite`）、`literals.ts`、`arena_typing.ts`（`noteArenaCompat`） | ① 删除 `compat.ts:101-104`、`168-170`、`context.ts:634`、`unprovable.ts:84` 全部品牌 `gated` 跳过；② 所有 `arena` 类型统一走肯定式兼容：跨构造器拒（`E0345`），`arena → arena(mut)` 拒（`E0324`），`arena(mut) []T → arena []T` 发 `W0306`，`arena T → T` 隐式脱壳拒（`E0216`）；③ `null` 字面量对全部 `arena` 形态合法 | `E0345` / `E0324` / `E0216` / `W0306`；零品牌 `gated` skip |
| **FC-5** | **直接访问表达式与语句消费点（`T13` 保持）** | `FieldExpr`（`p.f`）、`AssignStmt`（`p.f = v` / `*p = v` / `s[i] = v`）、`MethodCallExpr`（`p.m()`）、`UnaryExpr(*p)`、`IndexExpr(s[i])`、`ForStmt(for x in s)`、`OptChainExpr` | ① 保留 `arena_typing.ts` 全部 6 处 `TEMP(T13)`，对 `arena` 指针直接访问一律继续失败关闭报 `E0329`（只读写先报 `E0324`，`arena str` 单点下标报 `E0339`）；② 删除 `narrow_to` 在 `arena_typing.ts` 与 `call_sig.ts` 的特判后，`p.narrow_to(...)` 不再走门禁或伪返回类型，直接失败关闭报 `E0339` | `E0329` / `E0324` / `E0339` |
| **FC-6** | **模式匹配与解构消费点** | `decl_check/patterns.ts`（`checkPatternShape`、`checkExhaustive`） | 删除 `ty.brand === null` 冗余条件后，对所有 `arena` 指针上的结构/变体/非空字面量模式继续报 `E0216`（不因删字段意外绕过）；`match` 非通配穷尽性继续按不可枚举类型要求 `_` 或绑定臂（`E0337`） | `E0216` / `E0337` |
| **FC-7** | **类型查询与物理布局消费点（`D243`）** | `sema/type_id.ts`（`evalLayout`、`evalTypeId`、`canonicalTypeParts`）、`decl_check/check.ts`、`decl_check/ctfe.ts` | ① 删除 `containsBrand` 后，`typeid<T>()` 仍严格拦截 `IsView(T)`、`void`/`never`、`dyn`、含开放泛型形参复合类型（`E0340`，含泛型实例化点两阶段复查）；`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` 合法产生确定性非零指纹；② `evalLayout` 对 `arena []T` / `arena(mut) []T` 先递归检查 `evalLayout(inner.elem)`（元素无定长布局时仍返回 `null` → `E0340`，不盲返 24B），元素合法时返回 64 位 24B / align 8（32 位 16B / align 4）；`arena str` 维持 24B，`arena T` 维持 16B | `E0340`（视图/无定长布局）；24B（`arena []T`） |
| **FC-8** | **下游所有权、BorrowCFG 与参考后端消费点** | `borrow_cfg/build.ts`、`ownership_checker.ts`、`arena_ownership.ts`、`backend/js/gen.ts` | ① `borrow_cfg/build.ts` 对全部 `arena` 构造器统一映射为 `trivial` 非视图 `CoreType`（不再落回 `unknown`）；② `ownership_checker.ts` 继续执行 `E0328` / `E0202` / `W0204` / `E0325`（保留至 1d 切换）；③ `gen.ts:541` 移除 `ArenaError.BrandMismatch`，引用 `ArenaError.BrandMismatch` 在前端/语义层报 `E0339`（无此变体），不会出现检查器拒绝而后端残留变体的不一致 | `E0339` / 零 `unknown` 回落 |

---

## 6. 基线实测与先红用例（`HEAD 1f9d0200` 实跑）

### 6.1 门禁基线（实测）

- **`spec_corpus --strict`**：覆盖 `128 / 128` 码；共 `1965` 条（`run 1921/1921`、`gap 39`、`known 5`）。
- **`spec_audit`**：`D1 22`、`D2 0`、`D3 19`（`04_arena.md` 占 5 段）、`D3f 39`（`04_arena.md` 占 5 段，含附录 D L791/L899 两段）、`D4 68`、`D5 75`。

### 6.2 五组先红用例实测现状（交接单第 0 步第 5 项）

| 用例 | 实测命令 / 源码 | `HEAD 1f9d0200` 实测现状 | 1b 落地后预期 |
| :--- | :--- | :--- | :--- |
| **`n08`** | `run_probes.mjs` `n08_brand_bumparena_removed`（`var a: BumpArena<'a> = BumpArena.new(4096)`） | 默认：`E0109`；`--allow-vnext`：**零诊断**（红！） | 默认与 `--allow-vnext` 均报 **`E0105`**，且附迁移提示“Arena 品牌语法已由 P-35 移除，请删去 `'a`” |
| **`n09`** | `run_probes.mjs` `n09_brand_ref_removed`（`fn bad(a: BumpArena<'a>, p: arena('a) Node) -> i64`） | 默认：`E0109`；`--allow-vnext`：**零诊断**（红！） | 默认与 `--allow-vnext` 均报 **`E0105`**，且附迁移提示 |
| **`v07`** | `docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v07_lexer_unterminated_char.jn`（`val c: char = '1x`） | 默认与 `--allow-vnext` 均报 `E0105` `[词法] 未闭合的字符字面量` | **保持不变**（`'1x` 首字符为数字非 `Ident`，不误报 P-35 品牌提示；正常 `'a'` / `'\n'` 保持合法） |
| **`D243` ① `typeid`** | 临时用例：`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` | `typeid<BumpArena>()` 报 **`E0340`**（红！）；`typeid<Document>()` 报 **`E0340`**（红！）；`typeid<arena Node>()` 零诊断 | 三者全部**零诊断合法**；反例 `typeid<str>()`、`typeid<[]i64>()` 仍报 `E0340` |
| **`D243` ② `sizeof` / `evalLayout`** | 直接调用 `evalLayout` 实测 `arena []i64`、`arena(mut) []i64`、`arena str`、`arena i64`、`arena(mut) i64` | `arena []i64` = **`{size:16, align:8}`**（红！）；`arena(mut) []i64` = **`{size:16, align:8}`**（红！）；`arena str` = `{size:24, align:8}`；`arena i64` = `{size:16, align:8}` | `arena []i64` 与 `arena(mut) []i64` 均为 **`{size:24, align:8}`**（32 位 `{size:16, align:4}`），`jrt` 执行 `sizeof<arena []i64>() == 24` 与 `sizeof<arena(mut) []i64>() == 24` 断言通过 |

### 6.3 探针维度规划（`IMPLEMENTING` 落地覆盖）

1. **词法正反例与字符字面量边界**：`'a` / `'arena` / `'_x`（品牌移除 `E0105` + 迁移提示） vs `'a'` / `'_'` / `'1'` / `'\n'` / `'\''` / `'\u{41}'`（合法字符） vs `'1x`（`v07` 未闭合字符） vs `''` / `'ab'`（字符长度错误）。
2. **语法全位置品牌移除**：`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a)? T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`、`Vec<'a>`（全部报 `E0105`，无论默认还是 `--allow-vnext`）。
3. **`narrow_to` 与 `BrandMismatch` 移除**：`p.narrow_to(a)` 报 `E0339`；`ArenaError.BrandMismatch` 报 `E0339`；`ArenaError.Invalid` 仍合法。
4. **`D243` 两处修复正反例与五维检查（防坑指南 §5.1）**：
   - `typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()`、`typeid<arena []i64>()` 及泛型函数 `fn tid<T>() -> u64 { return typeid<T>() }` 以 `BumpArena` / `Document` 实例化（含本地、成员导入、模块限定、类型别名、配对 `.jni`/`.jn` 维度）；反例 `typeid<str>()`、`typeid<[]i64>()`、泛型 `tid<str>()` 仍报 `E0340`；
   - `sizeof<arena []T>() == 24`、`sizeof<arena(mut) []T>() == 24`、`alignof<arena []T>() == 8`、`sizeof<arena str>() == 24`、`sizeof<arena T>() == 16`（含 `jrt` 断言值 + 别名展开 `type S = arena []i64` + 32 位目标单测）；反例 `sizeof<arena []void>()` / `sizeof<arena []dyn Tr>()` 仍报 `E0340`。
5. **无品牌既有行为零回归**：`E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0329`（`T13`）/`E0331`/`W0204`/`W0306`/`W0307` 全部既有语料保持诊断逐条不变。

---

## 7. 影响面预测（`impact-predict`）

### 7.1 `impact_scan` 预测清单（仅含两树内容未改的 `.jn`/`.jni` 文件）

通过对仓库全部 `.jn`/`.jni` 文件运行真实词法扫描（`lex` 统计 `kind === "brand"`，共 41 个文件）与 `narrow_to`/`BrandMismatch`/`typeid` 全扫复核：
- 主动修改/删除的 20 个语料与内建文件（`spec_corpus/E0303|E0321|E0330|E0332|E0333|E0334/*` 12 个、`E0109-N17..N19` 3 个、`E0329-P1`、`E0331-P1`、`W0204-P1`、`E0322-N1`、`library/builtin/{arena,domains}.jni`）在 `impact_scan` 中归入 `onlyInBase` / `contentDiffers`，不列在下方未改动清单中；
- `compiler/tests/naming/corpus_old.jn`、`compiler/tests/surface/corpus_old.jn`、`library/archive/**`、`benchmarks/**` 经实测**不含任何 `brand` token、`narrow_to`、`BrandMismatch` 或 `typeid<BumpArena>`**，诊断不变；
- `docs/tests/` 下 **25 个**未改动历史探针文件全部在基线已有错误（`err >= 1`），1b 删除品牌与 `narrow_to` 后错误码从 `E0109`/`E0303`/`E0340` 等变为 `E0105`（`h14_narrow_to_gate.jn` 由 `E0109` 变为 `E0339`），全部仍拒绝，归入 `expected_other_change`；无 `expected_new_reject`，无 `expected_new_accept`。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2a_arena_brand.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2e_arena_brand_nullable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h202.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r01_typeid_host.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r02_typeid_implicit_node.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r05_closure_after_drop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r05b_direct_after_drop.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r06_mut_host_rebind.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r06b_val_open_host.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r06c_mut_host_rebind_noval.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r07_tls_static_host.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r08_dyn_implicit_node.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r09_impl_method_direct.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r12_two_arena_fields.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r13_mut_branded_param.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r14_brand_tuple_arg_order.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/r15_static_global_host.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/s01_branded_local_to_mut_unbranded.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/s03_unbranded_ptr_plus_mut_host.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p34_brand_param_probes/review/s04_closure_mut_capture_rebind.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v09_hash_branded.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v11_branded_slice_ro_binding_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h08_brand_gate_still_closed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h14_narrow_to_gate.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h17_brand_closure_param.jn"
  ]
}
```

### 7.2 单测翻转与生成物变化预测

- **生成物变化**：
  - `grammar-sync`：`jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`（产生式 143 → 141，删 `ArenaArgs`、`Brand`；`RefCtor` 门禁列保持 `◐`）；
  - `diag-sync`：`diagnostics/registry.gen.ts`（137 码不变，退役 8 → 14，别名 21 → 27）；
  - `builtin-sync`：`next/10_builtins_registry.md`、`builtins.gen.ts`、`builtins_ast.gen.ts`（`ArenaError` 删 `BrandMismatch`，`arena.jni` 表格去品牌，`typeid` 删 `¬ContainsBrand(T)`）。
- **单测预期变化（同步更新）**：
  - `tests/lexer/run_tests.ts`、`tests/parser/run_tests.ts`、`tests/parser/coverage_table.ts`、`tests/grammar/run_tests.ts`、`tests/c1_gate/run_tests.ts`、`tests/naming/run_tests.ts`、`tests/predicates/run_tests.ts`、`tests/diagnostics/run_tests.ts`、`tests/sema/syntax_tests.ts`（共 9 个文件，见 §4.1）；
  - 另于 `tests/sema/` 或 `tests/runtime/` 新增 `D243`（`typeid` + `sizeof<arena []T>` 24B / 32 位 16B）专项单测。
- **退役码语料去向**：删除 6 个退役码目录（12 文件）+ 删 6 个不再适用的品牌/gap 文件（`E0109-N17..N19`、`E0329-P1`、`E0331-P1`、`W0204-P1`），新增 `E0105` 品牌移除反例、`E0339` `narrow_to` 反例、`E0340` `D243` 正例。

---

## 8. 规模评估

- **代码侧**：33 个手写文件约 150 行纯删减/简化 + `D243` 约 10 行修复，无新增模块、无新增复杂数据流分析，`tsc --strict` 直接兜底全仓引用完整性，补丁指标预期净减（删多处品牌特判与 4 处 `gated` 跳过）。
- **规范与测试侧**：3 处真值源自动 sync + `next/04` 集中删品牌段落与其余卷旁注清理 + 9 个单测文件与语料同步。
- **结论**：体量完全在单切片承载范围内，**无需再拆单**，待 `STEP0_REVIEW` 确认即可进入 `IMPLEMENTING`。

---

## 9. 实施记录与验证（`IMPLEMENTING`，提交态实测）

### 9.1 做了什么与提交清单

- **实现提交**：`a6c33acc` `[agy-code] feat(spec+compiler): S2.3-1b 移除 Arena 品牌系统、退役 6 品牌码并修复 D243`（105 files changed, 700 insertions(+), 933 deletions(-)，净删 233 行）。
- **修法性质**：全量项（品牌语法/AST/类型清理、6 码退役、`narrow_to`/`BrandMismatch` 移除、`D243` 两处修复）均为**根本解决**；保留 6 处 `// TEMP(T13)` 属 1a 既登临时措施，按 2026-11-24 P-35 拆单转交 `T-20261124-s2-3-1d-safe-direct-access` 退役，本单未新增临时措施。
- **第 0 步核对 6 项补充全部落实**：
  1. `compiler/tools/fuzz.ts:265,617` 删除 `brand: null`；`compiler/tools/p22_impact.ts:34` 删除 `"TypeBrand"`。
  2. `verify/arena/arena_typing.ts` 将 `isUnbrandedArena` 重命名为 `isArenaRef`，同步更新 `decl_check/member_access.ts` 3 处调用点与 `arena_typing.ts` 内部调用点。
  3. 1d 留置例外清单见 §9.6 与交接单“完成情况汇总”。
  4. 实施期 G4 按 `implementation_sop.md §5` 在导出副本上跑全量 `regress` + `--catalog`（`--full` 留验收线）。
  5. 词法与诊断实测见 §9.3（`.jn` 每处品牌精确 1 条 `E0105_JN_PARSE_ERROR`、`.jni` 每处精确 1 条 `E0105_JNI_PARSE_ERROR`，零级联解析错与内部异常；`ArenaError.BrandMismatch` 实测报 `E0339_UNKNOWN_MEMBER_OR_METHOD` 并入 `E0339-N172.jn`）。
  6. `sema/type_id.ts:441-444` `evalLayout` 对 `arena []T` / `arena(mut) []T` 先验 `evalLayout(inner.elem, ctx, typeParams, seen) !== null` 再返回 64 位 24B/align 8、32 位 16B/align 4；`tests/builtins/run_tests.ts` 增加 64 位与 32 位断言及 `arena []void` / `arena []dyn Show` / `arena []T` 返回 `null` 断言；`sizeof<arena []dyn Show>()` 实测由 `bounds.ts` 先报 `E0327_ARENA_TYPE_NOT_STORABLE`（非 24B），开放泛型 `sizeof<arena []T>()`（`<T: ArenaStorable>`）报 `E0340`（锁入 `E0340-N2.jn`）。
- **源码残留核查**：`git grep` 检索 `compiler/src/` 与 `library/builtin/` 中的 `TypeBrand|containsBrand|ContainsBrand|narrow_to|isUnbrandedArena|BrandMismatch|E0303|E0321|E0330|E0332|E0333|E0334`，实现残留为 **0**（仅 `diagnostics/registry.gen.ts` 的 6 项退役码登记/别名与 `decl_check/call_sig.ts:200` 历史注释 `P-35 已移除 narrow_to`）。

### 9.2 先红后绿实测对照

改动任何编译器源码之前（`HEAD 605ad606`），先写入 8 个新语料并实跑 `node tools/spec_corpus.ts`：

| 用例 / 探针 | 改前（红基线，`HEAD 605ad606`） | 改后（提交态 `a6c33acc`） |
| :--- | :--- | :--- |
| `E0105-N17.jn`（`BumpArena<'a>`） | ❌ 红：报 `E0109`（期望 `E0105`） | ✅ 绿：1 条 `E0105_JN_PARSE_ERROR`（含 P-35 迁移提示） |
| `E0105-N18.jn`（`arena('a) Node`） | ❌ 红：报 `E0109`（期望 `E0105`） | ✅ 绿：1 条 `E0105_JN_PARSE_ERROR`（含 P-35 迁移提示） |
| `E0105-N19.jn`（`arena(mut, 'a) []Node`） | ❌ 红：报 `E0109`（期望 `E0105`） | ✅ 绿：1 条 `E0105_JN_PARSE_ERROR`（含 P-35 迁移提示） |
| `E0105-N20.jn`（`'1x` 对照 `v07`） | ✅ 绿：报 `E0105`（未闭合字符字面量） | ✅ 绿：保持 `E0105`（不误报 P-35 品牌提示） |
| `E0105-N21/{case.jni,case.jn}`（`.jni` 品牌） | ❌ 红：报 `E0114, E0109` | ✅ 绿：2 条 `E0105_JNI_PARSE_ERROR`（2 处品牌各 1 条，零 `E0114`/级联错） |
| `E0339-N171.jn`（`p.narrow_to(a)?`） | ❌ 红：报 `E0109`（期望 `E0339`） | ✅ 绿：1 条 `E0339_UNKNOWN_MEMBER_OR_METHOD` |
| `E0339-N172.jn`（`ArenaError.BrandMismatch`） | （依实测补入） | ✅ 绿：1 条 `E0339_UNKNOWN_MEMBER_OR_METHOD` |
| `E0340-P2.jn` / `P4.jn`（`D243` ① `typeid`） | ❌ 红：报 `E0340`（期望零诊断） | ✅ 绿：0 诊断，`P2` 经 `jrt` 执行 `assert` 全通 |
| `E0340-P3.jn`（`D243` ② `sizeof<arena []i64>()`） | ❌ 红：`jrt` 断言 `s1 == 24` 失败（实算 16） | ✅ 绿：0 诊断，`jrt` 断言 24B / align 8 / 16B 全通 |
| `E0340-N2.jn`（`D243` ② `sizeof<arena []T>()`） | （依 `evalLayout` 递归校验补入） | ✅ 绿：1 条 `E0340_INVALID_TYPE_QUERY_TARGET` |
| `run_probes.mjs` `n08` / `n09` | 默认 `E0109` / `--allow-vnext` 零诊断 | 默认 `E0105` / `--allow-vnext` `E0105` |

### 9.3 失败关闭（FC）防线提交态对照（`a6c33acc`）

| 编号 | 提交态代码定位（`file:line`） | 锁定测试 / 语料 |
| :-: | :--- | :--- |
| **FC-1** | `frontend/lexer.ts:48,178,213,372`（`atRemovedBrand` + `rejectRemovedBrand`，删 `"brand"` `TokenKind`） | `tests/lexer/run_tests.ts`、`E0105-N17..N21` |
| **FC-2** | `frontend/rd_parser.ts:791,797,824,898-899,931,971`（`afterRemovedBrand` 精准恢复；`TypeBrand` / `TypeRef.brand` 已从 AST 静态删除） | `tests/parser/run_tests.ts`、`tests/grammar/run_tests.ts`、`tsc --noEmit` |
| **FC-3** | `verify/type_wellformed.ts:20,30,57-59`、`verify/decl_check/bounds.ts:1040-1075`（删 `E0303` 与 `brand` 例外，全部 `arena?` 报 `E0331`，`arena T?` 报 `E0304`） | `tests/sema/syntax_tests.ts`、`E0331-N1..N2/P2`、`E0304-*` |
| **FC-4** | `verify/decl_check/compat.ts:120-138,464-477`、`literals.ts:148`、`context.ts:634`、`unprovable.ts:84`（删全部品牌 `gated` 跳过） | `E34` 能力缺口门禁、`E28`/`E29`/`E32`、`E0216-N40..N44` |
| **FC-5** | `verify/arena/arena_typing.ts:56,351-395`（`isArenaRef`；删 `narrow_to` 特判；保留 6 处 `// TEMP(T13)`） | `E0339-N171`、`E0329-N1..N7/P2` |
| **FC-6** | `verify/decl_check/patterns.ts:177-186`（无 `brand === null` 条件，全部 `arena` 模式隐式脱壳报 `E0216`） | `E0216-N43..N44` |
| **FC-7** | `sema/type_id.ts:437-447`、`verify/decl_check/check.ts:595-622`（删 `containsBrand`；`arena []T` 先验元素再返 24B/16B） | `tests/builtins/run_tests.ts`、`E0340-P2/P3/P4/N2` |
| **FC-8** | `verify/borrow_cfg/build.ts:139-148`、`backend/js/gen.ts:539`（`ArenaError` 仅 `["Invalid"]`） | `E0339-N172`、`E18`/`E20`/`E21`/`E23` |

### 9.4 撤回变异实验（在 `git archive a6c33acc` 导出副本 `/tmp/jenny-mut-1b` 上执行，完后删除副本）

| 变异 | 撤回目标 | 验证结果（是否被杀） |
| :-: | :--- | :--- |
| **M1** | `frontend/lexer.ts` `rejectRemovedBrand` 关闭诊断推入 | ✅ **被杀**：`tests/lexer/run_tests.ts` 失败；`E0105-N17.jn` 与 `E0105-N21/case.jn` 从报 `E0105` 变零诊断（与期望不符） |
| **M2** | `verify/decl_check/check.ts` `typeid<T>()` 恢复拒绝 `BumpArena` | ✅ **被杀**：`E0340-P2.jn` 报 `E0340_INVALID_TYPE_QUERY_TARGET` 失败 |
| **M3** | `sema/type_id.ts` `evalLayout` 屏蔽 `inner.kind === "TypeSlice"` 24B 分支 | ✅ **被杀**：`tests/builtins/run_tests.ts` 失败；`spec_corpus` 失败 2 条（`run 1925/1927`：`E0340-P3` 16B≠24B 与 `E0340-N2` 漏判开放 `T`） |
| **M4** | `verify/arena/arena_typing.ts` `checkArenaMethodCall` 恢复 `narrow_to` 报 `E0109` 特判 | ✅ **被杀**：`E0339-N171.jn` 改报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（期望 `E0339`） |

### 9.5 G4 提交态实测汇总（`git archive a6c33acc` 导出副本 + 软链 `compiler/node_modules`）

- **全量回归（`node tools/regress.ts`）**：**`40 / 40`** 项全部通过（总耗时 `214.5s`）：
  - 四大真值源：`E1` `grammar-check` 零漂移（141 产生式）；`E2` `diag-check` 137 码 / 27 别名 / 24 panic 名一致；`E3` `attr-check` 11 属性一致；`E26` `builtin-check` 56 类 / 3 错误 / 50 常量 / 352 方法一致；
  - 单测与语法：`E4` 8/8、`E5` 17/17、`E6` 28/28、`E7` 7/7、`E8` 33/33、`E9` 52/52、`E11` 20/20、`E12` 24/24、`E25` 21/21、`E35` 65/65；`tests/builtins/run_tests.ts` 29/29；`E19` `tsc` 0 错误；
  - 语料与审计：`E15` `spec_audit` 219 条（`D1 22`、`D2 0`、`D3 18`（基线 19，净减 1）、`D3f 36`（基线 39，净减 3）、`D4 68`、`D5 75`）；`E16` `spec_corpus --strict` 覆盖 `122/122` 码，共 `1958` 条（`run 1927/1927` 通过、`gap 26`、`known 5`）；`docs_audit` 失效链接 `0` 个（139 个文件）；
  - 差分、矩阵与守卫：`E23` 差分 `0` 内存 / `0` 类型健全性缺陷；`E24` 差分模糊 `0 / 0`；`E27` 视图逃逸矩阵 1169 格 `0` 异常；`E28` 类型矩阵 `0` 异常；`E29` 规则矩阵 849 格 `0` 异常；`E32` 转换网格 3143 格全通；`E34` 能力缺口 `0` 意外；`E36` `typeOf` 写入冲突 `0`；`E37` 模块级状态 `14/14`；`E38` 耗时 `3/3`；`E39` 算符同构 71/71；`E40` 约束展开 `0` 未登记绕过。
- **回测清单覆盖校验（`node tools/regress.ts --catalog`）**：`309 / 309` 一致。
- **新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 2026112411 --show 0`）**：语料种子 1866，有效变异体 `2377`（跳过 623），参考执行 `238196` 步，不可达语句变多 `0`，**健全性缺陷 `0`（内存）/ `0`（类型）**。
- **补丁指标普查（`patch_census.py` 对照 `origin/develop`）**：`S=51(+0) F=22(+0) T=6(+0) R=270(+0) W=104(-1) K=35(+0) G=9(+0)`（7 列全无增加，`sema/type_id.ts` `W` 净减 1）。
- **全仓 `impact_scan`（`preflight.ts` 检查 6）**：可比文件 `4474` 个，所有诊断变化（25 个未改动 `docs/tests/` 历史探针）均在 `impact-predict` 清单内，**预期外变化 `0` 个**。
- **台账与提案同步**：`docs/ledger/compiler.md`（`D243`/`D244` 只追加待独立验收关闭，`T13` 追加退役转交 `S2.3-1d`）、`docs/ledger/spec_gap_ledger.md`（`G-34` 只追加待独立验收关闭）、`P-35` 卷首与 `proposal/README.md` 状态同步更新（`preflight` 检查 7 核对 262 条既有台账全部只追加通过）。

### 9.6 `1d` 留置与完成标准例外声明（P-35 拆单）

以下含“无品牌 / 不带品牌”措辞或 `W0204` / `T13` 的文件按 P-35 拆单归 **`T-20261124-s2-3-1d-safe-direct-access`**，本单刻意不动：
- `docs/design/specs/next/09_attributes_registry.md` `@safe` 行中的 `W0204（不带品牌 arena 指针逃逸）`（留 1d，随 `attr-sync` 一起改为放行 `E0329` 并删 `W0204`）；
- `compiler/src/verify/arena/arena_ownership.ts:2,9,12,64,110,125`（`W0204` 实现与“不带品牌的 arena 指针”文案/注释，留 1d 退役 `W0204` 时整体清理）；
- `compiler/src/verify/borrow_cfg/types.ts:193`、`compiler/src/verify/ownership_checker.ts` 中 `W0204`/无品牌注释（留 1d）；
- `compiler/src/verify/arena/arena_typing.ts` 全部 6 处 `// TEMP(T13)`（维持无品牌直访报 `E0329`，留 1d 落地 `@safe` 直访时退役）；
- `compiler/tests/spec_corpus/` 中仅头注释提及“无品牌”的既有语料（`E0216-N40～N44`、`E0329-N2～N7`、`E0331-N2/P2`、`E0339-N170`、`W0204-N1/P2` 等，源码本身均为合法无品牌代码，保留不动避免引入无关改动）。

### 9.7 没做 / 交接

- **`S2.3-1d`（`T-20261124-s2-3-1d-safe-direct-access`）**：`@safe` 放行 `E0329` 与 `W0307`/闭包边界、退役 `W0204` 与 `T13`、局部溯源 `E0322`、`next/04 §4.2` ① 改码 `E0345`、接收者穿透/同名解析（Q8/Q13）、`get()` 借用/复制位置分类（Q12/Q14）、`D246`、`ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess` / `ARENA_STALE_ACCESS`、`next/09`/`core/02`/`core/04` 语义切换。
- **`S2.3-2`**：`jrt` Arena 运行期实现。
- **独立验收线**：按交接单完成标准执行 `regress --full`、核查 6 码退役与 `D243` 并关闭台账 `D243`/`D244`/`G-34`。

---

## 10. 返工轮记录（Rework 1，按验收报告 §7 补齐 `next/04` supersede 注记）

- **退回出处**：[`docs/tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md`](../../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md) §7（编译器、真值源、语料、台账均合格，健全性缺陷 0；仅因 `next/04` 历史条目 supersede 注记未做全退回返工）。
- **返工提交**：`8aa8c6ff` `[agy-code] docs(spec): S2.3-1b 返工补齐 next/04 全部品牌条款 supersede 注记`（仅改 `docs/design/specs/next/04_arena.md`，40 insertions / 40 deletions，零编译器代码改动）。
- **4 项必改逐条闭环**：
  1. **`next/04` §0.1 逐条补齐 supersede 注记**（格式对齐第 48 条，完整保留历史原文）：第四轮第 16、17 条；第五轮第 18、19 条与 L67 `recycle` 配套候选；第六轮标题与第 20、21、22、23、24、25、26 条；第七轮第 30、32 条；第八轮第 34、35 条；第十轮第 43 条；第十一轮第 46、47 条。（说明：第三轮第 11 条 L51 已有 2026-10-30 M-S2 恢复全语境 16B 的注记，不涉及现行品牌规则，未重复叠加；第五轮小标题 L62 为其下第 18–19 条总题，两条均已逐条加注。）
  2. **`next/04` 卷首历史注记补齐 supersede 指向**：L6（M-S2）、L7（第十一轮）、L8（第七轮）、L10（验证状态）、L19（命名纪律）、L20（第五/六轮）共 6 处均已加入 P-35 `S2.3-1b` 废止品牌部分并指向 §0.1 第十三轮的注记。（说明：L5 `S2.3-0` 仅提 `W0204` 不带品牌逃逸警告，其退役归 `S2.3-1d` 且紧邻 L4 已有 P-35 总注，不重复叠加。）
  3. **`next/04` 附录 A/B、§4 引言、§5 状态行与示例注释**：§4 引言 L302 加注；§5 验证状态 L455 加注；§5 示例 L472 / L476 注释去掉“不带品牌”对比措辞（L472 改“arena 指针随 Document 返回 = 逃逸，须 @safe（§4.7；W0204 退役留 S2.3-1d）”，L476 改“显式检查（§4.1）……”），不改任何代码语义；附录 A 表 L698～L704（7 条品牌条目）与附录 B #14～#16 均已加 supersede 短注。
  4. **任务日志 §2.3 与本节如实更新**：§2.3 `next/04` 各行已逐行区分首轮 `a6c33acc` 已做项与返工 1 `8aa8c6ff` 补做项，并说明上述 L5 / L51 不重复加注的理由。
- **返工轮实测验证（提交态 `8aa8c6ff`）**：
  - `node tools/regress.ts`：**`40 / 40`** 全部通过（`E1`/`E2`/`E3`/`E26` 四个 `*-check` 0 漂移；`E15` `spec_audit` 219 条：`D1 22`、`D2 0`、`D3 18`、`D3f 36`、`D4 68`、`D5 75`，较首轮零新增失败；`E16` `run 1927/1927`、`122/122` 码覆盖；`E19` `tsc` 0 错；`E23`/`E24` 健全性缺陷 0/0）；
  - `node tools/regress.ts --catalog`：**`309 / 309`** 一致；
  - `node tools/docs_audit.ts`：失效链接 **0**（139 文件）；
  - `node tools/preflight.ts --task T-20261124-s2-3-1b-brandless-cleanup --base origin/develop`：提交本文档后复跑确认 8/8 通过。

---

## 11. 返工轮 2（Q1/Q2 拍板：排查种子 `20280017` 并修复 `fuzz.ts` 既有假阳性，台账 `D253`）

- **起因**：复核轮主控对 `709b4899` 跑差分模糊种子 `20280017` 报“内存 0 / 类型 2”，触发 `Q1` 健全性红线；用户选 A 要求先查明根因，后对 `Q2` 拍板选 A 授权本单顺手修复 `compiler/tools/fuzz.ts` 多 `.jn` 目录种子过滤并登记台账 `D253`。
- **根因定位与基线对照实测**：
  - 两个“类型健全性缺陷”均源自多模块目录语料 `compiler/tests/spec_corpus/E0207/E0207-P23`（含 `Tapestry.toml`、`case.jn`、`dep.jn`）：① 变异「借用类型（borrow）」把 `dep.Holder { ... }` 赋给 `borrow dep.Holder`；② 变异「增加实参」调用 `dep.via_dyn(h, h)`（实参 2、形参 1）。
  - 真实编译器 `jenny check` 在基线 `b51630c7` 与当前分支对两例结果完全一致：例 ① 报 4 条诊断（`E0203`、`E0345`×2、`E0515`），例 ② 报 1 条诊断（`E0346_ARG_COUNT_MISMATCH`）；**编译器健全性缺陷实为 `0`**。
  - 假阳性根因：`fuzz.ts:816-820` `withMain` 剥离 `Unit.src`，使 `corpus.ts:143` `checkerVerdict` 以 `pkg = null` 跑 `checkModule`，无法装载同包兄弟模块 `dep.jn`，按 `surface/02 §7 第 7 条` 将 `dep.*` 降级为未装载外部成员而放行；但 `fuzz.ts:780` 仍把 `Unit.files` 里全部 `.jn` 传给 `jrt` 执行，造成检查器未加载 `dep.jn` 与 `jrt` 加载了 `dep.jn` 的不对称。在 `origin/develop`（`b51630c7`）导出副本上按 `withMain → checkerVerdict → jrt` 复现，两例 100% 产出相同假阳性。`fuzz.ts:869-871` 先例（`2e6b674b`、`e45cf1f7`）只过滤了含 `lib/` 与 `path =` 的目录种子，漏掉了 21 个同包多 `.jn` 目录。
- **修复提交**：`b586c532` `[agy-code] fix(tools): 按 Q2 拍板修复 fuzz.ts 过滤同包多 .jn 目录种子（台账 D253）`（2 files changed, 6 insertions(+)）：
  - `compiler/tools/fuzz.ts:873`：增过滤 `u.src !== undefined && statSync(u.src).isDirectory() && u.files.filter((f) => f.name.endsWith(".jn")).length > 1`（与既有 `lib/`、`path =` 过滤同口径；长期可升级 `checkerVerdict` 支持内存多模块包装载）。
  - `docs/ledger/compiler.md`：新登记台账 **`D253`** 并按 Q2 选 A 标注自检通过待独立验收，追加变更日志一行。
- **提交态实测（`b586c532`）**：
  - **`node tools/fuzz.ts --n 3000 --seed 20280017 --show 5`**：语料种子 `1822`（过滤 21 个多 `.jn` 目录共 44 个 `.jn` 种子），有效变异体 `2374`（跳过 626），参考执行 `208006` 步，不可达语句变多 `0`，**健全性缺陷 `0`（内存）/ `0`（类型）**；
  - **`node tools/regress.ts --full`**（按改动交叉校验工具 SOP 要求自跑 `--full`）：**`40 / 40`** 项通过（+ `E16x` `spec_corpus --cross-check` `1958 条 × 5 遍 差异 0` ✅），总耗时 `245.8s`；
  - **`node tools/regress.ts --catalog`**：**`309 / 309`** 一致；
  - **`node tools/preflight.ts --task T-20261124-s2-3-1b-brandless-cleanup --base origin/develop`**：提交本文档后复跑确认 8/8 通过。

---

## 流程摩擦

1. **交接单完成标准与实施 SOP G4 门禁口径冲突（已由第 0 步核对裁明）**：`docs/handoff/T-20261124-s2-3-1b-brandless-cleanup.md` L142 写“`regress --full` 全绿”，与 `docs/rules/implementation_sop.md` L144 实施期 G4 跑 `regress` + `--catalog` 冲突；第 0 步核对明确本单未触发例外，实施方跑 `regress` + `--catalog`，`--full` 留验收线（注：返工 2 按 Q2 拍板改动交叉校验工具 `fuzz.ts` 后，依 SOP 补跑了 `regress --full` 40/40 + `E16x` 通过）。
2. **交接单 L67 与 `next/08` 实际含品牌措辞的诊断码清单有出入**：交接单列 `E0301`/`E0304`/`E0329`/`E0331`/`E0340`/`E0216`，但实查 `next/08` 中 `E0301`/`E0322`/`E0329` 原无品牌措辞，而 `E0325`/`E0345`/`W0306` 确含品牌措辞未点名；已按实查结果一并清理。
3. **交接单 L117 提及的 `n08`/`n09` 不是独立 `.jn` 文件**：`docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/` 下以 `run_probes.mjs` 内联保存 `n08`/`n09`；已改跑 `run_probes.mjs` 实测前后翻转。
4. **环境缺少 `rg` 命令**：系统未安装 `ripgrep`，全仓检索已改用 `git grep` 与 Node 脚本。
5. **`git archive` 导出副本不含 `compiler/node_modules`，直接跑 G4 导致 `E19` 与 `E37` 失败**：`git archive HEAD` 导出后首轮在 `/tmp/jenny-g4-1b` 跑 `regress.ts` 时因缺少 `node_modules` 中的 `typescript`，`E19`（`tsc`）与 `E37`（`state_guard.ts`）失败（38/40）；将工作区 `compiler/node_modules` 只读软链入导出副本后重跑全量 `regress.ts` 40/40 通过。
6. **编排器生成 Q1 健全性红线决策单时未附 `fuzz --show` 变异体详情**：`T-20261124-s2-3-1b-brandless-cleanup_Q1.md` 仅给出“内存 0 / 类型 2”数字而未附最小化变异体，导致项目负责人与实施方需重新执行 `fuzz --seed 20280017 --show 5` 才能查明系 `fuzz.ts` 既有框架假阳性（`D253`）。
