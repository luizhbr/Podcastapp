// Agregador de Rádio e Podcast — lógica principal (PT-BR)
import { $, $$, escapeHtml, formatNumber, formatTime, formatBytes, formatDate, countryName, translateTags, initials, safeFileName } from './utils.js';
import { load, save, recordingsDb } from './storage.js';
import { searchStations, searchGenreStations, countStations, searchPodcasts, podcastEpisodes } from './api.js';

// Dois elementos de áudio, um ativo por vez:
// - vizAudio: ligado ao AnalyserNode (visualizador real). Só toca fontes
//   com CORS (crossOrigin='anonymous'); sem CORS o navegador nem carrega.
// - plainAudio: reprodução comum, sem Web Audio. É o fallback garantido —
//   um elemento ligado ao Web Audio fica MUDO com fonte sem CORS, por isso
//   o fallback precisa ser outro elemento, nunca o mesmo.
const plainAudio = $('#audio');
const vizAudio = document.createElement('audio');
vizAudio.preload = 'none';
let audio = plainAudio;
let vizMode = false; // visualizador real ativo na reprodução atual
let playToken = 0; // invalida tentativas antigas ao trocar de estação rápido

// Estados com sigla: a grade de chips mostra "MG · Minas Gerais" etc.
const BR_STATES = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'],
  ['CE', 'Ceará'], ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'],
  ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
  ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'],
  ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'], ['RS', 'Rio Grande do Sul'],
  ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'],
  ['SE', 'Sergipe'], ['TO', 'Tocantins'],
];
const US_STATES = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
  ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'],
  ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
  ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'],
  ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'],
  ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'],
  ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'],
  ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'],
  ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'],
  ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];
const CATEGORIES = [
  { label: '📰 Notícias', tag: 'news' }, { label: '🎵 Música', tag: 'music' },
  { label: '⚽ Esporte', tag: 'sports' }, { label: '🤠 Sertanejo', tag: 'sertanejo' },
  { label: '🎸 Rock', tag: 'rock' }, { label: '🙏 Gospel', tag: 'gospel' },
  { label: '😂 Comédia', tag: 'comedy' }, { label: '🎷 Jazz', tag: 'jazz' },
];
// Gêneros do modo Espanhol. "Regional mexicano" usa a tag "regional"
// filtrada por espanhol (a tag literal retorna zero na base).
const ES_GENRES = [
  { label: '🔥 Reggaeton', genre: 'reggaeton' },
  { label: '🤠 Peso Pluma & Corridos', genre: 'corridos' },
  { label: '🎺 Regional mexicano', genre: 'regional' },
  { label: '🌆 Urbano', genre: 'urbano' },
  { label: '💃 Salsa', genre: 'salsa' },
  { label: '🌴 Bachata', genre: 'bachata' },
];
const MODE_LABELS = { BR: 'Brasil · Português', US: 'EUA · Inglês', ES: 'Espanhol' };

const state = {
  country: load('country', 'BR'),
  tab: 'inicio',
  library: 'favoritos',
  radio: { query: '', state: '', sort: 'clickcount', tag: '', genre: '', offset: 0, hasMore: false, loading: false },
  current: null, // { kind: 'radio'|'episode'|'recording', item, show }
  currentPodcast: null,
  episodes: [],
  speed: 1,
  recording: null,
};

const favorites = load('favorites', { stations: [], podcasts: [] });
const myStations = load('myStations', []);
const downloads = load('downloads', []);
const history = load('history', []);
const skipIntro = load('skipIntro', {});

const stationRegistry = new Map();
const podcastRegistry = new Map();
const episodeRegistry = new Map();

function toast(message, ms = 4200) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { el.hidden = true; }, ms);
}

function coverHtml(item, cls = 'cover') {
  if (item.cover) {
    return `<img class="${cls}" src="${escapeHtml(item.cover)}" alt="" loading="lazy"
      onerror="this.outerHTML='<span class=\\'${cls} cover-fallback\\'>${escapeHtml(initials(item.name))}</span>'">`;
  }
  return `<span class="${cls} cover-fallback">${escapeHtml(initials(item.name))}</span>`;
}

function isFavStation(id) { return favorites.stations.some((s) => s.id === id); }
function isFavPodcast(id) { return favorites.podcasts.some((p) => p.id === id); }

function stationCard(station) {
  stationRegistry.set(station.id, station);
  const place = [station.state, countryName(station.countryCode || state.country)].filter(Boolean).join(', ');
  const meta = [place, station.codec && station.bitrate ? `${station.codec} · ${station.bitrate} kbps` : station.codec]
    .filter(Boolean).join(' — ');
  const tags = translateTags(station.tags, state.country)
    .map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  return `<article class="card media-card">
    ${coverHtml(station)}
    <div class="media-main">
      <strong title="${escapeHtml(station.name)}">${escapeHtml(station.name)}</strong>
      <small>${escapeHtml(meta)}</small>
      ${tags ? `<div class="tags">${tags}</div>` : ''}
    </div>
    <div class="card-actions">
      <button type="button" class="mini-icon ${isFavStation(station.id) ? 'fav' : ''}"
        data-action="fav-station" data-id="${escapeHtml(station.id)}" aria-label="Favoritar estação">
        ${isFavStation(station.id) ? '♥' : '♡'}</button>
      <button type="button" class="play-btn" data-action="play-station"
        data-id="${escapeHtml(station.id)}" aria-label="Ouvir ${escapeHtml(station.name)}">▶</button>
    </div>
  </article>`;
}

function podcastCard(podcast) {
  podcastRegistry.set(podcast.id, podcast);
  const genres = translateTags((podcast.genres || []).join(','), state.country, 2)
    .map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  return `<article class="card media-card">
    ${coverHtml(podcast)}
    <div class="media-main">
      <strong title="${escapeHtml(podcast.name)}">${escapeHtml(podcast.name)}</strong>
      <small>${escapeHtml(podcast.author)}${podcast.episodeCount ? ` · ${formatNumber(podcast.episodeCount)} episódios` : ''}</small>
      ${genres ? `<div class="tags">${genres}</div>` : ''}
    </div>
    <div class="card-actions">
      <button type="button" class="mini-icon ${isFavPodcast(podcast.id) ? 'fav' : ''}"
        data-action="fav-podcast" data-id="${escapeHtml(podcast.id)}" aria-label="Favoritar podcast">
        ${isFavPodcast(podcast.id) ? '♥' : '♡'}</button>
      <button type="button" class="play-btn" data-action="open-podcast"
        data-id="${escapeHtml(podcast.id)}" aria-label="Abrir ${escapeHtml(podcast.name)}">›</button>
    </div>
  </article>`;
}

function skeletons(n = 6) {
  return Array.from({ length: n }, () => '<div class="card skeleton"></div>').join('');
}
function emptyBox(message) {
  return `<div class="card state-box" style="grid-column:1/-1">${escapeHtml(message)}</div>`;
}

