# T-20261211-ffi-1-raw-phantom-unsafe-api 任务日志与第 0 步结构设计卡

- **任务**：`FFI-1`：合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`、`raw(mut)`、块级 `mask [Unsafe]` / `@unsafe_api`、`FfiSafe`、`Phantom<T>` 与关闭 `D385`
- **批次 / 分支**：`B-20261211-ffi-1` / `orch/T-20261211-ffi-1-raw-phantom-unsafe-api`
- **基准 `HEAD`**：`1d90954f`（对照基线 `develop`，工作区干净）
- **本机形式化工具链实测**：`which lake lean` 实测已就绪（`/home/ubuntu/.elan/bin/lake`、`/home/ubuntu/.elan/bin/lean`），可在实施阶段同批更新 `formal/JennyCore/Predicates.lean` 并执行 `node tools/formal_check.ts sync`，无需新增 `formal_lags` 豁免。
- **当前阶段**：第 0 步结构设计卡（`STEP0_IMPL`），未修改任何实现代码，待 `claude-acceptance` 核对通过后进入编码。
- **上位依据**：
  - 交接单：[`docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md`](../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)
  - 已整案拍板提案：[`P-02 v3.2`](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)（`P02-Q1`～`Q15`、`R-1`～`R-5`、`R-2b = A`、`R-2c = (a)`）、[`P-39 v1.2`](../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)（`P39-3` `Phantom<T: NonView>`，`P39-Q6`/`Q7`）
  - 台账关闭目标：[`D385`](../../ledger/compiler.md#d385)（`FFI-P6` `raw` 静默自动脱壳漏洞）

---

## 1. 现状实测与基线触点断言（`HEAD = 1d90954f`）

1. **`D385` / `FFI-P6` 根因已精确定位**（两处共谋）：
   - `compiler/src/verify/decl_check/member_access.ts:387-404`：`checkFieldAccess` 只拦截了 `handle` / `gc(weak)` / `gc dyn` / `gc fn`，第 401 行不剥 `raw`，导致 `bt` 保持 `TypeRef(raw)` 并跳过第 408 行 `TypeTuple` 与第 417 行 `TypeName` 直接落出函数末尾零诊断放行；同文件第 175–180 行 `checkMethodOrAssocCall` 对 `raw` 仅拒 `eq`/`cmp`/`hash` 而对其他内层方法直接 `return` 静默放行；
   - `compiler/src/verify/decl_check/call_sig.ts:140-143`（`fieldDeclTyOf`）与 `:1677-1680`（`memberTyOf`）：`while (bt !== null && bt.kind === "TypeRef")` 仅排除 `handle`，把 `raw Node` 剥成 `Node` 并返回了字段类型 `i32`；同文件 `:1149`（`mayBeIterable`）、`:1169`（`elemOf`）、`:1185`（`indexElemOf`）、`:1201`（`iterCallInfo`）、`verify/ownership/context.ts:276`（`builtinContainerHost`）与 `verify/decl_check/bounds.ts:237`（`checkErasureLeaf`）均存在无条件剥 `TypeRef` 会误剥 `raw` 的同源隐患。
2. **其他基线差异点实测确认**：
   - `compiler/src/frontend/rd_parser.ts:922-939`：`parseRefType` 尚未接受 `raw(mut)`，当前报 `E0105`；
   - `compiler/src/syntax/types/index.ts:24`、`compiler/src/verify/decl_check/context.ts:667`（`DEFERRED_CTORS`）、`compiler/src/verify/skip_audit.ts:44`（`GATED_CTOR_OWNER`）：仍将 `raw` 锁在 `E0109` 门禁内；
   - `compiler/src/verify/decl_check/bounds.ts:507`：`checkRefCtorInnerBoxable` 直接 `if (ctor === "shared" || ctor === "raw") return;` 跳过 `raw` 内层良构检查；
   - `compiler/src/verify/decl_check/compat.ts:131,139,171,410`：`compatCo` 把 `raw` 归入门禁放行分支，`typeSame` 第 410 行只比较 `borrow`/`arena` 的 `mut` 参数而漏比 `raw`；
   - `compiler/src/verify/decl_check/context.ts:414`：`tyNoteKey` 序列化 `TypeRef` 未含 `t.params`，`raw T` 与 `raw(mut) T` 键碰撞；
   - `compiler/src/verify/decl_check/check.ts:1287-1291`：比较运算符分支禁止 `raw` 的 `==`/`!=`（按 `P-02 v3.2` §3.2 #4 应允许 `==`/`!=` 比较地址，仍禁 `<`/`<=`/`>`/`>=`）；
   - `compiler/src/sema/predicates.ts:484,624` 与 `formal/JennyCore/Predicates.lean:114,329`：两者均将 `arenaStorable(raw) = false` 且 `treeOnly(raw t) = treeOnly(t)`，按 `P-02 v3.2` §3.2 #4 须修正为 `arenaStorable = true`、`treeOnly = false`；
   - `compiler/src/verify/borrow_cfg/build.ts:223`：`coreType` 对 `raw` 返回 `unknown()`，导致所有权检查器对 `raw T` 失去 `TrivialCopy` 分类（漏报 `W0203` / `E0221`）；
   - `compiler/src/backend/c99/context.ts:1086`：已对 `raw` 显式抛出 `C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", ...)` 失败关闭，符合本单保留 C99 `raw` 留待 `FFI-4` 的边界；
   - `compiler/src/sema/builtin_sync.ts:2090-2098`：`builtin-check` 强制校验 `library/builtin/marker.jni` `FaultCode` 变体与 `R15 §4` `PANIC_LEVELS` 1:1 相等——在 `R15 §4` 登记 `FFI_BOUNDARY_FAULT` 时必须同步在 `marker.jni`、`builtin_sync.ts`、`c99/emit_{agg,builtin,pat}.ts` 与 `jrt` 补齐 `FaultCode.FfiBoundaryFault`。

---

## 2. 改什么 / 不改什么

### 2.1 改什么（严格对齐交接单 §1）

1. **模块化架构与零平行状态表**：
   - 新建 **`compiler/src/core/raw_type.ts`**（纯类型判定，零 `verify/` 依赖，受 `E43` 守卫）：`RawRefType`、`isRawRef`、`isRawMut`、`isRawOrNullableRaw`、`RAW_UNSAFE_METHODS`、`RAW_PURE_METHODS`、`BUILTIN_AS_PTR_HOSTS`、`BUILTIN_AS_MUT_PTR_HOSTS`；
   - 新建 **`compiler/src/verify/ffi/`** 目录（参照 `verify/arena/` 与 `verify/gc/` 模式，零模块级可变状态守 `E37`，零值循环）：
     - `verify/ffi/index.ts`：统一导出门面；
     - `verify/ffi/raw_typing.ts`：`raw` 内层良构检查（`R-1 = A`：`NonView ∨ void`；视图 `E0203`、`dyn`/`fn` `E0304`、泛型缺 `NonView` `E0515`）、`RawPtr`/`RawMutPtr` 封闭方法集与签名推导（`addr`/`cast<U>`/`as_const`/`offset`/`byte_offset`/`read`/`write`/`eq`/`hash`/`clone`）、`read`/`write`/`offset` 定长（`E0340`）与 `TrivialCopy`（`E0515`）约束、`cast<U>` 目标良构校验；
     - `verify/ffi/unsafe_boundary.ts`：词法块级 `mask [Unsafe]` 检查（五类受控操作中本单已放开项：1) `raw` 的 `read`/`write`/`offset`/`byte_offset`、2) 内建 `.as_ptr`/`.as_mut_ptr`、3) `import c` 别名调用、4) 直接调用 `@unsafe_api` 函数/方法；块外一律报 `E0611`）、函数头 `MaskClause` 禁 `Unsafe`（`E0611`）、`mask [Unsafe]` 内 `.await` 报 `E0610`、`@unsafe_api` 三条边界（禁 `trait` / `impl Trait for T` 方法 `E0112`；禁值位置退化为 `fn(...)`/`heap fn`/`gc fn` `E0611`；包无 `"Unsafe"` 授权声明 `@unsafe_api`/`@safe_send`/`@safe_sync` 报 `E0612`；体内底层不安全操作仍须词法 `mask [Unsafe]`）；
     - `verify/ffi/ffi_safe.ts`：`FfiSafe` 独立签名形态检查入口（供后续 `FFI-3`/`FFI-4` 与泛型 `<T: FfiSafe>` 复用，独立拦截 FFI 签名顶层按值传返 `[N]U` 报 `E0601`）。
   - **配对 `.jni` 声明属性继承（零平行表）**：在 `DeclIndex` 增加只读 `declAttrs: ReadonlyMap<string, readonly Attribute[]>`（按唯一名 `uname` 合并 `.jn` 与配对 `.jni` 的声明属性，不原地修改 AST 节点），并在 `PredIndex` 增加可选回调 `hasStructAttr?(name: string, attr: string): boolean`，使 `.jn` 省略 `@unsafe_api` / `@safe_send` / `@safe_sync` 时自动沿用 `.jni` 声明。
