const BASE = 'https://fuegocine.com';
const TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const LIMITE_MS = 6000;

function conTiempo(promesa, ms) {
  return Promise.race([promesa, new Promise((r) => setTimeout(() => r(null), ms))]);
}

async function pedir(url, opciones = {}) {
  try {
    const r = await conTiempo(fetch(url, {
      method: opciones.method || 'GET',
      headers: { 'User-Agent': UA, Referer: `${BASE}/`, ...(opciones.headers || {}) },
      body: opciones.body
    }), opciones.limite || LIMITE_MS);
    if (!r || !r.ok) return null;
    return opciones.json ? await r.json() : await r.text();
  } catch (e) {
    return null;
  }
}

const normalizar = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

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
  return { titulos: [...new Set(titulos)], anio: fecha ? Number(fecha.slice(0, 4)) : null };
}

function resultadosBusqueda(html, tipo) {
  const ruta = tipo === 'tv' ? 'shows' : 'movies';
  const patron = new RegExp(`href="(https://fuegocine\\.com/${ruta}/details/[^"]+)"[\\s\\S]*?video-item-content">([^<]+)<`, 'g');
  const lista = [];
  let m;
  while ((m = patron.exec(html))) lista.push({ url: m[1], titulo: m[2].trim() });
  return lista;
}

async function buscarPagina(datos, tipo) {
  const vistos = new Set();
  for (const titulo of datos.titulos) {
    const html = await pedir(`${BASE}/search_elastic?s=${encodeURIComponent(titulo)}`);
    if (!html) continue;
    const buscados = new Set(datos.titulos.map(normalizar));
    for (const r of resultadosBusqueda(html, tipo)) {
      if (vistos.has(r.url)) continue;
      vistos.add(r.url);
      if (buscados.has(normalizar(r.titulo))) return r.url;
    }
  }
  return null;
}

