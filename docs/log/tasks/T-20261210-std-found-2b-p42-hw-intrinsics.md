# T-20261210-std-found-2b-p42-hw-intrinsics：`Std-Found-2b` 落地已拍板 `P-42 v1.1`（C99 硬件内建真化 + `scalars.jni` 4 组 76 处硬件算术原语）

- **任务 ID**：`T-20261210-std-found-2b-p42-hw-intrinsics`
- **工作分支**：`orch/T-20261210-std-found-2b-p42-hw-intrinsics`
- **对照基准**：`develop @ f9ea0d63`；本单起点 `HEAD @ 62fb5dcd`（`Std-Found-2a` 已合入 `9fc55e8e`）
- **交接单**：[`docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md`](../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)
- **落地提案**：[`P-42 v1.1`](../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)（2026-12-10 用户全选 A 整案拍板：`P42-Q1 = A` 返回 `(low, high)`、`P42-Q2 = A` 全宽乘与进借位仅无符号、`P42-Q3 = A` `reverse_bits` 覆盖含 `i8`/`u8` 全 10 整数）
- **当前状态**：第 0 步结构设计卡（v2，已吸收 `claude-acceptance` 首轮核对 8 项修订与口径答复），待复核放行

---

## 0. 基线实测与并行零冲突守界

### 0.1 基线实测（`HEAD @ 62fb5dcd`）

- **`builtin-check`**：`57 类 / 3 错误 / 50 常量 / 564 方法`，`builtins.gen.ts`、`builtins_ast.gen.ts` 与 `R17` 全部一致；
- **宿主 C 编译器**：`Ubuntu clang version 21.1.8`、`gcc (Ubuntu 15.2.0-16ubuntu1) 15.2.0`（Linux `aarch64`，无 32 位原生链接工具链）；
- **既有 C99 标量辅助函数双定义与软件循环实测**：
  - `compiler/src/backend/c99/emit_builtin.ts:1439-1541`：`checked_{add,sub}` 为多分支比较，`count_ones`/`count_zeros`/`leading_zeros`/`trailing_zeros`/`leading_ones`/`trailing_ones` 为最多 64 步 `while`/`for` 循环，`swap_bytes` 为逐字节拼接，`rotate_{left,right}` 含 `n == 0u` 分支；
  - `compiler/src/backend/c99/emit_decl.ts`（`renderRuntimePrelude`）现状：
    - `L60-L180`：零 UB 恐慌算术原语（`__jn_{add,sub,mul,div,rem,neg,shl,shr}_*`，由 `emit_expr.ts` 运算符调用）及无调用者的 `__jn_{wrap,sat}_*` 预置原语；
    - `L215-L234`：5 个**无任何调用者**的软件逐位循环辅助函数（`__jn_popcount64`、`__jn_clz_n`、`__jn_ctz_n`、`__jn_rotl_n`、`__jn_rotr_n`）——其中 `__jn_popcount64` 与 `rt_core.h` 计划新增的同名函数返回类型不同（`jn_isize_t` vs `uint32_t`），且同入编译单元必致 C 重定义错误，本单统一删除；
    - `L393-L417`：6 个 64 位受检辅助函数（`__jn_{s,u}64_{add,sub,mul}_checked`）——其中 `add`/`sub` 4 个零调用者，`mul` 2 个仅被 `emit_builtin.ts:1369/1378/1453/1457`（`saturating_mul` 与 `checked_mul`）调用 4 处，本单将全部 4 处调用迁移至 `rt_core.h` 的 `__jn_ovf_mul_{i64,u64}` 并删除这 6 个旧函数，彻底消除双定义；
  - `compiler/src/backend/c99/emit_builtin.ts:1296`（`wrapping_shr`）与 `:1431`（`checked_shr`）存在 C 窄无符号整提升缺陷：`(~(uint8_t)a) >> s` 在 `a = (int8_t)-128, s = 1` 时因 `~` 提升为负 `int`（`0xFFFFFF7F`）算术右移后取反得 **`+64`**（期望 **`-64`**），已在 `/tmp` 用 `clang -std=c11 -fsanitize=undefined` 实测复现（`buggy=64 fixed=-64`）；同仓 `emit_decl.ts:107` 的 `__jn_shr_i8` 已正确写为 `(${s.ut})(~(${s.ut})a) >> (unsigned)b`。该缺陷满足 [`implementation_sop.md`](../../rules/implementation_sop.md) §4.3 全部 4 项门槛，已获验收线确认纳入本单连带修复（见 §4.3）。

### 0.2 并行零冲突守界确认（与并行批 `B-20261210-ref-ownership` 零文件交集）

- **绝不修改**：
  - `compiler/src/verify/ownership_checker.ts`
  - `compiler/src/verify/ownership/`（全部子模块）
  - `compiler/src/verify/borrow_cfg/build.ts`
  - `compiler/src/state_reset.ts`（本单**零新增模块级可变状态**，`E37` 零改动）
  - `docs/tests/patch_census.py`
- **明确不做什么**：
  - 不新增 `P-42` §1.2 排除清单中的复合方法（`div_euclid`/`rem_euclid`/`midpoint`/`ilog2`/`is_power_of_two`/`next_power_of_two`/`gcd`/`lcm`/`checked_pow` 留在 `std.math`）；
  - 不修改 `library/std/` 任何业务代码；
  - 不修改 `.agents/skills/jenny-coding/`（归 `Std-Found-5`）；
  - 不修改全局 `docs/tests/fuzz_seeds.json`（编排期仅追加本批次 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json`）。

---

## 1. 改什么（① `scalars.jni` 76 处声明与规范同步）

### 1.1 `library/builtin/scalars.jni` 新增 4 组共 76 处声明清单

在 `library/builtin/scalars.jni` 的 `## 3. 方法文档表` 与 `jenny_decl` 对应 `impl` 块中按 1:1 严格对称增补以下 **76** 处纯值方法（全部只读 `self`、无 `! E`、无 `requires`/`ensures` 新增故障、零新关键字/诊断码/属性）：

| 组别 | 宿主（显式声明） | 方法签名 | 显式声明数 | 经 `target_alias` 继承展开 |
| :--- | :--- | :--- | :-: | :--- |
| **组 1（IEEE 754 浮点）** | `f32`, `f64` | `pub fn mul_add(self, a: T, b: T) -> T`<br>`pub fn round_ties_even(self) -> T` | $2 \times 2 = 4$ | 无（自动纳入 `Float` 类型集） |
| **组 2（无符号全宽乘与进借位）** | `u8`, `u16`, `u32`, `u64` | `pub fn widening_mul(self, rhs: T) -> (T, T)`<br>`pub fn carrying_add(self, rhs: T, carry: bool) -> (T, bool)`<br>`pub fn borrowing_sub(self, rhs: T, borrow: bool) -> (T, bool)` | $4 \times 3 = 12$ | `usize` 继承 3 处（`(usize, usize)` / `(usize, bool)`；自动纳入 `UnsignedInt` 类型集） |
| **组 3（全整数位序反转）** | `i8..i64`, `u8..u64` | `pub fn reverse_bits(self) -> T` | $8 \times 1 = 8$ | `isize`、`usize` 各继承 1 处（覆盖全 10 整数及 `SignedInt`/`UnsignedInt`/`Int`） |
| **组 4a（全整数溢出算术）** | `i8..i64`, `u8..u64` | `pub fn overflowing_add(self, rhs: T) -> (T, bool)`<br>`pub fn overflowing_sub(self, rhs: T) -> (T, bool)`<br>`pub fn overflowing_mul(self, rhs: T) -> (T, bool)`<br>`pub fn overflowing_neg(self) -> (T, bool)`<br>`pub fn overflowing_shl(self, rhs: u32) -> (T, bool)`<br>`pub fn overflowing_shr(self, rhs: u32) -> (T, bool)` | $8 \times 6 = 48$ | `isize`、`usize` 各继承 6 处（`shl`/`shr` 形参严格保持 `u32`） |
| **组 4b（有符号溢出绝对值）** | `i8`, `i16`, `i32`, `i64` | `pub fn overflowing_abs(self) -> (T, bool)` | $4 \times 1 = 4$ | `isize` 继承 1 处（`(isize, bool)`；纳入 `SignedInt` 类型集） |
| **合计** | 10 个显式宿主 | 13 个方法名 | **76** | **`isize` +8 / `usize` +10（共 +18 继承项）** |

- 确认 `FIXED_WIDTH_ONLY_METHODS`（`builtin_sync.ts:1125` 与 `builtin_index.ts:111`）仅含 `to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`，不含上述 4 组方法，故 `isize`/`usize` 自动按规则继承。
- `scalars.jni` 方法文档表备注列按既有风格标注：`stage` = `阶段 1 (\`P-42\`)`、`specRef` = `R02 §1.3`（`u64.widening_mul` / `carrying_add` / `borrowing_sub` 与 `i64.overflowing_abs` 等关键行附 `target_alias` 展开说明）。

### 1.2 生成物与规范正文同批切换（遵守 `spec_change_sop.md`）

1. 运行 `cd compiler && node src/jenny.ts builtin-sync` 自动刷新（严禁手改）：
   - `compiler/src/sema/builtins.gen.ts`
   - `compiler/src/sema/builtins_ast.gen.ts`
   - `docs/design/specs/reference/17_builtins_registry.md`（`E26` 方法总数 `564 → 640`）
2. 同步更新 [`docs/design/specs/reference/02_type_system.md`](../../design/specs/reference/02_type_system.md) §1.3：
   - 第 4 条补齐第四族 `overflowing_{add,sub,mul,neg,shl,shr}`（及有符号专属 `overflowing_abs`）、无符号专属全宽乘与进借位 `widening_mul -> (low, high)` / `carrying_add` / `borrowing_sub`、全整数 `reverse_bits`；
   - 第 6 条将浮点原语数由 `29` 更新为 `31`，补写 `mul_add`（IEEE 754 单次舍入 `fusedMultiplyAdd` 及特殊值契约）与 `round_ties_even`（IEEE 754 `roundTiesToEven` 并保留 `-0.0`）。
