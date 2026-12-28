const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const proveedores = ['hackstore', 'lamovie', 'allcalidad', 'allpeliculasse', 'vimeus'];
const url = 'https://video.test/episodio-60.mp4';
const lista = 'https://video.test/episodio-60.m3u8?token=prueba';
const japones = '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="ja",NAME="Japanese",DEFAULT=YES';
const latino = '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Español, Latino",LANGUAGE="es-419",DEFAULT=YES';
const subtitulos = '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="es-419",NAME="Latino",DEFAULT=YES';
const hls = (...pistas) => ['#EXTM3U', ...pistas, '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=1280x720,AUDIO="a"', 'video.m3u8'].join('\n');

// Simula el entorno de Nuvio TV. Ningún caso usa la red o reproduce vídeo.
function cargar(id, embeds, pistas = '', pagina = '') {
  const peticiones = [];
  const episodio = { _id: 'ep60', season_number: 1, episode_number: 60 };
  const serie = { _id: 'bc', type: 'tvshows', title: 'Black Clover' };
  function respuesta(ruta) {
    if (ruta.hostname === 'api.themoviedb.org') return { name: serie.title, original_language: 'ja' };
    if (ruta.hostname === 'video.test') return pistas;
    if (ruta.hostname === 'vimeus.com') return `<script type="text/json" id="data">${JSON.stringify({ embeds })}</script>`;
    if (ruta.pathname === '/search') {
      return pagina ? '<div class="popular-card"><div class="popular-card__title"><a href="/anime"><p>Black Clover</p></a></div></div>' : '';
    }
    if (ruta.pathname === '/anime') return '<a href="/black-clover-1x60">Temporada 1 Episodio 60</a>';
    if (ruta.pathname === '/black-clover-1x60') return pagina;
    if (ruta.pathname.endsWith('/search')) return { data: { posts: [serie] } };
    if (ruta.pathname.endsWith('/single')) return { data: { episode: episodio } };
    if (ruta.pathname.endsWith('/episodes')) return { data: [episodio] };
    if (ruta.pathname.endsWith('/episodes/list')) return { data: { posts: [episodio] } };
    if (ruta.pathname.endsWith('/player')) return { data: { embeds } };
    return '';
  }
  const contexto = vm.createContext({
    module: { exports: {} }, __cheerio_load: () => {}, atob,
    require(nombre) {
      assert.equal(nombre, 'crypto-js');
      return {};
    },
    async fetch(destino, opciones) {
      const ruta = new URL(destino);
      if (ruta.hostname === 'video.test') peticiones.push({ destino, headers: opciones.headers });
      const cuerpo = respuesta(ruta);
      return { ok: true, status: 200, text: async () => typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) };
    }
  });
  const archivo = path.join(__dirname, '..', 'providers', id + '.js');
  vm.runInContext(fs.readFileSync(archivo, 'utf8'), contexto, { filename: archivo });
  return { peticiones, ejecutar: () => contexto.module.exports.getStreams('123', 'tv', 1, 60) };
}

for (const id of proveedores) {
  test(id + ' no inventa doblaje al faltar el idioma ni al leer subtítulos latinos', async () => {
    const idiomas = [undefined, 'desconocido', 99, 'Subtítulos en español latino', 'JPN', 'es', 'Castellano', 'Latino'];
    const p = cargar(id, idiomas.map((lang, i) => ({ url: url + '?id=' + i, lang })));
    const resultados = await p.ejecutar();
    assert.equal(resultados.length, idiomas.length);
    const etiquetas = idiomas.map((_, i) => resultados.find((s) => s.url === url + '?id=' + i).language);
    assert.deepEqual(etiquetas, [
      'Audio: Sin confirmar', 'Audio: Sin confirmar', 'Audio: Sin confirmar',
      'Audio: Subtitulado', 'Audio: Japonés', 'Audio: Español', 'Audio: Castellano',
      'Audio: Sin confirmar'
    ]);
    assert.ok(!etiquetas.some((e) => /Audio:?\s+Latino\b/i.test(e)));
    assert.equal(p.peticiones.length, 0);
  });

  test(id + ' da prioridad a la pista japonesa sobre la etiqueta y los subtítulos latinos', async () => {
    const p = cargar(id, [{ url: lista, lang: 'Latino' }], hls(subtitulos, japones));
    const [s] = await p.ejecutar();
    assert.equal(s.language, 'Audio: Japonés');
    assert.equal(s.title, 'Black Clover - T1 E60');
    assert.match(s.size, /720p/);
    assert.equal(p.peticiones.length, 1);
    assert.equal(p.peticiones[0].headers.Referer, s.headers.Referer);
  });

  test(id + ' prefiere el latino declarado en la pista y consulta una vez cada lista', async () => {
    const p = cargar(id, [{ url, lang: 'Latino' }, { url: lista, lang: 'Sub' }, { url: lista }], hls(latino, japones.replace('YES', 'NO')));
    const resultados = await p.ejecutar();
    assert.equal(resultados.length, 2);
    assert.equal(resultados[0].url, lista);
    assert.equal(resultados[0].language, 'Audio: Latino');
    assert.equal(p.peticiones.length, 1);
  });
}

test('LaMovie no interpreta una pestaña activa como idioma ni confunde subtítulos con audio', async () => {
  const html = `<button class="tab" data-id="2" data-type="Latino"></button>
    <div class="lang-group active" data-id="1"><a data-video="${url}"></a></div>
    <div class="lang-group" data-id="2"><span class="lang-title">Subtitulado</span><a data-video="${url}?sub"></a></div>`;
  const resultados = await cargar('lamovie', [], '', html).ejecutar();
  assert.equal(resultados.length, 2);
  assert.equal(resultados.find((s) => s.url === url).language, 'Audio: Sin confirmar');
  assert.equal(resultados.find((s) => s.url.endsWith('?sub')).language, 'Audio: Subtitulado');
});

test('la pista latina secundaria no se anuncia como audio principal', async () => {
  const pistas = hls(japones, latino.replace('YES', 'NO'));
  const [s] = await cargar('hackstore', [{ url: lista, lang: 'Latino' }], pistas).ejecutar();
  assert.equal(s.language, 'Audio: Japonés · Latino disponible');
});

test('una lista sin datos de audio conserva el enlace y no activa el filtro latino', async () => {
  for (const pistas of ['', 'error', hls(subtitulos), hls(japones.replace('YES', 'NO'), latino.replace('YES', 'NO'))]) {
    const [s] = await cargar('allcalidad', [{ url: lista, lang: 'Latino' }], pistas).ejecutar();
    assert.equal(s.url, lista);
    assert.doesNotMatch(s.language, /Audio:?\s+Latino\b/i);
  }
});
