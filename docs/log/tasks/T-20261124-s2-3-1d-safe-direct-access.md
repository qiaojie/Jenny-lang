# 任务日志：T-20261124-s2-3-1d-safe-direct-access

- **任务 ID**：`T-20261124-s2-3-1d-safe-direct-access`（编排批次 `B-20261122-s2-wave1`）
- **标题**：`S2.3-1d` `@safe` 直访门控与局部溯源（P-35 第 1 步后半）：`@safe` 放行 `E0329`、R3 静态规则、`E0322` 局部溯源，退役 `W0204` 与 `T13`，修复 `D246`，内建变体真值源单一化与 1b 遗留收尾
- **交接单**：[`docs/handoff/T-20261124-s2-3-1d-safe-direct-access.md`](../../handoff/T-20261124-s2-3-1d-safe-direct-access.md)
- **工作分支**：`orch/T-20261124-s2-3-1d-safe-direct-access`（起点基线 `HEAD = ee3f6252`，对照基准 `origin/develop = a690ab34`）
- **当前阶段**：实施完成（**🔎 自检通过，待独立验收**）

---

## 0. 结构设计卡总览

### 0.1 改什么

1. **`@safe` 放行 `E0329` 与 `W0307` 单一入口（R3 + Q10）**：
   - 在 `compiler/src/verify/safe_attr.ts` 的 `SAFE_SUPPRESSIBLE` 中移除已退役的 `W0204_ARENA_ESCAPE`、加入 `E0329_ARENA_ACCESS_UNPROVEN`（最终集合：`W0201`、`W0306`、`E0329`）。
   - 统一函数级与语句级 `@safe` 的嵌套闭包边界（Q10）：`collectFnSafeScope` 与 `collectStmtSafeScopes` 均调用 `collectClosureBodySpans` 排除内部 `ClosureExpr.body`，并补齐 `collectClosureBodySpans` 对 `ClosureExpr.captures` 初始化表达式的递归遍历。
   - `sema/check.ts:146` 的 `assertTyCoverage` 门控改为先经同一 `applySafeSuppressions(..., { enableStmt: true, emitUnused: false })` 过滤已被合法 `@safe` 放行的 `E0329`，再判断残余错误（一致性与 `E0112` 论证见 §3.1）。
2. **`@safe` 直访 R3 静态规则落地与失败关闭补洞（Q8、Q10、Q12、Q13、Q14 + 用户 Q1 裁定 A）**：
   - 放行 `@safe` 下 6 类直接访问（字段读/写、非同名方法穿透 `p.m(...)` / `(*p).m(...)`、切片下标 `s[i]` 与 `for x in s`、显式解引用 `*p` / `*s`、`mut` 实参 `mut *p` / `mut p.f` / `mut s[i]`、闭包 `mut` 捕获 `fn[mut p.f]` / `fn[mut s[i]]`），同步更新 `verify/arena/arena_typing.ts` 全部 6 处 `TEMP(T13)` 发射点文案及 `decl_check/codes.ts:203` 的 `E0329` `fix_recipe`（给出 `get()?` 与 `@safe("理由")` 两条路径）。
   - Q13 同名遮蔽（**用户 Q1 裁定 A，以 `next/08` 为准**）：胖指针内建闭集（`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq` 等）优先于 `T` 同名方法；内建调用实参个数不符报 **`E0346`**、实参类型不符报 **`E0345`**，当目标类型 `T` 存在同名方法时，两者均附加提示 `"当前解析为 arena 内建方法，若需调用目标类型同名方法请写 (*p).m(...)"`；同步在 P-35 §5 N18 与附录 B Q13 加注记更正（同 E-m2 笔误处置方式）。
   - Q12 / Q14 单对象 `get()?` 借用位置：直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)`、方法接收者 `p.get()?.m(...)` 识别为借用位置并参与 `arenaDomainLock`（`E0202`）与派生视图溯源（`E0328`）；`return p.get()?`、`val v: T = *p`、`return *p`、复合字面量字段初值 `S { f: p.get()? }` 保持复制位置语义。
3. **R4 局部溯源 `E0322` + 退役 `W0204` 与 `T13`（Q5、Q6）**：
   - 严格按 P-35 R4 封闭定义实现局部 `BumpArena` 逃逸检查（来源仅限当前函数局部 `val`/`var` 绑定的 `BumpArena`，传播仅限局部绑定复制/赋值与局部 `struct`/元组/数组字面量字段；按“函数出口是否必然析构”判定移出豁免，不误报；保持现行 `E0202` 范围完整不回退）。
   - `W0204_ARENA_ESCAPE` 退役入 `next/08 §3`；移除编译器内全部 `W0204` 发射；`docs/ledger/compiler.md` 中 `T13` 标记已退役，删除 `arena_typing.ts` 全部 6 处 `TEMP(T13)`。
4. **修复 `D246`（根本解决）与 `E0324` 单点报告**：
   - `verify/borrow_cfg/types.ts` 让 `autoDeref` 穿透 `ARENA_READ`/`ARENA_MUT`、`elemType` 识别 `ARENA_SLICE`/`ARENA_MUT_SLICE`，消除 `p.children[0].inferred = 1` / `s[0].inferred = 1` 误报 `E0106`。
   - 明确全部 5 类只读 `arena` 写入路径统一由 `decl_check`（`verify/arena/arena_typing.ts`）唯一报告 `E0324`；`ownership_checker.ts` `placeWriteError` 修复 `D246` 后绝不与 `decl_check` 叠报 `E0324`（见 §3.5）。
5. **内建错误与故障码落地 + 手写变体清单根治（Q4、Q6）**：
   - `library/builtin/domains.jni` 增 `ArenaError.Borrowed`；`library/builtin/marker.jni` 增 `FaultCode.ArenaStaleAccess`（15 → 16）；`library/builtin/arena.jni` 同步 `get()`/`get_opt()`/`get_mut()`/`set()`；`next/08 §4` 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`）。运行 `diag-sync`、`attr-sync`、`builtin-sync`。
   - 根治手写副本：`backend/js/gen.ts:537-547` 改读 `BUILTIN_ERRORS_ACTIVE`；`sema/type_id.ts:588-590` 改用 `FAULT_CODE_VARIANTS.length`；`sema/builtin_sync.ts:634-650` 兜底表补 `ArenaStaleAccess`。
6. **规范与 1b 遗留收尾**：
   - 完整同步 `next/04`、`next/08`、`next/09`、`core/02`、`core/04`（§7.5）、`core/05`（L144 第 8 行取消 L0 局部免检）、`P-07`（§3.3/§3.4 加注）、`P-35` 与 `proposal/README.md`，每处改写注明“（P-35，2026-11-24 拍板，S2.3-1d 落地）”。
   - 按实测清理 1b 遗留清单（§2.5）：删除 `W0204/` 3 文件、更新 12 个 `@safe` 语料、清理 18 个（不含已删 `W0204-N1/P2`）`spec_corpus` 文件与 10 个手写 `compiler/src` 文件的残余“无品牌/不带品牌”文案、更新 `diagnostics`/`builtins` 单测、补齐五维与跨包同名/配对 `.jni` 手写语料。

### 0.2 不改什么

- **不动 `jrt` 运行期实现**：`BumpArena` 运行期块分配、活跃借用侧表（`active_reads` / `active_muts` / `active_slice_reads`）、`ArenaError.Borrowed` 运行期返回与 `ARENA_STALE_ACCESS` 故障抛出均归 `S2.3-2`。
- **不做跨函数/跨过程逃逸分析或运算穿透追踪**：R4 严格封闭在单函数局部 `val`/`var` `BumpArena` 与局部绑定/字面量字段传播，不追踪形参（含 `own` 形参）、宿主字段、`at()`/子切片运算、用户函数调用返回值与 `Vec.push` 容器元素。
- **不改无 `arena` 相关模块与不需改动的既有机制**：
  - `compiler/src/verify/effect_inferencer.ts`（实测全文件无 `arena` 逻辑）不改；
  - `compiler/src/verify/skip_audit.ts`（`:44, :47` `arena`/`BumpArena` 仍归 `S2.3` 门禁记账至 `S2.3-2`）不改；
  - 可空窄化代码（`verify/decl_check/synth.ts:747-755` `hasArenaPrefixInExpr`、`verify/decl_check/type_utils.ts:551` `placeKey`）已使 `n11` 与切片下标报 `E0345`，仅改规范文字，代码不改。
