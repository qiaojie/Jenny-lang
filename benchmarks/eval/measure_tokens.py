#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Jenny Stage 0 Token Economics (TCR & ECC) and v2.0 Syntax Compliance Evaluator.
"""

import os
import re
import json
from pathlib import Path
from typing import Dict, List, Tuple

ROOT_DIR = Path(__file__).resolve().parents[2]
SEED_DIR = ROOT_DIR / "benchmarks" / "seed_10"

TOKEN_PATTERN = re.compile(
    r"[A-Za-z_][A-Za-z0-9_]*|[0-9]+|==|!=|<=|>=|->|=>|::|\+=|-=|\*=|/=|&&|\|\||[^\s\w]"
)


def count_code_tokens(code: str) -> int:
    """Count lexical/subword code tokens (stripping comments and blank lines)."""
    lines = []
    for line in code.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        lines.append(line)
    cleaned = "\n".join(lines)
    try:
        import tiktoken  # type: ignore
        enc = tiktoken.get_encoding("cl100k_base")
        return len(enc.encode(cleaned))
    except Exception:
        return len(TOKEN_PATTERN.findall(cleaned))


def extract_jni_code_blocks(jni_text: str) -> Tuple[str, str]:
    """
    Return (all_jenny_code, interface_only_code_without_examples) from a .jni file.
    """
    blocks = re.findall(r"```jenny\s*\n(.*?)```", jni_text, flags=re.DOTALL)
    full_code = "\n".join(blocks)
    # Remove @example(...) { ... } blocks to measure downstream caller interface context
    interface_lines = []
    in_example = False
    brace_depth = 0
    for line in full_code.splitlines():
        if line.strip().startswith("@example"):
            in_example = True
            brace_depth = line.count("{") - line.count("}")
            if brace_depth <= 0:
                in_example = False
            continue
        if in_example:
            brace_depth += line.count("{") - line.count("}")
            if brace_depth <= 0:
                in_example = False
            continue
        interface_lines.append(line)
    return full_code, "\n".join(interface_lines)


def check_v2_syntax_compliance(jni_text: str, jn_text: str) -> Dict[str, int]:
    """Check SYN-01 through SYN-05 v2.0 syntax compliance rules."""
    jni_code, _ = extract_jni_code_blocks(jni_text)
    combined_code = jni_code + "\n" + jn_text

    # SYN-01: Forbidden Rust-style reference tokens (&T, &mut, &self, &*T, &^T)
    # Note: && (logical AND) is allowed; single & followed by identifier/mut/self/*/^ is forbidden.
    syn01_matches = re.findall(r"(?<!&)&(?!&)\s*(?:mut\b|self\b|\*|\^|[A-Za-z_])", combined_code)

    # SYN-02: Forbidden explicit lifetime <'a> or view struct
    syn02_matches = re.findall(r"<'[a-z_]+>|\bview\s+struct\b", combined_code)

    # SYN-03: Forbidden if let, #if, @meta, ternary ? :
    syn03_matches = re.findall(r"\bif\s+let\b|#if\b|@meta\b", combined_code)

    # SYN-04: Forbidden /// or //! doc comments in .jni
    syn04_matches = re.findall(r"^\s*///|^\s*//!", jni_text, flags=re.MULTILINE)

    # SYN-05: Named functions in .jn returning non-void must have explicit return or raise
    syn05_violations = 0
    fn_pattern = re.compile(
        r"pub\s+fn\s+([A-Za-z0-9_]+)\s*\([^)]*\)\s*->\s*([^{]+)\{",
        flags=re.MULTILINE,
    )
    for match in fn_pattern.finditer(jn_text):
        ret_type = match.group(2).strip()
        if ret_type.startswith("void"):
            continue
        start_idx = match.end()
        depth = 1
        idx = start_idx
        while idx < len(jn_text) and depth > 0:
            if jn_text[idx] == "{":
                depth += 1
            elif jn_text[idx] == "}":
                depth -= 1
            idx += 1
        body = jn_text[start_idx : idx - 1]
        if "return " not in body and "raise " not in body:
            syn05_violations += 1

    return {
        "SYN-01": len(syn01_matches),
        "SYN-02": len(syn02_matches),
        "SYN-03": len(syn03_matches),
        "SYN-04": len(syn04_matches),
        "SYN-05": syn05_violations,
    }


def evaluate_all() -> Dict:
    seed_dirs = sorted([d for d in SEED_DIR.iterdir() if d.is_dir()])
    s1_dir = ROOT_DIR / "benchmarks" / "stage1_flow"
    s1_dirs = sorted([d for d in s1_dir.iterdir() if d.is_dir()]) if s1_dir.exists() else []
    s2_dir = ROOT_DIR / "benchmarks" / "stage2_mem"
    s2_dirs = sorted([d for d in s2_dir.iterdir() if d.is_dir()]) if s2_dir.exists() else []
    s3_dir = ROOT_DIR / "benchmarks" / "stage3_spin"
    s3_dirs = sorted([d for d in s3_dir.iterdir() if d.is_dir()]) if s3_dir.exists() else []
    s4_dir = ROOT_DIR / "benchmarks" / "stage4_native"
    s4_dirs = sorted([d for d in s4_dir.iterdir() if d.is_dir()]) if s4_dir.exists() else []
    benchmarks = seed_dirs + s1_dirs + s2_dirs + s3_dirs + s4_dirs
    rows = []
    syn_totals = {"SYN-01": 0, "SYN-02": 0, "SYN-03": 0, "SYN-04": 0, "SYN-05": 0}

    total_rs = 0
    total_jni_full = 0
    total_jni_iface = 0
    total_jn = 0
    total_jenny = 0

    s2_rs = 0
    s2_jni_iface = 0
    s2_jn = 0
    s2_jenny = 0

    s3_rs = 0
    s3_jni_iface = 0
    s3_jn = 0
    s3_jenny = 0
    s3_dsl_rs = 0
    s3_dsl_jn = 0

    s4_rs = 0
    s4_jni_iface = 0
    s4_jn = 0
    s4_jenny = 0

    for bdir in benchmarks:
        jni_file = next(bdir.glob("*.jni"))
        jn_file = next(bdir.glob("*.jn"))
        rs_file = next(bdir.glob("*.rs"))

        jni_text = jni_file.read_text(encoding="utf-8")
        jn_text = jn_file.read_text(encoding="utf-8")
        rs_text = rs_file.read_text(encoding="utf-8")

        jni_full_code, jni_iface_code = extract_jni_code_blocks(jni_text)

        rs_tokens = count_code_tokens(rs_text)
        jni_full_tokens = count_code_tokens(jni_full_code)
        jni_iface_tokens = count_code_tokens(jni_iface_code)
        jn_tokens = count_code_tokens(jn_text)
        jenny_total = jni_full_tokens + jn_tokens

        tcr_total = jenny_total / rs_tokens
        tcr_impl_only = jn_tokens / rs_tokens
        ecc_iface_saving = 1.0 - (jni_iface_tokens / jenny_total)

        syn = check_v2_syntax_compliance(jni_text, jn_text)
        for k, v in syn.items():
            syn_totals[k] += v

        rows.append(
            {
                "benchmark": bdir.name,
                "rs_tokens": rs_tokens,
                "jni_iface_tokens": jni_iface_tokens,
                "jni_full_tokens": jni_full_tokens,
                "jn_tokens": jn_tokens,
                "jenny_total_tokens": jenny_total,
                "tcr": round(tcr_total, 4),
                "tcr_impl": round(tcr_impl_only, 4),
                "ecc_saving": round(ecc_iface_saving, 4),
                "syntax_violations": syn,
            }
        )

        total_rs += rs_tokens
        total_jni_full += jni_full_tokens
        total_jni_iface += jni_iface_tokens
        total_jn += jn_tokens
        total_jenny += jenny_total

        if bdir in s2_dirs:
            s2_rs += rs_tokens
            s2_jni_iface += jni_iface_tokens
            s2_jn += jn_tokens
            s2_jenny += jenny_total

        if bdir in s3_dirs:
            s3_rs += rs_tokens
            s3_jni_iface += jni_iface_tokens
            s3_jn += jn_tokens
            s3_jenny += jenny_total
            if bdir.name.startswith(("B19_", "B20_", "B21_")):
                s3_dsl_rs += rs_tokens
                s3_dsl_jn += jn_tokens

        if bdir in s4_dirs:
            s4_rs += rs_tokens
            s4_jni_iface += jni_iface_tokens
            s4_jn += jn_tokens
            s4_jenny += jenny_total

    summary = {
        "total_rs_tokens": total_rs,
        "total_jni_iface_tokens": total_jni_iface,
        "total_jni_full_tokens": total_jni_full,
        "total_jn_tokens": total_jn,
        "total_jenny_tokens": total_jenny,
        "overall_tcr": round(total_jenny / total_rs, 4),
        "overall_tcr_impl": round(total_jn / total_rs, 4),
        "overall_ecc_saving": round(1.0 - (total_jni_iface / total_jenny), 4),
        "stage2_mem_summary": {
            "s2_rs_tokens": s2_rs,
            "s2_jni_iface_tokens": s2_jni_iface,
            "s2_jn_tokens": s2_jn,
            "s2_jenny_tokens": s2_jenny,
            "s2_tcr": round(s2_jenny / s2_rs, 4) if s2_rs else 0.0,
            "s2_tcr_impl": round(s2_jn / s2_rs, 4) if s2_rs else 0.0,
            "s2_ecc_saving": round(1.0 - (s2_jni_iface / s2_jenny), 4) if s2_jenny else 0.0,
        },
        "stage3_spin_summary": {
            "s3_rs_tokens": s3_rs,
            "s3_jni_iface_tokens": s3_jni_iface,
            "s3_jn_tokens": s3_jn,
            "s3_jenny_tokens": s3_jenny,
            "s3_tcr": round(s3_jenny / s3_rs, 4) if s3_rs else 0.0,
            "s3_tcr_impl": round(s3_jn / s3_rs, 4) if s3_rs else 0.0,
            "s3_dsl_tcr_impl": round(s3_dsl_jn / s3_dsl_rs, 4) if s3_dsl_rs else 0.0,
            "s3_ecc_saving": round(1.0 - (s3_jni_iface / s3_jenny), 4) if s3_jenny else 0.0,
        },
        "stage4_native_summary": {
            "s4_rs_tokens": s4_rs,
            "s4_jni_iface_tokens": s4_jni_iface,
            "s4_jn_tokens": s4_jn,
            "s4_jenny_tokens": s4_jenny,
            "s4_tcr": round(s4_jenny / s4_rs, 4) if s4_rs else 0.0,
            "s4_tcr_impl": round(s4_jn / s4_rs, 4) if s4_rs else 0.0,
            "s4_ecc_saving": round(1.0 - (s4_jni_iface / s4_jenny), 4) if s4_jenny else 0.0,
        },
        "syntax_totals": syn_totals,
        "benchmarks": rows,
    }
    return summary


if __name__ == "__main__":
    report = evaluate_all()
    print(json.dumps(report, indent=2, ensure_ascii=False))
