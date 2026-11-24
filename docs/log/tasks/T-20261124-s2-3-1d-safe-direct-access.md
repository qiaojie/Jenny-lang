# 任务日志：T-20261124-s2-3-1d-safe-direct-access

- **任务 ID**：`T-20261124-s2-3-1d-safe-direct-access`（编排批次 `B-20261122-s2-wave1`）
- **标题**：`S2.3-1d` `@safe` 直访门控与局部溯源（P-35 第 1 步后半）：`@safe` 放行 `E0329`、R3 静态规则、`E0322` 局部溯源，退役 `W0204` 与 `T13`，修复 `D246`，内建变体真值源单一化与 1b 遗留收尾
- **交接单**：[`docs/handoff/T-20261124-s2-3-1d-safe-direct-access.md`](../../handoff/T-20261124-s2-3-1d-safe-direct-access.md)
- **工作分支**：`orch/T-20261124-s2-3-1d-safe-direct-access`（起点基线 `HEAD = ee3f6252`，对照基准 `origin/develop = a690ab34`）
- **当前阶段**：第 0 步（设计卡、全链路触点扫描、失败关闭清单与影响面预测；**不写实现代码**）

---

## 0. 结构设计卡总览

### 0.1 改什么

1. **`@safe` 放行 `E0329` 与 `W0307` 单一入口（R3 + Q10）**：
   - 在 `compiler/src/verify/safe_attr.ts` 的 `SAFE_SUPPRESSIBLE` 中移除已退役的 `W0204_ARENA_ESCAPE`、加入 `E0329_ARENA_ACCESS_UNPROVEN`（最终集合：`W0201`、`W0306`、`E0329`）。
   - 统一函数级与语句级 `@safe` 的嵌套闭包边界（Q10）：`collectFnSafeScope` 与 `collectStmtSafeScopes` 均调用 `collectClosureBodySpans` 排除内部 `ClosureExpr.body`，并补齐 `collectClosureBodySpans` 对 `ClosureExpr.captures` 初始化表达式的递归遍历。
   - `sema/check.ts` 的 `assertTyCoverage` 门控改为先经同一 `applySafeSuppressions(..., { emitUnused: false })` 过滤已被合法 `@safe` 放行的 `E0329`，再判断是否存在残余错误，确保 `@safe` 函数仍受覆盖不变式保护。
2. **`@safe` 直访 R3 静态规则落地与失败关闭补洞（Q8、Q10、Q12、Q13、Q14）**：
   - 放行 `@safe` 下 6 类直接访问（字段读/写、非同名方法穿透 `p.m(...)` / `(*p).m(...)`、切片下标 `s[i]` 与 `for x in s`、显式解引用 `*p` / `*s`、`mut` 实参 `mut *p` / `mut p.f` / `mut s[i]`、闭包 `mut` 捕获 `fn[mut p.f]` / `fn[mut s[i]]`），同时保持字段存在性（`E0339`）、只读写禁令（`E0324`）、下标类型（`isize`）、隐式脱壳禁令（`E0216`）、可空窄化禁令（`E0345`）、视图逃逸（`E0328`）、域借用锁（`E0202`）与 `W0306` 全部生效。
   - Q13 同名遮蔽：胖指针内建闭集（`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq` 等）优先于 `T` 同名方法；当内建调用触发实参个数不符（`E0346`）或类型不符（`E0345`）且目标类型 `T` 确有同名方法时，附加提示 `"当前解析为 arena 内建方法，若需调用目标类型同名方法请写 (*p).m(...)"`。
   - Q12 / Q14 单对象 `get()?` 借用位置：直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)`、方法接收者 `p.get()?.m(...)` 识别为借用位置并参与 `arenaDomainLock`（`E0202`）与派生视图溯源（`E0328`）；`return p.get()?`、`val v: T = *p`、`return *p`、复合字面量字段初值 `S { f: p.get()? }` 保持复制位置语义。
3. **R4 局部溯源 `E0322` + 退役 `W0204` 与 `T13`（Q5、Q6）**：
   - 局部所有 `BumpArena`（非形参）的直接产物经 `return` 或写入更长寿位置（`mut` 形参、`heap`/`handle`、外部容器、逃逸闭包）时，若该局部 `BumpArena` 未随同移出（如 `own a` 打包进 `Document { arena: own a, root: r }` 返回或移出到目标），报 `E0322_ARENA_BRAND_ESCAPE`（不可被 `@safe` 豁免）。
   - `W0204_ARENA_ESCAPE` 正式退役入 `next/08 §3`；移除编译器内全部 `W0204` 发射逻辑；`docs/ledger/compiler.md` 中 `T13` 标记已退役（同步删除源码中 `TEMP(T13)` 标记）。
4. **修复 `D246`（根本解决）**：
   - 在 `verify/borrow_cfg/types.ts` 中让 `autoDeref` 穿透 `ARENA_READ`/`ARENA_MUT`、`elemType` 识别 `ARENA_SLICE`/`ARENA_MUT_SLICE`，并在 `ownership_checker.ts` 的 `placeWriteError` 中严格区分可写（`ARENA_MUT` / `ARENA_MUT_SLICE`）与只读（`ARENA_READ` / `ARENA_SLICE`），彻底消除 `p.children[0].inferred = 1` / `s[0].inferred = 1` 误报 `E0106`。
5. **内建错误与故障码落地 + 手写变体清单根治（Q4、Q6）**：
   - `library/builtin/domains.jni` 增 `ArenaError.Borrowed`；`library/builtin/marker.jni` 增 `FaultCode.ArenaStaleAccess`（15 → 16）；`library/builtin/arena.jni` 同步 `get()` / `get_mut()` / `set()` / `get_opt()` 语义；`next/08 §4` 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`）。运行 `diag-sync`、`attr-sync`、`builtin-sync` 生成物同步。
   - **根治手写副本**：`backend/js/gen.ts` 改从 `BUILTIN_ERRORS_ACTIVE` 动态生成内建错误变体集合；`sema/type_id.ts` 改用 `FAULT_CODE_VARIANTS.length` 计算 `FaultCode` 布局；`sema/builtin_sync.ts` 兜底表补齐 `ArenaStaleAccess`。
