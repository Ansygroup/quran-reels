const d = require(process.argv[2]);
for (const r of d) {
  console.log("==", r.page, "| LCP", Math.round(r.lcp), "ms | total", Math.round(r.totalBytes / 1024), "KB");
  for (const i of r.imgs) {
    const n = r.netImgs[(i.src || "").split("?")[0]] || {};
    console.log("   ", i.w + "x" + i.h, "attr", i.attrW + "x" + i.attrH, "loading=" + i.loading, "inArticle=" + i.inArticle, Math.round((n.bytes || 0) / 1024) + "KB", (i.src || "").split("/").pop().slice(0, 70));
  }
}
