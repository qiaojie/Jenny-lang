# C99-P1b `backend/c99` 代码生成收口、关闭 🔴 `D411` 与 `REM-Q2` 语料勘误——独立验收报告

- **任务**：`T-20261208-c99-p1b-codegen`（批次 `B-20261208-c99-p1b-codegen`）
- **验收线**：`claude-acceptance`（2026-12-09）
- **验收对象**：`10357d35`（相对 merge-base `e9f38a7c` 改动 25 个文件；核心代码提交 `9dfece67`）
- **基线副本**：`/tmp/jenny_orch_export_RIPmtJ`（merge-base，只读）
- **留出探针**：[`2026-12-08_c99_p1b_codegen_acceptance_probes/`](./2026-12-08_c99_p1b_codegen_acceptance_probes/README.md)
- **结论**：**退回返工**（只缺一处测试锁：`D411` 守卫槽“按赋值点候选数扩充”路径撤回后实施方 44 项套件仍全绿；实现经核对正确，本单健全性缺陷 0）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 49 / 49 通过（复用 PREFLIGHT `9dfece67` 实测；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `79 / 29 / 5 / 243 / 122 / 47 / 12` |
| `impact_scan` | 可比文件 8779 个，预测外变化 0（`E0313-P5.jn`、`E0339-P60/ext.{jn,jni}` 为授权勘误的两边内容变更文件） |
| 新种子 fuzz | `516641001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` | `516641002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` X1–X6 | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |
| 分项 | `E37` 16 项一致、`E43` 0 违规（37/37）、`E48` 11/11（arm64 跳过 32 位）、`E49` 13/13（含新挂 `T13` `p1b_codegen_tests`） |

验收线自测：在 `/tmp/acc_p1b/mut` 副本（与待验树 `compiler/src` 逐字节一致）实跑 `node tests/c99/p1b_codegen_tests.ts`，**44 / 44 通过**（15434 ms，`sanitize=true`），与实施方自报一致。

### 1.1 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `regress` 49/49、`--catalog` 一致、`patch_census` 合计、`impact_scan` 0 | 与主控事实块一致 |
| `p1b_codegen_tests` 44/44 | 验收线复跑 44/44 |
| 摘除 `2c-v` 后 4 条由假 `MISSING_EXPR_TYPE` 归正为 `BUILTIN_METHOD_UNSUPPORTED` | 抽验 `E0202-P10`、`E0329-P5`、`E0336-P4`、`E0351-P1` 四条：基线均报 `MISSING_EXPR_TYPE`，待验树均报 `BUILTIN_METHOD_UNSUPPORTED`，一致 |
| “790 条正例 708→737、回归 0” | 全量 C99 语料对比未重放（无现成工具入口，属实施方自建脚本）；验收线以 §4 十二组留出探针 + `E16`/`E23`/`E24` 主控实测替代，未见回归 |
| 实施期 fuzz 种子 `516641000` 0/0 | 已登记批次 `fuzz_seeds.json`（`phase: IMPLEMENTING`）；主控另用 `516641001` / `516641002` 实测 0/0 |
| 撤回变异 M1–M5 全红 | 未逐刀重放；验收线另做 5 刀（§3），其中 1 刀（V2）发现漏锁 |
| `verify/`、`runtime/`、`library/`、规范卷 0 改动 | `git diff e9f38a7c 10357d35 --stat -- compiler/src/verify runtime library docs/design/specs` 为空，属实 |

---

## 2. 修法性质独立判定