6. **规范与 1b 遗留收尾**：
   - 同步更新 `next/04_arena.md`、`next/08_diagnostics_registry.md`、`next/09_attributes_registry.md`、`core/02_ownership_and_borrowing.md`、`core/04_errors_and_effects.md`、P-35（落实 Q1～Q14 裁定、附录 F E-m1/E-m2、Q14 借用位置清单）。
   - 删除 `compiler/tests/spec_corpus/W0204/`（3 文件）；更新 12 个因 `W0204` 退役受影响的语料；将 `E0322-N1` 从 `known` 转正为 `run` 并补齐五维正反例；清理 `spec_corpus` 与 `compiler/src/` 残余的“无品牌/不带品牌”注释及 `next/09` 残余描述；更新 `diagnostics` / `builtins` 单测并新增真值源同步回归测试。

### 0.2 不改什么

- **不动 `jrt` 运行期实现**：`BumpArena` 运行期块分配、活跃借用侧表（`active_reads` / `active_muts` / `active_slice_reads`）、`ArenaError.Borrowed` 运行期返回与 `ARENA_STALE_ACCESS` 故障抛出均归 `S2.3-2`。
- **不做跨函数/跨过程逃逸分析或容器元素级追踪**：R4 严格限定单函数内局部所有 `BumpArena` 的直接产物（含同函数局部结构体/元组/数组字面量字段）；不追踪形参 `BumpArena`、不跨用户函数调用、不进 `Vec.push` 等容器元素内部。
- **不动既有无关缺陷与历史留出探针文件**：
  - `docs/tests/` 下历史探针文件（如 `2026-11-23_s2_3_1a_arena_gate_typing_probes/`、`2026-11-23_p35_brandless_arena_probes/review/`）属只读归档证据，不修改（其因 `W0204` 退役、`D246` 修复和 `@safe` 放行产生的预期诊断变化已在 §7 `impact-predict` 完整申报）。
  - 扫描中顺带观察到 `docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn` 在基线 `HEAD`（`ee3f6252`）上触发 `TyCoverageError`（`SpinExpr` 无类型），属 `spin` 表达式定型无关既有问题，非本单范围，不动。
  - `D126` 其余行（`gc`/`shared`/`raw`）、`D127`/`D232` 泛型实例化后复查均不属本单范围，不动。
- **零平行状态表与零模块级可变状态确认（E37）**：
  - 本单不新增任何模块级可变容器或跨调用全局缓存。
  - R4 局部溯源状态与 `E0202` 域锁信息统一归口 `verify/arena/` 单一模块并随单次函数检查实例构造/销毁；不修改 `state_reset.ts` 也不引入状态污染。

---

## 1. 台账扫描（坑 5）

对 `docs/ledger/compiler.md` 与 `docs/ledger/spec_gap_ledger.md` 关键词（`@safe`、`E0329`、`E0322`、`W0204`、`W0307`、`T13`、`D246`、`ArenaError`、`FaultCode`、`ARENA_STALE_ACCESS`、`arena`）全量检索，结果如下：

| 编号 | 所在台账 | 当前状态 | 与本单关系 | 处置方式 |
| :--- | :--- | :--- | :--- | :--- |
| **D246** | `docs/ledger/compiler.md` | 开放（`@safe` 下 `p.children[0].inferred = 1` / `s[0].inferred = 1` 误报 `E0106`） | **本单直接关闭** | 根本解决（`borrow_cfg/types.ts` + `ownership_checker.ts`），实施完成标“已修复（根本），待独立验收” |
| **T13** | `docs/ledger/compiler.md` | 临时措施在用（`S2.3-1a` 阶段 `E0329` 无 `@safe` 豁免口） | **本单直接退役** | `@safe` 放行 `E0329` 落地后退役 `T13`，删除源码中 `TEMP(T13)` 标记并更新台账 |
| **D195** | `docs/ledger/compiler.md` | 已关闭 | 历史 `@safe` 作用域参考 | 不动 |
| **D126** | `docs/ledger/compiler.md` | 开放（`arena` 行已验收，其余 `gc`/`shared`/`raw` 行开放） | 无关 | 不动 |
| **D127 / D232** | `docs/ledger/compiler.md` | 开放（泛型实例化后函数体复查与 `handle`/`dyn` 可空） | 无关 | 不动 |
| **spec_gap_ledger.md** | 品牌相关条目 | 已于 `S2.3-1b` 随 P-35 归档/关闭 | 无新未决项 | 不动 |

> 结论：全仓台账无阻塞本单的未决规范冲突；本单精准关闭 `D246` 并退役 `T13`。

---

## 2. 全链路触点清单

### 2.1 真值源与自动生成物

| 类别 | 文件 | 改动摘要 |
| :--- | :--- | :--- |
| **诊断真值源** | `docs/design/specs/next/08_diagnostics_registry.md` | `W0204_ARENA_ESCAPE` 移入 §3 退役表；更新 `E0322`（R4 局部域逃逸，不可 `@safe` 豁免）、`E0329`（`@safe` 放行与 6 类直访）、`W0306`（含 `*s`/`for x in s`）、`W0307`（删 `W0204`，增 `E0329`）；§4 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`） |
| **属性真值源** | `docs/design/specs/next/09_attributes_registry.md` | §2 `@safe` 行删 `W0204`、增 `E0329` 放行与运行期 `ARENA_STALE_ACCESS` 说明、写明 Q10 函数级 `@safe` 不进入嵌套闭包体、清理残余“不带品牌”表述 |
| **内建真值源** | `library/builtin/domains.jni` | `error ArenaError` 增 `Borrowed`（`Invalid`, `Borrowed` 共 2 项） |
| **内建真值源** | `library/builtin/marker.jni` | `enum FaultCode` 增 `ArenaStaleAccess`（15 → 16 项） |
| **内建真值源** | `library/builtin/arena.jni` | 按 Q8/Q11/Q12/Q14 更新 `get()`、`get_opt()`、`get_mut()`、`set()` 注释与借用/冲突口径 |
| **生成物（严禁手改）** | `compiler/src/diagnostics/diagnostics.gen.ts`、`compiler/src/syntax/attributes.gen.ts`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_registry.md` | 由 `diag-sync`、`attr-sync`、`builtin-sync` 生成 |

### 2.2 规范卷与提案文档

