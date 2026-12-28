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

## Audio de anime

AnimeAV1, AnimeJL, Henaojara, JKAnime, KatAnime, LatAnime, MonosChinos y TioAnime
buscan también fichas de doblaje. Cada proveedor muestra primero los enlaces
identificados como **Audio latino** y conserva los subtitulados. La disponibilidad
depende del episodio y de las etiquetas del sitio.

Nuvio puede agrupar los resultados por proveedor. Para que la reproducción
automática elija únicamente enlaces marcados como latinos, usa **Coincidencia
regex** con el patrón `Audio:?\s+Latino\b`. Si prefieres elegir el audio de
cada episodio, deja la selección manual.

Las pruebas se ejecutan con `node --test` en Node.js 20 o posterior. Usan
respuestas simuladas de los sitios y de TMDB.

## Avisos conocidos

- **AnimeJL** y **EntrePeliculasYSeries** usan protección de Cloudflare;
  cuando el sitio pide verificación de navegador, Nuvio no puede pasarla y
  esos dos devuelven vacío hasta que el sitio deje de pedirla.
