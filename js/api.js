// Fontes de dados públicas, sem chave:
// - Radio Browser API (estações e streams públicos)
// - iTunes Search API da Apple (busca de podcasts + episódios; o feed RSS
//   público de cada programa vem no campo feedUrl)

const RADIO_BASE = 'https://de1.api.radio-browser.info/json';
const ITUNES = 'https://itunes.apple.com';

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Uma estação "serve" para o modo se o idioma for o esperado OU se não
// houver idioma cadastrado (é o caso de muitas rádios locais pequenas).
// Só sai quem é explicitamente de outro idioma. No modo Espanhol vale só
// espanhol confirmado (é o que tira as rádios alemãs de charts do topo
// do reggaeton, por exemplo).
function languageInfo(station) {
  const lang = String(station.language || '').toLowerCase();
  const codes = String(station.languagecodes || '').toLowerCase().split(',').map((c) => c.trim());
  return {
    lang,
    codes,
    hasLanguage: Boolean(lang || codes.filter(Boolean).length),
    portuguese: codes.includes('pt') || lang.includes('portugu') || lang === 'pt-br' || lang === 'por',
    english: codes.includes('en') || lang.includes('english'),
    // Inclui grafias reais da base: "español mexico", "espanish" (sic) etc.
    spanish: codes.includes('es') || /spanish|español|espanol|espanish/.test(lang),
  };
}

export function stationMatchesCountry(station, country) {
  const info = languageInfo(station);
  if (country === 'BR') return info.portuguese || !info.hasLanguage;
  if (country === 'ES') return info.spanish;
  return info.english || !info.hasLanguage;
}

function confirmedLanguage(station, country) {
  const info = languageInfo(station);
  if (country === 'BR') return info.portuguese;
  if (country === 'ES') return info.spanish;
  return info.english;
}

function normalizeStation(s) {
  return {
    id: s.stationuuid,
    kind: 'radio',
    name: (s.name || '').trim(),
    streamUrl: s.url_resolved || s.url,
    cover: s.favicon || '',
    state: s.state || '',
    countryCode: s.countrycode || '',
    tags: s.tags || '',
    codec: s.codec || '',
    bitrate: s.bitrate || 0,
    language: s.language || '',
    languagecodes: s.languagecodes || '',
    votes: s.votes || 0,
    clickcount: s.clickcount || 0,
  };
}

// country: 'BR' | 'US' | '' (qualquer país). language: 'spanish' liga o
// modo Espanhol (estações em espanhol de qualquer país: MX, US, ES, CO…).
export async function searchStations({ country = 'BR', language = '', name = '', state = '', tag = '', order = 'clickcount', offset = 0, limit = 60 } = {}) {
  const mode = language === 'spanish' ? 'ES' : country;
  // Busca mais do que o exibido para compensar o filtro de idioma.
  const fetchLimit = Math.min(400, Math.max(limit * 3, limit + 60));
  const params = new URLSearchParams({
    hidebroken: 'true',
    order,
    reverse: order === 'name' ? 'false' : 'true',
    limit: String(fetchLimit),
    offset: String(offset),
  });
  if (country && mode !== 'ES') params.set('countrycode', country);
  if (language) params.set('language', language);
  if (name) params.set('name', name);
  if (state) params.set('state', state);
  if (tag) params.set('tag', tag);
  const raw = await getJson(`${RADIO_BASE}/stations/search?${params}`);
  const seen = new Set();
  const stations = [];
  for (const item of raw) {
    const station = normalizeStation(item);
    if (!station.streamUrl || !station.name) continue;
    if (!stationMatchesCountry(station, mode)) continue;
    const key = station.streamUrl;
    if (seen.has(key)) continue;
    seen.add(key);
    stations.push(station);
  }
  // Idioma confirmado primeiro; dentro disso, stream https primeiro —
  // o navegador bloqueia áudio http numa página https (mixed content),
  // então estações só-http vão para o fim, sem sumir da lista.
  // (A ordenação do JS é estável: dentro de cada grupo vale o clickcount.)
  const httpsFirst = (st) => (String(st.streamUrl).startsWith('https://') ? 1 : 0);
  stations.sort((a, b) =>
    (Number(confirmedLanguage(b, mode)) - Number(confirmedLanguage(a, mode)))
    || (httpsFirst(b) - httpsFirst(a)));
  return { stations: stations.slice(0, limit), hasMore: raw.length >= fetchLimit, nextOffset: offset + fetchLimit };
}