| 文件 | 改动摘要 |
| :--- | :--- |
| `docs/design/specs/next/04_arena.md` | 落地 P-35 R3/R4、Q1～Q14 裁定：删除 `S2.3-1d` 占位注记；更新 §4.1 `@safe` 放行 6 类直访 + 同名遮蔽（Q13）+ `ARENA_STALE_ACCESS`；更新 §4.2 单对象 `get()?` 借用位置（Q12/Q14）与复制位置边界（含附录 F E-m1 `p.f` 不查冲突 vs 整值复制/`get_opt()` 查冲突）；更新 §4.7 退役 `W0204`、确立 R4 `E0322` 局部溯源；更新 `ArenaError.Borrowed` 与 `active_reads` 侧表说明 |
| `docs/design/specs/core/02_ownership_and_borrowing.md` | §2.3.1 第 4 条与 §4.1 借用绑定受控入口列表补入 `val r = p.get()?` 与 `val g = p.get_mut()?` |
| `docs/design/specs/core/04_errors_and_effects.md` | §7.4 `FaultCode` 枚举清点同步 `ArenaStaleAccess`（15 → 16） |
| `docs/design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md` | 落实交接事项：附录 F E-m1 复制位置冲突原则、E-m2 修正 §5 P10 笔误、R3 借用位置清单补 `foo(p.get()?)` / `p.get()?.m(...)` |

### 2.3 编译器核心模块

| 模块 | 文件 | 改动摘要 |
| :--- | :--- | :--- |
| **`@safe` 单一入口** | `compiler/src/verify/safe_attr.ts` | `SAFE_SUPPRESSIBLE` 删 `W0204` 增 `E0329`；`collectFnSafeScope` 复用 `collectClosureBodySpans`（Q10）；`collectClosureBodySpans` 补递归 `captures`；支持 `emitUnused: false` 供 `sema/check.ts` 复用判定残余错误 |
| **覆盖不变式协同** | `compiler/src/sema/check.ts` | 第 146 行 `assertTyCoverage` 门控改为先调用 `applySafeSuppressions(..., { enableStmt: true, emitUnused: false })` 再检查残余错误 |
| **直访定型与成员访问** | `compiler/src/verify/decl_check/member_access.ts` | 字段读先校验内层字段存在性（缺字段报 `E0339` 不报 `E0329`）；方法调用支持非内建闭集穿透至 `T`（含 `isTraitValueMethodAllowed`）并报 `E0329`；删除 `TEMP(T13)` 标记 |
| **调用签名与左值定型** | `compiler/src/verify/decl_check/call_sig.ts` | `sigOf`（`:201-206, :247`）非内建方法解包 `arena` 查 `T` 签名；`lvalueType`（`:858`）剥 `arena`（字段与切片下标）算真实左值类型而非退回 `OPAQUE` |
| **表达式定型** | `compiler/src/verify/decl_check/synth.ts` | `:502` 去掉字段读 `?? OPAQUE` 兜底，字段不存在时已由 `member_access` 报 `E0339` |
| **语句与调用检查** | `compiler/src/verify/decl_check/check.ts` | `AssignStmt`（`:1821-1837`）对 `deref`/`field`/`index` 仅在末级 `arena` 间接处检查只读 `E0324`，不因 `E0329` `break` 跳过后续路径/下标/右值检查；`CallExpr`（`:1118-1121`）在 `arena` 内建方法实参个数（`E0346`）或类型（`E0345`）不匹配且 `T` 有同名方法时附加 `(*p).m(...)` 提示；`ForStmt` 对 `arena(mut) []T` 发射 `W0306` |
| **CFG 类型工具（D246）** | `compiler/src/verify/borrow_cfg/types.ts` | `autoDeref` 穿透 `ARENA_READ`/`ARENA_MUT`；`elemType` 支持 `ARENA_SLICE`/`ARENA_MUT_SLICE` |
| **R4 局部溯源单一模块** | `compiler/src/verify/arena/arena_provenance.ts`（或并入 `verify/arena/arena_ownership.ts`） | 单一承载局部 `BumpArena` 产物溯源、同函数字段/容器字面量传播、移出豁免（`own a` 同返/同移）与 `E0322` 发射；并承接 `E0202` 域锁判定辅助 |
| **所有权与借用检查** | `compiler/src/verify/ownership_checker.ts` | 删除全部 `W0204` 发射；接入 `verify/arena/` R4 `E0322` 判定；修复 `originOf` / `arenaDomainLockOfExpr` 的 `case "deref"`（`*s` 产 `ARENA_TOK_PREFIX` / `ARENA_MSLICE_PREFIX` 并报 `E0328` / `E0202`，`*s` 于 `arena(mut) []T` 报 `W0306`）；单对象 `get()?` 借用位置登记 `arenaDomainLock`；`placeWriteError`（`:3223`）严格区分 `ARENA_MUT`/`ARENA_MUT_SLICE` 与只读形态（只读 `mut *p` / `(*p).mut_m()` / `mut p.f` / `mut s[i]` / `fn[mut ...]` 报 `E0324`） |

### 2.4 手写变体清单根治触点

| 文件与位置 | 现状隐患 | 根本修法 |
| :--- | :--- | :--- |
| `compiler/src/backend/js/gen.ts:537-547` | 手写硬编码 `BoundsError` / `HandleError` / `ArenaError: ["Invalid"]` / `CastError` / `StrError` 变体数组，与 `domains.jni` 脱节 | 改为从 `../sema/builtins.ts` 导入 `BUILTIN_ERRORS_ACTIVE`，循环按真值源动态生成错误变体表 |
| `compiler/src/sema/type_id.ts:588-590` | 手写 `evalEnumLayout(14, Array.from({ length: 14 }, ...))` 计算 `FaultCode` 布局（当前已落后于 `marker.jni` 的 15 项，本单后将变 16 项） | 改为从 `./builtins.ts` 导入 `FAULT_CODE_VARIANTS`，以 `FAULT_CODE_VARIANTS.length` 动态计算 |
| `compiler/src/sema/builtin_sync.ts:634-650` | 兜底常量 `FAULT_CODE_NAME_MAP` 手写 15 项（虽正常路径从 `marker.jni` AST 动态派生 `:1354`） | 补齐 `ArenaStaleAccess: "ARENA_STALE_ACCESS"`，确保兜底路径与 `marker.jni` 一致 |

