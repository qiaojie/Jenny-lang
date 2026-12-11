# FFI-1 独立验收报告：`ptr<T>` 合并为 `RawPtr`/`RawMutPtr`、`raw(mut)`、块级 `mask [Unsafe]` / `@unsafe_api`、`FfiSafe`、`Phantom<T>` 与关闭 `D385`

- **任务**：`T-20261211-ffi-1-raw-phantom-unsafe-api`（批次 `B-20261211-ffi-1`）
- **交接单**：[`docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md`](../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)；任务日志：[`docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md`](../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md)
- **验收线**：`claude-acceptance`，2026-12-11（报告文件名按编排提示词取 `2026-12-10_…`）
- **验收对象**：合并基准后的提交 `7c138054`（Merge `develop` `c3fb906e` 进任务分支；实施方最后代码提交 `4a4edd3e`），merge-base `c3fb906e`，相对基准改动 211 个文件
- **结论**：**退回返工**（本单范围内 2 处漏网 + 1 处语料缺口；另有 `regress --full` 硬红线 2 项，经基线对照确认属 `develop` 既有、与本单无关，已登记 `D451`）

---

## 1. 合并解冲突清单

本轮验收前，验收线把最新基准 `develop`（`c3fb906e`）合进任务分支，生成唯一一笔 Merge commit `7c138054`。

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/design/specs/proposal/README.md`（§1.1 `v0.3` `M0.3.1` 提案总表，`P-02` / `P-39` / `P-30` 三行） | 本单把 `P-02`、`P-39` 两行状态改成「`FFI-1`（`P39-3`）自检通过，待独立验收」；同一时间，`develop` 一侧（`P-30` 现行基线校订单）改写了这三行所在的连续段：`P-02` / `P-39` 改成「已整案拍板，就绪起跑」，`P-30` 改成「已完成 2026-12-11 现行基线校订（附录 F），就绪待开工」并更新要点（`JnTypeDict.pred_mask` 64 位 0 膨胀 80B） | **`P-02`、`P-39` 两行取本单**（本单状态比基准的「就绪起跑」更新，且属本单收口范围）；**`P-30` 行取 `develop`**（本单没动 `P-30`，基准是该行的最新真值）。冲突段外的 `P-23b` / `P-16` / `P-29b` 等行由 git 自动合入 `develop` 版本 |

合并后实测：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全部零漂移；`develop` 新带入的 `library/std/slice/{mod,ops,search,sort}.jni`、`library/std/mem/mod.jni`、`library/std/mod.jni` 逐个 `jenny check` 零诊断（这几个文件都没用到本单退役的 `ptr<T>`）。`develop` 这次没有改 `compiler/`，只改了文档和 `library/std`。

---

## 2. 主控实测事实（导出副本，直接采用，未重跑）

| 项目 | 实测 |
| :--- | :--- |
| `regress --full --fast` | ❌ **48 / 50**（退出码 1）：`E20` 参考执行、`E49` C99-0 ABI 单测（15 / 16）失败，其余 48 项全绿（`E16` 3278 条 `run 3256/3256`、`E34` capability 跳过 0、`E42` `predicate 143/143, matrix 245/245 (compiler_lags=10, formal_lags=0)`、`E48` 13 / 13、`E50` `runtimeDiffPassed=76, failed=0`、`E16x` 3278 × 2 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `98 / 41 / 5 / 214 / 161 / 32 / 13` |
| `impact_scan` | 可比文件 9028 个；预测外变化 **0** |
| 新种子 fuzz | 种子 `836491001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | 种子 `836491002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check`（X1–X6） | `--mode lean` 退出码 0，X1–X5 ✅ |

### 2.1 硬红线 `E20` / `E49` 的根因核查（基线既有，非本单引入）

| 门禁 | 失败点 | 分支 `7c138054` | merge-base `c3fb906e` 基线副本 | 根因 |
| :--- | :--- | :--- | :--- | :--- |
| `E20` | `exec_tests.ts`「D340 #3 std.mem CLI」：断言 `run library/std/mem/mod.jni` 输出含「通过 1，未通过 0」 | ❌ 实得「3 项，通过 3，未通过 0」 | ❌ 同样失败，输出一致 | `develop` `f062e498`（S0 冻结 `std.mem` 英文蓝图）把该文件的测试块从 1 个增至 3 个，断言写死的旧计数没跟着改 |
| `E49` | T13 `p1b_codegen_tests.ts`「P2B_E0339-P54_blueprint_tests_parity_and_dedup」：断言全依赖收集 2 条 | ❌ 实得 4 条（46 / 47） | ❌ 同样 46 / 47，失败信息逐字一致 | 同上（多出的 2 条正是 `std.mem` 新增的测试块） |