function iframes(html) {
  const bloque = html.match(/serverHtmlContent\s*=\s*\{([\s\S]*?)\};/);
  const fuente = bloque ? bloque[1] : html;
  return [...new Set([...fuente.matchAll(/<iframe[^>]+src="([^"]+)"/g)].map((m) => m[1]))];
}

function anioDePagina(html) {
  const m = html.match(/fa-calendar-alt"><\/i>\s*[A-Za-z]{3}\s+\d{1,2}\s+(\d{4})/);
  return m ? Number(m[1]) : null;
}

async function paginaEpisodio(detalles, temporada, episodio) {
  const html = await pedir(detalles);
  if (!html) return null;
  const objetivo = `${String(temporada).padStart(2, '0')}x${String(episodio).padStart(2, '0')}`;
  const buscar = (texto) => {
    const m = texto.match(new RegExp(`href="(https://fuegocine\\.com/shows/[^"/]+/${objetivo}-[^"]*/\\d+)"`));
    return m ? m[1] : null;
  };
  const directo = buscar(html);
  if (directo) return directo;
  const temporadas = [...html.matchAll(/href="(https:\/\/fuegocine\.com\/shows\/[^"]+\/seasons\/[^"]*?(\d+)\/\d+)"/g)];
  const elegida = temporadas.find((t) => Number(t[2]) === Number(temporada));
  const paginas = elegida ? [elegida[1]] : [];
  const primero = html.match(/href="(https:\/\/fuegocine\.com\/shows\/[^"/]+\/\d{2}x\d{2}-[^"]*\/\d+)"/);
  if (primero) paginas.push(primero[1]);
  for (const p of paginas) {
    const texto = await pedir(p);
    const encontrado = texto && buscar(texto);
    if (encontrado) return encontrado;
  }
  return null;
}

async function desdeVidero(src) {
  const m = src.match(/videro\.[a-z]+\/(?:e|v|d|embed)\/([A-Za-z0-9]+)/i);
  if (!m) return null;
  const info = await pedir(`https://videro.my/api/videos/public/${m[1]}?origin=${encodeURIComponent(`${BASE}/`)}`, { json: true, headers: { Referer: `https://videro.my/e/${m[1]}` } });
  if (info && info.status && info.status !== 'ready') return null;
  return {
    name: 'Server',
    title: info && info.title ? info.title : 'FuegoCine',
    url: `https://videro.my/api/videos/download/${m[1]}`,
    quality: '',
    language: ''
  };
}

function datosOrigin(html) {
  const m = String(html || '').match(/<script[^>]+id=["']so-play["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1]).data || null;
  } catch (e) {
    return null;
  }
}

async function paginaOrigin(url, cabeceras) {
  try {
    const r = await conTiempo(fetch(url, { headers: { 'User-Agent': UA, ...cabeceras } }), LIMITE_MS);
    if (!r || !r.ok) return { datos: null, galleta: '' };
    const crudo = r.headers && r.headers.get('set-cookie');
    const galleta = crudo ? crudo.split(/,(?=\s*[A-Za-z0-9_.\-]+=)|\n/).map((c) => c.split(';')[0].trim()).filter((c) => c.includes('=')).join('; ') : '';
    return { datos: datosOrigin(await r.text()), galleta };
  } catch (e) {
    return { datos: null, galleta: '' };
  }
}

async function desdeEmbedorigin(src) {
  const m = src.match(/embedorigin\.[a-z]+\/e\/([A-Za-z0-9]+)/i);
  if (!m) return null;
  const ref = `${BASE}/`;
  const pagina = `https://embedorigin.cc/e/${m[1]}`;
  const primera = await paginaOrigin(pagina, { Referer: ref });
  let info = primera.datos;
  if (info && !info.hls && !info.mp4 && info.ad) {
    const cabeceras = { Referer: pagina, ...(primera.galleta ? { Cookie: primera.galleta } : {}) };
    if (info.view) {
      const sesion = Math.random().toString(36).slice(2) + Date.now().toString(36);
      await pedir(`https://embedorigin.cc/app/v1/play/${m[1]}/beat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: '*/*', Origin: 'https://embedorigin.cc', ...cabeceras },
        body: JSON.stringify({ session: sesion, watched_sec: 0, adblock: false, ref, pos: 0, len: 0, view: info.view })
      });
    }
    const consulta = `${pagina}?ref=${encodeURIComponent(ref)}&ad=${encodeURIComponent(info.ad)}`;
    let segunda = (await paginaOrigin(consulta, cabeceras)).datos;
    if (segunda && !segunda.hls && !segunda.mp4 && info.view) segunda = (await paginaOrigin(`${consulta}&view=${encodeURIComponent(info.view)}`, cabeceras)).datos;
    info = segunda;
  }
  const url = info && (info.hls || info.mp4);
  if (!url) return null;
  return {
    name: 'Server',
    title: info.title || 'FuegoCine',
    url,
    quality: '',
    language: '',
    headers: { Origin: 'https://embedorigin.cc', Referer: 'https://embedorigin.cc/', 'User-Agent': UA }
  };
}

async function getStreams(tmdbId, tipo, temporada, episodio) {
  const esSerie = tipo === 'tv' || tipo === 'series';
  const datos = await datosTmdb(tmdbId, esSerie ? 'tv' : 'movie');
  if (!datos) return [];
  const detalles = await buscarPagina(datos, esSerie ? 'tv' : 'movie');
  if (!detalles) return [];
  let pagina;
  if (esSerie) {
    pagina = await paginaEpisodio(detalles, temporada, episodio);
  } else {
    pagina = detalles.replace('/movies/details/', '/movies/watch/');
  }
  if (!pagina) return [];
  const html = await pedir(pagina);
  if (!html) return [];
  if (!esSerie && datos.anio) {
    const anio = anioDePagina(html);
    if (anio && Math.abs(anio - datos.anio) > 1) return [];
  }
  const resultados = await Promise.all(
    iframes(html).map((src) => {
      if (/videro\./i.test(src)) return desdeVidero(src);
      if (/embedorigin\./i.test(src)) return desdeEmbedorigin(src);
      return null;
    })
  );
  return resultados.filter(Boolean);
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
