const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const anime = ['animeav1', 'animejl', 'henaojara', 'jkanime', 'katanime', 'latanime', 'monoschinos', 'tioanime'];
const titulo = 'Black Clover';
const sub = 'https://alfa.test/sub-1080p.mp4';
const latino = 'https://zeta.test/lat-720p.m3u8';

// Nuvio carga cada archivo por separado. Las pruebas solo usan respuestas locales.
function cargar(id, responder) {
  const archivo = path.join(__dirname, '..', 'providers', id + '.js');
  const contexto = vm.createContext({
    module: { exports: {} }, atob,
    require(nombre) {
      assert.equal(nombre, 'crypto-js');
      return {};
    },
    async fetch(url) {
      const ruta = new URL(url);
      if (ruta.pathname.endsWith('.m3u8') && ruta.hostname.endsWith('.test')) {
        const idioma = ruta.hostname === 'alfa.test' ? 'ja' : 'es-419';
        return { ok: true, status: 200, text: async () =>
          '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Principal",LANGUAGE="' + idioma + '",DEFAULT=YES' };
      }
      const cuerpo = ruta.hostname === 'api.themoviedb.org'
        ? JSON.stringify({ name: titulo, original_name: 'ブラッククローバー' })
        : responder ? responder(ruta) : '';
      return { ok: true, status: 200, text: async () => cuerpo || '' };
    }
  });
  vm.runInContext(fs.readFileSync(archivo, 'utf8'), contexto, { filename: archivo });
  return contexto;
}

function idiomas(lista) {
  return Array.from(lista, (s) => s.language);
}

function sitioDePrueba(buscar) {
  return {
    fuente: 'Prueba', buscar,
    episodio: async (url, numero) => url + '/' + numero,
    enlaces: async (pagina) => [{ url: pagina + (pagina.includes('zeta.test') ? '.m3u8' : '.mp4') }]
  };
}

for (const id of anime) {
  test(id + ' sigue buscando tras una ficha subtitulada y conserva el episodio', async () => {
    const p = cargar(id);
    p.datosTmdb = async () => ({ titulo, ingles: titulo, alternos: [{ pais: 'JP', titulo: 'Burakku Kuroba' }] });
    const sitio = sitioDePrueba(async (q) => {
      if (q === 'Burakku Kuroba') return [{ nombre: q, url: 'https://alfa.test/sub' }];
      if (q === titulo) return [{ nombre: titulo + ' (LATAM)', url: 'https://zeta.test/doblaje' }];
      return [];
    });
    const lista = await p.flujoAnime(sitio, '123', 'tv', 1, 60);
    assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Subtitulado']);
    assert.equal(lista[0].url, 'https://zeta.test/doblaje/60.m3u8');
    assert.equal(lista[1].url, 'https://alfa.test/sub/60.mp4');
    // Nuvio móvil también ordena por el nombre visible dentro del proveedor.
    assert.ok(lista[0].name.toLowerCase() < lista[1].name.toLowerCase());
  });
}

test('Henaojara busca una ficha latina separada y no sustituye un episodio ausente por otro', async () => {
  const consultas = [];
  const p = cargar('henaojara', (ruta) => {
    if (ruta.hostname !== 'ww1.henaojara.net') return '';
    if (ruta.pathname === '/animes') {
      const q = ruta.searchParams.get('buscar');
      consultas.push(q);
      const slug = q === titulo + ' Latino' ? 'black-clover-latino' : 'black-clover';
      return '<article><a href="/anime/' + slug + '"><h3>Black Clover</h3></a></article>';
    }
    if (ruta.pathname === '/ver/black-clover-latino-61') return '';
    return ruta.pathname.includes('latino')
      ? `<div data-dwn='["${latino}"]'></div>`
      : `<div data-dwn="[&quot;${sub}&quot;]"></div>`;
  });
  for (const numero of [59, 60, 61, 170]) {
    consultas.length = 0;
    const lista = await p.module.exports.getStreams('123', 'tv', 1, numero);
    assert.deepEqual(consultas, [titulo, titulo + ' Latino']);
    assert.deepEqual(idiomas(lista), numero === 61 ? ['Audio: Subtitulado'] : ['Audio: Latino', 'Audio: Subtitulado']);
    assert.equal(lista[0].url, numero === 61 ? sub : latino);
    assert.equal(lista[0].title, titulo + ' - T1 E' + numero);
  }
});

test('JKAnime respeta el idioma del servidor y conserva la mejor etiqueta al repetir una URL', async () => {
  const servidores = [
    { lang: 1, remote: btoa(sub) },
    { lang: 1, remote: btoa(latino) },
    { lang: 3, remote: btoa(latino) }
  ];
  const p = cargar('jkanime', (ruta) => {
    if (ruta.pathname.startsWith('/buscar/')) {
      return '<div class="anime__item"><a href="/black-clover-latino/"><h5>Black Clover Latino</h5></a></div>';
    }
    if (ruta.pathname === '/black-clover-latino/60/') return 'var servers = ' + JSON.stringify(servidores) + ';';
  });
  const lista = await p.module.exports.getStreams('123', 'tv', 1, 60);
  assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Subtitulado']);
  assert.deepEqual(Array.from(lista, (s) => s.url), [latino, sub]);
  assert.equal(lista[0].headers.Referer, 'https://jkanime.net/black-clover-latino/60/');
});

