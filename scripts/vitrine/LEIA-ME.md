# Vitrine e página de motos geradas do catálogo do CRM

Desde 24/12/2026 os cards da vitrine de `index.html` (o miolo entre `<!-- vitrine:inicio -->` e `<!-- vitrine:fim -->`) e as fotos em `assets/img/modelos/` **não são editados à mão**: são gerados do catálogo do CRM da Bora (`https://crm.borascooterrj.com`, Configurações › Produtos). Desde 28/12/2026 a página **`motos.html`** (catálogo completo com filtros, `borascooterrj.com/motos`) também é gerada inteira, a partir de `scripts/vitrine/motos.template.html`. Tudo fora dos marcadores de `index.html` e o texto fixo do template continuam sendo editados pelo designer; **não edite `motos.html` à mão**, a próxima rodada sobrescreve.

## Como funciona

1. Alguém muda um produto no CRM (preço, foto, descrição, estoque, "Mostrar no site").
2. O fluxo n8n **"BORA · CRM → site (gatilho da vitrine)"** (`KqeJKJbTpy6BWKIb`) chama a Action **Vitrine do catálogo** (`.github/workflows/vitrine.yml`) por `repository_dispatch` **a cada 10 minutos** (relógio ligado em 28/12/2026) e, quando o CRM passar a emitir webhook de produto, na hora. A Action sai em cerca de 1 minuto. O agendamento da própria Action ficou só de reserva (a cada 3 h), porque o GitHub atrasa cron em horas: medido de 26 a 28/12/2026, rodava a cada 3 a 7 h. (O Piloto 1.33 ainda não emite webhook de produto: `product.*` existe só na auditoria, não em `WEBHOOK_EVENTS`. Quando o Tom acrescentar esses eventos ao Piloto, basta criar o webhook em Configurações › Webhooks apontando para `https://n8n-n8n.mchvfo.easypanel.host/webhook/bora-catalogo`; o fluxo n8n "BORA · CRM → site" já está publicado e dispara a Action por `repository_dispatch`, com um token do GitHub na credencial dele.)
3. Em cada rodada a Action lê o catálogo e compara com o que está no site.
4. A Action roda `node scripts/vitrine/gerar.mjs`: lê `GET /api/v1/catalog` com a chave `catalog:read`, monta um card por produto publicado, baixa a foto e gera `<slug>-card.webp` (720×900) e `<slug>.webp` (1122×1402), troca o miolo da vitrine, escreve `motos.html` e apaga fotos que ficaram sem uso.
5. Se algo mudou, faz commit e push na `main`; o GitHub Pages publica em 1 a 2 minutos.
6. Para forçar uma rodada agora: Actions › Vitrine do catálogo › Run workflow (ou `gh workflow run vitrine.yml`).

## Regras que o gerador aplica (do template do designer)

- Entram só produtos **ativos** com **Mostrar no site** ligado. Estoque 0 tira o produto do site. Estoque 1 põe o selo "Última unidade"; "Sem controle" põe "Sem CNH"; "Sob encomenda" põe esse texto.
- Ordem: preço Pix decrescente, depois nome.
- Preço no cartão = Pix + R$ 1.000, em 12x sem juros.
- A ficha do card vem das linhas `- Chave: valor` da **descrição** do produto (formato de `CRM/produtos-fichas-tecnicas.md`): Potência, Autonomia, Velocidade máxima, Categoria, Bateria. Valor com "consultar" ou "confirmar" vira "consultar". Sem a linha, usa 1000W, consultar, 32 km/h.
- Linha pequena acima do nome: a Categoria da ficha; se não tiver detalhe, ganha "· bateria removível" ou "· bateria LiFePO4" conforme a linha Bateria, senão "· potência".
- Botão "Quero essa": `wa.me/<WHATSAPP>` com a mensagem "Oi, quero saber mais sobre a <nome>."; o número é a variável `WHATSAPP` da Action (padrão 5521994129248).
- Foto: recorte central 4:5 da imagem do CRM. Mandar foto já em 4:5 (1024×1280 ou maior) para não cortar.

## Página de motos (`motos.html`) e seus filtros

- Mesmos cards da vitrine, mais "Ficha completa" (primeiro parágrafo da descrição + todas as linhas `- Chave: valor`).
- Filtros, todos no navegador, sem servidor: **Tipo** (Categoria do produto: Scooter, Triciclo), **Estilo** (só aparece quando a descrição diz "chopper", "retrô" ou "aventureira"; sem a palavra, sem estilo: não inventamos rótulo), **Preço no Pix** (régua de R$ 500 em R$ 500), **Autonomia** (mínimo em km lido de "até N km"; "consultar" só entra em "qualquer autonomia"), **Bateria removível** (linha Bateria com "removível"), **Cor** (linha Cor; sem ela, cores citadas no primeiro parágrafo), busca por nome e ordenação.
- O estado dos filtros vai para a URL (`/motos?estilo=chopper&max=8000`), então dá para mandar ao cliente um link já filtrado.
- Para que um filtro pegue um produto novo, basta a descrição no CRM seguir o formato da ficha; nada a configurar no site.
- Dados estruturados: `ItemList` de `Product` com preço e disponibilidade, gerados junto.

## Segredos e onde ficam

- `CATALOG_API_KEY`: chave de API do CRM com escopo `catalog:read`, guardada como **secret** do repositório no GitHub (nunca no código).
- Token do GitHub para o n8n disparar a Action: credencial **"GitHub · borascooterrj.com (vitrine)"** no cofre do n8n (criada em 28/12/2026), token fine-grained "n8n · vitrine borascooterrj.com", só este repositório, Contents: read/write, sem expiração. Para revogar: GitHub › Settings › Developer settings › Fine-grained tokens.

## Rodar à mão no computador

```powershell
cd "D:\Cursor\Agência\Clientes\Bora Scooter\Site"; npm install; $env:CATALOG_API_KEY="<chave>"; node scripts/vitrine/gerar.mjs
```

Depois: `git add -A; git commit; git push` (com OK do Tom). Ao terminar, mover `node_modules` para `D:\Cursor\_para_excluir` (regra do cofre). Para testar sem o CRM: `node scripts/vitrine/gerar.mjs --catalogo fixture.json` com um JSON no formato do endpoint.

## Testar antes de publicar

`node scripts/vitrine/gerar.mjs --catalogo fixture.json --sem-fotos` e abrir `motos.html` no navegador. O designer tem um roteiro Playwright que exercita cada filtro (fica fora do cofre).

## Como desligar

Desativar o fluxo no n8n (para o relógio de 10 min) e desabilitar a Action (Actions › Vitrine do catálogo › Disable workflow). O site fica na última versão publicada. Para reverter um commit da vitrine: `git revert <sha>` e push.

Dono do processo: designer. Manutenção técnica: `ti`.
