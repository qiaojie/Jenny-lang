# T-20261203-controlflow-consume-fixes · 决策单 Q1：规范裁定 · 第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261203-wave3-red-major-cleanup
- 任务：T-20261203-controlflow-consume-fixes · 第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261203-controlflow-consume-fixes @ d5c54dcb

## 2. 完整背景与具体现象

D362：`val d: dyn Show = r catch _ { r2 }`（r 的类型是 `Res ! MyErr`，r2 是 Res）在基线上 check 零诊断，运行时报 [UAF]。原因是 gen.ts 先把 r 复制进语句临时变量 $v，再对临时值构造胖指针。修法有两种：让后端就地借用 r 的成功槽，或者由检查器把它判成借用了语句临时值、报 E0207。交接单 §0 第 1 条第 4 项写明：如果这两种解读都合法，必须写进“待用户裁定项”请用户拍板。实施方认为规范已经定了，选了就地借用，把它放进可选的“请验收线确认项”，“待用户裁定项”写的是“无”。同一个原语 rt.unwrapLoc 还会让基线接受的 `val d: dyn Show = o?` / `r?` 也改成就地借用。

## 3. 实测证据与影响面

① core/03 §3.1 第 2 条（P-25 DO-1）列出的擦除壳是“7 类语法位置及包裹在其内层的括号、if、match、?? 分支尾表达式”，里面没有 catch，也没有后缀 `?`；同条规定“其他非位置右值临时值取 Temp_stmt”。② core/02 §3.5 的位置形态表里没有一般的 `o?`，只有内建位置调用 `a.get_mut()?`。core/01 §6 第 4 条规定 `expr?` 对 UniqueMove 载荷是“消费”。③ 反过来，编译器的 core/ast.ts 中 shellOf 已经把 CatchExpr 当作壳，`??` 的就地擦除基线就能通过（P15_dyn_qq）；检查器给 catch 擦除记的来源是 {r, r2}，没有记临时值；D342 的 Q1=A 也把 catch 当作产值控制流壳；用 `mk_res() catch _ { r2 }` 这种临时值作源时仍报 E0207。④ 实施方在原型上实测（导出副本，7,800 个文件）：选就地借用时，除复现探针外 0 个文件变化；选静态拒绝的影响面还没有实测。结论：规范列举和编译器现状不一致，按铁律 1 交用户裁定。

## 4. 备选方案详细对比

- **就地借用（实施方方案，推荐）：catch 的成功臂、后缀 `?` 在栈 dyn 擦除时借用宿主位置，gen.ts 用 rt.unwrapLoc 实现；同批在 core/03 §3.1 第 2 条的壳清单里补上 catch 和后缀 `?`（规范措辞随裁定同步，不另起提案）**（选项 A）：好处：与检查器现有的来源计算、`??` 已有做法、D96 中 `(x?).f` 按位置处理的口径一致；0 新增拒绝；修法单一（一个原语同时服务 D359 和 D362）。代价：要改一句现行规范措辞；`o?` 在擦除位按借用、在实参位按消费，两处口径不同，需要在规范里写明这个例外。
- **按规范字面静态拒绝：catch 和 `?` 不算擦除壳，`val d: dyn Show = r catch _ { r2 }` 报 E0207；`val d: dyn Show = o?` 按 `?` 消费处理，具名绑定报 E0211，写成 `(own o)?` 后报 E0207**（选项 B）：好处：不改规范，严格按 core/01 §6 第 4 条和 core/03 §3.1 字面执行，`?` 的口径全局统一。代价：基线接受的写法变成拒绝，需要重做第 0 步的检查器方案和 impact-predict 并重新实测；用户要拆行（先 `val v = r catch _ { r2 }` 再擦除）。
- **暂停本单，先单独起草规范澄清提案（catch 和 `?` 在擦除位与位置形成中的地位）**（选项 C）：好处：口径讨论更完整。代价：D359～D362 四条 🔴 Major 继续开放，影响 Wave 3 出口排期。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-controlflow-consume-fixes_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261203-controlflow-consume-fixes --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-04 02:28:09 +09:00
