# C99-3 全量差分（`c99_diff.ts --full / --bits32 / --fuzz-samples 100`）问题拆解与论证报告（v2.0 两轮评审定稿版）

- **日期**：2026-12-08（v1.0 初稿 `12ac1465` → 第一轮 `agy-design` 评审附录 A `278e934c` → 第二轮 `claude-acceptance` 独立评审附录 B → **v2.0 正文定稿**）
- **关联批次 / 任务**：`B-20261208-c99-3-diff-exit` / `T-20261208-c99-3-diff-exit`（已于 Q2 拍板选择 A 暂停，工作树保留）
- **关联清障计划**：[`docs/plan/archive/2026-12-08_c99_3_remediation_plan.md`](../plan/archive/2026-12-08_c99_3_remediation_plan.md)（`C99-P0` → `C99-P1a` → `C99-P1b` → 复工 `C99-3`）
- **数据来源与实测边界说明**：
  - 全量差分原始结果：`/tmp/c99_diff_clean.json`（运行耗时 `597.44s`，总计 `749` 项：通过 `579`、豁免 `26`、失败 `144`；注：该 JSON 中 `fuzzSamples = 0, seed = null`）
  - 决策单 Q2 实测记录：`docs/orchestrator/batches/B-20261208-c99-3-diff-exit/decisions/T-20261208-c99-3-diff-exit_Q2.md`（含 `--bits32` 子集与 `--fuzz-samples 100` 口述记录；其中 `--fuzz-samples 100` 未保存种子与原始 JSON，复工 `C99-3` 时须补录种子与 JSON 满足铁律 7）
  - 源码核查基线：暂停工作树 `orch/T-20261208-c99-3-diff-exit`（已提交 `a41b74e7` 阶段性代码 11 文件 + `12ac1465` 初稿 + `278e934c` 附录 A，另含第二轮 15 个留出探针实测结论，完整评审原稿保留于文末附录 A、附录 B）
- **修订说明（v1.0 → v2.0）**：吸收第一轮与第二轮全部已证实纠偏——① 全面重算 144 项归属（原 P1-D 5 项确认为后端假报 `MISSING_EXPR_TYPE`，整套清障 `verify/` **零改动**；原误判为 v0.3/v0.4 豁免的 5 项翻案为真 P1 缺口；盲区 36 项预扫揪出 4 项真 P1 缺口；`E0313-P5` 因违背 `R04 §1.1` 转入语料勘误；合法豁免收敛为仅 `import c` 3 项，`E0305-P3` 改为待用户裁定）；② 修正 `P0-2/P0-3`、`P0-4/P0-7/P0-1`、`P0-5`、`P0-8` 四处修法陷阱与规范边界；③ 补充 `P0-2` 留出探针 `q7`/`q8` 爆炸半径、`--bits32` 真实覆盖面及 `fuzz-100` 7 个样本号的准确口径。

---

## 1. 全量总账与分级总览

> **核账校验（v2.0 复算确认）**：`749` 总项 = `579` 通过 + `26` 显式豁免 + `144` 失败；`144` 失败 = `12`（P0 红牌）+ `86`（P1 结构缺口）+ `46`（P2 驱动/测试器与语料/合法豁免/待裁定），**与 `/tmp/c99_diff_clean.json` 的 `failures[]` 集合 100% 相等，零遗漏、零重复**。

| 级别 | 类别 | `--full` 项数 | `--bits32`（子集） | 留出探针 / `fuzz` 说明 | 性质判定 | 处置归属 |
| :--- | :--- | :---: | :---: | :--- | :--- | :---: |
| **P0 🔴** | 内存安全红线（Double-Free ×2 / UAF ×1 / SIGSEGV ×1 / 32 位泄漏 ×1） | **4** | **1**（注 1） | 留出探针新增 **2** 例未入语料 Double-Free（`q7` 可空 `?`、`q8` 结构体字段 `?` 单次） | **高危内存安全缺陷**（编译通过但运行期崩溃/破坏内存/泄漏） | **第 1 单 `C99-P0` 100% 清零** |
| **P0 🔴** | 静默错码与语义分叉（数组 `Ord` / 变体默认值 / 泛型函数值 / 链式 `arena` / `assert` 遮蔽） | **8** | 0 | 0 | **高危正确性缺陷**（静默算错、断言误崩或误报借用冲突） | **第 1 单 `C99-P0` 100% 清零** |
| **P1 🟠** | 结构性单态化 / 降级 / 代码生成缺口（8 大簇，含翻案 5 项与预扫揪出 4 项） | **86** | 0 | Q2 口述 `fuzz 100` 命中 **7** 个编号（注 2） | **编译期失败关闭或生成非法 C 代码**（阻断全量 `spec_corpus` 与 `fuzz`） | **第 2a 单 `C99-P1a`（46）+ 第 2b 单 `C99-P1b`（40）全清零** |
| **P2-B ⚪** | 测试收集器口径（`E0339-P54`）+ 语料自身缺陷勘误（`E0339-P60`、`E0313-P5`） | **3** | 0 | 全仓 276 个多 `.jn` 目录已实测摸底（仅 `E0339-P60` 异常） | 非 C99 核心语义缺口（测试收集器补齐 + 2 处语料勘误） | **并入第 2b 单 `C99-P1b` 清零** |
| **P2-A ⚪** | `c99_diff.ts` 驱动包装（30）、自洽（3）与 `str`/`<value>` 比对（6） | **39** | 0 | 30 条未包装经 `-fsyntax-only` 过编译但**仍缺运行差分证据** | 测试驱动能力与比对口径缺口（严禁只靠跳过 `<value>` 掩盖） | **第 3 单复工 `C99-3` 加固清零** |
| **P2-C ⚪** | 规范/路线图明文排除项（**仅 `import c` 3 条**） | **3** | 0 | 0 | `v0.3` C FFI 明确不在 `M0.2.3` 范围内 | **第 3 单登记 `EXPLICIT_EXEMPTIONS`** |
| **P2-D ⚖️** | 规范与 AOT 实现冲突（`E0305-P3` 多态递归深度 > 64） | **1** | 0 | 0 | `reference` 规范卷无单态化深度上限条文，按铁律 1 须用户裁定 | **由 `REM-Q1` 裁定后执行** |
| **合计** | — | **144** | **1** | — | — | — |

- **注 1（`--bits32` 真实覆盖面）**：当前 `c99_diff.ts:2232, :2254` 仅对 `seed_10`、`std` 两个模块与 `domains` 子集跑 32 位，**未跑任何 `spec_corpus`**，且 `prep32.totalErrors > 0` 时静默 `continue`（违背 FC-9）。因此上表 `--bits32` 1 项仅为当前子集结果；复工 `C99-3` 时须将两处改为失败关闭并诚实标注覆盖面。
- **注 2（`fuzz-100` 实测口径）**：Q2 文字共列出 **7 个不同样本编号**（`00887, 01620, 00847, 01466, 00975, 00022, 00458`，修正 v1.0 中“6 样本”的自相矛盾）；因 `/tmp/c99_diff_clean.json` 未含此次运行且未保存种子号，按铁律 7 标明为“Q2 口述待复现”，复工 `C99-3` 时强制落盘种子与原始 JSON。

### 1.1 已提交并保留在暂停工作树中的既有成果

暂停工作树 `/home/ubuntu/workspace/.worktrees/jenny/orch-T-20261208-c99-3-diff-exit` 已按规范提交阶段性代码 **`a41b74e7`**（11 个文件，`npx tsc --noEmit` 0 错误）：
1. **D407 闭合**（`D18/D19/D20` 等 `domains_modules_tests.ts` 新增 271 行测试全绿）；
2. **5 处同步小修**：`handle_idx_max` 空位可空、`rcheck` `root_addr` `uintptr_t` 转换、两阶段 `__jn_gc_guard_upgrade`、用户 `fn ok`/`fn err` 防遮蔽、`rt_handle.c` 释放 `rcheck` 侧表元数据（修掉 `A15-P1` 2 处泄漏）；
3. **`compiler/tools/c99_diff.ts` 常驻门禁档（E50）**：6 组 72/72 全通过（`55.3s`），含 13 类黄金事件流逐条对齐与 7 项物理裁剪宏核验，Linux ASan+UBSan+LSan 0 消毒器报错；
4. **台账预领号**：`D409`（非托管资源 `drop_event` 缺口，待复工 `C99-3` 时落盘 `docs/ledger/compiler.md`）。
*(注：工作树上附录 A 提交 `278e934c` 的主题行首带 U+FEFF BOM，后续所有提交须确保无 BOM。)*

---

## 2. P0 🔴 内存安全与语义错码缺陷逐项拆解（10 个独立根因，13 项实测 + 2 项留出探针）

> 本节 10 项均为 **编译通过却在运行期破坏内存或产生错误语义**（或劫持用户同名函数）的高危缺陷，修法已结合附录 A、附录 B 全部核验并排雷。

### 2.1 内存安全红线（5 项：Double-Free × 2、UAF × 1、SIGSEGV × 1、32 位泄漏 × 1）

