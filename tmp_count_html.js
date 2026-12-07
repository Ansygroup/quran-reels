const fs = require("fs"), path = require("path");
const PUBLIC = "/tmp/qr/public";
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".vercel", "img", "fonts", "data", "css", "js"].includes(e.name)) continue;
      walk(p, acc);
    } else if (e.name.endsWith(".html")) acc.push(p);
  }
  return acc;
}
const files = walk(PUBLIC);
let noindex = 0, indexable = [];
for (const f of files) {
  const head = fs.readFileSync(f, "utf8").slice(0, 4000);
  if (/name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(head)) noindex++;
  else indexable.push(f);
}
console.log("html total:", files.length, "noindex:", noindex, "indexable:", indexable.length);
const groups = {};
for (const f of indexable) {
  let rel = path.relative(PUBLIC, f).split(path.sep).join("/");
  const key = rel.includes("/") ? rel.split("/")[0] : "(root)";
  groups[key] = (groups[key] || 0) + 1;
}
console.log(groups);
console.log("sample:", indexable.slice(0, 15).map((f) => "/" + path.relative(PUBLIC, f)));