### 2.5 1b 遗留收尾逐文件清单

1. **删除已退役诊断 `W0204` 语料目录（3 文件）**：
   - `compiler/tests/spec_corpus/W0204/W0204-N1.jn`
   - `compiler/tests/spec_corpus/W0204/W0204-N2.jn`
   - `compiler/tests/spec_corpus/W0204/W0204-P2.jn`
2. **因 `W0204` 退役需同步更新 `@safe` 注解的 12 个 `spec_corpus` 文件**（原先 `@safe` 仅用于消 `W0204`，退役后会触发 `W0307`）：
   - `compiler/tests/spec_corpus/E0322/E0322-P1.jn`
   - `compiler/tests/spec_corpus/E0327/E0327-N1.jn`、`E0327-P1.jn`
   - `compiler/tests/spec_corpus/E0328/E0328-P1.jn`
   - `compiler/tests/spec_corpus/E0515/E0515-N48.jn`、`E0515-N49.jn`、`E0515-N50.jn`、`E0515-P32.jn`、`E0515-P33.jn`、`E0515-P34.jn`
   - `compiler/tests/spec_corpus/W0307/W0307-N2.jn`、`W0307-P1.jn`（`W0307-P1` 改为 `@safe` 放行 `E0329` 或消 `W0306` 正例；`W0307-N2` 同步文案）
3. **`E0322` 转正与 `E0329` 语料扩充**：
   - `compiler/tests/spec_corpus/E0322/E0322-N1.jn`（从 `mode: known` 转为 `mode: run`）及新增 `E0322-N2..N6`、`E0322-P2..P3`（覆盖局部 `BumpArena` 逃逸 5 维变体 + `Document { arena: own a, root: r }` 打包同返正例）
   - `compiler/tests/spec_corpus/E0329/` 补齐 `@safe` 放行 6 类直访正例、Q10 嵌套闭包不继承、Q13 同名遮蔽、只读直访写拒、视图逃逸 `E0328`、可空窄化禁令等
4. **残余“无品牌 / 不带品牌”措辞清理**：
   - `compiler/tests/spec_corpus/`（19 文件，实测 `git grep` 清点）：`E0202/E0202-N72..N77.jn`、`E0202/E0202-P33.jn`、`E0216/E0216-N40.jn`、`E0324/E0324-N1.jn`、`E0324/E0324-P1.jn`、`E0325/E0325-N1.jn`、`E0328/E0328-N1.jn`、`E0328/E0328-N2.jn`、`E0329/E0329-N1..N4.jn`、`E0329/E0329-P2.jn`、`W0306/W0306-N1.jn`、`W0306/W0306-N2.jn`、`W0306/W0306-P1.jn`
   - `compiler/src/`（11 文件）：`verify/arena/arena_ownership.ts`、`verify/arena/arena_typing.ts`、`verify/borrow_cfg/types.ts`、`verify/decl_check/{call_sig,codes,compat,context,patterns}.ts`、`verify/ownership_checker.ts`、`verify/safe_attr.ts`、`sema/builtins_ast.gen.ts`（随 `builtin-sync` 自动更新）
   - `docs/design/specs/next/09_attributes_registry.md`
5. **编译器单测同步**：
   - `compiler/tests/diagnostics/run_tests.ts`（`:48-51, :69, :86`：退役码 14→15、别名 27→28、`used.size` 保持 109（`-W0204 +E0322`）、`PANIC_LEVELS.ARENA_STALE_ACCESS === "可恢复"`）
   - `compiler/tests/builtins/run_tests.ts`（`:797-813` T16 穷尽 `match` 补 `FaultCode.ArenaStaleAccess -> 15`；新增单测锁定 `FaultCode` 布局变体数 == `FAULT_CODE_VARIANTS.length` 及 `gen.ts` `ArenaError` 变体集合 == `BUILTIN_ERRORS_ACTIVE.get("ArenaError")`）

---

## 3. 核心架构落点（坑 1）

### 3.1 `@safe` 放行 `E0329` 与 `W0307` 单一入口

- **单一真值判定点**：`compiler/src/verify/safe_attr.ts` 中的 `applySafeSuppressions` 是全编译器唯一负责 `@safe` 覆盖区收集、诊断过滤与 `W0307` 发射的入口。`decl_check` 与 `ownership_checker` **绝不**自行查询 `@safe` 属性来决定是否报 `E0329`——上游始终按统一规则发射 `E0329`，再由 `applySafeSuppressions` 统一判断命中与消警/放行计数。
- **`assertTyCoverage` 协同**：`sema/check.ts:146` 位于 `decl_check` 之后、`ownership_checker` 之前，此前以 `declDiags` 是否有任意错误决定是否跳过 `assertTyCoverage`。由于 `@safe` 放行的 `E0329` 在 `decl_check` 阶段必然已发射，若不先过滤，`@safe` 函数将绕过覆盖不变式检查。修法：在 `sema/check.ts:146` 调用同一 `applySafeSuppressions(core, [...resolved.diagnostics, ...declDiags], { enableStmt: true, emitUnused: false })` 得到残余诊断后再判 `hasErr`——既零复制逻辑，又保证 `@safe` 函数内所有值位置表达式（含直访结果）100% 具确定类型。
- **Q10 闭包体边界**：`collectFnSafeScope`（`safe_attr.ts:147`）改用 `collectClosureBodySpans(fn.body, excludedSpans)`，与语句级完全一致。经核验既有语料 `W0201-P2.jn` / `W0201-P4.jn`：`W0201` 报在 `ClosureExpr.captures` 位置（`fn[g]()`），位于 `ClosureExpr.body.span` 之外，因此函数级 `@safe` 仍正常消除 `W0201`，而闭包体内部（`{ return p.kind }`）的 `E0329` / `W0201` 均被正确排除。同时在 `collectClosureBodySpans` 返回前遍历 `obj.captures`，防止捕获初始化表达式内嵌套的闭包漏排。

### 3.2 R4 局部溯源（`E0322`）落于 `verify/arena/` 单一模块