#### `P0-1`：`own *p` 作为函数实参拆箱 `heap T` 导致 Double-Free（连带补齐间接闭包 3 类漏网守卫）
- **失败用例（1）**：[`E0216-P6.jn`](../../compiler/tests/spec_corpus/E0216/E0216-P6.jn)
- **实测现象**：`jrt=pass(void)` vs `c99=fail() [exit=128 stderr=[jenny_rt AUDIT] double free or unknown block at <__jn_free> (size=32 align=8)]`
- **代码级根因**：
  - 调用实参 `sink_u(own *p)` 在 AST 中解析为 `CallArg { mode: "own", value: UnaryExpr("*", p) }`，而非 `OwnExpr(UnaryExpr("*", p))`。
  - [`emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) L3898 直接对 `a.value` 调 `emitExpr` 落入 `emitUnaryExpr("*")`（L1024-1033），**绕过 `emitOwnExpr`（L921-946）的 `heap` 拆箱与 `p` 失活逻辑**，导致被调方与主调作用域出口各释放一次触发 Double-Free。
  - **评审连带发现（附录 A.2 #2）**：间接闭包调用 `emitIndirectFnCall`（L3653-3672）除同样漏掉 `g(own *p)` 拆箱外，还同时漏掉了 `mut`/`own` 实参的 `emitRcheckAssertUnborrowedIfRoot` 与 `emitArgGcGuards` + `emitGcGuardUpgrades`。
- **定稿修法**：按 [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §4.3 将直接调用、方法调用、`dyn` 虚表调用、间接闭包调用的实参求值与所有权交接收口至**单一公共实参管线**；当 `CallArg.mode === "own"` 且 `a.value` 为 `UnaryExpr("*")` 时统一转交 `emitOwnUnboxHeap`，并同步补齐间接调用的 `rcheck` 与 GC `KA`/`KB` 守卫。

#### `P0-2`：`?` 借用投影触发 Double-Free（影响面覆盖 `Result` 与 `Nullable`、局部与结构体字段）
- **失败用例（1 + 2 留出探针）**：
  - [`E0211-P27.jn`](../../compiler/tests/spec_corpus/E0211/E0211-P27.jn)：局部 `r: Res ! MyErr` 连续执行 `r?.n` / `r?.val_of()` / `peek_box(r?.p)` / `*(rp?)` / `peek(rv?[0])` → `double free (size=8 align=8)`；
  - **留出探针 `q7`（附录 B.3）**：局部 `o: Res?`，`(o?).n` 使用 **2 次** → `exit=128, free(): double free detected`（证实 `TypeNullable` 分支已有真实缺陷）；
  - **留出探针 `q8`（附录 B.3）**：结构体字段 `h.r: Res?`，`(h.r?).n` 仅使用 **1 次** 即触发 `exit=128, free(): double free detected`（因字段 `sourceLocalAliveFlag === null`，`ownTempVal` 在语句末析构一次，`h` 退栈再析构一次）。
- **代码级根因**：[`emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) L2208-2260（`emitPropagateExpr` 的 `TypeResult` 与 `TypeNullable` 双分支）对左值/活局部位置无条件调用 `consumeValOwnership` + `ownTempVal`，将原宿主的载荷强行装入语句临时拥有槽并释放。
- **定稿修法（吸收附录 A.2 #1 & B.3，放弃 v1.0 三态 `evalMode`）**：
  - 对齐 `jrt` [`gen.ts`](../../compiler/src/backend/js/gen.ts) L4706-4707（`unwrapLoc` vs `unwrap`）：凡 `inner.tempAliveFlag === null`（非临时右值：活局部、字段、数组元素、`heap` 解引用），**不调用 `consumeValOwnership` + `ownTempVal`**，直接返回原地位置投影视图：`tempAliveFlag: null`、`addrExpr` 指向 `inner` 的 `.u.ok` / `.val`（空位可空保持原 `inner.addrExpr`），并**原样保留 `sourceLocalAliveFlag: inner.sourceLocalAliveFlag` 与 `sourceLocalGcRootRef`**。
  - **防踩坑核验**：保留 `sourceLocalAliveFlag` 确保 `E0211-P27.jn:23-26` 的 `val o: Res? = mk(); return o?`（`D96`/`D359` 尾返回隐式移动）在 `emitReturnStmt` 调 `consumeValOwnership` 时仍能精准失活 `o`，绝不制造新 Double-Free；同时完整覆盖 `q7`/`q8`。
  - **回归矩阵要求**：`{Result, Nullable} × {局部, 结构体字段, heap 解引用} × {1 次, 2 次} × {.n, .m(), 只读实参, [i]}` + 反向用例（`return o?`、`(own o)?`、`SharedValue` 绑定）。

#### `P0-3`：丢弃式 `if` / `match` 语句误消费非 `SharedValue` 局部变量导致 Use-After-Free
- **失败用例（1）**：[`E0211-P23.jn`](../../compiler/tests/spec_corpus/E0211/E0211-P23.jn)（L40 `CONTRACT_VIOLATION: assertion failed`，**本质为 Use-After-Free**）
- **代码级根因**：`if true { r1 } else { r2 }` 与 `match false { true -> r1, false -> r2 }` 作为 `ExprStmt`（`D342` 顶层丢弃语句，附录 B.4 探针 `q1`/`q2` 已证实前端只允许顶层丢弃位、无“只读借用位”一档）不移动 `r1`/`r2`，但 `emitIfExpr` / `emitMatchExpr` 以及 [`emit_stmt.ts`](../../compiler/src/backend/c99/emit_stmt.ts) L206-240 的 `emitBlock`（臂尾块）均无条件调用 `consumeValOwnership` 并托管入临时槽，在语句末释放了 `r1`/`r2` 的堆内存。
- **定稿修法（吸收附录 A.2 #1 & B.4）**：为 `emitBlock`、`emitIfExpr`、`emitMatchExpr`、`emitCatchExpr` 增加布尔参数 `discardResult = false`，由 `ExprStmt` 传入并向臂尾子块递归透传；`discardResult === true` 时不分配合并槽、不对尾表达式调 `consumeValOwnership`，仅对臂内子表达式自身临时槽正常清理。

