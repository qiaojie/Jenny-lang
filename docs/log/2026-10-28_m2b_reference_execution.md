# M2b-1 JS 参考执行开发日志（2026-10-28 起）

依据：[M2b-1 计划](../plan/m2b_reference_execution_plan.md)。

## 裁定落盘

- 用户：“好的，按你的建议裁定，开始R0”。计划 §8 五项均采纳建议。
- Q1、Q2 涉及规范：surface/02 §2 新增“测试区补充规则”——`assert(c)` 为测试区内建，为假即测试失败（不是故障）；测试区同样适用 next/00 §2.1 规则一、二。`attr-check`、`spec_audit` 不变。

## R0 语义对照表

- 产出：[R0 语义对照表](../plan/m2b_reference_execution_semantics.md)，覆盖值模型、绑定与移交、调用、析构、构造、序列与字符串、控制流与错误、整数、闭包、契约与蓝图测试、最坏情况实现。
- **判定原则调整**：参考执行只判真实的内存错误（UAF、双重析构、泄漏、读未初始化或已移交的值），不复判冻结、预订、三禁忌等静态规则——后者是“可能出错”的保守近似，违反而未出错的程序归“疑似误拒”。
- **V3 改口径**：析构次序由 `jrt` 自己按 core/02 §3.2 执行，自己不会违反自己，判定无意义；改为输出析构事件序列，留给 M2b-2 与 C 后端差分。计划 §3.1 同步。
- **位置引用**：元素位置、视图、借用绑定、`mut` 实参统一为 `Loc`（宿主或缓冲区 + 路径 + 取得时的代际号），每次访问校验；`Vec.push` 总是重新分配，使跨 `push` 的位置与视图必然失效。
- **发现**：G1（`builtins.ts` 有规范未定义的 `Vec.iter` / `Vec.map` / `String.from_literal`）、G2（`String` 不可变与 `push_str(mut self)`）、G3–G8，见对照表 §12，待用户审阅。

## R0 审阅与 G1–G8 落地

- 用户：“好的，开始”。§12 G1–G8 均按建议采纳。
- G1：`builtins.ts` 删 `Vec.map`、`Vec.iter`、`String.from_literal`（规范无出处；seed_10、规范与测试均未使用）。E9 140、E16 run 91/91 不变。
- G2：surface/03 §4 `push_str` 行补说明——`self` 改指新内容的 `String`，原缓冲区释放一份持有，其他共享者不受影响。
- G7：surface/02 §3 `ensures` 条补规则——`old(expr)` 只用于 `TrivialCopy` / `SharedValue`，`UniqueMove` 取标量投影。

## R1 `jrt` 审计运行时

- **位置**：`compiler/runtime/jrt.ts`（计划 Q5）；不 import `verify/` 与 `sema/`，保持与检查器独立。
- **两层实体**：存储单元（Cell：栈槽、字段、缓冲区元素、堆块内容，带代际号）与资源（Res：堆块、缓冲区、字符串缓冲、带钩子的实例）。位置引用的根是存储单元而不是值对象——结构体、`Vec` 头、`String` 头在真实内存中内联存放，`own` 按位搬走后旧地址即悬垂；若挂在值对象上，值被移走后对象仍“存活”，这类悬垂会漏检（测试“STALE_REF 必报：内联值被 own 移走后经旧位置引用读”专门锁定）。
- **切片视图快照所覆盖的单元**：初版按访问时的缓冲区现切，`pop` 后经视图读已弹出元素只会报越界故障；真实实现中切片长度创建即固定，被弹出的槽内是已移出的值。改为创建时快照、访问时逐个校验（测试“UAF 必报：元素被 pop 后经切片视图读”）。
- **违例即停**：V1 以异常抛出，首个违例结束执行；V2 泄漏在结束时由 `leaks(since)` 汇总，`mark()` 供蓝图测试划定范围。故障（`Fault`）与计步超限（`StepLimit`）是不同的异常类，不计违例。
- **测试**：`tests/runtime/jrt_tests.ts` 27 项全过，入回测 E18。
- **修正**：IDE 类型诊断报 `jrt.ts` 两处“重复的函数实现”——位置引用取子路径与整数减法都叫 `sub`。Node 剥类型运行不报错，后定义的整数版覆盖前者，`rt.sub(loc, "f")` 会静默走错分支；原测试未覆盖取子路径故未发现。改名 `subLoc`，补测试（28 项）。**隐患**：仓库没有 `tsc`，回测不做类型检查，此类问题只能靠 IDE 诊断；建议后续把 TypeScript 类型检查加入回测（需要引入 `typescript` 依赖，待用户决定）。