3. 更新 [`docs/design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md`](../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md) 状态行写到“已实施，待独立验收”（严禁写“已验收”）。

---

## 2. 改什么（② 元组返回 `(Self, Self)` / `(Self, bool)` 四端闭环设计）

### 2.1 中立语义层：`sema/builtin_target_alias.ts` & `sema/builtin_index.ts`

1. **`compiler/src/sema/builtin_target_alias.ts:40-62`（`mapTargetAliasType` 递归扩展）**：
   - 新增纯辅助函数 `splitTopLevelTuple(s: string): readonly string[] | null`：匹配首尾配对的外层 `(...)`（跟踪 `()`/`<>`/`[]` 深度），按顶层 `,` 切分；仅当分量数 `>= 2` 时返回分量数组（trim 后），否则返回 `null`。
   - `mapTargetAliasType(srcTy, anchor64Ty, aliasName, targetAliases, allowCompanion, width)` 改为结构递归：
     - **元组分支**：若 `srcParts = splitTopLevelTuple(srcTy)` 或 `anchorParts = splitTopLevelTuple(anchor64Ty)` 非空：
       - **失败关闭（FC-1）**：若仅一侧为元组或两者分量数不等，直接 `throw new Error(...)` 拒绝，绝不静默降级或错位映射；
       - 逐分量递归映射 `mapTargetAliasType(srcParts[i], anchorParts[i], aliasName, targetAliases, allowCompanion, width)`，拼回 `(${mapped.join(", ")})`。
     - **可空分支**：若 `srcTy.endsWith("?") && anchor64Ty.endsWith("?")`，剥离 `?` 后递归，再补回 `?`（兼容既有 `i64?`/`u64?` 与未来 `(u64, u64)?`）。
     - **原子分支**：保留既有 `anchor64Ty === spec.target64 && srcTy === targetW → aliasName` 与 `allowCompanion` 伴随映射逻辑。
   - **32/64 位锚定校验**：
     - `usize.widening_mul`（64 位 `(u64, u64)` / 32 位 `(u32, u32)` 锚定 `(u64, u64)`）→ 均映射为 `(usize, usize)`；
     - `usize.carrying_add` / `borrowing_sub` → 形参 `(usize, bool)`，返回 `(usize, bool)`；
     - `usize.overflowing_shl` / `shr`（32 位 `srcTy = "u32"`, `anchor64Ty = "u32"`）→ 形参严格保持 **`u32`**（绝不误换为 `usize`），返回 `(usize, bool)`；
     - `isize.overflowing_{add,sub,mul,neg,shl,shr,abs}` → 32/64 位返回均为 `(isize, bool)`，移位形参保持 `u32`。
2. **`compiler/src/sema/builtin_index.ts:343-357`（`rewriteAliasTypeExpr` AST 结构递归）**：
   - 现行实现先 `printType(te)` 再把映射结果硬包进 `TypeName` 或 `TypeNullable(TypeName)`——若 `te` 为 `TypeTuple([u64, u64])`，直接调 `mapTargetAliasType` 会造出非法节点 `TypeName(path: ["(usize, usize)"])`！
   - 改为按 `te.kind` 结构递归：
     - `case "TypeTuple"`：逐项递归 `rewriteAliasTypeExpr(item, aliasName, allowCompanion)`；若有任意项变化，返回冻结新 `TypeTuple`；
     - `case "TypeNullable"`：递归 `te.inner`；若变化，返回冻结新 `TypeNullable`；
     - `case "TypeName"`（`path.length === 1 && segArgs[0].length === 0`）：调用 `mapTargetAliasType(printed, printed, aliasName, targetAliases, allowCompanion, 64)`，变化时构造冻结 `TypeName`；
     - 其余节点类型返回 `te`（**FC-2**：若对未处理 AST 节点调用 `mapTargetAliasType` 结果不等于 `printed`，抛内部错误失败关闭）。
3. **`compiler/src/sema/builtins.ts`**：已通过 `parseCoreTypeStr:132-143`（`wrappedInParens` + `splitTopLevel`）完整解析 `(T0, T1)` 为 `CoreType { kind: "tuple", items }`，无需改动。

### 2.2 静态验证层：`verify/decl_check/` 核验结论

逐文件核查现有实现后确认，类型集元组返回在 `verify/decl_check/` 中已具单一定义处：
- `type_utils.ts:298-300`（`coreToTypeExpr`）已递归支持 `CoreType.tuple → TypeTuple`；
- `bounds.ts:1038`（`substCand`）已递归支持 `TypeTuple` 将各分量中与候选 `cand` 等价的类型替换为类型形参 `T`；
- `call_sig.ts:1292-1295`（`sigTypeSame`）与 `call_sig.ts:1322-1342`（`unifyTypeSetSlot`）已递归支持 `TypeTuple`：
  - `<T: UnsignedInt>` 调 `widening_mul`：`rawRets = [(u8,u8)..(u64,u64)]` → `subs = [(T,T)..(T,T)]` → `mode: "self"` → 返回 `(T, T)`；
  - `<T: Int>` 调 `overflowing_shl(self, rhs: u32)`：`params[0]` 的 `subs` 在 `cand=u32` 处为 `T`、其余为 `u32`，自然回退至 `concs = [u32..u32]` 的 `mode: "concrete"` 返回 `u32`；返回 `rawRets = [(i8,bool)..(u64,bool)]` → `subs = [(T,bool)..]` → 返回 `(T, bool)`；
  - `<T: Int>` 调 `widening_mul` 或 `overflowing_abs`：`builtins.every(b => b !== undefined)` 为假，由 `member_access.ts:242-246` 稳定报 **`E0339`**；
  - 对有符号定宽整数调 `widening_mul` 或无符号定宽整数调 `overflowing_abs`：由 `member_access.ts:270+` 报 **`E0339`**；
- `call_sig.ts:1681-1684`（`memberTyOf`）已支持 `TypeTuple` 的 `.p0`/`.p1` 投影，推导 `p.p0: T`、`p.p1: T | bool`。
- **结论**：`verify/decl_check/` 无需补丁式改动；实施阶段用 `C-01`–`C-08` 及 `<T: UnsignedInt>`/`<T: SignedInt>`/`<T: Int>`/`<T: Float>` 完整语料实测锁定零 `E0345` 误报与精准 `E0339` 拦截。

### 2.3 参考后端：`backend/js/gen.ts` 联动加固（按验收线核对口径收紧）

1. **`gen.ts:5710-5722`（`exprTypeSetParam` `--unchecked` 回退，确定修改）**：
   - 现行 `allFixedNonSelf` 仅判断 `bm.sig.ret.kind === "name"`，导致 `--unchecked` 下无 `e.ty` 时对返回 `CoreType.tuple` 的 `a.widening_mul(b)` / `a.overflowing_add(b)` 误把结果表达式归为类型集形参 `T`；
   - 改为 `allNonSelfRet`：凡 `bm.sig.ret === null || bm.sig.ret.kind !== "name" || (bm.sig.ret.name !== cand.head && bm.sig.ret.name !== "Self")`，均返回 `null`（不误当标量 `T` 做 `coerce`）。
2. **`gen.ts:4031-4047`（`declareMatches` 元组/模式解构元数据传播，按先红原则有条件触发）**：
   - 因 `declareMatches` 为 `match`、`if is`、`for`、`val` 解构等全部模式绑定共用，影响面大；按验收线口径执行**严格先红门槛**：
     - 实施期先编写 `jrt` 探针（覆盖 checked 与 `--unchecked` 下 `val (lo, hi): (T, T) = a.widening_mul(b)` 后调 `lo.reverse_bits()`、`lo + hi` 与 `val (r, ov): (f32, bool) = ...` 后调 `r.mul_add(...)`）；
     - **只有能跑出明确红用例证明确有需要时才改 `declareMatches`**，且登记范围严格限定为 `n.ty` 为标量、裸类型集形参或裸类型形参的绑定，并经 `E16` 与 `E50` 全量确认既有程序零行为漂移；
     - **若跑不出红用例，则绝不触碰 `declareMatches`**。
3. **已有机制复核**：
   - `gen.ts:1501-1513`（`slotTyCode`）已支持含类型形参的元组：`(T, T)` 发射 `` `(${(__td0?.name ?? null) ?? "_"}, ${(__td0?.name ?? null) ?? "_"})` ``，`(T, bool)` 发射 `` `(${(__td0?.name ?? null) ?? "_"}, ${"bool" ?? "_"})` ``，与 `jrt.ts:7640` `coerceTupleRec` 无缝对接；
   - `gen.ts:6398-6419`（`emitTypeSetSwitch` → `rt.callForType`）与 `jrt.ts:9145`（`typeName === "f32" ? "f32" : undefined`）已覆盖 `<T: Float>` 的 `f32`/`f64` 精度分派与 `<T: UnsignedInt>`/`<T: Int>` 分派。

### 2.4 共用降级层与 C99 后端：`lower/mono.ts` / `lower/layout.ts` / `c99/emit_builtin.ts`

