# 📻 Agregador de Rádio e Podcast

Um agregador de **rádio ao vivo** e **podcasts** que reproduz os programas pelos
**links públicos** das próprias fontes — streams públicos das estações e feeds
RSS públicos dos podcasts. O app não hospeda áudio, não exige conta e não
precisa de chave de API.

Feito em HTML, CSS e JavaScript puros (sem build, sem dependências), com visual
neo-brutalista (cards com borda grossa e sombra dura, verde-lima/roxo/laranja/teal)
e modo escuro para conforto visual à noite. Interface 100% em português brasileiro.

## Funcionalidades

### Rádio
- Catálogo com milhares de estações (mais de 2.700 só no Brasil), incluindo
  **rádios locais de cidades pequenas**
- **Busca por cidade ou nome** da estação (ex.: “Anápolis”, “Itaperuna”)
- **Categorias por estado**: grade rolável de chips com os **27 estados do
  Brasil** (com UF) e os **50 estados dos EUA + DC**; tocar filtra, tocar de
  novo limpa. Atalhos “Estados do Brasil” e “Estados dos EUA” na tela inicial
- Alternância **Brasil · Português** / **EUA · Inglês** / **🌎 Espanhol**:
  nos dois primeiros, estações sem idioma cadastrado entram (é o caso de
  muitas rádios locais), mas estação explicitamente em outro idioma fica
  fora. No modo Espanhol entram estações em espanhol de qualquer país
  (México, EUA, Espanha, Colômbia…), com busca por cidade (ex.: “Miami”)
- **🔥 Reggaeton** e **🤠 Peso Pluma & Corridos** em destaque na tela
  inicial, mais chips de gênero no modo Espanhol (regional mexicano, urbano,
  salsa, bachata). Não existe estação oficial do Peso Pluma na base: a
  categoria junta as rádios de **corridos/tumbado**, o gênero dele, onde ele
  toca. O filtro de idioma espanhol tira do topo as rádios de charts de
  outros países que também usam a tag reggaeton
- Categorias (notícias, música, esporte, sertanejo, rock, gospel…), ordenação
  por mais ouvidas ou A–Z e botão **Carregar mais**
- Seção de **rádios locais** do interior na tela inicial
- **Adicionar estação pelo link** público do stream (fica salva no aparelho)
- **Visualizador real** no Tocando agora: as barrinhas azuis acompanham o som
  de verdade quando a fonte permite (CORS); quando não permite, a reprodução
  continua normal com a animação decorativa, sem travar nem ficar muda
- **Gravar trecho** da rádio enquanto ouve, com cronômetro; a gravação fica na
  Biblioteca para ouvir, baixar, compartilhar ou apagar

### Podcast
- Busca de programas e lista de episódios reais
- Player com progresso, voltar/avançar 15s e velocidade (0,75x–2x)
- **Continuar ouvindo** de onde parou
- **Pular anúncio (+30s)** e **pular intro automaticamente** por programa
  (30/60/90s) — útil porque alguns programas inserem anúncio da própria fonte
  conforme o país de quem ouve
- **Baixar episódio** com progresso e aviso antes de arquivo muito grande;
  registro em Biblioteca · Baixados para baixar de novo

### Geral
- Abas **Início · Rádio · Podcasts · Biblioteca** (Favoritos | Baixados | Gravações)
- Favoritos, histórico e preferências salvos no aparelho (localStorage);
  gravações salvas no aparelho (IndexedDB)
- **Modo escuro** (cinza bem escuro `#141519`) com botão lua/sol: segue o tema
  do aparelho por padrão e lembra da sua escolha
- Player único com mini-player e tela “Tocando agora” com waveform decorativa
- **App instalável no celular (PWA)** e layout fixo de tela cheia no mobile,
  sem zoom de pinça (ver seção abaixo)
- Localização PT-BR: país sempre “Brasil”/“Estados Unidos”, tags e gêneros
  traduzidos, números no formato brasileiro

## Como rodar

Não precisa instalar nada além de um navegador. Como o app usa módulos
JavaScript, sirva a pasta com um servidor local simples:

```bash
# opção 1 — Node
npx serve .

# opção 2 — Python
python3 -m http.server 8000
```