2. **四大单一真值源与现行参考规范同批切换**：
   - **`R14` + `grammar-sync` + `rd_parser.ts` + `ast_printer.ts`**：`RefCtor` 扩为 `"raw" , [ "(" , "mut" , ")" ]`；保留 `FnHeader` `MaskClause`（`R-2c = (a)`）；`rd_parser.ts` 支持 `raw(mut)`/`raw(mut)?`（非法参数如 `raw(own)`/`raw(weak)` 报 `E0105`）、扩展 `warnBareNullableElem` 对裸写 `raw U?`/`raw(mut) U?`/`raw? U?` 发 `W0304`、扩展 `checkAttributes` 对 `@unsafe_api`/`@safe_send`/`@safe_sync` 空串参数报 `E0112`；`ast_printer.ts` 与 `ctfe.ts:showType` 对 `raw (U?)` 保留分组括号防 `W0304` 往返漂移；从 `syntax/types/index.ts`、`DEFERRED_CTORS`、`GATED_CTOR_OWNER` 移除 `raw`；
   - **`R15` + `diag-sync`**：§1 增设 `E06xx` 码族，登记 `E0601`–`E0613`（`E0601`/`E0610`/`E0611`/`E0612` 标现行已实现，其余 `E0602`–`E0609`/`E0613` 标 `vnext` / 已分配待 `FFI-2`～`4`）及运行期致命故障 `FFI_BOUNDARY_FAULT`；将 `E0510_UNDECLARED_RT_INTRINSIC` 标为 `退役`；按 `P-02 v3.2` §10.3 更新 `E0304`/`E0305`/`W0304` 触发描述；
   - **`R16` + `attr-sync`**：§2 按七列格式新增 `@unsafe_api`（`现行`/`声明`/`FnDecl`/`string`）、`@safe_send`（`现行`/`声明`/`StructDecl`/`string`）、`@safe_sync`（`现行`/`声明`/`StructDecl`/`string`）、`@export_c`（`vnext`/`声明`/`FnDecl`/`optional string`；注意核对 `attr_sync.ts` 参数分类支持可选串或 `string` 并在 `rd_parser.ts` 正确校验）、`@extern`（`vnext`/`声明`/`FnDecl`/`string`）；维持 `@repr` 为 `vnext` + `StructDecl`；
   - **`library/builtin/*.jni` + `builtin-sync` → `R17`**：
     - 删 `scalars.jni` `struct ptr<T>`，清理 `pointer_primitive` / `declName === "ptr"`；
     - `domains.jni` 登记 `RawPtr<T>`（`syntax = "raw T"`）与 `RawMutPtr<T>`（`syntax = "raw(mut) T"`），字段 `addr: usize`，挂 §3.3 封闭方法集与 `Eq`/`Hash`/`Clone`；
     - 替换 7 个 `.jni` 文件全部 17 处 `ptr<T>` 字段（见 §3.2 清单）；
     - 为 `Slice`/`MutSlice`/`Array`（`scalars.jni`）、`Vec`（`vec.jni`）、`String`/`str`/`literal`（`string.jni`）补齐 `.as_ptr`，仅给 `MutSlice`(`self`)、`Vec`(`mut self`)、`Array`(`mut self`) 补 `.as_mut_ptr`；
     - `marker.jni` 新增 `pub trait FfiSafe: TrivialCopy {}`、`pub struct Phantom<T: NonView> {}`（`ownership = "Structural"`, `layout = "fields"`，附 `Eq`/`Hash`/`Default`/`Clone`），并在 `FaultCode` 增补 `FfiBoundaryFault` 与 `R15 §4` 对齐；
   - **参考规范正文同步**：`R02 §8.1/§8.2`、`R03 §1/§4`、`R04 §5.2/§5.3`、`R06 §3/§4/§6`、`R07 §10`、`R08 §2.5`，确保 `spec_audit.ts` `R01`–`R17` 零债。
3. **谓词、`DropEff`、`effect_inferencer`、`Phantom<T>` 全栈运行态（`jrt` + `C99` 64/32 位）与形式化 `E42`**：
   - `sema/predicates.ts`：修正 `raw` 的 `arenaStorable = YES`、`treeOnly = NO`；新增 `ffiSafeType` 纯类型谓词（12 数值标量 + `isize`/`usize` ✅，排除 `bool`/`char`/`enum`/`Phantom`；`raw`/`raw(mut)`/`raw?`/`raw(mut)?` ⇔ `FfiSafe(U) ∨ U == void`；`[N]U` ⇔ `FfiSafe(U)`；其余 ❌）并接入 `AUTO_MARKER_TRAITS` / `evalAutoMarker`；为 `send`/`sync` 支持 `@safe_send`/`@safe_sync` 仅豁免直接 `raw`/`raw?` 字段（含单目标别名展开）而保留非 `raw` 字段（含 `Phantom<T>` 与泛型字段 `T`）递归检查；为 `Phantom<T>`（未受用户同名 struct 遮蔽时）实现全谓词透明穿透（`isView = NO`，`treeOnly`/`domainBound`/`mayContainStrongGc`/`needsDrop`/`arenaStorable`/`send`/`sync`/`classifyStorage` 均穿透 `T`，`ffiSafe = NO`）；
   - `sema/drop_eff.ts`：将 `Phantom` 纳入 `DROP_BUILTIN_TYPE_NAMES`（不入 `RUNTIME_RELEASE_OWNED_BUILTINS`），使 `DropEff(Phantom<T>) = DropEff(T)` 幂等传导；
   - `verify/effect_inferencer.ts`：`MaskStmt` 含 `Unsafe` 时记录 `maskUnsafeSites` 并核对所在包 `grant.has("Unsafe")`（含无清单单文件模式 `grant = ∅`），缺 `"Unsafe"` 报 `E0204`；块出口照常消解 `Unsafe` 不向上传播；
   - `verify/decl_check/post_inst.ts`：`ref_ctor_matrix` 对 `orig.ctor === "raw"` 放行嵌套引用构造器与 `(U?)`，保留 `dyn`/`fn`/`IsView` 报 `E0305`；`Phantom<T>` 经 `MayContainStrongGc` 穿透自动触发 `E0213`；
   - `Phantom<T>` 全栈 0B 运行态：`decl_index.ts`、`borrow_cfg/{build,types}.ts`、`sema/type_id.ts`、`backend/lower/{layout,mono,gc_typeinfo}.ts`、`backend/js/gen.ts`、`backend/c99/emit_{decl,agg,common}.ts` 支持 `Phantom<T> {}` / `Phantom {}` 构造、`sizeof == 0` / `alignof == 1`、0B 空析构、`gc_typeinfo` 返回 `0`（零运行期 GC 槽）；
   - `formal/JennyCore/Predicates.lean` + `formal/vectors/f1_predicates.json` + `compiler/tools/formal_diff.ts` + `compiler/tools/formal_diff.gaps.json`：同步 `raw`/`raw(mut)`/`FfiSafe`/`Phantom<T>` 与 `ArenaStorable`/`TreeOnly` 修正，运行 `node tools/formal_check.ts sync`，清除全部 6 条 `mat.raw.*` `compiler_lags`。

### 2.2 不改什么（严守交接单 §2 边界）

- 不新建 `library/std/ffi/`（留 `FFI-2`），不改 `library/std/` 现有业务代码；
- 不实现 `FfiLoan` 直接链借用追踪、`FlowImpl.ffiLoanRet`、`Temp_ffi` 与 `jrt` `ForeignShadowArena`（留 `FFI-2`）；
- 不实现 `InlineBuf<T, const N>`（留 `P39-1`）或 `into_iterate`（留 `P39-2`）；
- 不实现 `@repr(C)` `union`/位域/`packed`/`align`/`extern struct`、`extern("C") fn` 与 `[ffi]` `.c.jni` 装载（留 `FFI-3`）；
- 不实现 C99 `raw` 原生访存代码生成、`@export_c` `.h` 导出、`libjenny_rt` `FFI_BOUNDARY_FAULT` 防火墙、OS PAL（`BG7`）与 `C02 → R18` 升格（留 `FFI-4`）；
- 不修改 `D394`/`D395`（留 `P39-1`），不修改 `docs/tests/` 下历史验收探针文件。

---

## 3. 全链路流水线核查与逐文件清理 / 触点矩阵

### 3.1 流水线逐阶段核对（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 负责模块 | 本单改动摘要 | 平行表 / 裸名表 / `E37` / `E43` 核查 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `rd_parser.ts`、`ast_printer.ts`、`syntax/types/index.ts`、`diagnostics/registry_sync.ts`、`attributes/registry_sync.ts` | 支持 `raw(mut)`/`raw(mut)?`、`W0304`、`@unsafe_api`/`@safe_send`/`@safe_sync` 空串校验、移除 `raw` `E0109` 门禁 | 零新增 AST 字段、零新增全局可变状态 |
| 2. Core 去糖与名字解析 | `core/raw_type.ts`（新建）、`resolve/resolver.ts` | 新增纯辅助 `core/raw_type.ts`；`resolver` 经 `PRELUDE_BUILTIN_NAMES` 自动识别 `FfiSafe`/`Phantom`、移除 `ptr` | `core/raw_type.ts` 仅依赖 `core/ast.ts`，`E43` 合规 |
| 3. 中立纯语义层 | `sema/{builtin_sync,builtin_index,type_id,predicates,drop_eff,type_subst}.ts` | 删 `pointer_primitive`/`ptr`；接 `RawPtr`/`RawMutPtr`/`FfiSafe`/`Phantom`；`@safe_send`/`@safe_sync`；`raw` 谓词修正 | 零 `verify/` 依赖（`E43` 合规）；`Phantom` 受用户同名 struct 遮蔽保护 |
| 4. 静态验证层 | `verify/ffi/*`（新建）、`verify/decl_check/*`、`verify/borrow_cfg/*`、`verify/ownership/context.ts`、`verify/effect_inferencer.ts`、`verify/skip_audit.ts` | 封死 `D385`；落地四张微矩阵、`FfiSafe`、块级 `mask [Unsafe]`、`@unsafe_api`/`@safe_send`/`@safe_sync`、`Phantom<T>` | 无平行表：配对属性统一走只读 `DeclIndex.declAttrs`；所有表按 `DeclKey`/`uname` 键；零全局状态（`E37`） |
| 5. 共用降级层 | `backend/lower/{layout,mono,gc_typeinfo}.ts` | 删 `ptr` 特判；新增 `Phantom<T>` 0B ZST 布局与 0 GC 槽；`mono` 放行 `Phantom<T>` | 零 `verify/` 依赖（`E43` 合规）；0 值循环 |
| 6. 双后端与运行期 | `backend/js/gen.ts`、`backend/c99/emit_{decl,agg,builtin,common,pat}.ts`、`compiler/runtime/jrt.ts` | `Phantom<T>` 0B 构造/空析构全端跑通；`FaultCode.FfiBoundaryFault` 同步；C99 保持对 `raw` 抛 `C99UnsupportedError` | 保持 `jrt` 与 C99 独立预言机边界（`E43`） |

### 3.2 逐文件清理矩阵 A：`ptr<T>` 与 `pointer_primitive` 退役

**实际检索命令（可在导出副本同口径复核）：**
```bash
rg -n "ptr<|pointer_primitive|\"ptr\"|'ptr'" library/builtin/ compiler/src/ compiler/tools/
```