- 核查 `backend/lower/mono.ts` 与 `backend/lower/layout.ts:656-681`：`TypeTuple` 在单态化后由 `ctx.substType(e.ty)` 展开 `T → u64/usize/i32/...`，再经 `ctx.lowerLayout(resTy)` 生成确定性 C 结构体 `typedef struct { ... p0; ... p1; } jn_tup_...;`（32/64 位下 `usize` 自动对应 `uint32_t` / `uint64_t`），`emit_pat.ts` 与 `emit_expr.ts` 字段投影 `.p0`/`.p1` 均已原生消费该结构体，**`mono.ts` 与 `layout.ts` 无需新增特判**；
- 在 `backend/c99/emit_builtin.ts` 中，所有返回二元组的方法统一仿照既有 `split_at_mut`（`:786-797`）通过 `const tupDesc = ctx.lowerLayout(resTy)` 取 `f0 = tupDesc.fields?.[0]?.cFieldName ?? "p0"`、`f1 = tupDesc.fields?.[1]?.cFieldName ?? "p1"` 构造局部变量 `${tupDesc.cTypeName} ${out}; ${out}.${f0} = ...; ${out}.${f1} = ...; return out;`（并加 **FC-9**：若 `resTy.kind !== "TypeTuple"` 或 `tupDesc.fields.length !== 2` 抛 `C99CodegenError` 失败关闭）。

---

## 3. 改什么（③ `jrt.ts` 精确 IEEE 754 `fma` / `round_ties_even` 证明与整数原语实现）

### 3.1 `ieeeFma(x0, a0, b0, isF32)` 基于 `BigInt` 的精确单次舍入算法与正确性证明

**格式参数**：
- `f64`（binary64）：精度 $p = 53$，阶码偏置 $B = 1023$，$e_{\min} = -1022$，$e_{\max} = 1023$，满阶码 $E_{\text{inf}} = 2047$，最小次正规位权 $q_{\min} = e_{\min} - (p - 1) = -1074$；
- `f32`（binary32）：精度 $p = 24$，阶码偏置 $B = 127$，$e_{\min} = -126$，$e_{\max} = 127$，满阶码 $E_{\text{inf}} = 255$，最小次正规位权 $q_{\min} = -149$。

**算法步骤**：
1. **位级解包**：若 `isF32` 先 `Math.fround` 窄化三个输入；用局部 `DataView` 解包每个输入为 `(sign: 0|1, expField: number, frac: bigint)`，零模块级可变状态。
2. **IEEE 754-2008 §7.2 / C99 `fma` 特殊值短路（严格按序）**：
   - 无效乘积 `(x.isZero && a.isInf) || (x.isInf && a.isZero)` → 返回 `NaN`（含 `b` 为 `NaN` 或有限值或无穷）；
   - 任一输入 `isNaN` → 返回 `NaN`；
   - 令 `prodSign = x.sign ^ a.sign`：若 `x.isInf || a.isInf`，当 `b.isInf && b.sign !== prodSign` 返回 `NaN`，否则返回 `prodSign ? -Infinity : Infinity`；
   - 若 `b.isInf` → 返回 `b.sign ? -Infinity : Infinity`；
   - 若 `x.isZero || a.isZero`：若 `b.isZero`，按 IEEE 754 `roundTiesToEven` 零符号规则仅当 `prodSign === 1 && b.sign === 1` 返回 `-0.0`，其余返回 `+0.0`；否则返回 `b`。
3. **二进有理精确表示（零舍入、零截断）**：
   - 对非零有限数 $u$：次正规（`expField === 0`）取 $m_u = \text{frac}_u$、$q_u = q_{\min}$；正规（`expField > 0`）取 $m_u = (1\text{n} \ll (p - 1)) | \text{frac}_u$、$q_u = (\text{expField} - B) - (p - 1)$。精确值 $u = (-1)^{s_u} m_u 2^{q_u}$；
   - 精确乘积：$s_P = s_x \oplus s_a$，$m_P = m_x \cdot m_a$（精确 `BigInt`，至多 $2p$ 位），$q_P = q_x + q_a \in [-2148, 1942]$（`f64`）或 $[-298, 208]$（`f32`）；
   - 若 `b.isZero`，取公共位权 $q = q_P$、`total = s_P ? -m_P : m_P`；否则取 $q = \min(q_P, q_b)$，计算：
     $$\text{total} = (-1)^{s_P}(m_P \ll (q_P - q)) + (-1)^{s_b}(m_b \ll (q_b - q))$$
   - **上界证明**：最大位差 $\max|q_P - q_b| \le 1942 - (-1074) = 3016$ 或 $971 - (-2148) = 3119$，`total` 位长恒 $\le 3225$ 位（约 404 字节），无须近似截断或手工维护对齐粘滞位，数学上 **100% 精确**；且即使 $x \cdot a > \text{MAX}$ 但被 $b$ 拉回有限域（如 `f64.MAX.mul_add(2.0, -f64.MAX) == f64.MAX`），也绝不提前上溢！
   - 若 `total === 0n`：两非零有限数精确抵消，按 IEEE 754 `roundTiesToEven` 恒返回 **`+0.0`**。
4. **单次 `roundTiesToEven` 舍入与重打包**：
   - `resSign = total < 0n ? 1 : 0`，`mag = total < 0n ? -total : total`，`bitLen = bigIntBitLength(mag)`（精确最高位长 $\ge 1$），最高位无偏阶码 $e = q + \text{bitLen} - 1$；
   - 目标最低位权：`targetQ = (e >= e_min) ? (e - (p - 1)) : q_min`；`shift = targetQ - q`；
   - 若 `shift <= 0`：精确表示，`sig = mag << BigInt(-shift)`；
   - 若 `shift > 0`：`quot = mag >> BigInt(shift)`、`half = 1n << BigInt(shift - 1)`、`rem = mag & ((1n << BigInt(shift)) - 1n)`，舍入进位当且仅当 `rem > half || (rem === half && (quot & 1n) === 1n)`，`sig = roundUp ? quot + 1n : quot`；
   - **进位与上下溢边界**：
     - 原属次正规范围（$e < e_{\min}$）：`sig === 0n` → 返回 `resSign ? -0.0 : +0.0`（保留负零下溢符号）；`sig === (1n << BigInt(p - 1))` → 进位升格最小正规数 `finalExp = 1, frac = 0n`；其余 `finalExp = 0, frac = sig`；
     - 原属正规范围（$e \ge e_{\min}$）：若 `sig === (1n << BigInt(p))`，则 `sig >>= 1n, e += 1`；若 $e > e_{\max}$ → 返回 `resSign ? -Infinity : Infinity`；其余 `finalExp = e + B, frac = sig & ((1n << BigInt(p - 1)) - 1n)`；
   - 经 `DataView` 按 IEEE 754 位域拼装返回 `number`。

### 3.2 `floatRoundTiesToEven(x0, isF32)` 算法证明

- 先窄化 `x = isF32 ? Math.fround(x0) : x0`；若 `!Number.isFinite(x) || x === 0` 原样返回（保留 `NaN`/`±Inf`/`±0.0`）；
- 取 `ax = Math.abs(x)`，大数阈值 `limit = isF32 ? 8388608 : 4503599627370496`（$2^{23}$ / $2^{52}$）：当 `ax >= limit` 时浮点间距 $\ge 1$，`x` 必已是精确整数，直接返回 `x`；
- 当 `0 < ax < limit`：`lo = Math.floor(ax)` 为 $[0, 2^{p-1}-1]$ 内精确整数，`diff = ax - lo` 在 $[0, 1)$ 内绝对精确（零双舍入误差）；
  - `diff < 0.5 → mag = lo`；`diff > 0.5 → mag = lo + 1`；`diff === 0.5 → mag = (lo % 2 === 0 ? lo : lo + 1)`；
- 按 `floatSignBit(x, isF32)` 还原符号：`res = neg ? -mag : mag`（`mag === 0 && neg` 时 `-0` 精确产出 `-0.0`），`isF32` 时经 `Math.fround(res)` 返回。与 C99 默认舍入模式下 `nearbyint`/`nearbyintf` 逐位一致。

### 3.3 `jrt.ts` 整数新增原语（组 2–4）

在 `compiler/runtime/jrt.ts:10183-10402` 的整数分派 `switch (name)` 中新增：
- **组 2（仅无符号，有符号抛 `TypeConfusion` —— FC-7）**：
  - `widening_mul`：`p = asUintN(bits, base.v) * asUintN(bits, bVal())` → `this.arr([this.int(asUintN(bits, p), w), this.int(p >> bits, w)], { fieldTys: [w, w] })`；
  - `carrying_add` / `borrowing_sub`：严格校验 `args[1]` 为 `typeof === "boolean"`（否则抛 `TypeConfusion` —— FC-7），精确计算和/差与进/借位布尔输出，返回 `this.arr([this.int(wrapped, w), flag], { fieldTys: [w, "bool"] })`；
- **组 3（全 10 整数）**：
  - `reverse_bits`：按 `bits` 位镜像反转 `asUintN(bits, base.v)` 后 `wrap(rev, w)` 返回 `this.int(..., w)`；
- **组 4（全 10 整数 + 有符号专属 `overflowing_abs`）**：
  - `overflowing_add` / `sub` / `mul`：用 `BigInt` 精确值 `s` 判 `ov = s < min || s > max`，返回 `this.arr([this.int(wrap(s, w), w), ov], { fieldTys: [w, "bool"] })`；
  - `overflowing_neg`：有符号 `ov = base.v === min`，无符号 `ov = base.v !== 0n`，结果 `wrap(-base.v, w)`；
  - `overflowing_shl` / `shr`：`n = bVal()`，`ov = n < 0n || n >= bits`，`s = n & (bits - 1n)`，返回 `(wrappedShift, ov)`；
  - `overflowing_abs`：无符号抛 `TypeConfusion`（FC-7）；有符号 `ov = base.v === min`，结果 `wrap(base.v < 0n ? -base.v : base.v, w)`。

---

## 4. 改什么（④ C99 单一定义处收口：`runtime/c99/rt_core.h` + `emit_decl.ts` 清理 + `emit_builtin.ts` 真化 + §4.3 连带修复）

### 4.1 单一定义处裁定与 `emit_decl.ts` 冲突/死代码清理

