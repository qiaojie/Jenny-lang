# 开发日志：vNext 内存模型缺位三卷草案（2026-10-23）

> 计划：[`../plan/next_memory_model_volumes_plan.md`](../plan/next_memory_model_volumes_plan.md)（`e9ca66f`）
> 交付：[`../design/next/specs/04_arena.md`](../design/next/specs/04_arena.md)、[`../design/next/specs/05_handle_and_runtime_borrow.md`](../design/next/specs/05_handle_and_runtime_borrow.md)、[`../design/next/specs/06_domain_boundary.md`](../design/next/specs/06_domain_boundary.md) + 索引更新

## 1. 背景

同日对话链的演进：元信息三通道评估（core/00 附录 B 第 4 条，`7d875e0`）→ 外来内存域骨架（附录 B 第 5 条，`74496dc`）→ 命名统一提案（`d054f4c`/`03c7aa2`）→ core/03 附录 B（Rust `'a` 能力对照 + R0–R5 补救通道阶梯，`51baa6a`）→ 用户裁定"把规范中还没有方案的内存模型补上，先生成草案供稍后评审和推演"。

缺口定位全部来自 core/00 附录 B 既有登记：第 3 条（Arena 专卷缺位）、第 8 条（Handle/借阅方案散落于计划与推演报告，无规范卷）、第 1/5 条（跨域迁移通道未定义、FFI 外来内存细则缺位）。

## 2. 执行方式

三路 coder 子代理并行起草，每路简报含：必读文件清单、卷内容纲要、固化纪律（已落锤写死 / 推演建议 🔬 / 禁止发明新语义 / 沿用现行符号不抢先换记号 / 相对路径链接 / L2 措辞降级）。主线复核：页首格式逐卷核对、🔬 标记计数（04:16 / 05:36 / 06:34）、v2.0 语法铁律扫描（`&T`/`<'a>`/三元/`if let` 零命中；04 卷两处 `&` 命中均为 C 运行时布局描述语境，合规）、相对链接抽查。

## 3. 三卷要点

### 04 Arena 双轨（267 行，固化已有机制）

- §0 七条已落锤条款总览 + 与旧卷仅两处实质差异（句柄池→8B 裸指针、E0215 移动条款不搬运）；
- 双轨定义（local 隐式帧级 `save_mark`/`restore` vs arena 显式 `BumpArena`）、三步析构序（摘 GC 根 → 逆序 cleanup_head → 回拨 bump）、域级元数据 C 布局、`{arena}` Origin 与视图元素容器解禁规则（兑现 core/03 §1.3 承诺）、域私有 `!Send`、与托管堆衔接（gc_trace_head 链 + 内嵌 `JnGcCompositeRoot`）；
- 🔬 9 条待拍板（逐对象计数豁免完备性、Handle 字段入域交互、反向持有关系、容量数值等），全部指回 core/00 附录 B 第 3 条。

### 05 Handle 与运行期借阅（361 行，固化方案 §7/§8 + 登记 04 推演建议）

- §0 裁定总览表 C1–C14（逐条溯源方案 §7/§8）：8B `{idx,gen}` 值语义、借阅锁读写分离、锁/gen 双窗口互补、abort 级 panic 不可 catch、显式声明制、健全性五条件、计数位置三通道、双类型 `!Send`；
- 🔬 14 条待拍板（附录 A），每条指回 04 推演条目（裁定点 1/2、F-1/F-3/F-4/F-6/F-7/F-8/F-9/F-10/F-11、`rcheck` 定名、空位编码、堆对象侧计数载体），其中 4 条与 core/00 附录 B 第 8 条双向可追。

### 06 域际边界（222 行，Part A 新提案 + Part B 骨架细化）

- Part A 跨域迁移通道（全节 🔬 候选提案）：`gc_from(own p: *T) -> ^T !` / `heap_from(own g: ^T) -> *T !` 自由函数式 vs 构造器式两候选；语义 = 新分配 + 逐字段深拷贝 + `own` 消费源；字段域适配矩阵 7 条（`*U` 穿透、`String` RC 不变、视图 `E0203` 禁迁、GcTrace 新域登记等）；铁律 2（禁隐式迁移）为唯一不可协商前提；
- Part B 外来内存域细则：`*raw T` 定义表、`mask [Unsafe]` 义务（引 core/04 §5.3）、双向规则展开（含 C 侧持址 = 用户担保活性 + 非移动承诺满足地址稳定性）、`Send`/`Sync` 默认 `!Send` 基例建议（与 next/tests/02 F-02 同一裁定通道）；
- 🔬 12 条待拍板（附录 A），指回 core/00 附录 B 第 1/5 条；附录 B 反向登记 9 条已落锤裁定溯源。

## 4. 合规核验

- 三卷与 core/00 域表/铁律/附录 B 条目逐条对账：无冲突，全部缺口登记有归属；
- 未改动任何现有规范卷（mvp/ 与 next/00–03 零触碰）；
- 命名提案未拍板，三卷沿用现行符号；
- 06 卷子代理自查修正一处传播后缀误用（`!` → `?`）。

## 5. 下一步

- 三卷评审 + 纸面推演（产出落 `docs/design/next/tests/`，按 04/05/06 编号）；
- 推演后连同既有待拍板清单（core/00 附录 B 全表 + 命名提案 §5）集中过闸。
