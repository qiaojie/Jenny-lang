# T-20261210-std-found-2b-p42-hw-intrinsics：`Std-Found-2b` 落地已拍板 `P-42 v1.1`（C99 硬件内建真化 + `scalars.jni` 4 组 76 处硬件算术原语）

- **任务 ID**：`T-20261210-std-found-2b-p42-hw-intrinsics`
- **工作分支**：`orch/T-20261210-std-found-2b-p42-hw-intrinsics`
- **对照基准**：`develop @ f9ea0d63`；本单起点 `HEAD @ 62fb5dcd`（`Std-Found-2a` 已合入 `9fc55e8e`）
- **交接单**：[`docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md`](../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)
- **落地提案**：[`P-42 v1.1`](../../design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md)（2026-12-10 用户全选 A 整案拍板：`P42-Q1 = A` 返回 `(low, high)`、`P42-Q2 = A` 全宽乘与进借位仅无符号、`P42-Q3 = A` `reverse_bits` 覆盖含 `i8`/`u8` 全 10 整数）
- **当前状态**：第 0 步结构设计卡落盘，待 `claude-acceptance` 核对

---

## 0. 基线实测与并行零冲突守界

### 0.1 基线实测（`HEAD @ 62fb5dcd`）

- **`builtin-check`**：`57 类 / 3 错误 / 50 常量 / 564 方法`，`builtins.gen.ts`、`builtins_ast.gen.ts` 与 `R17` 全部一致；
- **宿主 C 编译器**：`Ubuntu clang version 21.1.8`、`gcc (Ubuntu 15.2.0-16ubuntu1) 15.2.0`（Linux `aarch64`，无 32 位原生链接工具链）；
- **既有 `emit_builtin.ts` 软件循环与连带缺陷实证**：
  - `compiler/src/backend/c99/emit_builtin.ts:1439-1541`：`checked_{add,sub}` 为多分支比较，`count_ones`/`count_zeros`/`leading_zeros`/`trailing_zeros`/`leading_ones`/`trailing_ones` 为最多 64 步 `while`/`for` 循环，`swap_bytes` 为逐字节拼接，`rotate_{left,right}` 含 `n == 0u` 分支；
  - `compiler/src/backend/c99/emit_builtin.ts:1296`（`wrapping_shr`）与 `:1431`（`checked_shr`）存在 C 窄无符号整提升缺陷：`(~(uint8_t)a) >> s` 在 `a = (int8_t)-128, s = 1` 时因 `~` 提升为负 `int`（`0xFFFFFF7F`）算术右移后取反得 **`+64`**（期望 **`-64`**），已在 `/tmp` 用 `clang -std=c11 -fsanitize=undefined` 实测复现（`buggy=64 fixed=-64`）；同仓 `emit_decl.ts:107` 的 `__jn_shr_i8` 已正确写为 `(${s.ut})(~(${s.ut})a) >> (unsigned)b`。该缺陷满足 [`implementation_sop.md`](../../rules/implementation_sop.md) §4.3 全部 4 项门槛，单列为本单连带修复项（见 §4.3）。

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
3. 更新 [`docs/design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md`](../../design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md) 状态行写到“已实施，待独立验收”（严禁写“已验收”）。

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

### 2.3 参考后端：`backend/js/gen.ts` 联动加固

核查 `compiler/src/backend/js/gen.ts` 定位出 2 处类型集元组返回与解构边界需同步收口：
1. **`gen.ts:5710-5722`（`exprTypeSetParam` `--unchecked` 回退）**：
   - 现行 `allFixedNonSelf` 仅判断 `bm.sig.ret.kind === "name"`，导致 `--unchecked` 下无 `e.ty` 时对返回 `CoreType.tuple` 的 `a.widening_mul(b)` / `a.overflowing_add(b)` 误把结果表达式归为类型集形参 `T`；
   - 改为 `allNonSelfRet`：凡 `bm.sig.ret === null || bm.sig.ret.kind !== "name" || (bm.sig.ret.name !== cand.head && bm.sig.ret.name !== "Self")`，均返回 `null`（不误当标量 `T` 做 `coerce`）。