// ---------------- Navegação ----------------
function setTab(tab) {
  state.tab = tab;
  $$('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  $$('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo({ top: 0 });
  if (tab === 'biblioteca') renderLibrary();
  if (tab === 'radio' && !state.radioLoaded) { state.radioLoaded = true; loadRadio(true); loadRadioCount(); }
  if (tab === 'podcasts' && !state.podcastsLoaded) { state.podcastsLoaded = true; loadPodcastsDefault(); }
}
$$('.bottom-nav button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.goto)));

// ---------------- Tema e país ----------------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeToggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  $('#themeToggle').setAttribute('aria-label', theme === 'dark' ? 'Modo claro' : 'Modo escuro');
  const themeColor = $('#themeColor');
  if (themeColor) themeColor.content = theme === 'dark' ? '#141519' : '#fff8ec';
}
applyTheme(document.documentElement.dataset.theme || 'light');
$('#themeToggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('arp:theme', next);
  applyTheme(next);
});

function applyCountry(country) {
  state.country = country;
  save('country', country);
  $$('.chip-country').forEach((b) => {
    const active = b.dataset.country === country;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  state.radio = { query: '', state: '', sort: 'clickcount', tag: '', genre: '', offset: 0, hasMore: false, loading: false };
  $('#radioSearchInput').value = '';
  $('#radioSearchInput').placeholder = country === 'ES'
    ? 'Busque por cidade ou rádio — ex.: Miami, Los Ángeles'
    : 'Busque por cidade ou rádio — ex.: Anápolis';
  $('#sortSelect').value = 'clickcount';
  renderStateChips();
  renderGenreChips();
  renderCategories();
}

// Grade de estados (BR: 27 com UF; EUA: 50 + DC). No modo Espanhol some.
function renderStateChips() {
  const box = $('#stateChips');
  const wrap = $('#stateChipsWrap');
  if (state.country === 'ES') { wrap.hidden = true; box.innerHTML = ''; return; }
  wrap.hidden = false;
  $('#stateChipsTitle').textContent = state.country === 'BR' ? 'Estados do Brasil' : 'Estados dos EUA';
  const states = state.country === 'BR' ? BR_STATES : US_STATES;
  box.innerHTML = `<button type="button" class="chip chip-state ${!state.radio.state ? 'active' : ''}" data-state="">Todos</button>`
    + states.map(([uf, name]) => `<button type="button" class="chip chip-state ${state.radio.state === name ? 'active' : ''}"
        data-state="${escapeHtml(name)}" aria-pressed="${state.radio.state === name}">${uf} · ${escapeHtml(name)}</button>`).join('');
  $$('#stateChips [data-state]').forEach((b) => b.addEventListener('click', () => {
    // Tocar no estado já selecionado limpa o filtro.
    state.radio.state = state.radio.state === b.dataset.state ? '' : b.dataset.state;
    state.radio.genre = ''; state.radio.tag = '';
    renderStateChips(); renderGenreChips();
    loadRadio(true);
  }));
}

// Chips de gênero — só no modo Espanhol.
function renderGenreChips() {
  const box = $('#genreChips');
  const wrap = $('#genreChipsWrap');
  if (state.country !== 'ES') { wrap.hidden = true; box.innerHTML = ''; return; }
  wrap.hidden = false;
  box.innerHTML = ES_GENRES.map((g) => `<button type="button" class="chip ${state.radio.genre === g.genre ? 'active' : ''}"
      data-genre="${g.genre}" aria-pressed="${state.radio.genre === g.genre}">${g.label}</button>`).join('');
  $$('#genreChips [data-genre]').forEach((b) => b.addEventListener('click', () => {
    state.radio.genre = state.radio.genre === b.dataset.genre ? '' : b.dataset.genre;
    state.radio.tag = ''; state.radio.query = ''; state.radio.state = '';
    $('#radioSearchInput').value = '';
    renderGenreChips(); renderStateChips();
    loadRadio(true);
  }));
}

async function switchMode(country) {
  if (country === state.country) return;
  applyCountry(country);
  const jobs = [loadHome()];
  if (state.radioLoaded) jobs.push(loadRadio(true), loadRadioCount());
  if (state.podcastsLoaded) jobs.push(loadPodcastsDefault());
  await Promise.allSettled(jobs);
  toast(MODE_LABELS[state.country]);
}
$$('.chip-country').forEach((b) => b.addEventListener('click', () => switchMode(b.dataset.country)));

// Atalhos do Início: estados BR/EUA, Reggaeton e Peso Pluma & Corridos.
$$('[data-explore]').forEach((b) => b.addEventListener('click', async () => {
  const target = b.dataset.explore;
  if (target === 'states-br' || target === 'states-us') {
    await switchMode(target === 'states-br' ? 'BR' : 'US');
    state.radioLoaded = true;
    setTab('radio');
    $('#stateChipsWrap').scrollIntoView({ block: 'start' });
    if (!state.radio.state && !state.radio.query) loadRadio(true);
    loadRadioCount();
    return;
  }
  // reggaeton | corridos
  await switchMode('ES');
  state.radio.genre = target;
  state.radio.tag = ''; state.radio.query = ''; state.radio.state = '';
  $('#radioSearchInput').value = '';
  renderGenreChips();
  state.radioLoaded = true;
  setTab('radio');
  loadRadio(true);
  loadRadioCount();
  if (target === 'corridos') {
    toast('Rádios de corridos/tumbado — o gênero do Peso Pluma. Não é uma estação oficial dele.', 6500);
  }
}));



// ---------------- Início ----------------
function renderCategories() {
  if (state.country === 'ES') {
    $('#categoryChips').innerHTML = ES_GENRES
      .map((g) => `<button type="button" class="chip" data-genre-cat="${g.genre}">${g.label}</button>`).join('');
    $$('#categoryChips [data-genre-cat]').forEach((b) => b.addEventListener('click', () => {
      state.radio.genre = b.dataset.genreCat;
      state.radio.tag = ''; state.radio.query = ''; state.radio.state = '';
      $('#radioSearchInput').value = '';
      renderGenreChips();
      state.radioLoaded = true;
      setTab('radio');
      loadRadio(true);
    }));
    return;
  }
  $('#categoryChips').innerHTML = CATEGORIES
    .map((c) => `<button type="button" class="chip" data-category="${c.tag}">${c.label}</button>`).join('');
  $$('#categoryChips [data-category]').forEach((b) => b.addEventListener('click', () => {
    state.radio.tag = b.dataset.category;
    state.radio.genre = '';
    state.radio.query = ''; state.radio.state = '';
    $('#radioSearchInput').value = '';
    renderStateChips();
    state.radioLoaded = true;
    setTab('radio');
    loadRadio(true);
  }));
}

function renderContinue() {
  const items = history.filter((h) => h.position > 5).slice(0, 4);
  $('#continueSection').hidden = items.length === 0;
  $('#continueList').innerHTML = items.map((h) => {
    episodeRegistry.set(h.episode.id, { ...h.episode, showName: h.showName, showCover: h.showCover });
    return `<article class="card media-card">
      ${coverHtml({ name: h.showName, cover: h.showCover || h.episode.cover })}
      <div class="media-main">
        <strong>${escapeHtml(h.episode.name)}</strong>
        <small>${escapeHtml(h.showName)} · parou em ${formatTime(h.position)}</small>
      </div>
      <button type="button" class="play-btn" data-action="play-episode" data-id="${escapeHtml(h.episode.id)}"
        aria-label="Continuar episódio">▶</button>
    </article>`;
  }).join('');
}

async function loadHome() {
  $('#homeStations').innerHTML = skeletons(4);
  $('#homeLocalStations').innerHTML = skeletons(4);
  $('#homePodcasts').innerHTML = skeletons(4);
  renderContinue();
  const isEs = state.country === 'ES';
  $('#homeLocalTitle').textContent = isEs ? '🤠 Peso Pluma & Corridos' : 'Rádios locais';
  $('#homeLocalSub').textContent = isEs
    ? 'Rádios de corridos e tumbado, o gênero do Peso Pluma (não é estação oficial dele).'
    : 'Estações do interior, fora das capitais.';
  const localState = state.country === 'BR' ? 'Minas Gerais' : 'Ohio';
  const podcastTerm = isEs ? 'podcast' : state.country === 'BR' ? 'jornalismo' : 'news';
  const podcastCountry = isEs ? 'MX' : state.country;
  const [top, local, podcasts] = await Promise.allSettled([
    isEs
      ? searchStations({ country: '', language: 'spanish', limit: 6 })
      : searchStations({ country: state.country, limit: 6 }),
    isEs
      ? searchGenreStations('corridos', { limit: 6 })
      : searchStations({ country: state.country, state: localState, limit: 6, offset: 24 }),
    searchPodcasts(podcastTerm, podcastCountry, 6),
  ]);
  $('#homeStations').innerHTML = top.status === 'fulfilled' && top.value.stations.length
    ? top.value.stations.map(stationCard).join('')
    : emptyBox('Não consegui carregar as estações agora. Confira a conexão e tente de novo.');
  $('#homeLocalStations').innerHTML = local.status === 'fulfilled' && local.value.stations.length
    ? local.value.stations.map(stationCard).join('')
    : emptyBox('Nenhuma rádio local encontrada agora.');
  $('#homePodcasts').innerHTML = podcasts.status === 'fulfilled' && podcasts.value.length
    ? podcasts.value.map(podcastCard).join('')
    : emptyBox('Não consegui carregar os podcasts agora.');
}

// ---------------- Rádio ----------------
async function loadRadio(reset = false) {
  if (state.radio.loading) return;
  state.radio.loading = true;
  const list = $('#radioList');
  if (reset) { state.radio.offset = 0; list.innerHTML = skeletons(); }
  try {
    const isEs = state.country === 'ES';
    const result = state.radio.genre
      ? await searchGenreStations(state.radio.genre, { limit: 40, offset: state.radio.offset })
      : await searchStations({
        country: isEs ? '' : state.country,
        language: isEs ? 'spanish' : '',
        name: state.radio.query,
        state: state.radio.state,
        tag: state.radio.tag,
        order: state.radio.sort,
        offset: state.radio.offset,
        limit: 40,
      });
    const { stations, hasMore, nextOffset } = result;
    state.radio.hasMore = hasMore;
    state.radio.offset = nextOffset;
    const html = stations.map(stationCard).join('');
    if (reset) {
      list.innerHTML = html || emptyBox(state.radio.query
        ? `Nenhuma estação encontrada para “${state.radio.query}” no filtro ${MODE_LABELS[state.country]}. Tente outra cidade ou limpe os filtros.`
        : 'Nenhuma estação encontrada com esses filtros.');
    } else if (html) {
      list.insertAdjacentHTML('beforeend', html);
    }
    $('#loadMoreStations').hidden = !hasMore;
  } catch {
    if (reset) list.innerHTML = emptyBox('Erro ao buscar estações. Confira a conexão e tente de novo.');
    toast('Erro ao buscar estações.');
  } finally {
    state.radio.loading = false;
  }
}

async function loadRadioCount() {
  try {
    const total = await countStations(state.country);
    $('#radioCount').textContent = state.country === 'ES'
      ? `${formatNumber(total)} estações em espanhol no catálogo (México, EUA, Espanha…). Busque por cidade ou escolha um gênero!`
      : `${formatNumber(total)} estações no catálogo (${countryName(state.country)}). Busque pela sua cidade ou escolha um estado!`;
  } catch { $('#radioCount').textContent = ''; }
}

$('#radioSearchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.radio.query = $('#radioSearchInput').value.trim();
  state.radio.tag = ''; state.radio.genre = '';
  renderGenreChips();
  loadRadio(true);
});
$('#sortSelect').addEventListener('change', (e) => { state.radio.sort = e.target.value; loadRadio(true); });
$('#clearRadioFilters').addEventListener('click', () => {
  state.radio.query = ''; state.radio.state = ''; state.radio.tag = ''; state.radio.genre = '';
  $('#radioSearchInput').value = '';
  renderStateChips(); renderGenreChips();
  loadRadio(true);
});
$('#loadMoreStations').addEventListener('click', () => loadRadio(false));

$('#addStationForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#addStationName').value.trim();
  const url = $('#addStationUrl').value.trim();
  const city = $('#addStationCity').value.trim();
  if (!/^https?:\/\//i.test(url)) { toast('Informe um link válido, começando com http:// ou https://'); return; }
  myStations.unshift({
    id: `minha-${Date.now()}`, kind: 'radio', name, streamUrl: url, cover: '',
    state: city, countryCode: state.country === 'ES' ? '' : state.country, tags: 'local', codec: '', bitrate: 0,
  });
  save('myStations', myStations);
  e.target.reset();
  toast('Estação salva na Biblioteca.');
  setTab('biblioteca');
});

