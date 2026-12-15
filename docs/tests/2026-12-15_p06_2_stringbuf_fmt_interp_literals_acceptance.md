# `P06-2` `StringBuf` 收缩冻结、`FmtWrite`/`Display`/`pub`-only `Debug`、`@std_fmt_sink` 与 `f"..."`/`` f`...` `` 插值双后端——独立验收报告

- **任务**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（批次 `B-20261215-p06-2`）
- **验收线**：`claude-acceptance`，2026-12-15
- **验收对象**：`4585f3c7`（实施代码末次提交 `901c9ef32`；`cd4115c20` 合入 develop 对齐基准；相对 merge-base `498ef641` 改动 131 个文件）
- **交接单**：[`docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **上位口径**：用户决策 Q1 = A——`P-06 v2.2` 为交接单与提案 8 处差异的唯一口径，放行 `compiler/src/fv/{vir_lower,call_graph}.ts` 最小失败关闭补齐。本报告按 `P-06 v2.2` 正文判定（如 `Display.fmt_display`、`FmtError.{CapacityExceeded, SinkFailed}`、`1.0 → "1"`、`-0.0 → "0"`、`"Infinity"`、域摘要 `"gc(..)"` 等）。
- **留出探针**：[`2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/`](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/)（一键复跑：仓库根执行 `bash docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/run_probes.sh`）
- **结论**：**退回返工**——检出 **1 处本单引入的内存健全性缺陷**（插值槽检查时整体移除了外层调用的借用预约，检查器放行在同一调用中使已取视图失效或移走已预约实参的程序），另有 2 项局部修正。其余功能面（词法、定型、`Temp_stmt` 逃逸、`Debug` 合成、浮点格式、`StringBuf` 收缩冻结与分配审计、`FORMAT_ERROR_IN_MEMORY`）探针与撤回变异全部过关。

---

## 1. 门禁实测（主控在导出副本上确定性实测，验收线直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ **52 / 52 通过**（复用 PREFLIGHT 在 `cd4115c2` 上的实测，其后改动只涉回归不读路径；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` 合计 | `S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13` |
| `impact_scan` | 可比文件 6175 个，**预测清单之外的变化 0 处** |
| 新种子 `fuzz` | 种子 `783879001`：退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `783879002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径；复用 PREFLIGHT 判定）；`E42` predicate 149/149、matrix 258/258（`formal_lags=0`） |

关键分项：`E1` 四方一致；`E2` 163 码 / 29 panic 名；`E3` 19 个属性；`E16` 3541 条 run 3519/3519；`E18` 149；`E19` tsc 0 错误；`E23` 健全性缺陷 0；`E26` 64 类 / 4 错误 / 50 常量 / 714 方法一致；`E37` / `E43` 通过；`E48` 13/13（32 位档跳过）；`E49` 21/21；`E50` Clang `runtimeDiffPassed=86`、failed 0，GCC 常驻档通过。

> **门禁盲区说明**：本单的健全性缺陷（§4）全部 52 项门禁与两枚新种子 fuzz 都没有触到——fuzz 变异体当前不生成 `f"..."`，`E23`/`E24` 差分语料也没有插值槽与兄弟实参同宿主的形态。

### 1.1 实施方自报数字核对（铁律 7）

| 实施方自报（提交 `901c9ef32`） | 核对 |
| :--- | :--- |
| `regress` 50/50、`--catalog` 一致 | ✅ 与事实一致（合入 develop 后带入 `E51`/`E52`，主控实测 52/52） |
| `E16` 3519/3519、`E18` 149、`E26` 714 方法、`E42` 149+258、`E48` 13/13、`E50` 86 | ✅ 与事实块一致 |
| `E49` 21/21（含 T21 `p06_2_fmt_interp_tests` 6/6） | ✅ 与事实块一致；验收线在 `/tmp` 副本做撤回变异时单跑该套件，未变异时各用例行为与自报一致 |
| `patch_census` `W +2`，其余零增长 | ✅ 与事实块一致（`W` 为新增 `switch (x.kind)` 遍历入口，对应新 AST 节点在 C99 `ensureDisplayFn`/`ensureDebugFn` 等处的分派，属新特性正常增量） |
| `impact_scan` 0 处预测外 | ✅ 与事实块一致（3 份历史探针按预测翻转） |
| 种子 `783879000` `--n 3000` 2015 变异体 0 缺陷 | 未复跑（主控以新种子 `783879001` / `783879002` 实测，均干净） |
| 5 刀撤回变异 5/5 击杀 | 验收线另做 4 刀不同位置的撤回变异（§3），全部变红 |

---

## 2. 修法性质独立判定

| 改动 | 规则唯一定义处 | 判定 |
| :--- | :--- | :--- |
| 词法插值栈、`InterpStringExpr` 仅入 `PrimaryExpr`、`ast_printer` 往返 | `lexer.ts` + `rd_parser.ts`；`R14 §1.6` / 附录 A | 根本 |
| 0 槽 `literal`、含槽按期望类型定 `str`/`String`、`E0311` | `decl_check/{solver,check,literals}.ts` 单一 `interpTargetType` 口径 | 根本 |
| `Temp_stmt` `str` 逃逸 `E0207` | `ownership/origin.ts` `interp` → `temp` 令牌，复用既有视图逃逸检查 | 根本 |
| 槽 `T: Display` / `E0515` + `fmt.debug` 处方 | `decl_check/check.ts` | 根本 |
| `E0218`（`error`/`AnyError` 禁手写 `impl Display`/`Debug`）、`E0317`（`builtin_default` 防遮蔽） | `decl_check/decl_rules.ts`（`E0317` 走既有成员重叠检验，`builtin_default` 作为织入默认体参与） | 根本 |
| 余归纳 `pub`-only `Debug` | `decl_check/bounds.ts` `satisfiesTrait` 单一定义处 + 双后端合成 | 根本 |
| `StringBuf` 收缩冻结（关 `G-62`）、`f32` binary32 最短往返、`FORMAT_ERROR_IN_MEMORY` | `runtime/c99/rt_core.c` + `compiler/runtime/jrt.ts` | 根本 |
| 控制流壳臂产出视图时 `Temp_stmt` 延至外层语句末（顺手修 `jrt` 既有 UAF） | `backend/js/gen.ts`、`backend/c99/emit_expr.ts` | 根本（见 §7 告知 3） |
| **插值槽所有权检查：`flow.ts` `case "interp"` 先做 `reserveConflict`，再在 `withoutTopCallReserve` 下检查槽表达式** | `verify/ownership/{flow,freeze}.ts` | **有缺陷**：为放行 `fmt.write(mut sb, f"len={sb.len()}")` 这类瞬时只读，把外层调用的**全部**预约（含兄弟实参的 `mut`/视图预约）对整个槽表达式移除，且对所有调用生效（不限 `@std_fmt_sink`）。只检查了槽的**结果**是否与预约相交，没检查槽**内部**的 `mut`/`own`/写操作。见 §4 |
| `@std_fmt_sink` 识别 | `core/ast.ts#stdFmtSinkKindOf`（C99 用：判 `pkgId`，只读实现体属性）与 `backend/js/gen.ts#stdFmtSinkKindOf`（`jrt` 用：不判 `pkgId`，另读 `.jni` 蓝图属性） | **双源**：两后端识别口径不一致，见 §5 R3 |
| `fv/{vir_lower,call_graph}.ts` 6 行 | 按 Q1 = A 放行 | 失败关闭补齐，合规 |

未新增 `TEMP` / `TODO` / `FIXME` 标记。

---

## 3. 撤回变异（`/tmp` 副本，每刀只动一处，测后还原并删除副本）

| # | 撤回内容 | 运行 | 结果 |
| :-: | :--- | :--- | :--- |
| V1 | `decl_rules.ts`：`error`/`AnyError` 手写 `impl Display`/`impl Debug` 的 `E0218` 判定改为恒假 | `spec_corpus --only=E0218` | ❌ 变红：`E0218-N3`～`N6` 4 条“缺 E0218” |
| V2 | `rt_core.c` `__jn_strbuf_into_string`：`cap > len` 收缩分支改为恒不进入（还原 `G-62` 缺陷） | `tests/c99/p06_2_fmt_interp_tests.ts` + 探针 `h05 t_api --rt-audit=alloc` | ❌ 变红：T1–T5 5/6 失败，均为 `[jenny_rt AUDIT] free layout mismatch at __jn_str_release`；探针报 `got (11,8), recorded (1032,8) from StringBuf.with_capacity` |
| V3 | C99 `emit_decl.ts` 自动合成 `Debug`：非 `pub` `enum` 隐藏载荷分支改为恒不进入 | `p06_2_fmt_interp_tests.ts` + 探针 `cross/x1` C99 | ❌ 变红：T4 `C99 check_debug_matrix 输出 -9，期望 4`；探针 `case.jn:28` 断言失败（`Wrap { p: Priv.B(..) }`） |
| V4 | `check.ts` 插值槽 `T: Display` 判定改为恒假 | `spec_corpus --only=E0515-N100,E0515-N101,E0515-P51` + 探针 `neg/dg_d11` | ❌ 变红：`E0515-N100` 缺 `E0515`；探针由 `E0515` 变零诊断 |

（V4 中 `E0515-N101` 未变红属正常：该例测的是泛型调用 `need_dbg<T: Debug>` 的 `Debug` 约束（`BumpArena` 字段），不经插值槽判定。）

---

## 4. 健全性缺陷（本单引入，计入 `soundness_defects = 1`）

**现象**：插值实参与同一调用里的其他实参共享宿主时，槽内对该宿主的 `mut` / `own` / 写操作不再受同调用独占规则约束。检查器零诊断放行，运行期出现悬垂访问。基线不支持 `f"..."`，同形无插值写法在基线和本分支都报 `E0106`，所以属本单引入。

| 探针 | 写法 | 无插值对照 | 本分支 `check` | 运行期 |
| :--- | :--- | :--- | :--- | :--- |
| `sound/s01` | `g(v.as_mut_slice(), f"{grow(mut v)}")`（`grow` 向 `v` 追加 100 个元素触发重分配） | `g2(v.as_mut_slice(), grow(mut v))` 报 `E0106` | **零诊断** | `jrt`：`EXCLUSIVE_VIOLATION`；C99 `--sanitize=asan`：**heap-use-after-free**（`g` 写入旧缓冲） |
| `sound/s02 t_own` | `h(mut sb, f"{eat(own sb)}")` | ——（`own` 移走已 `mut` 预约的实参） | **零诊断** | `jrt`：`[STALE_REF] 位置 sb 取得后已被移出` |
| `sound/s02 t_roview` | `gv(v.as_slice(), f"{clr(mut v)}")` | `gv(v.as_slice(), clr(mut v).to_string().as_str())` 报 `E0106` | **零诊断** | `jrt`：`[STALE_REF] 切片视图的缓冲区已重新分配或释放` |
| `sound/s03 t_bump` | `h(mut sb, f"{bump(mut sb)}")` | `base_bump` 报 `E0106` | 零诊断 | 本例运行期无违例（`mut` 形参按位置传），但规则与无插值写法不同判 |

**根因**：`verify/ownership/flow.ts` `checkExpr` 的 `case "interp"` 对每个槽先调 `reserveConflict(ctx, slot, "read", …)`——只检查槽**结果**的 `PlaceRoot`/`Origin`；随后在 `withoutTopCallReserve(ctx, …)` 中检查槽表达式，**整体移除**当前调用的 `callReserve`。于是槽内部的 `mut v` / `own sb` 看不到兄弟实参已建立的 `mut`/视图预约。这条剥离对所有调用都生效，不只针对 `@std_fmt_sink`。普通调用按左到右求值实参，`v.as_mut_slice()` / `v.as_slice()` 的视图先于插值物化，因此槽内重分配会让视图悬垂。`@std_fmt_sink` 路径也有同类风险：phase 1 先求值槽，phase 2 才取 `out`，如果 `out` 本身是借用宿主的视图型写入器，槽内重分配同样会使其失效。

**设计卡对照**：设计卡 §2.2 #3 写明槽内具名位置“只读借用（检查……与外层 `callReserve` 无写冲突 `E0106`）”，`R01 §2.3` 也规定槽“原地只读借用”。实现只放行了**只读**瞬时借用这一必要例外，却把写/移交的冲突检查一并关掉了，偏离了设计卡。

---

## 5. 返工清单

- **R1（健全性，必修）**：修正 `flow.ts` `case "interp"` 与 `freeze.ts#withoutTopCallReserve` 的配合。槽内的 `mut` 借用、`own` 移交和写操作仍须与外层调用已有预约做冲突检查，冲突时报 `E0106`（与同形无插值写法同判）。只对槽内**瞬时只读、结果非视图**的借用（如 `sb.len()`）放行 `@std_fmt_sink` 所需的两阶段例外。验收标准：
  - `sound/s01`、`sound/s02`（`t_own`、`t_roview`）被拒绝；`sound/s03` 的 `t_bump` 与 `base_bump` 同判；
  - `fmt.write(mut sb, f"len={sb.len()}")`、`h(mut sb, f"{x}")` 等现有正例（T6、`E0311-P4`、`E0207-P41/P42`、`E0515-P51`）保持通过；
  - 在 `spec_corpus` 对应 `E0106` 目录补“一个分支一个文件”的反例（至少：视图实参 + 槽内 `mut` 重分配、`mut` 实参 + 槽内 `own` 移交、只读视图实参 + 槽内 `mut`），在 `@std_fmt_sink` 模拟夹具中补一例槽内 `mut` 宿主；
  - `impact-predict` 把 `docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sound/s01_view_arg_then_slot_mut.jn`、`sound/s02_slot_own_and_ro_view.jn` 列入 `expected_new_reject`，把 `sound/s03_pair_base_vs_interp.jn` 列入 `expected_other_change`（诊断数增加）。
- **R2（规范一致）**：`const` 初值写插值串（`const C: literal = f"abc"`、`pub const C: String = f"a{1}"`）现报 `E0344_NON_CONST_EXPR`。`P-06 v2.2 §3.1.2`“禁止位置”与本单写入的 `R01 §2.3`、`R14 §1.6` 都规定报 `E0105`，应改为 `E0105`（并在 `E0105` 目录补语料）；如认为 `E0344` 更合适，须先走规范修订请用户裁定，不得只改一边。`impact-predict` 列入 `neg/lex_n9.jn`（`expected_other_change`）。
- **R3（双后端单一真值源）**：`@std_fmt_sink` 识别收敛为 `core/ast.ts` 的单一辅助函数，`jrt`（`backend/js/gen.ts`）与 C99（`backend/c99/emit_call.ts`）共用。该函数应同时判 `pkgId === STD_PKG_ID` 并能读到配对 `.jni` 蓝图上的属性。`P06-3` 计划把 `@std_fmt_sink` 标在 `library/std/fmt/mod.jni`，按现状 `jrt` 会下沉而 C99 不下沉：自定义 `Display` 返回 `err` 时，`jrt` 得到 `err(FmtError)` 值，C99 触发 `FORMAT_ERROR_IN_MEMORY`，两后端可观测行为分叉。补一例 `.jni` 声明属性 + `.jn` 实现的配对模拟夹具双后端单测。

返工方须在交接单文末追加 `## 完成情况汇总（返工）`。

---

## 6. 五维留出探针

全部探针在 `/tmp` 用待验树编译器实跑，结果已固化在 `run_probes.sh`。

| 编号 | 维度 | 内容 | 结果 |
| :--- | :-: | :--- | :--- |
| `pos/h01` | 1 | 多槽、`{{`/`}}`、`{{{x}}}`、`f32` `0.1`、`f64` `1.0 → "1"`、`-0.0 → "0"`、`char`/`bool` 槽、`pub` 结构体 `Debug` | ✅ `jrt` / `jrt32` / C99 审计全过 |
| `pos/h02` | 1 | `Debug` 全矩阵：全 `pub`、隐藏字段 `, ..`、空结构体 `{}`、全私有 `{ .. }`、`pub enum` 载荷、私有 `enum` `(..)`、自引用 `heap? Node`（输出 `some(...)`）、显式 `impl Debug` 优先、`String`/`char`/`T?`/`[N]T` 字段转义 | ✅ 三档全过 |
| `pos/h03` | 1 | `error` 的 `Display == format()` 与 `Debug == MyErr.Bad("bad thing")`；`f32` `0.3`、`16777216`、`1e-7`、`3.4028235e+38`、`1e-45`；`f64` `1e+21`、`1e20` 整数记法、`0.000001`、`1e-7`、`NaN`、`Infinity`/`-Infinity`；整数极值；`char`/`str` `Debug` 转义（`\x01`）；`Vec`/元组/`T?`/`heap T` 透明 | ✅ 三档全过 |
| `pos/h04` | 1 | 自定义 `FmtWrite`（计数 2 次，验证 `write_char` 默认体经 `write_str`）；流式 `fmt_display` 传播 `err` 且已写前缀保留；`to_string()` 与 `f"x{b}y"` 遇 `err` 触发 `FORMAT_ERROR_IN_MEMORY` | ✅ 正例三档全过；故障例三档均报 `FORMAT_ERROR_IN_MEMORY` |
| `pos/h05` | 1 | `StringBuf` 全 API：`with_capacity(1024)` 写短串后 `into_string`、`truncate` 非边界返 `err` 且原缓冲不变、`clone`/`==`/`hash` 与 `str` 一致、`len == 0` 收空串、`shrink_to_fit`、`reserve`、`Ord`、`default`、`Debug` 转义 | ✅ 三档全过，C99 `JENNY_AUDIT_LIVE_ALLOCS=0`；`with_capacity(-1)` / `reserve(-1)` 三档均报 `BAD_LENGTH` |
| `pos/h06` | 1 | `impl Display` 内写 `to_string` 覆写默认体（非固有方法，不报 `E0317`）；`f"{w}"` 仍走 `fmt_display` | ✅ 三档全过 |
| `pos/h07` | 1 | `take(if c { "a" } else { String.from_str("bb").as_str() })` | ✅ 本分支通过；**基线 `jrt` 报 `[UAF]`**（本单顺手修复，见 §7） |
| `pos/h08`～`h10` | 1 | 槽内结构体构造、嵌套 `f"..."`、普通串含 `}`、反引号串含 `{`；`take(f"...")` 与壳内插值实参；`f"a{x}" == "a1"` | ✅ 零诊断 |
| `neg/lex_*` | 1 | 未闭合 `{`、孤立 `}`、空槽 `{}`、槽内 `//`/`/* */`/换行、模式位、属性位、`f"{x}}"`、多行 `` f`...` `` 闭合行含槽或非空白 | ✅ `E0105` / `E0119`；`lex_n9`（`const` 初值）报 `E0344`，与规范 `E0105` 不符（R2） |
| `neg/ty_*` | 1 | `val s: str = f"..."`、`return f"..."`、`str?` 返回、入结构体/数组/闭包返回/经 `id()` 透传、`??` 右侧、壳臂、赋值外层 `var` | ✅ 全部 `E0207`；无标注 `val s = f"..."` 报 `E0311` |
| `neg/dg_*` | 1、4 | `E0317`（固有 `to_string` / `write_char` 与 `builtin_default` 同名，不论签名）、`E0218`（`error`/`AnyError` 手写 `Display`/`Debug`）、`E0112`（用户 `@std_fmt_sink`、`@builtin(builtin_default)`）、`E0515`（无 `Display` 槽、泛型无界 / 仅 `Debug` 界）、用户自定义同名 `trait Display` 报 `E0317` | ✅ 码与期望一致 |
| `neg/sb_*` | 1 | `as_str()`/`as_bytes()` 存活期 `push_str`/`into_string` 报 `E0202`；返回局部 `StringBuf` 的 `as_str()` 报 `E0207`；`own` 后再用报 `E0201` | ✅ |
| `sound/s01`～`s03` | 1 | 插值槽内对同调用已预约宿主做 `mut`/`own` | ❌ **健全性缺陷**，见 §4 |
| `cross/x1` | 2、3、5 | 成员导入 `import case.a.{Pt, Pub, mk, mkw}`、`type P2 = case.a.Pt`、模块限定 `a.mk` / `a.Pub.A`；`.jni` 声明 `impl Display for Pt` + `.jn` 实现；跨模块隐藏字段 `Pt { x: 1, .. }` 与 `pkg enum` 载荷遮蔽；局部 `val f: i64` 不影响 `f"{f}"` | ✅ `jrt` / C99 全过 |
| `cross/x2` | 5 | 用户包 `.jni` 蓝图写 `@std_fmt_sink` | ✅ `run` 被 `E0112` 拒绝（与既有 `@operator` 误用同口径） |
| `neg/dg_s3` vs `dg_s4` | 4 | 泛型形参名 `Display` 遮蔽内建 trait vs 改名 `T` | 除 `E0316` 外多一条 `E0343`；`neg/dg_s3c_baseline_shadow`（`fn f<Display>(x: Display)`）与基线同形 `fn f<Hash>(x: Hash)` 在基线即同样多报 `E0343`，属基线既有的遮蔽后级联诊断，与本单无关，不影响合法性结论 |

**`@std_fmt_sink` 声明身份路径（成员导入 / 模块限定）**：需要真实 `std` 包，本单不落地 `library/std/fmt`，仓库内只能用单测里的内存模拟包验证（T6）。验收线核对了 T6 的覆盖面：限定调用 `fmt.write`/`fmt.writeln` 正例双后端执行、3 种自借用 `E0106`、`BoundedSink` 错误值传播；未覆盖成员导入 `import std.fmt.{write}`、槽内 `mut` 宿主以及 `.jni` 声明属性的配对（并入 R1、R3）。

---

## 7. 需留意事项（告知）

1. **门禁盲区**：本单健全性缺陷 52 项门禁与 2 枚新种子 fuzz 均未覆盖到（fuzz 不生成插值串，差分语料无“插值槽与兄弟实参同宿主”形态）。建议返工时把 `sound/` 形态补进 `spec_corpus`；fuzz 是否引入插值变异留后续排期。
2. **32 位 C99 覆盖**：本机缺 32 位 C 头文件，验收探针的 32 位档改跑 `jrt --target-bits=32`；主控 `E48` 32 位档同样跳过。C99 真 32 位档需在具备环境的机器或 Windows 32 位流水线补测。
3. **顺手修复的基线 `jrt` 缺陷**：基线 `jrt` 对 `take(if c { "a" } else { String.from_str("bb").as_str() })` 报 `[UAF]`（C99 ASan 干净，属 `jrt` 参考执行生命周期问题），本单在 `gen.ts` 把壳臂视图临时量延到外层语句末后修复（探针 `pos/h07` 锁住）。台账未登记过此条，不另登记。
4. **`G-62` 总览行写法**：实施方在 `spec_gap_ledger.md` 总览表除把状态改为“待验收”外，还整体改写了末列处置文字（原文“按 `P06-Q11 = A` 修订：`cap > len` 时强制收缩到 `8 + byte_len`；随 `P06-2` 同批改 `RT-Vol.1 §2.3` 并实现”被替换）。新文字保留了裁定要点，详情卡状态轨迹按追加写法写入，不影响追溯；提醒后续按“只更新短状态”的口径操作。本轮结论为退回，验收线未追加台账与提案状态。
5. **`@spin if` 中的插值串**：`@spin if f"a" == "a"` 报 `E0344`（设计卡 FC-4 写的是 `E0355`）；规范未点名此位置的码，两码均失败关闭，不列入返工。
6. **契约子句中的插值串**：`requires f"{w}" == "w"`（`w` 为用户 `impl Display` 类型）零诊断放行，与本分支 `requires w.to_string() == "w"` 同口径；设计卡 FC-4 曾写“禁入 `requires`（`E0801`）”，但规范未作此要求，不列入返工。

## 8. 流程摩擦

无。
