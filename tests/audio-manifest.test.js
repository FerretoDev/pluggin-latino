const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scrapers } = require('../manifest.json');

const raiz = path.join(__dirname, '..');
const modulo = fs.readFileSync(path.join(raiz, 'src/audio.js'), 'utf8').trimEnd();
const url = 'https://video.test/';
const ja = '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="ja",DEFAULT=YES,NAME="Japanese"';
const lat = '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="es-MX",DEFAULT=YES,NAME="Latino"';
const sub = '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="es-419",DEFAULT=YES,NAME="Latino"';
const lista = (...lineas) => ['#EXTM3U', ...lineas].join('\n');
const filtro = /\bAudio:?\s+Latino\b/i;

test('el manifiesto mantiene el conjunto completo de proveedores', () => {
  assert.equal(scrapers.length, 45);
  assert.equal(new Set(scrapers.map((s) => s.id)).size, 45);
  assert.equal(new Set(scrapers.map((s) => s.filename)).size, 45);
  assert.ok(scrapers.every((s) => s.enabled));
});

for (const { id, filename } of scrapers) {
  test(id + ' aplica el criterio de audio en la tarjeta de TV', async () => {
    const codigo = fs.readFileSync(path.join(raiz, filename), 'utf8');
    assert.ok(codigo.includes(modulo), 'Sincronizar con node scripts/sync-audio.js');
    const solicitudes = [];
    const contexto = vm.createContext({
      module: { exports: {} }, require: () => ({}), __cheerio_load: () => {},
      URL, URLSearchParams, atob, btoa, TextEncoder, TextDecoder,
      async fetch(destino) {
        solicitudes.push(destino);
        const contenido = destino === url + 'doblado.m3u8' ? lista(lat) : lista(ja, sub);
        return { ok: true, status: 200, text: async () => contenido };
      }
    });
    vm.runInContext(codigo, contexto, { filename, timeout: 3000 });
    assert.equal(typeof contexto.module.exports.getStreams, 'function');
    const entradas = ['original.m3u8', 'dudoso.mp4?lista=master.m3u8', 'doblado.m3u8'].map((file) => ({
      url: url + file, audio: 'Latino', language: 'Audio: Latino', headers: { Referer: 'https://sitio.test/' }
    }));
    // Cuatro proveedores generan las tarjetas directamente y los demás usan tarjeta().
    const fuente = typeof contexto.tarjeta === 'function' ? id : undefined;
    const resultados = await contexto.presentarConAudio(entradas, 'Black Clover', fuente);
    assert.equal(resultados[0].url, url + 'doblado.m3u8');
    assert.equal(resultados[0].language, 'Audio: Latino');
    assert.equal(resultados.find((s) => s.url.includes('original')).language, 'Audio: Japonés');
    assert.equal(resultados.find((s) => s.url.includes('dudoso')).language, 'Audio: Latino · Sin verificar');
    for (const s of resultados.slice(1)) {
      // No debe quedar un «Audio: Latino» verificado en el resto.
      assert.doesNotMatch(s.language || '', /Audio:?\s+Latino$/i);
      assert.equal(s.headers.Referer, 'https://sitio.test/');
    }
    assert.deepEqual(solicitudes.sort(), [url + 'doblado.m3u8', url + 'original.m3u8']);
  });
}

test('las pistas de subtítulos, los grupos contradictorios y el español genérico no confirman el doblaje', () => {
  const p = vm.createContext({});
  vm.runInContext(modulo, p);
  assert.equal(p.audioHls(lista(sub)), '');
  assert.equal(p.audioHls(lista(ja, sub)), 'Japonés');
  assert.equal(p.audioHls(lista(lat.replace('es-MX', 'es').replace('Latino', 'Spanish'))), 'Español');
  assert.equal(p.audioHls(lista(lat.replace('Latino', 'Japonés'))), 'Sin confirmar');
  assert.equal(p.audioHls(lista(lat.replace('es-MX', 'es-CR'))), 'Latino');
  assert.equal(p.audioHls(lista(lat, ja.replace('"a"', '"b"').replace('YES', 'NO'))), 'Varias pistas · Latino disponible');
});
