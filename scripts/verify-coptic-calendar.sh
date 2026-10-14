#!/bin/sh
# Diffs the widget's Swift calendar port (ios/App/FastWidget/CopticCalendar.swift)
# against the site's JS (src/data) for every day from 2020 through 2040.
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/main.swift" <<'SWIFT'
import Foundation
var cal = Calendar(identifier: .gregorian)
var d = cal.date(from: DateComponents(year: 2020, month: 1, day: 1))!
let end = cal.date(from: DateComponents(year: 2041, month: 1, day: 1))!
while d < end {
    let c = cal.dateComponents([.year, .month, .day], from: d)
    let cop = CopticCalendar.copticDate(d)
    print(String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!), cop.month, cop.day, CopticCalendar.fast(on: d) ?? "-")
    d = cal.date(byAdding: .day, value: 1, to: d)!
}
SWIFT
swiftc -O ios/App/FastWidget/CopticCalendar.swift "$tmp/main.swift" -o "$tmp/swiftcal"
"$tmp/swiftcal" > "$tmp/swift.txt"

node --input-type=module -e '
import { getFast } from "./src/data/fasts.js";
import { gregorianToCoptic } from "./src/data/saints.js";
const pad = (n, w = 2) => String(n).padStart(w, "0");
for (let d = new Date(2020, 0, 1); d < new Date(2041, 0, 1); d.setDate(d.getDate() + 1)) {
  const { month, day } = gregorianToCoptic(d);
  console.log(`${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${month} ${day} ${getFast(d) ?? "-"}`);
}' > "$tmp/js.txt"

diff "$tmp/js.txt" "$tmp/swift.txt" && echo "OK: Swift matches JS for $(wc -l < "$tmp/js.txt" | tr -d ' ') days"
