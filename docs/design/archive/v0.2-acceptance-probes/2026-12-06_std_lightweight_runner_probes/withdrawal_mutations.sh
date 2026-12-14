#!/bin/bash
# 用法：ACC_EXPORT_DIR=<导出副本> withdrawal_mutations.sh <id> <file> <perl 替换表达式>（每次只改一处，跑 std_test_test 后自动还原）
T=${ACC_EXPORT_DIR:?请设置为待验提交的导出副本目录}
id=$1; f=$2; expr=$3
cd $T
cp $f /tmp/bak.ts
perl -0pi -e "$expr" $f
if cmp -s $f /tmp/bak.ts; then echo "[$id] 变异未生效"; exit 2; fi
node tools/tests/std_test_test.ts > /tmp/$id.log 2>&1; code=$?
cp /tmp/bak.ts $f
echo "[$id] exit=$code  $(grep -c '  FAIL' /tmp/$id.log) FAIL: $(grep '  FAIL' /tmp/$id.log | sed 's/  FAIL  //' | cut -c1-40 | tr '\n' ';')"