| 命中文件 | 命中行号 | 处置 | 理由 / 替换方案 |
| :--- | :--- | :---: | :--- |
| `library/builtin/scalars.jni` | `:32, :1503-1506` | **改（删）** | 退役 `struct ptr<T>` 声明、`@builtin(pointer_primitive)` 与文档表第 32 行 |
| `library/builtin/scalars.jni` | `:1510, :1540, :1639` | **改** | `Slice.data: raw T`、`MutSlice.data: raw(mut) T`、`HeapBox.addr: usize`（消布局自递归） |
| `library/builtin/domains.jni` | `:15, :102` | **改** | `GcRef.addr: usize`（消布局自递归，同步第 15 行文档）；同文件新增 `RawPtr<T>`/`RawMutPtr<T>`（字段 `addr: usize`） |
| `library/builtin/arena.jni` | `:57, :77, :93, :111, :131, :153` | **改** | `BumpArena.head: raw(mut) u8`、`ArenaRef.obj: raw T`、`ArenaMutRef.obj: raw(mut) T`、`ArenaStr.data: raw u8`、`ArenaSlice.data: raw T`、`ArenaMutSlice.data: raw(mut) T` |
| `library/builtin/marker.jni` | `:206, :207` | **改** | `DynObject.data: raw u8`、`DynObject.vtable: raw u8` |
| `library/builtin/slots.jni` | `:43` | **改** | `SlotBuf.buf: raw(mut) T` |
| `library/builtin/vec.jni` | `:44` | **改** | `Vec.data: raw(mut) T` |
| `library/builtin/string.jni` | `:97, :156, :201` | **改** | `String.data: raw u8`、`str.data: raw u8`、`literal.data: raw u8` |
| `compiler/src/frontend/rd_parser.ts` | `:1670` | **改** | 从 `BUILTIN_STRUCT_ENUM_KINDS` 删除 `"pointer_primitive"`；在 `BUILTIN_SYNTAX_ENUM` 增补 `"raw(mut) T"` |
| `compiler/src/sema/builtin_sync.ts` | `:911, :919, :1197, :1215` | **改** | 删除 `pointer_primitive` 分支；`:1197` 改为 `{ addr: usize }`；`:1215` `isPtrSized` 改识别 `raw `/`raw(mut) `/`raw? `/`raw(mut)? ` |
| `compiler/src/sema/type_id.ts` | `:605, :625, :642, :647, :683-686, :723` | **改** | 删除 `:683-686` `if (declName === "ptr")`；刷新注释 |
| `compiler/src/backend/lower/layout.ts` | `:833-848` | **改** | 删除 `if (declName === "ptr")` 分支（`:49, :534` 的 `CLayoutKind = "ptr"` 为物理指针布局类别名，供 `heap`/`gc`/`raw` 共用，保留） |
| `compiler/src/backend/c99/emit_expr.ts` | `:881` | **不改** | `lDesc.kind === "ptr"` 是 `CLayoutKind` 类别判别，非 `ptr<T>` 类型 |
| `compiler/src/sema/builtins.gen.ts` / `builtins_ast.gen.ts` | 生成物 | **自动生成** | 运行 `node src/jenny.ts builtin-sync` 自动再生（严禁手改） |

### 3.3 逐文件触点矩阵 B：`TypeRef` 全仓消费点清查（全部 62 个命中文件）

**实际检索命令（可在导出副本同口径复核）：**
```bash
rg -l 'kind === "TypeRef"|case "TypeRef"|kind !== "TypeRef"' compiler/src/ | sort
```