**确立 `runtime/c99/rt_core.h`（第 7 节 `RT-Arith`）为全部标量位运算与受检/溢出/全宽算术内联原语的唯一定义处**（`RT-05` 为 `rt_stack.h` 旁路帧栈占用编号，改用不冲突标签 **`RT-Arith`（P-42）**，并同步更新 `runtime/c99/rt_core.h:5` 文件头覆盖范围注释为 `RT-01 / RT-02 / RT-03 / RT-04 / RT-12a / RT-Arith (P-42)`）。

同步清理 `compiler/src/backend/c99/emit_decl.ts`（`renderRuntimePrelude`）消除同名冲突与双定义：
1. **删除 `emit_decl.ts:215-234`** 的 5 个无调用者旧软件循环辅助函数：`__jn_popcount64`（与 `rt_core.h` 同名且返回类型冲突）、`__jn_clz_n`、`__jn_ctz_n`、`__jn_rotl_n`、`__jn_rotr_n`；
2. **删除 `emit_decl.ts:393-417`** 的 6 个 64 位受检算术辅助函数：`__jn_s64_add_checked`、`__jn_s64_sub_checked`、`__jn_s64_mul_checked`、`__jn_u64_add_checked`、`__jn_u64_sub_checked`、`__jn_u64_mul_checked`；
   - 其中 `add`/`sub` 4 处全仓零调用；
   - `emit_builtin.ts` 中既有调用 `__jn_s64_mul_checked` / `__jn_u64_mul_checked` 的全部 4 处（`saturating_mul` L1369/L1378、`checked_mul` L1453/L1457）全部改走 `rt_core.h` 的 `!__jn_ovf_mul_i64` / `!__jn_ovf_mul_u64`，确保全仓仅保留**一套**溢出判定定义处；
3. **`emit_decl.ts:60-180` 保留说明**：其中 `__jn_{add,sub,mul,div,rem,neg,shl,shr}_*` 是 `emit_expr.ts` 普通二元/一元恐慌运算符（`+`/`-`/`*`/`/`/`%`/`<<`/`>>`）的唯一原语定义处，不含位计数/软件循环，本单保持不动（`__jn_{wrap,sat}_*` 亦无循环且不与 `rt_core.h` 重名，保持不动）。

### 4.2 `runtime/c99/rt_core.h` 新增第 7 节 `RT-Arith` 零 UB 硬件标量算术内联原语

**编译兼容与警告硬红线**：
- 条件编译统一采用两层安全守卫：
  - 编译器硬件内建：`#if (defined(__GNUC__) || defined(__clang__)) && !defined(JN_FORCE_PORTABLE_ARITH)`；
  - `__has_builtin` 探测：**必须先外层 `#if defined(__has_builtin)` 再内层 `#if __has_builtin(...)`**，严禁单行混写，兼容老版本 GCC；
  - 128 位无符号整数：`#if defined(__SIZEOF_INT128__) && !defined(JN_FORCE_PORTABLE_ARITH)`；
- **纯整数禁浮点 `a*b+c` 红线**：`rt_core.h` 新增代码严格仅含整数位运算与溢出/全宽原语，**严禁**出现任何浮点 `a * b + c` 单表达式（浮点 `mul_add`/`round_ties_even` 仅由 `emit_builtin.ts` 直接调用 `<math.h>` 的 `fma`/`fmaf`/`nearbyint`/`nearbyintf`）；
- **零告警硬门禁**：硬件路径与 `-DJN_FORCE_PORTABLE_ARITH=1` 便携回退路径均须在 `E48` `prod_all` 档（`-std=c11 -Werror -Wall -Wextra`）下 **0 告警通过**（Clang + GCC 双编译器）。

| 辅助函数族 | GCC / Clang 硬件指令路径 | ISO C99 无 UB 回退路径（`#else`） | 防 UB 要点 |
| :--- | :--- | :--- | :--- |
| `__jn_popcount32/64` | `__builtin_popcount((unsigned int)v)` / `__builtin_popcountll((unsigned long long)v)` | 5 步 SWAR 无分支掩码计数 | 返回 `uint32_t`；8/16 位先零扩展至 `uint32_t`；`_Static_assert(sizeof(unsigned int) >= 4, ...)` |
| `__jn_clz8/16/32/64` | **`if (v == 0u) return N;`** 后调用 `__builtin_clz` 减 `(uint32_t)(sizeof(unsigned int)*8u - N)` / `__builtin_clzll` 减 `(uint32_t)(sizeof(unsigned long long)*8u - 64u)` | $O(\log N)$ 分治移位计数（无 64 步循环） | **严禁对 `0` 调 `__builtin_clz*`**；`leading_ones` 传 `(uintN_t)(~(uintN_t)v)`，`v == ALL_1` 时转为 `0` 同样命中短路 |
| `__jn_ctz8/16/32/64` | **`if (v == 0u) return N;`** 后调用 `__builtin_ctz` / `__builtin_ctzll` | $O(\log N)$ 分治移位计数（无 64 步循环） | **严禁对 `0` 调 `__builtin_ctz*`**；`trailing_ones` 同理传 `(uintN_t)(~(uintN_t)v)` |
| `__jn_bswap16/32/64` | `__builtin_bswap16` / `32` / `64` | 常量掩码移位重组 | 仅 16/32/64 位无符号输入 |
| `__jn_rotl{8,16,32,64}`<br>`__jn_rotr{8,16,32,64}` | 嵌套 `#if defined(__has_builtin)` + `__has_builtin(__builtin_rotateleft*)` 直调 Clang `__builtin_rotate*`；GCC 与 ISO C99 统一无分支掩码移位：`s = n & (N-1u); r = (0u - s) & (N-1u);` | 同无分支掩码移位 | 8/16 位先转 `(uint32_t)v` 再移位，消除有符号 `int` 提升；`s == 0` 时 `r == 0`，移位量恒在 `[0, N-1]`，零 UB 且 GCC `-O2` 直接折叠为 `ROL`/`ROR` |
| `__jn_bitreverse{8,16,32,64}` | 嵌套 `#if defined(__has_builtin)` + `__has_builtin(__builtin_bitreverse*)` 直调 Clang `__builtin_bitreverse{8,16,32,64}`（ARM64 单条 `RBIT`） | 常数时间 $O(1)$ 无分支分治位掩码（16/32/64 位先 `__jn_bswap*` 再做 4/2/1 掩码交换） | 零循环、零分支、无符号位运算 |
| `__jn_u64_widening_mul(a, b, *out_hi)` | `#if defined(__SIZEOF_INT128__) && !defined(JN_FORCE_PORTABLE_ARITH)`：`__extension__ unsigned __int128 p = ((__extension__ unsigned __int128)a) * ((__extension__ unsigned __int128)b); *out_hi = (uint64_t)(p >> 64u); return (uint64_t)p;` | 32×32→64 四乘拼装（`a_lo/a_hi × b_lo/b_hi`，`mid <= 3*(2^32-1) < 2^34`、`*out_hi <= 2^64-1`，数学证明零溢出） | 32 位目标无 `__int128` 时无缝切换；`__extension__` 消除 `-Wpedantic` 告警 |
| `__jn_ovf_{add,sub,mul}_{i8,i16,i32,i64,u8,u16,u32,u64}` | 直接调用 `__builtin_{add,sub,mul}_overflow(a, b, out)` | 零 UB 标准 C99 实现：通过无符号运算写回绕值 `*out`，按有/无符号数学边界判定溢出（`u64` 乘复用 `__jn_u64_widening_mul`，`i64` 乘用安全除法边界检查） | 返回 `bool`（溢出标志）并恒写入 2 补码回绕值 `*out`；`checked_*`、`overflowing_*` 与 `saturating_mul`(64 位) 全部共用此单一定义处 |
| `__jn_carrying_add_{u8,u16,u32,u64}`<br>`__jn_borrowing_sub_{u8,u16,u32,u64}` | 两步 `__builtin_{add,sub}_overflow` 组合 `c1 \|\| c2` / `b1 \|\| b2` | 无符号模加/减比较 `r1 < a` / `a < b` 组合两步进借位 | 严格处理 `MAX + MAX + true -> (MAX, true)` 与 `0 - 0 - true -> (MAX, true)` |

### 4.3 `compiler/src/backend/c99/emit_builtin.ts` 升级、新增发射与 §4.3 连带修复

1. **既有位运算与受检/饱和算术升级**（`emit_builtin.ts:1369/1378` 及 `:1439-1541`）：
   - `saturating_mul`（64 位 `L1369/L1378`）与 `checked_{add,sub,mul}` → 统一调用 `__jn_ovf_{add,sub,mul}_${tag}(a, b, &__r)`（按 `signed` + `bits` 取 `tag ∈ {i8..i64, u8..u64}`，自动覆盖 32/64 位 `isize`/`usize`）；
   - `count_ones` / `count_zeros` → `(jn_isize_t)__jn_popcount{32,64}(...)`；
   - `leading_zeros` / `leading_ones` → `(jn_isize_t)__jn_clz{8,16,32,64}(...)`（`leading_ones` 传 `(${uT})(~(${uT})${v})`）；
   - `trailing_zeros` / `trailing_ones` → `(jn_isize_t)__jn_ctz{8,16,32,64}(...)`；
   - `swap_bytes` → `(${cT})__jn_bswap{16,32,64}((${uT})(${recvExpr}))`；
   - `rotate_left` / `rotate_right` → `(${cT})__jn_rot{l,r}{8,16,32,64}((${uT})(${recvExpr}), (uint32_t)(${args[0].expr}))`。
