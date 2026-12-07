# T-20261207-c99-0-abi-lower 独立验收报告（C99-0：物理 ABI 布局、`backend/lower/` 扩展、单态化、`E49`，关闭 `D343`）

- **验收线**：`claude-acceptance`（2026-12-07，编排批次 `B-20261207-c99-0-abi-lower`）
- **待验提交**：`2f953796`（相对 merge-base `280bfdbd`，改动 23 个文件）；基线副本 `/tmp/jenny_orch_export_We0o9N`（只读）
- **交接单**：[`T-20261207-c99-0-abi-lower.md`](../handoff/T-20261207-c99-0-abi-lower.md)；任务日志：[`T-20261207-c99-0-abi-lower.md`](../log/tasks/T-20261207-c99-0-abi-lower.md)
- **结论**：**退回返工**（`REWORK`，`local_fix`，可自动交回实施线）。本单引入的健全性缺陷 **0**。

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 49/49 通过（复用 PREFLIGHT `17f7fc21`；`E16x --full` 实跑通过，3189 条 × 5 遍 + CLI 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `78 | 29 | 5 | 242 | 121（-2） | 47 | 12` |
| `impact_scan` | 可比 8499 个文件，预测外变化 0 |
| 新种子 fuzz | `983892001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | `983892002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |
| `E43` / `E44` / `E49` | 31 文件 0 违规、自检 37/37；29/29；7/7 |

实施方日志 §6.4 写的 `R=240`、`3174 条` 是其在 `7c53b195`（合并基准前）上的数字；合并基准后主控实测为 `R=242`、`3189 条`，差额来自基准新带入内容，不是虚报。

---

## 2. 验收方法

在 `/tmp` 下建两份待验副本（`/tmp/acc_c99` 插桩、`/tmp/acc_mut` 变异），测完已删除。

### 2.1 新旧实现并跑对比（`D343` 三处收口）

在 `/tmp/acc_c99` 里把基线的三份旧实现原样放回，与新实现同时执行，结果不一致就写日志：

- `ownership_checker.ts`：旧 `containsUserDrop` 与新 `hasStructuralUserDrop(coreTypeToDropQuery(ty))`；
- `effect_inferencer.ts`：旧 `dropEffOf` / `dropEffOfName` 与新 `decomposeDropEff`（比较钩子、`tyMapping`、`via`、`params`、`gaps`、`any`）；
- `backend/lower/gc_roots.ts`：旧 `hasTransitiveUserDrop` 与新委托。

插桩副本跑 `spec_corpus`（3189 条，全部通过）和 `regress --only E9,E14,E20,E21,E22,E23,E24,E27,E29,E32,E33,E41,E44`（13/13 通过），结果：

| 消费方 | 分歧 | 说明 |
| :--- | :---: | :--- |
| `effect_inferencer`（`E0204` / `E0506`） | **0** | 收口行为一致 |
| `gc_roots` | **0**（语料内） | 留出探针 `gcroots_generic_gc_field.jn` 测出 1 处 old=T new=F，见 §3.3 |
| `ownership_checker`（`E0202` 语句临时值） | **1**（语料内 `W<W<Res>>`，old=F new=T，结论不变） | 留出探针测出基线漏报，见 §3.2 |

### 2.2 `placeCanEscape` 委托

逐行对照：旧实现返回 `storageClass ≠ trivial || star`，新实现经 `classifyParamPlacement`，`own` / `mut` / `mut dyn` / 泛型或投影 / `star` / `unique` / `shared` 各分支与旧实现逐一相同；`ty === null` 与 `unknown` 都返回 `false`（旧实现 `storageClass(null) = trivial`），`E0207` 没有放宽。

### 2.3 `E43` 规则 7 / 8 留出探针（`/tmp/acc_mut` 临时文件）

| 情形 | 结果 |
| :--- | :--- |
| `src/backend/c99/probe.ts` 导入 `verify/ownership_checker.ts`、`backend/js/gen.ts`、`sema/check.ts`、`frontend/parser.ts` | 4 条都报违规 ✅ |
| 同一文件导入 `lower/abi.ts`、`sema/drop_eff.ts`、`frontend/span.ts`、`node:fs` | 都放行 ✅ |
| `sema/param_placement.ts` 加导入 `verify/borrow_cfg/types.ts`；`sema/drop_eff.ts` 加导入 `sema/check.ts` | 都报违规（规则 8）✅ |

### 2.4 撤回变异（`/tmp/acc_mut`，每刀后还原）