| 命中文件 | 处置 | 理由 / 具体改动 |
| :--- | :---: | :--- |
| `compiler/src/frontend/ast_printer.ts` | **改** | `:113, :121` 对 `ctor === "raw"` 内层改调 `printElem`，确保 `raw (T?)`/`raw? (T?)` 往返保留括号不触发 `W0304` |
| `compiler/src/frontend/blueprint_signature.ts` | **不改** | `:211` 已序列化 `t.ctor` + `t.params` + `t.inner`，天然区分 `raw` 与 `raw(mut)` |
| `compiler/src/frontend/surface_ast.ts` | **不改** | `RefCtorName` 已含 `"raw"`，`TypeRef.params` 已支持 `["mut"]` |
| `compiler/src/frontend/type_terms.ts` | **不改** | 已透传 `TypeRef` 词项，无脱壳假设 |
| `compiler/src/core/ast.ts` | **不改** | `typeChildren` 已返回 `[t.inner]`，`TypeRef.params` 已就绪 |
| `compiler/src/core/arena_access.ts`、`core/gc_type.ts` | **不改** | 专判 `ctor === "arena"` / `"gc"`，与 `raw` 正交 |
| `compiler/src/resolve/resolver.ts` | **不改** | `:516` 递归 `stampTypeName(t.inner)`，不依赖 `ctor` |
| `compiler/src/sema/bound_alias.ts` | **不改** | 递归展开别名内层，保持 `params` |
| `compiler/src/sema/builtin_index.ts` | **改** | `:469` 新增 `t.ctor === "raw"` → `raw(mut) T` / `raw T` 宿主映射 |
| `compiler/src/sema/drop_eff.ts` | **改** | `:298` `unifyDropImplTarget` 补比 `p.params.join(",") === a.params.join(",")`；`:390` `raw` 已归非 drop 构造器无需修改 |
| `compiler/src/sema/param_placement.ts` | **不改** | `:100` 仅特判 `heap`，`raw` 走 `TrivialCopy` 值传递符合 `R08 §2.6` |
| `compiler/src/sema/predicates.ts` | **改** | `:482` `treeOnly(raw) = NO`；`:624` `arenaStorable(raw) = YES`；新增 `ffiSafe` 谓词、`@safe_send`/`@safe_sync` 仅豁免直接 `raw` 字段与 `Phantom<T>` 穿透 |
| `compiler/src/sema/type_id.ts` | **改** | `:572` `layoutInstKey` 补 `t.params`；`:647` `raw` 保持 `1P`；确认 `evalNullableLayout` 对 `raw?`/`raw(mut)?` 走 `0x0` 空位 `1P`；增 `Phantom` 0B 布局 |
| `compiler/src/sema/type_subst.ts` | **改** | `:411` `headKey` 补 `t.params`；`:599` `matchImplTargetPattern` 补比 `params`；其余递归已保留 `...t` |
| `compiler/src/verify/type_wellformed.ts` | **不改** | `:54-81` 仅拦 `handle?`/`arena?`/`gc(weak)?`/`arena(mut) str`/`shared` 告警，`raw?`/`raw(mut)?` 合法放行 |
| `compiler/src/verify/skip_audit.ts` | **改** | `:44` 从 `GATED_CTOR_OWNER` 移除 `raw` |
| `compiler/src/verify/dyn_downcast.ts` | **不改** | `:24-26` 仅识别 `heap`/`gc`，`raw` 返回 `null` |
| `compiler/src/verify/arena/arena_typing.ts`、`verify/gc/{gc_cycle_graph,gc_policy,gc_typing}.ts` | **不改** | 各自仅匹配 `arena`/`gc`，`gc_cycle_graph` 已把 `raw` 归零强边 |
| `compiler/src/verify/decl_check/bounds.ts` | **改** | `:237` `checkErasureLeaf` 禁止剥 `raw`/`handle`/`gc(weak)` 壳；`:507` 接入 `verify/ffi/raw_typing` 检查 `raw` 内层 `NonView ∨ void`；`:1225-1235` `walkTypes` 对 `raw` 放行嵌套引用与 `(U?)`，拦 `dyn`/`fn` 报 `E0304` |
| `compiler/src/verify/decl_check/call_sig.ts` | **改** | `:117` `classifyFnType`、`140` `fieldDeclTyOf`、`188` `resolveCalleeFnValue`、`356` `sigOf`（接入 `rawBuiltinMethodSig`）、`1149/1169/1185/1201`（`mayBeIterable`/`elemOf`/`indexElemOf`/`iterCallInfo`）、`1677` `memberTyOf`、`1724` `userCallee` 全部禁止剥 `raw` 壳 |
| `compiler/src/verify/decl_check/check.ts` | **改** | `:1287-1291` 允许 `raw` 使用 `==`/`!=`（仍禁 `<`/`<=`/`>`/`>=`）；在调用/值位置接入 `verify/ffi/unsafe_boundary` 核验 `E0611`/`E0610` |
| `compiler/src/verify/decl_check/compat.ts` | **改** | `:131/139/171` 落地 `raw` 肯定式兼容格（`raw(mut) T ⪯ raw T`，同内层 `typeSame`，禁跨构造器与脱壳；`raw → dyn` 走 `ToDyn` 交 `checkErasureLeaf` 报 `E0512`）；`:410` `typeSame` 补比 `raw` 的 `mut`；`:591` `derefOf` 细化 `raw` 的 `*p` 修复提示 |
| `compiler/src/verify/decl_check/context.ts` | **改** | `:414` `tyNoteKey` 补 `t.params`；`:667` 从 `DEFERRED_CTORS` 移除 `raw`；`SPECIAL_NAMES` 补 `Phantom` |
| `compiler/src/verify/decl_check/ctfe.ts` | **改** | `:701, :716` `showType` 对 `raw (U?)` 调 `showElem` 保留括号；`fillOpaque` `:607` 补比 `params` |
| `compiler/src/verify/decl_check/decl_index.ts` | **改** | 装入内建 `Phantom`（非遮蔽时）与合并配对声明属性 `declAttrs`；`TypeRef` 相关索引无需额外特判 |
| `compiler/src/verify/decl_check/decl_rules.ts` | **改** | `:560` 已保持 `raw` 作固有/trait `impl` 目标报 `E0516`；接入 `verify/ffi/unsafe_boundary` 检查函数头 `mask [Unsafe]`（`E0611`）、`@unsafe_api` 禁 `trait`/`impl Trait`（`E0112`）与 `@unsafe_api`/`@safe_send`/`@safe_sync` 包授权检查（`E0612`，经 `sema/check.ts` 传入包授予） |
| `compiler/src/verify/decl_check/impl_pat.ts` | **改** | `:141, :239` `patOfType`/`matchPat` 的 `ref` 节点保留并比对 `params`（防 `raw` 与 `raw(mut)` 混淆） |
| `compiler/src/verify/decl_check/literals.ts` | **不改** | `:173` `null` 仅进 `TypeNullable`（`raw? T`）与内建可空 `handle`/`arena`/`gc(weak)`，非空 `raw T` 正确拒绝 `null` 报 `E0345` |
| `compiler/src/verify/decl_check/member_access.ts` | **改** | **关闭 `D385`**：`:175` 改调 `checkRawMethodCall`（仅认封闭内建方法集，内层方法报 `E0339`）；`:399` `checkFieldAccess` 拦截 `isRawRef(bt0)` 报 `E0339`（含 `raw?` 经 `?.` 剥空后拦截） |
| `compiler/src/verify/decl_check/operators.ts` | **不改** | `:380, :455` 仅剥 `heap`，不剥 `raw` |
| `compiler/src/verify/decl_check/patterns.ts` | **改** | `:190, :216, :237` 显式拦截 `raw` 上直接匹配 `PatternVariant` / `PatternTuple` / 非 `null` `PatternLiteral` 报 `E0345`（微矩阵 3） |
| `compiler/src/verify/decl_check/post_inst.ts` | **改** | `:241-247` `ref_ctor_matrix` 对 `orig.ctor === "raw"` 放行嵌套引用构造器与 `(U?)`，保留 `dyn`/`fn`/`IsView` 报 `E0305`；`E0213` 经 `MayContainStrongGc(Phantom<T>)` 自动生效 |
| `compiler/src/verify/decl_check/synth.ts` | **不改** | `:670, :683, :801, :809` 仅剥 `heap`/强 `gc`，不剥 `raw` |
| `compiler/src/verify/decl_check/type_utils.ts` | **改** | `:244` `nullableInner("raw", ...)` 返回 `false`（`raw (U?)` 合法）；新增 `Phantom` 进 `KNOWN_BUILTIN_NAMES` |
| `compiler/src/verify/decl_check/unprovable.ts` | **改** | `:135` `probeRef` 禁止把 `raw` 剥成 `tt.inner` |
| `compiler/src/verify/borrow_cfg/build.ts` | **改** | `:223` 将 `raw` / `raw(mut)` 映射为 `<raw>` / `<raw_mut>` 哨兵核心类型（`TrivialCopy`），不再退化为 `unknown()` |
| `compiler/src/verify/ownership/context.ts` | **改** | `:276` `builtinContainerHost` 遇 `raw`/`handle`/`gc(weak)` 立即停止不剥壳 |
| `compiler/src/verify/effect_inferencer.ts` | **改** | 扫描 `MaskStmt` 含 `Unsafe` 时校验包 `grant.has("Unsafe")`（否则报 `E0204`）；扫描 `@unsafe_api`/`@safe_send`/`@safe_sync` 包授权校验（否则报 `E0612`） |
| `compiler/src/check_file.ts` | **不改** | 仅传 `pkg` 透传到 `checkModuleReport`（无需改 `TypeRef` 逻辑） |
| `compiler/src/backend/lower/{abi,gc_guards,gc_roots,gc_typeinfo,layout,mono}.ts` | **改（`layout`/`mono`/`gc_typeinfo`）** | `layout.ts` 删 `ptr` 分支、增 `Phantom<T>` ZST 布局；`mono.ts` 放行 `Phantom<T>`；`gc_typeinfo.ts` 对 `Phantom` 返回 `0`（`:305` `raw` 已返回 `0`）；`abi`/`gc_guards`/`gc_roots` 对 `raw` 保持不变 |
| `compiler/src/backend/js/{arena_elide,gen,run}.ts` | **改（`gen.ts`）** | `gen.ts` `initBuiltins` 注册 `Phantom` 空结构体，`:6532` `fnCalleeType` 同步阻断 `raw`；`arena_elide.ts` `:479, :555` 已把 `raw` 标为非 arena；`run.ts` 无需改动 |
| `compiler/src/backend/c99/{context,emit_agg,emit_call,emit_coerce,emit_common,emit_decl,emit_domains,emit_expr,emit_gc,emit_pat,emit_stmt}.ts` | **改（`emit_decl`/`emit_agg`/`emit_builtin`/`emit_common`/`emit_pat`）** | `context.ts:1086` 保持对 `raw` 抛 `C99UnsupportedError` 失败关闭；`emit_agg`/`emit_decl` 支持 `Phantom<T>` 0B ZST 构造与空析构；`emit_agg`/`emit_builtin`/`emit_pat` 同步 `FaultCode.FfiBoundaryFault` |

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 语义面 | 失败关闭防线（违规行为 → 精确诊断码或内部断言） |
| :---: | :--- | :--- |
| **FC-1** | 词法/语法：`TypeRef` `raw(...)` 参数 | 仅接受 `raw` 与 `raw(mut)`；任何其他参数（如 `raw(own)`、`raw(weak)`、`raw(mut, weak)`）在 `rd_parser.ts:parseRefType` 报 `E0105`，不静默丢弃 |
| **FC-2** | 语法警告：`raw` 内层裸 `?` | `rd_parser.ts:parseRefType` 检查 `this.postfixNullable.has(inner)`：源码裸写 `raw U?` / `raw(mut) U?` / `raw? U?` / `raw(mut)? U?` 必发 `W0304`；加括号 `raw (U?)`、别名展开及泛型代入不发 |
| **FC-3** | 类型位：`raw` 直接内层良构（`bounds.ts` + `post_inst.ts`） | 源码位与非泛型别名：`IsView(T)` → `E0203`；`dyn`/`fn` → `E0304`；开放泛型形参/`Self`/抽象投影缺 `NonView` → `E0515`；仅 `NonView ∨ void` 放行。泛型别名实例化位（`post_inst.ts`）：`dyn`/`fn`/`IsView` → `E0305`；允许嵌套 `TypeRef` 与 `(U?)` |
| **FC-4** | 成员/字段/方法/下标/迭代/擦除消费点（**关闭 `D385`**） | `member_access.ts`（`checkFieldAccess`、`checkMethodOrAssocCall`）、`call_sig.ts`（`fieldDeclTyOf`、`memberTyOf`、`sigOf`、`resolveCalleeFnValue`、`mayBeIterable`、`elemOf`、`indexElemOf`、`iterCallInfo`、`userCallee`）、`bounds.ts`（`checkErasureLeaf`）、`ownership/context.ts`（`builtinContainerHost`）全链路禁止对 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 自动脱壳：访问任意内层字段或非闭集方法一律报 `E0339`；`raw[i]` / `for x in p` 报 `E0345`；擦除 `dyn` 报 `E0512`；前缀 `*p` 报 `E0345` |
| **FC-5** | 表达式：`raw` 类型兼容与比较（`compat.ts` + `check.ts`） | `raw(mut) T ⪯ raw T`、`raw(mut) T ⪯ raw(mut)? T`、`raw T ⪯ raw? T`、`raw(mut)? T ⪯ raw? T`；反向（只读→可写、可空→非空、跨构造器 `heap↔raw`、裸值 `T↔raw T`）一律报 `E0345`；`typeSame` 严格区分 `raw(mut)` 与 `raw`；非可空 `raw T` 写 `== null`/`is null`/`is some`/`p?` 报 `E0345`；`==`/`!=` 按地址允许，`<`/`<=`/`>`/`>=` 报 `E0339` |
| **FC-6** | 模式消费点：`match` / `if is` / `guard is` / `val` 解构（`patterns.ts`） | `raw T`/`raw(mut) T` 直接匹配结构体/变体/元组/非空字面量模式一律报 `E0345`；`raw? T`/`raw(mut)? T` 仅允许外层 `null`/`some(q)`/`_` 绑定模式，内层结构模式直接匹配报 `E0345`；`some(q)` / `!= null` 精确窄化为非空 `raw T`/`raw(mut) T` |
| **FC-7** | 声明/语句：`new raw`、`drop p`、`impl` 目标 | `new raw` 报 `E0307`（兼 `NewHeadRecovery` `E0109`）；`drop p` 报 `E0221`（由 `borrow_cfg` 将 `raw` 归 `TrivialCopy` 触发）；`impl raw T` 报 `E0105` / 别名展开固有与 trait `impl` 报 `E0516` |
| **FC-8** | 受控方法约束：`RawPtr` / `RawMutPtr` 方法调用 | `offset`/`read`/`write` 对 `T == void` 报 `E0340`；`read`/`write` 对 `¬TrivialCopy(T)` 报 `E0515`；`cast<U>` 对非法 `U` 按 FC-3 报 `E0203`/`E0304`/`E0515`；`raw T` 上调 `write`/`as_const` 报 `E0339`；只读 `[]T`/`String`/`str`/`literal` 上调 `.as_mut_ptr()` 报 `E0339` |
| **FC-9** | 词法 `mask [Unsafe]` 块强制与函数头禁令（`verify/ffi/unsafe_boundary.ts`） | 本单全部四类已放开不安全调用点（`raw` 的 `read`/`write`/`offset`/`byte_offset`、内建 `.as_ptr`/`.as_mut_ptr`、调用 `import c` 别名成员、调用 `@unsafe_api` 函数/方法）若词法不在 `MaskStmt("Unsafe")` 块内，**无论包是否授予 `"Unsafe"`**，一律报 `E0611`；函数头 `MaskClause` 含 `Unsafe` 一律报 `E0611`；`mask [Unsafe]` 块内出现 `AwaitExpr` 报 `E0610`（注：嵌套闭包 `ClosureExpr` 体内**不继承**外层 `mask [Unsafe]` 词法窗口，防止闭包逃逸到块外洗白 `Unsafe`！） |
| **FC-10** | `@unsafe_api` 三条防漏边界（`verify/ffi/unsafe_boundary.ts` + `rd_parser.ts`） | ① 缺参/空串报 `E0112`，附着于 `TraitDecl` 方法或 `impl Trait for T` 方法报 `E0112`，配对 `.jni`/`.jn` 两侧不一致报 `E0114`（`.jn` 可省略沿用）；② 将 `@unsafe_api` 自由函数或固有方法置于任意值位置（`val f = g`、作为实参、作为返回值、进结构体/元组/数组/闭包捕获、隐式转 `fn`/`heap fn`/`gc fn`）一律报 `E0611`（允许管道 `x |> f()` 直接调用且须在 `mask [Unsafe]` 内）；③ 函数体内若执行底层不安全操作，不能因函数自身带 `@unsafe_api` 而豁免块级 `mask [Unsafe]`（块外照报 `E0611`） |
| **FC-11** | 包权限双门禁：`E0204` 与 `E0612` | 书写 `mask [Unsafe] { ... }` 块的所在包 `[package] allow_effects` 缺 `"Unsafe"`（含无清单单文件模式）报 `E0204`；定义 `@unsafe_api` / `@safe_send` / `@safe_sync` 的所在包 `[package] allow_effects` 缺 `"Unsafe"`（含无清单单文件模式）报 `E0612`；`mask [Unsafe]` 块出口仅消解 `Unsafe`，绝不消解 `[ffi].<alias>.effects` 或其他能力标签 |
| **FC-12** | `@safe_send` / `@safe_sync` 精确豁免边界（`sema/predicates.ts`） | 仅限名义 `StructDecl`（缺参/空串报 `E0112`，配对一致性走 `E0114`）；`send`/`sync` 归纳时**仅豁免该 `struct` 直接字段展开别名后为 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 的默认否定**，任何非 `raw` 字段（包括 `Phantom<T>`、泛型字段 `T`、`gc U`、`handle U`、嵌套含 `raw` 但未标 `@safe_send` 的子 `struct`）必须照常递归检查 `Send`/`Sync` |
| **FC-13** | `FfiSafe` 纯谓词与独立签名检查（`sema/predicates.ts` + `verify/ffi/ffi_safe.ts`） | 明确排除 `bool`、`char`、全部 `enum`、`Phantom<T>`、视图、非 `raw` 引用构造器、普通 `struct`、值可空 `i32?`；仅 12 数值标量 + `isize`/`usize`、`raw`/`raw(mut)`/`raw?`/`raw(mut)?`（内层 `FfiSafe(U) ∨ U == void`）、`[N]U`（`FfiSafe(U)`）为真；禁手写 `impl FfiSafe`（`E0513`）、禁 `dyn FfiSafe`（`E0343`）；`<T: FfiSafe>` 违例报 `E0515`；独立签名检查入口对顶层 `[N]U` 报 `E0601` |
| **FC-14** | `Phantom<T: NonView>` 静态全谓词穿透与 `E0213`/`E0204`/`E0335`/`E0515` | 传视图报 `E0515`；`Phantom<borrow T>` 放进 `gc`/`handle`/`heap dyn` 报 `E0335`；带 `drop` 的 `RawVec<T>` 含 `Phantom<T>` 实例化为 `RawVec<gc Node>` 或 `RawVec<GcWrap>` 经 `post_inst` 报 `E0213`；含 `Phantom<FileCloser>` 在纯包作用域出口经 `DropEff` 报 `E0204`；被用户同名 `struct Phantom` 遮蔽时不误触发内建规则 |
| **FC-15** | `Phantom<T>` 0B 双端运行态与 C99 `raw` 失败关闭 | `evalLayout` 与 `lower/layout.ts` 固定 `sizeof == 0`、`alignof == 1`；`gc_typeinfo.ts` 对 `Phantom<T>` 返回 `0`（不发伪 GC 根槽）；`jrt` 与 C99 64/32 位运行期构造/析构均为安全空操作；C99 遇到任何 `raw` 运行态保持抛 `C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3")` 失败关闭 |
| **FC-16** | `E34` 能力缺口与 `E42` 形式化双棘轮 | `DEFERRED_CTORS` / `GATED_CTOR_OWNER` 移除 `raw` 后，全部放开 `raw` 静态形态 100% 定型（`E34` `capability` = `0`）；`formal_diff.gaps.json` 6 条 `mat.raw.*` 清零且 `E42` 零滞后全绿 |