两项在基线和分支上的表现完全一致，失败断言只与 `std.mem` 测试块数量有关，与本单改动的 `raw` / `mask [Unsafe]` / `Phantom<T>` 路径无关。已领号登记 **`D451`**（`docs/ledger/compiler.md`）。实施方提交态 `4a4edd3e`（合并基准前）自报 `regress` 50 / 50、`E49` 16 / 16，与「失败由合并基准带入」相符。

---

## 3. 五维留出探针（`docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/`，复现：`bash run_probes.sh <compiler 目录>`）

每个探针都是带 `Tapestry.toml`（`allow_effects = ["Unsafe"]`，`H23` 为空授权）的独立包。

| 编号 | 维度 | 构造 | 期望（规范依据） | 实测 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H01 | ① 本地 | `raw Pt` 读 `p.x`、`raw(mut) Pt` 调内层方法 `p.sum()`、`raw? Pt` 经 `!= null` 窄化后读 `p.y` | 3 × `E0339`（R08 §2.5 #7，关 `D385`） | 3 × `E0339` | ✅ |
| H14 | ②③ 成员导入 / 别名 / 模块限定 / 泛型 | `type PP = raw m.Pt`、成员导入 `Pt`、`<T: NonView> raw T`、`p?.x`、`raw raw Pt`、`(p).x`、`raw Vec<i64>` 调 `len()`、解构 `val Pt { x, y } = p` | 读字段 / 调内层方法一律 `E0339`；解构 `E0345` | 7 × `E0339` + `E0345`；`raw(mut)` 字段赋值见 H14b | ✅ |
| H08 | ①② | 别名 `type P = raw i32` 的 `read`、`p.cast<u8>().read()`、`is some(q)` 窄化后 `q.read()`、泛型 `raw T` 的 `read`、`write`、`raw raw i32` 的 `read`，全部在块外 | 6 × `E0611`（R04 §5.2） | 6 × `E0611` | ✅ |
| H09 | ①② | 块外 `.as_ptr()`：别名 `type V = Vec<i32>`、`heap Vec<i32>`、`[4]i32`、`String`、`str`、`[]i32` | 6 × `E0611` | 6 × `E0611` | ✅ |
| H09b | ① | 块内对只读 `[]i32` / `String` / `str` 调 `.as_mut_ptr()`；`mut Vec` / `mut []i32` 正例 | 只读宿主 `E0339`；正例无 `E0339` / `E0611` | 3 × `E0339`；正例只报现行规则 `E0311`（`val` 结果类型须本行可见，与本单无关） | ✅ |
| H10 | ⑤ 多入口 | `trait` 默认方法体、块外定义的闭包体、`mask [Lock]` 块内的 `p.read()` | 3 × `E0611`（闭包按词法继承所在位置，Q1(1)） | 3 × `E0611` | ✅ |
| H02 | ② 成员导入 + 别名 | `import sub.m.{danger, S}`：块外 `danger(1)`、`S.make()`、**`type Al = S` 后 `Al.make()`**、`s.get()`（`s: Al`）、`danger` 作值 | 每处 `E0611`（P-02 §4.1 R-2b） | `danger(1)`、`S.make()`、`s.get()`、作值均 `E0611`；**`Al.make()` 零 `E0611`** | ❌ F1 |
| H06 | ① 本地别名 | 同文件 `type Al = S`，块外 `S.make()` vs `Al.make()` | 两处都 `E0611` | 仅 `S.make()` 报；**`Al.make()` 漏** | ❌ F1 |
| H06b | ②③ | 成员导入别名 `type Al = S` 与模块限定别名 `type Al2 = m.S` 调 `@unsafe_api` 关联函数 | 三处都 `E0611` | 仅直接写的 `S.make()` 报；**`Al.make()`、`Al2.make()` 都漏** | ❌ F1 |
| H03 | ③ 模块限定 | `m.danger(1)`、`m.S.make()`、`s.get()`（`s: m.S`）、`m.danger` 作值 | 4 × `E0611` | 4 × `E0611` | ✅ |
| H04 | ④ 同名异源 | `sub.a.S.get`（`@unsafe_api`）与 `sub.b.S.get`（普通）同名 | 只对 `a.S` 报 `E0611` | 只报 `a.S` 一处 | ✅ |
| H04b | ④ 局部遮蔽 | 形参 `danger: fn(i64) -> i64` 遮蔽同名 `@unsafe_api` 函数并调用，对照改名版 | 遮蔽版除 `E0316` 外与改名版一致（都无 `E0611`） | 遮蔽版只报 `E0316`，改名版零诊断 | ✅ |
| H05 | ⑤ 配对 | `.jni` 声明 `@unsafe_api`、`.jn` 省略，`.jn` 另一函数块外调用 | `E0611` | `E0611` | ✅ |
| H22 | ① 微矩阵 1/2 | `raw → raw(mut)`、`raw? → raw`、`raw? → raw(mut)?`、`*p`、`raw str`、`raw dyn Eq`、裸 `raw i32?`、`raw (i32?)`、`p < q`；正例 `raw(mut) → raw` / `raw?`、`raw(mut)? → raw?`、`p == q` | 反例 `E0345` × 4、`E0203`、`E0304`、`W0304`、`E0339`（禁 `Ord`）；正例零诊断 | 全部符合 | ✅ |
| H22b | ① 微矩阵 3 | 非可空 `raw i32` / `raw(mut) i32` 写 **`p == null`**、**`p != null`**、`is null`、`is some(q)`；对照 `heap` / `gc` / `i64` 写 `== null` | P-02 §8.3：非可空 `raw` 写 `is null` / `is some` / `== null` 报 `E0345` | `is null` / `is some` 报 `E0345`；**`== null` / `!= null` 三处零诊断**；对照组 `heap` / `gc` / `i64` 均 `E0345` | ❌ F2 |
| H20 | ① `FfiSafe` | `<T: FfiSafe>` 代入 `bool` / `char` / `enum` / `Phantom<i64>` / `raw Node`（反例），`raw raw i32` / `[4]u8` / `raw? f64` / `usize` / `raw void`（正例） | 反例 `E0515`，正例零诊断（P-02 §6.1，Q1(3)） | 5 个反例各 `E0515`，正例零诊断 | ✅ |
| H21 | ① `@safe_send` | 含 `Phantom<gc Node>` 的 `@safe_send` 结构、`C<gc Node>` 泛型实例 vs 只含 `raw` + 标量的结构 | 只豁免直接 `raw` 字段，其余照常递归（P-02 §4.4） | 两个反例 `E0515`，两个正例零诊断 | ✅ |
| H23 | ① 授权 | 空授权包声明 `@unsafe_api`、`@safe_sync`，写 `mask [Unsafe]` 块 | 2 × `E0612`、`E0204` | 2 × `E0612`、`E0204` | ✅ |
| H30 / H30L | ①②③ `Phantom` 穿透 | 泛型 `RawVec<T: NonView> { m: Phantom<T> }` 带 `drop`，跨模块经成员导入 / 别名 / 模块限定实例化为 `RawVec<gc Node>` / `RawVec<GcWrap>`；`RawVec<i64>` 对照 | 含强 `gc` 时 `E0213`（post_inst） | 反例 `E0213`，`RawVec<i64>` 零诊断 | ✅ |
| H32 | ① `Phantom` 协议 | `Phantom<str>`、`Phantom<S>.clone()`（`S` 非 `Clone`）、`Phantom<i64>` 的 `clone` / `hash` | `E0515`；条件 `Clone` 不满足 `E0339`（Q1(2)） | 符合 | ✅ |
| H35 | ① `TreeOnly` 穿透 | `Phantom<borrow S>` 作字段 / 形参，对照 `Vec<borrow S>`；`gc Phantom<borrow S>`、`gc HG<borrow S>` | 只有装进非树宿主时报 `E0335`（R06 §9） | 前者零诊断（与 `Vec<borrow S>` 一致），两个 `gc` 宿主各 `E0335` | ✅ |
| H34 | ⑤ 配对 + 运行 | `.jni` `jenny_test` 断言 `sizeof<Phantom<String>>() == 0`、`alignof == 1`、`sizeof<W>() == 2`（`u8, Phantom, u8`）、`sizeof<G<String>>() == 8`、`Vec<Phantom<i64>>` 推入两次（含 `Phantom {}` 期望类型推断）、`==` 判等；`.jn` 实现 `sz()` 返回 `5` | `jrt` 与 C99 均通过 | `jrt` 1 / 1 通过；C99 64 位 1 / 1 通过；`check --target-bits=32` 零诊断（本机缺 32 位 C 头文件 `bits/wordsize.h`，不含 `Phantom` 的最小程序同样无法编译，属环境限制，与 `E48` 32 位跳过一致） | ✅ |
| H14b / H14c | ① 赋值 | `mut p: raw(mut) Pt` 写 `p.x = 3`；对照 `handle(own)` / `handle` 写 `h.x = 3` | R08 §2.5 #7：`E0339` | 都报 `E0348`（能力缺口提示），句柄形态在基线同样报 `E0348` | ⚠️ 基线既有，登记 `D452` |