// ---------------- Podcasts ----------------
async function loadPodcastsDefault() {
  $('#podcastDetail').hidden = true;
  $('#podcastList').hidden = false;
  $('#podcastList').innerHTML = skeletons();
  try {
    const term = state.country === 'BR' ? 'podcast brasil' : 'podcast';
    const podcasts = await searchPodcasts(term, state.country === 'ES' ? 'MX' : state.country, 24);
    $('#podcastList').innerHTML = podcasts.length
      ? podcasts.map(podcastCard).join('')
      : emptyBox('Nenhum podcast encontrado.');
  } catch {
    $('#podcastList').innerHTML = emptyBox('Erro ao buscar podcasts. Confira a conexão e tente de novo.');
  }
}

$('#podcastSearchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const term = $('#podcastSearchInput').value.trim();
  if (!term) return;
  $('#podcastDetail').hidden = true;
  $('#podcastList').hidden = false;
  $('#podcastList').innerHTML = skeletons();
  try {
    const podcasts = await searchPodcasts(term, state.country === 'ES' ? 'MX' : state.country, 24);
    $('#podcastList').innerHTML = podcasts.length
      ? podcasts.map(podcastCard).join('')
      : emptyBox(`Nenhum podcast encontrado para “${term}”.`);
  } catch {
    $('#podcastList').innerHTML = emptyBox('Erro ao buscar podcasts.');
  }
});

