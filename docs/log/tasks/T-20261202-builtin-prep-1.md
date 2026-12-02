# T-20261202-builtin-prep-1 任务日志（`Builtin-Prep-1`）

- **任务 ID**：`T-20261202-builtin-prep-1`（串行批次 `B-20261202-builtin-prep` 第 1 单）
- **基准 `HEAD`**：`ea35c110`（分支 `orch/T-20261202-builtin-prep-1`，对照 `develop`）
- **当前状态**：第 0 步设计卡已完成，含 1 项 `## 待用户裁定项`（触发 `NEED_HUMAN`，待用户拍板后继续）
- **交接单**：[`docs/handoff/T-20261202-builtin-prep-1.md`](../../handoff/T-20261202-builtin-prep-1.md)
- **落实提案**：[`P-37 v2`](../../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md) 第 1/3 步（§3.4、§3.5、§3.6 后半、§6 第 1 片及附录 D：`P37-Q4`、`P37-Q5 = a`、`P37-Q6`、`P37-Q7 = A`、`P37-Q9`）
- **关联台账**：关闭 [`BG4`](../../ledger/builtin_gaps.md#bg4)、[`BG5`](../../ledger/builtin_gaps.md#bg5)；推进 [`BG6`](../../ledger/builtin_gaps.md#bg6) 后半（`Vec.extend_from_slice`）与 [`D338`](../../ledger/compiler.md#d338) 前半（内建泛型约束通用检查；后半可变下标留 `Builtin-Prep-3` 收口关闭）

---

## 0. 第 0 步设计卡

### 0.1 实时 `HEAD` 触点扫描与流水线逐阶段核对

对照 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段流水线逐段核查（基准 `ea35c110`），确认**零新增平行状态表、零新增模块级可变状态（`E37` 零新增）、零按裸名索引的第二张表**：

| 流水线阶段 | 涉及触点（`文件:行号`） | 现状实测核对结论 | 本单是否修改 |
| :--- | :--- | :--- | :---: |
| **0. 第四真值源与规范卷** | `library/builtin/scalars.jni` (`:89-336`, `:455-963`)<br>`library/builtin/vec.jni` (`:13-35`, `:46-100`)<br>`docs/design/specs/core/01_types.md` (`:55-68` §1.3)<br>`docs/design/specs/surface/03_stdlib_surface.md` (`:48-56` §2)<br>`docs/design/specs/next/10_builtins_registry.md`（生成物）<br>`docs/design/specs/tests/regression_catalog.md` | 1. `scalars.jni` 现有 8 定宽整数尚无 `count_ones`..`trailing_ones`、`rotate_left/right` 与有符号安全 `abs`；`f32`/`f64` 仅有 `is_nan`/`is_infinite`/`is_finite`/`total_cmp`/`to_bits`/`from_bits`/字节序，无数学原语；<br>2. `vec.jni` 尚无 `impl<T: NonView + Clone> Vec<T> { extend_from_slice }`；<br>3. **`scalars.jni:1079` 已明文声明 `impl<T: Clone> Clone for HeapBox<T>`**，且 `:681` 有 `impl Clone for i64`（实测 `heap i64` 满足 `Clone`，见 §0.7 确认项 #1）。 | ✅ 修改真值源 + 规范卷，`builtin-sync` 自动刷新 `next/10` |
| **1. 前端解析与门禁** | `compiler/src/frontend/{lexer,rd_parser,feature_gate}.ts`<br>`compiler/src/verify/syntax_checker.ts` | 新增声明均为标准 `impl` / `pub fn` / `requires` / `ensures` / `@builtin(method_meta, drops = "none")`，不增新关键字、语法产生式或属性 Schema（`ret_view = "static"\|"none"` 归第 2、3 单）。 | ❌ 不改 |
| **2. Core 去糖、名字解析与内建同步管线** | `compiler/src/core/builtin_precond_hosts.ts` (`:9-59`)<br>`compiler/src/sema/builtin_sync.ts` (`:682-798`, `:1965-1979`)<br>`compiler/src/sema/builtin_index.ts` (`:213-218`, `:330-345`)<br>`compiler/src/sema/builtins*.gen.ts`（生成物）<br>`compiler/src/sema/builtins.ts` (`:162-213`) | 1. **`target_alias` 伴随映射**：`builtin_sync.ts:1966-1979` 仅把 `spec.target64` 替换为 `aliasName`（不把 `u64` 映射为 `usize`）；`builtin_index.ts:331-338` 仅浅拷贝 `{ ...m, host: alias }` 未改 `decl` 返回/参数类型；<br>2. **前置条件管线**：`builtin_precond_hosts.ts` 仅含 13 类容器/字符串/Arena 宿主，无 `f32`/`f64`；`builtin_sync.ts:736-798` `builtinPreconditionEntries` 仅识别 4 种 `requires` 形态，无 `min_val <= max_val` 浮点区间规则（遇未识别形态抛错失败关闭）。 | ✅ 修改（`builtins*.gen.ts` 由 `builtin-sync` 生成，严禁手改） |
| **3. 静态检查（`decl_check` / `ownership_checker` / `borrow_cfg` / `bounds_prover` / `effect_inferencer`）** | `compiler/src/verify/decl_check/bounds.ts` (`:292-318`, `:501-560`, `:1282-1295`)<br>`compiler/src/verify/decl_check/call_sig.ts` (`:275`, `:512-522`, `:774-794`, `:1094-1119`, `:1288-1345`, `:1466-1517`)<br>`compiler/src/verify/decl_check/check.ts` (`:2434-2492`)<br>`compiler/src/verify/ownership_checker.ts` (`:1249-1265`)<br>`compiler/src/verify/borrow_cfg/types.ts` (`:982-1055`) | 1. `BUILTIN_METHODS` / `BUILTIN_FUNCS` 当前带 `typeParamBounds` 的条目共 29 条：`Range`/`RangeInclusive`（`Ord`、`Int`）、`Vec`（`NonView`）、`SlotBuf`（`NonView`）；<br>2. `decl_check` 所有调用入口均未校验 `BuiltinSig.typeParamBounds`（`Range.iterate` 靠 `check.ts:2451` / `:2488` 硬编码 `INT_SET`）；<br>3. **`satisfiesTrait` 不直接识别 `BUILTIN_TYPE_SET_ALIASES`（如 `Int`）**，须由统一入口分流至 `satisfiesCandidateSet`；<br>4. **`P-33 Q2-A` 豁免**：`bounds.ts:1282-1295` 与语料 `E0203-N1.jn`/`E0203-N25.jn` 要求函数体内具体视图 `Vec<str>` 仅报 `E0203` 不叠报 `E0515`；<br>5. `ownership_checker.ts:1257` 核查 `mut self` 容器方法须带 `drops` 元数据，`vec.jni` `extend_from_slice` 标注 `@builtin(method_meta, drops = "none")` 天然满足，无需改 `ownership_checker`、`borrow_cfg`、`bounds_prover`、`effect_inferencer`。 | ✅ 仅改 `decl_check/{bounds,call_sig,check}.ts` |
| **4. 降级层、JS 代码生成与参考执行** | `compiler/src/backend/lower/gc_guards.ts` (`:550`)<br>`compiler/src/backend/js/gen.ts` (`:4899-4933`, `:5520-5552`)<br>`compiler/runtime/jrt.ts` (`:797-890`, `:5062-5090`, `:5442-5590`, `:7522-7617`, `:7733-7898`, `:7900-7911`, `:8072-8131`, `:8276-8490`)<br>`compiler/runtime/profiler.ts` (`:658-785`)<br>`compiler/runtime/gc_rt.ts` (`:117`, `:1303-1305`, `:1426`, `:1433`, `:2054-2057`) | 1. **`gen.ts:5520` 隐蔽缺陷**：`sc = this.exprScalar(c.target)` 未优先读 `this.tyOf(c.target)`，导致 `f32` 链式调用/字段/下标/返回值（如 `x.sqrt().round()`、`s.val.clamp(...)`）丢失 `scalarHint = "f32"`；<br>2. **`jrt.ts` 预埋偏差**：`:8291` `round` 误用 `Math.round(base)`、`:8296/:8300` `min`/`max` 误用 `Math.min`/`Math.max`（遇 `NaN` 错返 `NaN`）、`:8305` `clamp` 误写 `if (lo > hi)` 漏拦 `NaN` 边界且 `:8306` 走 `Math.min/max`；`f32` 未全面 `Math.fround` 窄化；整数缺少 `leading_ones`/`trailing_ones`/`rotate_left`/`rotate_right`/`checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs`；`Vec` 缺少 `extend_from_slice`；<br>3. **`jrt.ts:7877-7910`**：`builtinHostOf(base)` 不识别 `number`，且 `checkInstanceBuiltinPrecond` 未传 `scalarHint`；<br>4. **`gc_rt.ts` 残留死分支**：`:117, 1303-1305, 1426, 1433, 2054-2057` 仍残留已由 `D339`（`predicates.ts:124`）从前端移除的 `VecDeque`/`HashMap`/`LruCache` 死分支，全仓 0 测试依赖。 | ✅ 修改 `gen.ts`、`jrt.ts`、`profiler.ts`、`gc_rt.ts` |
| **5. 形式化预言机与既有门禁守卫** | `formal/`、`compiler/tools/formal_diff.ts`<br>`compiler/tests/runtime/jrt_tests.ts` (`:2432-2565`, `:2825-2831`)<br>`compiler/tests/runtime/exec_tests.ts` | 1. `formal/` 与 `formal_diff.ts` 零引用本次改动标量/Vec 方法；<br>2. `jrt_tests.ts:2432`（G-37 守卫）与 `:2539`（D283 守卫）严格校验 `BUILTIN_PRECONDITIONS` 全键与 `BUILTIN_PRECOND_HOSTS` 闭集，新增 `f32.clamp`/`f64.clamp` 须同步扩充守卫探针；<br>3. `jrt_tests.ts:2827` 断言 `rt.call(1.5, "clamp", [i1, 2.0], S)` 抛 `TypeConfusion`，因此 `checkBuiltinPreconditions` 的浮点比较规则须先验 `typeof === "number"` 抛 `TypeConfusion` 再判 `!(lo <= hi)` 抛 `CONTRACT_VIOLATION`。 | ✅ 同步扩充 `jrt_tests.ts`、`exec_tests.ts`、新增语料 |

#### 检索口径留痕（便于验收线同口径复核）

1. **`gc_rt.ts` 死分支全仓清理检索**：
   - 检索目录：`compiler/src/`、`compiler/runtime/`、`compiler/tests/runtime/`、`compiler/tools/`
   - 关键词正则：`VecDeque|HashMap|LruCache`
   - 实测命中：`compiler/runtime/gc_rt.ts` 4 处（`:117`, `:1303-1305`, `:1426/:1433`, `:2054-2057`）；`compiler/src/sema/predicates.ts:124` 仅注释说明 `D339` 已收紧至 `Vec`/`SlotBuf`；`compiler/tests/runtime/exec_tests.ts:9453-9494` 为用户自定义 `struct HashMap` 走 `struct` 归纳的正测；`jrt_tests.ts` 与 `gc_lower_tests.ts` 中 `whitebox` 测试全仅测 `Vec`/`SlotBuf`/`Bogus`。
2. **新增方法名碰撞与存量 `D338` 零误伤扫描**：
   - 检索目录：`compiler/tests/spec_corpus/`、`compiler/tests/runtime/`、`library/std/`、`benchmarks/`
   - 正则 1（全部新增方法名）：`\.(extend_from_slice|unsigned_abs|checked_abs|wrapping_abs|saturating_abs|rotate_left|rotate_right|count_ones|count_zeros|leading_zeros|trailing_zeros|leading_ones|trailing_ones|is_sign_positive|is_sign_negative|copysign|powf|powi|atan2|cbrt|hypot|exp2|fract|abs|floor|ceil|round|trunc|signum|min|max|clamp|sqrt|exp|ln|log2|log10|sin|cos|tan|asin|acos|atan)\(`
     - 实测结果：`E0339/` 0 命中；`E0204/`、`E0348/`、`E0505/` 中 `m.sqrt(x)` 为外部模块函数调用而非标量方法；`jrt_tests.ts:2825-2831` 为既有的 `TypeConfusion` 守卫（见上表已处理）。
   - 正则 2（存量带 `typeParamBounds` 内建调用）：`\.iterate\(`、`Vec<.*(str|\[\])`、`Range<|RangeInclusive<|SlotBuf<`、`Vec<[A-Z]>`
     - 实测结果：`E0203-N1.jn`、`E0203-N25.jn` 命中函数体内 `Vec<str>`（需复用 `P-33 Q2-A` 豁免避免叠报 `E0515`）；其余 `E0349/`、`E0204/` 等全部满足 `Int`/`Ord`/`NonView`，0 误伤。

---

### 0.2 改什么 / 不改什么

#### 改什么

1. **整数位操作与安全绝对值（关闭 `BG4`）**：
   - `library/builtin/scalars.jni`（文档表 + 声明蓝图）：
     - 8 个定宽整数（`i8..i64`、`u8..u64`）补齐：`count_ones`、`count_zeros`、`leading_zeros`、`trailing_zeros`、`leading_ones`、`trailing_ones`（统一 `-> isize`，`ensures 0 <= result && result <= <W>`）、`rotate_left(self, n: u32) -> <Self>`、`rotate_right(self, n: u32) -> <Self>`；
     - 4 个定宽有符号整数（`i8..i64`）补齐：`checked_abs(self) -> <Self>?`、`wrapping_abs(self) -> <Self>`、`saturating_abs(self) -> <Self>`、`unsigned_abs(self) -> <UnsignedSelf>`。
   - `compiler/src/sema/builtin_sync.ts` & `compiler/src/sema/builtin_index.ts`（**无方法名特判的 32/64 位通用 `target_alias` 伴随映射**）：
     - 抽出纯函数 `companionTargetAliasOf(aliasName, targetAliases)`：从 `@builtin(target_alias)` 表中按“同字长异符号（`target32` 与 `target64` 均仅首字母 `i`/`u` 互换）”自动推导伴随别名（`isize ↔ usize`）；
     - 展开目标别名方法 `expandTargetAliasMethod(m, aliasName, spec, targetAliases, width: 32 | 64)`：
       - **形参位**：仅替换自身主别名 `targetW → aliasName`（及 `?` 形式），**绝不替换伴随类型**（确保 32 位下 `wrapping_shl(self, rhs: u32)` / `rotate_left(self, n: u32)` 的 `u32` 形参绝不误转为 `usize`）；
       - **返回位**：替换自身主别名 `targetW → aliasName` 及伴随无符号/有符号别名 `peer.targetW → peerAlias`（及 `?` 形式），使 `i64.unsigned_abs() -> u64`（64 位）与 `i32.unsigned_abs() -> u32`（32 位）均精确展开为 `isize.unsigned_abs() -> usize`；
       - `builtin_index.ts` 同步以同逻辑浅拷贝更新 `BASE_BUILTIN_INDEX.methods[alias]` 中 `decl` 的参数与返回类型，保证两套消费视图 100% 单源一致。
   - `compiler/runtime/jrt.ts`：
     - 补齐 `leading_ones`、`trailing_ones`、`rotate_left`、`rotate_right`、`checked_abs`、`wrapping_abs`、`saturating_abs`、`unsigned_abs`（`i8..i64`/`isize` 输出对应无符号 `u8..u64`/`usize`；位计数统一返回 `this.int(c, "isize")`；无符号调有符号专属 `abs` 抛 `TypeConfusion`；全部操作按 `BigInt.asUintN(Number(bits), base.v)` 严格掩码杜绝符号位污染）。
2. **`f32` / `f64` IEEE 754 数学原语与前置条件管线（关闭 `BG5`）**：
   - `library/builtin/scalars.jni`（文档表 + 声明蓝图）：按用户裁定结果补齐 `impl f32` / `impl f64` 数学方法（29 个或含 `signum` 共 30 个，见 `## 待用户裁定项`）；其中 `clamp(self, min_val, max_val)` 声明 `requires min_val <= max_val`。
   - `compiler/src/core/builtin_precond_hosts.ts` + `compiler/src/sema/builtin_sync.ts` + `compiler/runtime/jrt.ts`：
     - 新增规范宿主 `BUILTIN_PRECOND_HOST.f32 = "f32"`、`BUILTIN_PRECOND_HOST.f64 = "f64"` 及 `NEXT10_HOST_TO_PRECOND_HOST` 映射；
     - `BuiltinPrecondSpec` 新增 `{ kind: "float_le"; lhsIndex: number; rhsIndex: number; lhsParam: string; rhsParam: string }`，在 `builtinPreconditionEntries` 识别 `^([A-Za-z_]\w*)\s*<=\s*([A-Za-z_]\w*)$`；
     - `jrt.ts` `builtinHostOf(base, scalarHint)` 识别 `typeof base === "number"` → `scalarHint === "f32" ? f32 : f64`；`checkInstanceBuiltinPrecond` 透传 `scalarHint`；`checkBuiltinPreconditions` 的 `float_le` 先校验双侧均为 `number`（否则抛 `TypeConfusion`），再判 `!(lhs <= rhs)`（含任一 `NaN`）抛 `Fault("CONTRACT_VIOLATION", ...)`；`builtinLenForPrecond` 补 `f32`/`f64` 返回 `null` 保持 `switch` 穷尽。
   - `compiler/runtime/jrt.ts` 浮点分支（`:8276-8341`）：
     - 修正 `round` 为精确 IEEE 754 `roundTiesToAway`（基于 `Math.trunc` 分离整数与小数部分，零 `0.5 - eps` 双舍入误差，保留 `-0.0` 符号位）；
     - 修正 `min` / `max` 为 IEEE 754 `minNum` / `maxNum`（一侧 `NaN` 返另一侧，两侧 `NaN` 返 `NaN`，保留 `-0.0 < +0.0`）；
     - 修正 `clamp` 在前置校验通过后按 `base < lo ? lo : base > hi ? hi : base`（`self = NaN` 返 `NaN`）；
     - 补齐 `is_sign_positive` / `is_sign_negative` / `copysign`（用 `DataView` 读写 IEEE 754 符号位，精确区分 `±0.0` 与 `±NaN`）、`fract`、`cbrt`、`hypot`、`exp`、`exp2`、`ln`、`log2`、`log10`、`powf`、`powi(self, n: i32)`（先验 `isInt` 再幂运算）、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`；全部 `f32` 输出统一经 `Math.fround` 窄化。
3. **`Vec<T: NonView + Clone>.extend_from_slice` 与 `D338` 前半通用约束检查（推进 `BG6` 后半、`D338` 前半）**：
   - `library/builtin/vec.jni`：新增方法文档行与条件块 `impl<T: NonView + Clone> Vec<T> { @builtin(method_meta, drops = "none") pub fn extend_from_slice(mut self, src: []T) ensures self.len() == old(self.len()) + src.len() }`。
   - `compiler/src/verify/decl_check/{bounds,call_sig,check}.ts`（**根本修法：单一定义处 `checkBuiltinSigBounds`**）：
     - 在 `bounds.ts` 定义统一入口 `checkBuiltinSigBounds(dc, b, hostName, hostLabel, methodName, typeArgs, span, report)`：遍历 `b.typeParamBounds`，按 `b.sig.typeParams`（关联函数缺省按 `Object.keys(b.typeParamBounds)` 对应宿主实参）逐项校验；命中 `BUILTIN_TYPE_SET_ALIASES` 走 `satisfiesCandidateSet`，其余走 `satisfiesTrait`；沿用 `P-33 Q2-A` 豁免（函数体内 `Vec`/`SlotBuf`/`SlotPut` 的 `NonView` 具体视图不叠报 `E0515`）；不满足报 `E0515_TRAIT_BOUND_UNSATISFIED`；
     - 接入全部 6 处内建调用消费点：`call_sig.ts:512`（内建实例方法）、`:774`（内建关联函数）、`:275`（无前缀内建函数）、`:1288`（类型集内建实例方法）、`:1466`（类型集内建关联函数），以及 `check.ts:2450` / `:2487`（`ForStmt` 显式 `.iterate()` 与隐式遍历，**删除对 `Range`/`RangeInclusive` 的 `INT_SET` 硬编码补丁**，由 `iterCallInfo` 带回 `BuiltinSig` 与 `targs` 走同一入口）。
   - `compiler/runtime/jrt.ts` & `compiler/runtime/profiler.ts`：
     - 实现 `extendVecFromSlice(recv, srcArg, site)`：先 `writeGate` + 校验 `src` 为非悬垂切片视图 `[]T`（否则抛 `TypeConfusion`/`STALE_REF`/`UAF`）；在 `inFlightOwners` + 镜像 `gcCompLink` 暂态根保护下逐元素调 `valClone`；若第 $k$ 个元素 `clone` 抛可恢复故障，立即摘除暂态根并通过 `dropDetachedCells(clonedCells, site, true, elemGc.typeIdx, elemGc.typeDicts)` **逆序析构 `0..k-1` 临时元素**，原 `v.buf` 长度、容量与元素毫发无损，再传播故障；全量成功后再一次性原子切换新 `v.buf`、失效旧 `cells`、释放旧 `buf.res` 并同步 `profiler.onVecExtend(...)`。
4. **规范卷、生成物、台账与测试同步**：
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 同步 `builtins*.gen.ts` 与 `next/10_builtins_registry.md`；
   - 更新 `docs/design/specs/core/01_types.md` §1.3 与 `docs/design/specs/surface/03_stdlib_surface.md` §2；
   - 更新 `docs/ledger/builtin_gaps.md`（`BG4`/`BG5` 改“已修，待验收线关闭”，`BG6` 轨迹追加后半完成）与 `docs/ledger/compiler.md`（`D338` 轨迹追加前半完成，维持开放）；
   - 更新 `docs/design/specs/tests/regression_catalog.md` 与新增语料 / `exec_tests.ts` / `jrt_tests.ts`。
5. **同触点连带修复与授权顺手清理（符合 SOP §4.3 与交接单 §0）**：
   - **连带修复（同触点小改）**：`compiler/src/backend/js/gen.ts:5520` 将 `const sc = this.exprScalar(c.target)` 升级为 `const sc = this.scalarOf(this.tyOf(c.target)) ?? this.exprScalar(c.target)`，根治 `f32` 链式调用/字段/下标/返回值方法丢失 `scalarHint = "f32"`（符合架构指南 §5 坑 7）；
   - **授权清理（交接单 §0 第 1 项）**：清理 `compiler/runtime/gc_rt.ts:117, 1303-1305, 1426, 1433, 2054-2057` 已从前端移除的 `VecDeque`/`HashMap`/`LruCache` 死分支。

#### 不改什么

- 不改字符串 `as_bytes`/`from_utf8`/`D170`/`char` UTF-8 编解码（归第 2 单 `Builtin-Prep-2`）；
- 不改 `swap`/`as_mut_slice`/`D335`/`D336`/`D337`/`SlotBuf`/`D338` 后半可变下标/`D341`（归第 3 单 `Builtin-Prep-3`）；
- 不翻转 `P-37` 提案总状态（留第 3 单收口）；
- 不改全局 `docs/tests/fuzz_seeds.json`（只新建本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json`）；
- 不改 `jrt.ts:8353-8370` 既有整数 `abs`/`min`/`max`/`clamp` 预埋分支（保活 `jrt_tests.ts:2830-2831` 守卫）。

---

### 0.3 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点与运行期入口系统清点（实施完毕后在 G4 日志逐号回填 `文件:行号`）：

| 编号 | 消费点 / 入口 | 防线要求（未满足/未识别时必须拒绝，严禁静默放行） |
| :---: | :--- | :--- |
| **FC-1** | `decl_check/call_sig.ts` 内建实例方法调用（`CallExpr(FieldExpr)`，含脱壳 `heap`/`borrow`/`gc`/`arena` 与管道去糖） | 命中 `BUILTIN_METHODS` 且 `typeParamBounds` 非空时，必须将宿主类型实参代入并经 `checkBuiltinSigBounds` 校验（区分 `BUILTIN_TYPE_SET_ALIASES` → `satisfiesCandidateSet` 与 Trait → `satisfiesTrait`，仅保留 `P-33 Q2-A` 具体视图去重）；不满足一律报 `E0515_TRAIT_BOUND_UNSATISFIED`。 |
| **FC-2** | `decl_check/call_sig.ts` 内建关联函数（`BUILTIN_FUNCS`：`Type.fn(...)` 与自由内建函数） | 命中 `BUILTIN_FUNCS` 且 `typeParamBounds` 非空、宿主类型实参已确定（显式 `typeArgs` 或 `expected`）时，经同一 `checkBuiltinSigBounds` 校验；不满足报 `E0515`。 |
| **FC-3** | `decl_check/call_sig.ts` 类型集约束形参内建调用（`typeSetMethodSig` / `typeSetAssocFuncSig`） | 对类型集形参（如 `T: Vec<i64> \| Vec<UniqueNoClone>`）调用内建方法/关联函数时，逐候选调用 `checkBuiltinSigBounds`；任一候选不满足一律报 `E0515` 并返回 `{ hit: true, sig: null }`，不静默放行。 |
| **FC-4** | `decl_check/check.ts` `ForStmt` 显式 `.iterate()` 与隐式遍历 `for x in expr` | 删除 `Range`/`RangeInclusive` 硬编码 `INT_SET` 特判，统一经 `checkBuiltinSigBounds` 检查 `BUILTIN_METHODS.get("${host}.iterate")` 的 `typeParamBounds`；非 `Int` 区间（如 `Range<char>`）一律报 `E0515`；`r.iterate() \|> f()` 维持 `E0109` 门禁。 |
| **FC-5** | `sema/builtin_sync.ts` & `sema/builtin_index.ts` `target_alias` 展开 | 32/64 位统一按伴随目标别名展开返回类型（`i64 -> u64` / `i32 -> u32` 均映射为 `usize`），形参位绝不替换伴随类型（保 32 位 `u32` 移位参数不被污染）；两处消费视图（`BUILTIN_METHODS` 与 `BASE_BUILTIN_INDEX`）零漂移。 |
| **FC-6** | `core/builtin_precond_hosts.ts` + `sema/builtin_sync.ts` 前置条件表生成 | 未知宿主或未识别 `requires` 形态立即抛错失败关闭；`f32.clamp` / `f64.clamp` 强制生成 `float_le` 前置规则并入 `BUILTIN_PRECONDITIONS` 与 `jrt_tests.ts` G-37 / D283 全键守卫。 |
| **FC-7** | `runtime/jrt.ts` `checkBuiltinPreconditions` (`float_le`) 与浮点方法入口 | `float_le` 先校验两实参均为 JS `number`（非 `number` 抛 `TypeConfusion`，保持 `jrt_tests.ts:2827`），再判 `!(lo <= hi)`（拦截 `lo > hi` 与任一 `NaN` 边界）抛 `Fault("CONTRACT_VIOLATION")`；`powi` 校验 `isInt(n)`（非整数抛 `TypeConfusion`）；所有 `f32` 方法均经 `gen.ts` 优先读 `tyOf` 传 `scalarHint = "f32"` 且结果经 `Math.fround` 窄化。 |
| **FC-8** | `runtime/jrt.ts` 整数位操作与安全 `abs` 入口 | 无符号整数调用 `checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs` 直接抛 `TypeConfusion`；`rotate_left`/`rotate_right` 实参非 `IntV` 抛 `TypeConfusion`；所有位计数/旋转操作先 `BigInt.asUintN(Number(bits), base.v)` 掩码杜绝有符号高位污染；`isize.unsigned_abs()` 返回 `"usize"` 位宽 `IntV`。 |
| **FC-9** | `runtime/jrt.ts` `extendVecFromSlice` 异常安全与 GC 暂态根守卫 | 非切片实参抛 `TypeConfusion`，悬垂切片抛 `STALE_REF`/`UAF`；克隆期间将已克隆临时元素纳入 `inFlightOwners` 与镜像 `gcCompLink` 暂态根防 `GC_AUDIT_TRUTH_INCONSISTENT`；第 $k$ 个元素 `valClone` 抛故障时按逆序 `k-1..0` 调 `dropDetachedCells` 全量析构并保持原 `Vec` 长度/内容零变动（0 泄漏）。 |
| **FC-10** | `runtime/gc_rt.ts` 清理后 `whitebox` 闭集 | `ALLOWED_WHITEBOX_CONTAINERS` 收紧为 `{"Vec", "SlotBuf"}`，传入 `VecDeque`/`HashMap`/`LruCache` 或任意未知容器名在 `defineGcType` 立即抛错失败关闭。 |

---

### 0.4 探针、测试维度与撤回变异规划

1. **静态语料（`compiler/tests/spec_corpus/E0515/`）**：
   - 新增反例（一分支一文件）：
     - `Vec<UniqueNoClone>.extend_from_slice` 报 `E0515`；
     - `Vec<S<UniqueNoClone>>.extend_from_slice`（条件 `impl<T: Clone> Clone for S<T>`）报 `E0515`；
     - 类型集形参 `T: Vec<i64> | Vec<UniqueNoClone>` 调用 `extend_from_slice` 报 `E0515`；
     - `Range<char>.iterate()` 经统一 `checkBuiltinSigBounds` 报 `E0515`（对接既有 `E0515-N3.jn` 并补 `val r = Range { start: 'a', end: 'd' }; for _c in r.iterate()` 形态）。
   - 新增正例：`Vec<CloneStruct>.extend_from_slice`、`Vec<heap i64>.extend_from_slice`、`isize.unsigned_abs()`、`f32`/`f64` 数学方法、`u32` 位旋转与位计数全量 0 诊断通过。
2. **执行与运行期单测（`exec_tests.ts` / `jrt_tests.ts`，正例全部内置 `jenny check` 零诊断前置校验）**：
   - 整数位指令：8 种定宽整数 + `isize`/`usize` 的 6 个位计数与 2 个位旋转极值（`0`、`-1`、`MIN`、`MAX`、`i8` 负值掩码无符号位污染 `(-1i8).count_ones() == 8`、`(-1i8).leading_zeros() == 0`、`(-1i8).leading_ones() == 8`、`(-1i8).trailing_ones() == 8`、位移 `n >= BITS` 按位宽取模）；
   - 有符号安全 `abs`：`i8..i64` 与 `isize` 的 `MIN.checked_abs() == null`、`MIN.wrapping_abs() == MIN`、`MIN.saturating_abs() == MAX`、`isize.MIN.unsigned_abs()` 等于 `isize.MAX.as<usize>() + 1`；
   - `target_alias` 32/64 位单元测试：断言 `BUILTIN_METHODS.get("isize.unsigned_abs").sig.ret` 与 `BASE_BUILTIN_INDEX.methods["isize"]` 均为 `usize`，且 32 位展开 `i32.unsigned_abs -> usize`、`i32.rotate_left(self, n: u32) -> isize`（参数 `n` 保持 `u32`）；
   - 浮点 IEEE 754 边界：`f32`/`f64`（含链式调用/字段/下标 `f32`）的 `(-2.5).round() == -3.0`、`(-0.2).round()` 保留 `-0.0`、`0.49999999999999994.round() == 0.0`、`NaN.min(1.0) == 1.0`、`1.0.max(NaN) == 1.0`、`(-0.0).min(0.0)` 保 `-0.0`、`clamp` 遇 `lo > hi` 或 `lo = NaN` 或 `hi = NaN` 抛 `CONTRACT_VIOLATION`、`NaN.clamp(0.0, 1.0).is_nan()`、`is_sign_positive/negative(±0.0)`、`copysign(0.0, -1.0)`、`powi` 与全部超越函数基本值及 `f32` `Math.fround` 窄化；
   - `Vec.extend_from_slice` 异常安全与 GC 审计：自定义 `Clone` + `drop` 计数结构体在第 $k$ 个元素 `clone` 抛可恢复故障（如除零/断言）时，前 $0..k-1$ 个临时副本按严格逆序 `k-1..0` 析构、0 内存泄漏、原 `Vec` 长度与全部原元素值保持不变；含 `gc` 元素的 `Vec<gc Node>.extend_from_slice` 在 `gcAuditMode = "stress"` 下 0 漏根 0 崩溃；
   - `jrt_tests.ts` G-37 守卫与 D283 守卫同步覆盖 `f32.clamp` / `f64.clamp`。
3. **4 刀撤回变异（G4 在导出副本上执行）**：
   - **M1**：注释 `decl_check` 中 `checkBuiltinSigBounds` 调用 → `Vec<UniqueNoClone>.extend_from_slice` 语料漏报 `E0515` 变红；
   - **M2**：将 `jrt.ts` 浮点 `round` 退回 `Math.round(base)` → `(-2.5).round() == -3.0` 单测变红；
   - **M3**：删去 `extendVecFromSlice` 克隆故障时的 `dropDetachedCells` 逆序析构 → 异常回滚/泄漏审计单测变红；
   - **M4**：撤回 `isize.unsigned_abs` 的 `usize` 伴随目标别名返回映射 → `builtin_sync`/`builtin_index` 32/64 位 `isize.unsigned_abs -> usize` 回归单测变红（见 §0.7 确认项 #2）。
4. **本批次 Fuzz 种子规划**：
   - 本批次号段 `[598707000, 598708000)`，已核查全局 `docs/tests/fuzz_seeds.json` 不含 `598707000`；实施阶段新建 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 顺序分配首个未用种子 **`598707000`**（`phase: "IMPLEMENTING"`），跑 `node tools/fuzz.ts --n 3000 --seed 598707000 --show 0`。

---

### 0.5 影响面预测（`impact-predict`）

经全仓存量 `.jn`/`.jni` 语料检索（§0.1），新增方法名与存量 `E0339` 0 冲突，且 `checkBuiltinSigBounds` 复用了 `P-33 Q2-A` 对函数体内具体视图 `Vec<str>` 的去重口径，预计对全仓既有存量语料 0 变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

1. **`f32` / `f64` 浮点数学方法清单是否包含 `signum`（提案 `P-37 v2` §3.5 与交接单冲突）**：
   - **现状与冲突证据**：
     - 用户于 2026-12-02 正式拍板的提案 [`P-37 v2` §3.5](../../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md)（`:302-333`，附录 D `P37-Q5 = a`）在 `impl f64` / `impl f32` 中声明了 **29 个**方法（`is_sign_positive`, `is_sign_negative`, `abs`, `copysign`, `min`, `max`, `clamp`, `floor`, `ceil`, `trunc`, `round`, `fract`, `sqrt`, `cbrt`, `hypot`, `exp`, `exp2`, `ln`, `log2`, `log10`, `powf`, `powi`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`），**不含 `signum`**；[`2026-12-01_std_modules_and_interfaces_plan.md`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md) (`:84-85`) 亦未包含 `signum`；
     - 本单交接单 [`docs/handoff/T-20261202-builtin-prep-1.md`](../../handoff/T-20261202-builtin-prep-1.md) (`:20`) 在“用户已定”第 2 点列出了 **30 个**方法，多出 `signum`，且全仓现行规范与 `P-37` 均未定义浮点 `signum` 在 `+0.0` / `-0.0` / `NaN` 上的语义（Rust/IEEE 754 `1.0.copysign(self)` 且 `NaN -> NaN` vs 数学符号函数 `±0.0 -> 0.0`）。
   - **备选方案**：
     - **选项 A（推荐）**：以已拍板提案 `P-37 v2` §3.5 为准，落 **29 个**浮点数学方法（不新增 `signum`），并修正交接单该处笔误；
     - **选项 B**：按交接单补入 `signum(self) -> Self`（共 **30 个**），同时锁定 Rust / IEEE 754 语义：`NaN` 返回 `NaN`，非 `NaN` 按符号位返回 `1.0`（含 `+0.0`）或 `-1.0`（含 `-0.0`），并同步写入 `core/01 §1.3` 与 `P-37` 补注。

---

## 请验收线确认项

1. **`Vec<heap i64>.extend_from_slice` 依现行内建真值源合法，非 `Clone` 反例与留出探针应使用非 `Clone` 类型**（依据：`library/builtin/scalars.jni:1079` 明文声明 `impl<T: Clone> Clone for HeapBox<T> { pub fn clone(self) -> heap T }` 且 `:681` 声明 `impl Clone for i64`，实测 `fn f(x: heap i64) -> heap i64 { return x.clone() }` 0 诊断通过；交接单 `:27`/`:84` 举例误将 `heap i64` 写作非 `Clone`，而交接单 `:55`/`:74` 正确写作 `UniqueNoClone`）：
   - 确认本单 `E0515` 反例语料（含 M1）与验收留出探针均使用真正不满足 `Clone` 的类型：`Vec<UniqueNoClone>`、`Vec<heap UniqueNoClone>`、`Vec<S<UniqueNoClone>>`（`impl<T: Clone> Clone for S<T>`）、`Vec<handle(own) i64>`；并将 `Vec<heap i64>.extend_from_slice` 纳为合法深拷贝正例。
2. **M4 撤回变异捕获口径与 `(-5isize)` 语法写法**（依据：`next/00 §1.6` 整数字面量无类型后缀；`core/01 §1.4` 第 2 条规定 `isize`/`usize` 为透明目标别名，64 位 `decl_check/compat.ts:33` 中 `normScalar("usize") === "u64"`）：
   - 确认端到端测试采用合法语法 `val x: isize = -5; val u: usize = x.unsigned_abs()`；且因 64 位 `compat` 层 `u64` 与 `usize` 透明等价，M4 撤回变异由本单新增的 `builtin_sync` / `builtin_index` 32/64 位目标别名返回映射单测（断言 `BUILTIN_METHODS.get("isize.unsigned_abs").sig.ret` 与 `BASE_BUILTIN_INDEX.methods["isize"]` 均为 `usize` 且 32 位同样映射到 `usize`）精确捕获变红。
3. **`P-33 Q2-A` 具体视图 `Vec<str>` 豁免口径**（依据：`decl_check/bounds.ts:1282-1295` 与存量语料 `E0203-N1.jn`、`E0203-N25.jn` 明确要求函数体内 `val v: Vec<str> = Vec.new(); v.len()` 仅报单一 `E0203` 不叠报 `E0515`）：
   - 确认 `checkBuiltinSigBounds` 对 `Vec`/`SlotBuf`/`SlotPut` 的 `NonView` 约束复用与 `bounds.ts:1284-1295` 相同的具体视图豁免，其余约束（`Clone`、`Int`、`Ord`、泛型形参缺 `NonView` 等）全部严格报 `E0515`。

---

## 需留意事项（告知）

1. **交接单两处示例与现行真值源偏差已核实**：① `scalars.jni:1079` 已实现 `impl<T: Clone> Clone for HeapBox<T>`，故 `heap i64` 满足 `Clone`（非 `Clone` 反例须用 `UniqueNoClone` / `S<UniqueNoClone>` / `heap UniqueNoClone` / `handle(own) i64`）；② Jenny 无 `-5isize` 字面量后缀且 64 位 `usize`/`u64` 透明等价，M4 撤回变异须由 32/64 位目标别名映射单测锁死。
2. **顺手同源修复 `gen.ts:5520` `f32` `scalarHint` 丢失**：原 `this.exprScalar(c.target)` 未优先读取前端已写入的 `this.tyOf(c.target)`，会导致链式调用/字段/下标/函数返回 `f32` 丢失 `scalarHint = "f32"`（漏掉 `Math.fround` 与 `f32` 前置宿主）；满足 SOP §4.3 四项门槛，已纳入本单同源根治。
3. **按交接单授权顺手清理 `gc_rt.ts` 残留死分支**：`gc_rt.ts` 4 处 `VecDeque`/`HashMap`/`LruCache` 死分支（`D339` 已从前端收紧移除、全仓 0 测试依赖）已纳入本单清理并由 `FC-10` 锁死失败关闭。
4. **门禁守卫协同提醒**：`jrt_tests.ts:2432`（G-37 全键守卫）与 `:2539`（D283 宿主映射守卫）会随 `f32.clamp`/`f64.clamp` 入表自动检查，本单将同步扩充这两处守卫探针，并确保 `float_le` 前置校验先做 `number` 类型混淆拦截以保活 `jrt_tests.ts:2827`。

---

## 流程摩擦

1. **交接单转述已拍板提案缺少逐条核对**：本单交接单（`docs/handoff/T-20261202-builtin-prep-1.md`）在转述已拍板提案 `P-37 v2` 时出现三处文本漂移——① `:20` 比 `P-37 v2` §3.5 多列出未拍板的 `signum` 方法，直接触发 `NEED_HUMAN` 停单；② `:27`/`:84` 将已有 `impl<T: Clone> Clone for HeapBox<T>` 的 `heap i64` 误举为非 `Clone` 反例；③ `:77` 写了非 Jenny 语法的 `(-5isize)` 且未考虑 64 位 `usize`/`u64` 透明等价对 M4 变异断言的影响。处理：将 ① 放入 `## 待用户裁定项` 交用户拍板，②③ 在 `## 请验收线确认项` 与 `## 需留意事项（告知）` 写明实测依据。