| 刀 | 改动 | `E49` | 其他 |
| :--- | :--- | :---: | :--- |
| V1 | `drop_eff.ts` 去掉切片的结构性穿透 | 6/7 红 | `E16` / `E29` / `E33` 仍绿（端到端只有 `E49` 锁） |
| V2 | `param_placement.ts` 把 `unknown` 归 `caller_place`（放宽 `E0207`） | 6/7 红 | `E16` / `E27` / `E33` 仍绿 |
| V3 | `evalEnumLayout` 改写为 `alignUp(tag + payload, align)` | 7/7 绿 | 等价变异（数学上与原式等价），不计 |
| V3b | `evalEnumLayout` 总尺寸 `+1`（明细函数不动） | 6/7 红 | `E16` / `E32` 仍绿 |
| V4 | `evalLayout` 结构体分支去掉重排（明细函数不动） | 6/7 红 | `E16` / `E32` 仍绿 |
| V5 | `drop_eff.ts` 去掉用户泛型实参的结构性扫描（`Phantom<Res>`） | 6/7 红 | — |

实施方报的 M1–M4 没有复跑；上表 V1/V2/V5 覆盖了相同的守卫面，结论一致。

### 2.5 抽查

- `mono.ts` `analyzeBuildCfg`：`forceSingleThreaded` 只能把宏强制成 `0`，不能强制成 `1`（失败关闭方向正确）；`ImportCDecl` 按保守扩展置 `0`，日志已注明这是本单自定的扩展；`GC_MODE` 的四档映射与交接单 §3.4 一致。
- `E49` T01 交叉核对 `evalLayout` 与明细函数（V3b、V4 能抓到），但只覆盖代表性类型。

---

## 3. 发现

### 3.1 【退回项】`type_id.ts` 里结构体与枚举的布局公式各有两份

交接单 §2 第 3 条（已拍板）要求：需要字段级明细时，在 `type_id.ts` 抽出结构化返回，不能再写第二套公式。设计卡 §2.1 第 1 条和日志 §6.5 也写的是：`evalLayout` / `evalStructOffsets` 改为基于同一组原语，100% 单一真值源。

实际情况：

- `evalStructOffsets`、元组、可空类型、`T ! E` 已经改走明细函数 ✅；
- **`evalLayout` 的结构体分支**仍用 `evalFieldsLayout` / `evalReorderedLayout` 自己算，新增的 `evalStructLayoutDetail` → `layoutFieldSlots` 又写了一遍“重排 + 偏移 + 总尺寸”；
- **`evalLayout` 的枚举分支**仍调用 `evalEnumLayout`，新增的 `evalEnumLayoutDetail` 又写了一遍“判别式位宽 + 联合体偏移 + 总尺寸”。

所以检查器的 `sizeof` 和 `lower/layout.ts` 拿到的结构体、枚举布局来自两段独立代码。目前两份结果一致，`E49` 也只在代表性类型上交叉核对（V3b、V4 能抓到）。但这正是 `D343` 要消除的“平行实现”，与已拍板口径和实施方自报不符。修法是局部、机械的改动（见 §5）。

**性质判定**：交付物整体属根本解决，但这一处是**未完成的单源化**，自报“100% 单一真值源”不属实，退回返工。

### 3.2 【告知】`D343` 收口顺带消除了基线的健全性漏报（台账 **D397**）

旧 `containsUserDrop` 的防环集合 `seen` 只按类型名记，而且在兄弟节点之间共享。同一个泛型以不同实参出现两次时，第二次会被直接跳过。新实现的防环键是“声明键 + 实参”，并且只沿展开链传递，所以不再漏判。

| 探针 | 基线 `280bfdbd` | 待验 `2f953796` |
| :--- | :--- | :--- |
| `d397_tuple_same_generic.jn`（`(Fo<i64>, Fo<W<S>>)`） | 接受，运行 **`STALE_REF`** | 拒绝 `E0202` |
| `d397_struct_same_generic.jn`（两个字段） | 接受，运行 **`STALE_REF`** | 拒绝 `E0202` |
| `d397_tuple_swapped_control.jn`（元组项顺序互换） | 拒绝 `E0202` | 拒绝 `E0202` |

这里 `E0202` 的触发集变大了，但变大的方向符合规范：`R08 §3.4` 第 9 条写的是“类型结构里含用户 `drop`”，基线漏报是缺陷。所以这不违反第 0 步核对“`E0202` 触发集逐例不变”的本意（那一条防的是**收窄**）。实施方日志没有记录这一变化，而且现有门禁没有端到端锁住它（`impact_scan` 0 变化，因为语料里没有这种写法）。已按规则领号登记 **D397**（🔴 Major，基线既有，本单分支已消除）；返工时须补回归锁，独立验收通过后关闭。

### 3.3 【告知】`gc_roots` 改按 `R04 §5.4` 判定后，`user_drop_hook` 安全点变少