- 新建 `compiler/src/verify/arena/arena_provenance.ts`（或并入 `verify/arena/arena_ownership.ts`），作为 `arena` 局部溯源的唯一实现：
  - **状态生命周期**：定义不可泄漏到模块级的 `ArenaProvenanceState`（按函数词法栈帧随 `OwnershipChecker` 实例创建与释放），杜绝在 `ownership_checker.ts` 再维护第二套 `arenaDomainSrc` / 局部域追踪表。
  - **来源判定（R4 规则 1）**：仅当 `BumpArena` 绑定属于**当前函数局部所有**（`val`/`var` 局部声明或局部宿主结构体拥有字段；形参 `a: BumpArena`、`mut a: BumpArena`、`own a: BumpArena` 若非本函数新建则按调用方域看待——注：`own a: BumpArena` 作为移入参数在函数返回时同样会在本函数作用域尾析构，因此**局部拥有集合** = `val`/`var` 局部 `BumpArena` + `own` 参数 `BumpArena`，不含只读/可变借用形参）时，其直接产物（`new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice*`、`a.empty_slice()`）及派生（`at`、子切片 `s[i..j]`、绑定复制/重赋值、装入局部结构体/元组/数组字面量）标记所属局部域 ID 集合 `localArenaIds: ReadonlySet<number>`。
  - **移出豁免（R4 规则 3）**：在 `return expr` 或存入外部目标语句上，若同一表达式（或先前已移入同一返回/目标复合值，如 `val d = Doc { arena: own a, root: r }; return d`）已将该 `localArenaId` 对应的 `BumpArena` 以 `own` 移出，则该域不再在函数出口析构，不报 `E0322`；若仍留在本函数栈上析构，则无条件报 `E0322`（`@safe` 不可豁免）。
  - **传播边界（R4 规则 2）**：不跨用户函数调用返回值、不进 `Vec.push` / `Map.set` 元素级追踪，保持零误报且分析线性可控。

### 3.3 单对象 `get()?` 借用位置判定（Q12 / Q14）与 `E0202` / `E0328` 消费

- 在 `ownership_checker.ts` 中区分单对象 `arena T` / `arena(mut) T` 调用 `.get()?`（含 `PropagateExpr` 包裹）的上下文角色：
  - **借用位置**：① 直接局部绑定 `val r = p.get()?` / `val r: T = p.get()?`（`r` 存活期内持 `arenaDomainLock`，期间 `drop a` / 覆写 `a` 或宿主报 `E0202`）；② 只读实参 `foo(p.get()?)`；③ 方法接收者 `p.get()?.m(...)`（若方法返回视图 `str`/`[]U`，该视图携带 `ARENA_TOK_PREFIX` 并在逃出函数时报 `E0328`）。
  - **复制位置**：`return p.get()?`、`val v: T = *p`、`return *p`、复合字面量字段/元素初值 `S { f: p.get()? }` / `(p.get()?, ...)` / `[p.get()?]`——按位复制 `TrivialCopy` 值，不建立长寿 `arenaDomainLock`。
- 显式解引用 `*s`（`s: arena str` / `arena []T` / `arena(mut) []T`）在 `originOf` `case "deref"` 中与 `s.get()?` 完全同构：产出 `ARENA_TOK_PREFIX`（`arena(mut) []T` 另记 `ARENA_MSLICE_PREFIX`）并在 `arenaDomainLockOfExpr` 中登记域锁，从而修复 `n07_safe_view_escape` 当前误报 `E0207` 的缺陷，准确报 `E0328`。

### 3.4 Q13 同名遮蔽与 `D246` 根本修复

- **Q13 同名遮蔽**：`call_sig.ts` 解析 `p.m(...)` 时，先查 `arenaBuiltinMethodSig`（内建闭集优先）；仅当 `m` 不在内建闭集时解包 `arena` 查内层 `T` 方法并由 `member_access.ts` 报 `E0329`。当 `m` 命中内建闭集且实参个数不匹配（`check.ts:1118` 报 `E0346`）或实参类型不匹配（`checkArgs` 报 `E0345`）时，检查内层 `T` 是否存在同名方法；若存在，在诊断消息末尾附加 `"；当前解析为 arena 内建方法，若需调用目标类型同名方法请写 (*p).m(...)"`。（说明：P-35 §5 N18 表格把 `p.get(1)` 简记为 `E0345`，按 `next/08` 现行分类，实参个数不符统一为 `E0346_ARG_COUNT_MISMATCH`、实参类型不符为 `E0345_TYPE_MISMATCH`；两者均挂同款提示，不破坏全语言 `E0346` 口径。）
- **`D246` 根本修复**：根因在于 `borrow_cfg/types.ts` 的 `autoDeref` 未剥离 `ARENA_READ`/`ARENA_MUT` 且 `elemType` 未处理 `ARENA_SLICE`/`ARENA_MUT_SLICE`，导致 `ownership_checker.ts:3262`（`placeWriteError`）遍历 `p.children[0].inferred = 1` 与 `s[0].inferred = 1` 时中间步骤 `ty === null` 而落入 `:3251` 误报 `E0106`。修法在 `borrow_cfg/types.ts` 单点补齐 `arena` 剥壳与切片元素提取，并在 `placeWriteError` 逐段跟踪写权限——经过 `ARENA_MUT`/`ARENA_MUT_SLICE` 时置可写，经过 `ARENA_READ`/`ARENA_SLICE` 时置只读，最终末级为只读时精准报 `E0324` 而非误报 `E0106` 或静默放过。

---

## 4. 单对象 `get()?` 改为借用的全仓影响面

全仓扫描所有含 `arena` / `BumpArena` 且调用 `.get()` 的 `.jn` 文件（覆盖 `compiler/tests/spec_corpus/`、`docs/tests/`、`docs/design/specs/next/04_arena.md`）：