## 引入 TypeScript 类型检查（2026-10-28）

- 用户：“好的，加上typescript模块”。机器上没有 `npm`，下载 npm 10.9.2 发布包用 Node v24 运行，在 `compiler/` 装开发依赖 `typescript` 5.9.2、`@types/node` 24.19.2（精确版本，`package-lock.json` 锁定）。`tsconfig.json`：`strict`、`noEmit`、`erasableSyntaxOnly`（禁 `enum`、参数属性等不可直接剥除的语法）、`allowImportingTsExtensions`、`verbatimModuleSyntax`。
- **基线**：首次检查 36 个错误。26 + 1 个在两个已归档的一次性迁移脚本（`naming_migrate.ts`、`surface_migrate.ts`，文件头写明只对旧解析器运行），从检查范围排除并在 tsconfig 注明理由。其余 9 个：
  - **真缺陷 1 个**：`ownership_checker.ts` `absorbAssign` 调用 `elemType(this.model, b.ty)`，而 `elemType` 只收一个参数——把模型对象当类型求元素类型，结果恒为空，下标位置写入视图（`a[i] = s.as_str()`）时提前返回，**`E0203` 漏检**（同一写法的字段形式能报）。修正后补规范语料 `E0203-N4` / `P3`（`run`）。这是 C3.2 引入的漏报，M2 独立复验的探针没有覆盖下标去向。
  - **TS 局限 2 个**：`this.flow` 在 `checkStmt` 内被改写，TS 不跟踪方法副作用，误判比较恒假——显式取值并注释；闭包类型在箭头函数内丢失窄化——先存常量。
  - **测试代码 4 个**：`m1_gate.ts` 中 `assert.deepEqual(failures, [])` 的断言签名把数组窄化为 `never[]`，后续循环复用同一数组——拆为 `runFailures`；`type_tests.ts` 访问函数体 `.stmts` 前补 `kind === "block"` 判断。
  - **解析器 1 个**：标签后既非 `for` 也非 `while` 的分支缺 `return`（`p.error` 返回 `never`，但需显式 `return` 才被 TS 识别）。
- **回测**：新增 E19 类型检查（0 错误）；E16 218 条，run 93/93；`regress.ts` 19/19。

## 改用 nvm 管理 Node（2026-10-28）

- 用户：“我在系统了安装了nvm，你可以用它来装最新的node和npm”。nvm 0.40.8。
- **最新版 v26.13.0**：安装包可下载，但官方 `https://nodejs.org/dist/v26.13.0/SHASUMS256.txt` 返回 404，nvm 拿不到校验值报“版本不存在”。未跳过校验强装，清除了缓存。
- **v26.12.1**：校验通过、已安装，但运行时缺系统库 `libatomic.so.1`（`ldd` 仅缺这一项）。补库需 `sudo apt install libatomic1`，属系统级改动，未自行执行，留待用户决定。
- **v24.22.1（Krypton LTS）**：无缺失依赖，自带 npm 11.19.1，设为 nvm 默认。`npm ci` 按 lockfile 安装成功、lockfile 无变化（下载 npm 发布包的临时做法不再需要）；`npm run typecheck` 0 错误；`regress.ts` 19/19。
- 非交互 shell 不自动加载 nvm，命令前须 `source ~/.nvm/nvm.sh`；MEMORY 环境一节已改写。
- **切换到 v26.12.1**：用户安装 `libatomic1` 后，`ldd` 无缺失库；nvm 默认改为 v26.12.1（npm 11.20.0）。`npm ci` 成功、lockfile 无变化，`npm run typecheck` 0 错误，`regress.ts` 19/19。v24.22.1 保留，可切回对照。

## R2 降级与生成：表达式与函数