- **不动既有无关缺陷与历史只读探针文件**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h09_spin_not_hijacked.jn` 在基线 `ee3f6252` 触发 `TyCoverageError`（`@spin` 语句头无类型）：经核实该问题已在 `docs/ledger/compiler.md` 登记为 **`D241`**（关联 `D166`），本轮已在 `D241` 状态列补注 `ee3f6252` 复现记录，属不同根因，不属本单范围，不改。
  - `docs/tests/` 下历史探针文件属只读证据，不改（其预期诊断变化已在 §7 `impact-predict` 完整申报）。
  - `D126` 其余行（`gc`/`shared`/`raw`）、`D127`/`D232` 泛型实例化后复查均不属本单范围，不动。
- **零平行状态表与零模块级可变状态确认（E37）**：
  - R4 采用方案 (a)（纯函数模块复用 `ownership_checker.ts` 现有 `Binding.arenaDomainSrc`，见 §3.2），绝不建立第二套状态表，也不新增任何模块级可变容器或修改 `state_reset.ts`。

---

## 1. 台账扫描（坑 5）

对 `docs/ledger/compiler.md` 与 `docs/ledger/spec_gap_ledger.md` 全量关键词检索结果：

| 编号 | 所在台账 | 当前状态 | 与本单关系 | 处置方式 |
| :--- | :--- | :--- | :--- | :--- |
| **D246** | `docs/ledger/compiler.md` | 开放（`@safe` 下 `p.children[0].inferred = 1` / `s[0].inferred = 1` 误报 `E0106`） | **本单直接关闭** | 根本解决（`borrow_cfg/types.ts` + `ownership_checker.ts`），实施完成标“已修复（根本），待独立验收” |
| **T13** | `docs/ledger/compiler.md` | 临时措施在用（`S2.3-1a` 阶段 `E0329` 无 `@safe` 豁免口） | **本单直接退役** | `@safe` 放行 `E0329` 落地后退役 `T13`，删除 `arena_typing.ts` 6 处 `TEMP(T13)` 并更新台账 |
| **D241** | `docs/ledger/compiler.md` | 开放（`h09_spin_not_hijacked.jn` 报 `TyCoverageError`，关联 `D166`） | 不同根因（本轮扫描复现） | 已在 `D241` 补注基线 `ee3f6252` 复现记录，列入“不改什么” |
| **D195** | `docs/ledger/compiler.md` | 已关闭 | 历史 `@safe` 作用域参考 | 不动 |
| **D126 / D127 / D232** | `docs/ledger/compiler.md` | 开放（`gc`/`shared`/`raw` 矩阵与泛型实例化后复查） | 无关 | 不动 |
| **spec_gap_ledger.md** | 品牌相关条目 | 已于 `S2.3-1b` 随 P-35 归档/关闭 | 无新未决项 | 不动 |

---

## 2. 全链路触点清单

### 2.1 真值源与自动生成物

| 类别 | 文件 | 改动摘要 |
| :--- | :--- | :--- |
| **诊断真值源** | `docs/design/specs/next/08_diagnostics_registry.md` | `W0204_ARENA_ESCAPE` 移入 §3 退役表；更新 `E0322`、`E0329`、`E0345`（补第①类窄化禁令与同名遮蔽类型不符提示）、`E0216`（同步无品牌直访边界）、`W0306`（含 `*s`/`for x in s`）、`W0307`（删 `W0204`、增 `E0329`）；§4 恢复 `ARENA_STALE_ACCESS`（可恢复 / `vnext`）并更新 `RUNTIME_BORROW_VIOLATION` 文案（区分默认轨返回 `ArenaError.Borrowed` 与 `@safe` 直访故障）；全部注明 `（P-35，2026-11-24 拍板，S2.3-1d 落地）` |
| **属性真值源** | `docs/design/specs/next/09_attributes_registry.md` | §2 `@safe` 行删 `W0204`、增 `E0329` 放行与运行期 `ARENA_STALE_ACCESS` 说明、写明 Q10 函数级 `@safe` 不进入嵌套闭包体、清理残余“不带品牌”措辞；注明 `（P-35，2026-11-24 拍板，S2.3-1d 落地）` |
| **内建真值源** | `library/builtin/domains.jni` | `error ArenaError` 增 `Borrowed`（`Invalid`, `Borrowed` 共 2 项） |
| **内建真值源** | `library/builtin/marker.jni` | `enum FaultCode` 增 `ArenaStaleAccess`（15 → 16 项） |
| **内建真值源** | `library/builtin/arena.jni` | 按 Q8/Q11/Q12/Q14 更新 `get()`、`get_opt()`、`get_mut()`、`set()` 说明与借用/冲突口径 |
| **生成物（严禁手改）** | `compiler/src/diagnostics/registry.gen.ts`、`compiler/src/syntax/attributes.gen.ts`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_registry.md` | 由 `diag-sync`、`attr-sync`、`builtin-sync` 生成 |

### 2.2 规范卷与提案文档（逐项对齐交接单，每处注明“P-35，2026-11-24 拍板，S2.3-1d 落地”）

| 文件 | 精准条款与改动摘要 |
| :--- | :--- |
| `docs/design/specs/next/04_arena.md` | • **§3.1**：首块头部 `JnArenaHeader` 增非原子 `active_reads` 与 `active_slice_reads` 侧表说明<br>• **§4.1**：`@safe` 放行 6 类直访、Q10 闭包边界、Q13 同名遮蔽（含 `E0346`/`E0345` 与 `(*p).m(...)` 提示）、`ARENA_STALE_ACCESS` 恢复，删除 `S2.3-1d` 占位注记<br>• **§4.2**：两处默认轨冲突（第 6 类单次写检查点 L361 与“进入/退出保序”L362）由 `RUNTIME_BORROW_VIOLATION` 改为返回 `ArenaError.Borrowed`（仅 `@safe` 直访冲突报 `RUNTIME_BORROW_VIOLATION`）；第①类窄化禁令改码 `E0345`；补全四类只读借用入口（含 Q12/Q14 `val r = p.get()?`、`foo(p.get()?)`、`p.get()?.m(...)`）与附录 F E-m1 复制位置冲突界线（`p.f` 不查冲突 vs 整值复制/`get_opt()` 查冲突）<br>• **§4.3**：子原则移除残留 L0 免检/品牌措辞，收口为无品牌双轨<br>• **§4.4 / §4.5**（**Q3 取消 L0 局部静态免检，本单同批改写，不静默留存**）：删除“L0 同作用域推导免检直接访问”，改为纯后端检查消除优化前提与 R4 局部域逃逸溯源边界<br>• **§4.7**：退役 `W0204`，确立封闭 R4 `E0322` 局部溯源规则（不可 `@safe` 豁免）<br>• **§9.1（L666 `RUNTIME_BORROW_VIOLATION` 行）**：拆清默认轨返回 `ArenaError.Borrowed` 与 `@safe` 直访报 `RUNTIME_BORROW_VIOLATION` / `ARENA_STALE_ACCESS`<br>• **§9.2**：改写为两类后端检查消除前提（代际校验消除 + 借用登记项消除，纳入 `cx03` 别名写检查点约束） |
| `docs/design/specs/core/02_ownership_and_borrowing.md` | • **§2.3**：补接收者同名解析（Q13：胖指针内建闭集优先于 `T` 同名方法）与 `E0216` 显式解引用边界<br>• **§2.3.1 第 4 条与 §4.1**：受控借用入口补入 `val r = p.get()?`、`val g = p.get_mut()?` 以及 Q14 的 `foo(p.get()?)`、`p.get()?.m(...)` |
| `docs/design/specs/core/04_errors_and_effects.md` | • **§7.5**（非 §7.4）：同步 `FaultCode` 枚举清点增 `ArenaStaleAccess`（并与 `marker.jni` 16 项完全对齐） |
| `docs/design/specs/core/05_storage_classes.md` | • **L144 卡片第 8 行**（**Q3 取消 L0 局部静态免检，本单同批改写，不静默留存**）：删除“L0 同作用域推导免检直接访问”，改为“默认轨须显式 `get()`，直访须 `@safe` 放行并保留 L0 运行期校验；后端按 `next/04 §9.2` 两类前提做纯优化消除”；同步第 6/7 行 `active_reads` 与 `ArenaError.Borrowed` |
| `docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md`（P-07） | • **§3.3、§3.4**：加注“由 `P-35`（2026-11-24 拍板，`S2.3-1d` 落地）局部修订”并给出指向 |
| `docs/design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md`（P-35）与 `docs/design/specs/proposal/README.md` | • 实施完成时将 P-35 卷首状态行与 `proposal/README.md` 总表改为“第 1 步已落地，待独立验收”<br>• **按用户 Q1 裁定 A**：在 P-35 §5 N18 与附录 B Q13 加注记更正（实参个数不符报 `E0346`、类型不符报 `E0345`，两者均附 `(*p).m(...)` 提示）<br>• 落实交接事项：附录 F E-m1 复制位置冲突原则、E-m2 修正 §5 P10 笔误、R3 借用位置清单补 `foo(p.get()?)` / `p.get()?.m(...)` |

### 2.3 编译器核心模块（含明确的改/不改结论）

