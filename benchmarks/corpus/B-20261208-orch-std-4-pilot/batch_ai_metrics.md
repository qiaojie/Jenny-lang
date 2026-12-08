# 批次 `B-20261208-orch-std-4-pilot` AI 编码指标与语料导出汇总

- **工作流**：`std_factory`
- **任务数**：2
- **导出样本统计**：SFT 正样本 `2` 条 · 自愈轨迹 `0` 条 · DPO 偏好对 `0` 条 · 摩擦事件 `8` 条

## 按任务与编码器实测明细

| Task | Target Module | State | Coder | Role | Model | Model Version | Temp | Prefix Tier | Prefix SHA | Static Pass@1 | Functional Pass@1 | Compile Heal | Blind Heal | SHR | Cache Hit | Cost (USD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :-: | :--- | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| T-20261208-std-pilot-cmp | library/std/cmp/mod | MERGED | agy-flash-card | shadow | gemini-4-hydrogen-medium | — | 0 | syntax_card | dd35de40d0f3 | PASS | PASS | 0 | 0 | 0 | 0.0% | $0.0000 |
| T-20261208-std-pilot-cmp | library/std/cmp/mod | MERGED | agy-flash-full | shadow | gemini-4-hydrogen-medium | — | 0 | full_skill | 0c3d7e05c84a | PASS | PASS | 0 | 0 | 0 | 0.0% | $0.0000 |
| T-20261208-std-pilot-cmp | library/std/cmp/mod | MERGED | claude-haiku-card | shadow | haiku-low | claude-haiku-5-5 | 0 | syntax_card | dd35de40d0f3 | FAIL | FAIL | 0 | 0 | 0 | 35.5% | $0.0044 |
| T-20261208-std-pilot-cmp | library/std/cmp/mod | MERGED | primary-claude-haiku-low | primary | haiku-low | claude-haiku-5-5 | 0 | full_skill | 0c3d7e05c84a | PASS | PASS | 0 | 0 | 0 | 10.8% | $0.0193 |
| T-20261208-std-pilot-math-int | library/std/math/int | MERGED | agy-flash-card | shadow | gemini-4-hydrogen-medium | — | 0 | syntax_card | dd35de40d0f3 | PASS | PASS | 0 | 0 | 0 | 42.7% | $0.0000 |
| T-20261208-std-pilot-math-int | library/std/math/int | MERGED | agy-flash-full | shadow | gemini-4-hydrogen-medium | — | 0 | full_skill | 0c3d7e05c84a | PASS | PASS | 0 | 0 | 0 | 0.0% | $0.0000 |
| T-20261208-std-pilot-math-int | library/std/math/int | MERGED | claude-haiku-card | shadow | haiku-low | claude-haiku-5-5 | 0 | syntax_card | dd35de40d0f3 | FAIL | FAIL | 0 | 0 | 0 | 32.7% | $0.0177 |
| T-20261208-std-pilot-math-int | library/std/math/int | MERGED | primary-claude-haiku-low | primary | haiku-low | claude-haiku-5-5 | 0 | full_skill | 0c3d7e05c84a | PASS | PASS | 0 | 0 | 0 | 58.1% | $0.0631 |
