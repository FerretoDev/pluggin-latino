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