| 模块 | 文件 | 改 / 不改 | 改动或保持结论 |
| :--- | :--- | :---: | :--- |
| **`@safe` 单一入口** | `compiler/src/verify/safe_attr.ts` | **改** | `SAFE_SUPPRESSIBLE` 删 `W0204` 增 `E0329`；`collectFnSafeScope` 复用 `collectClosureBodySpans`（Q10）；`collectClosureBodySpans` 补递归 `captures`；支持 `emitUnused: false` 供 `sema/check.ts` 预过滤复用 |
| **覆盖不变式协同** | `compiler/src/sema/check.ts` | **改** | `:146` `assertTyCoverage` 门控先过同一 `applySafeSuppressions(..., { enableStmt: true, emitUnused: false })` 再判残余错误 |
| **Arena 直访发射与 `E0324` 单点** | `compiler/src/verify/arena/arena_typing.ts` | **改** | **全部 6 处 `TEMP(T13)` 发射点**（字段读 `:308`、字段写 `:335`、方法 `:396`、显式解引用 `:417`、下标 `:453`、`for` `:463`）删除 `TEMP(T13)` 与“无品牌”文案，改为正式规则文案（给出 `get()?` 与 `@safe("理由")` 两条路径）；补齐只读 `*p = v`、`(*p).mut_m()`、`mut` 实参、`mut` 捕获的唯一 `E0324` 发射点（见 §3.5） |
| **诊断提示表** | `compiler/src/verify/decl_check/codes.ts` | **改** | `:203` 同步更新 `FIX[E0329]`（去“无品牌”，给出 `get()?` 与 `@safe("理由")` 双路径）；清理 `:204` `FIX[E0331]`“不带品牌”文案 |
| **显式解引用兼容** | `compiler/src/verify/decl_check/compat.ts` | **改** | `:518` `reportArenaDirectDeref` 配合 `arena_typing.ts` 更新，清理残余“无品牌”注释 |
| **成员访问与字段存在性** | `compiler/src/verify/decl_check/member_access.ts` | **改** | 字段读先校验内层字段存在性（缺字段报 `E0339` 不报 `E0329`）；方法穿透补 `isTraitValueMethodAllowed` 与 `(*p).mut_m()` 只读 `E0324` 检查（注：本文件**无** `TEMP(T13)` 标记） |
| **调用签名与左值定型** | `compiler/src/verify/decl_check/call_sig.ts` | **改** | `sigOf`（`:201-206, :247`）非内建方法解包 `arena` 查 `T` 签名；`lvalueType`（`:858`）穿透 `arena` 字段与切片下标算出真实左值类型而非退回 `OPAQUE` |
| **表达式定型** | `compiler/src/verify/decl_check/synth.ts` | **改** | `:502` 删除字段读 `?? OPAQUE` 兜底（注：`:747-755` 可空窄化 `hasArenaPrefixInExpr` **不改**，已令 `n11` 报 `E0345`） |
| **语句与调用检查** | `compiler/src/verify/decl_check/check.ts` | **改** | `AssignStmt`（`:1821-1837`）对 `deref`/`field`/`index` 不因 `E0329` `break`，持续校验字段存在性/下标 `isize`/右值相容，末级只读由 `arena_typing.ts` 报唯一 `E0324`；`CallExpr`（`:1118-1121`）对 `arena` 内建方法实参个数不符（`E0346`）与类型不符（`E0345`）在 `T` 有同名方法时附加 `(*p).m(...)` 提示；`CallArg(mut)` 与 `ClosureCapture(mut)` 接入 `arena_typing.ts` 校验只读 `E0324` 与可写 `E0329`；`ForStmt` 对 `arena(mut) []T` 发 `W0306` |
| **CFG 类型工具（D246）** | `compiler/src/verify/borrow_cfg/types.ts` | **改** | `autoDeref` 穿透 `ARENA_READ`/`ARENA_MUT`；`elemType` 支持 `ARENA_SLICE`/`ARENA_MUT_SLICE`；清残余“无品牌”注释 |
| **R4 局部溯源纯函数模块** | `compiler/src/verify/arena/arena_provenance.ts`（新建） | **改** | 选方案 (a)（§3.2）：纯函数模块，复用 `ownership_checker.ts` 现有 `Binding.arenaDomainSrc`，实现 R4 封闭规则与整函数 `own a` 移出豁免检查 |
| **所有权与借用检查** | `compiler/src/verify/ownership_checker.ts` | **改** | 删除全部 `W0204` 发射；调用 `arena_provenance.ts` 发射 `E0322`（保持现有 `E0202` 范围完整不回退）；修复 `originOf` / `arenaDomainLockOfExpr` 的 `case "deref"`（`*s` 产 `ARENA_TOK_PREFIX`/`ARENA_MSLICE_PREFIX` 报 `E0328`/`E0202`，`arena(mut) []T` 发 `W0306`）；单对象 `get()?` 借用位置登记 `arenaDomainLock`；`placeWriteError`（`:3223`）修 `D246` 后仅避免误报 `E0106`，绝不重复报 `E0324` |
| **效果推导** | `compiler/src/verify/effect_inferencer.ts` | **不改** | 实测全文件无 `arena` 相关逻辑 |
| **门禁跳过审计** | `compiler/src/verify/skip_audit.ts` | **不改** | `:44, :47` `GATED_CTOR_OWNER.arena = "S2.3"`、`gatedOwnerOfHost("BumpArena") = "S2.3"`，Arena 仍处 `vnext` 门禁直至 `S2.3-2` 运行期落地 |
| **可空窄化** | `compiler/src/verify/decl_check/synth.ts:747-755`、`type_utils.ts:551` | **不改** | `hasArenaPrefixInExpr` 已使 `n11` 报 `E0345`，`placeKey` 不含 `IndexExpr` 天然禁止切片下标窄化；本单只改规范文字（`next/04 §4.2` 第①类改码 `E0345`），代码不改 |

### 2.4 手写变体清单根治触点

| 文件与位置 | 现状隐患 | 根本修法 |
| :--- | :--- | :--- |
| `compiler/src/backend/js/gen.ts:537-547` | 手写硬编码 `BoundsError` / `HandleError` / `ArenaError: ["Invalid"]` / `CastError` / `StrError` 变体数组 | 改为从 `../sema/builtins.ts` 导入 `BUILTIN_ERRORS_ACTIVE`，循环按真值源动态生成错误变体表 |
| `compiler/src/sema/type_id.ts:588-590` | 手写 `evalEnumLayout(14, Array.from({ length: 14 }, ...))`（已落后于 `marker.jni` 的 15 项，本单后将变 16 项） | 改为从 `./builtins.ts` 导入 `FAULT_CODE_VARIANTS`，以 `FAULT_CODE_VARIANTS.length` 动态计算 |
| `compiler/src/sema/builtin_sync.ts:634-650` | 兜底常量 `FAULT_CODE_NAME_MAP` 手写 15 项（正常路径从 `marker.jni` AST 动态派生 `:1354`） | 补齐 `ArenaStaleAccess: "ARENA_STALE_ACCESS"`，确保兜底路径一致 |

### 2.5 1b 遗留收尾逐文件清单（100% 按 `git grep` 实测重列，逐条可勾）

#### (a) `spec_corpus` 中实测含“无品牌 / 不带品牌”的精确 20 个文件
- [x] `compiler/tests/spec_corpus/E0109/E0109-N7.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0216/E0216-N40.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0216/E0216-N41.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0216/E0216-N42.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0216/E0216-N43.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0216/E0216-N44.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0221/E0221-N3.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0322/E0322-N1.jn`（清“无品牌”注释并由 `known` 转 `run`）
- [x] `compiler/tests/spec_corpus/E0327/E0327-N1.jn`（清“无品牌”注释并同步去掉为消 `W0204` 写的 `@safe`）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N2.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N3.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N4.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N5.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N6.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0329/E0329-N7.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/E0331/E0331-N2.jn`（清“不带品牌”注释）
- [x] `compiler/tests/spec_corpus/E0331/E0331-P2.jn`（清“不带品牌”注释）
- [x] `compiler/tests/spec_corpus/E0339/E0339-N170.jn`（清“无品牌”注释）
- [x] `compiler/tests/spec_corpus/W0204/W0204-N1.jn`（随 `W0204/` 目录整体删除）
- [x] `compiler/tests/spec_corpus/W0204/W0204-P2.jn`（随 `W0204/` 目录整体删除；同目录 `W0204-N2.jn` 一并删除，共删 3 文件）

#### (b) `spec_corpus` 中另外含“品牌”字样文件的逐个判定
- `compiler/tests/spec_corpus/E0105/E0105-N17.jn`（`BumpArena<'a>` 品牌语法已移除报 `E0105`）→ **退役/迁移提示记录，保留不改**。
- `compiler/tests/spec_corpus/E0105/E0105-N18.jn`（`arena('a) T` 品牌引用语法已移除报 `E0105`）→ **退役/迁移提示记录，保留不改**。
- `compiler/tests/spec_corpus/E0105/E0105-N19.jn`（`arena(mut, 'a) []T` 品牌可写切片语法已移除报 `E0105`）→ **退役/迁移提示记录，保留不改**。
- `compiler/tests/spec_corpus/E0105/E0105-N20.jn`（`'1x` 非标识符未闭合字符字面量不误走品牌迁移提示对照）→ **退役/迁移提示对照记录，保留不改**。
- `compiler/tests/spec_corpus/E0105/E0105-N21/`（更正第 0 步误记：实为目录语料，含 `case.jn`、`case.jni`、`Tapestry.toml`，测 `.jni` 蓝图品牌写法报 `E0105_JNI_PARSE_ERROR`）→ **退役/迁移提示记录，保留不改**。
- `compiler/tests/spec_corpus/E0339/E0339-N172.jn`（`ArenaError.BrandMismatch` 已从 `domains.jni` 移除，访问报 `E0339`）→ **退役记录，保留不改**。

#### (c) `compiler/src/` 实测含“无品牌 / 不带品牌 / W0204”的精确 11 个文件
- [x] `compiler/src/verify/arena/arena_ownership.ts`
- [x] `compiler/src/verify/arena/arena_typing.ts`
- [x] `compiler/src/verify/borrow_cfg/types.ts`
- [x] `compiler/src/verify/decl_check/call_sig.ts`
- [x] `compiler/src/verify/decl_check/codes.ts`
- [x] `compiler/src/verify/decl_check/compat.ts`
- [x] `compiler/src/verify/decl_check/context.ts`
- [x] `compiler/src/verify/decl_check/patterns.ts`
- [x] `compiler/src/verify/ownership_checker.ts`
- [x] `compiler/src/verify/safe_attr.ts`
- [x] `compiler/src/diagnostics/registry.gen.ts`（由 `diag-sync` 自动重生成，严禁手改）
- *核实说明*：经 `git grep` 实测，`compiler/src/sema/builtins_ast.gen.ts` **未命中**“无品牌 / 不带品牌 / W0204 / 品牌”任何字样（已移除误记）。

