// Utilidades e localização PT-BR

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function formatNumber(n) {
  return new Intl.NumberFormat('pt-BR').format(n || 0);
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function formatBytes(bytes) {
  if (!bytes) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[i]}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Nome do país sempre em português (nunca "Brazil").
const COUNTRY_NAMES = { BR: 'Brasil', US: 'Estados Unidos' };
export function countryName(code) {
  if (COUNTRY_NAMES[code]) return COUNTRY_NAMES[code];
  try {
    return new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(code) || code;
  } catch { return code; }
}

// Tradução das tags/gêneros mais comuns; desconhecido é ocultado no modo Brasil.
const TAG_MAP = {
  news: 'notícias', 'news talk': 'notícias e conversa', sports: 'esporte', sport: 'esporte',
  music: 'música', entertainment: 'entretenimento', comedy: 'comédia', business: 'negócios',
  technology: 'tecnologia', talk: 'conversa', 'adult contemporary': 'adulto contemporâneo',
  oldies: 'clássicos', classic: 'clássicos', 'classic hits': 'clássicos', nostalgia: 'nostalgia',
  country: 'sertanejo/country', sertanejo: 'sertanejo', pop: 'pop', rock: 'rock', jazz: 'jazz',
  'smooth jazz': 'jazz suave', mpb: 'MPB', 'musica brasileira': 'música brasileira',
  brasil: 'Brasil', brazilian: 'brasileiro', gospel: 'gospel', christian: 'cristão',
  catholic: 'católico', kids: 'infantil', children: 'infantil', education: 'educação',
  history: 'história', health: 'saúde', fitness: 'bem-estar', society: 'sociedade',
  culture: 'cultura', 'society & culture': 'Sociedade e cultura', 'true crime': 'Crime real',
  'health & fitness': 'Saúde e bem-estar', 'self-improvement': 'Autoajuda',
  investing: 'Investimentos', 'language learning': 'Aprenda um idioma',
  religion: 'religião', spirituality: 'espiritualidade', science: 'ciência',
  fiction: 'ficção', 'daily news': 'notícias diárias', politics: 'política',
  government: 'governo', leisure: 'lazer', arts: 'artes', books: 'livros',
  'tv & film': 'TV e cinema', 'video games': 'videogames', 'anarchy': 'anarquia',
  local: 'local', community: 'comunidade', variety: 'variedades', youth: 'jovem',
  chr: 'sucessos', 'top 40': 'sucessos', dance: 'dance', electronic: 'eletrônica',
  funk: 'funk', pagode: 'pagode', samba: 'samba', forro: 'forró', axe: 'axé',
  reggae: 'reggae', reggaeton: 'reggaeton', corridos: 'corridos',
  tumbado: 'tumbado', regional: 'regional', urbano: 'urbano', salsa: 'salsa', bachata: 'bachata', metal: 'metal', blues: 'blues', soul: 'soul', 'hip hop': 'hip hop',
  rap: 'rap', latino: 'latino', internacional: 'internacional', nacional: 'nacional',
};

export function translateTag(tag, country) {
  const key = String(tag || '').trim().toLowerCase();
  if (!key) return '';
  if (TAG_MAP[key]) return TAG_MAP[key];
  // No modo Brasil, tag desconhecida em inglês é ocultada em vez de exibida crua.
  if (country === 'BR' && /^[a-z0-9 '&-]+$/.test(key) && !/[áéíóúâêôãõç]/.test(key)) {
    const knownPt = ['mpb', 'funk', 'pagode', 'samba', 'sertanejo', 'gospel', 'pop', 'rock', 'jazz'];
    if (!knownPt.includes(key)) return '';
  }
  return tag;
}

export function translateTags(tags, country, limit = 3) {
  return String(tags || '')
    .split(',')
    .map((t) => translateTag(t, country))
    .filter(Boolean)
    .slice(0, limit);
}

export function initials(name = '?') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}

export function safeFileName(name, ext) {
  const clean = String(name || 'audio')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').slice(0, 80);
  return `${clean || 'audio'}.${ext}`;
}
