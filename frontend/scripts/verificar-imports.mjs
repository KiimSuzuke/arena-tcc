// Verificação do CI: todo nome importado de um arquivo do projeto precisa
// existir como export nele (o ESLint não confere isso).
// Confere se todo nome importado de um arquivo local existe como export nele.
import fs from "fs"; import path from "path";
const raiz = "src"; const arquivos = [];
(function andar(d){ for (const f of fs.readdirSync(d)) { const p = path.join(d,f); fs.statSync(p).isDirectory() ? andar(p) : /\.(jsx?|mjs)$/.test(f) && arquivos.push(p); } })(raiz);
const exportsDe = (p) => { const t = fs.readFileSync(p,"utf8"); const n = new Set();
  for (const m of t.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_]+)/g)) n.add(m[1]);
  for (const m of t.matchAll(/export\s*\{([^}]+)\}/g)) m[1].split(",").forEach(x => n.add(x.trim().split(/\s+as\s+/).pop()));
  if (/export\s+default/.test(t)) n.add("default"); return n; };
let erros = 0;
for (const a of arquivos) { const t = fs.readFileSync(a,"utf8");
  for (const m of t.matchAll(/import\s+((?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|[\w$]+|\*\s+as\s+\w+))\s+from\s+["'](\.[^"']+)["']/g)) {
    let alvo = path.resolve(path.dirname(a), m[2]); const cand = [alvo, alvo+".js", alvo+".jsx", alvo+"/index.js"].find(c => fs.existsSync(c) && fs.statSync(c).isFile());
    if (!cand) { console.log("ARQUIVO INEXISTENTE", a, m[2]); erros++; continue; }
    if (/\.css$/.test(cand)) continue;
    const ex = exportsDe(cand); const espec = m[1];
    const nomes = (espec.match(/\{([^}]*)\}/)?.[1] ?? "").split(",").map(x=>x.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    const padrao = espec.replace(/\{[^}]*\}/,"").replace(",","").trim();
    if (padrao && !ex.has("default")) { console.log("SEM DEFAULT", a, "->", m[2]); erros++; }
    for (const n of nomes) if (!ex.has(n)) { console.log("NÃO EXPORTADO", a, ":", n, "de", m[2]); erros++; }
  }
  for (const m of t.matchAll(/import\(\s*["'](\.[^"']+)["']\s*\)(?:\.then\(\(m\) => \(\{ default: m\.(\w+) \}\)\))?/g)) {
    const alvo = path.resolve(path.dirname(a), m[1]); const cand = [alvo+".jsx", alvo+".js"].find(fs.existsSync);
    if (!cand) { console.log("LAZY INEXISTENTE", a, m[1]); erros++; continue; }
    const ex = exportsDe(cand); if (!ex.has(m[2] ?? "default")) { console.log("LAZY SEM EXPORT", a, m[1], m[2]); erros++; }
  }
}
console.log(arquivos.length, "arquivos verificados,", erros, "problema(s)");
process.exit(erros ? 1 : 0);