2. **新增 4 组原语发射**：
   - `emitFloatMethod`：`mul_add` → `fma${suf}((${cT})(${recvExpr}), (${cT})(${args[0].expr}), (${cT})(${args[1].expr}))`；`round_ties_even` → `nearbyint${suf}((${cT})(${recvExpr}))`（`<math.h>` 与 `-lm` 均已就绪）；
   - `emitIntMethod`：
     - `widening_mul`（若 `signed` 失败关闭返回 `null`）：`u8`/`u16`/`u32` 宽乘拆 `(lo, hi)`，`u64`（含 64 位 `usize`）调 `__jn_u64_widening_mul(a, b, &__hi)`，装入 `tupDesc`（`.p0 = lo, .p1 = hi`）；
     - `carrying_add` / `borrowing_sub`（若 `signed` 返回 `null`）：调 `__jn_carrying_add_u${bits}` / `__jn_borrowing_sub_u${bits}`，装入 `tupDesc`；
     - `reverse_bits`：`(${cT})__jn_bitreverse${bits}((${uT})(${recvExpr}))`；
     - `overflowing_{add,sub,mul}`：调 `__jn_ovf_{add,sub,mul}_${tag}(a, b, &__r)` 装入 `tupDesc`；
     - `overflowing_neg`：有符号 `ov = (a == lim.min)`、无符号 `ov = (a != 0)`，回绕值 `(${cT})((${uT})0u - (${uT})a)`，零有符号溢出 UB；
     - `overflowing_abs`（若 `!signed` 返回 `null`）：`ov = (a == lim.min)`，`r = (a < 0 ? (${cT})((${uT})0u - (${uT})a) : a)`，零有符号溢出 UB；
     - `overflowing_shl` / `overflowing_shr`：`uint32_t raw_s = (uint32_t)(args[0].expr); bool ov = (raw_s >= bits); uint32_t s = raw_s & (bits - 1u);`，左移（8/16 位经 `(uint32_t)(uT)a << s` 防提升 UB）、右移（有符号严格对齐 `emit_decl.ts:107`：`(${cT})(~((${uT})(~(${uT})${a}) >> (unsigned)${s}))`）。
3. **第 0 步显式连带修复项（已获验收线确认，满足 `implementation_sop.md §4.3` 全部 4 项门槛）**：
   - 触点：`compiler/src/backend/c99/emit_builtin.ts:1296`（`wrapping_shr`）与 `:1431`（`checked_shr`）；
   - 修法：对齐 `emit_decl.ts:107` 与新增 `overflowing_shr`，补内层 `(${uT})` 强转为 `(${cT})(~((${uT})(~(${uT})${a}) >> (unsigned)${s}))`；
   - 验证：`E50` 明确覆盖 `i8` 与 `i16` 负数的 `wrapping_shr`/`checked_shr`/`overflowing_shr`。

---

## 5. 全链路触点矩阵与检索命令（核对唯一定义处与无平行状态表）

### 5.1 可复现检索命令（不依赖 `.git`，适用于导出副本）

```bash
# 命令 A：检索全仓消费内建方法表 / target_alias 的源码文件
grep -rlE "BUILTIN_METHODS|BASE_BUILTIN_INDEX|BUILTIN_TARGET_ALIASES|mapTargetAliasType|expandTargetAliasMethodSig" compiler/src/ | sort

# 命令 B：检索全仓硬编码标量方法名（位运算/受检算术/浮点舍入）的源码文件
grep -rlE "\b(leading_zeros|trailing_zeros|count_ones|swap_bytes|rotate_left|checked_add|unsigned_abs|round)\b" compiler/src/ compiler/runtime/ | sort

# 命令 C：检索全仓既有语料/库/基准/规范是否出现本次新增 13 个方法名（用于 impact-predict）
grep -rnE "\b(mul_add|round_ties_even|widening_mul|carrying_add|borrowing_sub|reverse_bits|overflowing_add|overflowing_sub|overflowing_mul|overflowing_neg|overflowing_shl|overflowing_shr|overflowing_abs)\b" compiler/ library/ benchmarks/ docs/design/specs/reference/ docs/design/specs/tests/

# 命令 D：检索 C99 后端窄无符号位反右移整提升风险点
grep -rnE "~\(\(~" compiler/src/backend/c99/

# 命令 E：检索全仓 C99 标量位运算与受检/溢出/饱和辅助函数名定义与调用点
grep -rnE "__jn_(popcount|clz|ctz|rot|bswap|bitreverse|ovf|carrying|borrowing|[su]64_(add|sub|mul)_checked|sat_mul|u64_widening_mul)" compiler/src/ runtime/c99/
```

命令 C 实测仅命中已归档的 `library/archive/v2.0_std/`（只读归档目录），现行代码与语料 **0 命中**；命令 E 实测命中 `compiler/src/backend/c99/emit_builtin.ts`（4 处）与 `compiler/src/backend/c99/emit_decl.ts`（13 处定义），`runtime/c99/` 当前 **0 命中**。

### 5.2 全流水线逐文件触点矩阵（覆盖命令 A + B + D + E 全部命中文件）

| 流水线阶段 | 文件路径 | 改 / 不改 | 依据与说明 |
| :--- | :--- | :-: | :--- |
| **真值源与规范** | `library/builtin/scalars.jni` | **改** | 新增 4 组 76 处方法文档表行与 `impl` 声明 |
| **真值源与规范** | `docs/design/specs/reference/02_type_system.md` | **改** | §1.3 同步补写 4 组标量原语语义 |
| **真值源与规范** | `docs/design/specs/reference/17_builtins_registry.md` | **生成** | `builtin-sync` 自动刷新（564 → 640 方法），禁手改 |
| **真值源与规范** | `docs/design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md` | **改** | 状态行更新为“已实施，待独立验收” |
| **1. 前端** | `compiler/src/frontend/ast_printer.ts` | **不改** | 仅命中 `round` 字面注释/测试无关；元组打印已支持 `(T0, T1)` |
| **3. 中立 `sema/`** | `compiler/src/sema/builtin_target_alias.ts` | **改** | 扩展 `mapTargetAliasType` 递归处理元组 `(T0, T1)` 与可空（64 位锚定，FC-1） |
| **3. 中立 `sema/`** | `compiler/src/sema/builtin_index.ts` | **改** | 扩展 `rewriteAliasTypeExpr` 对 `TypeTuple`/`TypeNullable`/`TypeName` 结构递归（FC-2） |
| **3. 中立 `sema/`** | `compiler/src/sema/builtins.gen.ts` / `builtins_ast.gen.ts` | **生成** | `builtin-sync` 自动刷新，禁手改 |
| **3. 中立 `sema/`** | `compiler/src/sema/builtin_sync.ts` | **不改** | 已通过 `expandTargetAliasMethodSig` 调用单一定义处，`FIXED_WIDTH_ONLY_METHODS` 不排除新方法，`parseReturnCell` 直接透传具体元组 |
| **3. 中立 `sema/`** | `compiler/src/sema/builtins.ts` | **不改** | `parseCoreTypeStr:132-143` 已解析 `(T0, T1)` 为 `CoreType.tuple` |
| **3. 中立 `sema/`** | `compiler/src/sema/bound_alias.ts` / `drop_eff.ts` / `type_subst.ts` | **不改** | 仅读 `traitSupertraits` / `decls.{structs,enums}`，不涉及标量新方法 |
| **4. 静态验证 `verify/`** | `compiler/src/verify/decl_check/{bounds,call_sig,check,context,decl_index,member_access,solver,synth,type_utils}.ts` | **不改** | 已核验 `coreToTypeExpr`/`substCand`/`sigTypeSame`/`unifyTypeSetSlot`/`memberTyOf` 全部原生支持 `TypeTuple`，且 `member_access` 对有符号 `widening_mul` / 无符号 `overflowing_abs` 报 `E0339` |
| **4. 静态验证 `verify/`** | `compiler/src/verify/arena/arena_typing.ts` / `gc/{gc_typing,gc_ownership}.ts` / `effect_inferencer.ts` | **不改** | 仅查域方法与 `DropEff`，本次均为纯值标量方法（$\varepsilon = \emptyset$，`TrivialCopy`） |
| **4. 静态验证 `verify/`** | `compiler/src/verify/borrow_cfg/types.ts` | **不改** | 经 `BUILTIN_METHODS` 读取纯值方法签名，已支持 `CoreType.tuple` |
| **4. 静态验证 `verify/`** | `compiler/src/verify/ownership/context.ts`（及 `ownership/`、`ownership_checker.ts`、`borrow_cfg/build.ts`） | **绝不改** | 并行批零冲突红线；新方法均只读 `self` 返回 `TrivialCopy` 标量/元组，不涉及独占切片或移动 |
| **5. 共用降级 `lower/`** | `compiler/src/backend/lower/{mono,layout,abi,cleanup,gc_*}.ts` | **不改** | `mono.ts` 与 `layout.ts:656` 已原生支持单态化二元组结构体 `(T, T)` / `(T, bool)` |
| **6. 参考后端 `js/` + `jrt`** | `compiler/src/backend/js/gen.ts` | **改** | `exprTypeSetParam:5710` 排除元组返回；`declareMatches:4031` 按先红原则仅在可复现红用例时针对标量/裸形参补充登记（否则不改） |
| **6. 参考后端 `js/` + `jrt`** | `compiler/runtime/jrt.ts` | **改** | 新增 `BigInt` 精确 `ieeeFma`、`floatRoundTiesToEven` 及组 2–4 整数原语（严格 `TypeConfusion` 防线） |
| **6. C99 后端与运行时** | `runtime/c99/rt_core.h` | **改** | 更新文件头注释并新增第 7 节 `RT-Arith (P-42)` `static inline` 硬件标量算术原语（唯一定义处，含 `JN_FORCE_PORTABLE_ARITH` 回退与嵌套 `__has_builtin` 守卫） |
| **6. C99 后端与运行时** | `compiler/src/backend/c99/emit_decl.ts` | **改** | **删去** `L215-L234` 5 个无调用者位循环辅助（消除 `__jn_popcount64` 重定义冲突与死循环）及 `L393-L417` 6 个 `__jn_{s,u}64_{add,sub,mul}_checked`（全部溢出检测归一至 `rt_core.h` `__jn_ovf_*`）；`L60-L180` 运算符恐慌原语保持不动 |
| **6. C99 后端与运行时** | `compiler/src/backend/c99/emit_builtin.ts` | **改** | 升级既有位运算/`checked_{add,sub,mul}`/`saturating_mul`(64 位) 为 `rt_core.h` 硬件内建、发射新增 4 组原语、连带修复 `:1296`/`:1431` 窄负整数右移整提升 bug |
| **6. C99 后端与运行时** | `compiler/src/backend/c99/emit_stmt.ts` | **不改** | 仅查 `BUILTIN_METHODS.get(...)?.isIter`，不涉非迭代标量方法 |
| **测试与门禁** | `compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/builtins/run_tests.ts`、`compiler/tests/spec_corpus/`、`runtime/c99/tests/test_rt_core.c`、`compiler/tests/c99_rt/run_tests.ts`、`compiler/tests/lower/c99_abi_lower_tests.ts`、`compiler/tools/c99_diff.ts` | **改** | 按 §7 补齐 `E9`/`E16`/`E48`/`E49`/`E50` 全量正反例、极值网格、`-ffp-contract` 对照探针与双路径验证 |

