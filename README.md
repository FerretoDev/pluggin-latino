# Addon Latam plugin
 
Ahora también tenemos plugin para Nuvio. Contenido en Español/Latino: películas,
series, anime y donghuas de distintos sitios.
 
[![Donar](https://img.shields.io/badge/❤-Donar-e50914?style=for-the-badge)](https://addonlatampagina.duckdns.org/donar.html)
[![JavaScript](https://img.shields.io/badge/JavaScript-Runtime-black?style=for-the-badge&logo=javascript&logoColor=white&color=F7DF1E)](https://developer.mozilla.org/docs/Web/JavaScript)
[![Nuvio](https://img.shields.io/badge/Nuvio-Plugin-black?style=for-the-badge&color=8A2BE2)](https://github.com/NuvioMedia/NuvioMobile)
 
- Página de "Addon Latam": https://addonlatampagina.duckdns.org
- Instalar "Addon Latam" desde Stremio Addons: https://stremio-addons.net/addons/addon-latam
- Nuestro sitio web de contenio: https://latam-stream.onrender.com

## Instalar en Nuvio

En **Ajustes → Plugins**, agrega la URL de este fork de
[Addon Latam](https://github.com/Droydr13/pluggin-latino).

```
https://raw.githubusercontent.com/FerretoDev/pluggin-latino/main
```

Si ya tienes este fork instalado, actualiza el repositorio en Nuvio.

## Cómo leer el idioma

Los 45 proveedores distinguen las pistas de audio de los subtítulos. La etiqueta
depende de los metadatos de la lista HLS. El complemento no escucha el vídeo.

| Etiqueta | Qué significa |
| --- | --- |
| **Audio: Latino** | La lista identifica el español latino como audio principal o único. |
| **Audio: Japonés · Latino disponible** | El japonés es la pista principal. Puedes elegir la pista latina en el reproductor. |
| **Audio: Sin confirmar** | Falta información o hay contradicciones. El enlace sigue disponible, incluso si es un MP4 con doblaje. |
| **Audio: Subtitulado** | El sitio anuncia subtítulos. El idioma de los subtítulos no acredita un doblaje. |

Cada proveedor coloca primero las pistas latinas identificadas. Nuvio decide
el orden entre proveedores y puede recordar otra pista. Para evitar que arranque
el primer resultado que responda, usa la selección por **coincidencia regex**
con `\bAudio:?\s+Latino\b`. Para escoger entre todas las fuentes, usa el modo manual.

En Nuvio TV, ve a **Configuración → Contenido y descubrimiento → Complementos**
y busca la opción que administra repositorios y proveedores. En **Repositorios**,
pulsa la flecha circular de **Addon Latam Plugin** y vuelve a abrir el episodio.

## Desarrollo

Nuvio descarga cada proveedor por separado. Para ajustar la detección de audio,
edita `src/audio.js` y ejecuta `node scripts/sync-audio.js` para incluirla en
los archivos del manifiesto. Comprueba los cambios con `node scripts/sync-audio.js --check`
y `node --test` en Node.js 20 o posterior. Las pruebas usan respuestas simuladas.

## Avisos conocidos

- **AnimeJL** y **EntrePeliculasYSeries** usan protección de Cloudflare;
  cuando el sitio pide verificación de navegador, Nuvio no puede pasarla y
  esos dos devuelven vacío hasta que el sitio deje de pedirla.
