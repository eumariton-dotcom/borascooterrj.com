// Gera a vitrine da página inicial e a página de catálogo (motos.html) a partir do catálogo do CRM da Bora
// (Piloto, GET /api/v1/catalog).
// Uso: node scripts/vitrine/gerar.mjs [--catalogo arquivo.json] [--sem-fotos]
// Variáveis: CATALOG_URL, CATALOG_API_KEY, WHATSAPP (só dígitos, com 55), SITE_DIR.
// O que faz: lê os produtos publicados, monta um <article class="bs-card"> por produto (template do designer,
// Pesquisa/2026-12-24-template-card-vitrine.md), gera as fotos em 720×900 e 1122×1402 webp, troca só o miolo
// entre <!-- vitrine:inicio --> e <!-- vitrine:fim --> em index.html e escreve motos.html inteiro a partir de
// scripts/vitrine/motos.template.html (cards com atributos data-* para os filtros, lista de cores e estilos,
// faixa de preço e JSON-LD). Nada fora disso é tocado.
import { readFile, writeFile, mkdir } from "node:fs/promises";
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
  const linhas = [];
  for (const linha of String(descricao ?? "").split(/\r?\n/)) {
    const m = linha.match(/^\s*-\s*([^:]+):\s*(.+?)\s*$/);
    if (m) { ficha[slugify(m[1])] = m[2]; linhas.push([m[1].trim(), m[2]]); }
  }
  return { ficha, linhas };
}
function curto(valor, padrao) {
  if (!valor) return padrao;
  const v = String(valor).trim();
  if (/consultar|confirmar/i.test(v)) return "consultar";
  return v.replace(/\s*\(.*$/, "").trim() || padrao;
}
// "até 60 km" -> 60; "consultar" -> 0 (desconhecida).
function km(valor) {
  const m = String(valor || "").match(/(\d+)\s*km/i);
  return m ? Number(m[1]) : 0;
}
const CORES = [
  ["preta", /\bpret[ao]\b/i], ["branca", /\bbranc[ao]\b/i], ["cinza", /\bcinza\b/i], ["vermelha", /\bvermelh[ao]\b/i],
  ["vinho", /\bvinho\b/i], ["creme", /\bcreme\b/i], ["azul", /\bazul\b/i], ["verde", /\bverde\b/i], ["amarela", /\bamarel[ao]\b/i],
  ["laranja", /\blaranja\b/i], ["prata", /\bprata\b/i], ["grafite", /\bgrafite\b/i],
];
function lerCores(texto) {
  return CORES.filter(([, re]) => re.test(texto)).map(([nome]) => nome);
}
// Estilo só quando a descrição diz (chopper, retrô, aventureira). Sem palavra, sem estilo: não inventamos rótulo.
function lerEstilo(texto) {
  if (/chopper/i.test(texto)) return "Chopper";
  if (/retr[ôo]/i.test(texto)) return "Retrô";
  if (/aventureir/i.test(texto)) return "Aventureira";
  return "";
}

function modelarProduto(item) {
  const { ficha, linhas } = lerFicha(item.description);
  const categoriaBase = (item.category || ficha.categoria || "Scooter").split("·")[0].trim();
  const potencia = curto(ficha.potencia, "1000W").replace(/\s+/g, "");
  const autonomia = curto(ficha.autonomia, "consultar");
  const velocidade = curto(ficha["velocidade-maxima"] ?? ficha.velocidade, "32 km/h");
  const bateria = String(ficha.bateria || "");
  // Linha pequena acima do nome: a Categoria da ficha; sem detalhe, acrescenta o que a bateria tem de especial ou a potência.
  let linha = ficha.categoria || item.category || categoriaBase;
  if (!linha.includes("·")) {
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
  const descricao = String(item.description || "");
  const resumo = descricao.split(/\r?\n\s*\r?\n/)[0].trim();
  const textoEstilo = `${ficha.categoria || ""} ${resumo}`;
  return {
    id: item.id,
    slug,
    nome: item.name,
    alt: `${categoriaBase} ${eletrica} ${item.name} na loja Bora Scooter`,
    tipo: categoriaBase,
    estilo: lerEstilo(textoEstilo),
    linha,
    potencia,
    autonomia,
    autonomiaKm: km(ficha.autonomia),
    velocidade,
    bateriaRemovivel: /remov/i.test(bateria),
    cores: lerCores(`${ficha.cor || ""} ${ficha.cor ? "" : resumo}`),
    resumo,
    fichaLinhas: linhas,
    precoPix: Number(item.price),
    precoCartao: Number(item.price) + 1000,
    selo,
    imageUrl: item.imageUrl || null,
  };
}

function cardHtml(p, { catalogo = false } = {}) {
  const msg = encodeURIComponent(`Oi, quero saber mais sobre a ${p.nome}.`);
  const dados = catalogo
    ? ` data-tipo="${esc(slugify(p.tipo))}" data-estilo="${esc(slugify(p.estilo))}" data-preco="${p.precoPix}" data-autonomia="${p.autonomiaKm}" data-bateria="${p.bateriaRemovivel ? "removivel" : ""}" data-cores="${esc(p.cores.join(" "))}" data-nome="${esc(p.nome.toLowerCase())}"`
    : "";
  const ficha = catalogo && p.fichaLinhas.length
    ? `
          <details class="moto-ficha">
            <summary>Ficha completa</summary>
            <p>${esc(p.resumo)}</p>
            <dl>
${p.fichaLinhas.map(([k, v]) => `              <div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("\n")}
            </dl>
          </details>`
    : "";
  return `      <article class="bs-card"${dados}>
        <div class="bs-card-foto bs-card-foto-showroom"><span class="${p.selo.classe}">${esc(p.selo.texto)}</span><img src="assets/img/modelos/${p.slug}-card.webp" alt="${esc(p.alt)}" width="720" height="900" loading="lazy"></div>
        <div class="bs-card-corpo">
          <span class="bs-card-marca">${esc(p.linha)}</span>
          <h3 class="bs-card-nome">${esc(p.nome)}</h3>
          <ul class="bs-ficha">
            <li><i class="ph-bold ph-lightning"></i>${esc(p.potencia)}</li>
            <li><i class="ph-bold ph-battery-high"></i>${esc(p.autonomia)}</li>
            <li><i class="ph-bold ph-gauge"></i>${esc(p.velocidade)}</li>
          </ul>${ficha}
          <div class="bs-preco bs-preco-sm">
            <span class="bs-preco-por"><span class="bs-preco-moeda"><span>Por</span><span>R$</span></span><span class="bs-preco-valor">${brl(p.precoPix)}</span></span>
            <span class="bs-preco-cond">no Pix · ou R$ ${brl(p.precoCartao)} em 12x sem juros</span>
          </div>
          <a class="bs-btn bs-btn-primario" href="https://wa.me/${WHATSAPP}?text=${msg}" target="_blank" rel="noopener">Quero essa</a>
        </div>
      </article>`;
}

function chipHtml(nome, valor, rotulo) {
  return `            <label class="chip"><input type="checkbox" name="${nome}" value="${esc(valor)}"><span>${esc(rotulo)}</span></label>`;
}
function capitalizar(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function arredondar(n, passo, paraCima) {
  return (paraCima ? Math.ceil(n / passo) : Math.floor(n / passo)) * passo;
}

function jsonLd(produtos) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Scooters e motos elétricas à venda na Bora Scooter",
    numberOfItems: produtos.length,
    itemListElement: produtos.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Product",
        name: p.nome,
        image: `https://borascooterrj.com/assets/img/modelos/${p.slug}.webp`,
        description: p.resumo,
        category: p.tipo,
        offers: {
          "@type": "Offer",
          price: p.precoPix,
          priceCurrency: "BRL",
          availability: p.selo.texto === "Sob encomenda" ? "https://schema.org/PreOrder" : "https://schema.org/InStock",
          itemCondition: "https://schema.org/NewCondition",
          seller: { "@type": "MotorcycleDealer", name: "Bora Scooter" },
        },
      },
    })),
  }, null, 1);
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