- **单一定义处与平行实现收口确认**：删除 `emit_decl.ts:215-234` 与 `L393-L417` 后，全仓标量位运算与溢出/全宽算术内联原语**唯一定义于 `runtime/c99/rt_core.h`（`RT-Arith` 节）**，消除原有 `emit_decl.ts` 与 `emit_builtin.ts` 的双套实现及 `__jn_popcount64` 符号冲突；`builtin_target_alias.ts` 保持为 32/64 位别名映射单一定义处；无新增平行表、无新增模块级可变状态（`E37` 安全）。

---

## 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点与运行期边界系统清点）

| 编号 | 触点 / 消费点 | 失败关闭规则（禁止静默降级或滑入 UB） | 预期行为 / 诊断或断言 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `sema/builtin_target_alias.ts` (`mapTargetAliasType`) | 仅一侧为元组或元组 arity 不一致时禁止静默返回原串；32 位下移位形参 `u32`（`anchor64 = "u32"`）严禁误映射为 `usize` | 形状失配直接抛 `Error`；32/64 位 `usize.overflowing_shl/shr` 参数恒为 `u32` |
| **FC-2** | `sema/builtin_index.ts` (`rewriteAliasTypeExpr`) | 必须按 `TypeTuple`/`TypeNullable`/`TypeName` 结构递归重写 AST，严禁将元组字符串包装为 `TypeName`；若遇未覆盖 AST 节点但 `mapTargetAliasType` 发生改写则立即抛错 | `BASE_BUILTIN_INDEX.methods.usize` 中 `widening_mul` 返回真实 `TypeTuple([usize, usize])`；异常节点抛 `Error` |
| **FC-3** | `verify/decl_check/member_access.ts`（具体标量与类型集调用点） | 有符号整数（`i8..i64`/`isize`/`<T: SignedInt>`/`<T: Int>`）调 `widening_mul`/`carrying_add`/`borrowing_sub` 必须静态拒绝；无符号整数（`u8..u64`/`usize`/`<T: UnsignedInt>`/`<T: Int>`）调 `overflowing_abs` 必须静态拒绝 | 统一报 `E0339_UNKNOWN_MEMBER_OR_METHOD` |
| **FC-4** | `verify/decl_check/call_sig.ts`（类型集消费点：直接返回、变量标注、`.p0`/`.p1` 投影、`val (lo, hi)` 模式解构） | `<T: UnsignedInt>`/`<T: Int>`/`<T: SignedInt>`/`<T: Float>` 内调用 4 组方法后，元组分量里的候选类型必须一致归约为 `T`（固定 `bool`/`u32` 保持具体类型），禁止滑入 `OPAQUE` 或误报 `E0345` | `val (lo, hi): (T, T) = a.widening_mul(b)`、`val (r, ov): (T, bool) = a.overflowing_shl(1)` 等零诊断通过，且错误类型标注（如 `(u8, bool)`）仍报 `E0345` |
| **FC-5** | `backend/js/gen.ts` (`exprTypeSetParam` & 有条件的 `declareMatches`) | 返回元组的内建方法在 `--unchecked` 下绝不归为标量类型集形参 `T`；`declareMatches` 先写 `jrt` 探针验证，仅在跑出红用例时对标量/裸形参补充登记（并跑全量 `E16`/`E50` 确认无副作用），跑不出红用例则保持不动 | checked 与 `--unchecked` 双模式零 `TypeConfusion` 错型强转 |
| **FC-6** | `compiler/runtime/jrt.ts` 与 `E50`（浮点 `mul_add` / `round_ties_even` 与非融合对照） | 非 `number` 跨族实参抛 `TypeConfusion`；`mul_add` 走 `BigInt` 精确单次舍入；`0 * Inf + b`、`Inf + (-Inf)` 必返 `NaN`；`round_ties_even(-0.5)`/`(-0.4)` 保留 `-0.0`；同时 `E50` 锁定普通 `(a * b) + (-1.0)` 在 Clang `-O2` 与 GCC 下同 `jrt` 一致得 `0.0`（不被 `-ffp-contract=on` 误融合），且 `rt_core.h` 新增代码严禁出现浮点 `a * b + c` 单表达式 | `mul_add`/`round_ties_even` 双端 **0 ULP 逐位一致**，普通 `(a*b)+(-1.0)` 双端同得 `0.0` |
| **FC-7** | `compiler/runtime/jrt.ts`（整数 4 组原语） | 有符号调 `widening_mul`/`carrying_add`/`borrowing_sub`、无符号调 `overflowing_abs`、非 `boolean` 进 `carry`/`borrow`、非 `IntV` 进整数形参一律抛 `TypeConfusion`；返回元组显式携带 `fieldTys: [w, w]` 或 `[w, "bool"]` | 绝不静默兜底 `0n`/`false`；元组槽位类型与 `coerceTupleRec` 严格对齐 |
| **FC-8** | `runtime/c99/rt_core.h`（`__jn_clz*` / `__jn_ctz*` 与 `__has_builtin` 便携守卫） | 调用 `__builtin_clz*` / `__builtin_ctz*` 前**必须**有 `if (v == 0u) return N;` 短路守卫；`leading_ones`/`trailing_ones` 对全 1 值取反得 `0` 同样经此守卫；所有 `__has_builtin(...)` 必须嵌套在 `#if defined(__has_builtin)` 内 | Clang & GCC + `-fsanitize=undefined` 在 `v == 0`/`MAX`/`-1` 下 **0 UBSan 报警**；`-std=c11 -Werror -Wall -Wextra` 双路径 0 告警 |
| **FC-9** | `backend/c99/emit_builtin.ts`（元组返回与符号守卫） | `widening_mul`/`carrying_add`/`borrowing_sub` 对有符号宿主、`overflowing_abs` 对无符号宿主返回 `null` 触发 `C99UnsupportedError`；元组返回必校验 `resTy.kind === "TypeTuple" && tupDesc.fields.length === 2`，否则抛 `C99CodegenError` | 绝不发射错位字段或静默丢弃高位/溢出标志 |
| **FC-10** | `runtime/c99/rt_core.h` & `emit_builtin.ts`（有符号最小负值与移位零 UB） | `iN.MIN.overflowing_neg()` / `overflowing_abs()` 一律经无符号补码减法计算，绝不执行 C 有符号 `-INT_MIN`；`i8`/`i16` 的 `wrapping_shr`/`checked_shr`/`overflowing_shr`（统一对齐 `emit_decl.ts:107`）与 `rotate_*` 绝不触发有符号 `int` 提升右移/左移 UB | Clang & GCC + `-fsanitize=undefined` 全 10 整数极值网格（含 `i8`/`i16` 负右移）**0 UBSan 报警** |
| **FC-11** | `runtime/c99/rt_core.h`（`__jn_u64_widening_mul` 与全部原语双路径等价） | 64 位 `__uint128_t` / `__builtin_*` 硬件路径与 `-DJN_FORCE_PORTABLE_ARITH=1` 便携回退路径（含 32 位 4 乘拼装）在 `E48` 下均通过 `-Werror -Wall -Wextra` + UBSan 且对同一全极值网格逐位等价 | 两种路径 0 告警、0 UBSan、产出 100% 相同结果 |
| **FC-12** | `--emit-c` 产物全范围核验（**含 `jn_common.c` / `renderRuntimePrelude` 前导段**与生成函数体） | 检查 `--emit-c` 生成的全部 `.c` 文件（包含 `jn_common.c` 前导段与业务模块 `.c`）：不得残留任何逐位 `while`/`for` 位计数或移位循环辅助函数（含原 `emit_decl.ts` 中无调用者的 `__jn_popcount64`/`__jn_clz_n`/`__jn_ctz_n`/`__jn_rotl_n`/`__jn_rotr_n` 以及旧 `__jn_{s,u}64_*_checked`），全部位运算与受检/溢出算术统一落到 `rt_core.h` `RT-Arith` 硬件内联原语 | `E49` 静态扫描生成的 `.c` 全文（含前导段）断言零软件逐位循环、零旧函数残留 |

---

## 7. 测试维度、Fuzz 规划与撤回变异计划

### 7.1 测试矩阵与门禁落点