async function openPodcast(podcast) {
  state.currentPodcast = podcast;
  const detail = $('#podcastDetail');
  $('#podcastList').hidden = true;
  detail.hidden = false;
  detail.innerHTML = `<div class="card state-box">Carregando episódios…</div>`;
  detail.scrollIntoView({ behavior: 'smooth' });
  try {
    const episodes = await podcastEpisodes(podcast.id, 50);
    state.episodes = episodes;
    const skip = skipIntro[podcast.id] || 0;
    detail.innerHTML = `
      <button type="button" class="btn btn-ghost" data-action="back-podcasts">← Voltar</button>
      <div class="card detail-head">
        ${coverHtml(podcast)}
        <div class="media-main">
          <h2>${escapeHtml(podcast.name)}</h2>
          <small>${escapeHtml(podcast.author)} · ${formatNumber(episodes.length)} episódios recentes</small>
          <div class="tags">
            ${translateTags((podcast.genres || []).join(','), state.country, 3).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
          </div>
        </div>
        <button type="button" class="mini-icon ${isFavPodcast(podcast.id) ? 'fav' : ''}"
          data-action="fav-podcast" data-id="${escapeHtml(podcast.id)}" aria-label="Favoritar podcast">
          ${isFavPodcast(podcast.id) ? '♥' : '♡'}</button>
      </div>
      <div class="card" style="padding:16px;margin-top:16px">
        <strong>Pular intro automaticamente</strong>
        <p class="hint">Alguns programas inserem anúncio da própria fonte no início, conforme o país de quem ouve.
        Defina quantos segundos pular neste programa:</p>
        <div class="chips" style="margin-bottom:0">
          ${[0, 30, 60, 90].map((s) => `<button type="button" class="chip ${skip === s ? 'active' : ''}"
            data-action="skip-intro" data-seconds="${s}">${s === 0 ? 'Desligado' : `${s}s`}</button>`).join('')}
        </div>
      </div>
      <h3 class="section-title">Episódios</h3>
      <div class="list">
        ${episodes.length ? episodes.map((ep) => episodeRow(ep, podcast)).join('')
          : emptyBox('Nenhum episódio público encontrado para este programa.')}
      </div>`;
  } catch {
    detail.innerHTML = `<button type="button" class="btn btn-ghost" data-action="back-podcasts">← Voltar</button>
      <div class="card state-box" style="margin-top:14px">Erro ao carregar os episódios. Tente de novo.</div>`;
  }
}

function episodeRow(ep, podcast) {
  episodeRegistry.set(ep.id, { ...ep, showName: podcast.name, showCover: podcast.cover, showId: podcast.id });
  const downloaded = downloads.some((d) => d.episodeId === ep.id);
  return `<article class="card episode">
    ${coverHtml({ name: podcast.name, cover: ep.cover || podcast.cover })}
    <div class="media-main">
      <strong title="${escapeHtml(ep.name)}">${escapeHtml(ep.name)}</strong>
      <small>${escapeHtml(formatDate(ep.releaseDate))}${ep.durationMs ? ` · ${formatTime(ep.durationMs / 1000)}` : ''}${downloaded ? ' · Baixado' : ''}</small>
      ${ep.description ? `<p>${escapeHtml(ep.description.replace(/<[^>]+>/g, ''))}</p>` : ''}
    </div>
    <div class="card-actions">
      <button type="button" class="mini-icon" data-action="download-episode" data-id="${escapeHtml(ep.id)}"
        aria-label="Baixar episódio">⬇</button>
      <button type="button" class="play-btn" data-action="play-episode" data-id="${escapeHtml(ep.id)}"
        aria-label="Ouvir episódio">▶</button>
    </div>
  </article>`;
}

// ---------------- Player ----------------
const WAVE_BARS = 36;
function buildWaveform() {
  $('#waveform').innerHTML = Array.from({ length: WAVE_BARS }, (_, i) =>
    `<i style="animation-delay:${(i % 9) * 0.09}s"></i>`).join('');
}
buildWaveform();
const waveBars = [...$('#waveform').children];
const waveLevels = new Float32Array(WAVE_BARS);

// ---------------- Visualizador real (Web Audio) ----------------
let vizCtx = null;
let vizAnalyser = null;
let vizData = null;
let vizRaf = 0;