2. **`gen.ts:4031-4047`（`declareMatches` 元组/模式解构元数据传播）**：
   - 现行 `declareMatches` 仅写 `this.declTypes.set(js, n.ty)`，未同步写入 `bindScalars`、`bindTypeSetParams`、`bindTypeParams`；
   - 当 `val (lo, hi): (T, T) = a.widening_mul(b)` 或 `val (r, ov) = a.overflowing_add(b)` 解构后再对 `lo`/`r` 调方法或算术时，在 `declareMatches` 对每个绑定 `n.ty !== null` 同步填充 `bindScalars` / `bindTypeSetParams` / `bindTypeParams`（与 `ValStmt` 单绑定分支 `:2984-2994` 同源对齐），保证 checked 与 `--unchecked` 双模式一致。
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

## 4. 改什么（④ C99 硬件内建真化 + `runtime/c99/rt_core.h` + §4.3 连带修复）

### 4.1 `runtime/c99/rt_core.h` 新增第 7 节 `RT-05` 零 UB 硬件标量算术内联原语

所有辅助函数均为 `static inline`（零运行时符号膨胀，不破 `E50` 裁剪门禁，且天然可被 `E48` `test_rt_core.c` 直接单测），统一使用条件编译门控：
```c
#if (defined(__GNUC__) || defined(__clang__)) && !defined(JN_FORCE_PORTABLE_ARITH)
```
在 `E48` 中除默认档外增跑一档 `-DJN_FORCE_PORTABLE_ARITH=1`（Clang + GCC + UBSan），确保 64 位 Linux 上亦 100% 实测覆盖 32 位四乘拼装与 ISO C99 无 UB 回退路径！

| 辅助函数族 | GCC / Clang 硬件指令路径 | ISO C99 无 UB 回退路径（`#else`） | 防 UB 要点 |
| :--- | :--- | :--- | :--- |
| `__jn_popcount32/64` | `__builtin_popcount((unsigned int)v)` / `__builtin_popcountll((unsigned long long)v)` | 5 步 SWAR 无分支掩码计数 | 返回 `uint32_t`；8/16 位先零扩展至 `uint32_t`；`_Static_assert(sizeof(unsigned int) >= 4)` |
| `__jn_clz8/16/32/64` | **`if (v == 0u) return N;`** 后调用 `__builtin_clz` 减 `(sizeof(unsigned int)*8u - N)` / `__builtin_clzll` 减 `(sizeof(unsigned long long)*8u - 64u)` | $O(\log N)$ 分治移位计数（无 64 步循环） | **严禁对 `0` 调 `__builtin_clz*`**；`leading_ones` 传 `(uintN_t)(~(uintN_t)v)`，`v == ALL_1` 时转为 `0` 同样命中短路 |
| `__jn_ctz8/16/32/64` | **`if (v == 0u) return N;`** 后调用 `__builtin_ctz` / `__builtin_ctzll` | $O(\log N)$ 分治移位计数（无 64 步循环） | **严禁对 `0` 调 `__builtin_ctz*`**；`trailing_ones` 同理传 `(uintN_t)(~(uintN_t)v)` |
| `__jn_bswap16/32/64` | `__builtin_bswap16` / `32` / `64` | 常量掩码移位重组 | 仅 16/32/64 位无符号输入 |
| `__jn_rotl{8,16,32,64}`<br>`__jn_rotr{8,16,32,64}` | Clang（`__has_builtin(__builtin_rotateleft*)`）直调 `__builtin_rotate*`；GCC 与 ISO C99 统一无分支掩码移位：`s = n & (N-1u); r = (0u - s) & (N-1u);` | 同无分支掩码移位 | 8/16 位先转 `(uint32_t)v` 再移位，消除有符号 `int` 提升；`s == 0` 时 `r == 0`，移位量恒在 `[0, N-1]`，零 UB 且 GCC `-O2` 直接折叠为 `ROL`/`ROR` |
| `__jn_bitreverse{8,16,32,64}` | Clang（`__has_builtin(__builtin_bitreverse*)`）直调 `__builtin_bitreverse{8,16,32,64}`（ARM64 单条 `RBIT`） | 常数时间 $O(1)$ 无分支分治位掩码（16/32/64 位先 `__jn_bswap*` 再做 4/2/1 掩码交换） | 零循环、零分支、无符号位运算 |
| `__jn_u64_widening_mul(a, b, *out_hi)` | `#if defined(__SIZEOF_INT128__) && !defined(JN_FORCE_PORTABLE_ARITH)`：`__extension__ unsigned __int128 p = (unsigned __int128)a * b; *out_hi = (uint64_t)(p >> 64u); return (uint64_t)p;` | 32×32→64 四乘拼装（`a_lo/a_hi × b_lo/b_hi`，`mid <= 3*(2^32-1) < 2^34`、`*out_hi <= 2^64-1`，数学证明零溢出） | 32 位目标无 `__int128` 时无缝切换；`__extension__` 消除 `-Wpedantic` 告警 |
| `__jn_ovf_{add,sub,mul}_{i8,i16,i32,i64,u8,u16,u32,u64}` | 直接调用 `__builtin_{add,sub,mul}_overflow(a, b, out)` | 零 UB 标准 C99 实现：通过无符号运算写回绕值 `*out`，按有/无符号数学边界判定溢出（`u64` 乘复用 `__jn_u64_widening_mul`，`i64` 乘用安全除法边界检查） | 返回 `bool`（溢出标志）并恒写入 2 补码回绕值 `*out`；`checked_*` 与 `overflowing_*` 共用此单一定义处 |
| `__jn_carrying_add_{u8,u16,u32,u64}`<br>`__jn_borrowing_sub_{u8,u16,u32,u64}` | 两步 `__builtin_{add,sub}_overflow` 组合 `c1 \|\| c2` / `b1 \|\| b2` | 无符号模加/减比较 `r1 < a` / `a < b` 组合两步进借位 | 严格处理 `MAX + MAX + true -> (MAX, true)` 与 `0 - 0 - true -> (MAX, true)` |