// Gêneros em espanhol pedidos pelo Luiz. Não existe estação oficial do
// Peso Pluma na base: "corridos" junta as rádios do gênero dele
// (corridos/tumbado), que é onde ele toca.
export async function searchGenreStations(genre, { limit = 40, offset = 0 } = {}) {
  if (genre === 'reggaeton') {
    return searchStations({ country: '', language: 'spanish', tag: 'reggaeton', limit, offset });
  }
  if (genre === 'corridos') {
    const parts = await Promise.allSettled([
      searchStations({ country: '', language: 'spanish', tag: 'corridos', limit: 60 }),
      searchStations({ country: '', language: 'spanish', tag: 'tumbado', limit: 60 }),
      searchStations({ country: '', language: 'spanish', name: 'corridos', limit: 60 }),
    ]);
    const seen = new Set();
    const merged = [];
    for (const part of parts) {
      if (part.status !== 'fulfilled') continue;
      for (const station of part.value.stations) {
        if (seen.has(station.streamUrl)) continue;
        seen.add(station.streamUrl);
        merged.push(station);
      }
    }
    const httpsFirst = (st) => (String(st.streamUrl).startsWith('https://') ? 1 : 0);
    const relevance = (st) => (/corrido|tumbado/i.test(`${st.name} ${st.tags}`) ? 1 : 0);
    merged.sort((a, b) => (httpsFirst(b) - httpsFirst(a))
      || (relevance(b) - relevance(a))
      || ((b.clickcount || 0) - (a.clickcount || 0)));
    return {
      stations: merged.slice(offset, offset + limit),
      hasMore: offset + limit < merged.length,
      nextOffset: offset + limit,
    };
  }
  return searchStations({ country: '', language: 'spanish', tag: genre, limit, offset });
}

export async function countStations(country = 'BR') {
  const query = country === 'ES'
    ? 'language=spanish&hidebroken=true&limit=100000'
    : `countrycode=${country}&hidebroken=true&limit=100000`;
  const raw = await getJson(`${RADIO_BASE}/stations/search?${query}`);
  return raw.length;
}

export async function searchPodcasts(term, country = 'BR', limit = 24) {
  const params = new URLSearchParams({
    term, media: 'podcast', entity: 'podcast', country, limit: String(limit),
  });
  const data = await getJson(`${ITUNES}/search?${params}`);
  return (data.results || []).filter((p) => p.feedUrl).map(normalizePodcast);
}

function normalizePodcast(p) {
  return {
    id: String(p.collectionId),
    kind: 'podcast',
    name: p.collectionName || p.trackName || '',
    author: p.artistName || '',
    cover: p.artworkUrl600 || p.artworkUrl100 || '',
    feedUrl: String(p.feedUrl || '').replace(/^http:\/\//i, 'https://'),
    genres: p.genres || [],
    episodeCount: p.trackCount || 0,
  };
}

export async function podcastEpisodes(collectionId, limit = 50) {
  const params = new URLSearchParams({
    id: String(collectionId), entity: 'podcastEpisode', limit: String(limit),
  });
  const data = await getJson(`${ITUNES}/lookup?${params}`);
  return (data.results || [])
    .filter((e) => e.episodeUrl)
    .map((e) => ({
      id: String(e.trackId || e.episodeGuid || e.episodeUrl),
      kind: 'episode',
      name: e.trackName || 'Episódio',
      description: e.description || e.shortDescription || '',
      audioUrl: e.episodeUrl,
      cover: e.artworkUrl600 || e.artworkUrl160 || '',
      durationMs: e.trackTimeMillis || 0,
      releaseDate: e.releaseDate || '',
      showId: String(collectionId),
    }));
}