function ensureVizGraph() {
  // Criado/retomado no gesto do usuário (clique em play), uma única vez.
  try {
    if (!vizCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      vizCtx = new Ctx();
      const source = vizCtx.createMediaElementSource(vizAudio);
      vizAnalyser = vizCtx.createAnalyser();
      vizAnalyser.fftSize = 512;
      vizAnalyser.smoothingTimeConstant = 0.72;
      vizData = new Uint8Array(vizAnalyser.frequencyBinCount);
      source.connect(vizAnalyser);
      vizAnalyser.connect(vizCtx.destination);
    }
    if (vizCtx.state === 'suspended') vizCtx.resume().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

function drawWaveform() {
  vizRaf = 0;
  if (!vizMode || !vizAnalyser || audio.paused || audio.ended || $('#nowPlaying').hidden) return;
  vizAnalyser.getByteFrequencyData(vizData);
  // 36 faixas em escala logarítmica (graves têm mais resolução visual),
  // ignorando o bin 0 (DC) e o topo agudo quase sempre vazio.
  const minBin = 2;
  const maxBin = Math.min(vizData.length - 1, 190);
  for (let i = 0; i < WAVE_BARS; i++) {
    const start = Math.floor(minBin * Math.pow(maxBin / minBin, i / WAVE_BARS));
    const end = Math.max(start + 1, Math.floor(minBin * Math.pow(maxBin / minBin, (i + 1) / WAVE_BARS)));
    let sum = 0;
    for (let b = start; b < end; b++) sum += vizData[b];
    const level = Math.pow((sum / (end - start)) / 255, 0.75);
    // Sobe rápido, desce suave: acompanha a batida sem tremer.
    waveLevels[i] = level > waveLevels[i] ? level : waveLevels[i] * 0.82 + level * 0.18;
    const scale = 0.1 + waveLevels[i] * 0.9; // mínimo visível, teto no layout
    waveBars[i].style.transform = `scaleY(${scale.toFixed(3)})`;
  }
  vizRaf = requestAnimationFrame(drawWaveform);
}

function syncVisualizer() {
  const wave = $('#waveform');
  const playing = !audio.paused && !audio.ended;
  wave.classList.toggle('real', vizMode);
  wave.classList.toggle('playing', playing && !vizMode);
  if (!vizMode) {
    waveLevels.fill(0);
    waveBars.forEach((bar) => { bar.style.transform = ''; });
  }
  const shouldRun = vizMode && playing && !$('#nowPlaying').hidden && !document.hidden;
  if (shouldRun && !vizRaf) vizRaf = requestAnimationFrame(drawWaveform);
  if (!shouldRun && vizRaf) { cancelAnimationFrame(vizRaf); vizRaf = 0; }
}
document.addEventListener('visibilitychange', syncVisualizer);

function updatePlayerUi() {
  const playing = !audio.paused && !audio.ended;
  $('#miniPlay').textContent = playing ? '⏸' : '▶';
  $('#npPlay').textContent = playing ? '⏸' : '▶';
  syncVisualizer();
}

function showCurrent({ title, subtitle, cover, kind }) {
  $('#miniPlayer').hidden = false;
  $('#miniTitle').textContent = title;
  $('#miniSubtitle').textContent = subtitle;
  $('#miniCover').src = cover || '';
  $('#npTitle').textContent = title;
  $('#npSubtitle').textContent = subtitle;
  $('#npCover').src = cover || '';
  $('#npKind').textContent = kind === 'radio' ? 'Rádio ao vivo' : kind === 'episode' ? 'Podcast' : 'Gravação';
  $('#npLive').hidden = kind !== 'radio';
  const isEpisode = kind === 'episode' || kind === 'recording';
  $('#npProgressWrap').hidden = !isEpisode;
  $('#npBack15').hidden = !isEpisode;
  $('#npForward15').hidden = !isEpisode;
  $('#npSkipAd').hidden = kind !== 'episode';
  $('#npSpeed').hidden = !isEpisode;
  $('#npDownload').hidden = kind !== 'episode';
  $('#npRecord').hidden = kind !== 'radio';
  $('#miniRecord').hidden = kind !== 'radio';
  updateFavoriteButton();
}

function updateFavoriteButton() {
  const cur = state.current;
  let fav = false;
  if (cur?.kind === 'radio') fav = isFavStation(cur.item.id);
  if (cur?.kind === 'episode' && cur.show) fav = isFavPodcast(cur.show.id);
  $('#npFavorite').textContent = fav ? '♥' : '♡';
}

function tryPlay(el, src, { timeoutMs = 6000, cors = false, startAt = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('error', onError);
      el.removeEventListener('loadedmetadata', onMeta);
      fn(value);
    };
    const onPlaying = () => finish(resolve);
    const onError = () => finish(reject, new Error('erro na fonte'));
    const onMeta = () => {
      if (startAt > 0 && Number.isFinite(el.duration) && startAt < el.duration - 5) {
        try { el.currentTime = startAt; } catch { /* segue do início */ }
      }
    };
    const timer = setTimeout(() => finish(reject, new Error('tempo esgotado')), timeoutMs);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('error', onError);
    el.addEventListener('loadedmetadata', onMeta);
    if (cors) el.crossOrigin = 'anonymous';
    else el.removeAttribute('crossorigin');
    el.src = src;
    el.playbackRate = state.speed;
    el.volume = Number($('#volume').value) / 100;
    el.play().catch((err) => finish(reject, err));
  });
}

function stopElement(el) {
  el.pause();
  el.removeAttribute('src');
  el.removeAttribute('crossorigin');
  try { el.load(); } catch { /* elemento já vazio */ }
}