### 4.2 `compiler/src/backend/c99/emit_builtin.ts` 升级与新增发射

1. **既有位运算与受检算术升级**（`emit_builtin.ts:1439-1541`）：
   - `checked_{add,sub,mul}` → 统一调用 `__jn_ovf_{add,sub,mul}_${tag}(a, b, &__r)`（按 `signed` + `bits` 取 `tag ∈ {i8..i64, u8..u64}`，自动覆盖 32/64 位 `isize`/`usize`）；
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
     - `overflowing_shl` / `overflowing_shr`：`uint32_t raw_s = (uint32_t)(args[0].expr); bool ov = (raw_s >= bits); uint32_t s = raw_s & (bits - 1u);`，左移（8/16 位经 `(uint32_t)` 无符号左移防提升 UB）、右移（有符号经 `(${uT})(~(${uT})a) >> s` 零 UB 算术右移）。

### 4.3 第 0 步显式连带修复项（遵守 `implementation_sop.md §4.3` 全部 4 项门槛）

- **触点**：`compiler/src/backend/c99/emit_builtin.ts:1296`（`wrapping_shr`）与 `:1431`（`checked_shr`）——同文件、同函数 `emitIntMethod`；
- **规范依据**：[`R02 §1.3`](../../design/specs/reference/02_type_system.md)（有符号右移为算术右移，与同仓 `emit_decl.ts:107` 及 `jrt.ts:10227/10277` 严格一致，零规范争议）；
- **改动量**：2 处各补内层 `(${uT})` 强转：`(${cT})(~((${uT})(~(${uT})${a}) >> ${s}))`（约 2 行改动 + `i8`/`i16` 负数移位双后端差分用例）；
- **边界可控**：纯 C99 运行期修复，不改变任何前端诊断，`impact-predict` 为空。

---