#### `P0-4`：泛型函数值 thunk 与间接调用 ABI 失配导致野指针解引用 `SIGSEGV`
- **失败用例（1）**：[`E0345-P69.jn`](../../compiler/tests/spec_corpus/E0345/E0345-P69.jn)（`jrt=pass(5)` vs `c99=fail() [exit=128]`）
- **代码级根因（已检视生成 `mod_main.c` 实锤）**：
  - 依 [`P-01 v2.2` §4.1](../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与 [`R08 §2.6`](../design/specs/reference/08_ownership_and_borrowing.md)，`fn gid<T: Copy>(a: T) -> T` 的裸泛型只读形参 `a` 按规范降级为 `const int64_t*`（`by_const_ptr`），**该规则本身完全正确且由 `E49` 锁定，严禁修改 `lowerFnSignature`**（纠偏 v1.0 质疑，见附录 A.2 #2）。
  - 真正缺陷在于 `ensureFreeFnClosureThunk`（`emit_expr.ts:897-914`）直接照搬了 `mono` 的 `const int64_t*` 签名作为 thunk 外壳，而闭包体（L3033-3041）与间接调用点 `g(5)`（L3647-3651）均遵循擦除后的 `TypeFn` ABI（标量按值传 `5LL`），导致运行期解引用地址 `0x5` 触发 `SIGSEGV`。
- **定稿修法**：抽取单一 `lowerFnTypeAbi(expectedFnTy)` 供闭包体、间接调用点与 `ensureFreeFnClosureThunk(ctx, mono, expectedFnTy)` 共用；thunk 外壳严格按 `expectedFnTy` 生成，内部完成 `outerParamAbi.passKind ↔ monoParamAbi.passKind` 的值/指针桥接（同步覆盖 `i64` 标量与 `String`/`heap`/`gc` 泛型实参）。

#### `P0-10`：32 位分块帧栈 `rt_stack.c` 域退出未释放 `g_cstack.spare` 导致内存泄漏（`--bits32` 子集）
- **失败用例（1）**：`c99_diff.ts --bits32`（`live_allocs=1, site=rt_stack:chunk`）
- **代码级根因**：[`runtime/c99/rt_stack.c`](../../runtime/c99/rt_stack.c) L269-289 中 32 位分块模式在 `__jn_stack_restore(0)` 保留复用块 `g_cstack.spare`，而释放函数被包在 `#ifdef JENNY_RT_TEST_FATAL_TRAP` 内，生产/CLI 入口退出与 `rt_core.c` `__jn_domain_reset_for_next_test` 从未调用。
- **定稿修法**：公开非测试态 `void __jn_stack_domain_teardown(void)`（32 位释放全部 `head` 与 `spare` 块），在 `jn_entry.c` 域退出段（`--rt-audit=alloc` 前）及 `rt_core.c` `__jn_domain_reset_for_next_test` 统一调用。

---

### 2.2 静默错码与运行期语义分叉（5 个独立根因，8 项实测）

#### `P0-5`：`ensureOrdFn` 缺失 `TypeArray` / `TypeSlice` 且多处静默兜底返回 `1u`（Equal）
- **失败用例（3）**：[`E0312-P6.jn`](../../compiler/tests/spec_corpus/E0312/E0312-P6.jn)、[`E0312-P8.jn`](../../compiler/tests/spec_corpus/E0312/E0312-P8.jn)、[`E0339-P12.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P12.jn)
- **代码级根因**：[`emit_decl.ts`](../../compiler/src/backend/c99/emit_decl.ts) L1401-1524 的 `ensureOrdFn` 缺失 `TypeArray` / `TypeSlice`（而 `library/builtin/scalars.jni:1383,1461` 均已声明内建 `Ord`），且在 L1505-1507（`TypeName` 末尾）和 L1517-1519（函数末尾）写了静默 `return 1u;`（`ensureEqFn` L1390-1391 同有静默 `return false;`）。
- **定稿修法（吸收附录 B.5 规范纠偏）**：
  1. 严格对照 [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni) 真值，**仅补齐 `TypeArray` 与 `TypeSlice` 字典序比较**；**严禁补齐 `TypeNullable`（违反 `D142`，`T?` 一律不满足 `Ord`）或 `TypeRef(heap)`（`heap T` 不满足 `Ord`）**；
  2. 删除**全部 3 处**静默兜底（`emit_decl.ts:1505-1507`、`emit_decl.ts:1517-1519`、`ensureEqFn:1390-1391`），统一抛 `C99CodegenError` 失败关闭。

#### `P0-6`：枚举记录变体与错误记录变体构造遗漏字段默认表达式
- **失败用例（1）**：[`E0314-P2.jn`](../../compiler/tests/spec_corpus/E0314/E0314-P2.jn)
- **代码级根因**：`emit_expr.ts` 中枚举记录变体 `3b`（L2697-2716）与错误记录变体 `emitErrorRecordConstruct`（L2808-2859）均未像结构体 `3c` 那样遍历补齐缺失字段的默认表达式，导致缺省字段被 `memset` 清零。
- **定稿修法**：在 `3b` 与 `emitErrorRecordConstruct`（含在 `ErrorVariantMeta` 保留字段默认表达式 AST）的标量位打包与节点堆分配两条路径统一补齐默认值并保持事务回滚语义。

#### `P0-7`：具名泛型函数作为一等函数值时盲取 `monoFnByDecl.get(fnDecl)?.[0]`
- **失败用例（1）**：[`E0345-P17.jn`](../../compiler/tests/spec_corpus/E0345/E0345-P17.jn)
- **代码级根因**：`emitIdentExpr`（`emit_expr.ts:851`）忽略 `e.inst` 与 `expectedTy`/`e.ty` 盲取 `[0]`。
- **定稿修法**：与 `P0-4` 联动——`lower/mono.ts` 收集 `IdentExpr` 函数值引用处的泛型实参，`emitIdentExpr` 按具体 `typeArgs` 精确匹配唯一单态实例（未命中失败关闭，删除 `[0]`），经统一 ABI thunk 发射。

#### `P0-8`：链式 `arena` 借用（`p.get_mut()?.sub.bump(4)` / `s.get_mut()?[0].bump(6)`）守卫释放时机错误
- **失败用例（1）**：[`E0106-P17.jn`](../../compiler/tests/spec_corpus/E0106/E0106-P17.jn)（`jrt=pass(150)` vs `c99=err(ArenaError.Borrowed)`）
- **代码级根因**：外层为 `FieldExpr`/`IndexExpr` 时 `classifyArenaGetRole({ kind: "MethodRecv" }, ...)` 未命中，落入 `Other → scope_guard`（`isTempGuard = false`），导致可变借用滞留到函数退出。
- **定稿修法（吸收附录 A.2 #3 防 L0 视图悬垂纠偏）**：
  - **严禁**按 v1.0 建议把所有非顶层 `ValStmt` 的 `get()?/`get_mut()?` 一刀切改为临时守卫（否则 `val sl: []i64 = if cond { s1.get()? } else { s2.get()? }` 会在语句末提前掉锁造成 L0 视图悬垂），且不破坏 `arena_access.ts:160-174` 契约；
  - 改为：① `emitCallExpr` 沿 `FieldExpr` / 单元素非区间 `IndexExpr` 下钻识别接收者链与 `ro_arg`，记录调用前临时槽水位并在**本次调用返回前**立即释放调用期守卫（支持同句双调 `p.get_mut()?.bump(4) + p.get_mut()?.bump(1)`，对齐 `jrt` `wrapCallWithGuards`）；② `Other` 路径若产物作为 `IsView` 视图逃逸至外层绑定，保持作用域级守卫。

#### `P0-9`：内建自由函数 `assert`（等）未做用户函数防遮蔽检查
- **失败用例（2）**：[`E0317-P9`](../../compiler/tests/spec_corpus/E0317/E0317-P9/case.jn)、[`E0317-P8.jn`](../../compiler/tests/spec_corpus/E0317/E0317-P8.jn)
- **代码级根因**：`emit_expr.ts:3218` 内建自由函数分支漏加 `&& e.callee.declKey === undefined`（违背用户裁定 `D268`）。
- **定稿修法**：L3218 补加 `&& e.callee.declKey === undefined`，并核查 `test` 块断言展开不误劫持用户 `assert`。

---

## 3. P1 🟠 结构性 C99 单态化 / 降级 / 代码生成缺口（8 大簇，86 条 `--full`，全程零 `verify/` 改动）

> **两轮评审重大纠偏汇总**：
> 1. **原 `P1-D`（5 条 `MISSING_EXPR_TYPE`）全部撤销**：5 处全是实例方法调用 `CallExpr.callee`，前端本就不给方法名赋 `FieldExpr.ty`；实为 `emit_expr.ts:3598-3602` `2c-v` 在 `tryFindMonoMethod` 未命中后误调 `emitFieldExpr` 的假报错，已按真实归属拆入 `P1-A`（2）、`P1-B`（1）、`P1-H`（2）。**整套清障对 `compiler/src/verify/` 保持 0 修改**。
> 2. **原 `P2-C` 3 条 `E0349-P1/P4/P6` 与原 `P2-A` `E0345-P13` 翻案为真 P1 缺口**：均属 `R01 §6.2` / `R17 §4` 现行 MVP 内建 `.iterate()`/`.enumerate()`，与 `E0349-P3`、`E0211-P7` 合并为 **`P1-I` 统一 `for-in` 迭代源簇（6 项）**。
> 3. **原 `P2-A` `E0713-P3` 翻案为真 P1 缺口**：用户自定义 `struct ThreadLocal<T>` 被 `mono.ts:529` / `context.ts:999` 按裸名误拦，纳入 `P1-H`（随 `C99-P1a` 改按 `declKey` 判定）。
> 4. **原 `P2-A` 盲区预扫揪出 `E0335-P2` 与 `E0207-P4/P5`**：并入 `P1-F`。
> 5. **原 `P1-E` `E0313-P5` 移出**：`! i64` 违背 `R04 §1.1`，转入 `P2-B` 语料勘误，严禁破坏 16B `jn_error_t` ABI。

| 簇编号 | 问题主题 | `--full` 项数 | Q2 `fuzz` 提及（待复现） | 核心涉及层（**零 `verify/`**） | 归属清障单 |
| :--- | :--- | :---: | :---: | :--- | :---: |
| **P1-A** | 关联类型投影归约与未替换泛型字段/载荷布局 | **23** | 2（`00887`, `01620`） | `sema/type_subst.ts`, `lower/{mono,layout}.ts`, `c99/context.ts` | `C99-P1a` |
| **P1-B** | 常量泛型 / 关联常量求值与 `const N` 扩展 Trait | **9** | 2（`00847`, `01466`） | `sema/type_id.ts`（`evalConstInt`）, `lower/mono.ts` | `C99-P1a` |
| **P1-C** | 泛型结构体字面量上下文推断与省略型参落定 | **9** | 1（`00975`） | `c99/emit_expr.ts`, `lower/mono.ts` | `C99-P1a` |
| **P1-E** | `Result`/`Optional` 通道拓宽、`?.` 压平、`T? ! E` 传播与 `f64?` 模式 | **10** | 0 | `c99/{emit_expr,emit_pat,emit_decl}.ts` | `C99-P1b` |
| **P1-F** | 切片虚表、局部栈 `dyn`、`void* ↔ jn_dyn_t` 与无实例 `dyn` 虚表 `typedef` | **10** | 1（`00022`） | `lower/mono.ts`（2）+ `c99/{emit_decl,emit_expr}.ts`（8） | `P1a`（2）+`P1b`（8） |
| **P1-G** | `GC_EXPR_DUPLICATE_EMIT`（含 `fnCalleeType` 前置摘除 `2c-v` 假报错） | **4** | 1（`00458`） | `c99/emit_expr.ts` | `C99-P1b` |
| **P1-I** | **统一 `for-in` 迭代源**（内建 `iterate`/`enumerate` + 用户同名方法 + `heap` 容器解引用） | **6** | 0 | `c99/emit_stmt.ts` | `C99-P1b` |
| **P1-H** | 其余独立小型后端/单态化缺口（含 `E0713-P3`、`E0106-P27`、`E0114-P25` 等） | **15** | 0 | `lower/mono.ts` + `c99/*` | `P1a`（4）+`P1b`（11） |
| **合计** | — | **86** | **7**（7 个不同编号） | — | `P1a` **46** + `P1b` **40** |

### 各簇明细

- **`P1-A`（23 项）**：`E0114-P11/P12/P16/P17/P18/P19/P20/P23`、`E0203-P13`、`E0211-P14/P15`、`E0345-P14/P83`、`E0516-P1`、`E0104-P2`、`E0345-P10`、`E0512-P2`、`E0515-P28/P39/P40`、`W0203-P6`，以及原 `P1-D` 归正的 `E0207-P35`（`it: T.It` 调 `it.next()`）、`E0515-P38`（`(*h.p).v.bar()`）。
  - *架构要点（严守 `E43` + 附录 B.6 口径）*：在中立层 `src/sema/type_subst.ts` 实现多跳具体关联类型投影归约器（归约失败必抛错失败关闭，绝不退回宿主 `declKey`），不导入 `verify/**`；第二轮探针 `p4/p6/p8/p9` 已证 `sizeof<T.Item>()` 静默错算未复现，故本簇仍定性为编译期失败关闭/C 编译错型簇。
- **`P1-B`（9 项）**：`E0106-P30`、`E0515-P11/P13..P18`，以及原 `P1-D` 归正的 `E0339-P61`（定长数组 `a.has_item(20)` `const N` 扩展方法）。在 `sema/type_id.ts` 实现 `TypeQueryContext.evalConstInt` 钩子。
- **`P1-C`（9 项）**：`E0317-P2`、`E0339-P2/P3`、`E0345-P67`、`E0517-P1`、`E0518-P1`、`E0203-P15`、`E0204-P27/P32`。为 `emitConstructExpr` 传入 `expectedTy` 并同步回传单态化收集器。
- **`P1-E`（10 项）**：`E0345-P48/P64`、`E0351-P5`（`T? ! E` 内 `p?` 误把 `TypeResult` 传给 `emitNullableNullExpr`）；`E0211-P29`、`E0345-P11`、`E0348-P2`（`?.` 可空字段未压平）；`E0202-P16`、`E0211-P28`、`E0345-P47`（`Result` 错误联合拓宽与控制流壳提升）；`E0345-P103`（`match f64?` 整数字面量模式先判 `has_val` 解包）。
- **`P1-F`（10 项）**：切片虚表未入单态化队列（`E0106-P3/P29` → `C99-P1a`）；局部栈 `dyn` 胖指针（`E0207-P39`, `E0211-P22`, `E0345-P78`, `E0207-P4`, `E0207-P5` → `C99-P1b`）；`void* ↔ jn_dyn_t` 转换（`E0203-P4`, `E0345-P49` → `C99-P1b`）；无本地具体类型擦除时 `emitAllVTables` 漏发 `__jn_vt_struct_<Trait>_t`（`E0335-P2` → `C99-P1b`）。
- **`P1-G`（4 项）**：`E0211-P12`、`E0317-P4`（`(s.cb)(1)`，将对标 `jrt` `D289` 的 `fnCalleeType` 前置至 `2c` 入口并摘除 `2c-v` 假报错可一举根治）、`E0339-P4`、`E0345-P100`。
- **`P1-I`（6 项，统一 `for-in` 迭代源簇）**：`E0349-P1/P4/P6`、`E0345-P13`（`R01 §6.2` / `R17 §4` 现行 MVP 内建 `.iterate()`/`.enumerate()` 被 `emit_stmt.ts:1042-1044` 按 `ForStmt.iterFn` 一刀切当 v0.3 拒绝）、`E0349-P3`（用户同名 `.enumerate()`/`.iterate()` 被启发式误拦）、`E0211-P7`（`for in heap<Vec<i64>>` 缺自动解引用）。
- **`P1-H`（15 项）**：
  - 随 `C99-P1a`（4）：字段默认值/`invariant` 泛型调用未入单态化（`E0345-P16`, `E0515-P9`）、`T.Item` `@operator("+")`（`E0339-P44`）、`mono.ts:529` & `context.ts:999` `DEFERRED_HOSTS` 改按 `declKey` 判定（`E0713-P3`，用户 `struct ThreadLocal<T>`）；
  - 随 `C99-P1b`（11）：`Vec.pop/get` 非指针空位改调 `emitNullableNullExpr`（`E0202-P18`, `E0515-P36`）、`*p` 解引用 `heap fn` 提取 `jn_fn_stack_t`（`E0205-P5`, `E0216-P19`）、`&&` 左结合多段链 `is` 绑定作用域复用 `flattenAndConjuncts`（`E0202-P24`, `E0202-P25`）、跨模块 `ops.add_one`/`ops.id` 函数值（`E0339-P63`）、`null` 字面量布局（`E0322-P2`, `E0322-P3`）、`mut []T → []T` 只读方法回退（`E0106-P27`）、外部 `.jni` 契约织入遵循坑 4（`E0114-P25`）。

---

## 4. P2 ⚪ 差分驱动 / 语料勘误 / 合法豁免 / 待裁定项（46 条 `--full`）

### 4.1 `P2-A`：`c99_diff.ts` 驱动包装与比对口径（39 条）
1. **封死 `"<value>"` 静默跳过漏洞（6 条，`E0207-P2`, `E0208-P3`, `E0214-P2`, `E0215-P1`, `E0339-P48`, `W0202-P1`）**：不仅 `c99_diff.ts:2048` 漏判 `wrapJrt.value !== "<value>"`，更严重的是 L1961 允许任一侧返回 `"<value>"` 即跳过返回值比对（附录 A.4 #2）。复工 `C99-3` 时**严禁仅补 `!== "<value>"` 跳过**，必须补齐双侧 `str` / `String` / 标量可空 / 基础复合值的确定性序列化严格比对。
2. **常规正例未能生成同源包装（30 条）**：`E0106-P4/P22`、`E0201-P2/P24`、`E0204-P14/P17/P22/P31/P35/P36`、`E0205-P4`、`E0213-P2`、`E0216-P3`、`E0301-P2`、`E0304-P2`、`E0311-P2`、`E0319-P1/P2/P8`、`E0325-P1`、`E0329-P2`、`E0335-P3`、`E0339-P50`、`E0345-P9`、`E0351-P4`、`E0515-P44/P46`、`W0201-P4`、`W0308-P3/P4`。
   - *诚实口径（附录 B.7 #3）*：虽然第一轮 `-fsyntax-only` 预扫 30/30 过编译，但**编译通过不等于运行差分**；复工 `C99-3` 时优先扩展 `buildWrappedParamFnSource` / 补最小运行驱动跑真差分，确属 `DRIVER_LIMIT` 的强制跑 C99+Clang `-c` 并在报告中单列“仅编译校验”计数。
3. **包装自洽失败（3 条）**：`E0106-P12`、`E0106-P13`、`E0329-P3`，对齐包装器与 `jrt sampleValue` 样本构造。

### 4.2 `P2-B`：测试收集器与 2 条语料自身缺陷勘误（3 条，并入 `C99-P1b`）
1. **`E0339-P54`**：`runC99BlueprintTests` 对齐 `jrt`，连带执行被导入库（如 `std.mem`）的 `jenny_test` 测试段。
2. **`E0313-P5`（`R04 §1.1` 合规勘误）**：[`E0313-P5.jn`](../../compiler/tests/spec_corpus/E0313/E0313-P5.jn) L7-15 的 `! i64` / `raise 1` 违背 `R04 §1.1`（仅接受 `error` 或 `AnyError`）。严禁在 C99 破例支持；改为合法具名 `error`（保留其 `catch` 字面量容器合流语义），并登记前端 `decl_check` 漏拦台账。
3. **`E0339-P60`（语料真 `E0211` 勘误）**：[`E0339-P60/ext.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P60/ext.jn#L18-L21) L20 `impl<T: Eq>` 缺 `Copy` 导致 `self[0] = v` 报真 `E0211`（第一轮已全扫全仓 276 个多 `.jn` 目录确认其余正例均 0 错误）。修复为 `impl<T: Eq + Copy>`（同步 `ext.jni`），并登记 `spec_corpus.ts` 多文件依赖校验补强台账。

### 4.3 `P2-C`：合法明文排除项（**仅 3 条**）
- **`import c`（C FFI，归 `v0.3`，3 条）**：`E0204-P1`、`E0204-P2`、`E0505-P1`。

### 4.4 `P2-D`：规范与 AOT 实现冲突，须用户裁定（**1 条**，铁律 1）
- **`E0305-P3`（多态递归深度 > 64）**：`docs/design/specs/reference/` 中无静态单态化深度上限条文，64 仅为 `mono.ts` 实现常量；语料本身为 `mode: run` 正例。严禁实施方自行定性为“规范性豁免”，须请用户按铁律 1 拍板处置口径（见 §6 `REM-Q1`）。

---

## 5. 最终清障与准出路线（摘要，详案见清障计划）

经两轮评审收敛，最终定案为 **3 张前置清障单（全程 `verify/` 0 修改）→ 复工 `C99-3` 全量绿灯准出**（详案已落盘 `docs/plan/archive/2026-12-08_c99_3_remediation_plan.md`）：

1. **第 1 单 `C99-P0`（运行期安全与静默错码清零）**：清零全部 10 个 P0 根因（12 条 `--full` + 1 条 `--bits32` + `q7`/`q8` 留出探针 + 间接调用 3 类漏网守卫）；不依赖 `REM-Q1`/`REM-Q2`，获批即可先行开工。
2. **第 2a 单 `C99-P1a`（中立层与 `lower` 单态化/布局闭环）**：清零 `P1-A`（23）、`P1-B`（9）、`P1-C`（9）、切片虚表入队（2）、默认值/`invariant` 泛型入队（2）、`E0339-P44` 与 `E0713-P3`（`DEFERRED_HOSTS` 按 `declKey` 判定），共 46 项；严守 `E43` 与 `verify/` 0 改动。
3. **第 2b 单 `C99-P1b`（`backend/c99` 收口与语料勘误）**：清零 `P1-E`（10）、`P1-F` 余项（8）、`P1-G`（4）、`P1-I` 统一 `for-in`（6）、`P1-H` 余项（11）及 `P2-B`（3），共 43 项；`verify/` 0 改动。
4. **第 3 单 复工 `T-20261208-c99-3-diff-exit`（`v0.2` 正式准出）**：rebase 前 3 单 → 加固 `c99_diff.ts`（封死 `<value>` 静默跳过、消除 `--bits32` 静默跳过、登记仅 3 条 `import c`［+ `E0305-P3` 视裁定］豁免、落盘 `fuzz-100` 种子与原始 JSON）→ 落盘 `D409` 与新增台账 → 跑通全量 `E1`–`E50` + L2 基准报告，正式宣告 `M0.2.3` / `v0.2` 准出。

---

## 6. 拍板裁定结论（2026-12-08 用户已按推荐方案全部确认）

1. **`REM-Q1`（`E0305-P3` 多态递归深度 > 64，铁律 1）**：**✅ 已拍板选 A** — 于第 3 单 `C99-3` 在 `R03` 补充说明静态单态化模式有界深度上限（64）、无界多态递归归属 `v0.3` 动态字典传递，并登记台账及 `v0.2` `EXPLICIT_EXEMPTIONS`。
2. **`REM-Q2`（两处语料勘误与台账授权）**：**✅ 已拍板同意 ① + ②** — 授权在 `C99-P1b` 勘误 `E0313-P5.jn`（改合法具名 `error` 并登记前端 `decl_check` 漏拦台账）与 `E0339-P60/ext.{jn,jni}`（`T: Eq + Copy` 并登记 `spec_corpus.ts` 多 `.jn` 依赖校验补强台账）。

*(清障计划 `docs/plan/archive/2026-12-08_c99_3_remediation_plan.md` 已同步拍板定案并落盘 `develop`，后续按 `C99-P0` → `C99-P1a` → `C99-P1b` → 复工 `C99-3` 推进。)*
---

## 附录 A：深度评审、源码/规范核查纠偏与切单修订意见（2026-12-08）

- **评审人**：`agy-design`
- **核查基线**：暂停工作树 `orch/T-20261208-c99-3-diff-exit @ 12ac1465` + 现行零债规范卷 `R01`–`R17` / `P-01 v2.2` + 未包装盲区本机内存态 C99 生成与 Clang 18 多 TU 语法/类型预扫实测。

### A.1 总体评审结论

本报告完成了 `749 = 579 通过 + 26 豁免 + 144 失败` 的完整核账，「P0 必须 100% 清零、P1 不挂巨型白名单、先清障再复工 `C99-3` 准出 `v0.2`」的主线判断成立。

但经源码逐行复核、规范核对与未包装盲区实测，正文中存在 **3 处根因/规范误判、3 处修复方案二次踩坑风险，以及 2 处被驱动遮蔽的新 P1 缺口**。后续起草前置清障交接单时，**必须按本附录纠偏后的口径执行**，不得直接照搬正文对应段落的原修法。

---

### A.2 对 P0 🔴（内存安全与错码）的架构纠偏与修法加固

#### 1. `P0-2` + `P0-3`：放弃侵入式三态 `evalMode`，避开 `return o?` 二次释放与 `emitBlock` 抢先消费两处陷阱
- **正文修法陷阱 A（打坏 `return o?` 引发新 Double-Free）**：
  - 正文 §2.1 L89 建议 `PropagateExpr` 在借用语境对活局部返回 `sourceLocalAliveFlag: null`，仅显式 `own` 语境才转移所有权。
  - 但在同一失败文件 [`E0211-P27.jn`](../../compiler/tests/spec_corpus/E0211/E0211-P27.jn) L23-26 的 `good_ret_owned()` 中存在 `val o: Res? = mk(); return o?`（无显式 `own`，属 `D96` / `D359` 尾返回隐式移动）。一旦抹掉 `sourceLocalAliveFlag: null`，`emitReturnStmt` 调用 `consumeValOwnership` 时无法失活局部 `o`，函数出口 `emitScopeExitDrops` 会对已返回的 `Res` 再次析构，制造新的 **Double-Free**。
- **正文修法陷阱 B（`emitBlock` 抢先消费导致嵌套块尾残余 UAF）**：
  - 正文 §2.1 L88 仅提“`ExprStmt` 对 `if`/`match` 以 `discard` 模式发射”。实查 [`emit_stmt.ts`](../../compiler/src/backend/c99/emit_stmt.ts) L206-240，`emitBlock` 在 `blk.tail !== null` 时**先于外层 `if`/`match`** 就已无条件调用 `consumeValOwnership(ctx, tv)` 并托管进 `outerSlot`。若丢弃标志不向 `emitBlock` 及嵌套的 `if`/`match`/`catch` 递归透传，`{ r1 }` 块尾仍会偷走 `r1` 所有权并在语句末释放。
- **纠偏后的根本解法（对齐 `jrt` [`gen.ts`](../../compiler/src/backend/js/gen.ts) L4706-4707 `unwrapLoc` vs `unwrap`）**：
  1. **`P0-2`（`emitPropagateExpr` 原地位置投影，零全局 `evalMode` 侵入）**：前端 [`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) L5347-5368（`D359`）已静态守住所有权合法性。在 [`emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) L2208-2260 中，凡 `inner.tempAliveFlag === null`（即 `inner` 为左值/活局部位置而非临时右值），**不调用 `consumeValOwnership` + `ownTempVal`**，直接返回原地投影视图：`tempAliveFlag: null`、`addrExpr` 指向 `inner` 的 `.u.ok` / `.val`（空位优化可空保持 `inner.addrExpr`），**并原样保留 `sourceLocalAliveFlag: inner.sourceLocalAliveFlag` 与 `sourceLocalGcRootRef`**。
     - 闭合覆盖：`r?.n` / `r?.val_of()` / `peek_box(r?.p)` / `*(rp?)` / `peek(rv?[0])` 因不进 `consumeValOwnership` 原局部完好存活；`return o?` 进 `consumeValOwnership` 精准失活 `o`；`val s: String = r?`（`SharedValue`）进 `consumeValOwnership` 自动 `retain` 且不失活 `r`；`(own o)?` 因 `inner.tempAliveFlag !== null` 照常接管临时槽。
  2. **`P0-3`（控制流壳递归 `discardResult`）**：为 `emitBlock` / `emitIfExpr` / `emitMatchExpr` / `emitCatchExpr` 增加布尔参数 `discardResult = false`（由 `ExprStmt` 传入并向臂尾子块递归透传）；`discardResult === true` 时不分配合并槽、不对尾表达式调 `consumeValOwnership`，仅对臂内子表达式自身产生的临时槽正常执行清理。

#### 2. `P0-4` + `P0-7` + `P0-1`：严禁改动 `lowerFnSignature` 的 `P-01` 泛型只读传参约定，并统一收口全部调用路径实参管线
- **`lowerFnSignature` 并非缺陷，严禁修改**：正文 §2.1 L110 质疑为何已单态化为 `i64` 的 `fn gid<T>(a: T)` 形参被降为 `by_const_ptr`。实查 [`context.ts`](../../compiler/src/backend/c99/context.ts) L1131-1146 与 [`abi.ts`](../../compiler/src/backend/lower/abi.ts) L135-154，这是 **`P-01 v2.2 §4.1` 与 `R08 §2.6` 明文规定**（原签名声明为裸泛型形参 `T` / `Self` / 关联类型的默认只读形参统一走 `caller_place` 传 `const T*`；甚至 `T = String / heap U / gc U` 三项直接例外在泛型声明位也必须传 `const T*`，由 `E49` 门禁锁定）。
- **真正统一真值源**：闭包体（[`emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) L3033-3041）与间接调用点（L3647-3651）均采用擦除后的 `TypeFn` ABI（`declaredAsTypeParamOrAssoc = false`）。`ensureFreeFnClosureThunk(ctx, mono, expectedFnTy)` 必须与前两者共用单一 `lowerFnTypeAbi(expectedFnTy)` 生成外壳签名，在 thunk 内部完成 `outerParamAbi.passKind` 与 `monoParamAbi.passKind` 桥接（同时覆盖 `i64` 标量与 `String`/`heap`/`gc` 泛型实参的 `by_value → &__p_i`）。
- **顺藤摸瓜补齐间接调用 3 类漏网守卫**：对比直接调用 `emitCallWithNamedReorder`（L3893-3915）与间接闭包调用 `emitIndirectFnCall`（L3653-3672），后者目前**同时漏掉了**：
  1. `P0-1` 的 `g(own *p)` 实参 `heap` 拆箱；
  2. `mut` / `own` 实参的 `emitRcheckAssertUnborrowedIfRoot` 写前断言；
  3. `emitArgGcGuards` + `emitGcGuardUpgrades`（GC `KA`/`KB` 实参借用守卫）。
  - 实施 `C99-P0` 时，须按[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §4.3 将直接调用、方法调用、`dyn` 虚表调用、间接闭包调用的实参求值与所有权交接收口至**单一公共实参管线**。

#### 3. `P0-8`（链式 `arena` 守卫）：严禁把非顶层 `ValStmt` 借用一刀切改为临时守卫，防 L0 视图悬垂
- 实查 [`arena_access.ts`](../../compiler/src/core/arena_access.ts) L160-174，对切片指针 `s: arena(mut) []Node`（`isViewPtr = true`），`classifyArenaGetRole` 恒返回 `local_bind_mut` / `view_borrow`；[`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) L1918-1924 强依赖该返回值契约，不可盲改。
- **L0 视图悬垂风险**：若按正文 §2.2 L171 把“凡非 `ValStmt`/`VarStmt` 顶层初始化式的 `get()?`/`get_mut()?` 一律设为 `isTempGuard = true`”，则合法视图合流绑定 `val sl: []i64 = if cond { s1.get()? } else { s2.get()? }`（`s1.get()?` 在 `IfExpr` 块尾，`parent = Other`）会在 `ValStmt` 末尾 `emitTempDropsSince` 时**提前释放切片读守卫**，导致局部变量 `sl` 沦为无守卫保护的悬垂视图！
- **调用期释放契约**：[`E0106-P17.jn`](../../compiler/tests/spec_corpus/E0106/E0106-P17.jn) L2（`G-39`）规范要求**“调用期持写借用并在退出释放”**。若只靠语句末 `emitTempDropsSince`，同一语句内 `p.get_mut()?.bump(4) + p.get_mut()?.bump(1)` 仍会在第二次调用时误报 `ArenaError.Borrowed`。
- **精确修法**：① `emitCallExpr` 识别接收者链（沿 `FieldExpr` / 单元素非区间 `IndexExpr` 下钻匹配 `get_mut()?` / `get()?`）与 `ro_arg`，记录调用前临时槽水位并在**本次调用返回前**立即释放调用期守卫（对齐 `jrt` `wrapCallWithGuards`）；② 非调用接收者的 `Other` 路径仅在产物不作为 `IsView` 视图逃逸至外层绑定时才使用语句临时守卫，产出切片/`str` 视图传出块外的保持作用域级守卫。

---

### A.3 对 P1 🟠（结构性缺口）的三项重大纠偏

#### 1. `P1-D`（5 条 `MISSING_EXPR_TYPE`）100% 不是前端 `verify/decl_check/` 遗漏，清障单严禁改 `verify/`！
逐一复核正文 §3 `P1-D` 所列全部 5 处源码坐标：
1. [`E0106-P27.jn`](../../compiler/tests/spec_corpus/E0106/E0106-P27.jn) L107：`ro_sum = m.sum_all()`（`mut []i64` 调用 `impl for []i64` 只读切片方法）
2. [`E0114-P25/cmap.jni`](../../compiler/tests/spec_corpus/E0114/E0114-P25/cmap.jni) L15：配对 `.jni` 蓝图契约 `ensures result.len() == 0`
3. [`E0207-P35.jn`](../../compiler/tests/spec_corpus/E0207/E0207-P35.jn) L73：关联类型变量 `it: T.It` 调用 `it.next()`
4. [`E0339-P61/case.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P61/case.jn) L12：定长数组 `a: [3]i64` 调用 `const N` 泛型 `a.has_item(20)`
5. [`E0515-P38.jn`](../../compiler/tests/spec_corpus/E0515/E0515-P38.jn) L31：关联类型字段 `(*h.p).v` 调用 `.bar()`

- **真实根因**：5 处**全都是实例方法调用 `CallExpr.callee`**。在 Jenny Core AST 中，方法调用的 `e.callee`（`FieldExpr`）并非结构体值字段，前端本就不给方法名赋 `FieldExpr.ty`。之所以报 `MISSING_EXPR_TYPE`，是因为 [`emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) L3598-3602 的 `2c-v` 在 `tryFindMonoMethod` 未命中后**无条件调用了 `emitFieldExpr(ctx, e.callee)`**，用假异常掩盖了后端方法查找失败！
- **真实归属**：`#3`、`#5` 实属 `P1-A`（关联类型方法未单态化）；`#4` 实属 `P1-B`（`const N` 扩展 Trait 未单态化）；`#1` 是 C99 缺 `mut []T → []T` 接收者只读降级方法查找；`#2` 是 C99 织入外部只读 `.jni` 契约时触犯了[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §5 坑 4（误假设外部 `.jni` AST 已挂载 `.ty`）。同时将结构体函数类型字段调用判定（对标 `jrt` [`gen.ts`](../../compiler/src/backend/js/gen.ts) L6266 `fnCalleeType` / `D289`）前移至 `2c` 入口，既能摘掉 `2c-v` 假报错，又能一并根治 `P1-G` 的 `(s.cb)(1)`（`E0317-P4`）重复求值。
- **架构结论**：**整套 P0 + P1 清障对 `compiler/src/verify/` 保持零修改**，`impact_scan` 预期 0 变化。

#### 2. `P1-E #4`（`E0313-P5` 的 `fn() -> T ! i64`）违反现行规范 `R04 §1.1`，严禁在 C99 后端破例支持！
- 正文 §3 L238 与 §6 问题 2 误判“规范允许任意类型作 `! E` 错误通道，无规范歧义”。
- 核对现行正式规范 [`04_errors_and_effects.md`](../design/specs/reference/04_errors_and_effects.md) L43（`R04 §1.1` 第 1 条）与 §2.1：
  > **1. 静态防呆**：`T ! E` 错误侧、`raise` 语句仅接受 `error` 类型或 `AnyError`；误将普通 `enum` 当错误抛出即编译错误；
  且全语言错误通道统一采用 16B `{ code: u64, payload: i64 }` 同构 ABI。
- [`E0313-P5.jn`](../../compiler/tests/spec_corpus/E0313/E0313-P5.jn) L7-15 本意是测 `G-41` 控制流壳字面量容器下推（`catch { (9, false) }`），作者随手写了违背规范的 `! i64` + `raise 1`，而前端 `decl_check` 漏拦了非 `error` 类型作错误域。
- **合规处置（严守铁律 1）**：**严禁在 C99 破坏 16B `jn_error_t` 同构 ABI 去支持 `! i64`**；在清障单中将 `E0313-P5.jn` 勘误为合法具名 `error`（完整保留其 `catch` 字面量容器合流测试语义），并将“前端 `decl_check` 未按 `R04 §1.1` 拦截非 `error` 类型作 `! E` / `raise`”单独登记编译器台账（待用户裁定诊断码）。

#### 3. `P1-A` 关联类型退化存在 `sizeof<T.Item>()` **静默错算隐患**，归约器须落位中立层严守 `E43`
- **静默错算机理**：[`type_subst.ts`](../../compiler/src/sema/type_subst.ts) L89-127 的 `substTypeParamsStatic` 将 `T.Item` 代入 `T := Holder` 后产出具体投影 `Holder.Item`（携带 `declKey: "<main>:Holder"` 且 `declSegs: 1 < path.length: 2`，即 `isConcreteAssocProj(t) === true`）。因 [`mono.ts`](../../compiler/src/backend/lower/mono.ts) L230 与 [`context.ts`](../../compiler/src/backend/c99/context.ts) L1049 未传 `projTraitLookup` 也未归约具体投影，`nomName(t)` 直接按 `declKey` 把 `Holder.Item` 静默退化为宿主 **`Holder`**。在 `sizeof<T.Item>()` / `alignof<T.Item>()` / `typeid<T.Item>()`（及 `Vec<T.Item>` 的 `void*` 元素尺寸计算）中，Clang 不会报类型冲突，运行期会**直接静默算出错误尺寸/typeid 或引发堆越界**（并非正文 §1 所称“绝对不会静默错算”）。
- **`E43` 合规落点**：受 [`lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts) L56-74 约束，`backend/lower/**` 严禁导入 `verify/**`。多跳具体关联类型投影归约器必须落位中立层 `src/sema/type_subst.ts`（归约失败必抛 `LowerUnsupportedError` 失败关闭，绝不退回宿主 `declKey`）；`P1-B` 则直接实现 [`type_id.ts`](../../compiler/src/sema/type_id.ts) L176-184 已预留的 `TypeQueryContext.evalConstInt` 钩子。

---

### A.4 对 P2 ⚪ 盲区的本机实测排查结论

1. **P2-A 36 条未包装正例实测预扫：揪出 6 条被驱动遮蔽项（含 2 个全新 P1 缺口）**
   对正文 §4.1 #2 的 36 条用例逐函数执行内存态 `generateC99Program` + 本机 Clang 18 `-std=c11 -fsyntax-only` 多 TU 实测，**30 条完全通过**，**6 条暴露真实归属**：
   - **新增 P1 缺口 ①**：[`E0211-P7.jn`](../../compiler/tests/spec_corpus/E0211/E0211-P7.jn) L10 抛 `FOR_ITER_UNSUPPORTED: for in heap<Vec<i64>>`（`emitForStmt` 未对 `heap`/`gc`/`borrow` 容器引用自动解引用）；
   - **新增 P1 缺口 ②**：[`E0335-P2.jn`](../../compiler/tests/spec_corpus/E0335/E0335-P2.jn) L16 Clang 报错 `unknown type name '__jn_vt_struct_Show_t'`（函数接收 `d: dyn Show` 形参并调 `d.show()`，但全程序无具体类型在本地擦除为 `dyn Show` 时，`emitAllVTables` 漏发了该 Trait 的虚表结构体 `typedef`）；
   - **归入 `P1-F #2`（2 条）**：`E0207-P4`、`E0207-P5`（局部栈 `dyn` `LAYOUT_UNRESOLVED`）；
   - **归入 `P2-C` 明文延期豁免（2 条）**：`E0345-P13`（`iter fn` → `v0.3`）、`E0713-P3`（`ThreadLocal` → `v0.4`），故 `P2-C` 显式豁免总数由 7 条修正为 **9 条**。
   - **门禁硬性加固**：在 `C99-3` 复工时，对确属 `DRIVER_LIMIT` 无法合成运行期调用实参的正例，`c99_diff.ts --full` **必须强制对其全部非泛型函数执行“C99 代码生成 + Clang `-c` 编译校验”**，杜绝编译盲区。

2. **封死 `c99_diff.ts` 的 `"<value>"` 返回值静默跳过漏洞**
   `compiler/tools/c99_diff.ts` L1961 写了 `c99Out.value !== "<value>" && jrtOut.value !== "<value>"`，导致任何返回 `str`、`String`、元组、结构体、枚举或可空值的函数只要任一侧输出占位符 `"<value>"`，差分器就静默放弃返回值比对。修 §4.1 #1 的 6 条 `str` 用例时，**严禁只加 `!== "<value>"` 跳过**，必须补齐双侧 `str` / `String` / 标量可空 / 基础复合值的确定性序列化比对。

3. **全仓 276 个多 `.jn` 目录语料的静态检查盲区实测底数**
   [`spec_corpus.ts`](../../compiler/tools/spec_corpus.ts) L267-305 仅对入口 `case.jn` 调单文件 `checkFile`。对全仓 **276 个**含多个 `.jn` 的目录用例中的全部同步正例实跑全包 `prepareCheckedCoreProgram` 核验：**除 [`E0339-P60/ext.jn`](../../compiler/tests/spec_corpus/E0339/E0339-P60/ext.jn) L20 这 1 条外，其余正例目录全部 0 错误**，风险边界已完全摸清。

---

### A.5 修订后的清障切单路线与 §6 裁定结论落地口径

综合上述纠偏，采纳 **3 张前置清障单（全程零 `verify/` 修改） → 复工 `C99-3`** 路线：

| 顺序 | 切片定位 | 纠偏后精确覆盖范围 | 架构边界与准出要求 |
| :---: | :--- | :--- | :--- |
| **第 1 单** | **`C99-P0` 运行期内存安全与静默错码清零单** | 全部 10 个 P0 根因：`P0-1` 统一全调用路径实参管线（含 `own *p` 拆箱 + 补齐间接闭包 `rcheck`/GC `KA`/`KB` 守卫）；`P0-2` `emitPropagateExpr` 原地位置投影（保 `return o?` 零二次释放）；`P0-3` 控制流壳递归 `discardResult` 下传 `emitBlock`；`P0-4`/`P0-7` 统一 `lowerFnTypeAbi` + thunk 桥接（**不改** `lowerFnSignature` `P-01` 约定）；`P0-5` `ensureOrdFn`/`ensureEqFn` 补齐并删静默兜底；`P0-6` 变体默认值；`P0-8` 调用期接收者链守卫及时释放 + 保护视图绑定不掉锁；`P0-9` 内建防遮蔽；`P0-10` 32 位 `rt_stack` 域退出释放 | 仅改 `backend/c99/*`（+ 必要时 `lower/mono.ts` 收集函数值泛型实例）与 `runtime/c99/rt_stack.{h,c}`；`verify/` 0 改动；ASan+UBSan+LSan 与 `--target-bits=32` 0 泄漏 |
| **第 2a 单** | **`C99-P1a` 中立层与 `lower` 单态化/布局闭环单** | `P1-A`（`sema/type_subst.ts` 多跳具体关联类型投影归约 + `mono`/`layout` 泛型字段传播，消除 `sizeof<T.Item>()` 静默错算及 `E0207-P35`/`E0515-P38` 假 `MISSING_EXPR_TYPE`）；`P1-B`（`evalConstInt` 常量泛型/关联常量求值，含 `E0339-P61`）；`P1-C`（泛型结构体上下文 `expectedTy` 落定）；切片虚表方法与字段默认值/`invariant` 泛型调用入队 | 仅改 `sema/type_subst.ts`、`backend/lower/*` 与 `backend/c99/{context,emit_expr}.ts` 配套消费点；严守 `E43` 与 `verify/` 0 改动 |
| **第 2b 单** | **`C99-P1b` `backend/c99` 代码生成收口与语料勘误单** | `P1-E` 合法 10 项（`T? ! E`、`?.` 压平、`Result` 拓宽、`f64?` 模式）；`P1-F`（栈局部 `dyn` `jn_dyn_t` 含 `E0207-P4/P5` + `void* ↔ jn_dyn_t` + **`E0335-P2` 无实例 `dyn Trait` 虚表结构体 `typedef` 补发**）；`P1-G`（`fnCalleeType` 前置消除 `(s.cb)(1)` 等 4 项重求值并摘除 `2c-v` 假 `MISSING_EXPR_TYPE`）；`P1-H`（含 **`E0211-P7` `for in heap<Vec>` 自动解引用**、`E0106-P27` `mut []T → []T` 方法回退、`E0114-P25` `.jni` 契约织入）；`E0339-P54` 测试收集；勘误 `E0313-P5.jn`（改合法 `error`，不破 `R04 §1.1`）与 `E0339-P60/ext.jn`（+ `.jni`） | 仅改 `backend/c99/*` 与 2 条勘误语料；`verify/` 0 改动 |
| **第 3 单** | **复工 `T-20261208-c99-3-diff-exit`（`v0.2` 正式准出）** | rebase 前 3 单；修 `c99_diff.ts`（封死 `"<value>"` 静默跳过、补多语句带参包装、对真 `DRIVER_LIMIT` 强制跑 C99+Clang `-c` 编译校验、登记 9 条 `v0.3`/`v0.4`/多态递归上限 `EXPLICIT_EXEMPTIONS`）；落盘 `D409`、前端 `! i64` 漏拦与 `spec_corpus.ts` 多文件 `.jn` 检查台账；跑通 `--full --sanitize --bits32 --fuzz-samples 100` 与 L2 基准报告 | 全量 `E1`–`E50`（`50 / 50`）绿灯，`EXPLICIT_EXEMPTIONS` 零编译器缺陷，`M0.2.3` 与 `v0.2` 正式准出 |

---

## 附录 B：第二轮独立评审——豁免清单纠偏、P0-2 爆炸半径扩大与附录 A 论断复核（2026-12-08）

- **评审人**：`claude-acceptance`（未参与本单实施与附录 A）
- **核查基线**：`orch/T-20261208-c99-3-diff-exit @ 278e934c`（工作区干净）；原始数据 `/tmp/c99_diff_clean.json`；规范卷 `docs/design/specs/reference/`。
- **方法**：① 用原始 JSON 的 `failures[]` 与正文 §2–§4 列出的用例 ID 做集合比对；② 逐处打开正文与附录 A 引用的约 40 处 `文件:行号`，比对代码原文；③ 用 `node src/jenny.ts run <probe> --fn good [--backend=c99]` 双后端跑 15 个留出探针（源码见 B.8），只认实测结果。

### B.1 总体结论

1. **核账成立**：`failures[]` 共 144 条，与正文 §2（12）、§3（78）、§4（54）列出的 ID 集合**完全相等，无遗漏、无跨节重复**（已复算）。
2. **引用基本准确**：正文与附录 A 引用的代码行号和片段抽查约 40 处，**全部与 `278e934c` 代码一致**；`R04 §1.1`（L43）原文、`D268`/`D269`、`R08 §2.6` 均真实存在。附录 A 对 `E0313-P5`（`! i64` 违反 `R04 §1.1`）、`P1-D`（5 处均为方法调用，`2c-v` 假报 `MISSING_EXPR_TYPE`）、`lowerFnSignature` 不应改这三处的纠偏**成立**。
3. **但有 4 项实质问题，切单前必须改口径**：
   - **B.2 豁免清单错误**：附录 A 列出的 9 条豁免里，**5 条不是规范明文排除项**。其中 4 条是真实 C99 缺陷（内建 `iterate()`/`enumerate()` 被当成 v0.3 `iter fn` 拒绝；用户自定义 `struct ThreadLocal` 被当成 v0.4 特性拒绝），1 条（`E0305-P3`）没有规范依据，须请用户裁定。真正合法的豁免只有 `import c` 3 条。
   - **B.3 `P0-2` 的影响范围被低估**：新增 2 个**不在 `spec_corpus` 里的** double free 复现。其中对结构体字段做一次 `(h.r?).n` 就会触发，`--full` 抓不到。
   - **B.5 正文 `P0-5` 修法违背 `D142`**：`T?` 按规范不满足 `Ord`，不能给 `ensureOrdFn` 补 `TypeNullable` 分支。附录 A 没有纠正这一点。
   - **B.6 附录 A.3 #3 的“`sizeof<T.Item>()` 静默错算”没有复现**：前端在泛型体内用 `E0340` 拒绝这种写法；`typeid<T.Item>()`、`Vec<T.Item>`、`sizeof<Holder.Item>()` 三种形态在 C99 下结果都正确。

### B.2 豁免清单纠偏（附录 A.4 / A.5 第 3 单的 9 条 → 合法 3 条 + 1 条待裁定 + 5 条转为缺陷）

| 用例 | 正文 / 附录 A 的归类 | 实测与规范核对 | 应归 |
| :--- | :--- | :--- | :--- |
| `E0204-P1`、`E0204-P2`、`E0505-P1` | `import c` → `v0.3` | C99 报 `C99_UNSUPPORTED_DECL`（C FFI），与 M0.2.3 计划“不做 `P-02` C FFI”一致 | ✅ 合法豁免 |
| `E0349-P1`、`E0349-P4`、`E0349-P6` | 用户 `iter fn` → `v0.3` | 三条语料**都没有用户 `iter fn`**，用的全是 `Vec`/`[]T`/`[N]T`/`Range`/`String`/`str` 的内建 `.iterate()`/`.enumerate()`。`R01 §6.2`（L380）原文：“内建容器 / 区间上的 `iterate()` 与 `enumerate()` … **现行可用**；用户自定义的 `iter fn` 声明…受特性门禁保护”；`R17 §4` 把这些条目登记为“现行 · 阶段 1 (MVP)”。根因：`decl_check/check.ts:2918` 对内建 iter 调用也写入 `ForStmt.iterFn`，`emit_stmt.ts:1042-1044` 却对所有 `iterFn` 一律抛 `DOMAIN_DEFERRED_TO_V0_3`。探针 `p1`（`[3]i64` 上 `for x in a.iterate()`）：jrt 通过，C99 报“用户 iter fn 迭代源留待 v0.3” | 🟠 **P1 真缺口**（v0.2 现行特性） |
| `E0345-P13` | 用户 `iter fn` → `v0.3` | 同上：`Vec` / `[]u8` / `heap Vec` 的内建 `enumerate()`，同时依赖 heap 容器解引用（与 `E0211-P7` 同源） | 🟠 **P1 真缺口** |
| `E0713-P3` | `ThreadLocal` → `v0.4` | 语料测的是**用户自定义** `struct ThreadLocal<T>` 遮蔽内建名（`D301` ②）。探针 `p2`（用户 `struct ThreadLocal<T> { val_inner: T }` 取字段）：jrt 通过，C99 报 `DOMAIN_DEFERRED_TO_V0_4`“async / shared / @tls”。根因：`lower/mono.ts:529` 用 `DEFERRED_HOSTS.has(nomName(t))` 按裸名判定延迟宿主，没看 `declKey`（`c99/context.ts:999` 同样按裸名判定） | 🟠 **真缺陷**（名字遮蔽类，与 `P0-9` 同性质，表现为失败关闭） |
| `E0305-P3` | “AOT 单态化规范性硬限制，与 Rust `recursion_limit` 一致” | 在 `docs/design/specs/` 中检索“多态递归 / 递归深度 / 单态化上限”，**reference 规范卷没有任何相关条文**；64 是 `mono` 的实现常量（台账里只有前端 `D302` 的 `POST_INST_MAX_DEPTH = 16`）。语料本身是 `mode: run` 正例，声明“多态递归不误报不死循环” | ⚖️ **规范与 AOT 实现冲突，按铁律 1 登记并请用户裁定**（例如：C99 明文不支持多态递归，并改语料 `exec` 口径；或归入 `v0.3` 动态字典传递）。实施方不能自行定为“规范性”豁免 |

- **合并建议**：`E0349-P1/P3/P4/P6`、`E0345-P13`、`E0211-P7` 都属于 **C99 `for-in` 迭代源**这一处：内建 `iterate`/`enumerate` 走 `iterFn` 被一刀切拒绝；用户同名方法被方法名启发式误拦（`E0349-P3`）；`heap` 容器没有自动解引用。建议在第 2b 单合成一簇，一次改到位，不要分三处打补丁。
- **决策溯源**：`Q2` 决策单（用户 2026-12-08 已拍板选 A）的证据里已经把 `E0349-P1/P4/P6` 写成“v0.3 延后”。拍板本身是“暂停并出报告”，不受影响，但起草清障单时**须向用户说明这一归类已被推翻**，否则第 3 单的豁免清单会把 5 条真缺陷挂进白名单（违反交接单 §2.2“白名单外零缺陷”与铁律 8）。

### B.3 `P0-2` 影响范围扩大：`?` 投影的 double free 不止 `E0211-P27` 一处

| 探针 | 写法 | jrt | C99 |
| :--- | :--- | :--- | :--- |
| `q5` | 局部 `r: Res ! MyErr`，`r?.n` **一次** | pass | 7（正确） |
| `q7` | 局部 `o: Res?`，`(o?).n` **两次** | pass | `exit=128`，`free(): double free detected` |
| `q8` | 结构体字段 `h.r: Res?`，`(h.r?).n` **一次** | pass | `exit=128`，`free(): double free detected` |

- `q7` 证明正文所说 `TypeNullable` 分支（`emit_expr.ts:2247-2259`）“存在对称风险”**已经是实际缺陷**。
- `q8` 是另一条路径：字段 `inner` 的 `sourceLocalAliveFlag === null`，`consumeValOwnership` 不失活任何东西，`ownTempVal` 却把字段载荷登记进语句临时槽，语句末析构一次，`h` 出作用域时再析构一次。**一次使用就会触发**，比 `E0211-P27` 更隐蔽。
- 三种形态都不在 `spec_corpus` 里，`--full` 不会报。
- 附录 A.2 #1 给出的条件（`inner.tempAliveFlag === null` 时原地投影，不进 `consumeValOwnership` + `ownTempVal`）**能同时覆盖 `q7`/`q8`**，修法本身同意。但第 1 单的回归矩阵须展开为：`Result` / `Nullable` × 局部 / 字段 / `heap` 解引用基址 × 用 1 次 / 2 次 × `.n` / `.m()` / 只读实参 / `[i]`。另外要保留 `return o?`、`(own o)?` 和 `SharedValue` 绑定三个反向用例。

### B.4 `P0-3` 附录 A 修法的适用边界复核：同意

- 探针 `q1`：`peek(if true { r1 } else { r2 })`；探针 `q2`：`*(if true { r1 } else { r2 }).p`。前端对这两种写法都报 `E0211_IMPLICIT_MOVE_FORBIDDEN`。也就是说，`UniqueMove` 控制流壳只在**顶层丢弃语句位**合法（`D342`），不存在“只读借用位”这一档。附录 A 只透传 `discardResult` 的方案**覆盖面足够**，不需要正文提出的三态 `evalMode`。

### B.5 正文 `P0-5` 修法违背 `D142`（附录 A 未纠正）

- 正文 §2.2 建议在 `ensureOrdFn` 中补 `TypeNullable`（`null < some(x)`）和 `TypeRef(heap)`。探针 `p3`（`i64?` 做 `a < b`）：前端报 `E0339`，诊断原文是“`T?` 一律不满足 `Ord`（台账 D142）”。因此**不能补 `TypeNullable` 分支**。`TypeRef(heap)` 是否满足 `Ord`，也须先按规范的 `Ord` 判定核对，不能凭直觉补。
- “删除静默兜底、改为失败关闭”这一点同意。但正文只指出了 `emit_decl.ts:1517-1519` 和 `ensureEqFn:1390-1391`，**漏了 `ensureOrdFn` `TypeName` 分支末尾的 `emit_decl.ts:1505-1507`**（`else { return 1u; }`），三处要一起改。

### B.6 附录 A.3 #3 “`sizeof<T.Item>()` 静默错算”：未复现，降级为待证假设

| 探针 | 写法（`impl Gt for Holder { type Item = u8 }`，`Holder` 为 24B） | 结果 |
| :--- | :--- | :--- |
| `p4` | 泛型体内 `sizeof<T.Item>()` | 双后端都被前端拒绝，`E0340_INVALID_TYPE_QUERY_TARGET` |
| `p9` | 泛型体内 `typeid<T.Item>()`，与 `typeid<u8>()` / `typeid<Holder>()` 比较 | C99 返回 1，即等于 `typeid<u8>()`，结果正确 |
| `p8` | 泛型 `Vec<T.Item>` 两次 `push` 后读 `len` 和 `[1]` | C99 = 209，结果正确 |
| `p6` | 具体投影 `sizeof<Holder.Item>()` | C99 = 1，结果正确 |

- 结论：附录 A 给出的触发路径实测都不成立。`P1-A` 仍按“编译期失败关闭”簇处理；第 2a 单的准出描述里不要写“消除 `sizeof<T.Item>()` 静默错算”。如果坚持这一论断，须给出可复现程序。把多跳关联类型投影归约器放在 `sema/type_subst.ts`、归约失败时失败关闭，这条架构建议可以保留。

### B.7 证据与门禁口径问题

1. **`--bits32` 覆盖面被说大了**：`c99_diff.ts:2232`、`:2254` 只对 `seed_10` 和 `std` 两个模块（以及 `domains` 子集）跑 32 位，`spec_corpus` 一条都不跑。而且 `prep32.totalErrors > 0` 时**不记录、直接跳过**（`:2234`、`:2256`），违反 FC-9“严拒静默跳过”。所以 §1 表格中“`--bits32` 1 项”只是子集结果。复工 C99-3 时，须把这两处改为失败关闭，并在报告里写明 32 位的覆盖面。
2. **`fuzz-100` 结果无法复现**：`/tmp/c99_diff_clean.json` 中 `fuzzSamples = 0`、`seed = null`；fuzz 命中只出现在 `Q2` 的文字里，没有种子和原始输出，7 个样本号无法复核（铁律 7）。复工时须登记种子并保存原始 JSON。另外，§3 表格写“7（去重后 6 样本）”，但实际列出的是 7 个不同编号，与 §1 表格的 6 互相矛盾。
3. **附录 A.4 “30/36 过 Clang”只证明能编译**：`-fsyntax-only` 不是差分，这 30 条仍然没有 jrt ↔ C99 的运行证据。`E0345-P13`、`E0713-P3` 两条又是直接照抄 C99 的报错文案来归类的（见 B.2）。建议对 `DRIVER_LIMIT` 正例补写 driver 入口跑真差分，不用“编译通过”代替。
4. **状态描述过时**：文档头部与 §1.1 仍写“10 个修改文件 + 1 个新增文件，未提交”，实际已由 `a41b74e7` 提交（11 个文件）。
5. **提交主题行带 BOM**：附录 A 的提交 `278e934c` 主题行首有 U+FEFF，可能导致按 `[<Agent 标识>]` 前缀做的提交追踪漏掉这条提交。

### B.8 探针源码（复跑方式：在 `compiler/` 下执行 `node src/jenny.ts run <file> --fn good`，加 `--backend=c99` 跑 C99 侧）

```jenny
// p1：内建 iterate（v0.2 现行）
fn good() -> i64 { var acc: i64 = 0; val a: [3]i64 = [1, 2, 3]; for x in a.iterate() { acc = acc + x }; return acc }
// p2：用户自定义 ThreadLocal
struct ThreadLocal<T> { val_inner: T }
fn good() -> i64 { val x: ThreadLocal<i64> = ThreadLocal { val_inner: 7 }; return x.val_inner }
// q7 / q8：? 投影 double free（Res = struct { p: heap i64, n: i64 }，mk() 返回 Res）
pub fn good() -> i64? { val o: Res? = mk(); val a: i64 = (o?).n; val b: i64 = (o?).n; return a + b }
struct H { r: Res? }
pub fn good() -> i64? { val h: H = H { r: mk() }; val a: i64 = (h.r?).n; return a }
```

（为节省篇幅，以上合并为单行写法；实测文件按语料风格分行书写，其余探针 `p3/p4/p6/p8/p9/q1/q2/q5` 的写法见 B.4–B.6 表格。）

### B.9 对 A.5 切单路线的修订意见

| 单 | 在附录 A 基础上增补 / 修改 |
| :--- | :--- |
| 第 1 单 `C99-P0` | `P0-2` 回归矩阵按 B.3 展开（含 `q7`/`q8`）；`P0-5` 删除 `TypeNullable` 补齐项，补改 `emit_decl.ts:1505-1507` 兜底 |
| 第 2a 单 `C99-P1a` | 准出描述删去“消除 `sizeof<T.Item>()` 静默错算” |
| 第 2b 单 `C99-P1b` | 新增“`for-in` 迭代源”簇（`E0349-P1/P3/P4/P6`、`E0345-P13`、`E0211-P7`）；新增“延迟宿主按裸名判定”（`E0713-P3`，`lower/mono.ts:529` + `c99/context.ts:999` 改为按 `declKey` 判定） |
| 用户裁定 | `E0305-P3` 多态递归在 C99 下的处置；`E0313-P5` 语料勘误，与前端 `! E` 非 `error` 类型漏拦的诊断码一并呈报 |
| 第 3 单（复工） | `EXPLICIT_EXEMPTIONS` 只登记 `import c` 3 条（`E0305-P3` 视裁定结果）；`--bits32` 静默跳过改为失败关闭并写明覆盖面；fuzz 种子与原始输出入档 |
