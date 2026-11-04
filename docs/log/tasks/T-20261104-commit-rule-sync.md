# T-20261104-commit-rule-sync：同步提交规范

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成
- **来源：** 用户 2026-11-04 裁定保留 `Agent:` 标记，要求按建议修改规范
- **分支和起点：** S2.1，`552f72a`

## 做了什么

提交格式统一为：主题前加 `[<Agent 标识>]`，结尾带 `Agent:`、`Task:`。改了 `AGENTS.md` 铁律 10、`agent_collaboration.md` §3、`git_commit.md` §1；去掉已删除钩子的说明；在 `T-20261104-r8-dict-fix` 文末更正格式出处。

## 提交

`git log --grep='^Task: T-20261104-commit-rule-sync'`

## 验证

- `AGENTS.md` 仍小于 8 KB。
- `grep` 确认 `AGENTS.md`、`MEMORY.md`、`docs/rules/` 里不再提到钩子文件。

## 没做 / 交接

- 钩子没有恢复，也没有改 `core.hooksPath`（本地配置指向已不存在的目录，没有影响）。
- `human` 提交的要求没动：§3 仍只写“可以不带 `Task:`”，没有说是否要加前缀。用户自己的提交 `552f72a` 没有前缀和标记。
- 历史任务日志 `T-20261103-rules-layout.md` 里的钩子记录是过程记录，保留。