| 文件与位置 | 写法 | 归类（Q12/Q14） | 改后静态检查结果 | 是否意外拒绝 |
| :--- | :--- | :--- | :--- | :--- |
| `compiler/tests/spec_corpus/E0329/E0329-P2.jn:11` | `val n1: Node = p.get()?`（`p` 为形参，未 `drop` 域） | 借用位置 | 零诊断（不变） | 否 |
| `docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/r02_pattern_positive.jn:11` | `val v: Node = n.get()?`（`n` 为形参） | 借用位置 | 零诊断（不变） | 否 |
| `docs/tests/2026-11-23_p35_brandless_arena_probes/review/cx02_get_borrow_default_track.jn:7` | `val prev: Node = p.get()?; ... p.set(next)?`（`p` 为形参，静态无局部域可溯） | 借用位置（运行期冲突留 `S2.3-2` 返回 `ArenaError.Borrowed`） | 零诊断（不变，符合 P-35） | 否 |
| `docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs` (`p01_get_explicit`) | `val n = p.get()?; return n.kind`（`p` 为形参） | 借用位置 | 零诊断（不变） | 否 |
| `docs/design/specs/next/04_arena.md:328,476,603` | `val n = node.get()?` / `doc.root.get()?.title()` | 借用位置（`:476` 为 Q14 方法接收者借用，返回 `String.from_str(...)` 副本） | 合法（符合 P-35） | 否 |
| `E0202-N72..N77`、`E0328-N1..N2`、`W0306-N2` | 均为 `arena str` / `arena []T` / `arena(mut) []T` 的 `.get()?` | 原本即为视图借用 | 行为不变 | 否 |

> **结论**：单对象 `get()?` 改为借用位置后，全仓已有语料与示例**零意外新增拒绝**，无需停单请裁。

---

## 5. 失败关闭（FC）防线清单（按 AST 消费点系统清点）

`@safe` 放行 `E0329` 后，原本被 `E0329` 掩盖的下游检查路径全部暴露为可执行静默通过面。以下按 AST 消费点逐一清点并锁定防线：

| 编号 | AST 消费点 | 暴露风险（若不加固） | 失败关闭防线 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `FieldExpr` / `OptChainExpr`（字段读 `p.f`、`p.missing`） | `member_access.ts:321` 先报 `E0329` 直接返回、`synth.ts:502` 兜底 `?? OPAQUE`，`@safe` 消掉 `E0329` 后 `p.nonexistent` 会静默通过 | 先校验内层类型字段存在性（不存在直接报 `E0339` 且不报 `E0329`）；`synth.ts:502` 删除 `?? OPAQUE` 兜底；`assertTyCoverage` 对 `@safe` 函数生效 |
| **FC-2** | `AssignStmt` — `field` / `index` / `deref` 路径写（`p.f = v`、`*p = v`、`p.ro_children[0].f = v`、`p.children["bad"].f = v`、`p.f = "wrong"`） | `call_sig.ts:858` `lvalueType` 遇 `arena` 退回 `OPAQUE` 且 `check.ts:1831,1835` 报 `E0329` 后 `break`，导致字段存在性、下标类型、只读检查、右值类型相容全部跳过；`AssignStmt` `deref` 分支（`:1821`）未查只读 `E0324` | `lvalueType` 完整穿透 `arena` 字段与切片下标算出真实左值类型；`AssignStmt` 路径循环不因 `E0329` `break`，持续检查每步字段/下标与右值类型相容；仅对路径上**末级** `arena` 间接检查写权限（中间读步骤仅报 `E0329`，末级只读报 `E0324`）；`deref` 写 `*p = v` 同查末级只读报 `E0324` |
| **FC-3** | `CallExpr` — 方法穿透与同名遮蔽（`p.m()`、`(*p).m()`、`p.mut_m()`、`p.get(1)`、`p.eq(123)`） | `call_sig.ts:205` 对非内建方法返回 `null` 导致参数个数与类型检查跳过；只读 `p.mut_m()` / `(*p).mut_m()` 若 `ownership_checker` 未区分只读 `arena` 会静默通过 | `call_sig.ts` 非内建方法解包 `arena` 返回真实 `T` 方法签名；`member_access.ts` 复核 `isTraitValueMethodAllowed`；内建闭集优先，参数个数不符报 `E0346`、类型不符报 `E0345` 且目标有同名方法时附 `(*p).m(...)` 提示；只读 `arena` 调 `mut self` 方法报 `E0324` |
| **FC-4** | `UnaryExpr(*)` 显式解引用读与隐式脱壳（`*p`、`*s`、`take(p.text)`） | `n07`（`return *p.text`）因 `originOf` `case "deref"` 未产出 `ARENA_TOK_PREFIX` 误报 `E0207` 而非 `E0328`；`*s` 对 `arena(mut) []T` 未发 `W0306` | `originOf` 与 `arenaDomainLockOfExpr` 的 `case "deref"` 对 `ARENA_STR`/`ARENA_SLICE`/`ARENA_MUT_SLICE` 与 `s.get()?` 同构（逃逸报 `E0328`、域失效报 `E0202`）；`arena(mut) []T` 经 `*s` 借只读切片报 `W0306`；省略 `*` 的隐式脱壳仍报 `E0216`（`@safe` 不可豁免） |
| **FC-5** | `IndexExpr` 与 `ForStmt`（`s[i]`、`s[i] = v`、`s[i].f = v`、`for x in s`） | `s[0].f = 1` 原触发 `D246` 误报 `E0106`；只读 `arena []T` 写 `s[0] = v` / `s[0].f = 1` 需稳定报 `E0324`；`for x in mut_slice` 需报 `W0306` | `borrow_cfg/types.ts` 支持 `arena` 切片元素类型；`IndexExpr` 强制检查下标 `isize` 类型；只读切片元素写与元素字段写均报 `E0324`；`for x in s`（`s: arena(mut) []T`）报 `W0306` 且循环变量派生视图逃逸报 `E0328` |
| **FC-6** | `mut` 实参与闭包 `mut` 捕获（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`fn[mut p.f]`） | `ownership_checker.ts:3223` 将任意 `isArenaPtrType` 视作 `arenaMutWritable = true`，导致只读 `arena T` / `arena []T` 在 `@safe` 下可被传入 `mut` 实参或 `mut` 捕获 | `ownership_checker.ts` 精确拆分 `isArenaMutRefType`/`isArenaMutSliceType` 与只读形态；经只读 `arena` 路径作 `mut` 实参或 `mut` 捕获一律报 `E0324`（`@safe` 不可豁免） |
| **FC-7** | 模式解构（`match` / `if is` / `guard is` / `val` 解构） | 绕过 `E0329` 直接把 `arena Node` 解构为 `Node { kind: k }` | `decl_check/patterns.ts` 保持对 `arena` 指针直接解构发 `E0329`（匹配 `null` 外层壳与先 `get()?` 再解构合法），确保嵌套字段/枚举载荷/别名变体全覆盖 |
| **FC-8** | 控制流可空窄化（`if p.opt != null { return p.opt }`、`if s[i].opt != null`） | `@safe` 放行 `E0329` 后若错误允许 `arena` 字段窄化，将引入别名写篡改（T12b） | 维持 `narrowing` 对 `arena` 胖指针字段与切片下标路径永不窄化，始终报 `E0345`（A-m5，`@safe` 不可豁免） |
| **FC-9** | `@safe` 边界与不可豁免错误（`E0322`、`E0328`、`E0202`、`E0216`、`E0324`、`E0345`） | 函数级 `@safe` 穿透嵌套闭包体导致逃逸闭包免审；`.jni` 标 `@safe`；空 `@safe("")`；无作用 `@safe` 漏报 `W0307` | `SAFE_SUPPRESSIBLE` 严格闭合为 `{ W0201, W0306, E0329 }`；函数级与语句级 `@safe` 均排除嵌套 `ClosureExpr.body`（Q10）；`.jni` 与空理由均报 `E0112`；未放行 `E0329` 且未消 `W0201`/`W0306` 一律报 `W0307` |
| **FC-10** | 内建错误与故障码单源同步（`ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess`） | `gen.ts` 与 `type_id.ts` 手写副本继续漂移，造成运行期缺变体或 `sizeof`/`typeid` 布局错位 | `gen.ts` 改读 `BUILTIN_ERRORS_ACTIVE`，`type_id.ts` 改读 `FAULT_CODE_VARIANTS.length`，并用单测强锁定 |
| **FC-11** | **1d 至 `S2.3-2` 运行期边界** | `S2.3-1d` 放行了 `@safe` 直访静态检查，但 `jrt` 尚未实现 `BumpArena` 运行期对象与校验逻辑 | `S2.3-1d` 至 `S2.3-2` 之间，任何依赖 `BumpArena` 构造或运行的程序在 `jrt run` 中继续因未定义名字 `BumpArena` 拒绝执行（失败关闭），绝不静默跳过运行期校验；相关语料标 `exec: skip` 留待 `S2.3-2` 解锁 |