### 3.1 本单范围内的漏网（须返工）

- **F1（健全性：`@unsafe_api` 边界可绕过）**：经**类型别名**调用带 `@unsafe_api` 的关联函数（`type Al = S; Al.make()`，本地别名、成员导入别名、模块限定别名 `type Al2 = m.S` 三种都漏），放在 `mask [Unsafe]` 块外**零诊断**；直接写 `S.make()` / `m.S.make()` 则正确报 `E0611`。根因：`verify/ffi/unsafe_boundary.ts` 的 `typeHostOfExpr` 遇到别名时把别名自身的名字（`Al`）当宿主名返回，`isMethodUnsafeApi("Al", "make")` 查不到 `S.make` 上的属性。该路径因本单新增 `@unsafe_api` 才可达，属本单引入。按规范，这会让调用方在没有显式 `mask [Unsafe]` 的情况下调用不安全接口，等于绕过 P-02 R-2b 的防漏边界，计为 **1 处本单健全性缺陷**。
- **F2（规则漏报）**：对非可空 `raw T` / `raw(mut) T` 写 `p == null` / `p != null` 零诊断，P-02 v3.2 §8.3 微矩阵 3 和交接单 §1.2 #2 都明文要求报 `E0345`（`is null` / `is some` 已正确报）。同形的 `heap` / `gc` / `i64` 都报 `E0345`，所以是 `raw` 在相等比较对 `null` 的兼容判定上被当成了可空。运行期 `raw` 本就失败关闭，不构成内存违例，不计入健全性缺陷。
- **G1（语料缺口，撤回变异 MA3 暴露）**：撤回 `compat.ts` 对 `raw → raw(mut)` 的方向拦截后，`E0345` 规范语料 547 条全绿，只有 `tests/ffi/run_tests.ts` T1 一条单测变红；交接单完成标准 3 ② 要求微矩阵逐格正反例进 `spec_corpus`，`raw → raw(mut)` / `raw? → raw(mut)?` 反例格缺语料。