旧实现对**所有**具名类型都扫描类型实参，`V<R>{ g: gc R }` 被算作含用户 `drop`。新实现只按 `DropEff`（`gc` 不穿透），判为 `false`（插桩记录 old=T new=F）。这与基线对非泛型 `gc R` 局部变量的处理一致；按 `R13`，析构与清扫期间置 `in_finalizer`，分配不会触发收集，所以经 `gc` 释放触发的钩子本来就不是安全点。`gcroots_generic_gc_field.jn` 在 `cyclic` / `rc_only` 两档下，基线和待验版都通过；`E44` 29/29，`--gc-fault` fuzz 的审计缺陷为 0。判定为可接受，但实施方日志只写了“保持 `E44` 行为”，返工时须补记这一处语义收窄。

### 3.4 其余核对通过项

- `placeCanEscape` 委托等价，`E0207` 没有放宽（§2.2）；
- `effect_inferencer` 收口 0 分歧，`E0204` / `E0506` 语义不变；
- `E43` 规则 7 / 8 正反例按预期（§2.3）；
- `type_id.ts` 三项连带修复（`BumpArena` 16B/12B、`nomName`、元组/枚举的 `isDirectGcPtr`）：总尺寸不变（同一对齐等级内调换顺序不改变尺寸），`impact_scan` 0 变化，属根本修复；
- `D343` 台账只追加了 `→ **已修，待独立验收**`，没有改动既有内容。

---

## 4. 修法性质判定

| 项 | 判定 |
| :--- | :--- |
| `sema/drop_eff.ts` 收口三处平行实现（`D343`） | 根本（核对通过；顺带消除 D397） |
| `sema/param_placement.ts` + `placeCanEscape` 委托 | 根本 |
| `lower/layout.ts` + `type_id.ts` 明细抽出 | **未完成**：结构体与枚举仍是两份公式（§3.1） |
| `abi.ts` / `cleanup.ts` / `mono.ts` / `E43` R7·R8 / `E49` | 根本（新建底座，尚未接入流水线） |

`patch_census` 中 `W` 净减 2（`gc_roots.ts`、`ownership_checker.ts` 各 -1），`T` / `K` 无增长。

---

## 5. 返工清单

1. **`type_id.ts` 单源化**：`evalLayout` 的结构体分支改为直接取 `evalStructLayoutDetail` 的 `{size, align}`，枚举分支改为直接取 `evalEnumLayoutDetail` 的 `{size, align}`（保持现有 `seen` / `typeParams` 防环与“推不出返回 `null`”的语义）；删除 `evalEnumLayout`，`evalReorderedLayout` 如已无调用也删除。改完后全文件只保留 `layoutFieldSlots` 一处重排与偏移公式、一处枚举判别式与联合体公式。须实测 `impact_scan` 0 变化、`E49` 7/7、`E16` 全绿。
2. **D397 回归锁**：在 `E49` T04 补端到端断言：对 `d397_tuple_same_generic.jn`、`d397_struct_same_generic.jn` 两段源码跑检查器，断言报 `E0202`；并在 `structuralUserDrop` 单测中补 `(Fo<i64>, Fo<R>)` 与 `W<W<Res>>` 两个形态。
3. **日志据实更正**：§2.1 / §6.5 的“100% 单一真值源”按实际情况改写；在“需留意事项（告知）”中补记 §3.2（`E0202` 触发集按规范方向扩大，消除基线漏报 D397）与 §3.3（`gc_roots` 泛型实参不再扫描）。

---

## 需留意事项（告知）

1. 新登记台账 **D397**（🔴 Major，基线既有健全性漏报：语句临时值含同名泛型不同实参，接受后 `STALE_REF`）。本单分支已顺带消除；补回归锁并通过验收后关闭。
2. `D343` 收口后，`ownership_checker` 的 `E0202` 语句临时值触发集在“同名泛型不同实参 / 嵌套”形态上变大（按规范方向修复基线漏报），不是收窄。
3. `gc_roots` 不再因泛型实参含用户 `drop` 而为 `V<R>{ g: gc R }` 这类类型插 `user_drop_hook` 安全点，与 `R04 §5.4` 和 `R13` 的 `in_finalizer` 规则一致，运行对照无差异。
4. 门禁覆盖面提醒：`drop_eff` 的结构性投影与 `param_placement` 的 `unknown` 方向，只有 `E49` 单测能抓（V1 / V2 下 `E16` / `E27` / `E29` / `E33` 全绿）；`E49` 是唯一防线，后续不能把它降为可选。
5. 实施方日志写的 `R=240`、`3174 条` 是合并基准前的数字，主控在合并后实测为 `R=242`、`3189 条`，不算虚报。

## 流程摩擦

无
