# `M0.2.3` C99-3 准出前置清障与收官计划（`C99-P0` / `C99-P1a` / `C99-P1b` → `C99-3`）

- **状态**：📦 **已归档（2026-12-11：`C99-P0` / `C99-P1a` / `C99-P1b` → `C99-3` 全部 4 单均已通过独立验收合入，`v0.2.0` 已发布）** *(原定案态：v1.1，2026-12-08 用户确认 `REM-Q1 = A`、`REM-Q2 = 同意 ① + ②`)*
- **上位计划**：[`2026-12-07_m0_2_3_c99_backend_plan.md`](./2026-12-07_m0_2_3_c99_backend_plan.md)（`M0.2.3` 与 `v0.2` 正式准出）
- **权威输入**：
  - 两轮评审定稿问题报告：[`docs/tests/2026-12-08_c99_3_full_diff_problem_analysis.md`](../../tests/2026-12-08_c99_3_full_diff_problem_analysis.md)（v2.0，含 `agy-design` 附录 A 与 `claude-acceptance` 附录 B 全量实证）
  - 现行零债规范卷：[`R01`–`R17`](../../design/specs/README.md)（尤其 [`R01 §6.2`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md)、[`R03`](../../design/specs/reference/03_traits_and_generics.md)、[`R04 §1.1`](../../design/specs/reference/04_errors_and_effects.md)、[`R08 §2.6`](../../design/specs/reference/08_ownership_and_borrowing.md)）与 [`P-01 v2.2` §4.1](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)
  - 编译器架构与避坑纪律：[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md)、[`implementation_sop.md`](../../rules/implementation_sop.md)、[`acceptance_sop.md`](../../rules/acceptance_sop.md)

---

## 1. 背景与清障目标

在 `B-20261208-c99-3-diff-exit`（`C99-3`）首次全量执行 `c99_diff.ts --full / --bits32 / --fuzz-samples 100` 时，常驻门禁档 E50 已 `72/72` 全绿（`55.3s`），但全量 `spec_corpus`（`749` 项 = `579` 通过 + `26` 豁免 + `144` 失败）与 `--bits32` 子集暴露出基线既有缺陷，经两轮独立评审核实并完成 **144 / 144 零遗漏归类**，准确底数如下：

| 级别 | 类别 | `--full` 项数 | `--bits32`（子集） | 留出探针补充 | 处置目标 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **P0 🔴** | 内存安全红线（Double-Free ×2 / UAF ×1 / SIGSEGV ×1 / 32 位泄漏 ×1）+ 静默错码与语义分叉（5 根因 / 8 项） | **12** | **1** | 2（`q7` 可空 `?` 两次、`q8` 结构体字段 `?` 单次） | **第 1 单 `C99-P0` 100% 清零** |
| **P1 🟠** | 结构性单态化 / 降级 / 代码生成缺口（8 大簇，含原误判为 v0.3/v0.4 的 5 条与盲区预扫揪出的 4 条） | **86** | 0 | 0 | **第 2a 单 `C99-P1a` + 第 2b 单 `C99-P1b` 100% 清零** |
| **P2-B ⚪** | 测试收集器口径（`E0339-P54`）+ 2 条语料自身缺陷勘误（`E0339-P60/ext.jn`、`E0313-P5.jn`） | **3** | 0 | 0 | **并入第 2b 单 `C99-P1b` 清零** |
| **P2-A ⚪** | `c99_diff.ts` 驱动包装（30）、包装自洽（3）、`str`/`<value>` 序列化比对（6） | **39** | 0 | 0 | **第 3 单复工 `C99-3` 清零并封死 `<value>` 静默跳过** |
| **P2-C ⚪** | 规范/路线图明文排除项（仅 `import c` 归 `v0.3`：`E0204-P1`, `E0204-P2`, `E0505-P1`） | **3** | 0 | 0 | **第 3 单登记 `EXPLICIT_EXEMPTIONS`** |
| **P2-D ⚖️** | 规范与 AOT 实现冲突（`E0305-P3` 多态递归深度 > 64） | **1** | 0 | 0 | **✅ 已拍板 `REM-Q1 = A`（`R03` 补记静态单态化上限，归入 `v0.3` 字典传递并在 `v0.2` 显式豁免）** |
| **合计** | — | **144** | **1** | **2** | — |