1. **`E9`（`compiler/tests/runtime/jrt_tests.ts` 与 `compiler/tests/builtins/run_tests.ts`）**：
   - `target_alias` 32/64 位元组对称性单测：`usize.widening_mul -> (usize, usize)`、`carrying_add`/`borrowing_sub -> (usize, bool)`、`usize`/`isize.overflowing_{add,sub,mul,neg,shl,shr}`（重点锁 32 位 `shl`/`shr` 形参仍为 `u32`）、`isize.overflowing_abs -> (isize, bool)`、`isize`/`usize.reverse_bits`；
   - `BASE_BUILTIN_INDEX.methods.{isize,usize}` 预解析 AST `TypeTuple` 结构断言（锁 FC-2）；
   - `jrt` 独立探针：覆盖 `P-42` §4 `C-01`–`C-08`、FMA 边界（双舍入鉴别 `(1+ε)(1-ε)-1`、次正规进位升最小正规、负零下溢、中间乘积超 `MAX` 被 `b` 拉回有限域、`0*Inf`/`Inf-Inf`/`-0.0+-0.0`）、`round_ties_even`（`±0.5`/`±1.5`/`±2.5`/`±3.5`/`0.5-eps`/`-0.4`/`2^52`/`2^23`/`±Inf`/`NaN`）；以及 `declareMatches` 先红探针（若跑红则修并锁，跑不红则保留为回归正例而不改 `declareMatches`）。
2. **`E16`（`compiler/tests/spec_corpus/`）**：
   - 正例与单分支反例覆盖 `C-01`–`C-08`（单文件分离反例：`E0339` 分别测有符号 `widening_mul`、有符号 `carrying_add`、有符号 `borrowing_sub`、无符号 `overflowing_abs`、`<T: Int>` 调 `widening_mul`、`<T: Int>` 调 `overflowing_abs`；正例覆盖全 4 组与 `<T: UnsignedInt>`/`<T: SignedInt>`/`<T: Int>`/`<T: Float>` 含 `val (lo, hi): (T, T) = ...` 与 `usize`/`isize` 实例化，内置 `jrt` 实值断言）。
3. **`E48`（`runtime/c99/tests/test_rt_core.c` + `compiler/tests/c99_rt/run_tests.ts`）**：
   - 新增 `test_rt_core` 纯 C 单测覆盖 `RT-Arith` 全部硬件原语（含 `v == 0` 的 `clz`/`ctz`、`v == ALL_1` 的 `leading_ones`/`trailing_ones`、`bswap`、`rotl`/`rotr`、`bitreverse`、`__jn_u64_widening_mul`、`__jn_ovf_*`、`__jn_carrying_add_*`/`__jn_borrowing_sub_*`）；
   - 在 `compiler/tests/c99_rt/run_tests.ts` 硬件默认档与新增 `-DJN_FORCE_PORTABLE_ARITH=1` 便携回退档均在 `-std=c11 -Werror -Wall -Wextra` + UBSan 下跑绿，验证两路径 0 告警、0 UB、逐位等价。
4. **`E49`（`compiler/tests/lower/c99_abi_lower_tests.ts`）**：
   - 64 位与 `--target-bits=32` 的 `(usize, usize)` / `(usize, bool)` / `(isize, bool)` 单态化布局与 C 代码生成测试；
   - 扫描 `--emit-c` 全量生成的 `.c`（**含 `jn_common.c` 前导段**与模块 `.c`），断言 `leading_zeros`/`trailing_zeros`/`count_ones`/`swap_bytes`/`checked_add` 全部调用 `rt_core.h` 原语，且**零软件逐位循环**、零残留 `__jn_clz_n`/`__jn_ctz_n`/`__jn_rotl_n`/`__jn_rotr_n`/`__jn_{s,u}64_*_checked`（锁 FC-12）。
5. **`E50`（`compiler/tools/c99_diff.ts`）**：
   - 新增黄金差分用例覆盖 `C-01`–`C-08`、全 10 整数 × 2 浮点极值网格、FMA `f32`/`f64` 0 ULP 位模式对比（经 `.to_bits()` 逐位比对）、`round_ties_even` 符号位与 `-0.0` 对比（经 `.to_bits()`）、`v == 0` 与 `ALL_1` 的位计数、`i8` 与 `i16` 负数 `wrapping_shr`/`checked_shr`/`overflowing_shr`（连带修复锁）；
   - **必增 `-ffp-contract` 对照探针**：普通表达式 `(a * b) + (-1.0)`（`a = 1.0 + f64.EPSILON`, `b = 1.0 - f64.EPSILON`，及 `f32` 对照组）在 Clang（含 `-O2`）与 GCC 下均须与 `jrt` 一致得 **`0.0`**（锁住 `emit_expr.ts:1791` 拆临时变量策略不被 Clang 默认 `-ffp-contract=on` 融合为 FMA），与 `a.mul_add(b, -1.0)` 的 `-2^-104` 形成鲜明双轨对照。

### 7.2 编排模式新种子 `fuzz` 规划

- 批次号段：`[855662000, 855663000)`；
- 本批次登记表 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json` 已有 `855662000`–`855662004`（归 `Std-Found-2a`），与全局 `docs/tests/fuzz_seeds.json` 去重无冲突；
- **计划在 `IMPLEMENTING` 阶段取号 `855662005`**（`phase: "IMPLEMENTING"`），追加进本批次 `fuzz_seeds.json`，执行 `cd compiler && node tools/fuzz.ts --n 3000 --seed 855662005 --show 0`，目标健全性缺陷 `0 / 0`、审计缺陷 `0`（待实测）。

### 7.3 撤回变异自证计划（`/tmp` 导出副本，4 刀）

1. 将 `jrt.ts` `mul_add` 退化为双次舍入 `x * a + b` → FMA 精度锁（`E9`）与 `E50` 双后端差分立刻变红；
2. 撤回 `builtin_target_alias.ts` 元组递归映射 → `E9` 32/64 位对称测试与 `usize.widening_mul` 变红；
3. 撤回 `rt_core.h` `v == 0u` 防 UB 守卫或破坏 `__jn_u64_widening_mul` 高位 → `E48` UBSan / `E50` 变红；
4. 放宽 `overflowing_abs` 的 `SignedInt` 限制（或在 `scalars.jni` 误加无符号 `overflowing_abs`）→ `E16` 反例 `C-07` 变红。

---

## 8. `impact-predict`

经命令 C 全仓扫描，现行语料、测试、库与基准中零文件出现本次新增的 13 个方法名；既有位运算与受检算术的静态语义零变化；连带修复与 `emit_decl.ts` 死辅助清理仅影响 C99 运行期，不影响任何静态诊断。预期语料静态诊断变化为空集：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

已于第 0 步首轮核对全部收口确认（① `rt_core.h` 落点与 `JN_FORCE_PORTABLE_ARITH` 同意，并按本版 §4.1/§4.2 删去 `emit_decl.ts` 同名/双定义、加嵌套 `#if defined(__has_builtin)` 守卫及 `-Werror -Wall -Wextra` 零告警；② `wrapping_shr`/`checked_shr` 窄负右移连带修复同意纳入；③ `gen.ts` `exprTypeSetParam` 同意，`declareMatches` 改按先红原则仅在复现红用例时针对标量/裸形参补充登记，否则不动；④ `E50` 增补普通 `(a*b)+(-1.0)` 防 `-ffp-contract=on` 融合对照探针）。本轮无新增待确认项。

---

## 需留意事项（告知）

1. **第 0 步连带修复（SOP §4.3）**：`compiler/src/backend/c99/emit_builtin.ts:1296` 与 `:1431` 既有 `wrapping_shr`/`checked_shr` 存在 `i8`/`i16` 负数算术右移 C 整提升缺陷（实测 `-128 >> 1` 返回 `+64`），已纳入本单对齐 `emit_decl.ts:107` 根治，并在 `E49` T16 与 `E50` 覆盖 `i8`/`i16` 负右移锁死。
2. **清理 `emit_decl.ts` 历史双定义与死循环**：删除 `emit_decl.ts:215-234` 5 个无调用者位循环辅助（消除与 `rt_core.h` `__jn_popcount64` 同名冲突）及 `L393-L417` 6 个 `__jn_{s,u}64_*_checked`（全部 4 处调用迁移至 `rt_core.h` `__jn_ovf_mul_*`），确立 `rt_core.h` `7. RT-Arith (P-42)` 节为全仓唯一标量硬件算术定义处。
3. **`gen.ts:declareMatches` 实测无需改动（核对项 7）**：对 `<T: UnsignedInt>` / `<T: Float>` 的 `val (lo, hi): (T, T) = a.widening_mul(b)` 后续调用 `lo.carrying_add(250, false)`、`s.borrowing_sub(250, c)`、`lo == 200`、`x.mul_add(2.0, 1.0)` 在 checked 与 `--unchecked` 双模式实测全部直接通过，未复现红用例，按核对项 7 保持 `declareMatches` 不动，仅收口 `exprTypeSetParam` 排除元组返回。
4. **Linux `aarch64` 32 位工具链覆盖面与 `-ffp-contract` 防护**：当前会话机无原生 32 位 C 链接工具链，通过 `E9` T33 32/64 位 `target_alias` 单测、`E49` T16 `--target-bits=32` 布局/代码生成测试及 `E48` `-DJN_FORCE_PORTABLE_ARITH=1`（强制走 32×32→64 四乘拼装与全套 ISO C99 回退 + `-Werror -Wall -Wextra` + UBSan）三重实测兜底；`E49` T16（含 Clang `-O2`）与 `E50`（Clang + GCC）均锁定普通 `(a*b)+(-1.0)` 得 `0.0` 不被 `-ffp-contract=on` 融合。
5. **台账与提案状态**：本单未点名缺陷台账编号，**无需更新台账**；已按交接单同步更新 `P-42` 提案卷首状态行与 `docs/design/specs/proposal/README.md` 状态栏为“自检通过，待独立验收”。

---

## 流程摩擦

无。

---

## 9. 实施与自检实测记录（提交 `e2fdc010`）

### 9.1 实施改动与提交清单（均属根本解决，无临时补丁）