// 1) Vitrine da página inicial: só o miolo entre os marcadores.
const indexPath = path.join(SITE_DIR, "index.html");
let html = await readFile(indexPath, "utf8");
const bloco = `${INICIO}\n${produtos.map((p) => cardHtml(p)).join("\n")}\n      ${FIM}`;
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

// 2) Página de catálogo com filtros: motos.html inteiro, a partir do template.
const template = await readFile(path.join(aqui, "motos.template.html"), "utf8");
const precos = produtos.map((p) => p.precoPix);
const precoMin = produtos.length ? arredondar(Math.min(...precos), 500, false) : 0;
const precoMax = produtos.length ? arredondar(Math.max(...precos), 500, true) : 0;
const tipos = [...new Set(produtos.map((p) => p.tipo))].sort((a, b) => a.localeCompare(b, "pt-BR"));
const estilos = [...new Set(produtos.map((p) => p.estilo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
const cores = [...new Set(produtos.flatMap((p) => p.cores))].sort((a, b) => a.localeCompare(b, "pt-BR"));
const autonomias = [...new Set(produtos.map((p) => p.autonomiaKm).filter(Boolean))].sort((a, b) => a - b);
const campos = {
  TOTAL: String(produtos.length),
  CARDS: produtos.map((p) => cardHtml(p, { catalogo: true })).join("\n"),
  TIPOS: tipos.map((t) => chipHtml("tipo", slugify(t), t)).join("\n"),
  ESTILOS: estilos.map((e) => chipHtml("estilo", slugify(e), e)).join("\n"),
  CORES: cores.map((c) => chipHtml("cor", c, capitalizar(c))).join("\n"),
  AUTONOMIAS: autonomias.map((a) => `              <option value="${a}">${a} km ou mais</option>`).join("\n"),
  PRECO_MIN: String(precoMin),
  PRECO_MAX: String(precoMax),
  PRECO_MAX_BRL: brl(precoMax),
  MENOR_PRECO_BRL: produtos.length ? brl(Math.min(...precos)) : "0",
  GRUPO_ESTILOS: estilos.length ? "" : " hidden",
  GRUPO_CORES: cores.length ? "" : " hidden",
  GRUPO_AUTONOMIA: autonomias.length ? "" : " hidden",
  WHATSAPP,
  JSONLD: jsonLd(produtos),
  ATUALIZADO: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
};
const motos = template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in campos ? campos[k] : m));
await writeFile(path.join(SITE_DIR, "motos.html"), motos);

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
console.log(`vitrine + motos.html: ${produtos.length} produtos${semFotos ? " (sem fotos)" : ""}: ${produtos.map((p) => `${p.nome} R$ ${brl(p.precoPix)}`).join(" · ")}`);
console.log(`filtros: tipos ${tipos.join(", ")} · estilos ${estilos.join(", ") || "nenhum"} · cores ${cores.join(", ") || "nenhuma"} · preço R$ ${precoMin}–${precoMax}`);