| 项 | 唯一定义处 | 判定 | 依据 |
| :--- | :--- | :--- | :--- |
| 🔴 `D411` | `c99/emit_stmt.ts#emitVarStmt`（`var` 视图声明期建 `vguard_*` 槽挂声明深度，记入 `LocalBindingInfo.arenaGuardSlots`）+ `#emitAssignStmt`（保存旧槽 → 按目标声明深度扩充并移交新守卫 → 写值 → 释放旧守卫；跨层无追踪目标抛 `VIEW_REBIND_GUARD_UNTRACKED`） | **根本** | 守卫归属从“赋值所在深度”改为“被赋值变量的声明深度”，同层 / 跨层 / 循环 / 早退共用一条路径；第 0 步核对 FC-1 ①②③ 三项均已落实（扩充而非丢弃、无追踪跨层失败关闭、两条补充探针在套件内）。残余：结构体 / 元组**字段路径**左值未纳入（同层保守、跨层失败关闭），登记 [`D426`](../ledger/compiler.md#d426)，非健全性 |
| `P1-E` | `emit_expr.ts#emitResultConvertExpr` / `#coerceValToExpected` / `#resolveShellResultType` / `#emitOptChainExpr`；`emit_pat.ts` 字面量模式；`emitPropagateExpr` `T? ! E` 分支 | **根本** | 前端对 `T ! E1 → T ! E2` 不产 `Coercion`（`compat.ts` `liftIn` 空链），按 `e.ty` 与去向类型做布局搬运是后端职责（第 0 步核对已定性）；`?.` 链改为按指针逐跳走、末段已可空则压平，所有权统一经 `consumeValOwnership`（`String` retain / `gc` retain / 复合 clone 原有规则），比旧版只特判 `String`/`gc` 更一般 |
| `P1-F` | `lower/layout.ts#makeStackDynLayoutDesc`（与 `T20` 聚合分支共用）、`lower/abi.ts#lowerReturnAbi`、`mono.ts#dynTraitKeys`、`emit_decl.ts#emitAllVTables`、`emit_expr.ts` `ToHeapDyn` 所有权判定 | **根本** + **临时措施 `T22`** | `T22`（`emit_expr.ts:429`、`:440`、`mono.ts:1401`，均挂 `// TEMP(T22)`）补偿前端 `compat.ts:177` 对 `heap T → dyn Trait` 未挂 `ToDyn`（`D424`），已登记退役条件与锁死用例；提醒：`coerceValToExpected` 第 3 段除 `heap T` 外也接 `borrow` / `arena` / 值类型的物化擦除，`T22` 退役时一并收窄 |
| `P1-G` | `emit_expr.ts` `2c-iii-b` 复用 `effRecv`、删除 `2c-v`；`emit_stmt.ts#emitGuardStmt` 单 `__grd_else` 标签；`mono.ts` `mut []T → []T` 单向回退、外部 `.jni` 契约扫描 | **根本** | H02 用带副作用下标的接收者 `(hs[bump(mut c)].cb)(5)` 验证只求值一次（基线报 `GC_EXPR_DUPLICATE_EMIT`）；`.jni` 契约按 `Owner.name` 查、退到裸名，只影响单态化可达集（过近似无害） |
| `P1-I` | `emit_stmt.ts#classifyBuiltinForIter`（以 `ForStmt.iterFn` 为唯一真值，`BUILTIN_METHODS` 只用于推 `hostKey`） | **根本** | 删除 `"enumerate"` 名字启发式；H05 用户同名 `iterate` / `enumerate` 走普通方法，内建在 `str`（UTF-8）/ `String` / `gc Vec` / `mut []T` / `RangeInclusive` 上与 jrt 一致 |
| `P1-H` | `emit_decl.ts#emitNullableNullExpr` / `#emitNullableIsSomeExpr`（`NullExpr` 改为调用同一分发）；`emitUnaryExpr("*")` `heap/gc fn`；`emitBinaryExpr("&&")` 复用 `flattenAndConjuncts` | **根本** | 第 0 步核对“`NullExpr` 与 `emit_decl.ts` 空位分发合一”已落实 |
| `P2-B` | `context.ts` / `emit_stmt.ts#emitBlueprintTestsEntry`（默认 `blueprintFiles` + AST 身份去重，`entryOnly` 保留单入口）；语料勘误 2 处 | **根本** | H09 菱形依赖：`jenny test` js / c99 均 5 项、名称对应、`lib` 测试不重复（基线 c99 只 2 项） |
| `Q2=A` | `lower/abi.ts#isDirectPtrOrFatException` 移出 `String` / `String?` | **根本**（用户裁定） | H11 转发 / 可空 / 擦除 / 闭包 / 递归两后端一致；规范文本回填挂 `D425` |

---

## 3. 撤回变异（验收线独立 5 刀，`/tmp/acc_p1b/mut` 副本，测完已删）

| 刀 | 撤回内容 | 实施方套件 | 留出探针 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| V1 | `emit_stmt.ts#emitAssignStmt` 删掉“释放旧 `vguard`”一行 | 42/44（`D411_x02…rb_rf`、`D411_extended…` 红） | H01 `ra`/`rc`/`rd`/`re` 4 项红 | 锁住 |
| **V2** | `emitAssignStmt` 按候选数**扩充**目标槽时，把槽挂在当前（内层）深度而非 `rootLoc.scopeDepth` | **44/44 全绿** | H01 `rb` 红（`fb` 得 `10010`，应为 `100010`：`s1.get_mut()` 误成功） | **漏锁** |
| V3 | `coerceValToExpected` 对 `Result → Result` 不做 `emitResultConvertExpr`，直接改类型 | 43/44（`P1E_E0345-P47` C 编译失败） | H06b 四项全部 C 编译失败 | 锁住 |
| V4 | `for own` 消费 `[N]T` 提前 `break` 时不析构剩余元素 | 43/44（`P1I_E0211-P7…early_break` 红） | H05 `JENNY_AUDIT_LIVE_ALLOCS=6`，LSan 报 `__jn_str_alloc` 泄漏 | 锁住 |
| V5 | `emitOptChainExpr` 末段已可空时不压平，一律再包一层 | 43/44（`P1E_E0345-P11_wrapped` C 编译失败） | H06 未变红 | 锁住（由套件） |

附：另试把 `applyCoercions` `ResultLift` 分支里新增的 `Result → Result` 转换撤回，套件与探针均不变——前端 `verify/decl_check/compat.ts:81-85` 对 `Result → Result` 只产壳内 `liftIn` 链、不产 `ResultLift`，该分支当前不可达，属防御代码，不计漏锁。

**V2 说明**：设计卡 FC-1 ①（第 0 步核对补充要求）选定“按赋值点静态候选数扩充 `arenaGuardSlots`”方案，扩充出来的槽必须挂在被赋值变量的声明深度，这正是 `D411` 的根因所在。实施方 `D411` 矩阵 6 个场景的初值都已带同等数量的 arena 守卫，扩充分支从未走到；只有“初值没有 arena 守卫（如 `arr.as_slice()`）、在内层块重绑为 `s1.get()?`”时才会扩充。撤回后 C99 在内层块出口释放守卫，块外 `v` 仍存活时 `s1.get_mut()` 成功——与 `D411` 同一漏报，而回归门禁不会发现。实现本身正确（H01 `rb` 在待验树上通过、基线上失败）。

---

## 4. 五维留出探针（实施方事先不可见）

全部探针在待验树上 `jrt` 与 C99（`--sanitize=asan,ubsan,lsan --rt-audit=alloc`）一致，消毒器零告警、`JENNY_AUDIT_LIVE_ALLOCS=0`；基线列为 merge-base C99 结果。

| 编号 | 维度 | 内容 | 待验树 | 基线 C99 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | 本作用域 | `D411`：`match` 臂、`for` 体、嵌套 `while`、初值无守卫后内层重绑、重绑后离开作用域 | 10/10，`fb=100010` `fc=100210` `fd=100120` `fe=10210` | 4 项 `CONTRACT_VIOLATION`（守卫提前释放） |
| H01b | 本作用域 | 可空视图 `[]? i64`、元组视图整变量跨层重绑 | 4/4（`100010`、`100210`） | 2 项失败 |
| H02 | 成员导入 / 模块限定 | `add_one` 成员导入与 `ops.add_one` 函数值、泛型 `ops.twice` 函数值、跨模块 `dyn` 形参、函数字段调用接收者单次求值 | 4/4（`1121`、`14`、`18`、`213`） | `GC_EXPR_DUPLICATE_EMIT` |
| H03 | 模块限定类型位 | `dyn ops.Shape` / `heap dyn ops.Shape` / `G<dyn ops.Shape>` 无本地擦除 | 编译运行通过 | `unknown type name '__jn_vt_struct_Shape_t'` |
| H04 | 同名异源 | 两模块各自 `trait Shape`（方法表不同） | `9114`，与 jrt 一致 | 通过（非本单改动点，作对照） |
| H05 | 本作用域 / 遮蔽 | 内建 `iterate`/`enumerate`（UTF-8 `str`/`String`、`gc Vec`、`mut []T`、`RangeInclusive`）；用户同名方法；`for own` 提前 `break` | 9/9 与手算期望一致（`3020013`、`3`、`112`、`36`、`123`、`12401`、`1`、`2`、`3`） | `DOMAIN_DEFERRED_TO_V0_3` |
| H06 | 本作用域 | `?.` 投影 `String`/`String?`、别名可空、错误联合拓宽、`T? ! E` 的 `?` | 6/6（`323`、`1`、`48`、`7400405`、`1040897`） | `NULLABLE_NICHE_UNSUPPORTED` |
| H06b | 本作用域 | `T ! E1 → T ! (E1 \| E2)` 经 `return`/`if`/`match` | `68`/`68`/`6775`/`68` | C 编译失败 |
| H07 | 本作用域 | 局部栈 `dyn` 经壳、`*heap fn` 作实参、三段 `&&` `is` 链、`guard` 多段 `is`、`mut []T` 调 `impl … for []T` | 5/5（`45034545`、`20`、`2345099833`、`106`） | `LAYOUT_UNRESOLVED`（裸 `dyn`） |
| H08 | `.jni`/`.jn` 配对 | 契约中独有的泛型方法调用单态化织入；同名方法 / 自由函数各取各契约；违反 `ensures` 两后端同判 `CONTRACT_VIOLATION` | 一致 | `contract_only_generic` 报 `MISSING_EXPR_TYPE` |
| H09 | `.jni`/`.jn` 配对 | 菱形依赖蓝图测试收集 | js / c99 均 5 项全过 | c99 只收 2 项 |
| H10 | 本作用域 | `T22`：借用 `heap C` 两次进 `dyn` 实参、绑到局部 `dyn` 后原值仍可用 | `2623`、`21`，无双重释放 | C 编译失败 |
| H11 | 本作用域 | `Q2=A` `String`/`String?` 只读形参 | `1093358` | 通过（作对照） |

维度说明：同名异源维度里“局部绑定遮蔽模块名 `ops`”被前端 `E0316` 拒绝（规范禁止），改用 H04 两模块同名 trait 与 H05 用户同名 `iterate`/`enumerate` 方法覆盖。

---

## 5. 健全性与范围

- **本单健全性缺陷：0。** 主控两颗新种子 fuzz 0/0，`E23`/`E24`/`E27`–`E29` 全绿；十二组留出探针无内存或类型违例。
- `D411` 的健全性漏报已在整变量重绑路径根治；字段路径左值（`w.f = s1.get()?`）跨层由漏报改为失败关闭，同层为保守误报，登记 `D426`，不影响 `D411` 关闭判断。
- 验收中发现的基线既有问题（均经 merge-base 副本 1:1 复现，与本单根因独立，不计入 `soundness_defects`）见“需留意事项”第 1 条。

---

## 6. 结论与返工清单

**退回返工**（`REWORK`，`kind = test_gap`）。

必改：

1. 在 `compiler/tests/c99/p1b_codegen_tests.ts` 的 `D411` 矩阵增加常驻用例，锁住 `emitAssignStmt` 的“按候选数扩充目标守卫槽”路径：外层 `var v: []i64` 初值不带 arena 守卫（如 `arr.as_slice()`），在内层 `if` 块里重绑为 `s1.get()?`，块外断言 `probe(s1) == 100`（`Borrowed`）且 `v[0] == 10`，`jrt ↔ C99` 对拍并开 ASan+UBSan+LSan。可直接取留出探针 [`h01_d411_holdout.jn`](./2026-12-08_c99_p1b_codegen_acceptance_probes/h01_d411_holdout.jn) 的 `fb`/`rb`；建议把同文件 `fa`（`match` 臂）、`fc`（`for` 体）一并纳入。
2. 在 `/tmp` 副本把 `emit_stmt.ts#emitAssignStmt` 扩充槽的 `allocCustomFrameSlot(…, rootLoc.scopeDepth)` 改为当前深度，确认新用例变红后删掉副本；把这一刀记进任务日志 §2.4 撤回变异表，并更新交接单完成情况汇总里的用例数与变异数。

不要求改实现。

---

## 需留意事项（告知）

1. **新登记台账 5 条 + 既有台账补记 1 条（均为基线既有、非本单引入，不计入本单 `soundness_defects`；`ledger_seq.ts alloc D 5` 领号）**：
   - [`D426`](../ledger/compiler.md#d426)（⚪ 能力缺口）：C99 结构体视图字段路径重绑——同层旧守卫不释放（与 jrt 分歧，保守），跨层自本单起失败关闭 `VIEW_REBIND_GUARD_UNTRACKED`（基线为 `D411` 同类漏报）。属 `D411` 残余，建议随 `C99-3` 处理。
   - [`D427`](../ledger/compiler.md#d427)（🟡 Minor）：`raise` 有载荷错误变体缺实参时 `check` 抛 `TyCoverageError`。
   - [`D428`](../ledger/compiler.md#d428)（🟡 Minor）：jrt 无绑定 `catch <值>` 不析构 `String` 载荷，误报 `LEAK`（C99 无泄漏）——C99-3 全量差分时会表现为双后端分歧。
   - [`D429`](../ledger/compiler.md#d429)（🟡 Minor）：jrt 对定长数组派生切片调用 `impl Trait for []T` 方法报 `illtyped`（C99 正确）——同上，会表现为差分分歧。
   - [`D430`](../ledger/compiler.md#d430)（⚪ 能力缺口）：C99 `new heap <自由函数名>` 生成非法 C，原生编译失败关闭。
   - [`D382`](../ledger/compiler.md#d382) 补记：错误联合 `catch e` 绑定即便处理块不用 `e`，C99 也报 `LAYOUT_UNRESOLVED <opaque>`，疑与 `D382` 同根。
2. **门禁覆盖面提醒**：`D411` 回归锁目前全部依赖 `p1b_codegen_tests`（经 `E49 T13`）；本次返工补上扩槽路径后，扩槽、旧槽释放、跨层失败关闭三条分支才都有常驻锁。
3. **`T22` 收窄提醒**：`coerceValToExpected` 第 3 段除 `heap T → dyn` 外也处理 `borrow` / `arena` / 值类型物化擦除；`D424` 前端补挂 `ToDyn` 后退役 `T22` 时应一并收窄或删除这些兜底。
4. **不可达防御分支**：`applyCoercions` `ResultLift` 中新增的 `Result → Result` 转换当前不可达（前端不产此组合），保留无害。
5. **口径与环境沿用实施方告知**：`C99 tests` 模式默认改为“全依赖 `blueprintFiles`”（H09 已验证与 jrt 一致）；arm64 宿主跳过 `-m32` 子项；复工 `C99-3` rebase 时 `handle_idx_max` 空位与 `a41b74e7` 去重。

## 流程摩擦

无。