test('AnimeAV1 da prioridad al audio y luego a la calidad en la misma página', async () => {
  const p = cargar('animeav1', (ruta) => {
    if (ruta.pathname === '/catalogo') return '<article><a href="/media/black-clover"><h3>Black Clover</h3></a></article>';
    if (ruta.pathname === '/media/black-clover/60') {
      return `embeds: { SUB: [{url:"${sub}"}], DUB: [{url:"${latino}"},{url:"https://beta.test/1080p.m3u8"}] }`;
    }
  });
  const lista = await p.module.exports.getStreams('123', 'tv', 1, 60);
  assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Latino', 'Audio: Subtitulado']);
  assert.deepEqual(Array.from(lista, (s) => s.quality), ['Calidad: 1080p', 'Calidad: 720p', 'Calidad: 1080p']);
});

test('si el primer servidor latino falla, prueba la otra ficha y conserva el subtitulado', async () => {
  const p = cargar('henaojara');
  p.datosTmdb = async () => ({ titulo });
  const sitio = sitioDePrueba(async () => [
    { nombre: titulo, url: 'https://alfa.test/sub' },
    { nombre: titulo + ' Latino', url: 'https://caido.test/lat' },
    { nombre: titulo + ' Latino', url: 'https://zeta.test/lat' }
  ]);
  p.resolver = async (url) => url.includes('caido') ? [] : [{ url }];
  const lista = await p.flujoAnime(sitio, '123', 'tv', 1, 60);
  assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Subtitulado']);
  assert.equal(lista[0].url, 'https://zeta.test/lat/60.m3u8');
});

test('un servidor marcado como subtitulado no impide intentar la otra ficha latina', async () => {
  const p = cargar('jkanime');
  p.datosTmdb = async () => ({ titulo });
  const sitio = sitioDePrueba(async () => [
    { nombre: titulo + ' Latino', url: 'https://alfa.test/ficha' },
    { nombre: titulo + ' Latino', url: 'https://zeta.test/ficha' }
  ]);
  sitio.enlaces = async (pagina) => pagina.includes('alfa')
    ? [{ url: sub, audio: 'Subtitulado' }]
    : [{ url: latino, audio: 'Latino' }];
  const lista = await p.flujoAnime(sitio, '123', 'tv', 1, 60);
  assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Subtitulado']);
});

test('no mezcla la segunda temporada con la primera ni con la película', async () => {
  const p = cargar('animejl');
  p.datosTmdb = async () => ({ titulo, temporadas: [{ numero: 1, episodios: 51 }] });
  const consultas = [];
  const sitio = sitioDePrueba(async (q) => {
    consultas.push(q);
    return [
      { nombre: titulo + ' Película Latino', url: 'https://cine.test/pelicula' },
      { nombre: titulo + ' 2 Latino', url: 'https://zeta.test/t2' },
      { nombre: titulo + ' 2 Sub Español', url: 'https://alfa.test/t2' },
      { nombre: titulo, url: 'https://alfa.test/t1' }
    ];
  });
  const lista = await p.flujoAnime(sitio, '123', 'tv', 2, 9);
  assert.deepEqual(consultas, [titulo]);
  assert.deepEqual(Array.from(lista, (s) => s.url), ['https://zeta.test/t2/9.m3u8', 'https://alfa.test/t2/9.mp4']);
});

test('las marcas de subtítulos y el español de España no se presentan como doblaje latino', async () => {
  const p = cargar('jkanime');
  for (const etiqueta of ['Latino', 'Español Latino', 'LAT', 'Latam', 'es-419', 'es-MX']) {
    assert.equal(p.doblajeDe(titulo + ' (' + etiqueta + ')'), 'Latino', etiqueta);
  }
  assert.equal(p.doblajeDe(titulo + ' Subtítulos en español latino'), 'Subtitulado');
  assert.equal(p.doblajeDe(titulo + ' Castellano'), 'Castellano');
  assert.equal(p.doblajeDe(titulo, 'https://latanime.test/black-clover?audio=latino'), 'Subtitulado');
});

test('la búsqueda adicional no altera la numeración absoluta ni convierte el subtitulado en latino', async () => {
  const p = cargar('latanime');
  p.datosTmdb = async () => ({ titulo, temporadas: [{ numero: 1, episodios: 51 }] });
  const sitio = sitioDePrueba(async (q) => {
    if (q === titulo + ' Latino') throw new Error('Sin respuesta');
    return [{ nombre: titulo, url: 'https://alfa.test/sub' }];
  });
  const lista = await p.flujoAnime(sitio, '123', 'tv', 2, 9);
  assert.deepEqual(idiomas(lista), ['Audio: Subtitulado']);
  assert.equal(lista[0].url, 'https://alfa.test/sub/60.mp4');
});

test('si una ficha latina ofrece una pista japonesa, continúa hasta encontrar el doblaje', async () => {
  const p = cargar('henaojara');
  p.datosTmdb = async () => ({ titulo });
  const sitio = sitioDePrueba(async () => [
    { nombre: titulo + ' Latino', url: 'https://alfa.test/doblaje' },
    { nombre: titulo + ' Latino', url: 'https://zeta.test/doblaje' }
  ]);
  sitio.enlaces = async (pagina) => [{ url: pagina + '.m3u8' }];
  const lista = await p.flujoAnime(sitio, '123', 'tv', 1, 60);
  assert.deepEqual(idiomas(lista), ['Audio: Latino', 'Audio: Japonés']);
  assert.equal(lista[0].url, 'https://zeta.test/doblaje/60.m3u8');
  assert.doesNotMatch(lista[1].name, /latino/i);
});