---

## 5. 现有语料 / 单测迁移清单与 `impact-predict`

### 5.1 随新规范 `R04 §5.2/§5.3`（`R-2 = A`）与 `raw` 放开同批迁移的既有语料与单测

1. **包形态 `spec_corpus`（12 条，均因新规则 `R-2 = A`：调用 `import c` 须在词法 `mask [Unsafe]` 内，且书写 `mask [Unsafe]` 须包授予 `"Unsafe"`）**：
   - `compiler/tests/spec_corpus/E0204/E0204-P1/case.jn`：原在 `allow_effects = ["Unsafe"]` 下裸调 `m.sqrt(x)` → 包入 `mask [Unsafe] { ... }`；
   - `compiler/tests/spec_corpus/E0204/E0204-P2/`：原在 `allow_effects = []` 下写 `mask [Unsafe]` → 改为两包结构（`lib` 授予 `["Unsafe"]` 并在 `mask [Unsafe]` 内调 `m.sqrt`，根包 `allow_effects = []` 调 `lib.root` → 0 诊断，精确测“块出口消解 `Unsafe` 不向上传染”）；
   - `compiler/tests/spec_corpus/E0204/E0204-N1/case.jn`、`E0204-N3/sub/io.jn`：包入 `mask [Unsafe] { ... }`，使其在 `allow_effects = []` 下纯粹触发 `E0204`（避免叠报 `E0611`；裸调 `import c` 报 `E0611` 由新增 `E0611` 语料覆盖）；
   - `compiler/tests/spec_corpus/E0203/E0203-P5/case.jn`、`E0203-N7/case.jn`：将 `m.count()` / `m.name()` 包入 `mask [Unsafe] { ... }`（包已授予 `"Unsafe"`）；
   - `compiler/tests/spec_corpus/E0505/E0505-N1/case.jn`、`E0505-N2/case.jn`、`E0505-P1/case.jn`：将 `m.sqrt(x)` / `ssl.connect()` 包入 `mask [Unsafe] { ... }`（包已授予 `"Unsafe"`）；
   - `compiler/tests/spec_corpus/E0227/E0227-N42/Tapestry.toml`、`E0348/E0348-N23/Tapestry.toml`：`allow_effects = []` 改为 `["Unsafe"]`（源码已有 `mask [Unsafe]`）；
   - `compiler/tests/spec_corpus/W0710/W0710-N1/case.jn`：将 `audit.log(x.id)` 包入 `mask [Unsafe] { ... }`（包已授予 `"Unsafe"`，防 `gap` 模式出现意外 `E0611`）。
2. **无清单单文件 `spec_corpus`（13 条，`D111`/`D105` 测 `MaskStmt` 块透明性）**：
   - `compiler/tests/spec_corpus/E0201/E0201-{P13..P19,N32,N36,N40,N44,N48}.jn`（12 文件）与 `compiler/tests/spec_corpus/E0345/E0345-N198.jn`（1 文件）：将 `mask [Unsafe]` 改为 `mask [Lock]`，保持单文件结构与 `MaskStmt` AST 透明块覆盖不变，不与新 `Unsafe` 包授权规则冲突。
3. **既有 TS 单元测试（6 处）**：
   - `compiler/tests/c1_gate/run_tests.ts:118,154-172`：将 `raw` / `raw(mut)` 从 `GATE_NEGATIVES` 迁入放开正例；
   - `compiler/tests/predicates/run_tests.ts:240,252`：将 `"raw Vec3"` 移入 `arenaStorable = yes` 并补 `raw(mut)`、`FfiSafe`、`Phantom<T>`、`@safe_send`/`@safe_sync` 用例；
   - `compiler/tests/sema/solver_tests.ts:1994,2021`：将 `FC-R4A-8` 第二门禁样例 `rw: raw i64` 换为仍受门禁的 `sh: shared i64`（`S3.3`）；
   - `compiler/tests/sema/run_tests.ts:363`：`val p: raw u8 = own b.ptr` 改为 `val p: heap u8 = own b.ptr`（避免叠加 `E0345`）；
   - `compiler/tests/sema/flow_summary_tests.ts:564,1893`：`T35` 改为 `allow_effects = ["Unsafe"]`（纯测 `Net` 不被消解）；`:1893` `clib.log()` 包入 `mask [Unsafe] { ... }`。

### 5.2 `impact-predict`（全仓未修改 `.jn`/`.jni` 文件的精确诊断变化预测）

**检索命令（与 `impact_scan` 同口径：仅排除 `docs/design/archive/` / `perf_probes/` / `node_modules/`）：**
```bash
rg -l --glob "*.jn" --glob "*.jni" --glob "!docs/design/archive/**" --glob "!perf_probes/**" --glob "!node_modules/**" "\braw\??\s|\braw\(|mask\s*\[[^\]]*Unsafe|import c |Phantom|FfiSafe|\bptr<" . | sort
```
（核对补充 #9 复核：`library/archive/v2.0_std/` 命中 16 份历史归档文件〔含 `slice/ops.jn:163` 函数头 `mask [Unsafe]`〕，经 `impact_scan` 实测全部诊断保持不变、0 变化。）

