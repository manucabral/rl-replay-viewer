# RL Replay Viewer

Local 3D viewer for saved Rocket League `.replay` files. The app uses Vite,
React, WebAssembly and Three.js; files are read and processed entirely in the
browser and are never uploaded anywhere.

## Ejecutar

```powershell
npm install
npm run dev
```

Abrí la URL que muestre Vite y:

1. Arrastrá un `.replay`, o usá **Abrir replay**.
2. En Chrome/Edge, **Abrir carpeta** permite autorizar temporalmente:
   `C:\Users\nania\OneDrive\Documentos\My Games\Rocket League\TAGame\DemosEpic`
3. Elegí una repetición de la biblioteca local.

## Controles

- **Fluida**: 30 FPS, resolución adaptativa y menor consumo.
- **Máxima**: 30 FPS estables, DPR adaptativo de 0.65–1.0, sombras cercanas
  con apagado automático y LOD dinámico del estadio.
- El estadio agrupa geometrías compatibles para reducir draw calls sin alterar
  cancha, paredes ni arcos.
- Nametags adaptativos (6–15 Hz), culling de pads de boost y HUD circular de
  boost al seguir un jugador.
- Pads, medidores y estelas de boost usan amarillo de alta visibilidad incluso
  cuando el estadio o la exposición son oscuros.
- LOD de materiales conserva modelos y texturas, cambiando PBR por Lambert o
  Basic sólo cuando la carga lo exige.
- Las carrocerías locales compatibles usan materiales PBR agrupados: conservan
  texturas KTX2/ETC1S con mipmaps, comparten materiales idénticos entre autos y
  limitan la anisotropía para evitar copias y presión innecesaria de memoria.
  Los siete GLB optimizados pesan entre 40% y 73% menos que los originales y el
  transcodificador Basis queda limitado a un Worker para no competir con el
  procesamiento del replay.
- Una sonda de irradiancia esférica horneada aporta luz indirecta al estadio y
  a los autos dentro del shader PBR existente, sin geometría, shadow maps ni
  draw calls adicionales.
- Las sombras automáticas son una única capa de contacto instanciada para todos
  los autos y la pelota. El shadow map direccional más costoso sólo se activa
  si **Sombras: Activadas** se fuerza manualmente en ajustes avanzados.
- La pelota conserva su textura y ahora usa respuesta PBR con clearcoat donde
  el material lo admite. El césped ajusta color, rugosidad, reflexión, normal
  map y anisotropía sin añadir geometría ni un nuevo pase de render.
- Estelas de boost instanciadas con culling de cámara, sin activar el sistema
  pesado de partículas por auto.
- La cámara FOLLOW limpia overrides y usa FOV, distancia, altura, rigidez,
  transición y Ball Cam grabados en el replay.
- El buffer binario conserva también yaw, pitch y mirar-atrás por frame, por lo
  que FOLLOW reproduce el movimiento de cámara del jugador y no sólo su preset.
  Estos canales se aplican sobre la orientación original sin borrar el ángulo
  configurado y toman el estado Ball Cam efectivo, incluso con overrides.
- La corrección anticolisión conserva esa toma grabada, pero evita que la cámara
  cruce el auto seguido, el piso o el techo. Sólo interviene fuera de límites
  físicos extremos; las paredes transparentes no comprimen artificialmente la
  distancia de cámara.
- Un guard de flick detecta inversiones imposibles de azimut durante dodges y
  rotaciones aéreas. Limita únicamente ese frame anómalo, rota posición y
  orientación como una unidad y no interviene cuando Ball Cam está activa.
- Perfilador asíncrono muestra tiempo de CPU/GPU y clasifica el cuello de
  botella sin bloquear el render.
- La telemetría agrega FPS **1% low**, frames lentos y causa probable del último
  tirón: CPU, GPU, garbage collector o carga mixta.
- Modo **Auto** coordina DPR, materiales, estadio, sombras, nametags y culling
  con histéresis para evitar cambios constantes.
- **Calibración automática** mide cuatro ventanas de reproducción reales y
  guarda un perfil local por GPU, resolución y DPR durante 30 días. En la
  siguiente sesión arranca directamente con el equilibrio ya aprendido.
- La **caché de shaders** precalienta en tiempo ocioso las variantes PBR,
  Lambert y Basic para reducir los tirones al cambiar de LOD.
- Las trayectorias salen del Worker como un único buffer binario `Float32`,
  transferible y cacheable. El reproductor interpola directamente sobre ese
  buffer con cursores temporales, Hermite con control de sobreimpulso y SLERP,
  sin recrear vectores ni duplicar listas de frames durante cada reproducción.
- Panel avanzado persistente permite fijar DPR, sombras, materiales, estadio,
  nametags y estelas de boost, además de recalibrar el perfil del dispositivo.
- El panel de estadísticas se monta sólo cuando se abre, evitando trabajo
  permanente durante la reproducción.