---

## 6. 基线实测与先红用例

### 6.1 `HEAD ee3f6252` 基线实测

- **`spec_corpus --strict`**：覆盖 `122 / 122` 诊断码；共 `1958` 用例（`run 1927 / 1927` 全过、`gap 26`、`known 5` 含 `E0322-N1`）。
- **`spec_audit`**：D1 `22`、D2 `0`、D3 `18`。
- **P-35 作者 19 探针 + 复核 16 探针实测（`run_probes.mjs` + `review/run_review_probes.mjs`，`--allow-vnext`）**：

| 探针 | 当前实测（`ee3f6252`） | 本单目标状态 | 说明 |
| :--- | :--- | :--- | :--- |
| `p01_get_explicit` / `p07_get_opt_null_check` | 零诊断 | 零诊断 | 维持绿 |
| `p02_safe_fn_direct_read` / `p04_safe_stmt_direct` | `E0329,W0307`（**红**） | 零诊断 | `@safe` 放行 `E0329` |
| `p03_safe_fn_direct_mut` | `E0106,E0329,W0307`（**红**） | 零诊断 | `@safe` 放行 + `D246` 修复 |
| `p05_doc_return_no_w0204` | `W0204`（**红**） | 零诊断 | `W0204` 退役 + `own a` 同返豁免 `E0322` |
| `p06_dyn_closure_typeid` | `W0204,E0329,W0307`（**红**） | 零诊断 | `W0204` 退役 + `@safe` 放行 |
| `n01_direct_without_safe` / `n03` / `n04` / `n08` / `n09` / `n12` | `E0329` / `E0112,E0329` / `W0307` / `E0105` / `E0105` / `E0329` | 保持（`n03` 仅 `E0112,E0329`；`n12` `jrt` 仍不可执行） | 维持红/拒 |
| `n02_safe_stmt_closure_escape` | `E0329,W0307` | `E0329,W0307` | 闭包不继承 `@safe` |
| `n05_local_arena_escape` | **零诊断（红，漏报！）** | `E0322`（且 `@safe` 不豁免，`W0307` 提示无用 `@safe`） | R4 局部溯源补齐 |
| `n06_safe_readonly_write` | `E0324,W0307` | `E0324,W0307` | 只读写入拒绝 |
| `n07_safe_view_escape` | `E0207,E0329,W0307`（**红，码错**） | `E0328` | `*p.text` 改为 `E0328` 且 `@safe` 放行 `E0329` |
| `n10_safe_implicit_deref` | `E0216,E0329,W0307` | `E0216`（`@safe` 放行 `p.text` 字段读的 `E0329`，但 `E0216` 不可豁免） | 隐式脱壳不可豁免 |
| `n11_safe_narrowing_forbidden` | `E0329,E0345,W0307` | `E0345`（`@safe` 放行 `E0329`，但窄化仍报 `E0345`） | 可空窄化禁令 |
| `review/cx01_ro_method_kill` | `W0204,E0329` | `E0329`（`make_doc` 不再报 `W0204`；`p.peek` 无 `@safe` 仍报 `E0329`） | `W0204` 退役 |
| `review/v01` / `v05` / `v06` | `E0329,W0307`（**红**） | 零诊断 | `@safe` 放行字段写与只读方法 |
| `review/v02` / `v03` / `v03b` / `v03c` | `E0106,E0329,W0307`（**红**） | 零诊断 | `D246` 根本修复 + `@safe` 放行 |
| `review/cx02` / `cx03` / `v04` / `v07..v11` | `0` / `0` / `0` / `E0105,E0515,E0105,E0202,E0105` | 保持不变 | 零回归 |

### 6.2 实施期先红探针五维规划（SOP §3）