---

## 4. 撤回变异（在 `/tmp/ffi1_mut` 副本逐刀执行，每刀后还原，最终与验收 worktree `compiler/src` 逐文件比对一致后删除）

| 编号 | 撤回内容 | 靶标 | 实测 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| MA1 | `sema/predicates.ts` `FFI_SAFE_SCALARS` 加回 `char` | `spec_corpus --only=E0515,E0601`、`tests/ffi/run_tests.ts`、`tests/sema/run_tests.ts`、`formal_diff` | 语料 144 / 144 仍绿；`ffi` T4 红（`char 应触发 E0601，实得 null`）、`sema` 单测红、`E42` 红（`pred.scalar.char ffiSafe: expected=no, actual=yes`，142 / 143） | ✅ 被锁（语料不覆盖 `char`，由单测与形式化锁住） |
| MA2 | `verify/ffi/unsafe_boundary.ts` 类别 ①（`raw` 受控方法）块外判定改为恒假 | `spec_corpus --only=E0611` | `E0611-N1`、`N2`、`N3`、`N4`、`N12` 失败（缺 `E0611`），8 / 13 | ✅ 被锁 |
| MA3a | `decl_check/compat.ts` `typeSame` 去掉 `raw` 的 `mut` 区分 | `spec_corpus --only=E0345,E0611,E0339`、H22 | 852 / 852 全绿，H22 的 `E0345` 条数不变（4 条）——此处不在方向判定的实际路径上，属等价变异 | — |
| MA3 | `decl_check/compat.ts` 第 130 行 `isRawMut(want) && !isRawMut(act)` 拦截改为恒假 | `spec_corpus --only=E0345`、`tests/ffi/run_tests.ts`、H22 | 语料 **547 / 547 全绿**；`ffi` T1 红（`raw -> raw(mut) 应报 E0345，实得 []`）；H22 `E0345` 4 → 2 | ⚠️ 只由单测锁住，语料缺格（G1） |
| MA4 | `unsafe_boundary.ts` `E0612` 判定改为恒假 | `spec_corpus --only=E0612`、`tests/ffi/run_tests.ts` | `E0612-N1`～`N3` 失败（缺 `E0612`）；`ffi` T3 红 | ✅ 被锁 |