- **Extremo**: 30 FPS, resolución mínima, sin sombras y autos simplificados.
- `Space`: reproducir o pausar.
- Flechas izquierda/derecha: retroceder o avanzar cinco segundos.
- `B`: cámara automática → pelota → auto.
- `F`: pantalla completa.
- `Escape`: oculta o recupera la biblioteca lateral para ampliar el replay.
- `D`: activa o desactiva el director automático de cámara.
- `1`, `2`, `3`: cámara orbital, órbita de pelota y seguir jugador.

La timeline permite saltar al evento anterior o siguiente y muestra goles,
asistencias, tiros, atajadas, demos y bookmarks. El panel **ANÁLISIS** incluye
una tabla por jugador, eventos, trayectorias opcionales de pelota y jugadores,
zonas de presión, tiros, posición media y un comparador A/B de intervalos.
La vista **MAPA** presenta posiciones 2D sincronizadas, posesión estimada y
heatmaps de equipos, pelota y presión. El Worker detecta recuperaciones, pases,
desafíos, centros y dobles commits con nivel de confianza. Los
nametags 3D muestran nombre, equipo y boost sobre cada auto visible. El HUD
oculta automáticamente telemetría, análisis y controles tras 2,8 segundos sin
actividad, y reaparece al mover el puntero.

La vista **TIMELINE** agrupa esas acciones en jugadas completas, pinta la
posesión por equipo, incluye miniaturas del campo y filtra por jugador o equipo.
El **INFORME** resume fortalezas, riesgos, momentos importantes, heatmaps y
recomendaciones estimadas para cada jugador. Todo se calcula localmente en el
Worker.

El **DIRECTOR AUTO** usa esas jugadas para realizar pocos cortes relevantes:
sigue la cámara grabada del protagonista en pases, centros y recuperaciones, y
usa un plano abierto en desafíos o entre jugadas. Cualquier cambio manual de
cámara, jugador o Ball Cam lo desactiva inmediatamente.

La pestaña **REVISIÓN** usa los contactos nativos del archivo para reconstruir
pases, desafíos y cambios de posesión. Cuando el replay sólo identifica el
equipo, el jugador se resuelve por posición y se conserva una confianza
explícita. También calcula roles de primer, segundo y último jugador, detecta
falta de último hombre y espaciado reducido. Cada hallazgo puede reproducirse
automáticamente a 0.5× o 1×, con director, pausa final y loop opcional.

## Verificación

```powershell
npm test
npm run build
npm run test:e2e
npm run validate:replays
npm run benchmark:motion
```

El test E2E con un archivo real es opcional:

```powershell
$env:RL_REPLAY_FIXTURE="C:\ruta\partida.replay"
npm run test:e2e
```

Para comprobar también la precarga y la persistencia del motor:

```powershell
$env:RL_REPLAY_FIXTURE_2="C:\ruta\otra-partida.replay"
npm run test:e2e
```

El validador usa `DemosEpic` como ruta predeterminada o acepta otra carpeta:

```powershell
npm run validate:replays -- "C:\otra\ruta"
```

`benchmark:motion` compara el JSON de frames con el buffer binario usando el
primer replay de `DemosEpic`, o acepta un archivo específico como argumento.

Los últimos tres replays procesados se guardan en IndexedDB. La caché es local,
versionada y limitada; si el navegador la rechaza o no tiene espacio, la carga
continúa normalmente sin caché. El render 3D se detiene cuando la reproducción
queda pausada y vuelve a activarse al mover la cámara, buscar un frame o cambiar
una opción.

La validación, decodificación, normalización y compactación de frames se ejecutan
en un Web Worker. El siguiente replay de la lista se precarga durante un período
ocioso y queda marcado como **LISTO**. Al seleccionarlo se reutilizan el motor,
el contexto WebGL y el mismo canvas. El estadio incluye pads de turbo grandes y
mini pads con su estado real de activación.

El panel **ENGINE TELEMETRY** muestra FPS reales y 1% low, tirones, escala
dinámica, resolución interna, nivel LOD, progreso de calibración, estado de la
caché de shaders y si el render está activo o en espera. **ANÁLISIS** y
**RENDER** son solapas exclusivas de una única sidebar derecha. El HUD usa un
marcador compacto y una consola de dos filas; eventos y diagnóstico detallado
quedan bajo demanda.
En **Fluida**, el LOD
ajusta la resolución cuando los FPS bajan sin reemplazar la silueta del auto.
Los proxies instanciados se reservan para el modo **Extremo**. Cuando los headers del archivo
lo permiten, el HUD también presenta nombre del replay, mapa, modo, tamaño de
equipos, fecha y temporada.

## Alcance

La reconstrucción reproduce posiciones, rotaciones, cámaras, boost y eventos.
Hay modelos propios para Octane, Fennec, Dominus, Breakout, Merc, Mantis y
X-Devil. Otras carrocerías conservan su nombre registrado pero se representan
con el modelo más cercano de su familia de hitbox. La tabla de estadísticas
indica **MODELO EXACTO**, la familia usada o el fallback de hitbox. Cosméticos, decal exacto,
audio original y todas las variantes de estadio quedan fuera de esta versión.

El software del reproductor se distribuye bajo MIT, pero la procedencia de cada
asset 3D no está documentada por separado. Este proyecto se mantiene para uso
local hasta completar esa revisión.