按交接单与 SOP §3 第 5 步，实施期将在写实现代码前先建红用例，覆盖以下 5 个维度：
1. **类型别名与泛型展开**：`type RN = arena Node`、`type RM = arena(mut) Node`、`type RS = arena(mut) []Node` 在 `@safe` 下读/写、方法穿透、同名遮蔽、`E0322`、`D246` 全部同构。
2. **括号包裹与链式路径**：`(p).kind`、`(*p).kind`、`((p.children)[0]).inferred = 1`、`h.m.kind = 1`、`h.ro.kind = 1`（中间只读 vs 末级只读）。
3. **跨模块与 `.jni` 蓝图边界**：跨模块导出 `struct Node` + `impl Node` 方法穿透与同名遮蔽；`.jni` 写 `@safe` 报 `E0112`；跨模块返回 `Document { arena: own a, root: r }` 合法、单独返回 `r` 报 `E0322`。
4. **`@safe` 闭包与作用域隔离（Q10）**：函数级 `@safe` 内嵌套闭包体直访仍报 `E0329`；语句级 `@safe` 附着在闭包声明或捕获初始化器含嵌套闭包均不穿透；闭包内自写语句级 `@safe` 合法放行；`W0201` 闭包捕获消警不退化。
5. **失败关闭对抗用例（FC-1～FC-10）**：`@safe` 下 `p.missing`（`E0339`）、`p.kind = "bad"`（`E0345`）、`*ro = v`（`E0324`）、`(*ro).mut_m()`（`E0324`）、`f(mut *ro)` / `f(mut ro.kind)` / `f(mut ro_s[0])` / `fn[mut ro.kind]`（`E0324`）、`return *p.text`（`E0328`）、`p.get(1)`（`E0346` + 提示）、`p.eq(123)`（`E0345` + 提示）、`val r = p.get()?; drop a; r.kind`（`E0202`）、`FaultCode` 变体数与 `gen.ts` 错误变体单测锁定。

---

## 7. 影响面预测

> 说明：`impact_scan` 仅对比两棵树中**内容（sha256）相同**的 `.jn`/`.jni` 文件。本单会修改/删除的 `spec_corpus` 文件（如 `W0204/*`、`E0322-N1/P1`、12 个 `@safe` 语料、19 个注释清理语料）将归入“内容不同/仅一边有”，不进入以下三组。以下预测基于全仓 `checkFile` 实测（含默认与 `--allow-vnext`），涵盖所有未被本单改动的只读文件。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/cx01_ro_method_kill.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v01_ro_param_field_write.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v02_slice_elem_write_via_field.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v03_slice_param_elem_write.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v03b_slice_mut_param_elem_write.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v03c_slice_var_local_elem_write.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v05_ro_method_direct.jn",
    "docs/tests/2026-11-23_p35_brandless_arena_probes/review/v06_ro_method_deref.jn",
    "docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h01_readonly_write_paths.jn",
    "docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h03_direct_access_failclosed.jn",
    "docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h09_escape_w0204.jn",
    "docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h10_escape_positive_and_safe.jn",
    "docs/tests/2026-11-23_s2_3_1a_arena_gate_typing_probes/h22_safe_scopes.jn"
  ]
}
```

逐项原因：
- `review/cx01_ro_method_kill.jn`：单文件检查自带 `E0501` 与 `E0329`，因 `W0204` 退役失去 `W0204`（仍有错误，归 `other_change`）。
- `review/v01`、`v02`、`v03`、`v03b`、`v03c`、`v05`、`v06`：单文件检查自带 `E0501`，因 `@safe` 放行 `E0329` 与 `D246` 修复失去 `E0329` / `W0307` / `E0106`（仍带 `E0501`，归 `other_change`）。
- `s2_3_1a/h01_readonly_write_paths.jn`：因 `W0204` 退役失去 `W0204`（保留只读写错误，归 `other_change`）。
- `s2_3_1a/h03_direct_access_failclosed.jn`：L22 `s[0].kind = 1` 因 `D246` 修复失去 `E0106`（保留 `E0329` 与其余直访错误，归 `other_change`）。
- `s2_3_1a/h09_escape_w0204.jn`：基准 0 错误 9 `W0204`，退役后 0 错误 0 警告（归 `other_change`）。
- `s2_3_1a/h10_escape_positive_and_safe.jn`：基准带 `E0311` + `W0204` + `W0307`，退役后失 `W0204`、增 `W0307`（归 `other_change`）。
- `s2_3_1a/h22_safe_scopes.jn`：基准带 `E0205`/`E0212` + `W0204`/`W0306`/`W0307`，退役后失 `W0204`（归 `other_change`）。

---

## 8. 规模评估

- **编译器核心改动**：约 10～12 个源码文件（含新建 `verify/arena/arena_provenance.ts` 与 `gen.ts`/`type_id.ts`/`builtin_sync.ts` 根治），预计净增量约 +350 / -180 行，结构高度内聚于 `verify/safe_attr.ts`、`verify/decl_check/`、`verify/borrow_cfg/types.ts`、`verify/arena/` 与 `verify/ownership_checker.ts`。
- **真值源、规范与生成物**：5 个真值源 + 4 个规范/提案文档 + 5 个自动生成物（全部由 `*-sync` 一键生成）。
- **语料与单测**：删除 3 文件、更新约 32 文件（含 19 个 1b 注释收尾与 12 个 `W0204` 关联语料）、新增约 15～20 个五维正反例及 2 组单测。
- **可否一次交付**：**可以一次交付，无需拆单。** R3 `@safe` 放行、R4 `E0322`、`W0204` 退役、`D246` 修复与手写变体清单根治共享同一套真值源切换与语料回归面，拆开反而会造成 `W0204` / `W0307` / `E0329` 的半成品过渡态。

---

## 流程摩擦

1. `docs/handoff/T-20261124-s2-3-1d-safe-direct-access.md`（完成标准 §"回归"）要求实施方达到“`regress --full` 全绿”，与 `docs/rules/implementation_sop.md` §5（实施方按 G4 分档仅跑 `regress` + `--catalog`，规定“交接单不得把实施方门禁提升到 `--full` / `--with-cli`”，例外仅限新增模块级可变状态或改动交叉验证/`state_reset`）冲突；本单零新增模块级可变状态且不改 `state_reset`，后续实施阶段将按 `implementation_sop.md` §5 执行 G4 门禁并留 `--full` 给验收线（同时在日志和回执中如实说明）。