#### (d) 因 `W0204` 退役需同步更新的语料与单测
- [x] `compiler/tests/diagnostics/run_tests.ts`（`:47` 统计文案与 `W0204` 记录、`:86` `used.size` 注释、退役码 14→15、别名 27→28、`PANIC_LEVELS.ARENA_STALE_ACCESS === "可恢复"`）
- [x] `compiler/tests/builtins/run_tests.ts`（`:797-813` T16 补 `FaultCode.ArenaStaleAccess -> 15`；新增 T30 锁定 `FaultCode` 布局变体数 == `FAULT_CODE_VARIANTS.length` 与 `gen.ts` `ArenaError` 变体集合 == `BUILTIN_ERRORS_ACTIVE`）
- [x] 12 个原先用 `@safe` 消 `W0204` 的 `spec_corpus` 文件（不更新将因 `W0204` 退役触发 `W0307`）：`E0322/E0322-P1.jn`、`E0327/E0327-N1.jn`（已列于 (a)）、`E0327/E0327-P1.jn`、`E0328/E0328-P1.jn`、`E0515/E0515-N48.jn`、`E0515/E0515-N49.jn`、`E0515/E0515-N50.jn`、`E0515/E0515-P32.jn`、`E0515/E0515-P33.jn`、`E0515/E0515-P34.jn`、`W0307/W0307-N2.jn`、`W0307/W0307-P1.jn`

---

## 3. 核心架构落点（坑 1）

### 3.1 `@safe` 单一入口、`assertTyCoverage` 预过滤与 `E0112` 一致性

- **单一入口**：`compiler/src/verify/safe_attr.ts` 的 `applySafeSuppressions` 是全编译器唯一负责 `@safe` 覆盖区收集、放行 `E0329` / 消警 `W0201`、`W0306` 与发射 `W0307` 的入口。`decl_check` 与 `ownership_checker` 始终按统一规则发射 `E0329`，绝不私查 `@safe`。
- **Q10 嵌套闭包体边界**：`collectFnSafeScope` 与 `collectStmtSafeScopes` 共用 `collectClosureBodySpans` 排除嵌套 `ClosureExpr.body`（并递归 `ClosureExpr.captures`）。因此函数级 `@safe` 不再覆盖闭包体内的 `E0329`、`W0201`、`W0306`。已核对 `W0201-P2.jn`、`W0201-P4.jn` 与 `docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q04_exits.jn`：`W0201` 报在捕获位置（`body.span` 外），不受影响；**实施阶段仍须全量实测所有带 `@safe` 的 `spec_corpus` 语料与 `docs/tests` 探针**，若发现任何额外变化，立即补入 `impact-predict`。
- **`assertTyCoverage` 预过滤与 `E0112` 的一致性论证**：
  - `sema/check.ts:146` 改为以 `applySafeSuppressions(core, [...resolved.diagnostics, ...declDiags], { enableStmt: true, emitUnused: false })` 过滤后的残余错误决定是否运行 `assertTyCoverage`。
  - 前端解析期产生的 `E0112`（`frontend/rd_parser.ts:537,1304-1340` 空串 `@safe("")`、`.jni` 写 `@safe`、非法属性名/位置，及 `syntax/core_stmt/index.ts:48` 非 6 类语句写 `@safe`）存于 `check_file.ts` 的 `seg.diagnostics`，确实不在 `resolved.diagnostics` 与 `declDiags` 内；`decl_rules.ts` 产生的 `@operator` `E0112` 在 `declDiags` 内。
  - **为什么不会不一致或崩溃**：
    1. `safe_attr.ts` 收集 `@safe` 作用域的准入条件（非 `.jni`、参数为非空解码字符串字面量、函数体或 6 类白名单语句）与 `rd_parser.ts`/`core_stmt/index.ts` 的 `E0112` 合法性条件**完全同构**——任何触发 `E0112` 的非法 `@safe` 都不会在 `safe_attr.ts` 中形成合法覆盖区，故预过滤与终态 `applySafeSuppressions` 对 `E0329` 的放行集合 **100% 一致**（如 `n03` 的 `@safe("")` 在两处均不放行 `E0329`）。
    2. 若同一文件里仅有无关的解析期属性 `E0112`（例如别的声明上写了未知 `@foo`），`resolved.diagnostics` 与 `declDiags` 经预过滤无残余错误时会多跑一次 `assertTyCoverage`；但解析期属性 `E0112` 本身不会导致表达式定型跳过或留空 `ty`，因此不会造成误触发内部 `TyCoverageError` 崩溃，反而能保证被合法 `@safe` 放行的直访表达式全部经过 `assertTyCoverage` 守门。

### 3.2 R4 状态归属与严格封闭定义（消除平行状态表风险）

- **状态归属二选一结论：明确选 (a)**
  - `compiler/src/verify/arena/arena_provenance.ts` 作为纯函数辅助模块，**直接复用 `ownership_checker.ts` 现有的 `Binding.arenaDomainSrc` / `arenaDomainOfExpr`**（扩展对局部 `struct`/元组/数组字面量字段的溯源传播，并在域来源记录上附带“是否为当前函数局部 `val`/`var` 绑定且仅经 R4 允许路径传播”的布尔标志），不在新模块里建立第二套 `Map` / 栈帧状态表。
- **R4 封闭定义（严格对齐 P-35 R4，不擅自扩张）**：
  - **来源（封闭）**：**仅限当前函数局部 `val` / `var` 绑定的 `BumpArena`**（非形参；**`own` 形参与宿主结构体字段 `h.a` 均不纳入 R4 来源**）。
  - **传播（封闭）**：直接产物（`new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice*`、`a.empty_slice()`）**仅**经以下两类局部操作传播：
    1. 局部绑定复制 / 重赋值（`val q = p`、`var r = ...; r = p`）；
    2. 局部 `struct` / 元组 / 数组字面量字段（`H { p: r }`、`(r, 1)`、`[r]`）。
    - **明确不经以下操作传播**：`s.at(i)`、子切片 `s[i..j]`、用户函数调用返回值、`Vec.push` / `Map.set` 容器元素（若后续需扩展，须先登记并提请用户裁定）。
  - **现行 `E0202` 范围绝不回退**：`next/04 §4.2` 现行 `E0202` 仍保持完整覆盖——含形参宿主 `o.h.a`、整体覆写 `o.h = ...`、`own h` 移出、`at()`/`s[i..j]` 派生视图存活期销毁域等（`r03_host_kill_variants`、`h15_e0202_variants`、`h18_e0202_host_kill` 全部保持原有行为，不因 R4 封闭口径收窄而回退）。
- **移出豁免规则（整函数“必然析构”判定，确保不误报）**：
  - 判定条件为“该局部 `BumpArena` `a` 在当前函数出口是否必然析构”，**而非**仅看 sink 语句之前是否已装入同一复合值。
  - 在检查当前函数体的逃逸点前，先扫描该函数体中对各局部 `val`/`var` `BumpArena` 绑定 `a` 是否存在**任意 `own` 移出**——包括出现在外存语句之后的 `return Doc { arena: own a, ... }`、`take_arena(own a)`、`out.arena = own a` 等；只要 `a` 在函数内存在任意 `own` 移出，即对 `a` 整体豁免 `E0322`；只有当 `a` 全程从未被 `own` 移出（因此在函数出口必然析构）时，才对其逃逸产物报 `E0322`（不可被 `@safe` 豁免）。
  - 实施期必补正例：先 `out.push(r)` 外存、后 `return Doc { arena: own a, root: r }`，期望**零诊断**。

### 3.3 单对象 `get()?` 借用位置判定（Q12 / Q14）与 `E0202` / `E0328` 消费

- 在 `ownership_checker.ts` 中区分单对象 `arena T` / `arena(mut) T` 调用 `.get()?`（含 `PropagateExpr`）的上下文位置：
  - **借用位置**：① 直接局部绑定 `val r = p.get()?` / `val r: T = p.get()?`（`r` 存活期内登记 `arenaDomainLock`，期间 `drop(own a)` / 覆写 `a` 报 `E0202`）；② 只读实参 `foo(p.get()?)`；③ 方法接收者 `p.get()?.m(...)`（若方法返回视图 `str`/`[]U`，该视图携带 `ARENA_TOK_PREFIX`，逃出函数报 `E0328`）。
  - **复制位置**：`return p.get()?`、`val v: T = *p`、`return *p`、复合字面量初值 `S { f: p.get()? }` / `(p.get()?, ...)` / `[p.get()?]`——按位复制 `TrivialCopy` 值，不登记长寿 `arenaDomainLock`。
- 显式解引用 `*s`（`s: arena str` / `arena []T` / `arena(mut) []T`）在 `originOf` 与 `arenaDomainLockOfExpr` 的 `case "deref"` 中与 `s.get()?` 完全同构：产出 `ARENA_TOK_PREFIX`（`arena(mut) []T` 另记 `ARENA_MSLICE_PREFIX`）并持域锁，修复 `n07_safe_view_escape` 误报 `E0207` 的缺陷，精准报 `E0328`；`*s` / `for x in s` 作用于 `arena(mut) []T` 时发射 `W0306`。

### 3.4 Q13 同名遮蔽（用户 Q1 裁定 A）

- `call_sig.ts` 解析 `p.m(...)` 时优先查 `arenaBuiltinMethodSig`（内建闭集）；仅当 `m` 不在内建闭集时解包 `arena` 查 `T` 签名并由 `member_access.ts` 报 `E0329`。
- 按用户 Q1 裁定 A（以 `next/08` 为准）：当 `p.m(...)` 命中内建闭集且实参个数不符时（如 `p.get(1)`），`check.ts:1118` 报 **`E0346`**；当实参类型不符时（如 `p.eq(123)` / `p.set(1)`），`checkArgs` 报 **`E0345`**；只要内层类型 `T` 存在同名方法，两者均在诊断消息末尾附加提示 `"；当前解析为 arena 内建方法，若需调用目标类型同名方法请写 (*p).m(...)"`。

### 3.5 `D246` 根本修复与 `E0324` 单一报告点表（杜绝叠报）

