# C99-2a 核心同步代码生成器、原生编译驱动与 CLI 贯通 —— 独立验收报告

- **任务**：`T-20261207-c99-2a-codegen-core`（批次 `B-20261207-c99-2a-codegen-core`）
- **验收线**：`claude-acceptance`，2026-12-07
- **验收对象**：`92b7df22`（相对 merge-base `caaf8126`，改动 40 个文件，约 +12.7k 行；实现提交 `94a92e66`、`b4bf8461`）
- **基线对照副本**：`/tmp/jenny_orch_export_ihfHt9`（merge-base，只读）
- **留出探针**：[`2026-12-07_c99_2a_codegen_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)
- **结论**：**退回返工**

---

## 1. 门禁事实（主控实测，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 49 / 49（复用 PREFLIGHT `d28fecd5` 实测；E16x `--full` 实跑通过：3193 条 × 5 遍 + CLI 抽检 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `78 / 29 / 5 / 243（+1）/ 121 / 47 / 12`（+1 为 `type_utils.ts` 注释里引用的规范条款号，不是轮次补丁标记，认可） |
| `impact_scan` | 可比文件 8512 个，预测外变化 **0** |
| 新种子 fuzz | `423328001`：健全性缺陷 0 / 0，审计缺陷 0，R5b 0；`423328002`（`--gc-fault`）：同为 0 |
| `formal_check` | 未跑（未触及 `formal/`，复用 PREFLIGHT 判定） |
| E43 / E37 / E40 / E49 | ✅（E49 9/9，含 `T08` D398 锁与 `T09` core_tests） |

验收线本地补跑：`node tests/c99/core_tests.ts` **11 / 11 通过（5890ms）**，与实施日志一致。

门禁全绿，但门禁只覆盖实施方自写的 11 个夹具。下面的留出探针按 jrt 逐函数对拍，查出多处实施方夹具没有覆盖的缺陷。

---

## 2. 五维留出探针

方法：每个探针文件里写若干零参 `p_*` 函数，先 `jenny check` 零错误；jrt 侧用 `harness/jrt_vals.ts` 直接取返回值；C99 侧逐个 `jenny run --backend=c99 --fn <f> --rt-audit=alloc`，比对返回值或故障码，并要求 `live_allocs == 0`。

| 编号 | 维度 | 探针 | 结果 |
| :-: | :--- | :--- | :--- |
| H01 | 1 本地 | `local/h01_scalar.jn` 23 项（i8/u8/i16/i32/i64/u64 溢出、`MIN/-1`、`MIN%-1`、移位 63/64、负数右移、`wrapping_*`/`saturating_*`/`checked_*`、`as` 截断、位计数、`rotate_left`、复合赋值溢出） | 23/23 结论一致；但 H11 证明其中 3 项“同码一致”是巧合（见 F1） |
| H02 | 1 本地 | `local/h02_str.jn` 25 项（P-40：UTF-8 串、空串、`str` 字面量、i64、u8、bool/char、元组、结构体、枚举、数组 `hash`；`find`/`slice`/`trim`（含 `0x0B`）/码点遍历/`push_str`/比较/区间下标/越界/`from_utf8`/`from_utf8_lossy`） | 22 一致；**3 项 C99 编译失败**：`i64?.hash()`（F7）、`Ordering.Less` 模式（F5）、同一函数两次字符串区间下标（F6） |
| H03 | 1 本地 | `local/h03_ctl.jn` 16 项（`?` 循环内带 `String` 局部、错误变体解构、泛型 trait 约束、默认方法、`Vec<heap dyn>`、字符串 `match`、元组 + 可空嵌套 `match`、`while`/`break` 清理、栈闭包 `own` 捕获、`Vec<heap fn>`、三步覆写、`Vec<String?>` + `??`、结构体记录模式） | 11 一致；**5 项失败**：`own` 捕获泄漏（F2）、`Acc.new()`（F3）、`Vec<heap dyn>` 遍历崩溃（F9）、`Vec<heap fn>` C 编译失败（F8）、`[N](i64, i64?)` C 编译失败（F7） |
| H04 | 1 本地 | `local/h04_assoc.jn`：用户类型关联函数 `Cnt.new()` / `Cnt.with(41)`、栈闭包 `own` 捕获（已用 / 未用） | **4/4 失败**：关联函数 `UNRESOLVED_IDENT`（F3）；`own` 捕获两例 `live_allocs=1`（F2；jrt 不支持此写法，报 unrunnable） |
| H05 | 1 / 5 | `local/h05_trait.jn`：两个 trait 经泛型约束与 `dyn` 分派、内建类型 `impl`、`impl<T> W<T>` 里的 `sizeof<T>()`、`impl<T> Sz for W<T>` | 2 一致；**2 项 `LAYOUT_EVAL_FAILED`**（F4） |
| H06 | 1 / 5 | `local/h06_gen.jn`：`impl<T: NonView> W<T>` / `Stack<T>` 方法、泛型函数 `sizeof<T>`、常量泛型 `<T, const N: isize>`、类型集 `<T: i32 \| i64>` | 类型集与泛型函数一致；**泛型结构体 impl 方法 3 项 CLI 未捕获异常崩溃**（F4/F9），**常量泛型 `N` 取值 `UNRESOLVED_IDENT`**（F4） |
| H08 | 32 位 | `local/h08_32bit_only.jn`，`--target-bits=32` 真 `-m32` | ✅ `isize.BITS=32`、`sizeof<isize>()=4`、`String=8`、`Vec<i64>=12`、`[]i64=8`、`isize.MAX=2147483647`、`isize` 溢出故障、`usize.MAX.wrapping_add(2)=1`、`(i8,i64)` 尺寸 16 / 对齐 8；64 位下 `val b: i32 = isize_val` 正确报 `E0345` |
| H09 | 1 本地 | `local/h09_order.jn` 13 项（实参求值序、`&&`/`\|\|` 短路副作用、`v[i()] += k()` 求值序、Vec/数组越界与负下标、嵌套元组字段覆写、`while` 中 `continue`/`break` 清理、多层提前 `return` 清理、`Vec<Vec<String>>`、浮点运算、NaN 转整、浮点转字符串） | 12 一致；**`(0.1+0.2).to_string()` 静默分歧**（F10） |
| H11 | 1 本地 | `local/h11_minlit.jn`：`val a: i8 = -128`、`i32 = -2147483648`、`i64 = -9223372036854775808`、实参 `take16(-32768)` | **4/4 C99 误报 `INTEGER_OVERFLOW` 故障**，jrt 正常返回（F1） |
| H12 | 1 本地 | `local/h12_fstr.jn`：NaN / inf / f32 / 整数值浮点 / `1e-6` 的 `to_string` | 1 一致，**4 项分歧**（F10） |
| H13 | 2 / 3 / 4 多包 | `pkg/`（`Tapestry.toml` + 依赖 `dep`）：`import dep.{twice, Pair, sum}` 成员导入、`type P2 = dep.Pair` 别名、`dep.Kind.Two(v)` 限定变体模式、两模块同名结构体 `Node`、两模块同名常量 `LIMIT`、两模块同名私有函数 `helper` | 成员导入、别名、限定变体、同名结构体（`sizeof` 正确为 8）、同名常量 ✅；`dep.sum(...)` 模块限定调用 `UNRESOLVED_IDENT`、同名私有 `helper` `MONO_FN_NOT_FOUND`（多模块属 C99-2b 范围，见告知 2） |
| H14 | 5 `.jni`/`.jn` 配对 | `blueprint/calc.{jni,jn}`：`pub error`、带 `invariant` 的结构体、`requires`/`ensures`/`old(...)`、`=> v`、`=> err(E.V)`、`test "..."`、契约违例、溢出故障 | ✅ `jenny test --backend=js` 与 `--backend=c99 --rt-audit=alloc` 9 项逐项结论一致（7 通过，`CONTRACT_VIOLATION` 与 `INTEGER_OVERFLOW` 各 1 项故障） |
| H15 | 消毒器 | H01 + H02 合并为 49 个函数，`--sanitize=address,undefined` 逐个跑 | 46 项无 ASan/UBSan 报告且结论一致，其余 3 项即 F5/F6/F7 的编译失败 |

---

## 3. 发现的缺陷（全部是本单新增 `backend/c99/**` 代码引入；基线没有 C99 后端，不存在“基线既有”的可能）

| 编号 | 级别 | 现象（探针） | 定位 |
| :-: | :-: | :--- | :--- |
| **F1** | 🔴 行为错误（静默） | 整数类型最小值字面量运行期误报故障：`val a: i8 = -128`、`val a: i32 = -2147483648`、`val a: i64 = -9223372036854775808`、实参 `take16(-32768)`，C99 全部报 `INTEGER_OVERFLOW`，jrt 正常返回（H11）。H01 里的 `p_i32_min_div` / `p_i32_min_rem` / `p_unary_neg_i8` 两侧都报 `INTEGER_OVERFLOW` 只是巧合：C99 在字面量那一行就故障了，没走到除法和取负 | `emit_expr.ts` 一元负号作用于正整数字面量时，先把超界正数按目标类型发射，再走带检查的取负（`unary negate overflow`）；应把“负号 + 字面量”当成一个常量折叠 |
| **F2** | 🔴 内存（泄漏） | 栈闭包 `fn[own s](...)` 的 `own` 捕获从不释放：无论闭包调没调用，`--rt-audit=alloc` 都报 `live_allocs=1`（`__jn_str_alloc` 16B），退出码 99（H03 `p_closure_own`、H04 `p_closure_own_plain` / `p_closure_own_unused`）。不开审计时程序静默泄漏 | 栈闭包环境里的 `own` 捕获字段没有登记作用域析构（`heap fn` 有 `__jn_env_<id>_drop`，栈闭包缺对称路径）。jrt 对这种写法报 unrunnable，没有预言机可比，但违反了交接单 §3.4“`live_allocs == 0`”的硬要求 |
| **F3** | 🔴 核心能力缺失 | 用户类型的关联函数调用 `Cnt.new()`、`Cnt.with(41)`、`Acc.new()` 一律报 `[UNRESOLVED_IDENT] 未解析标识符 \`Cnt\``（H03、H04） | `emitCallExpr` 路径 2b 中 `tryFindMonoMethod(ctx, hostTy, …)` 找不到无 `self` 的用户关联函数实例，回落到实例方法路径后把类型名当值求值；core_tests 没有任何用户关联函数调用 |
| **F4** | 🔴 核心能力缺失 | 泛型 impl 体与常量泛型：`impl<T: NonView> W<T>` 的方法（`a.count()`、`s.push(own x)`）在布局阶段抛 `LowerUnsupportedError: 结构体 W 含未解析字段布局`；impl 方法里的 `sizeof<T>()` 报 `LAYOUT_EVAL_FAILED`；`fn first<T, const N: isize>(xs: [N]T) -> isize { return N }` 报 `UNRESOLVED_IDENT N`（H05、H06） | impl 级类型形参 / 常量形参的代换环境（`MonoFnInst.typeEnv`）没有带进方法体发射与布局查询；常量泛型值没有走常量代换。交接单 §3.4 点名要覆盖“泛型单态化 + 常量泛型 + 类型集”，设计卡 §5.1 也写了 `<T, const N>`，但 core_tests 没有这类用例 |
| **F5** | 🟠 能力缺失 | 内建枚举 `Ordering` 的模式 `a.cmp(b) is Ordering.Less` 报 `[PAT_VARIANT_UNRESOLVED]`（H02 `p_str_cmp`） | `emit_pat.ts` 变体解析只查用户 `enums` / 错误表，没有接内建枚举 |
| **F6** | 🟠 C 代码错误 | 同一函数里出现两次字符串区间下标（`s[6..11]` 与 `s[0..=4]`）时，生成的 C 两次声明 `size_t __slen` 导致 `redefinition of '__slen'`（H02 `p_str_range_idx`） | 字符串区间下标发射时用了固定名局部，没有走 `ctx.nextTmp` |
| **F7** | 🟠 C 代码错误 | `i64?` 的值通道类型混用：`val a: i64? = null` 后调用 `a.hash()`，以及数组字面量 `[4](i64, i64?) { (1, null), (2, 5), … }` 生成 `int64_t x = <jn_opt_…_t>`，C 编译失败（H02 `p_hash_nullable`、H03 `p_match_tuple_nested`）。单个 `i64?` 局部和元组字段（H04 `p_opt_i64_local`）正常 | `NullLift` 强制转换在 `hash` 接收者与聚合字面量的元素位置上，没有按带外标签布局包装或拆开 |
| **F8** | 🟠 C 代码错误 | `Vec<heap fn(i64) -> i64>`：自动合成的 `Clone` 把元素当成 `jn_fn_stack_t` 处理，并对 `jn_fn_heap_t` 解引用，C 编译失败（H03 `p_heap_fn_vec`） | `ensureCloneFn` 没有区分 `heap fn` 与栈闭包；`heap fn` 本身不该合成 `Clone`（按需实例化时应跳过或失败关闭） |
| **F9** | 🟠 失败关闭不合规 | `for d in v`（`v: Vec<heap dyn Shape>`）以及 F4 的泛型 impl 方法，`lower/layout.ts` 抛出的 `LowerUnsupportedError` 没有被 CLI 捕获，Node 直接打印原始堆栈退出（H03 `p_dyn_vec`、H06）。设计卡 FC-2 写明“包装为结构化错误非零退出” | `jenny_cli.ts` 三处 `catch` 只认 `C99UnsupportedError` / `C99CodegenError`；报错文案是“裸 `dyn` 类型没有固定物理尺寸”，疑似 `Vec<heap dyn>` 遍历的元素类型被推成了裸 `dyn`，这本身也是缺陷 |
| **F10** | 🟡 与 jrt 静默分歧 | 浮点 `to_string`：`0.1+0.2` jrt 得 `0.30000000000000004`，C99 得 `0.3`；NaN jrt 得 `NaN`，C99 得 `-nan`；inf jrt 得 `Infinity`，C99 得 `inf`；`1e-6` jrt 得 `0.000001`，C99 得 `1e-06`；`f32 1.1` 长度 17 对 16（H09、H12） | `emit_decl.ts` `__jn_str_to_string_f64` 用 `snprintf("%.15g")`，不能往返且与 jrt 不一致。R02 §3.1 没有规定文本格式；交接单 §3.4 要求与 jrt 结果 100% 对拍 |
| **F11** | 🟡 CLI 语义 | `jenny run --backend=c99 --all` 碰到第一个故障整个进程就退出，后面的函数不再运行，也不打印汇总；jrt 的 `--all` 逐项隔离并汇总 | `all_fns` 入口没有像 `jenny test` 那样逐项套 `__jn_test_trap_begin` + `setjmp` |
| **F12** | 🟡 漏锁 | 撤回变异 MB（删掉有符号 `div MIN/-1` 检查）后 core_tests **仍 11/11 全绿**（见 §4） | core_tests 没有 `MIN / -1` 的故障断言；验收探针 H01 能抓到 |

**健全性计数**：F2 是本单引入的内存缺陷（泄漏），计 `soundness_defects = 1`。F1 是合法程序被运行期误杀的行为错误，不属于内存或类型健全性，但同样阻塞放行。

---

## 4. 撤回变异（`/tmp/acc_c99/mut`，`git archive` 导出副本，测完已删除）

| 刀 | 撤回内容 | 跑什么 | 结果 |
| :-: | :--- | :--- | :--- |
| MA | `context.ts` `strHash32NonZeroBytes` 去掉 `fmix32` 终混（编译期 `.rodata` 串哈希，与实施方 M3 改结构体 `mix32` 不是同一刀） | `core_tests.ts` | ✅ 变红：`FAIL C02_strings_utf8_and_p40_hash_jrt_parity`（10/11） |
| MB | `emit_decl.ts` 有符号 `div` 的 `a == MIN && b == -1` 检查改为空操作 | `core_tests.ts` | ❌ **仍 11/11 全绿 → 漏锁（F12）**；验收探针 `h01 p_i32_min_div` 在该变异下也只报字面量那一行的 `unary negate overflow`（这又从侧面印证了 F1） |
| MC | 复刻实施方 M4：`type_id.ts` `namedInstKey` 退回短名（`declName.split("~")[0]`） | `c99_abi_lower_tests.ts` | ✅ 变红：`FAIL T08 D398 回归锁`（8/9） |

实施方报的 M1–M4：M4 已由 MC 复现；M3 换刀（MA）后同样变红，P-40 对拍断言有效。M1 / M2 未重放。

---

## 5. 修法性质独立判定

| 修复项 | 判定 | 依据 |
| :--- | :--- | :--- |
| `D398` 回归锁（`E49` `T08`） | **根本**（测试锁有效） | MC 撤回唯一名修复后 T08 精准变红；夹具内置前置零诊断 + 64/32 位真 C `_Static_assert`。但本单整体退回，**本轮不在台账追加“已验收”** |
| `--target-bits` 前端贯通（`core/types.ts`、`decl_check/*`、`borrow_cfg/*`、`sema/check.ts`、`check_file.ts`） | **根本** | 都是参数透传加默认值 `8`，64 位逐比特不变（impact_scan 0 变化）；32 位探针 H08 正反例符合 R02 §1.4。提醒：`isize→i32/i64` 映射在 `coreNameEq`、`expandTargetAlias`、`normScalarName`、`type_utils.targetAliasOf` 各写一份三元表达式，属于原有分散写法的延续，没有新增平行表，不计补丁 |
| `lower/mono.ts` 可选元数据扩展 | **根本** | 新字段都是可选的，E49 T01–T07 断言没改；超 trait 经 `bound_alias.ts` 唯一入口（E40 通过） |
| `backend/c99/**` 代码生成器 | **未达交付标准** | 见 §3 F1–F12。另外几处按裸名兜底查表（`ctx.fns.get(name)`、`ctx.constDecls.get(e.name)`、`errorMetaByName` 短名回落），以及 `tryFindMonoMethod` 在候选唯一时不比对实参就直接返回，都是“同名异源”的潜在隐患；H13 同名结构体与常量暂时未触发错配，返工时建议一并收紧到 `declKey` |

---

## 6. 实测数字核对

- core_tests 11/11、E49 9/9：验收线复跑一致。
- 实施日志 §5.1 的验证矩阵（设计卡阶段）列了常量泛型 `<T, const N>`、关联类型 / 关联常量、类型集、不相交特化等维度；实际的 core_tests C01–C11 里**没有** `impl<T>`、`const N`、`i32 | i64` 类型集和用户关联函数用例（`grep` 核实）。实施记录 §1 第 5 条和交接单完成汇总没有逐条声称这些维度通过，不算谎报，但设计卡承诺的矩阵没有做完。
- 其余门禁数字与主控事实块一致。

---

## 7. 返工清单

1. **F1**：负号作用于整数字面量时按常量折叠，类型最小值字面量（实参、初值、返回值等所有位置）不再故障；补 i8/i16/i32/i64 最小值字面量正例，并与 jrt 对拍。
2. **F2**：栈闭包 `own` 捕获按词法作用域析构（含故障拆栈帧登记）；补“调用 / 未调用 / 提前 return”三例 `live_allocs == 0`。
3. **F3**：用户类型关联函数（无 `self`，含泛型类型的 `W<T>.make(...)`）调用路径；补正例。
4. **F4**：impl 级类型形参与常量形参代换到方法体和布局查询（`impl<T> W<T>` 方法、方法里的 `sizeof<T>()`、`impl<T> Trait for W<T>`、函数体里读取 `const N`）；补正例，覆盖设计卡 §5.1 写到的常量泛型、类型集、不相交特化。
5. **F5**：内建枚举（`Ordering` 等）的模式匹配。
6. **F6**：字符串区间下标的局部名改用临时名生成器。
7. **F7**：`i64?` 等带外标签可空类型在 `hash` 接收者与数组 / 元组字面量元素位置的 `NullLift` 包装。
8. **F8**：`heap fn` 元素不合成 `Clone`（或明确失败关闭）；`Vec<heap fn>` 正例跑通且无泄漏。
9. **F9**：`jenny_cli.ts` 把 `LowerUnsupportedError` 包装成结构化诊断，不再打印原始堆栈；修好 `for d in Vec<heap dyn T>` 的元素类型。
10. **F10**：浮点 `to_string` 与 jrt 对齐（最短往返；`NaN` / `Infinity` / `-Infinity` 拼写；小数与指数切换阈值），或者以“R02 §3.1 未规定格式”为由报 NEED_HUMAN 请用户裁定，二者选一，不能静默保留分歧。
11. **F11**：`run --backend=c99 --all` 逐项隔离故障并汇总，与 jrt `--all` 口径一致（或在 USAGE 里写明差异，并对未运行的函数显式报告）。
12. **F12**：core_tests 补 `MIN / -1`、`MIN % -1` 的故障断言（i32 与 i64），使 MB 变异变红。
13. 建议把本报告 `local/` 探针纳入 core_tests 的 jrt 逐函数对拍（或同等夹具），返工后复跑本目录全部探针。

---

## 需留意事项（告知）

1. 浮点 `to_string` 的文本格式在 R02 §3.1 与 `library/builtin/scalars.jni` 里都没有规定（F10）。jrt 实际采用 JS 最短往返格式；如果返工选择请用户裁定，属于规范空白。
2. 多模块 / 多包调用（`dep.sum(...)` 模块限定调用、两模块同名私有函数）在 C99 侧失败关闭，报的是内部错误码 `UNRESOLVED_IDENT` / `MONO_FN_NOT_FOUND`，不是 `C99UnsupportedError`（“留待 C99-2b”）。按计划 §4.6 多模块属于 C99-2b 范围，本单不计缺陷；C99-2b 接手时要知道当前没有结构化提示。jrt 对“两模块同名私有函数”也报 unrunnable（基线既有的 jrt 限制）。
3. `jenny test` 默认后端是 `c99`（`jenny run` 默认仍是 `js`）。交接单没有规定 `test` 的默认后端，实施方的选择可以接受，但这意味着在没有 C 编译器的环境里，`jenny test` 默认就会失败。
4. 本轮结论为退回，`D398` 台账没有追加“已验收”，`todo.md` 待办没有勾选；D398 回归锁本身经 MC 撤回变异确认有效，复核轮可以直接沿用。

## 流程摩擦

1. 验收提示词要求“五维留出探针”。语言规则类单子五维对应很自然，但代码生成类单子主要靠逐函数与 jrt 对拍，仓库里没有现成的 C99 对 jrt 逐函数差分工具（E50 `c99_diff.ts` 留给 C99-3）。验收线只好在 `/tmp` 临时写了 `harness/jrt_vals.ts` + `diff.sh`（已随探针入库）。
