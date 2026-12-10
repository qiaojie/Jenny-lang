# C99-1a 留出探针（claude-acceptance，`T-20261207-c99-1a-rt-core`）

验收报告：[`../2026-12-06_c99_1a_rt_core_acceptance.md`](../2026-12-06_c99_1a_rt_core_acceptance.md)

## 运行

```bash
bash docs/tests/2026-12-06_c99_1a_rt_core_probes/run_probes.sh [仓库根]
```

- 依次用 `clang`、`gcc` 编译运行；每个探针跑 `64_ST1`、`64_ST0`、`32_ST1`（`-m32`）、`32_ST0`、`64_san`（`-fsanitize=address,undefined -fno-sanitize-recover=all`，并扫 `runtime error`）五档，`h_stack` 另跑强制分块 + 消毒器档；
- 栈上限 `ulimit -s 512` 下运行（锁深层 `ErrorNode` 链迭代释放）；
- 产物只落 `mktemp` 临时目录，退出即删。

## 探针清单

| 文件 | 编号 | 覆盖 |
| :--- | :--- | :--- |
| `h_core.c`（白盒 `#include rt_core.c`） | H01 | 零尺寸哨兵 9 档对齐、`realloc` 0→N→M→0→N、超大 `try_alloc` 返回 `NULL`、`alloc` 致命 OOM |
| | H02 | `P-40` 六向量 + 非 ASCII 向量（验收线 Node 独立复算），`literal`/`String`/`str` 三入口恒等（`str` 视图 `ptr-8` 处放毒值），`mix32` 5 组、`fmix32(0)==0`、`finalize(0)==1`，`ErrorCode64` 裸 FNV |
| | H03 | `rc` 置 `0x7FFFFFFE` → 递增到 `0x7FFFFFFF` → 再递增报 `REFCOUNT_OVERFLOW` 且计数不变（ST1/ST0 各自编译）；静态空串 retain/release 空操作 |
| | H04 | 100 万层 `ErrorNode` 链迭代释放、2 万层 `format()`（512 KiB 栈） |
| | H05 | LIFO 清理顺序、拆除中轻微级不升格、清理帧内二次可恢复故障升格 `FAULT_DURING_TEARDOWN` 且保留原码 |
| | H06 | 12 条 UTF-8 严格/lossy 向量（Unicode 最大非法子部分替换）与码点边界 |
| `h_stack.c`（白盒 `#include rt_stack.c`） | H07 | 3000 步随机嵌套跨块分配（含 70K～160K 大块）、数据完整性、LIFO 回拨、中间标记复用、零长度哨兵 |
| | H08 | `BAD_LENGTH`（负数、乘法溢出、超单次上限）vs 致命 `OUT_OF_MEMORY`（总配额） |
| `h_arena.c`（白盒 `#include rt_arena.c`） | H09 | 相邻 `[lo,mid)`/`[mid,hi)` 不冲突、重叠 1 字节冲突、字段读撞 slice_mut、写检查反向撞 slice_read、包含关系、空区间、40 读守卫越内联外扩与乱序退出 |
| | H10 | 借用期销毁 → `pending`、三轨分流（`Invalid` / `@safe` `ARENA_STALE_ACCESS`）、pending 期槽位不复用、归还后复用 `gen+1`、跨域 `owner_domain` |
| | H11 | 真实 `gen_cap = UINT32_MAX` 饱和退役（即时与 pending 两路），退役槽不入 freelist |
| | H12 | 真实 KR 上限 `UINT32_MAX` 溢出，零副作用 |
| | H13 | 域拆除带存活借用、负容量/负长度/溢出 `BAD_LENGTH`、追加块后旧对象仍有效 |
| | H14 | **观察项**：零尺寸对象同址且空区间永不冲突（见报告告知项） |
| `h_handle.c`（白盒 `#include rt_handle.c`） | H15 | 读者真实上限 `0xFFFFFFFE`、先判冲突后判溢出、零副作用 |
| | H16 | 真实 `gen` 饱和退役（即时 / `Deferred`），退役槽永不复用 |
| | H17 | 析构钩子内新建 40 个句柄迫使表扩容搬移（OPEN 期与 `Deferred` 归还点两路） |
| | H18 | `Destroying`：升序、钩子内访问未处理表项、重入级联析构恰好一次、Live 表项带活 guard 防御跳过、`Drained` 语义 |
| | H18b | `Deferred` 表项在 `Destroying` 被跳过后归还 guard 不补做析构（锁 W3） |
| | H19 | C15：`type_id` 失配、`gen` 失配写回 `NULL`、弱柄判等 |
| | H20 | `rcheck` 3000 根多轮 Rehash、乱序释放、槽位令牌稳定、快路径、真实读者上限、栈标签、索引上限致命 OOM |
| `h_abort.c` | H21-W | 默认生产构建（不定义 `JENNY_RT_TEST_FATAL_TRAP`）四模块 `-Werror` 零警告、`nm` 零 `_for_test` 符号（64/32 × ST1/ST0） |
| | H21 | 9 条失败关闭子进程（非法对齐、非法算术码、未知故障码、`free(NULL,8)`、清理帧错配、非法 restore、arena 二次退出、handle 解锁下溢、生产态 `@safe` 陈旧访问），非零退出且无裸地址 |