历史验收探针目录 `docs/tests/**` 保持只读不改，其中以下 11 份文件因 `mask [Unsafe]` 包授权门禁（`E0204`）与 `raw` 放开（移除 `E0109(RefCtor)`）会产生确定性诊断变化；另 `E0204-N3/sub/io.jn` 随 §5.1 迁移包入 `mask [Unsafe]` 后，`E0204-N3/case.jn` 诊断码仍为 `E0204_EFFECT_GRANT_VIOLATION`，仅行号列号由 `4:28` 移至 `5:19`：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch1_probes/q2_mask_break_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch1_probes/q7_block_in_closure_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch1_probes/r2_closure_mask_tail_void.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0204/E0204-N3/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_d105_acceptance_probes/mask_new_name.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_d105_acceptance_probes/widen_mask.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i5_mask_own_twice.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l3_mask_break.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch1_probes/q5_nested_blocks.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch1_probes/r1_closure_mask_tail.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/e307_r.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_pattern_head_spec_backfill_probes/h15_raw_shell_pattern.jn"
  ]
}
```

---

## 6. 探针维度、撤回变异与新种子 Fuzz 规划

1. **新增语料与单测覆盖维度**：
   - `FFI-P1`～`FFI-P6` 基线锁（含 `p.x`、`p.foo()`、`p?.x` 报 `E0339` 关闭 `D385`，`ptr<i32>` 不再存在报 `E0347`）；
   - 四张微矩阵（`P-02 v3.2` §8.1–§8.4）逐格正反例：`raw`/`raw(mut)`/`raw?`/`raw(mut)?` × 参数三态（`W0203`）× `*p`（`E0345`）× `new raw`（`E0307`）× `drop p`（`E0221`）× 协变/逆变格（`E0345`）× `raw (U?)` vs 裸 `raw U?`（`W0304`）× `raw str`（`E0203`）× `raw dyn`/`raw fn`（`E0304`）× 泛型别名展开 `CP<str>`/`CP<dyn>`/`CP<fn>`（`E0305`）× `raw?` 窄化（`!= null`/`guard`/`is some`/`match`/`?`/`??`）× 非空 `raw` 判空（`E0345`）× `impl`/`dyn`（`E0105`/`E0516`/`E0512`）× 同名异源名义隔离（`E0345`）× `raw` 比较 `==`/`!=` ✅ vs `<` `E0339`；
   - 块级 `mask [Unsafe]`（每个独立触发分支单文件防变异漏检：`raw.read`/`write`/`offset`/`byte_offset`、`.as_ptr`/`.as_mut_ptr`、`import c`、`@unsafe_api` 函数、固有 `@unsafe_api` 方法、闭包内不继承外层 `mask`、函数头 `mask [Unsafe]` → `E0611`；`mask [Unsafe]` 内 `.await` → `E0610`；无 `"Unsafe"` 授权包写 `mask [Unsafe]` → `E0204`）；
   - `@unsafe_api` 三条边界（缺参/空串 `E0112`、`trait`/`impl Trait` `E0112`、配对 `.jni`/`.jn` 省略继承与不一致 `E0114`、无 `"Unsafe"` 授权 `E0612`、值位置退化 `E0611`、体内仍须 `mask [Unsafe]` `E0611`）；
   - `@safe_send` / `@safe_sync`（缺参/空串 `E0112`、非 struct `E0112`、配对 `.jni`/`.jn` 继承与 `E0114`、无 `"Unsafe"` 授权 `E0612`、仅豁免直接 `raw`/`raw?` 字段而保留 `Phantom<RcLike>` / 泛型 `T` 递归检查）；
   - `FfiSafe`（12 数值标量/`isize`/`usize`/多级 `raw`/`[N]U` ✅；`bool`/`char`/`enum`/`Phantom`/`String`/`str`/`heap`/`i32?` 报 `E0515`；手写 `impl FfiSafe` `E0513`、`dyn FfiSafe` `E0343`；独立签名检查 `[N]U` 报 `E0601`）；
   - `Phantom<T: NonView>` 全栈正反例：`Phantom<str>` `E0515`、`Phantom<borrow T>` 进 `gc`/`handle`/`heap dyn` `E0335`、`RawVec<GcWrap>`/`RawVec<gc Node>` 带 `drop` 报 `E0213`、`RawBox<FileCloser>` 纯包报 `E0204`；`Phantom<i64>`/`RawBox<heap i64>` 在 `jrt` 与 C99（64 位 + `c99_abi_lower_tests` 32/64 位布局）真实 `run` 断言 `sizeof == 0`、`alignof == 1`、`sizeof<RawBox<heap i64>>() == 8` 与零泄漏。
2. **撤回变异自证规划（导出副本至少 5 刀）**：
   1. 撤回 `member_access.ts` 拦截 `raw` 自动脱壳 → `D385`/`FFI-P6` 回归锁变红；
   2. 撤回 `verify/ffi/unsafe_boundary.ts` `@unsafe_api` 值位置拦截 → `E0611` 反例变红；
   3. 撤回 `sema/predicates.ts` `@safe_send` 仅豁免直接 `raw` 字段（改为整 struct 豁免）→ 含 `Phantom<NonSend>` 反例变红；
   4. 将 `bool` 放回 `sema/predicates.ts` `ffiSafe` → `E0515` 反例变红；
   5. 撤回 `sema/predicates.ts` `Phantom<T>` `MayContainStrongGc` 穿透 → `RawVec<GcWrap>` `E0213` 反例变红。
3. **新种子 Fuzz 规划（编排模式批次号段）**：
   - 核对全局 `docs/tests/fuzz_seeds.json`（最大已用 `20280041`）与本批次 `docs/orchestrator/batches/B-20261211-ffi-1/fuzz_seeds.json`（号段 `[836491000, 836492000)`，当前 `allocations: []`）；
   - 实施阶段顺序取号 **`836491000`** 追加进 `docs/orchestrator/batches/B-20261211-ffi-1/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），绝不修改全局 `docs/tests/fuzz_seeds.json`。

---

## 待用户裁定项

无

---

## 请验收线确认项

以下 5 项均已有现行规范、已拍板提案或交接单明确依据，仅请核对线确认工程实现口径：

1. **既有语料对 `R-2 = A`（块级 `mask [Unsafe]` + 包授予 `"Unsafe"`）的同步迁移**：
   - 依据：`P-02 v3.2` §4.1 / §10.3（已拍板 `R-2 = A`）与 `docs/rules/spec_change_sop.md` §3 第 3 步（规范与语料同批切换）；
   - 口径：① 12 条有清单语料（`E0204-{P1,P2,N1,N3}`、`E0203-{P5,N7}`、`E0505-{N1,N2,P1}`、`E0227-N42`、`E0348-N23`、`W0710-N1`）按新规则补 `mask [Unsafe]` 或调整 `Tapestry.toml`（其中 `E0204-P2` 改为两包结构验证块出口消解 `Unsafe` 不传染给纯调用包）；② 13 条无清单单文件语料（`E0201-{P13..P19,N32,N36,N40,N44,N48}.jn`、`E0345-N198.jn`，仅测 `MaskStmt` 块透明性）将 `mask [Unsafe]` 改为 `mask [Lock]` 保持单文件结构与 `MaskStmt` 覆盖不变；③ `docs/tests/` 历史探针文件不修改，其 11 份预期变化已全部写入 §5.2 `impact-predict`。
2. **`FaultCode.FfiBoundaryFault` 与 `R15 §4` `FFI_BOUNDARY_FAULT` 1:1 同步**：
   - 依据：交接单 §1.1 #2 要求在 `R15` 登记运行期致命故障 `FFI_BOUNDARY_FAULT`，且 `compiler/src/sema/builtin_sync.ts:2090-2098` 硬门禁要求 `marker.jni` `FaultCode` 变体集与 `R15 §4` `PANIC_LEVELS` 1:1 完全相等；
   - 口径：在 `library/builtin/marker.jni` `FaultCode` 增补 `FfiBoundaryFault`，并同步更新 `builtin_sync.ts` `FAULT_CODE_NAME_MAP`、`c99/emit_{agg,builtin,pat}.ts` 与 `jrt` 映射表。
3. **`RawPtr<T>` / `RawMutPtr<T>` 与 `Phantom<T>` 的基础协议 Trait 登记**：
   - 依据：`P-02 v3.2` §3.2 #4 与 `library/builtin/{domains,arena,scalars}.jni` 全量 `TrivialCopy` 惯例；
   - 口径：① `RawPtr<T>` / `RawMutPtr<T>` 登记 `Eq`、`Hash`、`Clone`（禁 `Ord`；`Default` 仅由 `Nullable` 赋予 `raw?`/`raw(mut)?`）；② `Phantom<T: NonView>` 登记 `Eq`、`Hash`、`Default`、`Clone`（0B 标记无运行期状态，不影响 `Phantom<T>` 所有权分类严格穿透 `T`）。（已由 Q1 取代，实际口径见 §7.1：`Phantom<T>` 只登记 `Eq` / `Hash` / 条件 `Clone`，不登记 `Default`）
4. **无约束泛型别名 `type CP<T> = raw T` 代入视图 `CP<str>` 的诊断码**：
   - 依据：`P-02 v3.2` §3.2 #3、交接单 §1.2 #2、`R15` `E0305` 与现有 `post_inst.ts:258-268` 均统一规定无约束泛型别名代入视图报 **`E0305`**（仅 `P-02` §8.4 表格中有一处笔误写成 `E0203`）；
   - 口径：按 §3.2 / `R15` / 交接单 §1.2 #2 执行，源码 `raw str` 与单目标非泛型别名 `type Bad = raw str` 报 `E0203`，无约束泛型别名 `CP<str>` / `CP<dyn Tr>` / `CP<fn()>` 报 `E0305`。
5. **`E0610_AWAIT_IN_UNSAFE_MASK` 与闭包内不继承 `mask [Unsafe]`**：
   - 依据：`P-02 v3.2` `P02-Q11` 与交接单 §1.1 #2；
   - 口径：在 `verify/ffi/unsafe_boundary.ts` 的词法 `mask [Unsafe]` 扫描中一并落地 `AwaitExpr` → `E0610`（以 `// vnext: true` 语料覆盖），并在遇到 `ClosureExpr` 时重置 `inUnsafeMask = false`（防止闭包捕获逃逸出 `mask [Unsafe]` 块外执行未受控不安全操作）。（已由 Q1 取代，实际口径见 §7.1：闭包体按词法位于块内，继承外层 `mask [Unsafe]`）

---

## 需留意事项（告知）

1. **用户决策 Q1(3) 口径偏离交接单 §1.1 #2**：交接单原要求将 `E0601` 标为 `现行`；经 `Q1 = A` 正式裁定，`E0601`（FFI 签名非 `FfiSafe` / 顶层 `[N]U`）在 `R15` 标为 **`已分配`**（`extern("C") fn` / `@export_c` 留待 `FFI-3`/`FFI-4` 触发），`verify/ffi/ffi_safe.ts` 独立检查入口由 `compiler/tests/ffi/run_tests.ts` T4 单元测试覆盖，泛型 `<T: FfiSafe>` 约束仍按现行 `E0515` 落地。
2. **规范笔误记录（`P-02 v3.2 §8.4`）**：`P-02 §8.4` 表格中将无约束泛型别名 `CP<str>` 笔误写作 `E0203`，按 `P-02 §3.2 #3`、`R15` `E0305` 与核对补充 #4 已统一实现为 **`E0305`**（源码直接 `raw str` 与非泛型单目标别名仍报 `E0203`），提案正文按规则未修改，在此备查。
3. **本机 Lean 工具链实测零滞后**：已直接更新 `formal/JennyCore/Predicates.lean` 并通过 `node tools/formal_check.ts sync` 同步 `formal/vectors/f1_predicates.json`，清除全部 6 条 `mat.raw.*` `compiler_lags`，`E42` 实测 `predicate 143/143, matrix 245/245 (compiler_lags=10, formal_lags=0)`，`formal_check --mode lean` X1～X5 全绿。
4. **`library/builtin/*.jni` `ptr<T>` 实际计数纠偏**：交接单估算 14 处 `ptr<T>`，全仓实测为 7 个文件内 **17 处字段 + 1 处 `struct ptr<T>` 声明**，均已全量迁移为 `raw`/`raw(mut)`/`RawPtr`/`RawMutPtr`。
5. **`Phantom<T>` 零字节复用与 `c99_abi_lower_tests.ts` T04 夹具调整**：`Phantom<T>` 在 `lower/layout.ts`、`gc_typeinfo.ts`、`c99/emit_agg.ts`、`c99/emit_decl.ts` 均复用既有空结构体 ZST 路径（零平行表；仅在 `c99/context.ts`、`lower/index.ts`、`js/gen.ts` 预装载内建空 `StructDecl`）。由于 `Phantom` 现为全局预导入内建类型（重定义报 `E0317`），原 `c99_abi_lower_tests.ts:718` 测试非拥有泛型用户结构体的夹具名 `Phantom<T>` 已同步改名为 `DummyTag<T>`，保持 T04 全部 5 类临时值对照不变。
6. **连带同源修复（均满足 SOP §4.3 四门槛）**：
   - `sema/builtins.ts` `parseCoreTypeStr` 与 `decl_check/type_utils.ts` `coreToTypeExpr` 补充解析 `raw`/`raw(mut)`/`raw?`/`raw(mut)?`，根本修复内建 `as_ptr`/`as_mut_ptr` 返回类型落为未知名占位导致的 `E34` `compat/ref` 能力跳过与误放（`E34` 归 0，并在 `tests/ffi/run_tests.ts` T1 补锁）；
   - `decl_check/check.ts:1946` 泛型空结构体构造在 `leafCompat` 先写入裸 `TypeName`（如 `Phantom`）后允许 `commitTy` 升级为完整实参类型 `Phantom<i64>`，解决 `Vec<Phantom<i64>>.push(Phantom {})` 在 C99 后端的 `e.ty` 缺实参问题；
   - `sema/predicates.ts` 与 `formal/JennyCore/Predicates.lean` 修正 `treeOnly(raw t) = NO`；`decl_check/context.ts` `tyNoteKey` 与 `impl_pat.ts` 补齐 `TypeRef.params` 区分 `raw` 与 `raw(mut)`。