async function startAudio(src, { startAt = 0, failureMessage = '' } = {}) {
  // Página https + stream http = navegador bloqueia. Tenta a versão
  // https do mesmo endereço antes de desistir.
  const candidates = [];
  if (/^http:\/\//i.test(src)) candidates.push(src.replace(/^http:\/\//i, 'https://'));
  candidates.push(src);
  const token = ++playToken;
  // No máximo 2 tentativas por endereço (com visualizador, depois comum)
  // e no máximo 2 endereços: sem loop, sem recarregar infinitamente.
  for (const candidate of candidates) {
    const canVisualize = /^https:\/\//i.test(candidate) || candidate.startsWith('blob:');
    const attempts = canVisualize && ensureVizGraph()
      ? [{ el: vizAudio, cors: true, viz: true }, { el: plainAudio, cors: false, viz: false }]
      : [{ el: plainAudio, cors: false, viz: false }];
    for (const attempt of attempts) {
      if (token !== playToken) return false; // outra reprodução assumiu
      stopElement(attempt.el === vizAudio ? plainAudio : vizAudio);
      try {
        await tryPlay(attempt.el, candidate, {
          cors: attempt.cors,
          startAt,
          timeoutMs: attempt.viz ? 7000 : 9000,
        });
        if (token !== playToken) return false;
        if (attempt.viz && vizCtx && vizCtx.state !== 'running') {
          // Contexto suspenso = elemento tocando mudo. Espera um pouco
          // e, se não acordar, cai para a reprodução comum.
          await Promise.race([
            vizCtx.resume().catch(() => {}),
            new Promise((r) => setTimeout(r, 800)),
          ]);
          if (token !== playToken) return false;
          if (vizCtx.state !== 'running') { stopElement(attempt.el); continue; }
        }
        audio = attempt.el;
        vizMode = attempt.viz;
        updatePlayerUi();
        return true;
      } catch {
        if (token !== playToken) return false;
        stopElement(attempt.el);
        // Sem CORS o visualizador não carrega: cai para a reprodução
        // comum em silêncio, sem assustar com erro.
      }
    }
  }
  if (token !== playToken) return false;
  audio = plainAudio;
  vizMode = false;
  toast(failureMessage || (/^http:\/\//i.test(src)
    ? 'Esta estação só transmite por link antigo (http) e o navegador bloqueia. Tente outra estação da lista.'
    : 'Não consegui tocar agora. A fonte pode estar fora do ar — tente outra estação ou episódio.'), 7000);
  updatePlayerUi();
  return false;
}

function playStation(station) {
  stopRecording(false);
  state.current = { kind: 'radio', item: station, show: null };
  const place = [station.state, countryName(station.countryCode || state.country)].filter(Boolean).join(', ');
  const meta = [place, station.codec && station.bitrate ? `${station.codec} · ${station.bitrate} kbps` : station.codec]
    .filter(Boolean).join(' — ');
  showCurrent({ title: station.name, subtitle: meta, cover: station.cover, kind: 'radio' });
  startAudio(station.streamUrl);
}

function playEpisode(episode) {
  stopRecording(false);
  const show = state.currentPodcast && String(state.currentPodcast.id) === String(episode.showId)
    ? state.currentPodcast
    : podcastRegistry.get(String(episode.showId)) || { id: episode.showId, name: episode.showName || 'Podcast', cover: episode.showCover || '' };
  state.current = { kind: 'episode', item: episode, show };
  showCurrent({
    title: episode.name,
    subtitle: show.name || episode.showName || '',
    cover: episode.cover || show.cover,
    kind: 'episode',
  });
  const saved = history.find((h) => h.episode.id === episode.id);
  const skip = skipIntro[show.id] || 0;
  const startAt = saved && saved.position > 5 ? saved.position : skip;
  startAudio(episode.audioUrl, {
    startAt,
    failureMessage: 'Não consegui tocar o episódio agora.',
  }).then((ok) => {
    if (ok && !saved && skip && startAt > 0) toast(`Pulando os primeiros ${skip}s (intro/anúncio).`);
  });
  updatePlayerUi();
}

function playRecording(rec) {
  stopRecording(false);
  state.current = { kind: 'recording', item: rec, show: null };
  showCurrent({
    title: rec.name,
    subtitle: `Gravação · ${formatTime(rec.duration)} · ${formatBytes(rec.blob.size)}`,
    cover: rec.cover || '',
    kind: 'recording',
  });
  startAudio(URL.createObjectURL(rec.blob));
}

function togglePlay() {
  if (!state.current) return;
  if (!audio.paused) { audio.pause(); setTimeout(updatePlayerUi, 60); return; }
  // Rádio ao vivo: recarrega o stream do zero (retomar um stream
  // pausado costuma falhar). Episódio/gravação: só retoma.
  if (state.current.kind === 'radio') startAudio(state.current.item.streamUrl);
  else {
    if (vizMode) ensureVizGraph();
    audio.play().catch(() => toast('Não consegui retomar a reprodução.'));
  }
  setTimeout(updatePlayerUi, 60);
}
$('#miniPlay').addEventListener('click', togglePlay);
$('#npPlay').addEventListener('click', togglePlay);
$('#miniOpen').addEventListener('click', () => { $('#nowPlaying').hidden = false; syncVisualizer(); });
$('#npClose').addEventListener('click', () => { $('#nowPlaying').hidden = true; syncVisualizer(); });
$('#npBack15').addEventListener('click', () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
$('#npForward15').addEventListener('click', () => { audio.currentTime += 15; });
$('#npSkipAd').addEventListener('click', () => { audio.currentTime += 30; toast('Pulou 30 segundos.'); });
$('#npSpeed').addEventListener('click', () => {
  const speeds = [1, 1.25, 1.5, 2, 0.75];
  state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length];
  plainAudio.playbackRate = state.speed;
  vizAudio.playbackRate = state.speed;
  $('#npSpeed').textContent = `Velocidade ${String(state.speed).replace('.', ',')}x`;
});
$('#volume').addEventListener('input', (e) => { plainAudio.volume = e.target.value / 100; vizAudio.volume = e.target.value / 100; });
$('#npProgress').addEventListener('input', (e) => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = (e.target.value / 1000) * audio.duration;
  }
});
$('#npFavorite').addEventListener('click', () => {
  const cur = state.current;
  if (!cur) return;
  if (cur.kind === 'radio') toggleFavStation(cur.item);
  if (cur.kind === 'episode' && cur.show) toggleFavPodcast(cur.show);
  updateFavoriteButton();
});
$('#npDownload').addEventListener('click', () => {
  if (state.current?.kind === 'episode') downloadEpisode(state.current.item);
});

function onAudioEvent(handler) {
  return (event) => { if (event.currentTarget === audio) handler(); };
}
for (const el of [plainAudio, vizAudio]) {
  el.addEventListener('play', onAudioEvent(updatePlayerUi));
  el.addEventListener('pause', onAudioEvent(updatePlayerUi));
  el.addEventListener('ended', onAudioEvent(updatePlayerUi));
  el.addEventListener('error', onAudioEvent(updatePlayerUi));
  el.addEventListener('timeupdate', onAudioEvent(onTimeUpdate));
}
let lastHistorySave = 0;
function onTimeUpdate() {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    $('#npProgress').value = String(Math.round((audio.currentTime / audio.duration) * 1000));
    $('#npCurrent').textContent = formatTime(audio.currentTime);
    $('#npDuration').textContent = formatTime(audio.duration);
  }
  const cur = state.current;
  if (cur?.kind === 'episode' && Date.now() - lastHistorySave > 5000) {
    lastHistorySave = Date.now();
    const entry = {
      episode: { id: cur.item.id, name: cur.item.name, audioUrl: cur.item.audioUrl, cover: cur.item.cover, showId: cur.show.id },
      showName: cur.show.name, showCover: cur.show.cover,
      position: audio.currentTime, updatedAt: Date.now(),
    };
    const idx = history.findIndex((h) => h.episode.id === cur.item.id);
    if (idx >= 0) history.splice(idx, 1);
    history.unshift(entry);
    save('history', history.slice(0, 30));
    renderContinue();
  }
}

// ---------------- Favoritos ----------------
function toggleFavStation(station) {
  const idx = favorites.stations.findIndex((s) => s.id === station.id);
  if (idx >= 0) { favorites.stations.splice(idx, 1); toast('Removida dos favoritos.'); }
  else { favorites.stations.unshift(station); toast('Estação favoritada.'); }
  save('favorites', favorites);
  refreshLists();
}
function toggleFavPodcast(podcast) {
  const idx = favorites.podcasts.findIndex((p) => p.id === podcast.id);
  if (idx >= 0) { favorites.podcasts.splice(idx, 1); toast('Removido dos favoritos.'); }
  else { favorites.podcasts.unshift(podcast); toast('Podcast favoritado.'); }
  save('favorites', favorites);
  refreshLists();
}
function refreshLists() {
  loadHome();
  if (state.tab === 'biblioteca') renderLibrary();
}

