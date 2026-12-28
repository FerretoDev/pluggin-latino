// Nuvio descarga cada proveedor por separado. Mantener una sola fuente editable.
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.resolve(__dirname, '..');
const modulo = fs.readFileSync(path.join(raiz, 'src/audio.js'), 'utf8').trimEnd();
const inicio = '// Inicio de src/audio.js';
const fin = '// Fin de src/audio.js';
const bloque = [inicio, modulo, fin].join('\n');
const comprobar = process.argv.includes('--check');

for (const { filename } of require('../manifest.json').scrapers) {
  const archivo = path.join(raiz, filename);
  const codigo = fs.readFileSync(archivo, 'utf8');
  const a = codigo.indexOf(inicio);
  const b = codigo.indexOf(fin);
  if (a < 0 || b < a || a !== codigo.lastIndexOf(inicio) || b !== codigo.lastIndexOf(fin)) {
    throw new Error('Se requiere un único bloque de audio en ' + filename);
  }
  if (codigo.slice(a, b + fin.length) === bloque) continue;
  if (comprobar) {
    console.error('Bloque de audio desactualizado en ' + filename);
    process.exitCode = 1;
  } else {
    fs.writeFileSync(archivo, codigo.slice(0, a) + bloque + codigo.slice(b + fin.length));
  }
}
