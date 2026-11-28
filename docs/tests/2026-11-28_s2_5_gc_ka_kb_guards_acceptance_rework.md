# S2.5 `gc` 隐式守卫 KA / KB 返工复核报告（`T-20261128-s2-5-gc-ka-kb-guards`）

- **验收线：** `claude-acceptance`（2026-11-29，编排批次 `B-20261128-s2-5-gc-ka-kb-guards`，返工复核轮 1）
- **验收对象：** `4a301605`（返工实现 `b558eed9`、`6785c753`、`a94dd809`；相对 merge-base `9ce9e9a1` 共改动 25 个文件，相对上一轮验收对象 `86569582` 的编译器改动只有 `gen.ts` 与 `exec_tests.ts`）
- **首轮报告：** [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md`](./2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md)（退回返工：D-1 健全性、D-2 出口释放、T-1 漏测）
- **留出探针：** [`2026-11-28_s2_5_gc_ka_kb_guards_probes/`](./2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md)（首轮 18 组；本轮新增 `rework/` 下 3 个文件，见第 3 节）
- **结论：** **已验收**（D-1、D-2、T-1 全部关闭，本单健全性缺陷清零；有 1 条非阻塞提醒，见“需留意事项”）

## 1. 门禁事实（主控在导出副本上实测，验收线直接采用，未重跑）

| 项目 | 实测 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42/42（`E18` 107 passed、`E20` 123 passed、`E23` 健全性缺陷 0 / 0、`E24` 0 / 0、`E16x` 2780 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 57（+3）/ F 23（+1）/ T 7 / R 281（-1）/ W 114（+1）/ K 39 / G 9` |
| `impact_scan` | 可比 6606 个文件，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `343377003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径，复用 `PREFLIGHT` 同提交 `4a624171` 判定） |

**实施方数字核对（铁律 7）**：任务日志 §10.2 所报 `regress` 42/42、`E20` 123、`E23` 0/0、`--catalog` 309/309 一致，与主控事实块一致；`patch_census` `R` 由 282 降为 281 与事实块一致（`R` 是带轮次标记的注释计数，减少 1 条无害）。实施方返工种子 `343377002` 已登记进批次 `fuzz_seeds.json`。

## 2. 返工项逐条复核

| 首轮项 | 返工改动 | 复核实测 | 结论 |
| :-- | :-- | :-- | :-- |
| **D-1**（健全性：两跳 gc 路径 `for` 替换上游边后 UAF） | `gen.ts` 新增 `peelGcForPrefix`，把迭代源拆成“循环稳定根 + 每轮重走的投影前缀”：稳定根和路径里的下标只在循环外求值一次（非位置根放进 `<gc for root>` 拥有槽，持有到循环结束），每轮在本轮作用域里从稳定根重走 gc 边，重新锚定当轮 O 与容器位置，再取 `len` 与第 `i` 槽；`UniqueMove` 元素的读守卫挂在当轮 O 上 | 首轮 H14、H15 全部 pass，H15 `s == 221` 与基线一致；本轮新增探针覆盖调用结果作根、带标号 `break` / `continue` 指向本循环、下标前缀 `os[0]…`、三跳 `t.mid.child.items`、`?` 穿出非位置根循环、`self` 根，全部符合期望（第 3 节） | **关闭，根本**：与 next/03 §8.4 脱糖“每轮重读”一致，规则只定义在 `forStmt` 的 gc 分支一处 |
| **D-2**（区间 `for` / arena 切片 `for` 的 `continue` 漏释放守卫） | 区间 `for`（保留 `cont` 步进）、`@safe` arena 切片 `for` 的 `continue` 目标深度改为 `lp.outer`；顺带把 `for own` 也改成同样写法 | 首轮 H01 pass；新增 `exec_tests` 用例 `p_range_continue_guard`、`p_arena_for_continue_guard` 均锁住（变异 B-2、B-3 变红） | **关闭，根本**：全文件不再有 `${lp.outer} + 1` 写法，四种 `for` 与 `while` 口径一致 |
| **T-1**（gc 借用 `for` 的 `continue` 修复未锁测） | `exec_tests` 新增 `p_gcfor_continue` | 变异 B-4（改回 `outer + 1`）变红 | **关闭** |

## 3. 留出探针

**首轮 18 组复跑**：全部符合期望（首轮失败的 H01、H06、H14、H15 均转为 pass；其余维度不变）。

**本轮新增（`rework/`）**：

| 编号 | 文件 / 函数 | 构造 | 期望 | 待验 `4a301605` | 基线 `9ce9e9a1` |
| :-- | :-- | :-- | :-- | :-- | :-- |
| R01 | `r01.jn` `r_call_root_copy` | 调用结果作根 `mk_owner(1).nchild.items`（复制型元素） | pass，`s == 111` | ✓ | ✓ |
| R02 | `r01.jn` `r_call_root_labeled` | 调用结果作根 + `UniqueMove` 元素 + `continue :L` / `break :L` | pass，`s == 10` | ✓ | ✓ |
| R03 | `r01.jn` `r_index_prefix` | 下标前缀 `os[0].nchild.items`，循环体经别名替换 `os[0]` 指向对象的 `nchild` | pass，`s == 221` | ✓ | ✓ |
| R04 | `r01.jn` `r_three_hop` | 三跳 `t1.mid.child.items`，循环体替换中间边 `t2.mid` | pass，`s == 221` | ✓ | ✗ violation `UAF`（`T16` 窗口同类） |
| R05 | `r01.jn` `r_question_call_root` | `?` 穿出非位置根 gc `for`，调用方随后正常结束（域结束断言） | pass | ✓ | ✓ |
| R06 | `r01.jn` `r_index_prefix_unique_continue` | 下标前缀 + `UniqueMove` + `continue`，循环后经同一路径写入 | pass | ✓ | ✓ |
| R07 | `r01.jn` `r_for_own_continue` | `for own` + `continue` | pass | ✓ | ✓ |
| R08 | `r02.jn` `n_self_root` / `p_stack_self` | `self.nchild.items` 作迭代源（维 1 `self` 根）：经 gc 进方法时别名写 Owner 字段报 RBV；栈值作 `self` 时替换上游边放行且 `r == 11` | fault RBV / pass | ✓ / ✓ | — |
| R09 | `r03.jn` `p_for_own_continue_guard` | `for own` 体内 `guard h.opt != null else …` + `continue`，循环后写 `h.n` | pass | ✓ | ✓ |

另试了“循环体内重新赋值 `var` 根局部”的写法，静态检查直接报 `E0202_VIEW_INVALIDATION`（基线同），不进入运行期，未列入。

## 4. 撤回变异（`/tmp` 下 `git archive 4a301605` 导出副本，每刀只动一处，测完已删）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| B-1 | gc `for` 把“从稳定根重走前缀 + 锚定 O”整段移回循环外（每轮不再重读） | **变红**：`exec_tests` `p_two_hop_for_copy` 报 `UAF`（`NBag#1` 已析构）；留出探针 R04 同样报 `UAF` |
| B-2 | 区间 `for` 的 `continue` 深度改回 `outer + 1` | **变红**：`p_range_continue_guard` 报 `RUNTIME_BORROW_VIOLATION` |
| B-3 | `@safe` arena 切片 `for` 的 `continue` 深度改回 `outer + 1` | **变红**：`p_arena_for_continue_guard` 报 `RUNTIME_BORROW_VIOLATION`（Arena 读写冲突） |
| B-4 | gc 借用 `for` 的 `continue` 深度改回 `outer + 1` | **变红**：`p_gcfor_continue` 报 `RUNTIME_BORROW_VIOLATION` |
| B-5 | `for own` 的 `continue` 深度改回 `outer + 1` | **全绿**：`exec_tests` 123 passed；留出探针 R07、R09 在变异体上也 pass。见“需留意事项”第 1 条 |

首轮已做的 A-1（撤回 `KA`）、A-2（撤回字段写检查点）、A-3（撤回 `guard` 窄化守卫）本轮未涉及的代码没有改动，不重做。

## 5. 修法性质（本轮增量）

| 改动 | 实施方自报 | 验收线判定 | 依据 |
| :-- | :-- | :-- | :-- |
| `peelGcForPrefix` + gc `for` 每轮重读 | 根本 | **根本** | 对齐 next/03 §8.4 脱糖；按表达式结构统一拆分（`FieldExpr` / 解引用 / `IndexExpr`，遇 arena 引用即停），不是按探针单点特判 |
| 四种 `for` 的 `continue` 深度统一为 `lp.outer` | 根本 | **根本** | 同一根因一次清零，口径与 `whileStmt` 一致 |
| 新增 `exec_tests` #122、#123 | 锁测 | **合规** | 均经 `compileChecked`（`jenny check` 零诊断）前置 |

首轮已判定的其余改动（`gc_rt.ts` 侧表与原语、`jrt.ts` 接线、引理 W 定位、`run.ts` 域结束断言、next/08 措辞）本轮未变，维持“根本”判定。

## 6. 台账与收尾

- `docs/ledger/compiler.md` `T16`：状态列末尾追加“→ **已验收（根本，报告 2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md）**”。之前的状态轨迹只追加未改写；“用例”列按交接单 §8 第 3 条改指新断言（首轮已核对）。
- 本单没有点名提案，不改提案状态。
- 本轮没有新登记台账条目。

## 需留意事项（告知）

1. **`for own` 的 `continue` 修复未被测试锁住（非阻塞）**：实施方把 `for own` 也改成 `continue` 回到 `lp.outer`（同根因的一致化），任务日志称由 `p_forown_continue_guard` 锁住；但验收线把这一处改回去后，`exec_tests` 仍是 123 passed，留出探针 R07、R09 也照样 pass。也就是说，这处改动目前找不到可观察的效果（守卫或析构次数都没有暴露差异），属无害的一致化修改，不影响本单结论；以后若有用例能区分本轮元素的析构时机，可再补锁。
2. **D-1 的行为口径**：经 gc 路径的 `for` 每轮从稳定根重读路径；循环体替换上游 gc 边后，本轮元素的旧宿主靠本轮 `KA` 活到本轮结束，后续各轮遍历新容器（复制型元素 `s == 221`，与基线一致）。调用结果等非位置根只求值一次并持有到循环结束。
3. **门禁覆盖面提醒（沿用首轮）**：语料和 `fuzz` 生成器都还没有“循环体内替换上游 gc 边”的写法（`fuzz` 未加 `gc` 算子，交接单已列为后续排期），这类路径目前靠 `exec_tests` #122 与留出探针守住。

## 流程摩擦

无。