// ---------------- Baixar episódio ----------------
async function downloadEpisode(episode) {
  const showName = episode.showName || state.currentPodcast?.name || 'Podcast';
  try {
    toast('Preparando download…');
    let size = 0;
    try {
      const head = await fetch(episode.audioUrl, { method: 'HEAD' });
      size = Number(head.headers.get('content-length') || 0);
    } catch { /* segue sem tamanho */ }
    if (size > 50 * 1024 * 1024) {
      const ok = confirm(`Este episódio tem ${formatBytes(size)}. Baixar mesmo assim?`);
      if (!ok) return;
    }
    const res = await fetch(episode.audioUrl);
    if (!res.ok || !res.body) throw new Error('download');
    const total = Number(res.headers.get('content-length') || size || 0);
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (total) toast(`Baixando… ${Math.round((received / total) * 100)}%`, 1500);
    }
    const blob = new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mpeg' });
    triggerDownload(URL.createObjectURL(blob), safeFileName(`${showName} - ${episode.name}`, 'mp3'));
    if (!downloads.some((d) => d.episodeId === episode.id)) {
      downloads.unshift({
        episodeId: episode.id, name: episode.name, showName, cover: episode.cover || '',
        audioUrl: episode.audioUrl, size: blob.size, downloadedAt: Date.now(),
      });
      save('downloads', downloads);
    }
    toast('Episódio baixado. Veja em Biblioteca · Baixados.');
    if (state.tab === 'biblioteca') renderLibrary();
  } catch {
    toast('A fonte bloqueou o download direto. Abrindo o link do episódio…');
    window.open(episode.audioUrl, '_blank', 'noopener');
  }
}

function triggerDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------------- Gravar trecho de rádio ----------------
// Busca o stream em paralelo (sem tocar no elemento principal, para nunca
// quebrar a reprodução de estação sem CORS). Só funciona quando a estação
// permite CORS — ex.: streams Zeno, como a Jovem Pan.
async function startRecording() {
  const cur = state.current;
  if (cur?.kind !== 'radio' || state.recording) return;
  const url = cur.item.streamUrl;
  if (/\.m3u8(\?|$)/i.test(url)) {
    toast('Esta estação usa um formato que não permite gravar pelo navegador.');
    return;
  }
  const controller = new AbortController();
  const rec = {
    controller, chunks: [], startedAt: Date.now(),
    station: cur.item, timer: null, type: 'audio/mpeg',
  };
  state.recording = rec;
  updateRecordUi();
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok || !res.body) throw new Error('stream');
    rec.type = res.headers.get('content-type') || 'audio/mpeg';
    const reader = res.body.getReader();
    rec.timer = setInterval(updateRecordUi, 500);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rec.chunks.push(value);
      if (Date.now() - rec.startedAt > 2 * 60 * 60 * 1000) {
        toast('Limite de 2 horas de gravação atingido.');
        stopRecording(true);
        break;
      }
    }
    if (state.recording === rec) await finishRecording(rec);
  } catch (err) {
    if (state.recording === rec) {
      state.recording = null;
      clearInterval(rec.timer);
      updateRecordUi();
      if (err.name !== 'AbortError' || rec.chunks.length === 0) {
        toast('Esta estação não permite gravar pelo navegador. A rádio continua tocando normalmente.');
      }
    }
  }
}