7. **只读历史探针豁免与归档核查**：`compiler/tools/probe_conform_lib.ts` 为只读历史 `.cases` 中的 `X0`（`2026-11-08_r15_s5a_holdout.cases`）与 `Q20`（`2026-11-09_r15_s5b_impl_probes.cases`）登记 `E0611` 豁免（裸调 `import c` 未包 `mask [Unsafe]`）；核对补充 #9 复核 `library/archive/v2.0_std/` 16 份命中文件经 `impact_scan` 实测 0 诊断变化。
8. **按用户决策 `Q2 = A` 授权顺带修复基准既有 `D451`（提交 `89a4f150`）**：验收合并基准 `develop` `c3fb906e`/`f062e498` 带入的 `E20`（`exec_tests.ts` D340 #3）与 `E49`（`p1b_codegen_tests.ts` T13）两处写死 `std.mem` 测试块计数断言已按 `Q2 = A` 改为不依赖写死块数的结构断言（`通过 N，未通过 0 且 N >= 1`、`suiteAll.total > suiteDefault.total` 且包含入口测试且 0 失败），台账 `D451` 已同步更新为“已实施修复，待独立验收”；提交 `89a4f150` 经 `node tools/orchestrator.ts verify` 全量 **`50 / 50`** 通过入账。

---

## 流程摩擦

无

---

## 7. 实施完成记录（编码阶段，2026-12-11）

### 7.1 做了什么（全部为根本解决，零临时补丁）