- **`D246` 根因与修法**：`borrow_cfg/types.ts` 中 `autoDeref` 补剥 `ARENA_READ`/`ARENA_MUT`、`elemType` 补支持 `ARENA_SLICE`/`ARENA_MUT_SLICE`，使 `ownership_checker.ts:3262` `placeWriteError` 遍历 `p.children[0].inferred = 1` / `s[0].inferred = 1` 时每段均有精确类型，不再落入 `:3251` 误报 `E0106`。
- **`E0324` 唯一发射点分配表**（全部归口 `decl_check` / `verify/arena/arena_typing.ts`，`ownership_checker.ts` **0 处发射 `E0324`**）：

| 只读 `arena` 写入场景 | 唯一报告点（`E0324`） | `ownership_checker.ts`（`placeWriteError`）职责 |
| :--- | :--- | :--- |
| 字段写：`p.f = v`、`h.ro.f = v` | `decl_check` → `arena_typing.ts` `checkArenaDirectFieldWrite` | 对经 `arena` 胖指针的路径（无论读/写）不误报 `E0106`，且**不报 `E0324`** |
| 切片元素写：`s[i] = v`、`s[i].f = v` | `decl_check` → `arena_typing.ts` `checkArenaDirectIndex` | 同上：修 `D246` 不误报 `E0106`，**不报 `E0324`** |
| 显式解引用写：`*p = v` | `decl_check` → `arena_typing.ts` `checkArenaDirectDerefWrite`（`check.ts` `AssignStmt` `deref` 支路调用） | 同上：不误报 `E0106`，**不报 `E0324`** |
| 可写方法：`p.mut_m()`、`(*p).mut_m()`、`p.get_mut()`、`p.set()` | `decl_check` → `arena_typing.ts` `checkArenaMethodCall`（`member_access.ts` 对 `(*p).mut_m()` 复用同一检查） | 同上：不误报 `E0106`，**不报 `E0324`** |
| `mut` 实参与 `mut` 捕获：`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`fn[mut p.f]`、`fn[mut s[i]]` | `decl_check` → `arena_typing.ts` `checkArenaMutPlaceUse`（`check.ts` 对 `CallArg(mut)` 与 `ClosureCapture(mut)` 调用） | 同上：不误报 `E0106`，**不报 `E0324`** |

- **防叠报锁定**：实施期在语料中新增专门反例（`E0324-N2.jn`），在 `@safe` 下覆盖上述全部 5 类只读写入并断言每处仅报 **1 条 `E0324`**、**0 条 `E0106`**、**0 条叠报**。

---

## 4. 单对象 `get()?` 改为借用的全仓影响面

全仓扫描所有代码与文档目录（`compiler/tests/spec_corpus/`、`docs/tests/`、`library/`、`benchmarks/`、`docs/design/specs/`）：

| 区域 | 实测扫描结果 | 影响评估 |
| :--- | :--- | :--- |
| **`library/`** | 仅含 `library/archive/v2.0_std/`（历史归档，不参与现行编译）与 `library/builtin/{arena,domains}.jni`（内建蓝图声明），无现行 `.jn` 用法 | 零影响 |
| **`benchmarks/`** | 仅含历史 v2.0 语法基准 `B15_arena_ast_builder`、`B23_arena_json_tokenizer`（旧 `Arena.new` / `*in(arena)` 语法，无现行 `BumpArena` / `arena T` `.get()`） | 零影响 |
| **`docs/design/specs/`（`next/04` 与 `next/10` 以外各卷）** | 全量检索零 `arena` 单对象 `.get()` 示例（其他卷 `.get()` 均为 `handle` / `Map`） | 零影响 |
| **`docs/design/specs/next/04_arena.md`** | `:328` `val n = node.get()?`、`:476` `doc.root.get()?.title()`、`:603` `val node = p.get()?` | 均符合 Q12/Q14 借用位置语义，零冲突 |
| **`compiler/tests/spec_corpus/`** | 唯一单对象 `get()?` 为 `E0329/E0329-P2.jn:11`（`p` 为形参，未 `drop` 域）；其余 `E0202-N72..N77`、`E0328-N1..N2`、`W0306-N2` 均为 `arena str`/`arena []T` 视图 `.get()?` | 零变化 |
| **`docs/tests/`** | `r02_pattern_positive.jn:11`、`cx02_get_borrow_default_track.jn:7`、`run_probes.mjs` `p01`（`p`/`n` 均为形参，静态无局部域可溯） | 零变化（`cx02` 运行期冲突留 `S2.3-2` 返回 `ArenaError.Borrowed`） |

- **预期新增拒绝类别（对照 P-35 R4 第 ④ 条与 Q12）**：
  - 形态：`局部 BumpArena a 产物 p` + `val r = p.get()?`（借用绑定持域锁 `KR`）+ `r` 存活期间执行 `drop(own a)` 或覆写 `a` → **新增静态拒绝 `E0202`**。
  - **口径判定**：完全符合 P-35 R4 第 ④ 条（保留局部域产物溯源与 `E0202`）与 Q12（`val r = p.get()?` 为原地借用绑定）。经全仓检索，**现存语料与示例中不存在此种写法**，故全仓**零意外新增拒绝**；实施期将主动新增对应反例语料（`E0202-N92.jn`）锁定该防线。

---

## 5. 失败关闭（FC）防线清单（按 AST 消费点系统清点）

| 编号 | AST 消费点 | 暴露风险（若不加固） | 失败关闭防线 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `FieldExpr` / `OptChainExpr`（字段读 `p.f`、`p.missing`） | `member_access.ts:321` 先报 `E0329` 直接返回、`synth.ts:502` 兜底 `?? OPAQUE`，`@safe` 消掉 `E0329` 后 `p.nonexistent` 会静默通过 | 先查内层字段存在性（缺字段直接报 `E0339` 且不报 `E0329`）；`synth.ts:502` 删 `?? OPAQUE`；`assertTyCoverage` 对 `@safe` 函数生效 |
| **FC-2** | `AssignStmt` — `field` / `index` / `deref` 路径写（`p.f = v`、`*p = v`、`p.ro_children[0].f = v`、`p.children["bad"].f = v`、`p.f = "wrong"`） | `call_sig.ts:858` `lvalueType` 退回 `OPAQUE` 且 `check.ts:1831,1835` 报 `E0329` 后 `break`，跳过字段存在性、下标类型、只读检查与右值类型相容；`deref` 分支未查只读 `E0324` | `lvalueType` 完整穿透 `arena` 字段与切片下标；`AssignStmt` 路径循环不因 `E0329` `break`，继续检查每步字段/下标 `isize` 与右值类型相容；末级只读由 `arena_typing.ts` 报唯一 `E0324`（中间读段仅报 `E0329`） |
| **FC-3** | `CallExpr` — 方法穿透与同名遮蔽（`p.m()`、`(*p).m()`、`p.mut_m()`、`p.get(1)`、`p.eq(123)`） | `call_sig.ts:205` 非内建方法返回 `null` 跳过参数检查；`(*p).mut_m()` 绕过只读检查；内建闭集同名遮蔽缺少改写指引 | `call_sig.ts` 非内建方法解包 `arena` 查真实 `T` 签名；`member_access.ts` 复核 `isTraitValueMethodAllowed`；只读调 `mut self` 由 `arena_typing.ts` 报唯一 `E0324`；内建闭集优先，个数不符报 `E0346`、类型不符报 `E0345`，目标有同名方法均附 `(*p).m(...)` 提示 |
| **FC-4** | `UnaryExpr(*)` 显式解引用读与隐式脱壳（`*p`、`*s`、`take(p.text)`） | `n07`（`return *p.text`）因 `originOf` `case "deref"` 缺 `ARENA_TOK_PREFIX` 误报 `E0207`；`*s` 对 `arena(mut) []T` 未发 `W0306` | `originOf` 与 `arenaDomainLockOfExpr` 的 `case "deref"` 对 `ARENA_STR`/`ARENA_SLICE`/`ARENA_MUT_SLICE` 与 `s.get()?` 同构（逃逸报 `E0328`、域失效报 `E0202`）；`arena(mut) []T` 经 `*s` 借只读切片报 `W0306`；隐式脱壳仍报 `E0216`（`@safe` 不可豁免） |
| **FC-5** | `IndexExpr` 与 `ForStmt`（`s[i]`、`s[i] = v`、`s[i].f = v`、`for x in s`） | `s[0].f = 1` 原触发 `D246` 误报 `E0106`；只读切片写需单报 `E0324`；`for x in mut_slice` 需报 `W0306` | `borrow_cfg/types.ts` 支持 `arena` 切片元素类型；`IndexExpr` 强制 `isize` 下标；只读切片写由 `arena_typing.ts` 报唯一 `E0324`、`placeWriteError` 不叠报；`for x in s`（`arena(mut) []T`）报 `W0306` 且循环变量派生视图逃逸报 `E0328` |
| **FC-6** | `mut` 实参与闭包 `mut` 捕获（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`fn[mut p.f]`） | `ownership_checker.ts:3223` 将任意 `isArenaPtrType` 视作可写，导致 `@safe` 下只读 `arena` 可被 `mut` 借出或捕获 | `decl_check` (`arena_typing.ts` `checkArenaMutPlaceUse`) 严格区分 `ARENA_MUT`/`ARENA_MUT_SLICE` 与只读形态，只读路径报唯一 `E0324`（`@safe` 不可豁免），可写路径报 `E0329`（`@safe` 可放行） |
| **FC-7** | 模式解构（`match` / `if is` / `guard is` / `val` 解构） | 绕过 `E0329` 直接把 `arena Node` 解构为 `Node { kind: k }` | `decl_check/patterns.ts` 保持对 `arena` 指针直接解构拒绝（匹配 `null` 外层壳与先 `get()?` 再解构合法） |
| **FC-8** | 控制流可空窄化（`if p.opt != null { return p.opt }`、`if s[i].opt != null`） | `@safe` 下若允许经 `arena` 字段或切片下标窄化，将引发别名写篡改（T12b） | 维持 `synth.ts:750` `hasArenaPrefixInExpr` 与 `type_utils.ts:551` `placeKey` 现有实现（代码不改），确保一律报 `E0345`（`@safe` 不可豁免） |
| **FC-9** | `@safe` 边界与不可豁免错误（`E0322`、`E0328`、`E0202`、`E0216`、`E0324`、`E0345`） | 函数级 `@safe` 穿透嵌套闭包体；`.jni` 标 `@safe`；空 `@safe("")`；无作用 `@safe` 漏报 `W0307` | `SAFE_SUPPRESSIBLE` 严格闭合为 `{ W0201, W0306, E0329 }`；函数级与语句级 `@safe` 均排除嵌套 `ClosureExpr.body`（Q10）；`.jni` 与空理由均报 `E0112`；未放行 `E0329` 且未消 `W0201`/`W0306` 一律报 `W0307` |
| **FC-10** | 内建错误与故障码单源同步（`ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess`） | `gen.ts` 与 `type_id.ts` 手写副本继续漂移 | `gen.ts` 改读 `BUILTIN_ERRORS_ACTIVE`，`type_id.ts` 改读 `FAULT_CODE_VARIANTS.length`，并用 `builtins/run_tests.ts` 单测强锁定 |
| **FC-11** | **1d 至 `S2.3-2` 运行期边界** | `S2.3-1d` 放行了 `@safe` 直访静态检查，但 `jrt` 尚未实现 `BumpArena` 运行期对象与校验 | `S2.3-1d` 至 `S2.3-2` 之间，依赖 `BumpArena` 的程序在 `jrt run` 中继续因未定义名字 `BumpArena` 拒绝执行（失败关闭）；**实施期须用 `jrt` 实测一条 `@safe` 直访正例确认拒绝执行，并将实测输出完整写入任务日志** |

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
| `n01` / `n03` / `n04` / `n08` / `n09` / `n12` | `E0329` / `E0112,E0329` / `W0307` / `E0105` / `E0105` / `E0329` | 保持（`n12` `jrt` 仍不可执行） | 维持拒绝 |
| `n02_safe_stmt_closure_escape` | `E0329,W0307` | `E0329,W0307` | 闭包不继承 `@safe` |
| `n05_local_arena_escape` | **零诊断（红，漏报！）** | `E0322,W0307` | R4 局部溯源补齐（`@safe` 不可豁免 `E0322` 故另报 `W0307`） |
| `n06_safe_readonly_write` | `E0324,W0307` | `E0324,W0307` | 只读写入拒绝 |
| `n07_safe_view_escape` | `E0207,E0329,W0307`（**红，码错**） | `E0328` | `*p.text` 改为 `E0328` 且 `@safe` 放行 `E0329` |
| `n10_safe_implicit_deref` | `E0216,E0329,W0307` | `E0216` | `@safe` 放行 `p.text` 字段读的 `E0329`，但 `E0216` 不可豁免 |
| `n11_safe_narrowing_forbidden` | `E0329,E0345,W0307` | `E0345` | `@safe` 放行 `E0329`，但窄化仍报 `E0345` |
| `review/cx01_ro_method_kill` | `W0204,E0329` | `E0329` | `make_doc` 失去 `W0204`；`g` 已标 `@safe`，`g` 中 `p.peek(...)` 的 `E0329` 被放行；`Leaf.peek`（无 `@safe`）中 `(*self.text).len()` 的 `E0329` 保留 |
| `review/v01` / `v05` / `v06` | `E0329,W0307`（**红**） | 零诊断 | `@safe` 放行字段写与只读方法 |
| `review/v02` / `v03` / `v03b` / `v03c` | `E0106,E0329,W0307`（**红**） | 零诊断 | `D246` 根本修复 + `@safe` 放行 |
| `review/cx02` / `cx03` / `v04` / `v07..v11` | `0` / `0` / `0` / `E0105,E0515,E0105,E0202,E0105` | 保持不变 | 零回归 |

### 6.2 实施期先红探针五维规划（SOP §3，明确跨包同名与配对 `.jni` 手写语料名）

实施期写实现代码前先建红用例，覆盖以下 5 个维度及对抗/回归锁定：
1. **类型别名与泛型展开**：`E0329/E0329-P3.jn`、`E0329/E0329-N8.jn`、`E0322/E0322-N2.jn`（`type RN = arena Node`、`type RM = arena(mut) Node`、`type RS = arena(mut) []Node` 在 `@safe` 下读/写、方法穿透、同名遮蔽、`E0322`、`D246` 同构）。
2. **括号包裹与链式路径**：`E0329/E0329-P4.jn`、`E0324/E0324-N2.jn`（`(p).kind`、`(*p).kind`、`((p.children)[0]).inferred = 1`、`h.m.kind = 1`、`h.ro.kind = 1`，并锁定 5 类只读写入单报 `E0324` 不叠报 `E0106`）。
3. **跨包同名双模块（手写语料目录）**：
   - `compiler/tests/spec_corpus/E0329/E0329-P7/`（含 `Tapestry.toml`、`main.jn` 及两个不同包下的同名模块 `lib_a/node.jn`、`lib_b/node.jn`，各自导出同名 `struct Node` 与同名方法 `fn get(self, k: i64)` / `fn score(self) -> i64`，覆盖跨包同名类型在 `@safe` 下的字段读/写、方法穿透与 `(*p).get(1)` 消歧）。
   - `compiler/tests/spec_corpus/E0322/E0322-P3/`（跨包导入 `Doc` 类型，先 `out.push(r)` 外存、后打包 `own a` 返回 `Doc`，验证跨包移出豁免零诊断）。
4. **配对 `.jni` 蓝图边界（手写语料目录）**：
   - `compiler/tests/spec_corpus/E0329/E0329-P8/`（配对 `case.jni` + `case.jn`：`.jni` 仅声明无 `@safe` 的 `pub fn walk(p: arena Node) -> i64`，`.jn` 实现体加 `@safe("...")` 直访 `p.kind` 与 `p.children[0].inferred = 1`，验证配对一致性通过且零诊断）。
   - `compiler/tests/spec_corpus/E0112/E0112-N12/`（配对 `case.jni` + `case.jn`：`.jni` 蓝图上写 `@safe("...")` 报 `E0112`）。
5. **`@safe` 闭包边界（Q10）、R4 封闭性与失败关闭对抗（FC-1～FC-10）**：
   - `E0329/E0329-N9.jn`（Q10 函数级 `@safe` 内嵌套闭包体直访报 `E0329`；捕获初始化器内嵌套闭包同报 `E0329`；闭包体自写语句级 `@safe` 正例放 `E0329-P5.jn`；同时实施期实测全仓所有带 `@safe` 语料与 `docs/tests` 探针确认 Q10 无意外影响）；
   - `E0322/E0322-N1.jn`（`known` 转 `run`）+ `E0322-N3.jn`～`N5.jn`（局部 `val`/`var` `BumpArena` 产物经 `return`、`mut` 形参、逃逸闭包、`struct`/元组/数组字面量逃逸，`@safe` 不可豁免）+ `E0322/E0322-P2.jn`（先 `out.push(r)` 外存、后 `return Doc { arena: own a, root: r }` 移出豁免正例，及形参 `BumpArena` / `own a` 形参不误报 `E0322` 对照）；
   - `E0346/E0346-N*.jn`（Q13 `p.get(1)` 报 `E0346` 附 `(*p).get(...)` 提示）与 `E0345/E0345-N*.jn`（Q13 `p.eq(123)`/`p.set(1)` 报 `E0345` 附 `(*p).m(...)` 提示，及 `n11` `@safe` 下可空窄化报 `E0345`）；
   - `E0328/E0328-N3.jn`（`n07` `@safe` 下 `return *p.text` 报 `E0328`）、`E0202/E0202-N92.jn`（单对象 `val r = p.get()?` 存活期 `drop(own a)` 报 `E0202`）、`W0306/W0306-N3.jn`（`@safe` 下 `*mut_slice` 与 `for x in mut_slice` 报 `W0306`）、`E0339/E0339-N*.jn`（`@safe` 下 `p.missing` 报 `E0339` 不报 `E0329`）。

---

## 7. 影响面预测

> 说明：`impact_scan` 仅对比两棵树中**内容（sha256）相同**的 `.jn`/`.jni` 文件。本单会修改/删除的 `spec_corpus` 文件将归入“内容不同/仅一边有”，不进入以下三组。以下预测基于全仓 `checkFile` 实测（含默认与 `--allow-vnext`），涵盖所有未被本单改动的只读文件。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/cx01_ro_method_kill.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v01_ro_param_field_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v02_slice_elem_write_via_field.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03_slice_param_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03b_slice_mut_param_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v03c_slice_var_local_elem_write.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v05_ro_method_direct.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/review/v06_ro_method_deref.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h01_readonly_write_paths.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h03_direct_access_failclosed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h09_escape_w0204.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h10_escape_positive_and_safe.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h22_safe_scopes.jn"
  ]
}
```

