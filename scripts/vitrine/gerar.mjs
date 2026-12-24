// Gera a vitrine do site a partir do catálogo do CRM da Bora (Piloto, GET /api/v1/catalog).
// Uso: node scripts/vitrine/gerar.mjs [--catalogo arquivo.json] [--sem-fotos]
// Variáveis: CATALOG_URL, CATALOG_API_KEY, WHATSAPP (só dígitos, com 55), SITE_DIR.
// O que faz: lê os produtos publicados, monta um <article class="bs-card"> por produto (template do designer,
// Pesquisa/2026-12-24-template-card-vitrine.md), gera as fotos em 720×900 e 1122×1402 webp e troca só o miolo
// entre <!-- vitrine:inicio --> e <!-- vitrine:fim --> em index.html. Nada fora disso é tocado.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = process.env.SITE_DIR || path.resolve(aqui, "..", "..");
const CATALOG_URL = process.env.CATALOG_URL || "https://crm.borascooterrj.com/api/v1/catalog";
const CATALOG_API_KEY = process.env.CATALOG_API_KEY || "";
const WHATSAPP = (process.env.WHATSAPP || "5521994129248").replace(/\D/g, "");
const args = process.argv.slice(2);
const arqCatalogo = args.includes("--catalogo") ? args[args.indexOf("--catalogo") + 1] : null;
const semFotos = args.includes("--sem-fotos");

const INICIO = "<!-- vitrine:inicio (gerado pelo catálogo do CRM; não editar à mão) -->";
const FIM = "<!-- vitrine:fim -->";

