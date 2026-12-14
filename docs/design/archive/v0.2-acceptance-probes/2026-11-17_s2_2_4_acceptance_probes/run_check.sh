#!/bin/bash
# 用法：run_check.sh <编译器目录> <探针目录>：每个文件给出期望与 check 诊断码
cd $1
while read k exp; do
  codes=$(node src/jenny.ts check $2/$k.jn 2>&1 | grep -oE "\[[EW][0-9]{4}" | tr -d '[' | sort | uniq -c | tr -s ' ' | tr '\n' ' ')
  got=A; echo "$codes" | grep -q E && got=R
  mark=" "; [ "$got" != "$exp" ] && mark="✗"
  printf "%s %-30s 期望%s 得%s  %s\n" "$mark" $k $exp $got "$codes"
done < $2/EXPECT.txt