1. **规范与四大真值源同步（根本解决）**：
   - 更新 `R02` / `R03` / `R04` / `R06` / `R07` / `R08` / `R14` / `R15` / `R16` / `R17` 与 `library/builtin/{domains,marker,vec,string,slots,arena,scalars}.jni`；
   - 新增 `raw(mut)` 文法、`@unsafe_api` / `@safe_send` / `@safe_sync` 三项属性、`E0601`～`E0613`（其中 `E0608` 退役、`E0611`/`E0612` 现行、`E0610` `vnext`、`E0601` 已分配）及 `FaultCode.FfiBoundaryFault`（18 项非退役故障名，含 `R04 §7`、C99 运行期 `rt_core.{h,c}` 与 `jrt` `gc_rt.ts` 1:1 映射）；
   - 四项 `*-sync` 重生成并校验零漂移（`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全过）。
2. **前端、Core 与类型/安全验证闭环（根本解决）**：
   - 新增单一真值辅助 `compiler/src/core/raw_type.ts` 与 `compiler/src/verify/ffi/{raw_typing,unsafe_boundary,ffi_safe,index}.ts`；
   - `raw(mut)` 解析、打印、`W0304` 歧义告警、`raw(mut) -> raw` 单向协变、内层 `NonView` / 禁 `dyn` / 禁 `fn`（`E0203`/`E0304`/`E0305`）、封闭方法集（`read`/`write`/`offset`/`byte_offset`/`addr`/`cast`/`as_const`）、彻底封堵 **`D385`**（`member_access.ts` 禁止 `raw` 自动脱壳与裸字段访问，一律报 `E0339`）；
   - 块级 `mask [Unsafe]` 与 `@unsafe_api` 全触点扫描（`unsafe_boundary.ts` 唯一入口负责 `E0610`/`E0611`/`E0612`，同一属性绝不重复报 `E0612`；按 Q1(1) 闭包词法继承外层 `mask [Unsafe]`；`@unsafe_api` 禁值位置退化 `E0611`、禁 `trait`/`impl Trait` `E0112`、配对 `.jni`/`.jn` 继承与不一致 `E0114`）；
   - `FfiSafe` 自动标记（12 数值标量 + `isize`/`usize` + 多级 `raw`/`raw?` + `[N]U`，排除 `bool`/`char`/`enum`/`Phantom`，`verify/ffi/ffi_safe.ts` 独立检查入口对顶层 `[N]U` 报 `E0601`）；`@safe_send`/`@safe_sync` 仅豁免直接 `raw`/`raw?` 字段并递归检查其余字段；
   - `Phantom<T: NonView>` 全谓词穿透（`TrivialCopy`/`SharedValue`/`UniqueMove`/`TreeOnly`/`DomainBound`/`MayContainStrongGc`/`NeedsDrop`/`ArenaStorable`/`Send`/`Sync`/`DropEff`，登记 `Eq`/`Hash`/条件 `Clone`、不登记 `Default`/`Ord`，按 Q1(2)），0B 布局复用空结构体 ZST 路径；
   - `jrt`（`backend/js/gen.ts`）对 `as_ptr`/`as_mut_ptr`/`raw` 方法/`raw` `==`/`!=`/`import c` 返回 `raw` 显式 `Unrunnable("... 留待 FFI-2 实现")` 失败关闭，`C99` 保持显式 `C99UnsupportedError(DOMAIN_DEFERRED_TO_V0_3)` 失败关闭。
3. **形式化、语料迁移与测试（根本解决）**：
   - 更新 `formal/JennyCore/Predicates.lean` 并 `formal_check.ts sync` 生成 `formal/vectors/f1_predicates.json`，移除 `formal_diff.gaps.json` 全部 6 项 `mat.raw.*` 豁免；
   - 迁移 12 条有清单 `spec_corpus`（含 `E0204-P2` 两包化与 `E0204-N3` 改测 `[ffi].c.effects = ["IO"]`）、将 13 条无清单 `E0201`/`E0345` 转为目录包形态（`Tapestry.toml` `allow_effects = ["Unsafe"]`，保留 `mask [Unsafe]` 原样，按核对补充 #1）、迁移 6 处既有 TS 单测与 `c99_abi_lower_tests.ts` T04 夹具名；
   - 新增 37 条单分支独立文件 `spec_corpus` 用例与 `compiler/tests/ffi/run_tests.ts`（T1–T7 覆盖全规则、E0612 去重、`ffi_safe.ts`、`Phantom<T>` 协议与双后端 0B/`Vec`/`[4]`/`heap`/`FaultCode` 实跑、`jrt`+`C99` 失败关闭）。

### 7.2 提交列表

- `77aa8b86`：`[agy-code] docs(tasks): 补写 FFI-1 第 0 步设计卡、全仓触点扫描与 impact-predict`
- `9e5db8b4`：`[agy-code] feat(ffi): 落地 FFI-1 原生指针合并、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与关 D385`
- `e427814f`：`[agy-code] test(corpus): 补齐 E0204-N3 迁移至块级 mask [Unsafe] 避免叠报 E0611`
- `d5c5027f`：`[agy-code] docs(tasks): 同步 impact-predict 归档复核与 E0204-N3 诊断跨度变化`
- `4a4edd3e`：`[agy-code] fix(sema+tests): 修复内建 raw 返回型解析并补齐 E11/E29/E33/E34 回归锁`
- 收口文档提交（仅改任务日志、台账 `D385`、提案 `P-02`/`P-39`/`README` 状态与交接汇总）

### 7.3 验证记录（均为提交态 `4a4edd3e` 实测）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 主控自检全量门禁 | `node tools/orchestrator.ts verify` | **✅ 通过**（耗时 297.4s，已由主控入账）：`preflight` 全过（四大真值源 0 漂移、`impact_scan` 0 预测外变化、`patch_census` 合计 `S=98 F=41 T=5 R=214 W=161 K=32 G=13` 相对 `develop` 全列 `+0`、`formal_check --mode lean` X1～X5 全绿）、`regress` **`50 / 50`**、`regress --catalog` **一致** |
| E16 规范语料 | `cd compiler && node tools/spec_corpus.ts --strict` | 共 `3278` 条：`run 3256/3256`、`gap 18/18`、`known 4/4`、`131/131` 码全覆盖 |
| E34 能力缺口门禁 | `cd compiler && node tools/skip_gate.ts` | `3367` 单元、接受 `923`、`capability` 跳过 **`0`** 次 |
| E42 形式化差分 | `cd compiler && node tools/formal_diff.ts --no-formal-lags` | `predicate 143/143, matrix 245/245 (compiler_lags=10, formal_lags=0)` |
| FFI-1 专项双后端套件 | `cd compiler && node tests/ffi/run_tests.ts` | **`7 / 7`** 通过（含 `Phantom<T>` 0B/`Vec`/`[4]`/`heap` 与 `FaultCode.FfiBoundaryFault` `jrt` + `C99` 双端实跑，`auditLiveAllocs = 0`） |
| E48 / E49 / E50 | `verify` 内执行 | `E48` C 运行期 `13/13`（含 ASan+UBSan）；`E49` `16/16`；`E50` 双后端 `runtimeDiffPassed=76, failed=0` + GCC 档通过 |
| 新种子 Fuzz | `cd compiler && node tools/fuzz.ts --n 3000 --seed 836491000 --show 0` | 种子 **`836491000`**（登记于 `docs/orchestrator/batches/B-20261211-ffi-1/fuzz_seeds.json`）：语料种子 `2862`、变异体 `2054`、参考执行 `307902` 步、不可达变多 `0`、健全性缺陷 **`0（内存）/ 0（类型）`**、审计缺陷 **`0`** |

### 7.4 导出副本撤回变异自证（6 / 6 全杀，在 `/tmp/ffi1_mut_check` 导出副本执行后已清理）

| 编号 | 撤回目标 | 靶标命令 | 实测结果 |
| :--- | :--- | :--- | :--- |
| M1 | 撤回 `member_access.ts` 禁止 `raw` 字段自动脱壳（`D385`） | `spec_corpus.ts --filter E0339-N226 --filter E0339-N227` | `exit=1`：`E0339-N226` / `E0339-N228` 失败（缺 `E0339`；多 `E0348`） |
| M2 | 撤回 `verify/ffi/unsafe_boundary.ts` `@unsafe_api` 值位置拦截 | `spec_corpus.ts --filter E0611-N11` | `exit=1`：`E0611-N11` 失败（缺 `E0611`） |
| M3 | 撤回 `sema/predicates.ts` `@safe_send` 对非 `raw` 字段递归检查 | `spec_corpus.ts --filter E0515-N93 --filter E0515-N94` | `exit=1`：`E0515-N93` / `E0515-N94` 失败（缺 `E0515`） |
| M4 | 撤回 `sema/predicates.ts` `FfiSafe` 拒绝 `bool` | `spec_corpus.ts --filter E0515-N91` | `exit=1`：`E0515-N91` 失败（缺 `E0515`） |
| M5 | 撤回 `sema/predicates.ts` `Phantom<T>` `MayContainStrongGc` 穿透 | `spec_corpus.ts --filter E0213-N10 --filter E0213-N11` | `exit=1`：`E0213-N10` / `E0213-N11` 失败（缺 `E0213`） |
| M6 | 撤回 `backend/js/gen.ts` `jrt` 对 `as_ptr`/`as_mut_ptr` 显式失败关闭（核对补充 #7） | `tests/ffi/run_tests.ts` | `exit=1`：T7 断言失败（`Vec.as_ptr` 落入 `illtyped`“未定义的方法 vec.as_ptr”，非 `unrunnable`） |

### 7.5 没做 / 交接

- 按交接单 §2 边界，以下内容明确留待后续切片，本单未触碰：
  - `FFI-2`：`library/std/ffi/`（`c_*` 别名、6 原语 `E0613`、`CStr`/`CString`/`WCStr`/`WCString`、`with_wcstr`、`StrError.InvalidUtf16`）、`FfiLoan` 直接链借用追踪与 `jrt` `ForeignShadowArena` 预言机（解除本单 `raw` 在 `jrt` 的失败关闭）；
  - `FFI-3`：`@repr(C)` `union`/位域/`packed`/`align`/`extern struct`、`extern("C") fn` 与 `[ffi]` `.c.jni` 装载（启用 `E0601` 升格现行）；
  - `FFI-4`：C99 后端 `raw` 原生访存代码生成、`@export_c` `.h` 导出、`libjenny_rt` `FFI_BOUNDARY_FAULT` 运行期防火墙、同步 OS PAL（`BG7`）与 `C02 → R18` 升格；
  - `P39-1` / `P39-2`：`InlineBuf<T, const N>` 与 `into_iterate`；`D394`/`D395`。
- 当前状态：**自检通过，待独立验收**。

---

## 8. 返工轮完成记录（2026-12-11，处理验收发现 F1 / F2 / G1 与文档对齐）

### 8.1 做了什么（全部为根本解决，零临时补丁）

1. **F1（根本解决：`@unsafe_api` 经类型别名调用/作值绕过 `E0611`）**：
   - 在 `compiler/src/verify/ffi/unsafe_boundary.ts` 新增 `resolveTypeHostKey`，于 `typeHostOfExpr` 唯一入口对本地别名（`type Al = S`）、成员导入别名（`import sub.m.{S}; type Al = S` / `import sub.m.{ExportAl}`）、模块限定别名（`type Al2 = m.S` / `m.ExportAl`）、多跳别名链（`type Hop2 = ExportAl`）与泛型别名（`type BoxAl<T> = Box<T>`）统一展开到名义宿主键（带环保护）后再查 `@unsafe_api`；
   - 新增 6 条独立 `spec_corpus` 用例：`E0611-N13`（本地别名块外调）、`E0611-N14`（成员导入别名块外调）、`E0611-N15`（模块限定别名块外调）、`E0611-N16`（泛型别名块外调）、`E0611-N17`（别名关联函数作值 `Al.make`）、`E0611-P2`（四类别名在 `mask [Unsafe]` 块内调用正例），并在 `compiler/tests/ffi/run_tests.ts` T1 补多跳与跨模块导出别名测试。
2. **F2（根本解决：非可空 `raw` / `raw(mut)` 与 `null` 比较漏报 `E0345`）**：
   - 在 `compiler/src/verify/decl_check/literals.ts` `literalCompatCo` 的 `fam === "null"` 唯一入口增加 `if (want.ctor === "raw") return null;`，使非可空 `raw T` / `raw(mut) T` / `raw (T?)` 在 `==`/`!=`/对称 `null == p`/绑定/调用/`if`/`match`/`catch` 控制流壳中统一拒收 `null` 报 `E0345`，同时保持可空 `raw? T` / `raw(mut)? T`（外层为 `TypeNullable`）的 `== null` / `!= null` 窄化与控制流壳完全可用；
   - 新增 3 条 `spec_corpus` 用例：`E0345-N448`（`raw == null`）、`E0345-N449`（`raw(mut) != null`）、`E0345-P127`（`raw?`/`raw(mut)?` `== null`/`!= null` 窄化正例），并在 `compiler/tests/ffi/run_tests.ts` T1 补全控制流壳正交矩阵（SOP §5 G2 ④，含 `raw == null`、`null == raw`、`raw(mut) != null`、`raw (i32?) == null`、绑定、`if`/`match`/`catch` 8 格反例 + 可空控制流壳与窄化正例）。
3. **G1（语料补全：`raw → raw(mut)`、`raw? → raw(mut)?` 进 `spec_corpus`）**：
   - 新增 2 条独立 `spec_corpus` 反例：`E0345-N450`（`raw i32 → raw(mut) i32`）与 `E0345-N451`（`raw? i32 → raw(mut)? i32`），使撤回 `compat.ts` `isRawMut` 方向拦截时 `spec_corpus` 直接变红。
4. **文档对齐**：
   - 本日志「## 请验收线确认项」第 3、5 条末尾已补充「已由 Q1 取代，实际口径见 §7.1」；
   - 交接单文末已追加「## 完成情况汇总（返工）」。

### 8.2 返工提交

- `fcd594f6`：`[agy-code] fix(ffi): 返工修复别名绕过 @unsafe_api（F1）、非可空 raw 判空（F2）并补齐 E0345 语料（G1）`
- `c1f64499`：`[agy-code] docs(tasks): 收口 FFI-1 返工轮任务日志、Q1 取代注记与交接返工汇总`
- `89a4f150`：`[agy-code] test(std): 按用户决策 Q2=A 修复 D451 两处 std.mem 测试块写死计数断言`
- 本轮收口文档提交（仅更新台账 `D451`、任务日志与交接单返工汇总）

### 8.3 返工提交态实测验证（最新代码基准 `89a4f150`，`fcd594f6` 之上仅改 D451 两处测试断言）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 主控自检全量门禁 | `node tools/orchestrator.ts verify` | **✅ 通过**（提交 `89a4f150`，耗时 251.3s，已由主控入账）：`preflight` 全过（四大真值源 0 漂移、`impact_scan` 0 预测外变化、`patch_census` 合计 `S=98 F=41 T=5 R=214 W=161 K=32 G=13` 相对基准 `+0`、`formal_check --mode lean` X1–X5 全绿）、`regress` **`50 / 50`**、`regress --catalog` **一致** |
| D451 专项复验 | `cd compiler && npm run typecheck && node tests/runtime/exec_tests.ts && node tests/c99/p1b_codegen_tests.ts` | `tsc` 0 错；`exec_tests.ts` **`201 passed`**；`p1b_codegen_tests.ts` **`47 / 47`**（`sanitize=true`） |
| E16 规范语料 | `cd compiler && node tools/spec_corpus.ts --strict` | 共 `3289` 条（+11）：`run 3267/3267`、`gap 18/18`、`known 4/4`、`131/131` 码全覆盖 |
| 覆盖校验 | `cd compiler && node tools/regress.ts --catalog` | 出处 `314` 个 ID，清单 `314` 个 ID，一致 |
| FFI-1 综合套件 | `cd compiler && node tests/ffi/run_tests.ts` | **`7 / 7`** 通过（含 F2 控制流壳 8 格反例 + 可空壳正例 + F1 多跳/跨模块别名） |
| 25 组留出探针复现 | `bash docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/run_probes.sh compiler` | `H02`（5 处 `E0611`，含 `Al.make()`）、`H06`（`S.make()`/`Al.make()`/`Al.make` 作值 3 处 `E0611`）、`H06b`（`S.make()`/`Al.make()`/`Al2.make()` 3 处 `E0611`）、`H22b`（`raw == null` / `raw != null` / `raw(mut) == null` / `is null` / `is some` 全报 `E0345`）全部命中，其余探针保持全符合 |

### 8.4 返工导出副本撤回变异自证（3 / 3 全杀，`/tmp/ffi1_rw_mut` 测完已删）

| 编号 | 撤回目标 | 靶标命令 | 实测结果 |
| :--- | :--- | :--- | :--- |
| MR1 | 撤回 `unsafe_boundary.ts` `resolveTypeHostKey` 别名展开（F1） | `spec_corpus.ts --filter E0611-N13..N17` | `exit=1`：`E0611-N13`～`N17` 全部 5 条失败（均缺 `E0611`） |
| MR2 | 撤回 `literals.ts` 非可空 `raw` 拒收 `null`（F2） | `spec_corpus.ts --filter E0345-N448 --filter E0345-N449` | `exit=1`：`E0345-N448` / `E0345-N449` 全部 2 条失败（均缺 `E0345`） |
| MR3 | 撤回 `compat.ts` `isRawMut(want) && !isRawMut(act)` 拦截（G1 / MA3） | `spec_corpus.ts --filter E0345-N450 --filter E0345-N451` | `exit=1`：`E0345-N450` / `E0345-N451` 全部 2 条失败（均缺 `E0345`） |

- 返工状态：**自检通过，待独立验收**。