- **产出**：`compiler/src/backend/js/gen.ts`（Surface AST → JS）、`compiler/src/backend/js/run.ts`（解析、装载到 `node:vm`、按计划 §3.1 归类）；`jrt` 增 R2 段（带位宽整数、`Result`、语句级临时、方法表与内建方法、模式匹配、转换、契约与测试原语）；`tests/runtime/exec_tests.ts` 18 项，入回测 E20。
- **值与位置**：表达式结果是位置（绑定、字段、下标，`Loc`）或右值；四条统一转换——位置当值用复制（`rt.use`）、右值当位置用放入语句级临时（`rt.tmp`，语句出口析构，core/03 §3.4）、`own` 移出（`rt.take`）、丢弃的右值立即析构（`rt.discard`）。只读与 `mut` 实参都传位置，被调方每次访问都校验调用方存储（core/02 §2.6 的“按地址传”）。
- **整数动态定型**：字面量不带位宽，在类型标注、只读标量形参、字段、返回值处按声明类型定型并检查范围；运算取已定型一方的位宽。省去完整的静态类型推断。
- **与计划的偏离**：计划 Q5 的 `backend/lower/`（与 C 后端共用的降级层）本切片未拆出，降级逻辑在 `gen.ts` 内；M2b-2 开工时再抽出。结构体字段默认值在书写的初始化式之后求值（R0 G8 原定“在声明位置求值”），默认值多为常量，影响可忽略，留待需要时改。
- **自查修出的缺陷**（均在提交前修正）：① 标量 `mut` 形参被当作只读复制，修改落不到调用方；② `return c`（`c` 为 `mut` 形参）按“拥有的根”移交，误移走调用方变量——改为按绑定自己的槽判定（`retBinding`）；③ `TrivialCopy` 在块尾、返回、`own` 处被置 `Moved`（seed B06、B10 报出 `READ_MOVED`），按 core/02 §2.2.1 第 1 条改为复制；④ `.jni` 围栏的行号未加偏移、契约点位挂错文件；⑤ `vm` 沙箱 realm 的数组严格比较不等。
- **新增结果类别 ill-typed**：值的种类与操作不符（在 `Result` 上取字段、`Result` 未解包就比较等）抛 `TypeConfusion`，不计内存违例，也不再打崩驱动。
- **seed_10 摸底**（正式驱动属 R5）：10 个模块全部生成成功、不支持的构造 0、内存违例 0；19 个蓝图测试块 7 通过、12 ill-typed。ill-typed 全部是 seed 程序本身的问题：
  - **R2-F1**：可失败的函数调用未加 `?` 就当值用——`CacheSlot.new(…)`、`rb.peek() == 10`、`eval_binary(…) == 42` 等（B01、B03、B04、B05、B07、B08、B10）；
  - **R2-F2**：B02 蓝图契约仍写 `.len`（字段形式），M2 Q2 裁定后应为 `len()`；
  - 这类错误静态检查本应拒绝，但现行检查器没有完整的类型检查（M2 Q4 的“未知类型不报”与 M3 未实现的类型良构）；E13 seed_10 因此仍报 20 / 20 零诊断。
- **已知缺陷 F3 再现**：`if s is Shape.Rect { w, h }` 在条件位置解析失败，自检中字段模式改在 `match` 里测。

## seed_10 修正（2026-10-28）

- 用户：“先修正一下seed_10”。范围限定为 R2 查出的两类类型错误；next/00 §2.1 规则一（`val x = …` 类型本行可见）按 M2b-1 Q2 裁定随 M3 `E0311` 迁移，本次不动。
- **R2-F1 可失败调用当值用**：蓝图测试中成功路径上的可失败调用补 `?`（测试块按 `-> void!` 处理），包括取值（`rb.pop()?`、`CacheSlot.new(…)?`、`rb.peek()? == 10`）与被丢弃的调用（`rb.push(10)?`、`fsm.ship()?`——测试意图是“这一步必须成功”，不加 `?` 会静默吞掉错误）。
- **错误断言改为 `err(…)`**：`assert(r is RingError.Empty)` 这类写法把裸变体模式作用于 `Result`，next/00 §5.1 与附录 A 规定 `Result` 上只有 `ok(p)` / `err(p)`（surface/02 §5 示例即 `is err(RingError.BufferFull)`），改为 `is err(RingError.Empty)`。共 21 处，涉及 10 个模块。
- **R2-F2 `.len`**：B02 的 `str` 长度统一为 `len()`（M2 Q2 裁定）：`.jni` 9 处（含说明文字 2 处）、`.jn` 1 处。
- **运行时同步改严**：此前 `jrt` 对“裸变体模式作用于 `Result`”宽松地取其错误值匹配，会掩盖这类错误；改为抛 `TypeConfusion`（ill-typed），并补执行自检。
- **结果**：seed_10 的 19 个蓝图测试块经参考执行全部通过，内存违例 0、泄漏 0、不支持的构造 0。编译器回测不受影响：E4 C1 门禁、E10 M1 门禁、E12 表面基线、E13 seed_10 冒烟均通过，`regress.ts` 20/20。
- 这些错误都是静态类型检查本应拒绝的；现行检查器未覆盖（M2 Q4“未知类型不报”与 M3 类型良构未实现），由参考执行首次暴露。