## 5. 全链路触点矩阵与检索命令（核对无平行状态表）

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
```

命令 C 实测仅命中已归档的 `library/archive/v2.0_std/`（只读归档目录，不参与检查或回归），现行代码与语料 **0 命中**。

### 5.2 全流水线逐文件触点矩阵（覆盖命令 A + B + D 全部命中文件）

| 流水线阶段 | 文件路径 | 改 / 不改 | 依据与说明 |
| :--- | :--- | :-: | :--- |
| **真值源与规范** | `library/builtin/scalars.jni` | **改** | 新增 4 组 76 处方法文档表行与 `impl` 声明 |
| **真值源与规范** | `docs/design/specs/reference/02_type_system.md` | **改** | §1.3 同步补写 4 组标量原语语义 |
| **真值源与规范** | `docs/design/specs/reference/17_builtins_registry.md` | **生成** | `builtin-sync` 自动刷新（564 → 640 方法），禁手改 |
| **真值源与规范** | `docs/design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md` | **改** | 状态行更新为“已实施，待独立验收” |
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
| **6. 参考后端 `js/` + `jrt`** | `compiler/src/backend/js/gen.ts` | **改** | 2 处收口：`exprTypeSetParam:5710` `--unchecked` 元组返回回退；`declareMatches:4031` 解构绑定传播 `bindScalars`/`bindTypeSetParams`/`bindTypeParams` |
| **6. 参考后端 `js/` + `jrt`** | `compiler/runtime/jrt.ts` | **改** | 新增 `BigInt` 精确 `ieeeFma`、`floatRoundTiesToEven` 及组 2–4 整数原语（严格 `TypeConfusion` 防线） |
| **6. C99 后端与运行时** | `runtime/c99/rt_core.h` | **改** | 新增第 7 节 `RT-05` `static inline` 硬件标量算术原语（`__builtin_*` + `__jn_u64_widening_mul` 4 乘拼装 + ISO C99 无 UB 回退） |
| **6. C99 后端与运行时** | `compiler/src/backend/c99/emit_builtin.ts` | **改** | 升级既有位运算/`checked_{add,sub,mul}` 为硬件内建、发射新增 4 组原语、连带修复 `:1296`/`:1431` 窄负整数右移整提升 bug |
| **6. C99 后端与运行时** | `compiler/src/backend/c99/emit_stmt.ts` | **不改** | 仅查 `BUILTIN_METHODS.get(...)?.isIter`，不涉非迭代标量方法 |
| **测试与门禁** | `compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/sema/`、`compiler/tests/spec_corpus/`、`runtime/c99/tests/test_rt_core.c`、`compiler/tests/c99_rt/run_tests.ts`、`compiler/tests/lower/c99_abi_lower_tests.ts`、`compiler/tools/c99_diff.ts` | **改** | 按 §7 补齐 `E9`/`E16`/`E48`/`E49`/`E50` 全量正反例、极值网格与双路径验证 |

- **平行状态表确认**：无任何新增平行方法表或第二套签名/类型推导表；`builtin_target_alias.ts` 保持为 32/64 位别名映射单一定义处，`rt_core.h` `__jn_ovf_*` 成为 `checked_*` 与 `overflowing_*` 共同的单一定义处；无新增模块级可变状态（`E37` 安全）。

---

## 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点与运行期边界系统清点）

| 编号 | 触点 / 消费点 | 失败关闭规则（禁止静默降级或滑入 UB） | 预期行为 / 诊断或断言 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `sema/builtin_target_alias.ts` (`mapTargetAliasType`) | 仅一侧为元组或元组 arity 不一致时禁止静默返回原串；32 位下移位形参 `u32`（`anchor64 = "u32"`）严禁误映射为 `usize` | 形状失配直接抛 `Error`；32/64 位 `usize.overflowing_shl/shr` 参数恒为 `u32` |
| **FC-2** | `sema/builtin_index.ts` (`rewriteAliasTypeExpr`) | 必须按 `TypeTuple`/`TypeNullable`/`TypeName` 结构递归重写 AST，严禁将元组字符串包装为 `TypeName`；若遇未覆盖 AST 节点但 `mapTargetAliasType` 发生改写则立即抛错 | `BASE_BUILTIN_INDEX.methods.usize` 中 `widening_mul` 返回真实 `TypeTuple([usize, usize])`；异常节点抛 `Error` |
| **FC-3** | `verify/decl_check/member_access.ts`（具体标量与类型集调用点） | 有符号整数（`i8..i64`/`isize`/`<T: SignedInt>`/`<T: Int>`）调 `widening_mul`/`carrying_add`/`borrowing_sub` 必须静态拒绝；无符号整数（`u8..u64`/`usize`/`<T: UnsignedInt>`/`<T: Int>`）调 `overflowing_abs` 必须静态拒绝 | 统一报 `E0339_UNKNOWN_MEMBER_OR_METHOD` |
| **FC-4** | `verify/decl_check/call_sig.ts`（类型集消费点：直接返回、变量标注、`.p0`/`.p1` 投影、`val (lo, hi)` 模式解构） | `<T: UnsignedInt>`/`<T: Int>`/`<T: SignedInt>`/`<T: Float>` 内调用 4 组方法后，元组分量里的候选类型必须一致归约为 `T`（固定 `bool`/`u32` 保持具体类型），禁止滑入 `OPAQUE` 或误报 `E0345` | `val (lo, hi): (T, T) = a.widening_mul(b)`、`val (r, ov): (T, bool) = a.overflowing_shl(1)` 等零诊断通过，且错误类型标注（如 `(u8, bool)`）仍报 `E0345` |
| **FC-5** | `backend/js/gen.ts` (`exprTypeSetParam` & `declareMatches`) | 返回元组的内建方法在 `--unchecked` 下绝不归为标量类型集形参 `T`；解构绑定 `val (lo, hi) = ...` 同步登记 `bindScalars`/`bindTypeSetParams`/`bindTypeParams`，下游方法调用与字段访问不丢动态字典或 `f32` 提示 | checked 与 `--unchecked` 双模式零 `TypeConfusion` 错型强转 |
| **FC-6** | `compiler/runtime/jrt.ts`（浮点 `mul_add` / `round_ties_even`） | 非 `number` 跨族实参抛 `TypeConfusion`；`mul_add` 必须走 `BigInt` 精确单次舍入，严禁 `x * a + b` 双次舍入近似；`0 * Inf + b`、`Inf + (-Inf)` 必返 `NaN`；`round_ties_even(-0.5)` 与 `(-0.4)` 必保留 `-0.0` | 与 C99 `<math.h>` `fma`/`fmaf`/`nearbyint`/`nearbyintf` 达到 **0 ULP 逐位一致** |
| **FC-7** | `compiler/runtime/jrt.ts`（整数 4 组原语） | 有符号调 `widening_mul`/`carrying_add`/`borrowing_sub`、无符号调 `overflowing_abs`、非 `boolean` 进 `carry`/`borrow`、非 `IntV` 进整数形参一律抛 `TypeConfusion`；返回元组显式携带 `fieldTys: [w, w]` 或 `[w, "bool"]` | 绝不静默兜底 `0n`/`false`；元组槽位类型与 `coerceTupleRec` 严格对齐 |
| **FC-8** | `runtime/c99/rt_core.h`（`__jn_clz*` / `__jn_ctz*`） | 调用 `__builtin_clz*` / `__builtin_ctz*` 前**必须**有 `if (v == 0u) return N;` 短路守卫；`leading_ones`/`trailing_ones` 对全 1 值取反得 `0` 同样经此守卫 | Clang & GCC + `-fsanitize=undefined` 在 `v == 0`、`v == MAX`、`v == -1` 下 **0 UBSan 报警** |
| **FC-9** | `backend/c99/emit_builtin.ts`（元组返回与符号守卫） | `widening_mul`/`carrying_add`/`borrowing_sub` 对有符号宿主、`overflowing_abs` 对无符号宿主返回 `null` 触发 `C99UnsupportedError`；元组返回必校验 `resTy.kind === "TypeTuple" && tupDesc.fields.length === 2`，否则抛 `C99CodegenError` | 绝不发射错位字段或静默丢弃高位/溢出标志 |
| **FC-10** | `runtime/c99/rt_core.h` & `emit_builtin.ts`（有符号最小负值与移位零 UB） | `iN.MIN.overflowing_neg()` / `overflowing_abs()` 一律经无符号补码减法计算，绝不执行 C 有符号 `-INT_MIN`；`i8`/`i16` 的 `wrapping_shr`/`checked_shr`/`overflowing_shr` 与 `rotate_*` 绝不触发有符号 `int` 提升右移/左移 UB | Clang & GCC + `-fsanitize=undefined` 全 10 整数极值网格 **0 UBSan 报警** |
| **FC-11** | `runtime/c99/rt_core.h`（`__jn_u64_widening_mul` 双路径等价） | 64 位 `__uint128_t` 路径与 32 位 4 乘拼装路径（`-DJN_FORCE_PORTABLE_ARITH=1`）在 `E48` 中对同一组全极值网格逐位等价 | 两种路径产出 100% 相同 `(lo, hi)`，零溢出 UB |
| **FC-12** | `--emit-c` 硬件指令真化核验 | 检查生成的 `.c` 产物：`count_ones`/`leading_zeros`/`trailing_zeros`/`swap_bytes`/`checked_add` 不再出现 64 步 `while`/`for` 位移循环，全部落到 `rt_core.h` 硬件内联原语 | 实测 grep 生成 `.c` 确认零软件逐位循环 |

---

## 7. 测试维度、Fuzz 规划与撤回变异计划

### 7.1 测试矩阵与门禁落点

1. **`E9`（`compiler/tests/runtime/jrt_tests.ts` 与 `compiler/tests/builtins/run_tests.ts`）**：
   - `target_alias` 32/64 位元组对称性单测：`usize.widening_mul -> (usize, usize)`、`carrying_add`/`borrowing_sub -> (usize, bool)`、`usize`/`isize.overflowing_{add,sub,mul,neg,shl,shr}`（重点锁 32 位 `shl`/`shr` 形参仍为 `u32`）、`isize.overflowing_abs -> (isize, bool)`、`isize`/`usize.reverse_bits`；
   - `BASE_BUILTIN_INDEX.methods.{isize,usize}` 预解析 AST `TypeTuple` 结构断言（锁 FC-2）；
   - `jrt` 独立探针：覆盖 `P-42` §4 `C-01`–`C-08`、FMA 边界（双舍入鉴别 `(1+ε)(1-ε)-1`、次正规进位升最小正规、负零下溢、中间乘积超 `MAX` 被 `b` 拉回有限域、`0*Inf`/`Inf-Inf`/`-0.0+-0.0`）、`round_ties_even`（`±0.5`/`±1.5`/`±2.5`/`±3.5`/`0.5-eps`/`-0.4`/`2^52`/`2^23`/`±Inf`/`NaN`）。
2. **`E16`（`compiler/tests/spec_corpus/`）**：
   - 正例与单分支反例覆盖 `C-01`–`C-08`（单文件分离反例：`E0339` 分别测有符号 `widening_mul`、有符号 `carrying_add`、有符号 `borrowing_sub`、无符号 `overflowing_abs`、`<T: Int>` 调 `widening_mul`、`<T: Int>` 调 `overflowing_abs`；正例覆盖全 4 组与 `<T: UnsignedInt>`/`<T: SignedInt>`/`<T: Int>`/`<T: Float>` 含 `val (lo, hi): (T, T) = ...` 与 `usize`/`isize` 实例化，内置 `jrt` 实值断言）。
3. **`E48`（`runtime/c99/tests/test_rt_core.c` + `compiler/tests/c99_rt/run_tests.ts`）**：
   - 新增 `test_rt_core` 纯 C 单测覆盖 `RT-05` 全部硬件原语（含 `v == 0` 的 `clz`/`ctz`、`v == ALL_1` 的 `leading_ones`/`trailing_ones`、`bswap`、`rotl`/`rotr`、`bitreverse`、`__jn_u64_widening_mul`、`__jn_ovf_*`、`__jn_carrying_add_*`/`__jn_borrowing_sub_*`）；
   - 在 `compiler/tests/c99_rt/run_tests.ts` 新增 `-DJN_FORCE_PORTABLE_ARITH=1` 档（含 UBSan），在 64 位 Linux 上同时把 32 位 4 乘拼装与全套 ISO C99 回退路径实测跑绿。
4. **`E49`（`compiler/tests/lower/c99_abi_lower_tests.ts`）**：
   - 64 位与 `--target-bits=32` 的 `(usize, usize)` / `(usize, bool)` / `(isize, bool)` 单态化布局与 C 代码生成测试；
   - 断言 `--emit-c` 生成物中 `leading_zeros`/`trailing_zeros`/`count_ones`/`swap_bytes`/`checked_add` 均调用 `__jn_*` 内建原语且不含软件移位循环（锁 FC-12）。
5. **`E50`（`compiler/tools/c99_diff.ts`）**：
   - 新增黄金差分用例覆盖 `C-01`–`C-08`、全 10 整数 × 2 浮点极值网格、FMA `f32`/`f64` 0 ULP 位模式对比（经 `.to_bits()` 逐位比对，防打印精度遮掩 1 ULP 差异！）、`round_ties_even` 符号位与 `-0.0` 对比（经 `.to_bits()`）、`v == 0` 与 `ALL_1` 的位计数、`i8`/`i16` 负数 `wrapping_shr`/`checked_shr`/`overflowing_shr`（连带修复锁），在 Clang + GCC + ASan/UBSan 下 0 差异、0 报警。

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

经命令 C 全仓扫描，现行语料、测试、库与基准中零文件出现本次新增的 13 个方法名；既有位运算与受检算术的静态语义零变化；连带修复仅影响 C99 运行期 `i8`/`i16` 负移位求值，不影响任何静态诊断。预期语料静态诊断变化为空集：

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

1. **C99 硬件内建辅助函数落点与便携回退双路径实测口径**：依据交接单“内联辅助函数可置于 `runtime/c99/rt_core.h` 或同层头文件”，本设计将 `RT-05` 全部 `static inline` 标量硬件原语置于 `runtime/c99/rt_core.h`，并以 `#if (defined(__GNUC__) || defined(__clang__)) && !defined(JN_FORCE_PORTABLE_ARITH)` 与 `#if defined(__SIZEOF_INT128__) && !defined(JN_FORCE_PORTABLE_ARITH)` 双层门控，在 `E48` 中同时编译实测硬件路径与 `-DJN_FORCE_PORTABLE_ARITH=1` 便携回退路径（含 32 位 4 乘拼装 `__jn_u64_widening_mul`），请核对线确认该工程落点与测试钩子命名可接受。
2. **第 0 步连带修复 `emit_builtin.ts` `i8`/`i16` 负整数右移整提升 bug（SOP §4.3）**：扫描 `emit_builtin.ts` 时发现 `:1296`（`wrapping_shr`）与 `:1431`（`checked_shr`）缺少内层 `(${uT})` 强转导致 `i8 { -128 }.wrapping_shr(1)` 产出 `+64` 而非 `-64`（与 `R02 §1.3` 及同仓 `emit_decl.ts:107` 矛盾）。该项满足 SOP §4.3 全部 4 项门槛（同文件同函数、规范明文、2 行小改动、零 `impact-predict` 扩散），拟随本单根治并补 `E50` 差分锁，请核对线确认纳入本单。
3. **`gen.ts` 两处 `--unchecked` / 解构元数据收口**：交接单要求 `gen.ts` 在动态字典传递下正确构造与消费 `(T, T)` / `(T, bool)` 元组槽位；扫描确认除既有 `slotTyCode` 已覆盖动态模板外，补齐 `exprTypeSetParam:5710`（排除元组返回）与 `declareMatches:4031`（解构绑定同步写入 `bindScalars`/`bindTypeSetParams`/`bindTypeParams`）即可闭环 checked 与 `--unchecked` 双模式，请核对线确认口径。

---

## 需留意事项（告知）

1. **第 0 步连带修复（SOP §4.3）**：`compiler/src/backend/c99/emit_builtin.ts:1296` 与 `:1431` 既有 `wrapping_shr`/`checked_shr` 存在 `i8`/`i16` 负数算术右移 C 整提升缺陷（实测 `-128 >> 1` 返回 `+64`），已按 §4.3 门槛纳入本单同源根治并在 `E50` 锁死。
2. **Linux `aarch64` 32 位工具链覆盖面提醒**：当前会话机（Linux `aarch64`）无原生 32 位 C 链接工具链，`E48` 32 位档与 `c99_diff` 原生 32 位运行按既定口径跳过；为防 32 位无 `__uint128_t` 路径形成盲区，本单通过 `E9` 32 位 `target_alias` 对称单测、`E49` `--target-bits=32` 布局/代码生成测试，以及 `E48` `-DJN_FORCE_PORTABLE_ARITH=1`（强制走 32×32→64 四乘拼装与全套 ISO C99 回退 + UBSan）三重实测兜底。

---

## 流程摩擦

无。