### 1.1 两轮评审锁定的六条架构红线（所有清障单强制遵守）

1. **全程 `compiler/src/verify/` 零修改**：全部 5 条 `MISSING_EXPR_TYPE` 均已核实为 C99 后端实例方法查找失败后误落 `emit_expr.ts` `2c-v` 的假报错，而非前端 `decl_check` 遗漏；3 张清障单严禁触碰 `verify/`，`impact_scan` 预期零变化。
2. **严禁修改 `lowerFnSignature` 的 `P-01` 泛型只读传参约定**：裸泛型形参 `T`/`Self`/关联类型默认只读走 `by_const_ptr` 是 [`P-01 v2.2` §4.1](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与 [`R08 §2.6`](../../design/specs/reference/08_ownership_and_borrowing.md) 的明文规定，由 `E49` 锁定；函数值 ABI 桥接必须在 `ensureFreeFnClosureThunk` 适配器层完成。
3. **严禁破坏 `R04 §1.1` 16B `jn_error_t` 同构 ABI**：不得为 `E0313-P5` 在 C99 后端破例支持 `! i64` 非 `error` 错误类型，须按规范勘误语料并登记前端漏拦台账。
4. **严禁违背 `D142`**：`T?` 一律不满足 `Ord`，`ensureOrdFn` 严禁补齐 `TypeNullable`（且 `heap T` 等引用类型同样不满足 `Ord`，只补 `library/builtin/scalars.jni` 登记的 `[N]T` 与 `[]T`）。
5. **严守 `E37` 与 `E43` 导入方向守卫**：`compiler/src/backend/lower/**` 与 `compiler/src/backend/c99/**` 严禁 import `verify/**` 或 `backend/js/**`；多跳具体关联类型投影归约器必须落位中立层 `compiler/src/sema/type_subst.ts`。
6. **`EXPLICIT_EXEMPTIONS` 零真实编译器缺陷**：内建 `.iterate()`/`.enumerate()`（`R01 §6.2` 现行 MVP）与用户自定义 `struct ThreadLocal<T>` 绝不进豁免白名单，一律作为真缺陷在清障单内根治。

---

## 2. 已拍板的 2 项前置裁定（2026-12-08 用户确认，按推荐方案定案）

| 编号 | 议题 | 备选方案 | 拍板结论（2026-12-08） |
| :---: | :--- | :--- | :---: |
| **`REM-Q1`** | **`E0305-P3`（静态单态化多态递归深度 > 64）规范与 AOT 实现冲突**（铁律 1：现行 `R03` 未规定静态单态化递归上限，而语料为 `mode: run` 正例） | **A（推荐）**：在 `R03` 补充说明“静态单态化编译模式下存在有界单态化深度上限（当前 64），无界多态递归需待 `v0.3` 动态字典传递模式支持”；`v0.2` 下将 `E0305-P3` 登记台账并列入 `c99_diff.ts` `EXPLICIT_EXEMPTIONS`（归类 `CAT3_V03_DICT_PASSING`）；<br>**B**：暂不改 `R03`，仅将 `E0305-P3` 登记为 `v0.3` 字典传递台账并在 `v0.2` `c99_diff.ts` 显式豁免（保留规范无上限原貌，等 `v0.3` 字典传递落地后移除豁免）。 | **✅ 已拍板选 A**（于第 3 单 `C99-3` 同步补记 `R03` 条文、登记台账并列入 `EXPLICIT_EXEMPTIONS`） |
| **`REM-Q2`** | **两处既有语料缺陷勘误与工具链/前端台账登记授权** | ① 授权在 `C99-P1b` 中将 [`E0313-P5.jn`](../../../compiler/tests/spec_corpus/E0313/E0313-P5.jn) 的非法 `! i64` / `raise 1` 勘误为合法具名 `error`（完整保留其 `G-41` `catch` 字面量容器合流测试语义），并登记前端 `decl_check` 未按 `R04 §1.1` 拦截非 `error` 类型作 `! E`/`raise` 的编译器台账（另单择定诊断码修复）；<br>② 授权在 `C99-P1b` 中修复 [`E0339-P60/ext.jn`](../../../compiler/tests/spec_corpus/E0339/E0339-P60/ext.jn#L18-L21) 第 20 行真 `E0211`（`impl<T: Eq + Copy>` + 同步 `ext.jni`），并登记 `spec_corpus.ts` 补强多 `.jn` 目录包依赖校验的台账（已全扫全仓 276 个多文件目录确认仅此 1 例异常）。 | **✅ 已拍板同意 ① + ②**（按计划在 `C99-P1b` 落地） |

---

## 3. 清障与收官执行拓扑

```mermaid
flowchart LR
    DEV["develop @ d06737e7\n(基线干净)"] --> P0["第 1 单: C99-P0\nB-20261208-c99-p0-safety\n运行期安全与静默错码清零\n(10 根因 / 13 项 + q7/q8)"]
    P0 --> P1A["第 2a 单: C99-P1a\nB-20261208-c99-p1a-lower\n中立层 + lower 单态化/布局闭环\n(45 项 + 延迟宿主 declKey)"]
    P1A --> P1B["第 2b 单: C99-P1b\nB-20261208-c99-p1b-codegen\nbackend/c99 收口 + 语料勘误\n(41 项 + E0339-P54 + 2 语料)"]
    P1B --> C3["第 3 单: 复工 C99-3\nT-20261208-c99-3-diff-exit\nrebase + 驱动加固 + 全量绿灯\n+ L2 基准 + v0.2 正式准出"]
    WT["暂停工作树保留\norch/T-20261208-c99-3-diff-exit\n(a41b74e7 D407/5修/c99_diff)"] -. "最后 rebase 至最新 develop" .-> C3
```

- **串联原则**：`C99-P0`、`C99-P1a`、`C99-P1b` 均触及 `compiler/src/backend/c99/emit_expr.ts`，严格**串行逐单落地并经 `claude-acceptance` 独立验收合入 `develop`**，杜绝合并冲突与连环补丁。
- **工作树保护**：保留 `orch/T-20261208-c99-3-diff-exit` 当前挂起态及其已有提交（`a41b74e7`、`12ac1465`、`278e934c` 及 v2.0 修订）不动；待前 3 单合入 `develop` 后，在复工 `C99-3` 时统一 rebase 至最新 `develop`（仅涉及 `D407` 与 5 处小修的少量局部冲突，边界清晰）。

---

## 4. 四张切片详细规格

### 4.1 第 1 单：`C99-P0` 运行期内存安全与静默错码清零单

- **建议批次 / 任务 ID**：`B-20261208-c99-p0-safety` / `T-20261208-c99-p0-safety`
- **第 0 步设计卡**：**是**（聚焦公共实参管线、`PropagateExpr` 原地投影、`discardResult` 递归透传、`lowerFnTypeAbi` + thunk 桥接与 `arena` 调用期守卫 5 项结构方案的接口锁定，避免实施期打连环补丁）
- **文件边界**：仅允许修改 `compiler/src/backend/c99/*`、`compiler/src/backend/lower/mono.ts`（仅限收集具名泛型函数值单态实例）、`runtime/c99/rt_stack.{h,c}`、`runtime/c99/rt_core.c` 及 `compiler/tests/c99/*`；**严禁修改 `compiler/src/verify/` 与 `compiler/src/backend/lower/abi.ts`（`P-01` 约定）**。
- **精确交付清单（10 个 P0 根因全清零）**：
  1. **`P0-1` + 间接调用守卫统一（`E0216-P6` + 3 类漏网守卫）**：
     - 将直接调用、方法调用、`dyn` 虚表调用、间接闭包调用的实参求值与所有权交接收口至**单一公共实参管线**；
     - 当 `CallArg.mode === "own"` 且 `a.value` 为 `UnaryExpr("*")` 时统一走 `emitOwnUnboxHeap`（与 `emitOwnExpr` 共享单一辅助函数），杜绝 `sink_u(own *p)` 与 `g(own *p)` Double-Free；
     - 同步补齐 `emitIndirectFnCall` 漏掉的 `emitRcheckAssertUnborrowedIfRoot`（`mut`/`own` 写前断言）与 `emitArgGcGuards` + `emitGcGuardUpgrades`（GC `KA`/`KB` 实参守卫）。
  2. **`P0-2`（`E0211-P27` + 留出探针 `q7`/`q8`）**：
     - 在 `emit_expr.ts` `emitPropagateExpr` 的 `TypeResult` 与 `TypeNullable` 双分支中，凡 `inner.tempAliveFlag === null`（非临时右值：含活局部、结构体字段、数组元素、`heap` 解引用），**禁止调用 `consumeValOwnership` + `ownTempVal`**，直接返回原地位置投影视图（`tempAliveFlag: null`，`addrExpr` 指向 `inner` 的 `.u.ok`/`.val` 或空位原址），并**原样保留 `sourceLocalAliveFlag: inner.sourceLocalAliveFlag` 与 `sourceLocalGcRootRef`**（确保 `return o?` 尾返回仍精准失活局部 `o`，杜绝新 Double-Free）。
  3. **`P0-3`（`E0211-P23`）**：
     - 为 `emitBlock`、`emitIfExpr`、`emitMatchExpr`、`emitCatchExpr` 增加布尔参数 `discardResult = false`，由 `ExprStmt` 传入并向臂尾子块递归透传；`discardResult === true` 时不分配拥有型合并槽、不对尾表达式调 `consumeValOwnership`，仅正常清理子表达式自身产生的临时槽。
  4. **`P0-4` + `P0-7`（`E0345-P69` + `E0345-P17`）**：
     - **严禁改动 `lowerFnSignature` 的 `P-01` 裸泛型形参 `by_const_ptr` 规则**；
     - 抽取单一 `lowerFnTypeAbi(expectedFnTy)` 供闭包体、间接调用点与 `ensureFreeFnClosureThunk(ctx, mono, expectedFnTy)` 共用；thunk 外壳按 `expectedFnTy` 签名生成，内部按 `outerParamAbi.passKind ↔ monoParamAbi.passKind` 做安全值/指针桥接（覆盖标量与 `String`/`heap`/`gc` 全部形态）；
     - `lower/mono.ts` 补齐 `IdentExpr` 具名泛型函数值引用处的单态实例收集；`emitIdentExpr` 按具体 `typeArgs` 精确匹配唯一单态实例，**删除 `monoFnByDecl.get(fnDecl)?.[0]` 盲取**（未命中则失败关闭）。
  5. **`P0-5`（`E0312-P6`, `E0312-P8`, `E0339-P12`）**：
     - 按 `library/builtin/scalars.jni` 真值在 `ensureOrdFn` 补齐 `TypeArray` 与 `TypeSlice` 字典序比较；**严禁补齐 `TypeNullable`（`D142`）或 `TypeRef(heap)`**；
     - 删除全部 3 处静默兜底（`emit_decl.ts:1505-1507`、`emit_decl.ts:1517-1519`、`ensureEqFn:1390-1391`），统一改为抛 `C99CodegenError` 失败关闭。
  6. **`P0-6`（`E0314-P2`）**：
     - 在枚举记录变体构造（`3b`）与 `emitErrorRecordConstruct`（含 `ErrorVariantMeta` 记录字段默认表达式 AST）的标量打包与节点堆分配两条路径上，统一补齐缺省字段默认表达式求值（沿用部分构造事务回滚模型）。
  7. **`P0-8`（`E0106-P17`）**：
     - `emitCallExpr` 识别接收者链（沿 `FieldExpr` / 单元素非区间 `IndexExpr` 下钻匹配 `get_mut()?` / `get()?`）与 `ro_arg`，记录调用前临时槽水位并在**本次调用返回前**立即释放调用期守卫（支持同句内 `p.get_mut()?.bump(4) + p.get_mut()?.bump(1)`）；
     - 非调用接收者的 `Other` 路径保持对逃逸至外层绑定的 `IsView` 视图（如 `val sl: []i64 = if cond { s1.get()? } else { s2.get()? }`）使用作用域级守卫，严防 L0 视图悬垂。
  8. **`P0-9`（`E0317-P9`, `E0317-P8`）**：
     - 在 `emit_expr.ts` 内建自由函数拦截处补齐 `&& e.callee.declKey === undefined`（并核查 `test` 块断言展开不劫持用户 `assert`），对齐用户裁定 `D268`。
  9. **`P0-10`（`--bits32` `rt_stack.c` 泄漏）**：
     - 在 `rt_stack.h`/`rt_stack.c` 公开非测试态 `void __jn_stack_domain_teardown(void)`（32 位分块模式释放全部 `head` 与 `spare` 块），并在 `jn_entry.c` 域退出段（`--rt-audit=alloc` 审计前）及 `rt_core.c` `__jn_domain_reset_for_next_test` 中调用。
- **强制回归验证矩阵与准出标准**：
  - `P0-2` 全展开矩阵：`{Result, Nullable} × {局部, 结构体字段, heap 解引用} × {1 次使用, 2 次使用} × {.n, .m(), 只读实参, [i]}` + 反向回归（`return o?`、`(own o)?`、`SharedValue` 绑定）全绿且 ASan+UBSan+LSan 0 报错；
  - `P0-1` 覆盖直接调用 `sink_u(own *p)` + 间接闭包调用 `g(own *p)` + 间接闭包 `rcheck`/GC 守卫；
  - `P0-4`/`P0-7` 覆盖多单态泛型函数值、标量与 `String`/`heap`/`gc` 泛型函数值数组/元组间接调用；
  - `P0-8` 覆盖链式 `p.get_mut()?.sub.bump(4)`、同句双调 `p.get_mut()?.bump(4) + p.get_mut()?.bump(1)` 与反向视图合流 `val sl: []i64 = if cond { s1.get()? } else { s2.get()? }`（确认持锁不掉锁）；
  - 真 32 位 `--target-bits=32` 实测 `rt_stack` 域退出 `live_allocs == 0`；
  - `regress.ts`（含 `E43`/`E48`/`E49`）全绿。

---

### 4.2 第 2a 单：`C99-P1a` 中立层与 `lower` 单态化 / 布局闭环单

- **建议批次 / 任务 ID**：`B-20261208-c99-p1a-lower` / `T-20261208-c99-p1a-lower`
- **第 0 步设计卡**：**是**（锁定 `sema/type_subst.ts` 多跳具体关联类型投影归约器、`sema/type_id.ts` `evalConstInt` 与 `lower/mono.ts` 单态化队列扩展）
- **文件边界**：仅允许修改 `compiler/src/sema/{type_subst,type_id}.ts`、`compiler/src/backend/lower/*`、`compiler/src/backend/c99/{context,emit_expr}.ts`（配套消费点）及 `compiler/tests/c99/*`；**严守 `E43` 与 `compiler/src/verify/` 零修改**。
- **精确交付清单（46 项 `--full`）**：
  1. **`P1-A` 关联类型投影归约与泛型字段/载荷传播（23 项 + `E0339-P44` `T.Item` 算符）**：
     - 在中立层 `src/sema/type_subst.ts` 实现多跳具体关联类型投影归约器（归约失败必抛错失败关闭，绝不退回宿主 `declKey`）；
     - 接入 `lower/mono.ts`、`lower/layout.ts` 与 `c99/context.ts`，同时补齐泛型结构体/枚举实例字段与变体载荷的类型参数传播，消除 `storage=deferred`、`无法解析类型 T 的物理布局` 及关联类型方法未单态化（含 `E0207-P35`, `E0515-P38`）。
     - *(注意：遵循第二轮评审 B.6，准出描述严格按实测边界书写，不宣称未复现的 `sizeof<T.Item>()` 静默错算。)*
  2. **`P1-B` 常量泛型 / 关联常量求值与 `const N` 扩展 Trait（9 项）**：
     - 实现 `sema/type_id.ts` 预留的 `TypeQueryContext.evalConstInt` 钩子，支持顶层 `const` 标识符、常量泛型形参转发、常量算术表达式与 Trait 关联常量求值，同步支持定长数组 `[N]T` 上 `const N` 扩展 Trait 方法单态化（含 `E0339-P61`）。
  3. **`P1-C` 泛型结构体字面量上下文推断与省略型参落定（9 项）**：
     - 为 `emitConstructExpr` 传入 `expectedTy`，当泛型结构体字面量（`W { v: 1 }` / `Cell { ... }`）省略型参或含未固化整数字面量时，按父语境 `expectedTy` 统一落定单态类型实参并回传单态化收集器。
  4. **单态化收集补漏（4 项 + 1 项 `DEFERRED_HOSTS` `declKey` 判定）**：
     - 切片虚表方法槽入队：`impl Trait for []T` 生成虚表时把方法加入单态化队列（`E0106-P3`, `E0106-P29`）；
     - 结构体字段默认值与 `invariant` 子句内泛型函数调用入队（`E0345-P16`, `E0515-P9`）；
     - `lower/mono.ts:529` 与 `c99/context.ts:999` 的 `DEFERRED_HOSTS` 延迟宿主判定改为检查 `declKey`（属于内建延迟宿主才拦），避免误伤用户自定义 `struct ThreadLocal<T>`（`E0713-P3`）。
- **准出标准**：上述 46 条对应 `spec_corpus` 用例全部在 C99 后端通过并与 `jrt` 对拍一致；`E43` 导入守卫 0 违例；`verify/` 0 改动；`regress.ts` 全绿。

---

### 4.3 第 2b 单：`C99-P1b` `backend/c99` 代码生成收口与语料勘误单

- **建议批次 / 任务 ID**：`B-20261208-c99-p1b-codegen` / `T-20261208-c99-p1b-codegen`
- **第 0 步设计卡**：否（各簇根因与落点均已在报告正文、附录 A 与附录 B 精确到文件与行号；实施前仍按 `implementation_sop.md` 走红测试先行）
- **文件边界**：仅允许修改 `compiler/src/backend/c99/*`、`compiler/tests/c99/*` 及经 `REM-Q2` 授权勘误的 2 条语料（`E0313-P5.jn`、`E0339-P60/ext.{jn,jni}`）；**`compiler/src/verify/` 零修改**。
- **精确交付清单（40 项 P1 + 3 项 P2-B = 43 项 `--full`）**：
  1. **`P1-E` `Result`/`Optional` 通道拓宽、`?.` 压平、`T? ! E` 传播与 `f64?` 模式（10 项）**：
     - `T? ! E` 内对 `T?` 使用 `p?` 时按 `emitResultOkExpr(emitNullableNullExpr(ctx, okDesc), fnRetDesc)` 返回（`E0345-P48`, `E0345-P64`, `E0351-P5`）；
     - `?.` 访问可空字段按规范压平不双重包装（`E0211-P29`, `E0345-P11`, `E0348-P2`）；
     - `Result` 错误联合拓宽（`T ! EA → T ! (EA | EB)` / `T ! AnyError`）生成显式 C 结构体转换表达式，控制流壳合并自动提升非 Result 臂（`E0202-P16`, `E0211-P28`, `E0345-P47`）；
     - `match` 对 `T?` 匹配字面量模式先判 `has_val` 解包再比较（`E0345-P103`）。
  2. **`P1-F` 栈局部 `dyn`、`void* ↔ jn_dyn_t` 与无实例 `dyn` 虚表 `typedef`（8 项）**：
     - 局部 `val d: dyn Trait` / `mut dyn Trait` 降级为 `jn_dyn_t` 栈借用胖指针（`E0207-P39`, `E0211-P22`, `E0345-P78`, `E0207-P4`, `E0207-P5`）；
     - 补齐具体类型 / `heap` 构造向 `dyn` / `heap dyn` 的 `jn_dyn_t` 包装转换（`E0203-P4`, `E0345-P49`）；
     - `emitAllVTables` 对任意在函数签名/体内作为 `dyn Trait` 出现的 Trait 均发射 `__jn_vt_struct_<Trait>_t` 结构体 `typedef`（即使无本地具体类型擦除，修 `E0335-P2`）。
  3. **`P1-G` `GC_EXPR_DUPLICATE_EMIT` 与摘除 `2c-v` 假 `MISSING_EXPR_TYPE`（4 项 + `E0106-P27`/`E0114-P25`）**：
     - 对标 `jrt` `fnCalleeType`（`D289`），将「结构体函数类型字段调用判定」前移至 `2c` 入口并摘除 `emit_expr.ts:3598-3602` `2c-v` 假落入 `emitFieldExpr`（根治 `(s.cb)(1)` `E0317-P4` 并确保方法查找失败直接报真实错误）；
     - 修复 `E0211-P12`, `E0339-P4`, `E0345-P100` 重复 `emitExpr`；
     - 补齐 `mut []T` 调用 `impl for []T` 只读切片方法回退（`E0106-P27`）与外部 `.jni` 契约织入类型解析（`E0114-P25`，严守 `compiler_architecture_guide.md` §5 坑 4）。
  4. **`P1-I` 统一 `for-in` 迭代源修复（6 项合并为一簇一次性根治）**：
     - 区分内建容器/区间上的现行 MVP `.iterate()`/`.enumerate()`（`R01 §6.2`、`R17 §4`：`E0349-P1`, `E0349-P4`, `E0349-P6`, `E0345-P13`）与真正留待 `v0.3` 的用户自定义 `iter fn`；
     - 用户自定义结构体同名 `.enumerate()`/`.iterate()` 返回可迭代类型时不按方法名启发式误拦（`E0349-P3`）；
     - `emitForStmt` 对 `heap`/`gc`/`borrow` 容器引用自动解引用迭代（`E0211-P7` 及 `E0345-P13` 的 `heap Vec`）。
  5. **`P1-H` 其余小型后端收口（9 项）**：
     - `Vec.pop()` / `Vec.get()` 生成代码改用 `emitNullableNullExpr` 替代硬编码 `return NULL;`（`E0202-P18`, `E0515-P36`）；
     - `*p` 解引用 `heap fn` 直接提取栈调用视图 `(jn_fn_stack_t){ p.env, p.call }`（`E0205-P5`, `E0216-P19`）；
     - `emitBinaryExpr` `&&` 复用 `flattenAndConjuncts` 延续多段左结合链中的 `is` 模式绑定作用域（`E0202-P24`, `E0202-P25`）；
     - 跨模块限定函数名 `ops.add_one` / `ops.id` 作一等函数值支持（`E0339-P63`）；
     - 未标注上下文 `null` 布局解析收口（`E0322-P2`, `E0322-P3`）。
  6. **`P2-B` 测试收集器与 2 条语料勘误（3 项，需 `REM-Q2` 授权）**：
     - `runC99BlueprintTests` 对齐 `jrt`，连带运行被导入包/库模块（如 `std.mem`）的 `jenny_test` 测试段（`E0339-P54`）；
     - 勘误 [`E0313-P5.jn`](../../../compiler/tests/spec_corpus/E0313/E0313-P5.jn)（`! i64` → 合法具名 `error`）与 [`E0339-P60/ext.{jn,jni}`](../../../compiler/tests/spec_corpus/E0339/E0339-P60/ext.jn)（`T: Eq + Copy`）；
     - 按 `REM-Q2` 在 `docs/ledger/compiler.md` 登记两笔独立台账（前端 `decl_check` 漏拦非 `error` `! E`/`raise`、`spec_corpus.ts` 多 `.jn` 目录包校验补强）。
- **准出标准**：上述 43 条对应 `spec_corpus` 用例全绿（C99 ↔ `jrt` 精确对拍）；`verify/` 0 改动；`regress.ts` 全绿。

---

### 4.4 第 3 单：重开 `T-20261209-c99-3-diff-exit`（`v0.2` 正式准出收官）

- **前提**：`C99-P0`（`f48c9226`）、`C99-P1a`（`eb947b78`）、`C99-P1b`（`5282543d`）均已独立验收合入 `origin/develop`（开放 🔴 Major = 0，`REM-Q1 = A` 已拍板）；2026-12-09 用户拍板删除原暂停旧批次 `B-20261208-c99-3-diff-exit` 与本地工作分支，改为基于干净 `develop` 全新开单 [`B-20261209-c99-3-diff-exit`](../../orchestrator/batches/B-20261209-c99-3-diff-exit/plan.md)（[交接单](../../handoff/T-20261209-c99-3-diff-exit.md)），并同步并入 `D425` 规范回填及按需顺修 `D428`/`D429`。
- **执行步骤**：
  1. 在暂停工作树 `orch/T-20261208-c99-3-diff-exit` 上将已有提交（`D407` + 5 小修 + `c99_diff.ts`）rebase 到最新 `develop`，解冲突并验证 `domains_modules_tests.ts` 与默认 E50 `72/72` 全绿；
  2. **按 `REM-Q1 = A` 补记规范与台账**：在 `docs/design/specs/reference/03_traits_and_generics.md`（`R03`）补充静态单态化模式有界递归深度上限（64）及无界多态递归归属 `v0.3` 动态字典传递的明确说明，并登记 `E0305-P3` 台账条目；
  3. **加固 `compiler/tools/c99_diff.ts`（吸收附录 A.4 & B.7 全部审计意见）**：
     - **封死 `"<value>"` 静默跳过漏洞**（L1961 & L2048）：补齐双侧 `str` / `String` / 标量可空 / 基础复合值的确定性序列化输出与严格比对（清零 6 条 `str` 格式化分叉）；
     - **提升带参同源包装覆盖率并修自洽**：覆盖原 30 条未包装常规正例与 3 条包装自洽失败（`E0106-P12`, `E0106-P13`, `E0329-P3`）；对确属 `DRIVER_LIMIT` 无法自动合成实参的正例，补写最小运行驱动或明确标注 `DRIVER_LIMIT` 并至少强制跑 C99 生成 + Clang `-c`（报告中如实区分“运行差分通过”与“编译通过”口径，绝不混淆）；
     - **修复 `--bits32` 静默跳过漏洞**：将 `c99_diff.ts:2234`、`:2256` 的 `if (prep32.totalErrors > 0) continue` 改为失败关闭，并在报告中诚实列明 32 位覆盖范围（`seed_10` / `std` / `domains` + 非 64 位 `isize` 子集）；
     - **严控 `EXPLICIT_EXEMPTIONS`**：只允许登记合法的 3 条 `import c`（`E0204-P1`, `E0204-P2`, `E0505-P1`）+ 已拍板 `REM-Q1 = A` 的 `E0305-P3`（共 4 条），**零编译器真缺陷**；
     - **`--fuzz-samples 100` 强制落盘确定性种子与原始 JSON**：在 `docs/tests/` 与日志中完整留档种子号与 JSON 证据，满足铁律 7 可复现要求。
  4. 落盘预领号台账 `D409`（非托管资源 `drop_event` 缺口），产出完整 L2 基准实测报告，跑通全量 `E1`–`E50`（`50/50`）、`--full`、`--sanitize`（Linux ASan+UBSan+LSan 0 报错）、`--bits32`（`live_allocs==0`）、`--fuzz-samples 100`；
  5. 交 `claude-acceptance` 独立验收通过后合入 `develop`，正式宣告 `M0.2.3` 与 `v0.2` 准出。

---

## 5. 进度与风险监控清单

| 风险项 | 防控措施 | 触发升级条件 |
| :--- | :--- | :--- |
| **`C99-P0` 公共实参管线重构引发 GC 影子根或 `rcheck` 回归** | 第 0 步设计卡先锁定调用点安全点审计与所有权交接时序；全跑 `E48`/`E49`/`E50`（含 13 类黄金事件流）+ ASan+UBSan+LSan | 任意黄金事件流事件序偏移或消毒器报错，立即停手排查根因 |
| **`C99-P1a` 多跳关联类型归约触发 `E43` 导入越界** | 严格放 `src/sema/type_subst.ts`，不从 `verify/` 搬任何函数；每次改完即跑 `node compiler/tools/lower_import_guard.ts` | `E43` 报任意非法导入立即回退调整层位 |
| **复工 `C99-3` 时 30 条此前未运行正例在真实运行差分下暴露长尾小 bug** | 在 `C99-P1b` 验收前，可选用工作树 `c99_diff.ts` 抽样摸底，将发现的真缺陷直接并入 `C99-P1b` 消化，不留给 `C99-3` | 若复工 `C99-3` 时又暴露 >5 处跨模块真缺陷，按铁律 5 暂停上报不打连环补丁 |
| **两轮评审遗留 BOM 卫生问题** | 后续所有提交确保无 U+FEFF BOM（`278e934c` 在工作树 rebase 时可保持原史或顺手清理，视用户偏好） | — |