逐项原因：
- `review/cx01_ro_method_kill.jn`：单文件检查自带 `E0501`；`make_doc` 因 `W0204` 退役失去 `W0204`；`g` 已标 `@safe`，`g` 中 `p.peek(...)` 的 `E0329` 被放行，而 `Leaf.peek`（无 `@safe`）内 `(*self.text).len()` 的 `E0329` 保留（仍有错误，归 `other_change`）。
- `review/v01`、`v02`、`v03`、`v03b`、`v03c`、`v05`、`v06`：单文件检查自带 `E0501`，因 `@safe` 放行 `E0329` 与 `D246` 修复失去 `E0329` / `W0307` / `E0106`（仍带 `E0501`，归 `other_change`）。
- `s2_3_1a/h01_readonly_write_paths.jn`：因 `W0204` 退役失去 `W0204`（保留只读写错误，归 `other_change`）。
- `s2_3_1a/h03_direct_access_failclosed.jn`：L22 `s[0].kind = 1` 因 `D246` 修复失去 `E0106`（保留 `E0329` 与其余直访错误，归 `other_change`）。
- `s2_3_1a/h09_escape_w0204.jn`：基准 0 错误 9 `W0204`，退役后 0 错误 0 警告（归 `other_change`）。
- `s2_3_1a/h10_escape_positive_and_safe.jn`：基准带 `E0311` + `W0204` + `W0307`，退役后失 `W0204`、增 `W0307`（归 `other_change`）。
- `s2_3_1a/h22_safe_scopes.jn`：基准带 `E0205`/`E0212` + `W0204`/`W0306`/`W0307`，退役后失 `W0204`（归 `other_change`）。

