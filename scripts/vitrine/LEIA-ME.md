# Vitrine gerada do catálogo do CRM

Desde 24/12/2026 os cards da vitrine de `index.html` (o miolo entre `<!-- vitrine:inicio -->` e `<!-- vitrine:fim -->`) e as fotos em `assets/img/modelos/` **não são editados à mão**: são gerados do catálogo do CRM da Bora (`https://crm.borascooterrj.com`, Configurações › Produtos). Tudo fora dos marcadores continua sendo editado pelo designer.

## Como funciona

1. Alguém muda um produto no CRM (preço, foto, descrição, estoque, "Mostrar no site").
2. A Action **Vitrine do catálogo** (`.github/workflows/vitrine.yml`) roda a cada **10 minutos** e confere o catálogo. (O Piloto 1.33 ainda não emite webhook de produto: `product.*` existe só na auditoria, não em `WEBHOOK_EVENTS`. Quando o Tom acrescentar esses eventos ao Piloto, basta criar o webhook em Configurações › Webhooks apontando para `https://n8n-n8n.mchvfo.easypanel.host/webhook/bora-catalogo`; o fluxo n8n "BORA · CRM → site" já está publicado e dispara a Action por `repository_dispatch`, com um token do GitHub na credencial dele.)
3. Em cada rodada a Action lê o catálogo e compara com o que está no site.
4. A Action roda `node scripts/vitrine/gerar.mjs`: lê `GET /api/v1/catalog` com a chave `catalog:read`, monta um card por produto publicado, baixa a foto e gera `<slug>-card.webp` (720×900) e `<slug>.webp` (1122×1402), troca o miolo da vitrine e apaga fotos que ficaram sem uso.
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

## Segredos e onde ficam

- `CATALOG_API_KEY`: chave de API do CRM com escopo `catalog:read`, guardada como **secret** do repositório no GitHub (nunca no código).
- Token do GitHub para o n8n disparar a Action: credencial no cofre do n8n, fine-grained, só este repositório, Contents: read/write.

## Rodar à mão no computador

```powershell
cd "D:\Cursor\Agência\Clientes\Bora Scooter\Site"; npm install; $env:CATALOG_API_KEY="<chave>"; node scripts/vitrine/gerar.mjs
```

Depois: `git add -A; git commit; git push` (com OK do Tom). Ao terminar, mover `node_modules` para `D:\Cursor\_para_excluir` (regra do cofre). Para testar sem o CRM: `node scripts/vitrine/gerar.mjs --catalogo fixture.json` com um JSON no formato do endpoint.

## Como desligar

Desativar o fluxo no n8n e desabilitar a Action (Actions › Vitrine do catálogo › Disable workflow). O site fica na última versão publicada. Para reverter um commit da vitrine: `git revert <sha>` e push.

Dono do processo: designer. Manutenção técnica: `ti`.