实施方自报的 6 刀（M1–M6）与本表不重复；MA1–MA4 中 3 刀被语料或单测锁住，MA3 只靠单测锁住。

---

## 5. 五项强制核查

1. **实测核对**：实施方报的 `E16` 3278 条 `run 3256/3256`、`E26` 58 类 / 3 错误 / 50 常量 / 668 方法、`E34` capability 0、`E42` 143/143 与 245/245、`E50` 76 / 0、`patch_census` 合计 `98 / 41 / 5 / 214 / 161 / 32 / 13`，与主控在 `7c138054` 上的实测一致；实施方 fuzz 种子 `836491000` 与主控 `836491001` / `836491002` 均为 0 / 0。`regress 50 / 50` 与 `E49 16 / 16` 是合并基准前在 `4a4edd3e` 的数字，合并后因 `D451` 变为 48 / 50，不属虚报。
2. **修法性质**：
   - `D385`（`raw` 禁自动脱壳）：**根本**。`member_access.ts` 与 `verify/ffi/raw_typing.ts` 在成员解析的唯一入口把 `raw` / `raw(mut)`（含可空）排除出自动脱壳分支，只认 `RawPtr` / `RawMutPtr` 内建闭集；H01、H14 五维探针全部命中。
   - `raw` 类型判定：**根本**，单一真值 `core/raw_type.ts`（`isRawRef` / `isRawMut` / `RAW_UNSAFE_METHODS` / 取址宿主集）供 `compat`、`member_access`、`unsafe_boundary` 共用，无平行表。
   - 块级 `mask [Unsafe]` / `@unsafe_api`：结构为**根本**（`verify/ffi/unsafe_boundary.ts` 唯一入口，按 AST 全形态遍历，闭包按词法继承，符合 Q1(1)）；F1 是该入口内 `typeHostOfExpr` 漏做别名展开的**局部漏路径**，修法应是在同一入口展开别名后再查宿主（同函数里实例方法分支已用 `expandAliasWithMap`），不需要新增结构。
   - `FfiSafe` / `@safe_send` / `@safe_sync` / `Phantom<T>`：**根本**，在 `predicates.ts` 单一谓词表内归纳，`Phantom<T>` 复用空结构体 ZST 布局路径，无平行表；协议登记符合 Q1(2)（`Eq` / `Hash` / 条件 `Clone`，无 `Default`）。
   - 无新增 `// TEMP`。
3. **台账只追加**：`D385` 总览状态改为「已实施修复，待独立验收」，详情卡片状态轨迹末尾追加，未删改既有内容。因本轮退回返工，验收线**不追加** `D385` 的「已验收」，也不改提案状态行与 `todo.md`。本轮验收线新增 `D451`、`D452`（总览行 + 详情卡片）。
4. **健全性与熔断**：本单健全性缺陷 1（F1，首轮发现，根因清晰，可自动返工）；`D451`、`D452` 为基线既有，不计入。
5. **运行期夹具前置校验**：`tests/ffi/run_tests.ts` T6 / T7 的双后端实跑经 `prepareCheckedCoreProgram`（先跑完整 `check`，有诊断即失败）再执行，失败关闭反例按 `unrunnable` 分类断言，无需豁免表。

---

## 6. 结论

**退回返工。** 本单主体（`ptr<T>` 退役、`raw(mut)` 文法、`D385` 封堵、`FfiSafe`、`@safe_send` / `@safe_sync`、`Phantom<T>` 全栈与 0B 运行态、四大真值源与 `E42` 零滞后）实现扎实，五维探针 25 组里 21 组全符合。但 `@unsafe_api` 经类型别名调用可绕过 `mask [Unsafe]`（F1，健全性），非可空 `raw` 写 `== null` 漏报 `E0345`（F2），属本单范围内、根因清晰的局部漏路径，按 SOP §5 第 4 条首轮自动返工。

### 6.1 必改清单