function slugify(s) {
  return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function brl(n) {
  return Math.round(Number(n)).toLocaleString("pt-BR");
}
// Ficha técnica: linhas "- Chave: valor" na descrição (formato fixo do ti em CRM/produtos-fichas-tecnicas.md).
function lerFicha(descricao) {
  const ficha = {};
  for (const linha of String(descricao ?? "").split(/\r?\n/)) {
    const m = linha.match(/^\s*-\s*([^:]+):\s*(.+?)\s*$/);
    if (m) ficha[slugify(m[1])] = m[2];
  }
  return ficha;
}
function curto(valor, padrao) {
  if (!valor) return padrao;
  const v = String(valor).trim();
  if (/consultar|confirmar/i.test(v)) return "consultar";
  return v.replace(/\s*\(.*$/, "").trim() || padrao;
}

function modelarProduto(item) {
  const ficha = lerFicha(item.description);
  const categoriaBase = (item.category || ficha.categoria || "Scooter").split("·")[0].trim();
  const potencia = curto(ficha.potencia, "1000W").replace(/\s+/g, "");
  const autonomia = curto(ficha.autonomia, "consultar");
  const velocidade = curto(ficha["velocidade-maxima"] ?? ficha.velocidade, "32 km/h");
  // Linha pequena acima do nome: a Categoria da ficha; sem detalhe, acrescenta o que a bateria tem de especial ou a potência.
  let linha = ficha.categoria || item.category || categoriaBase;
  if (!linha.includes("·")) {
    const bateria = String(ficha.bateria || "");
    if (/remov/i.test(bateria)) linha = `${linha} · bateria removível`;
    else if (/lifepo/i.test(bateria)) linha = `${linha} · bateria LiFePO4`;
    else if (potencia !== "consultar") linha = `${linha} · ${potencia}`;
  }
  const disp = item.availability || { mode: "none" };
  if (disp.mode === "stock" && (disp.stockQty ?? 0) <= 0) return null; // vendida: sai da vitrine
  if (disp.inStock === false) return null;
  let selo = { texto: "Sem CNH", classe: "bs-selo bs-selo-marca" };
  if (disp.mode === "stock" && disp.stockQty === 1) selo = { texto: "Última unidade", classe: "bs-selo " };
  if (disp.mode === "on_demand") selo = { texto: "Sob encomenda", classe: "bs-selo " };
  const eletrica = /^tric/i.test(categoriaBase) ? "elétrico" : "elétrica";
  const slug = item.slug ? slugify(item.slug) : slugify(item.name);
  return {
    id: item.id,
    slug,
    nome: item.name,
    alt: `${categoriaBase} ${eletrica} ${item.name} na loja Bora Scooter`,
    linha,
    potencia,
    autonomia,
    velocidade,
    precoPix: Number(item.price),
    precoCartao: Number(item.price) + 1000,
    selo,
    imageUrl: item.imageUrl || null,
  };
}

function cardHtml(p) {
  const msg = encodeURIComponent(`Oi, quero saber mais sobre a ${p.nome}.`);
  return `      <article class="bs-card">
        <div class="bs-card-foto bs-card-foto-showroom"><span class="${p.selo.classe}">${esc(p.selo.texto)}</span><img src="assets/img/modelos/${p.slug}-card.webp" alt="${esc(p.alt)}" width="720" height="900" loading="lazy"></div>
        <div class="bs-card-corpo">
          <span class="bs-card-marca">${esc(p.linha)}</span>
          <h3 class="bs-card-nome">${esc(p.nome)}</h3>
          <ul class="bs-ficha">
            <li><i class="ph-bold ph-lightning"></i>${esc(p.potencia)}</li>
            <li><i class="ph-bold ph-battery-high"></i>${esc(p.autonomia)}</li>
            <li><i class="ph-bold ph-gauge"></i>${esc(p.velocidade)}</li>
          </ul>
          <div class="bs-preco bs-preco-sm">
            <span class="bs-preco-por"><span class="bs-preco-moeda"><span>Por</span><span>R$</span></span><span class="bs-preco-valor">${brl(p.precoPix)}</span></span>
            <span class="bs-preco-cond">no Pix · ou R$ ${brl(p.precoCartao)} em 12x sem juros</span>
          </div>
          <a class="bs-btn bs-btn-primario" href="https://wa.me/${WHATSAPP}?text=${msg}" target="_blank" rel="noopener">Quero essa</a>
        </div>
      </article>`;
}

async function baixar(url) {
  if (/^https?:/i.test(url)) {
    const r = await fetch(url, { headers: CATALOG_API_KEY ? { Authorization: `Bearer ${CATALOG_API_KEY}` } : {} });
    if (!r.ok) throw new Error(`foto ${url}: HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return readFile(url.replace(/^file:\/\//, ""));
}

async function gerarFotos(p, pasta) {
  if (!p.imageUrl) { console.warn(`! ${p.nome}: sem foto no catálogo; o card aponta para ${p.slug}-card.webp, que precisa existir`); return; }
  const original = await baixar(p.imageUrl);
  const base = sharp(original, { failOn: "none" }).rotate();
  await base.clone().resize(720, 900, { fit: "cover", position: "centre" }).webp({ quality: 82 }).toFile(path.join(pasta, `${p.slug}-card.webp`));
  await base.clone().resize(1122, 1402, { fit: "cover", position: "centre" }).webp({ quality: 82 }).toFile(path.join(pasta, `${p.slug}.webp`));
}

async function lerCatalogo() {
  if (arqCatalogo) return JSON.parse(await readFile(arqCatalogo, "utf8"));
  if (!CATALOG_API_KEY) throw new Error("Defina CATALOG_API_KEY (chave do CRM com escopo catalog:read) ou use --catalogo arquivo.json");
  const r = await fetch(CATALOG_URL, { headers: { Authorization: `Bearer ${CATALOG_API_KEY}` } });
  if (!r.ok) throw new Error(`catálogo: HTTP ${r.status} ${await r.text()}`);
  return r.json();
}

const catalogo = await lerCatalogo();
const produtos = (catalogo.items || [])
  .map(modelarProduto)
  .filter(Boolean)
  .sort((a, b) => b.precoPix - a.precoPix || a.nome.localeCompare(b.nome, "pt-BR"));

const pastaFotos = path.join(SITE_DIR, "assets", "img", "modelos");
await mkdir(pastaFotos, { recursive: true });
if (!semFotos) for (const p of produtos) await gerarFotos(p, pastaFotos);

const indexPath = path.join(SITE_DIR, "index.html");
let html = await readFile(indexPath, "utf8");
const bloco = `${INICIO}\n${produtos.map(cardHtml).join("\n")}\n      ${FIM}`;
if (html.includes(INICIO) && html.includes(FIM)) {
  const a = html.indexOf(INICIO);
  const b = html.indexOf(FIM) + FIM.length;
  html = html.slice(0, a) + bloco + html.slice(b);
} else {
  // Primeira vez: o miolo de <div class="vitrine"> são só os <article>; coloca os marcadores em volta.
  const abre = html.indexOf('<div class="vitrine">');
  if (abre < 0) throw new Error('index.html sem <div class="vitrine">');
  const inicioMiolo = html.indexOf(">", abre) + 1;
  const fimMiolo = html.indexOf("\n    </div>", inicioMiolo);
  if (fimMiolo < 0) throw new Error("não achei o fechamento da vitrine");
  html = html.slice(0, inicioMiolo) + "\n      " + bloco + html.slice(fimMiolo);
}
await writeFile(indexPath, html);

// Limpa fotos antigas da pasta de modelos que não são mais usadas por nenhum lugar do index.html.
if (!semFotos) {
  const { readdir, unlink } = await import("node:fs/promises");
  const gerados = new Set(produtos.flatMap((p) => [`${p.slug}-card.webp`, `${p.slug}.webp`]));
  for (const f of await readdir(pastaFotos)) {
    if (gerados.has(f) || html.includes(`assets/img/modelos/${f}`)) continue;
    await unlink(path.join(pastaFotos, f));
    console.log(`- removida foto sem uso: ${f}`);
  }
}
console.log(`vitrine: ${produtos.length} produtos${semFotos ? " (sem fotos)" : ""}: ${produtos.map((p) => `${p.nome} R$ ${brl(p.precoPix)}`).join(" · ")}`);
