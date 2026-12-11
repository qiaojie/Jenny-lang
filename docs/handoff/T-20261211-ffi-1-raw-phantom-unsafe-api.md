# T-20261211-ffi-1-raw-phantom-unsafe-api：`FFI-1` 合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`、`raw(mut)`、块级 `mask [Unsafe]` / `@unsafe_api`、`FfiSafe`、`Phantom<T>` 与关闭 `D385`

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **执行模式：** 自动编排，批次 `B-20261211-ffi-1`（单任务，无前置依赖）
- **所属波次：** [`v0.3` 标准库与前置语言底座协同实施总计划](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) Wave 1 首个起跑任务（细粒度子计划见 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2）
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261211-ffi-1-raw-phantom-unsafe-api`
- **工作位置：** 编排模式独立 worktree，不碰主工作区
- **必读：**
  - **已整案拍板提案（唯一裁定依据，不得重新讨论口径）**：
    - [`P-02 v3.2`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)（2026-12-06 全项拍板 `P02-Q1`～`Q15`、`R-1`～`R-5`、`R-2b = A`、`R-2c = (a)`，重点读 §3、§4.1、§4.4、§6.1、§8.1–§8.4、§10、§11、§12）
    - [`P-39 v1.2`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)（2026-12-06 全项拍板，本单承接 `P39-3` **`Phantom<T: NonView>`**，重点读 §3.3、§4 P6/N4、§5 Step 3、§8 `P39-Q6`/`Q7`）
  - **台账与规划**：[`docs/ledger/compiler.md`](../ledger/compiler.md)（本单关闭 **[`D385`](../ledger/compiler.md#d385)**）、[`docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2
  - **现行规范与四大单一真值源**：[`R02`](../design/specs/reference/02_type_system.md) §8、[`R03`](../design/specs/reference/03_traits_and_generics.md) §1/§4、[`R04`](../design/specs/reference/04_errors_and_effects.md) §5.2/§5.3、[`R06`](../design/specs/reference/06_memory_model_and_axioms.md) §3/§4/§6、[`R07`](../design/specs/reference/07_storage_classes.md) §10、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md) §2.5、[`R14`](../design/specs/reference/14_grammar_reference.md)–[`R17`](../design/specs/reference/17_builtins_registry.md)、[`library/builtin/`](../../library/builtin/scalars.jni)
  - **关键代码与形式化触点**：`compiler/src/frontend/rd_parser.ts`、`compiler/src/syntax/types/index.ts`、`compiler/src/sema/{builtin_sync,builtin_index,type_id}.ts`、`compiler/src/verify/{predicates,skip_audit,effect_inferencer}.ts`、`compiler/src/verify/decl_check/{bounds,context,member_access,post_inst,codes}.ts`、`compiler/src/backend/lower/layout.ts`、`compiler/tools/formal_diff.gaps.json`、`formal/`
  - **流程规范**：[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步须在 `docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md` 落盘设计卡，经 `claude-acceptance` 核对通过后再编码。设计卡须明确：
  1. **模块化边界**：参照 `verify/arena/` / `verify/gc/` 模式，新建 `compiler/src/verify/ffi/` 集中承载 `raw` 内层/方法/微矩阵规则、`FfiSafe` 归纳与独立签名检查、`@unsafe_api` / `@safe_send` / `@safe_sync` 及块级 `mask [Unsafe]` 校验，避免把 `decl_check` / `ownership` 写胖（同时确认零新增模块级可变全局状态，守 `E37`，不引入新运行期值循环）；
  2. **`ptr<T>` 退役与 `RawPtr`/`RawMutPtr` 合并全触点**：逐文件列出 `library/builtin/{scalars,domains,marker,slots,string,vec,arena}.jni` 全部 14 处 `ptr<T>` 替换方案（含 `HeapBox`/`GcRef`/`RawPtr`/`RawMutPtr` 改 `addr: usize` 消布局自递归、`Vec`/`SlotBuf`/`Slice`/`MutSlice`/`String`/`Arena*` 改 `raw`/`raw(mut)`），以及 `builtin_sync.ts`、`rd_parser.ts`、`type_id.ts`、`lower/layout.ts` 中 `pointer_primitive` / `declName === "ptr"` 的清理或迁移；
  3. **`raw` 门禁放开与两阶段运行边界**：从 `syntax/types/index.ts`、`DEFERRED_CTORS`、`skip_audit.ts`（`GATED_CTOR_OWNER`）移除 `raw` 后，如何保证所有放开静态形态 100% 定型（`capability` 跳过点为 0）、`Phantom<T>` 0B 全端（`jrt` + `C99` 64/32 位）可运行，同时保持 C99 对未落地 `raw` 运行态的显式失败关闭（留 `FFI-2`/`FFI-4`）；
  4. **四张微矩阵（§8.1–§8.4）、`D385` 封堵、属性/诊断码表与 `E42` 形式化同步清单**：含 `formal/` Lean 谓词与矩阵更新、`formal_diff.gaps.json` 6 条 `mat.raw.*` 清理计划、全部 FC 防线与 `impact-predict` 代码块。
- **落地的提案：** [`P-02 v3.2`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 第 1 片（`FFI-1`）+ [`P-39 v1.2`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) 第 3 组件（`P39-3` `Phantom<T>`）。*（本单不将 `P-02`/`P-39` 标为整案已验收，仅在提案状态行按需记“第 1 片已实施待验收”或不改整案状态。）*

---

## 1. 要做什么（已整案拍板口径，同批切换规范、真值源、编译器与 `formal/`）

### 1.1 四大单一真值源与现行规范同批切换（严格遵守 `spec_change_sop.md`）

1. **文法真值源（`R14` + `grammar-sync`）**：
   - 将 `R14 附录 A` `RefCtor` 中的 `"raw"` 扩展为 `"raw" , [ "(" , "mut" , ")" ]`；保留 `FnHeader` 中现有的通用 `MaskClause` 产生式（`P02-Q15 / R-2c = (a)`，仅在语义层禁 `Unsafe`）；
   - 更新 `rd_parser.ts` 支持 `raw(mut) T` / `raw(mut)? T` 解析（非法参数如 `raw(own)` / `raw(weak)` 报 `E0105`），移除 `syntax/types/index.ts` 中对 `raw` 的 `E0109` 门禁（保留 `shared` 门禁）；运行 `grammar-sync` 并确认 `grammar-check` 零漂移。
2. **诊断码真值源（`R15` + `diag-sync`）**：
   - 在 `R15 §1` 正式增设 **`E06xx` 码族**并登记 **`E0601`–`E0613`**（及运行期致命级故障 **`FFI_BOUNDARY_FAULT`**），同步将悬空预留码 `E0510_UNDECLARED_RT_INTRINSIC` 标为 `退役`（`P02-Q12`）；
   - 本单落地实现的码（`E0601`、`E0611`、`E0612`，以及 `mask [Unsafe]` 内 `.await` 若静态可触达的 `E0610` 视门禁核对）标“已实现”，留待 `FFI-2`～`FFI-4` 的码标“已分配（待 `FFI-2`～`4`）”；
   - 按 `P-02 v3.2` §10.3 同步更新 `R15` 中 **`E0304`** 与 **`E0305`** 的触发条件，加入 `raw` 内层允许任意 `NonView`（含另一引用构造器与加括号 `(U?)`）例外；同步扩展 **`W0304`** 覆盖未加括号的源码 `raw U?` / `raw(mut) U?`；
   - 运行 `diag-sync` 并确认 `diag-check` 零漂移。
3. **属性真值源（`R16` + `attr-sync`）**：
   - 在 `R16 §2` 按七列标准格式新增 5 个声明属性：
     - **`@unsafe_api`**（状态 `现行`、类别 `声明`、附着 `FnDecl`、参数：必填 1 个非空字符串字面量）；
     - **`@safe_send`**（状态 `现行`、类别 `声明`、附着 `StructDecl`、参数：必填 1 个非空字符串字面量）；
     - **`@safe_sync`**（状态 `现行`、类别 `声明`、附着 `StructDecl`、参数：必填 1 个非空字符串字面量）；
     - **`@export_c`**（状态 `vnext`、类别 `声明`、附着 `FnDecl`、参数：可选 1 个非空字符串字面量，保持 `E0109` 门禁留 `FFI-4`）；
     - **`@extern`**（状态 `vnext`、类别 `声明`、附着 `FnDecl`、参数：1 个字符串字面量 `"C"`，保持 `E0109` 门禁留 `FFI-3`）；
   - *(注：`@repr` 在 `FFI-1` 维持 `vnext` 与 `StructDecl` 附着位置，遵守 `R16 §3 #2` 不抢写尚无文法产生式的 `UnionDecl`，留 `FFI-3` 同批扩展。)*
   - 运行 `attr-sync` 并确认 `attr-check` 零漂移。
4. **内建蓝图真值源（`library/builtin/*.jni` + `builtin-sync` → `R17`）**：
   - **退役 `ptr<T>` 与 `pointer_primitive`**：从 `scalars.jni` 删除 `struct ptr<T>`，清理 `rd_parser.ts` / `builtin_sync.ts` / `type_id.ts` / `lower/layout.ts` 中的 `pointer_primitive` / `declName === "ptr"` 特判；
   - **登记 `RawPtr<T>` 与 `RawMutPtr<T>`**（在 `domains.jni` 登记为 `@builtin(ref_ctor, syntax = "raw T", ownership = "TrivialCopy", layout = "fields")` 与 `syntax = "raw(mut) T"`，字段 `addr: usize`，无内层 trait 约束以兼容 `raw void` / 后续 `extern struct`），挂载 `P-02 v3.2` §3.3 封闭实例方法集：
     - 纯值/非 `Unsafe` 方法：`addr(self) -> usize`、`cast<U>(self) -> raw U` / `raw(mut) U`、`as_const(self) -> raw T`（仅 `RawMutPtr`）；
     - `Unsafe` 受控方法（须词法 `mask [Unsafe]` 块，块外报 `E0611`）：`offset(self, count: isize)`、`byte_offset(self, bytes: isize)`、`read(self) -> T`（`T: TrivialCopy` 且定长）、`write(self, val: T) -> void`（仅 `RawMutPtr`，`T: TrivialCopy` 且定长）；
     - 按地址恒等提供 `Eq` 与 `Hash`（禁 `Ord`），`raw? T` / `raw(mut)? T` 满足 `Default`（取 `null`）；
   - **替换 `library/builtin/*.jni` 全部 14 处 `ptr<T>`**：`HeapBox`/`GcRef`/`RawPtr`/`RawMutPtr` 用 `addr: usize` 消布局自递归；`Slice`/`MutSlice`/`Vec`/`SlotBuf`/`String`/`str`/`literal`/`Arena*`/`DynObject` 改写为 `raw T` / `raw(mut) T` / `raw u8`；
   - **补齐内建序列与文本的 `.as_ptr` / `.as_mut_ptr` 取址方法声明**（`P-02 v3.2` §4.1 第 3 条，内建 `Unsafe` 门控、块外调用报 `E0611`）：
     - `.as_ptr(self) -> raw T`（`[]T`、`mut []T`、`Vec<T>`、`[N]T`；`String`/`str`/`literal` 返回 `raw u8`）；
     - `.as_mut_ptr(...) -> raw(mut) T`（**仅限 `mut []T` 的 `self`，以及 `Vec<T>` / `[N]T` 的 `mut self`**；严禁给恒只读 `[]T`、`String`/`str`/`literal` 暴露 `.as_mut_ptr`！）；
   - **在 `library/builtin/marker.jni` 新增 `FfiSafe` 与 `Phantom<T: NonView>`**：
     - `pub trait FfiSafe: TrivialCopy {}`（自动派生标记特征，禁手写 `impl` `E0513`，禁作 `dyn` `E0343`）；
     - `pub struct Phantom<T: NonView> {}`（`0B`、`align = 1`、全谓词穿透、`P39-3`）；
   - 运行 `builtin-sync` 并确认 `builtin-check` 零漂移。
5. **现行参考规范正文同步（保持 `R01`–`R17` 零债）**：
   - 按 `P-02 v3.2` §10.3 与 `P-39 v1.2` §5 同步更新 `R02 §8.1/§8.2`（`raw` 组合行、`W0304`、`Phantom<T>`）、`R03 §1/§4`（`FfiSafe`、`Phantom<T>` 谓词）、`R04 §5.2/§5.3`（逐句按 `P-02` §10.3 改写块级 `mask [Unsafe]` 与 `@unsafe_api`、`E0611`/`E0612`、外源句柄允许传出块外）、`R06 §3/§4/§6`（`raw` 特征、`@safe_send`/`@safe_sync`、`Phantom<T>`）、`R07 §10`、`R08 §2.5`（`raw` 禁自动脱壳）；确保 `spec_audit.ts` `R01`–`R17` `D1/D2/D3/D3f/D5 = 0`。

### 1.2 静态检查器核心规则（`verify/ffi/` + `predicates` + `decl_check` + `post_inst` + `effect_inferencer`）

1. **彻底封堵 `D385`（`FFI-P6`）与微矩阵 1（§3.3、§8.1）**：
   - `raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T` **严禁自动脱壳**：对裸指针访问内层字段或内层方法（如 `p.x`、`p.foo()`）一律静态报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，成员解析只认 `RawPtr`/`RawMutPtr` 封闭内建方法集；
   - 维持前缀 `*p` / `*p = v` 报 **`E0345`**（附 `.read()` / `.write(v)` 提示）；维持 `new raw` 报 **`E0307`**、`drop p` 报 **`E0221`**、`raw` 作固有 `impl` 报 `E0105` / trait `impl` 报 **`E0516`** / 擦除 `dyn` 报 **`E0512`**（`raw?` 报 `E0302`/`E0512`）。
2. **`raw` 内层良构（`R-1 = A`）与协变/可空/窄化（§3.2、微矩阵 2 & 3）**：
   - 取消 `bounds.ts:507` 对 `raw` 的直接 `return` 跳过；
   - **内层良构单一规则**：允许任意满足 **`NonView`** 的类型（含标量、`struct`/`enum`、`Vec`/`String`、`(U?)`、其他引用构造器及多级 `raw`）及 **`void`**（后续 `FFI-3` 扩 `extern struct`）；内层为视图（`IsView(T)`）报 **`E0203`**（无约束泛型别名展开报 `E0305`），内层为 `dyn Trait` / 栈 `fn` 报 **`E0304`**（泛型别名展开报 `E0305`）；泛型形参作 `raw T` 内层缺 `NonView` 报 **`E0515`**；
   - **裸写 `raw U?` 告警**：源码中内层未加括号直接写 `raw U?` / `raw(mut) U?` / `raw? U?` 发射 **`W0304_AMBIGUOUS_NULLABLE_ELEMENT`**（加括号 `raw (U?)`、别名展开及泛型代入均不告警）；
   - **协变与可空提升格**：`raw(mut) T ⪯ raw T`、`raw(mut) T ⪯ raw(mut)? T`、`raw T ⪯ raw? T`、`raw(mut)? T ⪯ raw? T`；反向一律报 `E0345`；`raw(mut) T` 与 `raw T` 在 `typeSame` 中按 `params` 严格区分；
   - **可空窄化**：`raw T` / `raw(mut) T` 非可空（写 `== null` / `is null` / `is some` / `p?` 报 `E0345`）；`raw? T` / `raw(mut)? T` 支持 `if p != null`、`guard p != null else`、`if p is some(q)`、`match`、`p?`、`p ?? q` 精确窄化。
3. **基础特征与 `FfiSafe` 谓词（§3.2 #4、§6.1、`predicates.ts`）**：
   - 修正 `predicates.ts:624`：`raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T` 恒满足 **`ArenaStorable = true`**、`TrivialCopy = true`、`NeedsDrop = false`、`IsView = false`、`MayContainStrongGc = false`、`TreeOnly = false`、`DomainBound = false`、`Send = false`、`Sync = false`、`Boxable = false`（`IsRefCtor` / `IsNullable`）；
   - 实现 **`FfiSafe(T)`** 无位置依赖纯类型谓词（`R-4 = A`）：12 数值标量 + `isize`/`usize` ✅（**明确排除 `bool`、`char` 与全部 `enum`**）、`raw`/`raw(mut)`/`raw?`/`raw(mut)?`（当且仅当内层 `FfiSafe(U) ∨ U == void`）✅、定长数组 `[N]U` ⇔ `FfiSafe(U)` ✅、`Phantom<T>` ❌、所有其他非 C 类型 ❌；同步接入 `<T: FfiSafe>` 约束解析（不满足报 `E0515`；并在已有或预留的 FFI 边界/泛型校验处为独立签名禁按值传 `[N]U` 报 `E0601` 建好统一判定入口）。
4. **块级词法 `mask [Unsafe]`、`@unsafe_api` 三条防漏边界与 `@safe_send`/`@safe_sync`（§4.1、§4.4）**：
   - **块级 `mask [Unsafe]` 强制（`R-2 = A`、`R-2c = (a)`）**：
     - 凡在词法 `mask [Unsafe] { ... }` 块之外执行本单已放开的不安全操作（`raw` 的 `read`/`write`/`offset`/`byte_offset`、内建 `.as_ptr`/`.as_mut_ptr`、调用 `import c` 别名函数、直接调用 `@unsafe_api` 函数/方法），**无论包是否授予 `"Unsafe"`，一律报 `E0611_UNMASKED_UNSAFE_OP`**；
     - 在函数头 `MaskClause` 中书写 `Unsafe` 报 **`E0611`**（保留函数头其他效果如 `Lock` 的语法）；
     - 书写 `mask [Unsafe] { ... }` 块的所在包 `[package] allow_effects` 须包含 `"Unsafe"`，否则报 **`E0204`**；块出口消解 `Unsafe` 不向上传染；
   - **`@unsafe_api("...")` 声明契约与防漏边界（`R-2b = A`）**：
     - 缺参或空串报 `E0112`；附着于 `trait` 方法或 `impl Trait for T` 方法报 **`E0112`**；配对 `.jni`/`.jn` 一致性走 `E0114`（`.jn` 可省略沿用）；
     - 所在包无 `"Unsafe"` 授权声明 `@unsafe_api` 报 **`E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`**；
     - **防退化洗白**：将 `@unsafe_api` 函数/方法置于值位置或转为 `fn(...)` / `heap fn` / `gc fn` 报 **`E0611`**；
     - 函数体内部若执行底层 `Unsafe` 操作，仍须显式包裹块级 `mask [Unsafe] { ... }`（不能因函数本身标了 `@unsafe_api` 而免写 `mask`）；
   - **`@safe_send("...")` / `@safe_sync("...")`（§4.4）**：
     - 仅限名义 `struct`（缺参或空串报 `E0112`，配对一致性走 `E0114`）；所在包无 `"Unsafe"` 授权报 **`E0612`**；
     - 在 `predicates.ts` 的 `Send` / `Sync` 归纳中：**仅豁免该 `struct` 直接持有的 `raw` 字段（含 `raw(mut)`/`raw?`/`raw(mut)?`）的默认否定，其余全部非 `raw` 字段（含 `Phantom<T>` 与泛型字段 `T`）仍照常递归检查 `Send` / `Sync`**！
5. **`Phantom<T: NonView>` 全栈实现（`P39-3`，含 `check` + `jrt` + `C99` 0B 运行态）**：
   - `marker.jni` 声明 `pub struct Phantom<T: NonView> {}`；支持 `Phantom<T> {}` 与有期望类型时的 `Phantom {}` 构造；传入视图报 `E0515`；
   - 物理布局：`evalLayout` 与 `lower/layout.ts` 固定 `sizeof<Phantom<T>>() == 0`、`alignof<Phantom<T>>() == 1`；`FfiSafe(Phantom<T>) = false`；
   - **全谓词透明穿透**（`predicates.ts` + `effect_inferencer.ts` + `post_inst.ts`）：所有权四分（`TrivialCopy`/`SharedValue`/`UniqueMove`）、`Send`/`Sync`、`DomainBound`、`TreeOnly`、`MayContainStrongGc`、`ArenaStorable` 与 `DropEff(T)`（集合并集幂等）全部按字段 `T` 透明归纳；确保声明 `_m: Phantom<T>` 与 `drop` 的泛型容器（如 `RawVec<T: NonView>`）在实例化为 `RawVec<gc Node>` 或 `RawVec<GcWrap>` 时经 `post_inst` 准确触发 **`E0213_DROP_HOOK_ON_GC_TYPE`**，持有带 `FileSystem` 析构效果的 `T` 时准确触发 **`E0204`**；
   - **运行态 0B 闭环（`jrt` + `C99` 64/32 位）**：`Phantom<T>` 自身运行期为空操作（零析构、零内存分配），在 `jrt` 与 C99（含 `sizeof`/`alignof` 断言、嵌套于 `struct`/泛型容器）两端均可正常编译运行！

### 1.3 形式化预言机同步（`formal/` + `E42`）

- 同步更新 `formal/` 中 Lean 谓词与引用构造器组合矩阵（新增 `raw(mut)`、`FfiSafe`、`Phantom<T>` 谓词规则，将 `raw` 内层更新为 `NonView`、修正 `ArenaStorable(raw) = true`），按 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) 运行 `node tools/formal_check.ts sync`（或若本机缺 Lean 工具链，明确按规范处理并报告）；
- 从 `compiler/tools/formal_diff.gaps.json` 清除全部 **6 条 `mat.raw.*` `compiler_lags`**（`mat.raw.str`/`dyn`/`fn`/`opt.i64`/`vec`/`string`），确保 `E42` 零滞后全绿；
- 从 `skip_audit.ts` `GATED_CTOR_OWNER` 与 `decl_check/context.ts` `DEFERRED_CTORS` 移除 `raw`，确保 `E34` `capability` 跳过点为 **0**。

---

## 2. 不做什么（明确边界，严禁越界）

- **不新建 `library/std/ffi/` 模块**（`c_*` 别名、6 原语 `E0613`、`CStr`/`CString`/`WCStr`/`WCString`、`with_wcstr`、`StrError.InvalidUtf16` 留给 **`FFI-2`**）；
- **不实现 `FfiLoan` 直接链借用追踪、`FlowImpl.ffiLoanRet`、`Temp_ffi` 与 `jrt` `ForeignShadowArena` 预言机**（留给 **`FFI-2`**）；
- **不实现 `InlineBuf<T, const N>`**（留给 **`P39-1`**）或 `into_iterate`（留给 **`P39-2`**）；
- **不实现 `@repr(C)` `union`/位域/`packed`/`align`/`extern struct`、`extern("C") fn` 与 `Tapestry.toml` `[ffi]` `.c.jni` 装载**（留给 **`FFI-3`**）；
- **不实现 C99 后端的 `raw` 原生访存代码生成、`@export_c` `.h` 导出、`libjenny_rt` `FFI_BOUNDARY_FAULT` 防火墙、OS PAL（`BG7`）与 `C02 → R18` 升格**（留给 **`FFI-4`**；C99 后端遇到 `raw` 运行态保持现有显式 `C99UnsupportedError` 失败关闭即可）；
- **不顺手修改 `D394`/`D395`**（留给 `P39-1`），不触碰 `library/std/` 现有业务代码。

---

## 3. 完成标准

1. **第 0 步设计卡**：落盘于 `docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md`，写全 §0 要求的四项设计与 `impact-predict`，通过 `STEP0_REVIEW`；
2. **四大真值源 + 规范零债 + 形式化**：
   - `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全部零漂移；
   - `spec_audit.ts` `R01`–`R17` `D1/D2/D3/D3f/D5 = 0`；
   - `E42`（`formal_check`）全绿且 `formal_diff.gaps.json` 的 6 条 `mat.raw.*` 已清除；
3. **关闭 `D385` 与全套正反例语料**：
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 中将 **`D385`** 标为“已实施修复，待独立验收”；
   - 补齐 `E16` `spec_corpus` 与 `E27`–`E32` 矩阵语料，覆盖：① `FFI-P1`～`FFI-P6` 全部基线探针（含 `p.x` 报 `E0339` 关闭 `D385`）；② 四张微矩阵（§8.1–§8.4）逐格正反例（`raw(mut)` 协变/逆变、`raw (U?)` vs 裸 `raw U?` `W0304`、`raw str` `E0203`、`raw dyn`/`raw fn` `E0304`、`raw?` 窄化、`raw` 禁 `*p`/`impl`/`dyn`/`new`/`drop`）；③ 块级 `mask [Unsafe]` + 函数头 `mask [Unsafe]` `E0611` + 无 `"Unsafe"` 包报 `E0204`/`E0612` + `@unsafe_api` 三条边界（禁值位置 `E0611`、禁 `trait` `E0112`、体内仍须 `mask`）+ `@safe_send`/`@safe_sync` 泛型递归检查；④ `FfiSafe`（排除 `bool`/`char`/`enum`/`Phantom`，接受 `[N]U` 与多级 `raw`）；⑤ **`Phantom<T>` 全栈运行正反例**（`sizeof == 0`/`alignof == 1`、`Phantom<GcWrap>` 触发 `E0213`、`Phantom<FileCloser>` 触发 `E0204`、`Phantom<borrow T>` 触发 `E0335`、`Phantom<str>` 触发 `E0515`，在 `jrt` + `C99` 双端运行通过）；
   - *(注：凡涉及 `raw` 运行期执行而尚未接入 `ForeignShadowArena` 的正例语料标 `exec: skip`，注明“运行期断言随 `FFI-2`/`FFI-4`”，与 `S2.4-1` 先例一致；`Phantom<T>` 全部运行正例必须真实 `run` 通过！)*
4. **全量门禁**：`node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 全绿，`impact_scan` **0 预测外变化**，`E34` `capability` 跳过点 **0**；
5. **新种子 `fuzz`**：从 `docs/orchestrator/batches/B-20261211-ffi-1/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. **撤回变异自证（导出副本，至少 5 刀）**：① 撤回 `member_access` 拦截 `raw` 自动脱壳 → `D385`/`FFI-P6` 回归锁立刻变红；② 撤回 `@unsafe_api` 禁值位置退化检查 → `E0611` 反例变红；③ 撤回 `@safe_send` 对非 `raw` 字段的递归检查 → 含 `Phantom<RcLike>` 的 `@safe_send` 反例变红；④ 将 `bool` 放回 `FfiSafe` → `E0515`/`E0601` 反例变红；⑤ 撤回 `Phantom<T>` `MayContainStrongGc` 穿透 → `RawVec<GcWrap>` `E0213` 反例变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 人工决策记录（Q1：FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭）

- **选择：** A（全按推荐裁定：(1) 闭包体按词法算在块内，继承外层 mask [Unsafe]，与效果推导和 P-02 字面一致，闭包捕获借出指针的问题由 FFI-2 的 E0202 兜底；(2) Phantom 只登记规范推得出的协议：Eq/Hash 按空结构体自动合成，Clone 以 T: Clone 为条件（同 SlotPut<T>），不登记 Default；(3) E0601 在 R15 标“已分配（待 FFI-3/FFI-4）”，ffi_safe.ts 入口用单元测试覆盖，FfiSafe 约束仍按 E0515 现行实现，偏离交接单的这一点写进告知。连同 step0_notes 一起直接进入编码。）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-11 02:35:06 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md`

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施者 / 日期**：`agy-code`，2026-12-11
- **主要提交**：
  - `77aa8b86`：第 0 步设计卡、全仓触点扫描与 `impact-predict`
  - `9e5db8b4`：FFI-1 全栈落地（规范卷 `R02`～`R08`/`R14`～`R17` 与四大真值源同步、`raw(mut)` 语法与 `core/raw_type.ts`、`verify/ffi/{raw_typing,unsafe_boundary,ffi_safe}.ts`、封堵 `D385`、`FfiSafe`/`@safe_send`/`@safe_sync`/`Phantom<T>` 0B 空结构体路径复用、`FaultCode.FfiBoundaryFault` 18 项端到端映射、`jrt`/`C99` 对 `raw` 显式失败关闭、Lean 形式化模型 `formal/JennyCore/Predicates.lean` 与 `f1_predicates.json` 零滞后同步、语料迁移与 37 条新语料、`tests/ffi/run_tests.ts` 双后端探针及批次 fuzz 种子 `836491000`）
  - `e427814f`：补齐 `E0204-N3` 跨模块迁移（`sub/io.jn` 包入 `mask [Unsafe]` 并切 `[ffi].c.effects = ["IO"]`，避免叠报 `E0611`）
  - `d5c5027f`：同步任务日志 `impact-predict`（含核对补充 #9 归档目录复核与 `E0204-N3/case.jn` 跨度变化）
  - `4a4edd3e`：根本修复 `sema/builtins.ts` `parseCoreTypeStr` 与 `decl_check/type_utils.ts` `coreToTypeExpr` 解析内建 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 返回型（消除 E34 唯一 `compat/ref` capability 跳过）并补齐 E11/E29/E33 回归锁
  - 后续收口文档提交（仅改任务日志、台账 `D385`、提案 `P-02`/`P-39`/`README` 状态与本交接汇总，不触代码）
- **提交态实测汇总（基准 `4a4edd3e`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 297.4s，已由主控入账）：`preflight` 全过（四大真值源 0 漂移、`impact_scan` 0 预测外变化、`patch_census` 合计 `S=98 F=41 T=5 R=214 W=161 K=32 G=13` 相对 `develop` 全列 `+0`、`formal_check --mode lean` X1～X5 全绿）、`regress` **`50 / 50`**、`regress --catalog` **一致**；
  - 关键子项实测：`E16` 规范语料 `3278` 条（`run 3256/3256`、`131/131` 覆盖）、`E26` 内建 `58 类 / 3 错误 / 50 常量 / 668 方法` 0 漂移、`E34` `capability = 0`、`E42` 形式化预言机 `predicate 143/143, matrix 245/245 (compiler_lags=10, formal_lags=0)`（已移除全部 6 条 `mat.raw.*` 豁免）、`E48` C 运行期 `13/13`（含 ASan+UBSan）、`E49` `16/16`、`E50` 双后端 `runtimeDiffPassed=76, failed=0`、`tests/ffi/run_tests.ts` `7/7`（含 `Phantom<T>` 0B 布局 / `Vec`/`[4]`/`heap` 与 `FaultCode.FfiBoundaryFault` 双后端实跑）；
  - 新种子 Fuzz（批次表 `docs/orchestrator/batches/B-20261211-ffi-1/fuzz_seeds.json` 取号 **`836491000`**）：`fuzz.ts --n 3000 --seed 836491000 --show 0` → 变异体 `2054`（`307902` 步）、不可达变多 `0`、健全性缺陷 **`0 / 0`**、审计缺陷 **`0`**；
  - 导出副本 6 刀撤回变异（M1 `D385` 自动脱壳、M2 `@unsafe_api` 值位置、M3 `@safe_send` 递归、M4 `FfiSafe` 拒 `bool`、M5 `Phantom` `MayContainStrongGc` 穿透、M6 `jrt` `raw` 失败关闭）：**6 / 6 均立红命中**；
  - 台账与提案：`docs/ledger/compiler.md` `D385` 已标“已实施修复，待独立验收”；`P-02`、`P-39` 与 `proposal/README.md` 已同步本单实施完成状态。
- **需留意与交接**：详见任务日志 `docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md` 的 `## 需留意事项（告知）` 与 `## 没做 / 交接`（含用户决策 Q1(3) `E0601` 标 `已分配` 偏离交接单 §1.1 #2、`P-02 §8.4` 表格 `CP<str>` `E0203` 笔误记录，以及留给 `FFI-2`～`FFI-4`、`P39-1`、`P39-2` 的边界项）。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-11；验收对象 `7c138054`（已合入基准 `develop` `c3fb906e`，唯一冲突 `docs/design/specs/proposal/README.md` 的处理见报告 §1）
- **报告**：[`docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md`](../tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md)；留出探针 `docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/`
- **退回理由**：五维探针 25 组里 21 组符合，`D385` 已正确封堵；但发现 2 处本单范围内的漏网：
  1. **F1（健全性）**：经类型别名调用 `@unsafe_api` 关联函数（`type Al = S; Al.make()`，本地 / 成员导入 / 模块限定别名均是）放在 `mask [Unsafe]` 块外零诊断，绕过 `E0611`；根因是 `verify/ffi/unsafe_boundary.ts` `typeHostOfExpr` 没有先展开别名；
  2. **F2**：非可空 `raw T` / `raw(mut) T` 写 `== null` / `!= null` 零诊断，P-02 §8.3 与本交接单 §1.2 #2 要求 `E0345`；
  3. **G1（语料缺口）**：`raw → raw(mut)`、`raw? → raw(mut)?` 反例只有 `tests/ffi/run_tests.ts` T1 单测锁住，`spec_corpus` 缺格。
- **返工清单**：见报告 §6.1（F1 修别名展开并补 3 条以上 `E0611` 语料；F2 补 `E0345` 判定与正反例；G1 补两条 `E0345` 语料；任务日志「请验收线确认项」第 3、5 条注明已被 Q1 取代）。
- **硬红线说明**：`regress --full` 48 / 50（`E20`、`E49`）由基准 `develop` `f062e498` 增加 `std.mem` 测试块引起，merge-base 基线 1:1 复现，与本单无关，已登记 **`D451`**；需 `develop` 侧先修，否则复核时仍会撞同一硬红线。另登记基线既有 **`D452`**（经句柄 / `raw(mut)` 给字段赋值报 `E0348` 而非 `E0339`）。
- **台账与提案**：本轮退回，不追加 `D385` 的「已验收」，不改 `P-02` / `P-39` 状态行与 `todo.md`。
- **返工方须在文末追加 `## 完成情况汇总（返工）`。**

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施者 / 日期**：`agy-code`，2026-12-11
- **返工提交**：
  - `fcd594f6`：根本修复 F1（`verify/ffi/unsafe_boundary.ts` `typeHostOfExpr` 增加 `resolveTypeHostKey` 展开本地/成员导入/模块限定/多跳/泛型类型别名后再查 `@unsafe_api`）、F2（`verify/decl_check/literals.ts` `literalCompatCo` 将非可空 `raw` / `raw(mut)` 排除出 `null` 兼容集），补齐 11 条单分支独立 `spec_corpus` 用例（`E0611-N13`～`N17`、`E0611-P2`、`E0345-N448`～`N451`、`E0345-P127`）与 `tests/ffi/run_tests.ts` F2 控制流壳正交矩阵及 F1 多跳/跨模块别名单测；
  - 返工收口文档提交（仅改任务日志「请验收线确认项」第 3/5 条补充「已由 Q1 取代」、追加第 8 节返工记录及本交接返工汇总）。
- **返工提交态实测汇总（基准 `fcd594f6`）**：
  - `node tools/orchestrator.ts verify`：`preflight` 全过（四大真值源 0 漂移、`impact_scan` 0 预测外变化、`patch_census` 合计 `98/41/5/214/161/32/13` 相对基准 `+0`、`formal_check --mode lean` X1–X5 全绿）；`regress` **48 / 50**（仅 `E20` / `E49` 失败，属验收合并基准 `develop` `c3fb906e`/`f062e498` 带入的既有 `D451`，本单按铁律 9 不跨单修改；本单范围内全部 48 项门禁全绿，含 `E16` `3289` 条 `run 3267/3267`、`E34` `capability = 0`、`E42` `143/143 & 245/245 (formal_lags=0)`、`E48` `13/13`、`E50` `76/0`）；
  - `regress --catalog`：`314 / 314` 一致；`tests/ffi/run_tests.ts`：`7 / 7` 通过；
  - 25 组留出探针复现（`run_probes.sh`）：`H02`、`H06`、`H06b` 经全部别名形态调用/作值引用 `@unsafe_api` 均报 `E0611`，`H22b` 非可空 `raw` / `raw(mut)` 写 `== null` / `!= null` 均报 `E0345`，其余探针保持全符合；
  - 导出副本 3 刀返工撤回变异（MR1 别名展开、MR2 非可空 `raw` 拒 `null`、MR3 `raw → raw(mut)` 方向拦截）：**3 / 3 全杀**（`E0611-N13`～`N17`、`E0345-N448`～`N449`、`E0345-N450`～`N451` 全部变红）。
- **需留意**：`D451`（`develop` `f062e498` 致 `E20`/`E49` 写死计数过期）仍待 `develop` 侧独立修复，与本单 FFI-1 改动无关；本单范围内所有返工项已全部闭环，等待独立复核验收。

---

## 人工决策记录（Q2：FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷）

- **选择：** A（（推荐）授权本单顺带修复 D451（更新 exec_tests.ts 与 p1b_codegen_tests.ts 两处测试块计数并同步台账 D451），跑绿 50/50 后进复核验收）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-11 13:07:03 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md`

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施者 / 日期**：`agy-code`，2026-12-11
- **返工提交**：
  - `fcd594f6`：根本修复 F1（`verify/ffi/unsafe_boundary.ts` 别名展开封堵 `@unsafe_api` 绕过）、F2（`verify/decl_check/literals.ts` 非可空 `raw`/`raw(mut)` 拒 `null` 报 `E0345`），补齐 11 条独立 `spec_corpus` 用例（`E0611-N13`～`N17`、`E0611-P2`、`E0345-N448`～`N451`、`E0345-P127`）与 `tests/ffi/run_tests.ts` 控制流壳正交矩阵及多跳/跨模块别名单测；
  - `c1f64499`：同步任务日志 Q1 取代注记与首轮返工记录；
  - `89a4f150`：按用户决策 `Q2 = A` 顺带修复基线既有 `D451`（`exec_tests.ts` 与 `p1b_codegen_tests.ts` 两处写死 `std.mem` 测试块计数断言改为结构化抗漂移断言）；
  - 本轮收口文档提交（更新台账 `D451` 为“已实施修复，待独立验收”、更新任务日志与本交接返工汇总）。
- **提交态实测汇总（基准 `89a4f150`）**：
  - `node tools/orchestrator.ts verify`：**✅ 通过**（耗时 251.3s，已由主控入账）：`preflight` 全过（四大真值源 0 漂移、`impact_scan` 0 预测外变化、`patch_census` 合计 `S=98 F=41 T=5 R=214 W=161 K=32 G=13` 相对基准 `+0`、`formal_check --mode lean` X1–X5 全绿）、`regress` **`50 / 50`**、`regress --catalog` **一致**；
  - 专项实测：`exec_tests.ts` `201 passed`、`p1b_codegen_tests.ts` `47/47`、`E16` `3289` 条 `run 3267/3267`、`tests/ffi/run_tests.ts` `7/7`、25 组验收留出探针（`H02`/`H06`/`H06b`/`H22b` 等）全部命中、3 刀返工撤回变异（MR1–MR3）`3/3` 全杀；
  - 台账：`docs/ledger/compiler.md` 中 `D385` 与 `D451` 均已标为“已实施修复，待独立验收”。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-11；验收对象 `717e6476`（已合入基准 `develop` `3059f917`，冲突处理见报告 §1）
- **报告**：[`docs/tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md`](../tests/2026-12-11_ffi_1_raw_phantom_unsafe_api_acceptance_rework.md)；探针目录沿用 `docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/`（复核新增 `R01`～`R05`）
- **复核要点**：首轮 F1（类型别名绕过 `@unsafe_api`）、F2（非可空 `raw` 判空漏报）、G1（`raw → raw(mut)` 缺语料）与文档对齐全部按根本修法落实；撤回变异 3 刀精准变红；首轮 25 组探针回归无误伤，复核新增 5 组全部符合；`regress --full` 50 / 50，新种子 fuzz `836491003` / `836491004` 均 0 / 0。
- **台账与提案收尾**：`D385`、`D451` 已验收（根本）；新增基线既有 `D454`（经“指向已实例化泛型的非泛型别名”调用泛型关联函数报 `E0345`）；`D452` 仍开放；`P-02`、`P-39` 状态行追加「本单部分已验收」；`todo.md` 没有本单专属待办行，不改。