1. **F1**：`verify/ffi/unsafe_boundary.ts` 的 `typeHostOfExpr`（及 `resolveUnsafeApiTarget` 中关联函数路径）对类型别名先做别名展开，再取名义宿主名查 `@unsafe_api`（本地 `type Al = S`、成员导入别名、模块限定别名 `type Al2 = m.S`、泛型别名都要覆盖）；补 `E0611` 反例语料至少 3 条（本地别名、成员导入别名、模块限定别名 `Al.make()` 块外调用），并补「块内经别名调用」正例与「`Al.make` 作值」反例。
2. **F2**：非可空 `raw T` / `raw(mut) T` 与 `null` 做 `==` / `!=` 比较报 `E0345`（与 `heap` / `gc` 同一判定入口，P-02 §8.3）；可空 `raw? T` / `raw(mut)? T` 的 `!= null` 窄化保持可用。补反例语料（`raw == null`、`raw(mut) != null`）与正例（`raw? != null` 窄化）。
3. **G1**：为微矩阵 2 的 `raw T → raw(mut) T`、`raw? T → raw(mut)? T`（拒收只读）各补一条 `E0345` 规范语料，使撤回 `compat.ts` 第 130 行拦截时 `spec_corpus` 直接变红。
4. **文档对齐**：任务日志「## 请验收线确认项」第 3 条（`Phantom` 登记 `Default`）和第 5 条（闭包重置 `inUnsafeMask = false`）已被用户决策 Q1(1)(2) 推翻，实现也是按 Q1 做的；请在两条末尾追加「已由 Q1 取代，实际口径见 §7.1」，避免后续单误读。
5. 返工方须在交接单文末追加 `## 完成情况汇总（返工）`。

---

## 需留意事项（告知）

1. **硬红线 `E20` / `E49` 属 `develop` 既有（新登记 `D451`）**：`develop` `f062e498`（S0 冻结 `std.mem` 蓝图）给 `library/std/mem/mod.jni` 增加了测试块，`exec_tests.ts`「D340 #3」与 `p1b_codegen_tests.ts`「P2B_E0339-P54」的写死计数过期。merge-base 基线副本 1:1 复现，与本单无关。需要 `develop` 侧先修好；否则本单返工后再合入基准，`regress --full` 仍是 48 / 50，复核时还会撞同一硬红线。
2. **新登记 `D452`（基线既有）**：经 `handle(own)` / `handle` / `raw(mut)` 给内层字段赋值（`h.x = 3` / `p.x = 3`）报 `E0348` 能力缺口，而不是 R08 §2.5 #7 规定的 `E0339`；结论仍是拒绝，句柄形态基线同样如此，与 `D385` 读取路径根因独立。
3. **`D385` 本身已正确封堵**：读字段、调内层方法、`p?.x`、多级 `raw`、别名 / 导入 / 泛型路径全部报 `E0339`；本轮退回不是因为 `D385`。
4. **32 位 C99 运行未能实测**：本机缺 32 位 C 头文件（`bits/wordsize.h`），任何程序都无法用 `--backend=c99 --target-bits=32` 编译；`Phantom<T>` 的 32 位只验到 `check --target-bits=32` 零诊断，与 `E48` 的 32 位跳过一致。
5. **交接单 `Phantom<borrow T>` 报 `E0335` 的口径**：按 R06 §9，`E0335` 只在 `TreeOnly` 值装进非树宿主（如 `gc`）时触发，单独声明 `Phantom<borrow S>` 不报（与 `Vec<borrow S>` 一致）；实现按规范，`ffi` T5 也是按「装进 `handle` 报 `E0335`」写的，交接单完成标准 ⑤ 这句只是简写。
6. **用户决策 Q1(3) 的偏离已落实**：`E0601` 在 R15 标「已分配」，`FfiSafe` 泛型约束按 `E0515` 落地，`ffi_safe.ts` 入口由 `ffi` T4 单测覆盖（撤回变异 MA1 证实锁住）。

## 流程摩擦

1. **编排提示词的硬红线规则与基线既有失败冲突**：规则要求带【硬红线】（`regress --full` 未全绿）时严禁给 `PASS` / `PASS_WITH_NOTES`，但本轮的 2 项失败在 merge-base 基线上 1:1 复现，由基准 `develop` 带入，本单返工改不了（改那两处断言超出本单范围，铁律 9）。本轮因本单自身有漏网照常退回，但只要 `D451` 没在 `develop` 修好，复核轮就算本单全部修好也只能给 `NEED_HUMAN`。处理：登记 `D451` 并写进告知，提请 `develop` 侧先修。
