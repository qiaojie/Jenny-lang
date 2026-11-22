# C2（M1 语义底座）独立评审报告（2026-10-22）

> **评审对象**：C2.1–C2.4 全部交付（`7854c48` / `fdddbbd` / `af04f6b` / `d805c60`）
> **被评审基线**：[`../plan/compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §5 C2 写死口径；[`c2_m1_acceptance.md`](./2026-10-22_c2_m1_acceptance.md) 准出声称
> **方法**：主线独立复验全部测试基线 + 三路并行只读评审（A 所有权核心 / B 禁用语法与诊断 / C 测试充分性），评审员在临时目录构造约 30 个对抗探针，未污染仓库。

## 结论：有条件通过

准出红线的**声称全部独立复现**：7 个测试套件全绿（grammar 11、lexer 26、parser 17、c1_gate 6、sema 39、syntax 33、m1_gate 4），`grammar-check` 退出码 0，seed_10 二十文件 `jenny check` 全过。测试无假绿（`deepEqual` 精确匹配码列表、12 条反例逐一转储均为单码命中、12 条正例全为零诊断、无影响结论的恒真断言）。无 C3 越界实现。

但门禁语料覆盖不到的代码形态中存在 **1 个 Blocker（检查器崩溃）+ 9 个 Major（3 类误报、4 类漏报、2 类配对键缺陷）**。"0 误报"红线在准出语料上成立，在可构造的合法代码形态上不成立。建议修复 Blocker 并对 Major 逐项裁定（修复 / 显式登记为已知洞）后，C2 方可称无保留收口。

## 发现清单

### Blocker

| # | 发现 | 位置 | 证据 |
| :- | :--- | :--- | :--- |
| B1 | 对未声明变量赋值 → 检查器空指针崩溃。`lookup()` 返回 `Binding \| null`，判空误写为 `=== undefined`（永假） | `compiler/src/verify/ownership_checker.ts:421-427` | `fn f() { x = 1 }` 探针抛 `TypeError`；同文件 `checkReturn`/`copyPlace`/`ownPlace` 均正确用 `=== null`，唯独此处写错。违反 seed 冒烟自立的"检查器不抛"纪律；CLI 场景下用户打错变量名会导致整模块语义诊断全丢 |

### Major —— 误报（违反"0 误报"的可构造形态）

| # | 发现 | 位置 |
| :- | :--- | :--- |
| M1 | `?? return expr` 半建模：消费返回值（标 Moved）却不设发散边 → 落空路径误报 E0201。与 C2.3 口径"下近似忽略失败边"的意图相反，是"消费但不发散"的最坏组合 | `desugar.ts:167-172` + `ownership_checker.ts:735-737`（`case "ret"` 不设 flow、不 dropAll） |
| M2 | `raise` 脱糖为普通表达式语句、不发散 → `if c { take(own p); raise E.X }` 后使用 `p` 误报 E0201（raise 路径运行时不可达）。规范 §3.2 把错误出口与 return 并列为析构点，口径只豁免了 `?`/`?? return` | `desugar.ts:272-275` |
| M3 | 短路算符 `&&`/`||` 一律线性化为 `seq` → `if flag && consume(own p) {}` 后使用 `p` 误报 E0201（flag 为假时 p 从未移交） | `desugar.ts:120-121` |

### Major —— 漏报

| # | 发现 | 位置 |
| :- | :--- | :--- |
| M4 | 无类型标注的绑定推导不出 UniqueMove → E0201/E0211 全链可规避。`val p = make()`（`make() -> *Node`）后 `take(own p); use(p)` 零诊断；加标注则正确拦截。根因：`FnSig` 只存参数不存返回类型 | `ownership_checker.ts:393-402` `inferType`；`core_ast.ts:99-106` |
| M5 | 带标号 `break :outer`/`continue :outer` 被错配到最内层循环（标号被脱糖丢弃）→ 外层真实 use-after-move 零诊断。标号是文法内特性非 deferred | `desugar.ts:328-331`、`jumpLoop:252-259` |
| M6 | 管道 `\|>` 左侧所有权完全未建模：`p \|> take()`（`fn take(own p: *Node)`）后 `use(p)` 零诊断。管道是 MVP 语法的自然写法 | `desugar.ts:173-178`；`PipeArg` 无 mode 字段（`surface_ast.ts:233-237`） |
| M7 | 枚举/错误类型负载不参与 NeedsDrop 归类：`desugarModule` 只登记 StructDecl → `enum Wrap { Box(*Node) }` 的复制不报 E0211（双释放隐患）。C2.1 口径豁免的是"未解析"类型，模块内已声明枚举不在豁免语义内 | `desugar.ts:386-409`、`classify:111-123` |

### Major —— 配对键缺陷（蓝图/.jn 对账）

| # | 发现 | 位置 |
| :- | :--- | :--- |
| M8 | E0104 不校验可见性：蓝图 `pub fn` 可被 `.jn` 私有 `fn` 静默满足（对外承诺的 pub ABI 被私有实现破坏却无诊断） | `syntax_checker.ts:152-156`（`have` 不过滤 `vis`） |
| M9 | `impl Trait for *T` 的 owner 键塌缩为裸函数名（`typeTail` 不认 `TypeStar`）→ 与同名自由函数互相误匹配：E0104 漏报 + E0108 ensures 键覆盖串扰。同类键脆弱面：键不含泛型实参、不含模块路径、固有 impl 与 trait impl 同键 | `syntax_checker.ts:35-44` |

### Minor（合并三路线，按主题归组，共 12 项）

**诊断体验与边界**
1. `while let` 只给裸 E0105 无 E0102 引导（`control_flow/index.ts:14,88`）；`defer cleanup()` 被静默接受为合法 AST（§1.3 严禁 defer，口径 142 行未收）；`&&x` 双重取地址落 E0105 而非 E0101。
2. E0108 的 span 锚定整个函数体而非签名行（`syntax_checker.ts:84`）；E0108 的 mut 实参透传改字段（`poke(mut self)` 形态）不报，口径文字未记录此限制。
3. E0201 诊断缺规范 §5 要求的"调用点 + 签名出处"双向定位，仅"绑定 x 已移交" + 使用点 span。
4. CLI 配对方向不对称：`jenny check x.jni` 时配对 `.jn` 只补 E0104/E0108，`.jn` 内的 E0211 等所有权诊断不跑 → 单文件场景"配对后零诊断"是假绿（m1_gate 逐文件跑 20 个，准出不受影响）（`jenny.ts:161-203`）。
5. 围栏诊断无诊断码且与 m1_gate 的 `parseErrorCode` 口径不一致（`jenny.ts:53,217` vs `m1_gate.ts:331`）。

**实现健壮性债**
6. desugar 两个 switch 的 `default` 静默归 `opaque`/`[]`，无 `assertNever` 穷尽锁——现存节点逐一核对无遗漏，但未来新增 Surface 节点会被静默漏脱糖（违反 14 卷法则四）。`AssignStmt.op`（`+=` 等）被脱糖丢弃。
7. 泛型字段不做类型实参替换：`Box<*Node>` 的字段按 `T` 归 trivial，复制漏 E0211。
8. 非 drop 结构字段级 `own` 二次移交不追踪（口径已声明，建议显式列入 C3 必办清单而非散在日志）；`?? break`/`?? continue` 被映射为 `ret(null)`，与 M1 的半建模不一致。
9. 全臂 `break`/`continue` 的分支后死代码仍被检查 → 对不可达代码报回边 E0201（`checkBranch:277-299` 只处理全臂 return）。

**测试加固（路线 C，均非准出阻碍）**
10. `m1_gate.ts:76` 与 `syntax_tests.ts:52` 存在恒真断言（`FIX_E0105` fallback 非空字面量，断言不可能失败）——死断言。
11. 未配对 E0108=12 只打印不断言：若 E0108 整体退化为一律不报，所有门禁仍绿。建议断言 `unpairedE0108 > 0` 或锁定 ==12。
12. 写死口径中多条已声明行为无测试锁定（探针验证当前正确）：mask/uncheck/闭包岛语义、catch 臂汇合、E0104 的 jenny_test 不参与配对、词法级错误→E0105 路径；E0104 反例绕过 codesOf 全管线（唯一可行测法，记录在案）；验收文档"反例含该码"的表述强于实现断言（`includes`，实测每条反例恰好单码命中，风险不成立）。

## 已验证无问题的关键点（评审确认，非仅复述声称）

- **CFG 汇合/回边语义**：任一未发散路径 Moved → 汇合 Moved；return 臂不投票；无 else 的 if/guard/catch 有落空路径；own 后赋回正确复活；嵌套循环 Moved 正确传播——逐条与 C2.3 写死口径吻合。
- **覆写三步**（规范 §3.1 第 7 条）：先算右值、`p = give(own p)` 复活、右值报错则不复活，与规范逐句对应。
- **LIFO RAII**：声明逆序织入、仅 owned+非平凡+alive、已 Moved 跳过防双析构、return 先消费再由内到外 dropAll。
- **E0214 边界**：`inDrop && dropName === selfType` 精确实现；嵌套路径正确定位被拆层；跨类型拆字段拦截与规范 §3.2 一致。
- **三态调用点配对**：缺/多 own→E0211、缺/多 mut→E0106、已 Moved 实参只报 E0201 不叠加、未知被调静默跳过、`*T` 上 `mut self` 豁免壳 var（符合 §2.5）。
- **E0101–E0108 触发条件**与 §1.3 及 C2.2 口径逐字一致（含按位 `&`/`&&` 不误报、`import...as` 不误报、`EvalResult` 不误报、jenny_test 不参与配对、E0105 按后缀分码等 20 余项逐一实测）。
- **span 映射**：围栏 lineOffset 换算精确，跨文件配对诊断行列号锚定正确。
- **seed_10 方法学**：未配对 E0108=12 站得住——配对后 E0108=0 恰好证明 12 个键全部被蓝图 ensures 覆盖（如 B01：.jni 7 条 ensures、.jn 0 条），"契约在 .jni 不算误报"成立。
- **无 C3 越界**：视图/E0202/E0207/E0216/§4 借用绑定/效果推导/C99 均未提前实现；`for` 元素不建绑定、`str`/`[]T` 按平凡处理符合口径。

## 处置建议（按优先级）

1. **立即修 B1**（一行：`=== undefined` → `=== null`），并补"未声明标识符"负例进准出语料——它能逃过全部 4 个套件说明语料缺这一类。
2. **C3 开工前统一裁定条件/发散边的 CFG 建模口径**（M1 `??`、M2 `raise`、M3 `&&`/`||`），补写进计划。三者同源于 desugar 把条件/发散边摊平为直线 `seq`，不裁定则 C3 视图冻结会叠在同一隐患上。
3. **M4**：`FnSig` 补返回类型使 `inferType` 能吃调用结果，或将"类型推导仅限字面量与标注"显式登记为已知 soundness 洞。在标注可选的语言里，当前状态使 E0201 可被任意规避，建议前者。
4. **M5/M6/M7**：补建模（标号传递、管道左操作数按被调首参 mode、枚举负载递归归类）；若排期原因不修，须显式列入已知洞清单（现仅散见于日志）。
5. **M8/M9**：留 C3 签名对账一并收口（可见性一致性、owner 键含 trait 名 + for 类型全形 + 泛型实参）。
6. **测试加固**（Minor 10-12）：锁 unpaired E0108 计数、补岛语义/catch 汇合测试、删恒真断言。可随下一切片顺手做。

---

*评审执行：主线独立复验 + 三路并行只读评审（A/B/C）。探针均在临时目录构造并清理，仓库工作区未被污染。*

## 复审裁定（2026-10-22，C2.5 实施时落锤）

- **M3 改判：不构成误报**。在 C2.3 写死汇合规则（任一未发散路径 Moved → 汇合 Moved）下，`if flag && take(own p) {}` 后 `use(p)` 报 E0201 是规则必然结果，与 `if flag { take(own p) }` 同语义（同 Rust 条件 move）；本报告原先的"误报"定性假设了路径敏感存活性，与本语言刻意的保守汇合（soundness 入 L0、completeness 入 L2）冲突。短路分支建模仍已落地（正确处理右操作数含发散边的形态），该探针形态照报 E0201 并锁为门禁行为。
- 其余发现（B1、M1、M2、M4–M7、测试加固）全部按原判修复并复验通过，详见 [`../log/2026-10-22_c2_5_review_fixes.md`](../log/2026-10-22_c2_5_review_fixes.md)。