---

## 8. 规模评估

- **编译器核心改动**：约 12 个源码文件（含新建纯函数模块 `verify/arena/arena_provenance.ts` 与 `gen.ts`/`type_id.ts`/`builtin_sync.ts` 根治），预计净增量约 +380 / -200 行，结构高度内聚于 `verify/safe_attr.ts`、`verify/arena/`、`verify/decl_check/`、`verify/borrow_cfg/types.ts` 与 `verify/ownership_checker.ts`。
- **真值源、规范与生成物**：5 个真值源 + 6 个规范/提案文档（含 `core/05`、`P-07`、`proposal/README.md`）+ 5 个自动生成物（全部由 `*-sync` 一键生成）。
- **语料与单测**：删除 3 文件、更新约 30 文件（18 个 1b 注释收尾 + 12 个 `W0204` 关联语料，去重后 29 文件）、新增约 18～22 个五维正反例（含跨包同名与配对 `.jni` 目录）及 2 组单测。
- **可否一次交付**：**可以一次交付，无需拆单。** R3 `@safe` 放行、R4 `E0322`、`W0204` 退役、`D246` 修复、手写变体清单根治与规范卷同批切换紧密耦合，拆开反而会制造过渡态。

---

## 9. 实施与验证记录（提交态实测）

### 9.1 做了什么（含根本解决 / 临时措施退役标注）

1. **真值源、规范与自动生成物（根本解决）**：
   - 真值源更新：`library/builtin/domains.jni`（增 `ArenaError.Borrowed`）、`library/builtin/marker.jni`（增 `FaultCode.ArenaStaleAccess`，15→16）、`library/builtin/arena.jni`（同步 Q8/Q11/Q12/Q14）、`docs/design/specs/next/08_diagnostics_registry.md`（退役 `W0204_ARENA_ESCAPE` 入 §3、更新 `E0216`/`E0322`/`E0329`/`E0345`/`E0346`/`W0306`/`W0307`/`RUNTIME_BORROW_VIOLATION`、§4 恢复 `ARENA_STALE_ACCESS` 为现行可恢复故障）、`docs/design/specs/next/09_attributes_registry.md`（`@safe` 行删 `W0204` 增 `E0329` 与 Q10 闭包边界）。
   - 生成物经 `diag-sync`、`attr-sync`、`builtin-sync` 同步：`compiler/src/diagnostics/registry.gen.ts`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_registry.md`。
   - 规范与提案同步：`docs/design/specs/next/04_arena.md`（§3.1、§4.1–§4.5 取消 L0 免检、§4.7、§5、§9.1–§9.2）、`core/02_ownership_and_borrowing.md`（§2.3、§2.3.1 #4、§4.1）、`core/04_errors_and_effects.md`（§7.5 16 项）、`core/05_storage_classes.md`（L142–L151）、`P-07`（§3.3/§3.4 修订注记）、`P-35`（卷首状态 + Q14/E-m1/E-m2 + 用户 Q1 裁定 A 的 §5 N18 / 附录 B Q13 注记）与 `docs/design/specs/proposal/README.md`。
2. **`@safe` 单一入口与 `assertTyCoverage` 预过滤（根本解决）**：
   - `compiler/src/verify/safe_attr.ts`：`SAFE_SUPPRESSIBLE` 切换为 `{ E0329, W0201, W0306 }`；`collectFnSafeScope` 与 `collectStmtSafeScopes` 共用 `collectClosureBodySpans` 排除嵌套 `ClosureExpr.body`（Q10），并递归 `ClosureExpr.captures`。
   - `compiler/src/sema/check.ts`：`assertTyCoverage` 门控先经同一 `applySafeSuppressions(..., { enableStmt: true, emitUnused: false })` 预过滤，新增 `E0112-N24.jn` 实测锁定解析期无关 `E0112` 不触发 `TyCoverageError`。
3. **R3 静态规则、FC-1～FC-6 与退役 `T13`（根本解决，临时措施 `T13` 退役）**：
   - `compiler/src/verify/arena/arena_typing.ts`：清除全部 6 处 `// TEMP(T13)` 与“无品牌”措辞，统一 5 类只读写入路径唯一报 `E0324`（含 `*p = v`、`(*p).mut_m()`、`mut` 实参、`mut` 捕获、`p.ro_children[0].kind = v`），补 `reportArenaMutSliceDirectRead`（`*ms` / `for x in ms` 报 `W0306`）。
   - `compiler/src/verify/decl_check/{codes,compat,context,patterns,member_access,call_sig,synth,check}.ts`：补齐 FC-1 字段存在性先于 `E0329` 与删除 `?? OPAQUE`、FC-2 `lvalueType` 穿透 `arena` 与 `AssignStmt` `lastArenaIdx` 不提前 `break`、FC-3 非内建方法签名穿透与 Q13 `E0346`/`E0345` 附 `(*p).m(...)` 提示、FC-6 `mut` 实参/捕获校验；并在 `synth`/`checkRules` 补充 `settleCover !== null` 快路径，避免 `add500` 深递归栈帧膨胀（E38 恢复绿）。
4. **R4 局部溯源 `E0322` 与退役 `W0204`（根本解决，零平行状态表）**：
   - 新建纯函数模块 `compiler/src/verify/arena/arena_provenance.ts`（方案 a，复用 `ownership_checker.ts` 现有 `Binding.arenaDomainSrc`，零模块级可变状态），实现封闭来源（仅局部 `val`/`var` `BumpArena`）+ 封闭传播（直接产物、局部绑定复制/重赋值、局部 struct/元组/数组字面量字段）+ 传递闭包式整函数 `own` 移出豁免（排除 `drop a` 与未移出的局部重绑 `val a2 = own a`）。
   - `compiler/src/verify/ownership_checker.ts` 与 `arena_ownership.ts`：删除全部 `W0204` 发射；保持既有 `E0202` 完整范围不回退；补 Q12/Q14 单对象 `get()?` 借用位置域锁（`E0202`）与 `p.get()?.m()` / `*s` 派生视图 `ARENA_TOK_PREFIX`（`E0328`）。
5. **修复 `D246`（根本解决）与根治手写变体清单（根本解决）**：
   - `compiler/src/verify/borrow_cfg/types.ts`：`autoDeref` 穿透 `ARENA_READ`/`ARENA_MUT`，`elemType` 支持 `ARENA_SLICE`/`ARENA_MUT_SLICE`/`ARENA_STR`。
   - `compiler/src/verify/ownership_checker.ts`：`placeWriteError` 对经 `arena` 间接路径（含 `mut self` 接收者 `h.p.inc()`）不误报 `E0106` 且不叠报 `E0324`。
   - `compiler/src/backend/js/gen.ts` 改从 `BUILTIN_ERRORS_ALL` 循环生成内建错误表；`compiler/src/sema/type_id.ts` 改从 `FAULT_CODE_VARIANTS.length` 计算 `FaultCode` 判别式；`compiler/src/sema/builtin_sync.ts` 补兜底映射 `ArenaStaleAccess`。
   - 台账 `docs/ledger/compiler.md`：`D246` 追加“已修复（根本）”、`T13` 追加“已退役”，并修正 `D241` 状态列为严格末尾追加格式。
6. **先红后绿、1b 遗留收尾与五维单分支语料**：
   - 先红验证：实现前先建 10 条核心语料（`E0329-P3/P4/N8`、`E0322-N2/P2`、`E0324-N7`、`E0328-N3`、`E0202-N92`、`E0346-N13`、`E0339-N173`），基线上 10/10 全部跑红，实现后 10/10 全部转绿。
   - 语料与单测更新：删除 `W0204/` 3 文件；更新 `E0322-N1`（`known`→`run`）、`E0322-P1`（`gap`→`run`）、12 个 `W0204` 关联文件与全部 1b 遗留“无品牌/不带品牌”注释（`compiler/src/` 与 `spec_corpus/` 零残留）；新增单分支正反例 `E0112-N24`、`E0322-N3..N5`、`E0322-P3/`（跨包）、`E0324-N8..N13`、`E0329-N9`、`E0329-P5/`（跨包同名）、`E0329-P6/`（配对 `.jni`）、`E0345-N315..N317`、`W0306-N3..N4`；更新 `diagnostics/run_tests.ts`（20/20）与 `builtins/run_tests.ts`（30/30，含 T16 16 变体与 T30 单一真值源防漂移锁定）。

### 9.2 提交记录

- `0c2cda55`：`[agy-code] S2.3-1d 第 0 步返工：按核对清单与 Q1 裁定 A 重写设计卡、触点清单与影响面预测`
- `d0fbc35f`：`[agy-code] S2.3-1d：@safe 放行 E0329、R3 静态规则、E0322 局部溯源、退役 W0204/T13、修复 D246`
- 紧随其后的文档闭环提交（更新本日志、交接单汇总与 `D241` 台账严格追加格式）。

