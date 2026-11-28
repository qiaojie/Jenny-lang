# T-20261128-zed-language-research：Zed 编程语言全景调研与编译器工程 / 多 Agent 调度深度拆解

- **Agent：** agy-design
- **状态：** ✅ 已完成（纯文档调研任务）
- **来源：** 用户会话直接指令（对本地克隆外部仓库 `zedlanguage/zed` `ac8c4cfda` 开展语言全景调研与编译器工程、多 Agent 调度专项深挖）
- **分支和起点：** `develop`，`45d8497d`

## 做了什么

1. 新增 [`zed_language_survey.md`](../../research/zed_language_survey.md)（136 行）：实测盘点 `zedlanguage/zed` 全仓 103.3 万行 Rust 代码与 3,370 行 Zed 代码分布，系统梳理纯数据流计算模型、多级 Map 与 `as ... into ...` 编译期键冲突拦截、失败即值（`#atom` / `#errs`）、无 SMT 自研求解栈、`README.md` 愿景与 `L1` 收官真实水位对照，并剖析纯数据流设计的 5 类表达力牺牲及与 Jenny 的生态位分野。
2. 新增 [`zed_compiler_engineering_and_agent_orchestration.md`](../../research/zed_compiler_engineering_and_agent_orchestration.md)（260 行）：源码级拆解双层回滚试编译验证修复菜单、树重链分解防诊断雪崩、8-bit 短哈希碰撞强测、150 行 `async fn` 堆帧栈、$T(8n)/T(n) < 10.5$ 五重物理复杂度门禁、代码内证明三态审计，以及无锁 `ledger.jsonl`、`plan_merge.sh` 三路集合合并、`merge_check.sh` 差集跳过证明、`main_watch.sh` 双仓自动二分自愈、Colab 云农场与三模型 `*-xr` 对抗交叉评审，整理面向 Jenny 的 8 项高性价比可借鉴建议。
3. 更新 [`docs/research/README.md`](../../research/README.md) 报告索引表（保留既有 `Vx` 条目，追加两篇 `Zed` 报告条目）。

## 提交

- `33d4cfd6` — `[agy-design] docs(plan): 新增 Zed 语言全景调研与编译器工程/多 Agent 调度深度拆解报告`

查询：`git log --grep='^Task: T-20261128-zed-language-research'`。

## 验证

- Python 脚本扫描 `docs/research/*.md` 全部相对链接解析存在且无本机绝对路径链接：0 错误。
- `git status --short` 核对仅触及本任务文档文件，未触碰 `jenny.code-workspace` 及编译器/规范源码。

## 没做 / 交接

- 无遗留；报告第三部分的 8 项工程借鉴建议仅供后续排期参考，未改动现行规范或工具链代码。本地 `develop` 已提交，按铁律未推送远端。

## 需留意事项（告知）

- 无。

## 流程摩擦

- 无。