Depois abra o endereço mostrado (ex.: `http://localhost:8000`) no navegador
do computador ou do celular na mesma rede.

> Abrir o `index.html` direto pelo arquivo (`file://`) pode bloquear os
> módulos JavaScript em alguns navegadores; prefira o servidor local acima.

## Instalar no celular (PWA)

O app publicado é um **PWA instalável**: funciona como aplicativo fixo no
celular, em tela cheia, sem barra do navegador e **sem zoom de pinça**
(layout travado na largura do aparelho, como um app nativo).

1. Abra o link público do app no **Chrome do Android**.
2. Toque no botão **“⬇ Instalar app”** na tela inicial do app — ou no menu
   **⋮** do Chrome → **“Instalar app”** / **“Adicionar à tela inicial”**.
3. Confirme: o ícone **Agregador** aparece na tela inicial e abre em tela
   cheia (modo standalone, retrato).

Depois de instalado, o botão de instalar some. O service worker guarda só a
“casca” do app (HTML/CSS/JS/ícones) para abrir rápido e funcionar a interface
sem internet; **streams de rádio, áudio de podcast e respostas das APIs nunca
são cacheados** — o conteúdo continua vindo direto da fonte.

## Fontes de dados (públicas, sem chave)

| Fonte | Uso |
|---|---|
| [Radio Browser API](https://www.radio-browser.info/) | Catálogo de estações, busca por cidade/estado/tag e links públicos dos streams |
| [iTunes Search API](https://performance-partners.apple.com/search-api) (Apple) | Busca de podcasts e episódios; cada programa expõe seu feed RSS público no campo `feedUrl` |

Nenhum dado é inventado: as listas vêm dessas APIs em tempo real, com estados
de carregamento, erro e vazio. O áudio é reproduzido direto da fonte.

### Limitações conhecidas da versão web
- **Gravar rádio** depende de a estação permitir a captura pelo navegador
  (CORS). Streams de provedores como o Zeno (ex.: Jovem Pan) permitem; quando
  a estação bloqueia, o app avisa em vez de gravar silêncio, e a reprodução
  continua normal.
- **Download de episódio** salva o arquivo no aparelho; a Biblioteca guarda o
  registro (nome, tamanho, data) para baixar de novo. Ouvir o episódio baixado
  offline *dentro* do app ainda não está implementado (ver roadmap).
- Podcast exclusivo de plataforma fechada (sem RSS público) não aparece —
  só entra quem publica feed aberto, que é a maioria.
- Tocar com a tela apagada/em segundo plano depende do navegador; no app
  Android isso fica garantido (ver roadmap).

## Estrutura do projeto

```
agregador-radio-podcast/
├── index.html          # estrutura das telas e do player
├── manifest.webmanifest # PWA: nome, ícones, tela cheia standalone
├── sw.js               # service worker (cache só da casca do app)
├── icons/              # ícones 192/512, maskable e Apple touch
├── css/
│   └── styles.css      # visual neo-brutalista, claro e dark
├── js/
│   ├── app.js          # telas, player, biblioteca, download e gravação
│   ├── api.js          # Radio Browser + iTunes Search (fontes públicas)
│   ├── storage.js      # localStorage + IndexedDB (gravações)
│   └── utils.js        # formatação e localização PT-BR
├── README.md
├── LICENSE
└── .gitignore
```

## Roadmap

- [ ] **App Android (APK)** instalável: reprodução em segundo plano com a tela
      apagada, controles na notificação e na tela de bloqueio
- [ ] **Gravação agendada** de programa de rádio (dia/horário/duração) e
      “salvar os últimos minutos” do que já passou
- [ ] **Offline de verdade**: episódios baixados tocando dentro do app sem
      internet, com gerenciamento de espaço
- [ ] Sincronização de favoritos entre aparelhos (conta opcional)
- [ ] Android Auto / Chromecast
- [ ] Publicação na Play Store

## Licença

[MIT](LICENSE) © luizhbr

O conteúdo (estações e episódios) pertence às respectivas fontes; este projeto
apenas agrega e reproduz os links públicos divulgados por elas.
