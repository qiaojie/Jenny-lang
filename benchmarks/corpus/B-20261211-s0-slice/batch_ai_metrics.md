# 批次 `B-20261211-s0-slice` AI 编码指标与语料导出汇总

- **工作流**：`std_factory`
- **任务数**：4
- **导出样本统计**：SFT 正样本 `4` 条 · 自愈轨迹 `1` 条 · DPO 偏好对 `3` 条 · 摩擦事件 `10` 条

## 按任务与编码器实测明细

| Task | Target Module | State | Coder | Role | Model | Model Version | Temp | Prefix Tier | Prefix SHA | Static Pass@1 | Functional Pass@1 | Compile Heal | Blind Heal | SHR | Cache Hit | Cost (USD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :-: | :--- | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| T-20261211-s0-slice-mod | library/std/slice/mod | MERGED | primary-claude-sonnet-high | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 0.0% | $0.2471 |
| T-20261211-s0-slice-mod | library/std/slice/mod | MERGED | primary-claude-sonnet-high-pfretry1 | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 11.7% | $0.4226 |
| T-20261211-s0-slice-ops | library/std/slice/ops | MERGED | primary-claude-sonnet-high | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 0.0% | $0.2478 |
| T-20261211-s0-slice-ops | library/std/slice/ops | MERGED | primary-claude-sonnet-high-pfretry1 | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 7.0% | $0.4314 |
| T-20261211-s0-slice-ops | library/std/slice/ops | MERGED | primary-claude-sonnet-high-rework1 | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 14.0% | $0.3668 |
| T-20261211-s0-slice-search | library/std/slice/search | MERGED | primary-claude-sonnet-high | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | PASS | PASS | 0 | 0 | 0 | 14.8% | $0.1901 |
| T-20261211-s0-slice-sort | library/std/slice/sort | MERGED | primary-claude-sonnet-high | primary | sonnet-high | claude-sonnet-5-5 | 0 | full_skill | 3025dc591f31 | FAIL | FAIL | 1 | 0 | 0 | 50.1% | $0.6214 |