- **代码与测试提交**：`e2fdc010`（`[agy-code] feat(spec+compiler+rt): 落地 P-42 v1.1 硬件内建真化与 4 组 76 处标量算术原语`，30 个文件）
  1. **真值源、生成物与规范**：`library/builtin/scalars.jni` 新增 4 组 76 处显式方法（文档表 + `impl` 声明，经 `target_alias` 扩展 18 处 `isize`/`usize` 方法）；运行 `builtin-sync` 生成 `builtins.gen.ts`、`builtins_ast.gen.ts` 与 `17_builtins_registry.md`（总计 `57 类 / 3 错误 / 50 常量 / 658 方法`）；同步更新 `02_type_system.md §1.3`、`scalar_hardware_arithmetic_intrinsics_proposal.md` 与 `proposal/README.md`。
  2. **中立语义层**：`builtin_target_alias.ts` 扩展 `splitTopLevelTuple` + 递归元组/可空映射与形状失配抛错（FC-1）；`builtin_index.ts` 扩展 `rewriteAliasTypeExpr` 结构递归（FC-2）。
  3. **参考执行端（JS + JRT）**：`compiler/runtime/jrt.ts` 新增 `BigInt` 精确单次舍入 `ieeeFma`（`f32`/`f64`）、`floatRoundTiesToEven` 及组 2–4 整数原语与严格 `TypeConfusion` 防线（FC-6/FC-7）；`compiler/src/backend/js/gen.ts` `exprTypeSetParam` 排除元组返回方法（FC-5）；`declareMatches` 经双模式探针确认无红用例，保持不动。
  4. **C99 运行时与后端**：`runtime/c99/rt_core.h` 更新文件头并新增第 7 节 `7. RT-Arith (P-42)`（`__jn_popcount{32,64}`、`__jn_clz{8,16,32,64}`/`__jn_ctz{8,16,32,64}` 强制 `v == 0` 短路、`__jn_bswap{16,32,64}`、`__jn_rot{l,r}{8,16,32,64}`、`__jn_bitreverse{8,16,32,64}`、`__jn_u64_widening_mul`、`__jn_ovf_{add,sub,mul}_*`、`__jn_carrying_add_*`、`__jn_borrowing_sub_*`，含嵌套 `#if defined(__has_builtin)` 守卫与 `JN_FORCE_PORTABLE_ARITH` 零循环回退，零浮点表达式）；删除 `compiler/src/backend/c99/emit_decl.ts` `L215-L234` 与 `L393-L417` 重复/无调用旧辅助；`compiler/src/backend/c99/emit_builtin.ts` 全面切换至 `RT-Arith` 与 `<math.h>` `fma`/`nearbyint`，补齐 4 组原语发射与 `lowerPairTuple` 失败关闭（FC-9），并连带修复 `:1296`/`:1431` 窄负整数右移缺陷（FC-10）。
  5. **测试与门禁**：新增 `E0339-P65/P66/N220..N225`（G2 先红 `6/8`、实现后 `8/8`）、`E9` T33、`E21` #147、`E48` `test_rt_arith_p42` + `portable_arith`（`-Werror` & ASan/UBSan）、`E49` T16（`compiler/tests/c99/std_found_2b_tests.ts`，6 项）及 `E50` `G5:p42_hw_intrinsics_and_scalar_arith`。

### 9.2 FC-1 ～ FC-12 落位索引

| 编号 | 落地位置 | 核验状态 |
| :-: | :--- | :--- |
| **FC-1** | `compiler/src/sema/builtin_target_alias.ts` (`splitTopLevelTuple`, `mapTargetAliasType`) | `E9` T33 实测通过（含 32/64 位与异常抛错） |
| **FC-2** | `compiler/src/sema/builtin_index.ts` (`rewriteAliasTypeExpr`) | `E9` T33 验证 `isize`/`usize` 返回真实 `TypeTuple` AST |
| **FC-3** | `library/builtin/scalars.jni` + `verify/decl_check/member_access.ts` | `E16` `E0339-N220..N225` 6 条单分支反例全绿 |
| **FC-4** | `verify/decl_check/call_sig.ts`（原生递归） | `E16` `E0339-P66` + `E49` T16 + `E50` 类型集泛型全绿 |
| **FC-5** | `compiler/src/backend/js/gen.ts` (`exprTypeSetParam`) | checked & `--unchecked` 双模式探针全绿 |
| **FC-6** | `compiler/runtime/jrt.ts` (`ieeeFma`, `floatRoundTiesToEven`) + `std_found_2b_tests.ts` + `c99_diff.ts` | `E21` #147 + `E49` T16（含 Clang `-O2`）+ `E50`（Clang/GCC）0 ULP 且 `(a*b)+(-1.0)==0.0` |
| **FC-7** | `compiler/runtime/jrt.ts`（整数 4 组原语与 `TypeConfusion` 校验） | `E21` #147 全绿 |
| **FC-8** | `runtime/c99/rt_core.h`（7.1–7.2 `v==0` 短路 + 嵌套 `#if defined(__has_builtin)`） | `E48` Clang 13/13 & GCC 13/13（含 `-Werror` + ASan/UBSan）全绿 |
| **FC-9** | `compiler/src/backend/c99/emit_builtin.ts` (`lowerPairTuple` + 符号性守卫) | `E49` T16 + `E50` 全绿 |
| **FC-10** | `runtime/c99/rt_core.h`（7.4 无符号补码）+ `emit_builtin.ts` (`wrapping_shr`/`checked_shr`/`overflowing_shr`/`overflowing_neg`/`overflowing_abs`) | `E48` UBSan + `E49` T16 + `E50` 0 报警全绿 |
| **FC-11** | `runtime/c99/rt_core.h`（`JN_FORCE_PORTABLE_ARITH` 32×32→64 四乘与全回退） | `E48` `prod_all/64_PORTABLE_ARITH` + `portable_arith` + `portable_arith_ASan` 双工具链全绿 |
| **FC-12** | `compiler/src/backend/c99/emit_decl.ts`（已删旧循环与旧 `_checked`）+ `emit_builtin.ts` | `E49` T16 `FC12_emit_c_zero_sw_loops_and_hw_intrinsics` 扫描全 `.h`/`.c`（含 `jn_common.c`）全绿 |

### 9.3 提交态实测结果（提交 `e2fdc010`）

| 门禁 / 套件 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **主控自检（已入账）** | `node tools/orchestrator.ts verify` | **PASS**（耗时 315.8s）：`regress` **50/50**、`regress --catalog` **一致**、`preflight` 通过、`impact_scan` **0 预测外变化**、`patch_census` `S=98 F=41 T=5 R=214 W=161 K=32 G=13`、`formal_check` 跳过（未触及 `formal/`） |
| **四大真值源 + 审计** | `grammar/diag/attr/builtin-check` + `spec_audit` + `formal_diff` | 全部 0 漂移；`builtin-check` `57 类 / 3 错误 / 50 常量 / 658 方法`；`spec_audit` `D1(0) D2(0)`；`formal_diff` `133/133, 238/238 (formal_lags=0)` |
| **E9 / E21 / E16 局部** | `builtins/run_tests.ts` / `jrt_tests.ts` / `spec_corpus --only E0339-P65..N225` | `E9` **33/33**、`E21` **147/147**、`E16` 新增 **8/8** |
| **E48 双工具链** | `c99_rt/run_tests.ts`（Clang 21.1.8 & `JENNY_CC=gcc` 15.2.0） | Clang **13/13**、GCC **13/13**（均含 `prod_all` `-Werror`、`portable_arith`、`64bit_ASan_UBSan`、`portable_arith_ASan`） |
| **E49 T16 / E50 p42** | `std_found_2b_tests.ts` / `c99_diff --filter p42 --sanitize` & GCC | `std_found_2b_tests` **6/6**；`c99_diff p42` Clang `--sanitize` **1/1**、GCC **1/1** |
| **新种子 Fuzz** | `node tools/fuzz.ts --n 3000 --seed 855662005 --show 0`（已登记至本批次 `fuzz_seeds.json`） | 变异体 2038，接受 305（干净 235），健全性缺陷 **0（内存）/ 0（类型）**，审计缺陷 **0**，不可达语句变多 **0** |

### 9.4 撤回变异自证实测（`/tmp` 导出副本，5 刀全命中）

| 变异 | 注入内容 | 靶标套件 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **M1** | 删去 `rt_core.h` `__jn_clz64`/`__jn_ctz64` 的 `if (v == 0u) return 64u;` 守卫 | `E48` (`c99_rt/run_tests.ts`) | **命中**（`rc=1`，UBSan 报错失败） |
| **M2-c99** | 将 `emit_builtin.ts` `mul_add` 退化为非融合 `(a * b) + c` | `E50` (`c99_diff --filter p42`) | **命中**（`rc=1`） |
| **M2-jrt** | 将 `jrt.ts` `mul_add` 退化为双次舍入 `nar(nar(x * a) + b)` | `E21` (`jrt_tests`) + `E50` (`c99_diff --filter p42`) | **命中**（`E21 rc=1`, `E50 rc=1`） |
| **M3** | 将 `emit_builtin.ts` `widening_mul` 的 `(low, high)` 互换为 `(high, low)` | `E50` (`c99_diff --filter p42`) | **命中**（`rc=1`） |
| **M4** | 撤回 `builtin_target_alias.ts` 元组递归展开 | `E9` (`builtins/run_tests.ts`) | **命中**（`rc=1`） |
| **M5-c07** | 放宽 `overflowing_abs` 限制（在 `scalars.jni` 为 `u32` 误加并 `builtin-sync`） | `E16` (`E0339-N223`) + `E9` (`builtins/run_tests.ts`) | **命中**（`E16 rc=1`, `E9 rc=1`） |

### 9.5 未做与交接说明

- 无未完成项；并行零冲突红线文件（`ownership_checker.ts`、`ownership/`、`borrow_cfg/build.ts`、`state_reset.ts`、`patch_census.py`、`library/std/`、`.agents/skills/`、全局 `docs/tests/fuzz_seeds.json`）均零触碰。
- 当前状态：**🔎 自检通过，待独立验收**。