### 9.3 验证结果（`d0fbc35f` 提交态实测）

- **`node compiler/tools/regress.ts`**：**40 / 40 项通过**（耗时 234.5s）：
  - E1 `grammar-check` 零漂移；E2 `diag-check`（137 码 / 28 别名 / 24 panic 名）；E3 `attr-check`（11 属性）；E26 `builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）；
  - E9 语义（含 `FC-10 Checker` 52 passed）；E11 诊断格式 20/20；`builtins/run_tests.ts` 30/30；
  - E15 `spec_audit` 220 条（D1 22、D2 0、D3 20、D3f 35、D4 68、D5 75）；
  - E16 `spec_corpus --strict` 共 1984 条：`run 1955 / 1955` 通过、`gap 25`、`known 4`；
  - E19 `tsc` 0 错误；E23 参考执行差分健全性缺陷 `0 / 0`；E24 差分模糊健全性缺陷 `0 / 0`；
  - E27 视图逃逸矩阵 1169 组合异常 0；E29 规则矩阵 849 组合异常 0；E32 转换网格 v2 3143/3143；E33 R15 探针 1145/1145；E34 能力缺口门禁 0 新发现；E36 `typeOf` 写入冲突 0；E37 模块级状态守卫 14/14 一致；E38 检查耗时守卫 3/3 通过；E39 算符/方法成对同构 71 格不符 0；E40 约束展开守卫 0 绕过。
- **`node compiler/tools/regress.ts --catalog`**：出处 309 个 ID，清单 309 个 ID，一致。
- **P-35 35 探针全量实测**（`run_probes.mjs` 19 项 + `review/run_review_probes.mjs` 16 项）：35 / 35 全部达到 §6.1 目标状态（`p01..p07`、`cx02`、`cx03`、`v01..v06` 零诊断；`n01..n12`、`cx01`、`v07..v11` 精确命中目标诊断码）。
- **FC-11 `jrt` 运行期失败关闭实测**（对构造 `BumpArena` 并在 `@safe` 下读 `p.kind` 的正例执行 `jenny run --fn main`）：
  ```text
  status= 1
  ◇ 不可执行：main：未定义的名字 BumpArena（/tmp/fc11_jrt.jn:4）
  ✗ main：unrunnable  main：未定义的名字 BumpArena（/tmp/fc11_jrt.jn:4）
  run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
  ```
- **`node tools/preflight.ts --task T-20261124-s2-3-1d-safe-direct-access --base origin/develop`**：
  - `impact_scan` 实测（`d0fbc35f` vs `a690ab34`）：可比文件 **4483 个**，诊断变化 **100% 落在 `impact-predict` 预测清单内（0 个意外变化）**；
  - `patch_census`：`S=51 F=21(-1) T=6 R=282(+12) W=104 K=36(+1) G=9`；
  - 文档闭环提交后再次全量运行 `preflight.ts` 验证 8/8 全绿。

### 9.4 没做 / 交接

- `BumpArena` 运行期块分配、活跃借用侧表、`ArenaError.Borrowed` / `ARENA_STALE_ACCESS` 运行期抛出及 `ArenaError.error_code()` 运行期实现均按计划留交 `S2.3-2`。
- `D241`（`h09_spin_not_hijacked.jn` 报 `TyCoverageError`）属既有独立缺陷（关联 `D166`），不动。
- `--full` / `--with-cli` 与独立变异留待独立验收线执行。

---

## 10. 返工轮记录（R1 / R2，2026-11-25）

### 10.1 做了什么（含根本解决标注）

1. **R1（根本解决）**：修正 `compiler/src/verify/arena/arena_provenance.ts` `collectMovedOutLocalArenas`——`walkExpr` 增加 `inReturnValue` 上下文（并在 `return` / `raise` / `?? return` 处传入 `true`，由 `walkTailStmts` 穿透 `branch` 臂尾与嵌套 `block`，并透传给元组、单元素括号、结构体/数组字面量与 `unwrap`，而对 `field`/`index`/`call`/`deref`/运算 `seq` 阻断以免 `return a.used_bytes()` 等误判）；`closure` 仅扫描 `captures` 避免内层同名变量遮蔽误豁免。由此按真实移动语义把 `return <局部绑定>`（含分支内、嵌套块内、`if`/`match` 臂尾与 `own` 包裹形式）纳入 `holds` 传递闭包，使 P-35 R4 第 3 条点名的 `val d = Document { arena: own a, root: r }; return d` 豁免 `E0322`，同时 `val a2 = own a; return p`（H05）仍报 `E0322`。
   - 先红后绿新增语料：`compiler/tests/spec_corpus/E0322/E0322-P4.jn`（R4 原文未标注写法、`var d`、分支内 `return d`、嵌套 `if` 块、`if` 表达式尾、`match` 臂块尾）、`E0322/E0322-P5/`（跨包目录语料 `pa.Doc`，同 H13）、`E0322/E0322-N6.jn`（H05 不回退锁定）。实施前 `E0322-P4`（8 条 `E0322`）与 `E0322-P5`（1 条 `E0322`）全部跑红，修复后全部零诊断转绿。
2. **R2（漏测补齐）**：在 `compiler/tests/diagnostics/run_tests.ts` 新增第 21 项单测，断言消息文字锁定 Q1 裁定 A 的 `(*p).m(...)` 提示：覆盖 `E0346`（个数不符）与 `E0345`（类型不符，分别覆盖 `val b: bool = p.eq(k)` 的 `leafCompat` 路径与独立语句 `p.eq(k)` 的 `checkArgs` 路径）在目标类型有同名方法时消息含 `当前解析为 \`arena\` 内建方法` 与 `(*p).m(...)`，目标类型无同名方法时均不含。在 `os.tmpdir()` 导出副本上将 `arenaShadowHintOfCall` 撤回为恒返回空串，实测 `diagnostics/run_tests.ts` 退出码 1（第 21 项精准变红）。
3. **首轮验收小提醒一并落实**：
   - `docs/design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md` §5 N18 与附录 B Q13 恢复原拍板原句，仅保留追加的 Q1 裁定 A 注记更正。
   - 本日志 §2.2 的 P-07 文件名修正为 `docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md`。
4. **台账与提案状态**：`docs/ledger/compiler.md` 中 `D246`、`T13` 与 `P-35` / `proposal/README.md` 首轮均已标为“自检通过，待独立验收”，返工轮无需改动既有历史状态。

### 10.2 返工提交

- `406eb954`：`[agy-code] S2.3-1d 返工（R1/R2）：修正 return 局部绑定隐式移出传递闭包与补齐 Q13 提示文案单测`
- 紧随其后的返工文档闭环提交（更新本日志 §10 与交接单 `## 完成情况汇总（返工）`）。

### 10.3 返工验证结果（`406eb954` 提交态实测）

- **`node compiler/tools/regress.ts`**：**40 / 40 项通过**：
  - E11 诊断格式：**21 项全部通过**（含 R2 Q13 提示文案正反断言）；
  - E16 `spec_corpus --strict`：**共 1987 条：`run 1958 / 1958` 通过**、`gap 25`、`known 4`；
  - E19 `tsc` 0 错误；E23 / E24 健全性缺陷 `0 / 0`；E34 2071 单元 0 新发现；E36 6572 单元 0 冲突；E37 14/14 一致；E38 3/3 在阈值内。
- **`node compiler/tools/regress.ts --catalog`**：出处 309 个 ID，清单 309 个 ID，一致。
- **独立验收 49 格五维留出探针**（`docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1d_safe_direct_access_probes/run_probes.mjs`）：**符合 49，不符 0**（H01、H02、H13、H16 均转零诊断，H05 保持 `E0322`）。
- **R2 撤回变异实测**（`os.tmpdir()` 临时副本撤回 `arenaShadowHintOfCall`）：`diagnostics/run_tests.ts` 退出码 `1`，第 21 项失败变红。
- **`node tools/preflight.ts --task T-20261124-s2-3-1d-safe-direct-access --base origin/develop`**：返工文档闭环提交后再次全量运行验证 8/8 通过。

---

## 流程摩擦

1. `docs/handoff/T-20261124-s2-3-1d-safe-direct-access.md`（完成标准 §"回归"）要求实施方达到“`regress --full` 全绿”，与 `docs/rules/implementation_sop.md` §5（实施方按 G4 分档仅跑 `regress` + `--catalog`，规定“交接单不得把实施方门禁提升到 `--full` / `--with-cli`”，例外仅限新增模块级可变状态或改动交叉验证/`state_reset`）冲突；本单零新增模块级可变状态且不改 `state_reset`，已按 `implementation_sop.md` §5 跑完 `regress`（40/40）与 `--catalog`（309/309），将 `--full` 留待验收线。
2. 编排器通用实施提示词第 3 条写“只改状态，不改提案正文”，但本单交接单、P-35 附录 B（“交给实施单的事项”1～3）与用户 Q1 裁定 A 均明确要求修改 P-07 §3.3/§3.4 注记及 P-35 正文/§5/附录 B（R3 借用位置清单、E-m1、E-m2、§5 N18 与附录 B Q13 注记）；实施按交接单与用户裁定执行了这些具体修订，特此报备口径冲突。
3. 编排器通用实施提示词第 4 条写“自行跑 `node tools/preflight.ts` 与全量 regress”，其中“全量 regress”与 `implementation_sop.md` §5（G4 分档不要求 `--full`）存在措辞歧义；已按 `implementation_sop.md` §5 执行完整 `node compiler/tools/regress.ts`（40/40）+ `--catalog` + `preflight.ts`。