async function finishRecording(rec) {
  clearInterval(rec.timer);
  state.recording = null;
  updateRecordUi();
  if (!rec.chunks.length) return;
  const blob = new Blob(rec.chunks, { type: rec.type });
  const duration = (Date.now() - rec.startedAt) / 1000;
  const when = new Date(rec.startedAt);
  const record = {
    id: `grav-${rec.startedAt}`,
    name: `${rec.station.name} — ${when.toLocaleDateString('pt-BR')} ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
    stationName: rec.station.name,
    cover: rec.station.cover || '',
    blob, duration, createdAt: rec.startedAt,
  };
  try {
    await recordingsDb.add(record);
    toast(`Gravação salva (${formatTime(duration)}). Veja em Biblioteca · Gravações.`);
  } catch {
    triggerDownload(URL.createObjectURL(blob), safeFileName(record.name, 'mp3'));
    toast('Não consegui salvar no app; baixei o arquivo da gravação.');
  }
  if (state.tab === 'biblioteca') renderLibrary();
}

function stopRecording(saveIt = true) {
  const rec = state.recording;
  if (!rec) return;
  if (!saveIt) { state.recording = null; clearInterval(rec.timer); }
  rec.controller.abort();
  if (saveIt) finishRecording(rec);
  updateRecordUi();
}

function updateRecordUi() {
  const rec = state.recording;
  const btn = $('#npRecord');
  const mini = $('#miniRecord');
  if (rec) {
    const elapsed = formatTime((Date.now() - rec.startedAt) / 1000);
    btn.textContent = `⏹ Parar e salvar (${elapsed})`;
    btn.classList.add('recording');
    mini.textContent = '⏹';
    $('#recordStatus').textContent = `Gravando ${rec.station.name}… ${elapsed}`;
  } else {
    btn.textContent = '⏺ Gravar trecho';
    btn.classList.remove('recording');
    mini.textContent = '⏺';
    $('#recordStatus').textContent = '';
  }
}
$('#npRecord').addEventListener('click', () => (state.recording ? stopRecording(true) : startRecording()));
$('#miniRecord').addEventListener('click', () => (state.recording ? stopRecording(true) : startRecording()));

// ---------------- Biblioteca ----------------
$$('[data-library]').forEach((b) => b.addEventListener('click', () => {
  state.library = b.dataset.library;
  renderLibrary();
}));

async function renderLibrary() {
  $$('[data-library]').forEach((b) => b.classList.toggle('active', b.dataset.library === state.library));
  const box = $('#libraryContent');
  if (state.library === 'favoritos') {
    const mine = myStations.map((s) => {
      stationRegistry.set(s.id, s);
      return `<article class="card media-card">
        ${coverHtml(s)}
        <div class="media-main"><strong>${escapeHtml(s.name)}</strong>
        <small>${escapeHtml(s.state || 'Minha estação')}</small></div>
        <div class="card-actions">
          <button type="button" class="mini-icon" data-action="remove-my-station" data-id="${escapeHtml(s.id)}" aria-label="Remover estação">🗑</button>
          <button type="button" class="play-btn" data-action="play-station" data-id="${escapeHtml(s.id)}" aria-label="Ouvir">▶</button>
        </div></article>`;
    }).join('');
    box.innerHTML = `
      ${myStations.length ? `<h2 class="section-title">Minhas estações</h2><div class="list">${mine}</div>` : ''}
      <h2 class="section-title">Rádios favoritas</h2>
      <div class="grid">${favorites.stations.length ? favorites.stations.map(stationCard).join('')
        : emptyBox('Nenhuma rádio favoritada ainda. Toque no coração de uma estação.')}</div>
      <h2 class="section-title">Podcasts favoritos</h2>
      <div class="grid">${favorites.podcasts.length ? favorites.podcasts.map(podcastCard).join('')
        : emptyBox('Nenhum podcast favoritado ainda.')}</div>`;
    return;
  }
  if (state.library === 'baixados') {
    box.innerHTML = `<div class="list">${downloads.length ? downloads.map((d) => `
      <article class="card media-card">
        ${coverHtml({ name: d.showName, cover: d.cover })}
        <div class="media-main">
          <strong>${escapeHtml(d.name)}</strong>
          <small>${escapeHtml(d.showName)} · ${formatBytes(d.size)} · ${formatDate(new Date(d.downloadedAt).toISOString())}</small>
        </div>
        <div class="card-actions">
          <button type="button" class="mini-icon" data-action="redownload" data-id="${escapeHtml(d.episodeId)}" aria-label="Baixar de novo">⬇</button>
          <button type="button" class="mini-icon" data-action="remove-download" data-id="${escapeHtml(d.episodeId)}" aria-label="Remover da lista">🗑</button>
        </div>
      </article>`).join('')
      : emptyBox('Nenhum episódio baixado ainda. Use o botão ⬇ num episódio.')}</div>
      <p class="hint">Os arquivos baixados ficam na pasta de downloads do seu aparelho; aqui fica o registro para baixar de novo.</p>`;
    return;
  }
  // Gravações
  box.innerHTML = '<div class="card state-box">Carregando gravações…</div>';
  let recs = [];
  try { recs = await recordingsDb.all(); } catch { /* IndexedDB indisponível */ }
  box.innerHTML = `<div class="list">${recs.length ? recs.map((r) => `
    <article class="card media-card">
      ${coverHtml({ name: r.stationName, cover: r.cover })}
      <div class="media-main">
        <strong>${escapeHtml(r.name)}</strong>
        <small>${formatTime(r.duration)} · ${formatBytes(r.blob.size)}</small>
      </div>
      <div class="card-actions">
        <button type="button" class="mini-icon" data-action="share-recording" data-id="${escapeHtml(r.id)}" aria-label="Compartilhar gravação">↗</button>
        <button type="button" class="mini-icon" data-action="download-recording" data-id="${escapeHtml(r.id)}" aria-label="Baixar gravação">⬇</button>
        <button type="button" class="mini-icon" data-action="delete-recording" data-id="${escapeHtml(r.id)}" aria-label="Apagar gravação">🗑</button>
        <button type="button" class="play-btn" data-action="play-recording" data-id="${escapeHtml(r.id)}" aria-label="Ouvir gravação">▶</button>
      </div>
    </article>`).join('')
    : emptyBox('Nenhuma gravação ainda. Toque em “Gravar trecho” enquanto ouve uma rádio.')}</div>`;
}

async function getRecording(id) {
  const recs = await recordingsDb.all();
  return recs.find((r) => r.id === id);
}

// ---------------- Ações globais (delegação) ----------------
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === 'play-station') {
    const station = stationRegistry.get(id) || favorites.stations.find((s) => s.id === id)
      || myStations.find((s) => s.id === id);
    if (station) { playStation(station); $('#nowPlaying').hidden = false; syncVisualizer(); }
  }
  if (action === 'fav-station') {
    const station = stationRegistry.get(id) || favorites.stations.find((s) => s.id === id);
    if (station) toggleFavStation(station);
  }
  if (action === 'open-podcast') {
    const podcast = podcastRegistry.get(id) || favorites.podcasts.find((p) => p.id === id);
    if (podcast) { setTab('podcasts'); openPodcast(podcast); }
  }
  if (action === 'fav-podcast') {
    const podcast = podcastRegistry.get(id) || favorites.podcasts.find((p) => p.id === id)
      || (state.currentPodcast?.id === id ? state.currentPodcast : null);
    if (podcast) toggleFavPodcast(podcast);
    if (state.currentPodcast?.id === id) openPodcast(state.currentPodcast);
  }
  if (action === 'back-podcasts') {
    $('#podcastDetail').hidden = true;
    $('#podcastList').hidden = false;
  }
  if (action === 'skip-intro' && state.currentPodcast) {
    skipIntro[state.currentPodcast.id] = Number(btn.dataset.seconds);
    save('skipIntro', skipIntro);
    toast(Number(btn.dataset.seconds) ? `Vai pular os primeiros ${btn.dataset.seconds}s deste programa.` : 'Pular intro desligado.');
    openPodcast(state.currentPodcast);
  }
  if (action === 'play-episode') {
    const episode = episodeRegistry.get(id);
    if (episode) { playEpisode(episode); $('#nowPlaying').hidden = false; syncVisualizer(); }
  }
  if (action === 'download-episode') {
    const episode = episodeRegistry.get(id);
    if (episode) downloadEpisode(episode);
  }
  if (action === 'redownload') {
    const d = downloads.find((x) => x.episodeId === id);
    if (d) downloadEpisode({ id: d.episodeId, name: d.name, audioUrl: d.audioUrl, cover: d.cover, showName: d.showName });
  }
  if (action === 'remove-download') {
    const idx = downloads.findIndex((x) => x.episodeId === id);
    if (idx >= 0) { downloads.splice(idx, 1); save('downloads', downloads); renderLibrary(); }
  }
  if (action === 'remove-my-station') {
    const idx = myStations.findIndex((s) => s.id === id);
    if (idx >= 0) { myStations.splice(idx, 1); save('myStations', myStations); renderLibrary(); }
  }
  if (action === 'play-recording') {
    const rec = await getRecording(id);
    if (rec) { playRecording(rec); $('#nowPlaying').hidden = false; syncVisualizer(); }
  }
  if (action === 'download-recording') {
    const rec = await getRecording(id);
    if (rec) triggerDownload(URL.createObjectURL(rec.blob), safeFileName(rec.name, 'mp3'));
  }
  if (action === 'share-recording') {
    const rec = await getRecording(id);
    if (!rec) return;
    const file = new File([rec.blob], safeFileName(rec.name, 'mp3'), { type: rec.blob.type || 'audio/mpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: rec.name }); } catch { /* usuário cancelou */ }
    } else {
      triggerDownload(URL.createObjectURL(rec.blob), file.name);
      toast('Compartilhamento direto não suportado aqui; baixei o arquivo.');
    }
  }
  if (action === 'delete-recording') {
    if (confirm('Apagar esta gravação?')) { await recordingsDb.remove(id); renderLibrary(); }
  }
});


// ---------------- PWA: instalar + tela fixa ----------------
let deferredInstallPrompt = null;
const installButton = $('#installApp');
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;

function refreshInstallButton() {
  if (installButton) installButton.hidden = isStandalone();
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  refreshInstallButton();
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  refreshInstallButton();
  toast('App instalado! Abra pelo ícone na tela inicial.');
});
installButton?.addEventListener('click', async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    if (choice?.outcome === 'accepted') refreshInstallButton();
    return;
  }
  toast('Para instalar: toque no menu ⋮ do Chrome e escolha “Instalar app” ou “Adicionar à tela inicial”.', 8000);
});
refreshInstallButton();

// Limpeza temporária: remove service worker/cache antigos que possam
// prender o app numa versão anterior no aparelho.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => {});
  if ('caches' in window) {
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
  }
}

// ---------------- Início ----------------
applyCountry(state.country);
renderCategories();
setTab('inicio');
loadHome();
