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

// Uma estação "serve" para o país se o idioma for o esperado OU se não
// houver idioma cadastrado (é o caso de muitas rádios locais pequenas).
// Só sai quem é explicitamente de outro idioma.
export function stationMatchesCountry(station, country) {
  const lang = String(station.language || '').toLowerCase();
  const codes = String(station.languagecodes || '').toLowerCase().split(',').map((c) => c.trim());
  const isPortuguese = codes.includes('pt') || lang.includes('portugu') || lang === 'pt-br' || lang === 'por';
  const isEnglish = codes.includes('en') || lang.includes('english');
  const hasLanguage = Boolean(lang || codes.filter(Boolean).length);
  if (country === 'BR') return isPortuguese || !hasLanguage;
  return isEnglish || !hasLanguage;
}

function confirmedLanguage(station, country) {
  const lang = String(station.language || '').toLowerCase();
  const codes = String(station.languagecodes || '').toLowerCase().split(',').map((c) => c.trim());
  return country === 'BR'
    ? codes.includes('pt') || lang.includes('portugu') || lang === 'pt-br' || lang === 'por'
    : codes.includes('en') || lang.includes('english');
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

export async function searchStations({ country = 'BR', name = '', state = '', tag = '', order = 'clickcount', offset = 0, limit = 60 } = {}) {
  // Busca mais do que o exibido para compensar o filtro de idioma.
  const fetchLimit = Math.min(400, Math.max(limit * 3, limit + 60));
  const params = new URLSearchParams({
    countrycode: country,
    hidebroken: 'true',
    order,
    reverse: order === 'name' ? 'false' : 'true',
    limit: String(fetchLimit),
    offset: String(offset),
  });
  if (name) params.set('name', name);
  if (state) params.set('state', state);
  if (tag) params.set('tag', tag);
  const raw = await getJson(`${RADIO_BASE}/stations/search?${params}`);
  const seen = new Set();
  const stations = [];
  for (const item of raw) {
    const station = normalizeStation(item);
    if (!station.streamUrl || !station.name) continue;
    if (!stationMatchesCountry(station, country)) continue;
    const key = station.streamUrl;
    if (seen.has(key)) continue;
    seen.add(key);
    stations.push(station);
  }
  // Idioma confirmado primeiro; dentro disso, stream https primeiro —
  // o navegador bloqueia áudio http numa página https (mixed content),
  // então estações só-http vão para o fim, sem sumir da lista.
  const httpsFirst = (st) => (String(st.streamUrl).startsWith('https://') ? 1 : 0);
  stations.sort((a, b) =>
    (Number(confirmedLanguage(b, country)) - Number(confirmedLanguage(a, country)))
    || (httpsFirst(b) - httpsFirst(a)));
  return { stations: stations.slice(0, limit), hasMore: raw.length >= fetchLimit, nextOffset: offset + fetchLimit };
}

export async function countStations(country = 'BR') {
  const raw = await getJson(`${RADIO_BASE}/stations/search?countrycode=${country}&hidebroken=true&limit=100000`);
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
