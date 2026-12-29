const BASE = 'https://www.frikiserie.com';
const TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const CATALOGO_MS = 12 * 3600 * 1000;
const CALIDADES = { full: '1080p', hd: '720p', sd: '480p', low: '360p', lowest: '240p', mobile: '144p' };

let catalogo = null;
let cargando = null;

function conTiempo(promesa, ms) {
  return Promise.race([promesa, new Promise((r) => setTimeout(() => r(null), ms))]);
}

async function pedir(url, opciones = {}) {
  try {
    const r = await conTiempo(fetch(url, {
      headers: { 'User-Agent': UA, Referer: `${BASE}/`, ...(opciones.headers || {}) }
    }), opciones.limite || 8000);
    if (!r || !r.ok) return null;
    return opciones.json ? await r.json() : await r.text();
  } catch (e) {
    return null;
  }
}

const NUMEROS = { cero: '0', uno: '1', una: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

const normalizar = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((p) => NUMEROS[p] || p)
    .join(' ');

async function cargarCatalogo() {
  if (catalogo && catalogo.vence > Date.now()) return catalogo;
  if (cargando) return cargando;
  cargando = (async () => {
    const [capitulos, info] = await Promise.all([
      pedir(`${BASE}/assets/data/capitulos.json`, { json: true, limite: 20000 }),
      pedir(`${BASE}/assets/data/info.json`, { json: true, limite: 20000 })
    ]);
    const lista = capitulos && Array.isArray(capitulos.capitulos) ? capitulos.capitulos : null;
    const fichas = info && Array.isArray(info.info) ? info.info : [];
    if (!lista) return catalogo;
    const series = new Map();
    for (const c of lista) {
      if (!c || !c.serie || !/ok\.ru\/videoembed\//.test(c.video || '')) continue;
      const clave = normalizar(c.serie);
      if (!series.has(clave)) series.set(clave, []);
      series.get(clave).push({ temporada: Number(c.temporada) || 1, capitulo: Number(c.capitulo) || 0, video: c.video });
    }
    const peliculas = fichas
      .filter((f) => f && f.tipo === 'pelicula' && /ok\.ru\/videoembed\//.test(f.video || ''))
      .map((f) => ({ clave: normalizar(f.titulo), anio: Number(f.fecha) || null, video: f.video }));
    catalogo = { series, peliculas, vence: Date.now() + CATALOGO_MS };
    return catalogo;
  })().finally(() => {
    cargando = null;
  });
  return cargando;
}

async function datosTmdb(tmdbId, tipo) {
  const ruta = tipo === 'tv' ? 'tv' : 'movie';
  const [es, en] = await Promise.all([
    pedir(`https://api.themoviedb.org/3/${ruta}/${tmdbId}?api_key=${TMDB_KEY}&language=es-MX`, { json: true }),
    pedir(`https://api.themoviedb.org/3/${ruta}/${tmdbId}?api_key=${TMDB_KEY}&language=en-US`, { json: true })
  ]);
  if (!es && !en) return null;
  const base = es || en;
  const titulos = [es && (es.title || es.name), en && (en.title || en.name), base.original_title || base.original_name].filter(Boolean);
  const fecha = base.release_date || base.first_air_date || '';
  return { claves: [...new Set(titulos.map(normalizar))].filter(Boolean), anio: fecha ? Number(fecha.slice(0, 4)) : null };
}

async function desdeOkru(embed) {
  const id = (embed.match(/videoembed\/(\d+)/) || [])[1];
  if (!id) return [];
  const html = await pedir(`https://ok.ru/videoembed/${id}`, { headers: { Referer: `${BASE}/` } });
  const bloque = html && html.match(/data-options="([^"]+)"/);
  if (!bloque) return [];
  let meta;
  try {
    const opciones = JSON.parse(bloque[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    meta = typeof opciones.flashvars.metadata === 'string' ? JSON.parse(opciones.flashvars.metadata) : opciones.flashvars.metadata;
  } catch (e) {
    return [];
  }
  if (!meta) return [];
  const salida = [];
  const videos = Array.isArray(meta.videos) ? meta.videos.filter((v) => v && v.url && CALIDADES[v.name]) : [];
  const mejor = videos.sort((a, b) => parseInt(CALIDADES[b.name], 10) - parseInt(CALIDADES[a.name], 10))[0];
  if (mejor) salida.push({ name: 'FrikiSeries (Ok.ru)', title: (meta.movie && meta.movie.title) || 'FrikiSeries', url: mejor.url, quality: CALIDADES[mejor.name], language: '' });
  if (meta.hlsManifestUrl) salida.push({ name: 'FrikiSeries (Ok.ru)', title: (meta.movie && meta.movie.title) || 'FrikiSeries', url: meta.hlsManifestUrl, quality: mejor ? CALIDADES[mejor.name] : '', language: '' });
  return salida;
}

async function getStreams(tmdbId, tipo, temporada, episodio) {
  const esSerie = tipo === 'tv' || tipo === 'series';
  const [cat, datos] = await Promise.all([cargarCatalogo(), datosTmdb(tmdbId, esSerie ? 'tv' : 'movie')]);
  if (!cat || !datos) return [];
  if (esSerie) {
    const capitulos = datos.claves.map((c) => cat.series.get(c)).find(Boolean);
    if (!capitulos) return [];
    const t = Number(temporada) || 1;
    const e = Number(episodio) || 1;
    const elegido = capitulos.find((c) => c.temporada === t && c.capitulo === e);
    return elegido ? desdeOkru(elegido.video) : [];
  }
  const peli = cat.peliculas.find((p) => datos.claves.includes(p.clave) && (!p.anio || !datos.anio || Math.abs(p.anio - datos.anio) <= 1));
  return peli ? desdeOkru(peli.video) : [];
}

// Inicio de src/audio.js
// Módulo incluido en cada proveedor por scripts/sync-audio.js.
function audioDe(t) {
  const s = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!s) return '';
  if (/\b(?:ja|jp|jpn|japones|japanese)\b/.test(s)) return 'Japonés';
  if (/\b(?:sub|subs|subbed|subtitulos?|subtitulad[oa]s?|subtitles?|vos|vose)\b/.test(s)) return 'Subtitulado';
  if (/\b(?:vo|original)\b/.test(s)) return 'Original';
  if (/\b(?:ingles|english|eng)\b|^en(?: us| gb)?$/.test(s)) return 'Inglés';
  if (/\b(?:latino|latinoamericano|lat|latam|mexico|mx|es (?:419|la|ar|bo|cl|co|cr|do|ec|gt|hn|ni|pa|pe|pr|py|sv|uy|ve))\b/.test(s)) return 'Latino';
  if (/\b(?:castellano|espana|cast|esp|es es)\b/.test(s)) return 'Castellano';
  if (/\b(?:espanol|spanish|es|spa)\b/.test(s)) return 'Español';
  return '';
}

function audioHls(textoLista) {
  if (!/^#EXTM3U\b/.test(textoLista.trim())) return '';
  const grupos = new Map();
  for (const linea of textoLista.split(/\r?\n/)) {
    if (!linea.startsWith('#EXT-X-MEDIA:')) continue;
    const campos = {};
    // Las comas dentro de NAME o URI no separan atributos.
    const patron = /(?:^|,)\s*([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/g;
    const atributos = linea.slice('#EXT-X-MEDIA:'.length);
    let m;
    while ((m = patron.exec(atributos))) campos[m[1]] = m[2] || m[3] || '';
    if (campos.TYPE !== 'AUDIO') continue;
    const codigo = audioDe(campos.LANGUAGE);
    const nombre = audioDe(campos.NAME);
    let idioma = codigo;
    if (!campos.LANGUAGE || /^(?:und|lat)$/i.test(campos.LANGUAGE)) idioma = nombre;
    if (codigo === 'Español' && (nombre === 'Latino' || nombre === 'Castellano')) idioma = nombre;
    if (idioma === 'Latino' && ['Japonés', 'Inglés', 'Castellano', 'Subtitulado'].includes(nombre)) idioma = '';
    const grupo = campos['GROUP-ID'] || '';
    if (!grupos.has(grupo)) grupos.set(grupo, []);
    grupos.get(grupo).push({ idioma: idioma || 'Sin confirmar', principal: campos.DEFAULT === 'YES' });
  }
  if (!grupos.size) return '';
  const idiomas = new Set();
  let hayLatino = false;
  for (const pistas of grupos.values()) {
    if (pistas.some((p) => p.idioma === 'Latino')) hayLatino = true;
    const principales = pistas.filter((p) => p.principal);
    for (const p of principales.length ? principales : pistas) idiomas.add(p.idioma);
  }
  const audio = idiomas.size === 1 ? [...idiomas][0] : 'Varias pistas';
  return audio !== 'Latino' && hayLatino ? audio + ' · Latino disponible' : audio;
}

async function datosHls(s) {
  if (s.metaHls) return s.metaHls;
  // No descargar el vídeo para comprobar su idioma. Solo consultar listas HLS.
  if (typeof s.url !== 'string' || !/^https?:\/\//i.test(s.url)) return {};
  const ruta = s.url.split(/[?#]/)[0];
  if (!/\.m3u8$/i.test(ruta) && !(/\.txt$/i.test(ruta) && /#index\.m3u8$/i.test(s.url))) return {};
  if (typeof restante === 'function' && restante() < 4000) return {};
  const headers = s.headers || {};
  let reloj;
  try {
    const lectura = typeof texto === 'function'
      ? texto(s.url, { headers, limite: 2000 })
      : fetch(s.url, { headers }).then((r) => r.ok ? r.text() : '');
    const t = typeof setTimeout === 'function' ? await Promise.race([
      lectura, new Promise((fin) => { reloj = setTimeout(() => fin(''), 2200); })
    ]) : await lectura;
    const alturas = t.match(/RESOLUTION=\d+x\d+/gi) || [];
    const alto = alturas.reduce((n, x) => Math.max(n, Number(x.split(/x/i)[1])), 0);
    return { audio: audioHls(t), calidad: alto && typeof etiquetaAltura === 'function' ? etiquetaAltura(alto) : '' };
  } catch (e) {
    return {};
  } finally {
    if (reloj != null && typeof clearTimeout === 'function') clearTimeout(reloj);
  }
}

function prioridadAudio(audio, sitio) {
  if (audio === 'Latino') return 5;
  if (audio.includes('Latino disponible')) return 4;
  // Anunciado por el sitio, sin metadatos HLS que lo confirmen.
  if (audio.includes('Sin verificar')) return 3;
  if (audio === 'Español') return 2;
  if (audio === 'Castellano') return 1;
  return audio === 'Sin confirmar' && sitio === 'Latino' ? 1 : 0;
}

function etiquetaAudio(sitio, metaAudio) {
  // Metadatos HLS mandan: confirman, corrigen o matizan el idioma anunciado.
  if (metaAudio) return metaAudio;
  // Conservar el anuncio latino sin equipararlo a una verificación de pista.
  if (sitio === 'Latino') return 'Latino · Sin verificar';
  if (sitio) return sitio;
  return 'Sin confirmar';
}

async function presentarConAudio(resultados, titulo, fuente) {
  const unicos = new Map();
  for (const s of resultados) {
    if (!s || !s.url) continue;
    const previo = unicos.get(s.url);
    if (!previo) {
      unicos.set(s.url, Object.assign({}, s));
      continue;
    }
    if (!previo.metaHls) previo.metaHls = s.metaHls;
    if (!previo.audio) previo.audio = s.audio;
    else if (s.audio && previo.audio !== s.audio) previo.audio = 'Sin confirmar';
  }
  const tarjetas = await Promise.all([...unicos.values()].map(async (s) => {
    const meta = await datosHls(s);
    const sitio = fuente ? s.audio : audioDe(s.language);
    // Separar idioma anunciado e idioma verificado por HLS.
    const audio = etiquetaAudio(sitio, meta.audio);
    const calidad = s.calidad || meta.calidad || (typeof calidadTexto === 'function' ? calidadTexto(s.url) : '');
    const orden = prioridadAudio(audio, sitio) * 10000 + (typeof pesoCalidad === 'function' ? pesoCalidad(calidad) : 0);
    const t = fuente ? tarjeta({
      titulo, calidad, audio, tamano: s.tamano, fuente, servidor: s.servidor || s.servidorSitio, url: s.url, headers: s.headers
    }) : Object.assign({}, s, { language: 'Audio: ' + audio });
    return { orden, t };
  }));
  return tarjetas.sort((a, b) => b.orden - a.orden).map((x) => x.t);
}
// Fin de src/audio.js

module.exports = { getStreams: async (...args) => presentarConAudio(await getStreams(...args)) };
