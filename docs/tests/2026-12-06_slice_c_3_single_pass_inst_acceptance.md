# 验收报告：`T-20261205-slice-c-3-single-pass-inst`（切片 C-3：单趟实例化、退役 `D41` 四张归并表）

- **验收线：** `claude-acceptance`（独立验收，编排批次 `B-20261205-slice-c-solver` 第 3 / 4 单）
- **日期：** 2026-12-07（报告名沿用编排提示词指定的 `2026-12-06_…`）
- **待验提交：** `0c70ca3e`（编译器末次改动 `78143758`；相对 merge-base `019fed60` 改动 27 个文件）
- **交接单：** [`docs/handoff/T-20261205-slice-c-3-single-pass-inst.md`](../handoff/T-20261205-slice-c-3-single-pass-inst.md)
- **任务日志：** [`docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md`](../log/tasks/T-20261205-slice-c-3-single-pass-inst.md)
- **留出探针：** [`2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/)（54 个 `.jn` + `run_probes.sh`）
- **结论：** **退回返工**（`REWORK`，首轮；本单健全性缺陷 0；返工 3 项，均为本单范围内的局部修复或补测试锁）

---

## 1. 事实层（直接采用主控实测事实块，未重跑）

| 指标 | 主控实测 |
| :--- | :--- |
| `regress --full --fast` | 47 / 47 通过（复用 PREFLIGHT `098b9f2e`；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 78 / F 29 / T 5（-4） / R 243（-19） / W 127 / K 47 / G 12` |
| `impact_scan` | 可比文件 8279 个，预测外变化 0 |
| 新种子 fuzz | 种子 `464971007`，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |

实施方自报数字核对：日志 §6.3 的 `regress` 47/47、`E16` 3120/3120、`E36` 写入冲突 0、`E47` 43/43、`impact_scan` 0 预测外、`patch_census` `T 9→5 / R -19` 与事实块一致；实施期 fuzz 种子 `464971006` 已登记批次 `fuzz_seeds.json`。`D41` 门禁检索本线复核：`git grep -nE 'callInst|ctorInst|assocAmbig|assocOverlap|noteCall\(|noteCtor\(' compiler/src/verify/decl_check/` **0** 处；配套符号 `mergeArgs|notePrio|putCallInst|putCtorInst|notePh|instUndet` **0** 处。禁改边界（`backend/`、`core/`、`runtime/`、`library/`、`formal/`、`docs/design/specs/`）`git diff 019fed60 0c70ca3e` 零改动；未新增 `TEMP(Txx)`。

## 2. 审阅结论与修法性质（逐项）

| 修复 | 位置 | 性质判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `D41` 四表 + `instUndet` 侧信道退役，`noteCall`/`noteCtor` 改为 `commit` 路径直写 `e.inst`，`decl_rules.ts` 延后结算删除，`post_inst.ts` 改读 AST | `context.ts`、`call_sig.ts`、`operators.ts`、`decl_rules.ts`、`post_inst.ts`、`probe_guard.ts` | **根本** | 跨趟表结构性删除，`patch_census` `T -4`、`R -19`，未新增平行表；`instantiateSig` 改返回 `{ args, undet }` |
| `D282`：`NewExpr` 剥 `! E` / `?` 后同域非 `dyn` 内层期望下推操作数 | `check.ts` `checkNewExprRules` / `checkNode` | **根本** | 撤回变异精准变红（§4 MA）；探针 B01/B04/B06/B07 实跑正确 |
| `D331`：`ConstructExpr` 单趟写 `e.inst.ctor` 与自身 `e.ty`，字段期望下推 | `check.ts` `ConstructExpr` 分支 | **根本** | 探针 B04（实参 / 返回 / `push` / `if` / `match` 五位）实跑通过，B06 `u8` 定型溢出故障正确 |
| `D308`：`TypeSetLit`，类型集形参下字面量定型为 `T` | `literals.ts` `literalTyOf` | **根本** | 撤回变异 `E47` #42 精准变红；D01–D03 越界仍报 `E0313`，D04 实跑 `u8` 溢出正确 |
| `FC-10`：多候选关联函数单趟当场报 `E0518`、重叠不叠报 | `call_sig.ts` `sigOf` | **根本** | 撤回变异 `E0518-N1` 精准变红；E02 基线叠报的 `E0348` 消失 |
| 泛型函数名作值整文件补扫 → `checkRulesAt` `IdentExpr` / `FieldExpr`（`modFnOf`）当场报 `E0345` | `check.ts` | 根本，**但漏测** | 两个分支撤回后全部门禁仍绿（§4 ME1/ME2），见返工第 2 项 |
| `D347`（`FC-5`）：`instantiateSig` 禁外域占位自绑定、`synth` 抑制未定占位外泄、比较两侧 `hasForeignPlaceholder` 不抢占对侧期望 | `context.ts` `isForeignPlaceholder`/`hasForeignPlaceholder`、`operators.ts` 内联同名函数、`synth.ts`、`check.ts`（含 `78143758` `peerCallTy`） | **补丁性质，有漏网** | 按“名字不是当前作用域类型形参 / 常量形参 / 已知名”识别未定占位，未按设计卡 `FC-5`“未定形参使用真实 `InferVar`，严禁产出裸占位 `TypeName("T")` 供比较回传自绑定”落地；调用方自身有同名类型形参（最常见的 `T`）时失效，见返工第 1 项 |
| `fb2cfc51`：管道 `iter` 流源早退分支跳过静态函数被调者 | `check.ts` | 局部正确 | 静态被调者本就不是作值位，与 `CallExpr` 主分支同口径 |
| `run_tests.ts` T26 改写为带标注 | `compiler/tests/builtins/run_tests.ts:1385` | 合理 | `SlotPut.Placed(isize)` 载荷不含 `T`，`T` 确无来源；用户枚举同形 `P.A(0) == P.A(0)`（C20）本单起同样报 `E0345`，口径一致 |

`patch_census` 增量：`T -4`、`R -19`，其余各列持平，无补丁增长。

## 3. 五维留出探针（54 个，两树对照）

运行：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/run_probes.sh <待验树> <基线树>`（基线树 = merge-base `019fed60` 只读副本）。维度覆盖：本地（全部）、成员 / 方法（C04、E 组）、模块限定（A13/A14 `std.mem.replace`）、同名异源（C05/C06/C12–C16：调用方与被调形参同名、形参与可见类型同名）、内建与用户泛型对照（C17–C20）。配对 `.jni/.jn` 维度本单改动只涉单文件检查器路径，未单设。

| 组 | 探针 | 待验树 | 基线 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| A 泛型函数作值 | A01–A12（无期望绑定 / 语句位 / 闭包体 / `if` 臂 / 非 fn 实参 / 结构体字段 / fn 形参 / `match` 臂 / 元组 / 泛型高阶 / 无来源 / 比较） | 与基线逐条一致（拒绝的都报 `E0345`，合法的 A06/A07/A10 实跑 pass） | 同 | ✅ |
| A 模块限定 | A13 `std.mem.replace` 语句位 | `E0345` | 0 诊断（基线误收，运行期 `unrunnable`） | ✅ 规范改正（新拒绝，库外语料无命中，故未进 `impact_scan`） |
| A 模块限定 | A14 `fn(mut i64, own i64) -> i64 = std.mem.replace` | 0 诊断，实跑 pass | 同 | ✅ |
| B 装箱 / 构造 | B01/B04/B06/B07（`heap?` 期望、五位置 `Bag { items: Vec.new() }`、`Bag<u8>` 溢出、`new gc` / `new heap own`） | 0 诊断，实跑 pass / 正确故障 | `TyCoverageError` | ✅ `D282`/`D331` 修复有效 |
| B 反例 | B02/B03/B08（压错类型、字段冲突、域不符） | 仍拒绝 | 同 | ✅ |
| B 无来源 | B05 `Bag { items: Vec.new() }` 无期望 | `E0345` | `E0348` | ✅（更精确） |
| B 无来源 | B09 泛型枚举记录变体无期望 | `E0348` | `E0348` | ✅ 不变 |
| C `D347` 变体 | C01 `null == id(null)` / `5 != id(null)` | `E0345`×2 + **`E0312`×1** | 0 诊断 | ⚠️ 已拒，但左侧 `null` 级联 `E0312`（返工第 3 项） |
| C `D347` 变体 | C02/C03/C04/C08/C09（两侧调用 / 返回 `T?` / 泛型方法 / 嵌套 / 条件位） | `E0345` | 0 诊断 | ✅ |
| C 合法对照 | C07（显式实参 / 实参定型 / 对侧定型）、C17/C19（字面量自然型兜底） | 0 诊断，实跑 pass | 同 | ✅ |
| **C 同名异源** | **C12** `fn g<T>(a: T) -> bool { return wrap(null) == null }` | **0 诊断（误收）** | 0 诊断 | ❌ `D347` 漏网（返工第 1 项） |
| C 同名异源 | C13 同形、调用方形参名改 `K` | `E0345` | 0 诊断 | ✅（证明 C12 仅因同名漏网） |
| C 同名异源 | C14 `g<T>` 内 `wrap(null) == wrap(null)` | `E0339`（理由错：把 `wrap.T` 绑成调用方 `T` 再判 `Eq`） | 同 | ⚠️ 同根 |
| C 同名异源 | C15 同形、调用方形参名 `K` | `E0345`×2 | 0 诊断 | ✅ |
| C 同名异源 | C16 `f1`–`f3` 包进 `g<T>` | `E0345` + `E0339`，提示“已按去向定成 `T`”（理由错） | 同 | ⚠️ 同根 |
| C 同名异源 | C05/C06（调用方同名形参 + 非可空 `id`；被调形参与可见结构体同名） | 拒绝（C06 由 `E0316` 先拦） | 同 | ✅ |
| C 内建对照 | C18 `SlotPut.Placed(0) == SlotPut.Placed(0)`、C20 用户 `P.A(0) == P.A(0)` | `E0345`×2 | 0 诊断 | ✅ 规范改正，内建与用户口径一致 |
| C 单元变体 | C11 `Opt.N == Opt.N` | 0 诊断 | 0 诊断 | 基线既有，登记 **`D391`**（见 §6） |
| C 单元变体 | C21 `g(Opt.N)` | `E0345` | 同 | ✅ |
| D `D308` | D01–D03（`u8` 越界 300、`u8` 负数、浮点进整型候选） | `E0313` | 同 | ✅ 逐候选校验未丢 |
| D `D308` | D04 `<T: u8 \| i64>` `x + 1` 于 `u8` 255 | 实跑 `INTEGER_OVERFLOW` | 同 | ✅ |
| D `D308` | D05（可空去向、元组、`match` 臂、比较，`i64`/`u8`/`f32` 三实例） | 0 诊断，实跑 pass | 同 | ✅ |
| E `FC-10` | E01 语句位、E02 `W.mk().v`、E04 泛型实参位 | `E0518`（E02 不再叠报 `E0348`） | E02 叠报 `E0348` | ✅ |
| E `FC-10` | E03 绑定 / 实参 / 返回 / `if` 两臂按期望选定 | 0 诊断，实跑 pass（选中 impl 正确） | 同 | ✅ |

## 4. 撤回变异（`/tmp` 全仓副本，逐刀单改、测完已删除）

| 编号 | 撤回内容 | 运行 | 结果 |
| :-: | :-- | :-- | :-- |
| MA | `checkNewExprRules` `innerWant` 恒取 `null` | `spec_corpus --only=E0345-P122,E0345-P123` + `d282_heap_vec_new.jn` | ✅ 精准变红：两条语料失败、`d282` 抛 `TyCoverageError` |
| MC | `call_sig.ts` 多候选当场 `diag(E0518, …)` 注释 | `spec_corpus --only=E0518` | ✅ `E0518-N1` 变红（缺 `E0518`，多 `E0348`） |
| MD | `literals.ts` `TypeSetLit` 分支的 `return nameTy(sn, span)` 去掉 | `tests/sema/solver_tests.ts` | ✅ `E47` #42 变红（`actual i64`，期望 `T`）；`E0345-P124` 仍绿（只断言运行结果） |
| **ME1** | `check.ts` `IdentExpr` 分支“泛型函数作值须进入 fn 类型位置”`diag` 注释 | 全量 `spec_corpus` + `regress --only E9,E14,E23,E28,E31,E33,E34,E47` | ❌ **全绿**（`spec_corpus` 3120/3120；8 项全过）；探针 A02（语句位 `gid`）退化为 0 诊断放行，A01/A03 只剩 `E0311` |
| **ME2** | `check.ts` `FieldExpr` `modFnOf` 分支 `diag` 注释 | 全量 `spec_corpus` + `regress --only E47,E33` | ❌ **全绿**；探针 A13 退化为 0 诊断 |
| MF1 | `synth.ts` `CallExpr` 未定占位抑制（`hasUndet && isForeignPlaceholder`）关闭 | `spec_corpus --only=E0345-N433..N435` + `E47` | 仍绿（纵深防御：`reportUndetInst` 兜住） |
| MF2 | `operators.ts` `instantiateSig` 两处 `!isForeignPlaceholder(f)` 去掉 | 同上 | 仍绿（与实施方日志“仅撤 `operators.ts` 单处由 `reportUndetInst` 守住”一致） |
| MF3 | `check.ts` `ltEff`/`rtEff` 改回 `lt`/`rt` | 同上 | 仍绿 |
| MF4 | MF1 + MF2 同时撤 | 同上 | 仍绿 |

MF 组说明：`D347` 的三条语料由 `reportUndetInst`（单趟提交时按 `undet` 掩码报 `E0345`）实际把关，各名字判断防线单撤不变红，实施方 `M3-5` 需联撤四个文件才变红——这与 C12 漏网同源：真正可靠的是 `undet` 掩码，名字判断只是附加层，且在同名时反而把掩码“洗白”（自绑定后不再未定）。

## 5. 返工清单

1. **【本单范围漏路径，`D347` 未关】调用方有同名类型形参时，比较位泛型 `null` 实参仍自绑定放行。** `isForeignPlaceholder` / `hasForeignPlaceholder`（`context.ts`）及 `operators.ts` `instantiateSig` 内联同名函数、`synth.ts` `CallExpr` 分支、`check.ts` `leafCompat` / `checkRulesAt` `BinaryExpr`（`ltEff`/`rtEff`）/ `checkBinaryCompat` `peerCallTy`，都按“名字不在当前作用域类型形参 / 常量形参 / 已知名中”判断未定占位；外层函数自己的类型形参也叫 `T`（最常见写法）时，被调的未定占位 `T` 被当成调用方的 `T`，经比较对侧期望自绑定成功、`undet` 掩码清零。实测 C12 `fn g<T>(a: T) -> bool { return wrap(null) == null }` 零诊断（`R03 §3.5` `D122` 与 `D347` 关闭条件要求 `E0345`；改名 `K` 的 C13 正确报 `E0345`），C14/C16 虽被拒但理由错（`E0339`、“已按去向定成 `T`”）。**修法**：按设计卡 `FC-5` 口径，以 `instantiateSig` 返回的 `undet` 掩码（或真实 `InferVar`）标识未定槽——返回类型里引用了未定形参即视为“推不出”，不得作为比较对侧期望、不得回传给自身做期望自绑定；去掉按名字判断的分支（或降为纯辅助且不能清除掩码）。补 `spec_corpus` 反例（C12 形态，一分支一文件），并确认 C13/C15/C16 报 `E0345`、C07/C17/C19 合法对照不受影响。
2. **【漏测】泛型函数名作值的两条新分支没有任何测试锁。** 整文件补扫被删后由 `check.ts` `checkRulesAt` 的 `IdentExpr` 分支（“泛型函数 … 作值须进入 fn 类型位置”）与 `FieldExpr` `modFnOf` 分支接替；二者撤回后全量 `spec_corpus` 3120/3120 与 `E9/E14/E23/E28/E31/E33/E34/E47` 全绿，语句位 `gid` 静默放行（ME1/ME2）。**补**：`spec_corpus` 反例——语句位 `gid`（只报 `E0345`）、无标注绑定 `val g = gid`（须含 `E0345`）、模块限定 `std.mem.replace` 语句位（A13，本单起新拒绝，属规范改正，在日志“需留意事项”注明）；正例——`fn(mut i64, own i64) -> i64 = std.mem.replace` 实跑（A14）。补完后两刀撤回须精准变红。
3. **【本单 FC-4 口径，顺序相关的级联】`null == id(null)` 左侧 `null` 叠报 `E0312`。** `check.ts` `BinaryExpr` 只在“左侧已报实体级错误”时为右侧 `null` 免报 `E0312`，右侧报 `E0345`、左侧 `null` 不免（C01 f1：`E0312`×1 + `E0345`×1）。日志 `FC-4` 承诺“触发 `D122` 报 `E0345` 后所涉 `null` 叶子零叠报 `E0312`”，应与操作数顺序无关。**修法**：对侧为未定泛型调用（返工第 1 项的“推不出”判定）时两侧对称免报；补反例 `null == id(null)` 只报 1 条 `E0345`。

返工评估：`kind = local_fix`（第 1、3 项根因清晰、在本单 `D347`/`FC-4` 范围内；第 2 项为补锁），首轮返工、无同根复发，可由编排器直接交回实施线。

## 6. 台账

- 交接单点名的 `D41`/`D282`/`D308`/`D331`/`D347`：结论为退回返工，**不追加“已验收”**。审阅确认实施方的状态轨迹仅追加“已修，待独立验收”、总览表只改状态 / 排期列，未改写既有内容。
- **新登记 `D391`**（领号 `node tools/ledger_seq.ts alloc D 1`）：泛型枚举单元变体两侧都无类型来源时作比较操作数（`Opt.N == Opt.N`）零诊断放行；merge-base `019fed60` 基线同样复现，与本单 `D347`（`null` 实参自绑定）不同路径，🟡 Minor，无运行违例，**不计入本单 `soundness_defects`**。
- 实施方日志单列的 `D318` 三个语句位探针保持 `TyCoverageError` 不变，未越过第 0 步红线；`D390`/`D388`/`D389` 未触碰，与第 0 步确认一致。

## 需留意事项（告知）

1. 新登记 `D391`（基线既有误收，`Opt.N == Opt.N`），建议随切片 C 后续单处理。
2. 本单起两类写法由误收改为报 `E0345`（均符合 `R03 §3.4/§3.5`，库内语料无命中，`impact_scan` 不可见）：模块限定泛型函数名作值且无 fn 期望（A13 `std.mem.replace` 语句位）；泛型枚举元组变体载荷不含 `T` 且两侧都无来源（C18 `SlotPut.Placed(0) == SlotPut.Placed(0)`、C20）。实施方已据此改写 `builtins/run_tests.ts` T26。
3. `E0345-P124` 只断言运行结果，`D308` 的 `e.ty = T` 由 `E47` #42 单独锁死（MD 实测）；`D347` 三条语料实际由 `reportUndetInst` 把关，名字判断防线单撤不变红（MF 组）。
4. `fuzz` 新种子 `464971007`（主控）健全性缺陷 0 / 0；本线未重跑。

## 流程摩擦

无。
