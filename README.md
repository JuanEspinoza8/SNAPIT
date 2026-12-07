# SnapIt
Reportes ciudadanos sobre la vía pública con verificación, priorización de incidentes y recorridos peatonales accesibles. Trabajo Final — TUDW, FaI UNCo 2026.

## Estructura

| Carpeta   | Contenido                                                       |
|-----------|-----------------------------------------------------------------|
| `server/` | API (Express + TypeScript + Prisma)                             |
| `web/`    | Panel web (React + Tailwind)                                    |
| `mobile/` | App (Flutter)                                                   |
| `db/`     | `schema.sql` y `DICCIONARIO.md` de la entrega del 19/09, con los cambios acordados después (ver CONTRIBUTING.md); en `datos/`, las respuestas de OpenStreetMap que cargan los scripts |
| `docs/`   | Documentación del proyecto                                      |

## Levantar la base de datos

Requisitos: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Copiar las variables de entorno:
   ```bash
   cp .env.example .env
   ```
   Completar `JWT_SECRET`, que viene vacío: el comando para generarlo está en el mismo archivo. Sin ese valor, `docker compose` no levanta ni la base.

   Si cambiás la clave, el usuario, la base o el puerto, cambialos también en `DATABASE_URL` y `TEST_DATABASE_URL`, que los repiten. La clave se fija la primera vez que se crea la base: si ya la levantaste, cambiarla en `.env` no alcanza y hay que empezar de cero con `docker compose down -v` (se borran los datos).
2. Levantar la base:
   ```bash
   docker compose up -d db
   ```
3. Esperar a que figure `(healthy)`:
   ```bash
   docker compose ps
   ```
4. Verificar PostGIS y pgRouting. La imagen los trae instalados, pero las extensiones las activa la migración inicial (`npx prisma migrate deploy` o el contenedor del servidor al arrancar, ver [Servidor](#servidor-server)). Después de correrla:
   ```bash
   docker compose exec db psql -U snapit -d snapit -c "SELECT postgis_version(), pgr_version();"
   ```
   Para probar la base sola, antes de la migración, se pueden activar a mano:
   ```bash
   docker compose exec db psql -U snapit -d snapit -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgrouting;"
   ```
   Los comandos usan el usuario y la base de `.env.example`; si los cambiaste, reemplazalos.

La base usa la imagen `pgrouting/pgrouting:16-3.5-3.8` (PostgreSQL 16 + PostGIS 3.5 + pgRouting 3.8) y guarda los datos en el volumen `db_data`. Solo acepta conexiones desde la misma PC. Para borrarla y empezar de cero: `docker compose down -v`.

## Servidor (`server/`)

Requisitos: Node 22 (ver `.nvmrc`) y la base levantada.

```bash
cd server
npm install                 # también genera el cliente de Prisma
npx prisma migrate deploy   # crea las tablas en la base de desarrollo
npm run semilla             # catálogo, parámetros, zona piloto y usuarios de prueba
npm run dev                 # http://localhost:3000/api/salud
```

La semilla se puede correr las veces que haga falta: no duplica nada y **solo agrega lo que falta**. El organismo, las áreas, las categorías, los perfiles, la matriz y los valores de los parámetros que ya existen no se tocan, así no se pierde lo que ajustó el administrador (los valores iniciales están en [`docs/calculos.md`](docs/calculos.md)). Las zonas piloto y los usuarios de prueba sí vuelven a como están en el repo. Toma la base de `DATABASE_URL`. La zona piloto sale de `db/datos/zona-piloto.geojson`: si el polígono no es válido (por ejemplo, si se cruza a sí mismo), la semilla no carga nada y dice por qué.

Usuarios de prueba, todos con la misma clave, que la semilla muestra al terminar. Con `NODE_ENV=production` no se cargan: se cargan solo el catálogo y los parámetros.

| Rol | Correo |
|---|---|
| Administrador | `admin@snapit.test` |
| Operador (sin área: ve todo el organismo) | `operador@snapit.test` |
| Vecinos | `vecino1@snapit.test`, `vecino2@snapit.test`, `vecino3@snapit.test` |

Además, siempre (también en producción) carga el usuario de **SnapIt** (`sistema@snapit.invalid`), con el que el sistema firma sus comentarios, por ejemplo el agradecimiento al publicar un reporte. Nadie inicia sesión con él: su clave es aleatoria, y el servidor no deja ingresar ni pedir la clave con su correo (`.invalid` es un dominio reservado, al que no llega ningún correo).

> **Nunca uses `prisma migrate dev` ni `prisma db push`.** El modelo está congelado: `0_init` es el `db/schema.sql` entregado y cada cambio acordado con el grupo va en una migración escrita a mano (ver [CONTRIBUTING.md](CONTRIBUTING.md)). `schema.prisma` no puede expresar los índices GIST ni los nombres de las restricciones, así que esos comandos generan una migración que borra los índices espaciales y renombra las claves del modelo entregado. Para aplicar migraciones, solo `prisma migrate deploy`.

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor con recarga automática |
| `npm run semilla` | Agrega lo que falte del catálogo y los parámetros, y carga o restaura la zona piloto y los usuarios de prueba (estos, fuera de producción) |
| `npm run fotos:comprimir` | Pasa a WebP las fotos guardadas antes de que se guardaran así (con `-- --probar`, solo cuenta cuánto se ahorraría). En Docker: `docker compose exec server node dist/tareas/comprimirFotos.js` |
| `npm run demo:reportes -- <carpeta>` | Carga como reportes de vecinos las fotos de una carpeta, según su `demo.json` (ver «Reportes para la demo») |
| `npm run demo:quitar -- <carpeta>` | Saca lo que cargó ese `demo.json`: los reportes de sus `vecinos`, con sus fotos, comentarios y me gusta, y los incidentes que quedan vacíos |
| `npm run semilla:social` | Solo en desarrollo: suma cinco vecinos de ejemplo (`vecino4..8@snapit.test`, misma clave) y les reparte likes y comentarios sobre los incidentes que ya hay. Se puede correr varias veces: no duplica nada |
| `npm run importar:puntos` | Carga los puntos de interés de Neuquén desde OpenStreetMap (ver «Puntos de interés») |
| `npm run importar:red` | Carga la red peatonal de la zona piloto desde OpenStreetMap (ver «Red peatonal») |
| `npm run vincular:incidentes` | Recalcula qué tramos de la red obstruye cada incidente (ver «Red peatonal») |
| `npm run tarea:prioridad` | Corre ya el recálculo diario de prioridad, que el servidor hace solo a las 03:00 y al arrancar |
| `npm run tarea:caducidad` | Corre ya la caducidad diaria de los incidentes temporales vencidos, que el servidor hace sola a las 03:00 y al arrancar |
| `npm test` | Tests con Vitest contra la base `snapit_test` (se crea sola) |
| `npm run lint` | ESLint |
| `npm run format` | Formatea con Prettier |
| `npm run build` / `npm start` | Compila a `dist/` y lo ejecuta |

Para levantar el servidor en Docker junto con la base: `docker compose up -d --build`. Al arrancar, el contenedor aplica las migraciones pendientes, así que no hace falta Node en la PC. El contenedor y `npm run dev` usan el mismo puerto: si uno está levantado, el otro no arranca y avisa que el puerto está ocupado.

La semilla también se corre dentro del contenedor. Como corre con `NODE_ENV=production`, carga el catálogo, los parámetros y la zona piloto sin los usuarios de prueba; para sumarlos en desarrollo, agregá `-e NODE_ENV=development`. La imagen se arma solo con `server/`: `docker-compose.yml` le monta `db/datos/` (solo lectura) para que la semilla encuentre el polígono.

```bash
docker compose exec server node dist/semilla/index.js
docker compose exec -e NODE_ENV=development server node dist/semilla/index.js
```

El recálculo diario de prioridad y la caducidad diaria también:

```bash
docker compose exec server node dist/tareas/recalcularPrioridad.js
docker compose exec server node dist/tareas/caducarVencidos.js
```

### Reportes para la demo

Para mostrar la verificación con IA conviene tener pendientes variados. `npm run demo:reportes -- <carpeta>` carga como reportes de vecinos las fotos de una carpeta, según un `demo.json` que va en la misma carpeta:

```json
[
  { "foto": "bache.jpg", "categoria": "Pozo en la calzada", "gravedad": "GRAVE" },
  { "foto": "bache-de-whatsapp.jpg", "categoria": "Pozo en la calzada", "gravedad": "GRAVE", "lat": -38.9512, "lon": -68.0588 },
  { "foto": "perro.jpg", "categoria": "Vereda rota", "gravedad": "LEVE", "vecino": "vecino2@snapit.test" },
  { "foto": "luminaria.jpg", "categoria": "Pozo en la calzada", "gravedad": "MODERADA", "descripcion": "Frente a la plaza" }
]
```

- `categoria` es el nombre de una categoría activa (sin importar mayúsculas) y `gravedad`, `LEVE`, `MODERADA` o `GRAVE`.
- `vecino` es opcional: sin él se reparten entre `vecino1..3@snapit.test`, así que hace falta haber corrido `npm run semilla`.
- El punto sale de `lat` y `lon`, si están; si no, del EXIF de la foto, como en la web y la app; si tampoco trae, uno en el centro de Neuquén (uno por cuadra, para que no se agrupen).
- Los reportes entran como cualquier otro: pendientes, con sus controles y agrupados. Después se procesan con la IA desde `/revision`.
- **Un hecho de días anteriores** (para mostrar que lo de un día ya pasó y se consulta eligiendo ese día en el mapa): `haceDias` (0 a 7) y `hora` (`HH:MM`, de Argentina; sin ella, las 12) ponen la fecha del reporte, y `publicado: true` lo verifica un administrador al cargarlo, sin pasar por la IA. El incidente toma la fecha de su primer reporte, vence a los días de su categoría contados desde ahí y, si ya venció, queda caducado: fuera del mapa de hoy, visible en el de ese día. Los reportes de un mismo día se agrupan entre sí antes de llevarlos a su fecha.

```json
[
  { "foto": "incendio-1.jpg", "categoria": "Incendio", "gravedad": "GRAVE", "lat": -38.9705, "lon": -68.0802, "haceDias": 2, "hora": "18:30", "publicado": true },
  { "foto": "incendio-2.jpg", "categoria": "Incendio", "gravedad": "GRAVE", "lat": -38.9708, "lon": -68.0797, "haceDias": 2, "hora": "18:45", "publicado": true },
  { "foto": "choque.jpg", "categoria": "Choque o accidente de tránsito", "gravedad": "MODERADA", "lat": -38.9512, "lon": -68.0588, "publicado": true }
]
```

- **Un hecho que está pasando** (el incendio de la exposición): `haceMinutos` pone el reporte a esa cantidad de minutos antes de cargarlo, sea la hora que sea, así se carga un rato antes de presentar. No se combina con `haceDias` ni con `hora`.
- `exifDelReporte: true` reescribe el EXIF de la foto con la fecha y el punto del reporte (y la pasa a JPEG): para fotos sin EXIF o de otro día, que si no los controles darían por viejas o lejos.
- **Vecinos propios:** en lugar de una lista, el `demo.json` puede ser `{ "vecinos": [...], "reportes": [...] }`. Cada vecino (`email` y `nombre`) se crea si no existe, con el correo confirmado y la clave de `CLAVE_USUARIOS_DEMO` (en desarrollo, sin ella, la de prueba; en producción es obligatoria).
- **Lo que hicieron otros:** `comentarios` (`vecino`, `texto` y `despuesMin`, los minutos después del reporte) y `meGusta` (los correos de quienes le dieron me gusta; el autor no cuenta). Nunca quedan en el futuro.
- Para agruparse solas en un solo incidente, fotos distintas tienen que estar a menos de unos 12 m del primer reporte (ver «Agrupación» en `docs/calculos.md`). Una sacada de lejos (desde un edificio, a unas cuadras) queda en su lugar con `unirA`: la foto, del mismo `demo.json` y día, de cuyo incidente es el mismo problema. Un administrador une los dos incidentes, como desde la bandeja: el mapa muestra uno solo y sus publicaciones suman las de todos.
- **`vigencia`** le gana a la de la categoría: `"fija"` deja el incidente permanente, así no vence aunque la categoría dure un día (sigue en el mapa de hoy hasta que se quite la demo); `"vencida"` lo hace vencer al terminar el día del reporte, así solo se ve eligiendo ese día en el mapa (por ejemplo, `haceDias: 1` con `"vencida"` aparece solo en «Ayer»). Los días son relativos al momento de la carga.
- Para volver a cargarlo (por ejemplo, el día de la exposición, así vuelve a estar pasando): `npm run demo:quitar -- <carpeta>` y otra vez `npm run demo:reportes -- <carpeta>`.
- En desarrollo con Docker, el seeder corre en la PC y guarda las fotos en `server/fotos`; el servidor del contenedor las busca en su volumen: `docker cp server/fotos/. snapit-server:/app/fotos`. Contra Supabase (`FOTOS_ALMACEN=supabase`) no hace falta.

```json
{
  "vecinos": [{ "email": "lucia@snapit.test", "nombre": "Lucía Ferreyra" }, { "email": "marcos@snapit.test", "nombre": "Marcos Paredes" }],
  "reportes": [
    {
      "foto": "humo.jpg", "categoria": "Incendio", "gravedad": "GRAVE", "vecino": "lucia@snapit.test",
      "lat": -38.954577, "lon": -68.095498, "haceMinutos": 90, "publicado": true, "exifDelReporte": true,
      "comentarios": [{ "vecino": "marcos@snapit.test", "texto": "Se ve desde la ruta", "despuesMin": 10 }],
      "meGusta": ["marcos@snapit.test"]
    }
  ]
}
```

Un juego útil: una foto real con GPS (se publica), la misma foto del problema reenviada por WhatsApp sin GPS y con el punto del primero (se publica corroborada), una foto que no es de la calle (va a desestimados) y una con la categoría equivocada (queda para revisar).

### Correos en desarrollo

Los correos de confirmación y de recuperación de clave van a [Mailpit](https://mailpit.axllent.org/), que los atrapa sin mandarlos a ninguna casilla real. Se levanta solo con `docker compose up -d --build`; para usarlo con `npm run dev`:

```bash
docker compose up -d mailpit
```

Los correos se ven en http://localhost:8025. Si tu `.env` es anterior a la #7, copiale el bloque «Correos» de `.env.example`: sin esas variables el servidor no arranca y `docker compose` no levanta.

### IA

Por ahora la IA es Claude, por la API de Anthropic: lo decidió el grupo en lugar de la cadena Gemini + Pollinations que estaba prevista. Si Claude no funciona, se vuelve a Gemini + Pollinations (#56). Todo pasa por `servicioIa.consultar` (`src/modulos/ia/servicio.ts`), así que cambiar de proveedor es reemplazar ese módulo.

| Variable | Qué hace |
|---|---|
| `ANTHROPIC_API_KEY` | Clave de la API. Cada llamada se cobra. Sin clave el servidor arranca igual y las consultas responden 503 `IA_NO_DISPONIBLE`. |
| `IA_MODELO` | Modelo para todas las consultas (`claude-haiku-5-5` por defecto). |
| `IA_TIMEOUT_MS` | Tiempo máximo de cada consulta, con el reintento incluido (30000 por defecto). |

Cada consulta, salga bien o mal, queda en `registro_ia`. Los tests simulan la API: no hace falta clave y no se gasta.

### Avisos push

Los avisos al celular (F10) salen por Firebase Cloud Messaging, con `firebase-admin` (`src/modulos/avisos/fcm.ts`). Hace falta el archivo de la cuenta de servicio del proyecto de Firebase: en la consola, *Configuración del proyecto › Cuentas de servicio › Generar nueva clave privada*.

1. Guardalo como `server/secretos/firebase.json`. La carpeta no se versiona.
2. En el `.env`: `FIREBASE_CREDENCIALES=secretos/firebase.json`. La ruta es relativa a `server/`, y la misma sirve en Docker, que monta esa carpeta de solo lectura.

Sin el archivo el servidor arranca igual: los avisos se guardan y se ven en la lista de la app, pero no llegan al celular (queda un aviso en el log). Los tests simulan FCM.

### Puntos de interés

Estar cerca de una escuela, un centro de salud, una parada o un edificio público suma prioridad (F07). Esos lugares se cargan en `punto_interes` desde OpenStreetMap, con [Overpass](https://overpass-api.de/), dentro del límite del Municipio de Neuquén:

```bash
npm run importar:puntos                    # descarga de Overpass, guarda la respuesta y la carga
npm run importar:puntos -- --sin-conexion  # carga la respuesta guardada, sin usar la red
```

| Tipo | Etiquetas de OSM |
|---|---|
| `ESCUELA` | `amenity=school`, `amenity=kindergarten` |
| `CENTRO_SALUD` | `amenity=hospital`, `amenity=clinic`, `amenity=doctors` |
| `PARADA_TRANSPORTE` | `highway=bus_stop` |
| `EDIFICIO_PUBLICO` | `amenity=townhall`, `office=government` |

- La respuesta queda en `db/datos/puntos-interes-neuquen.json` y se versiona: así cualquiera carga los mismos puntos sin conexión.
- Se puede correr las veces que haga falta: un punto que ya está (mismo `osm_id`) se actualiza en vez de duplicarse. Los que desaparecieron de OSM no se borran; el script avisa cuántos son.
- Al terminar muestra cuántos puntos de cada tipo cargó (nuevos y actualizados) y cuáles descartó y por qué. Los lugares sin nombre en OSM se guardan con el de su tipo («Escuela», «Parada de colectivo»…).
- El servicio público de Overpass se satura seguido (responde 429, 502 o 504). Si falla, la respuesta guardada no se toca: probá en unos minutos o usá `--sin-conexion`.
- Toma la base de `DATABASE_URL` y Overpass de `OVERPASS_URL`, y como el servidor necesita el `.env` completo. No corre dentro del contenedor, porque la imagen no tiene `db/datos/`: para cargar otra base, correlo desde la PC con `DATABASE_URL` apuntando a ella.

### Red peatonal

Los recorridos (F11) se calculan sobre la red de veredas, cruces y calles de la zona piloto, que se carga en `nodo_peatonal` y `tramo_peatonal` desde OpenStreetMap con Overpass:

```bash
npm run importar:red                    # descarga de Overpass, guarda la respuesta y la carga
npm run importar:red -- --sin-conexion  # carga la respuesta guardada, sin usar la red
```

- Trae los caminos que tocan las zonas activas de `zona_piloto`, que carga la semilla. Sin ninguna, no corre.
- La respuesta queda en `db/datos/red-zona-piloto.json` y se versiona. Si cambiás el polígono de la zona, corré el comando con conexión para bajarla de nuevo.
- Antes de cargarla aplica las correcciones del relevamiento de la zona piloto (`db/datos/relevamiento-zona-piloto.json`): rampas, superficie y ancho de las cuadras, piso podotáctil de las esquinas, caminos que se quitan y uniones que se agregan. Si el archivo tiene un error, no toca la base y dice qué está mal.
- Cada corrida reemplaza la red entera, en una sola transacción: con la misma respuesta deja exactamente la misma red, y si algo falla queda la anterior. En la misma transacción vuelve a vincular cada incidente con los tramos que obstruye (`incidente_tramo`).
- Al terminar muestra cuántos nodos y tramos cargó, qué corrigió el relevamiento y qué no pudo ubicar, en cuántos pedazos quedó la red (componentes conexos, con un link a OSM para ubicar cada uno) y qué caminos descartó y por qué.
- Qué caminos entran y cómo se traducen las etiquetas de OSM a columnas: «Red peatonal» en [`docs/calculos.md`](docs/calculos.md).
- Igual que `importar:puntos`, toma `DATABASE_URL` y `OVERPASS_URL` y no corre dentro del contenedor.

Para recalcular los vínculos sin tocar la red, por ejemplo después de cambiar `ruteo.radio_obstruccion_m` o una zona piloto, o para los incidentes cargados antes de la #103:

```bash
npm run vincular:incidentes
```

Qué tramos obstruye cada incidente: «Vínculo entre incidentes y tramos» en [`docs/calculos.md`](docs/calculos.md). Los dos comandos leen los parámetros del sistema, así que, como el servidor, necesitan el `.env` completo.

Los datos son © colaboradores de OpenStreetMap, con licencia [ODbL](https://opendatacommons.org/licenses/odbl/).

### Estructura

```
src/
  config/        env (validado con zod) y logger
  compartido/    prisma, errores, correo y middlewares comunes
  semilla/       datos iniciales (npm run semilla)
  modulos/
    <modulo>/
      rutas.ts        endpoints y validación de la entrada
      controlador.ts  traduce la petición HTTP a llamadas al servicio
      servicio.ts     reglas de negocio
      repositorio.ts  acceso a la base (Prisma / SQL)
      calculo.ts      funciones puras (puntajes, distancias), fáciles de testear
```

Cada módulo crea solo los archivos que necesita. Las convenciones de la API están en [`docs/api.md`](docs/api.md).

## Panel web (`web/`)

Requisitos: Node 22 (ver `.nvmrc`). En desarrollo la web llama a `/api` y el proxy de Vite la lleva al servidor, así que este tiene que estar levantado también.

```bash
cd web
npm install
npm run dev                 # http://localhost:5173
```

El servidor no habilita CORS (ver [`docs/api.md`](docs/api.md)): la web siempre habla con la API por el mismo origen, en desarrollo a través del proxy de Vite y en la demo a través de nginx.

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo con recarga automática |
| `npm test` | Tests con Vitest y Testing Library |
| `npm run lint` | ESLint |
| `npm run format` | Formatea con Prettier |
| `npm run build` | Compila a `dist/` |

### Variables

Van en `web/.env` (no se versiona). La única pantalla de esta base es la de salud, que consume `GET /api/salud` real o simulada según la variable:

| Variable | Qué hace |
|---|---|
| `VITE_API_URL` | URL de la API, terminada en `/api`. Por defecto `/api`, que en desarrollo usa el proxy de Vite y en la demo nginx. |
| `VITE_MSW=1` | Simula la API con MSW (`src/compartido/red/mocks`) mientras el servidor no tenga los endpoints. Sin la variable, se llama al servidor real. Solo funciona con `npm run dev`: el build de producción la ignora. |

El worker de MSW (`public/mockServiceWorker.js`) está versionado. Si se actualiza MSW, se regenera con `npx msw init public`.

### Docker

```bash
docker build -t snapit-web ./web
```

La imagen final es nginx: sirve `dist/` y reenvía `/api` al servidor (por defecto `http://server:3000`; se cambia con `API_UPSTREAM` al correr el contenedor). Si el servidor no está, la web arranca igual y `/api` responde 502 hasta que aparezca.

### Estructura

```
src/
  config/        URL de la API y modo de simulación
  compartido/
    catalogo/    categorías activas, que usan el mapa y el formulario de reporte
    componentes/ layout con encabezado y pie, rutas y aviso de error
    red/         cliente (token, renovación de la sesión ante un 401, errores), contexto y mocks de MSW
    tema/        colores, tipografía y tamaños de texto del sistema de diseño (Tailwind v4)
  funcionalidades/
    <funcionalidad>/ pantallas y hooks de cada funcionalidad
```

## App (`mobile/`)

Requisitos: Flutter 3.44 o más nuevo (Dart 3.12) con el SDK de Android, y un emulador o un celular con depuración USB. El servidor tiene que estar levantado.

```bash
cd mobile
flutter pub get
flutter run                 # en el emulador, contra http://10.0.2.2:3000/api
```

La URL de la API se pasa al compilar, sin tocar código:

```bash
flutter run --dart-define=API_URL=http://192.168.0.10:3000/api
```

- Por defecto es `http://10.0.2.2:3000/api`: `10.0.2.2` es la PC vista desde el emulador de Android.
- En un celular conectado a la misma red va la IP de la PC. Si no responde, revisá que el firewall de Windows deje pasar el puerto 3000.
- Termina en `/api`, igual que `VITE_API_URL`.

| Comando | Qué hace |
|---|---|
| `flutter analyze` | Lint con `flutter_lints` |
| `flutter test` | Tests |
| `dart format lib test` | Formatea |

### Estructura

```
lib/
  config/            URL de la API (--dart-define)
  compartido/
    tema/            colores, textos y espaciado del sistema de diseño
    rutas/           go_router
    red/             cliente dio, token y renovación de la sesión, errores de la API
    sesion/          tokens en almacenamiento seguro, usuario y estado de la sesión
    errores/         aviso y recuadro con el mensaje del error
    formato/         fechas para mostrar y para la API
    mapa/            fondo de OpenStreetMap que usan todos los mapas
  funcionalidades/
    cuenta/          arranque, ingreso, registro y «Olvidé mi clave»
    avisos/          avisos push: servicio de FCM, lista y detalle
    principal/       pantalla con el menú según el rol
    mapa/            mapa público: agrupación, filtros, ficha y ubicación
    reportar/        cargar un reporte: borrador, foto, punto y envío
    recorrido/       recorrido accesible: zona piloto, origen, destino y perfil
    <funcionalidad>/ pantallas, providers y repositorios de cada funcionalidad
```

### Sesión

- Al abrir, si hay una sesión guardada, la app pide `GET /auth/yo` y entra directo; si el acceso venció, el interceptor lo renueva antes. Si la renovación se rechaza, va al ingreso. Sin conexión, muestra el aviso y un botón para reintentar, sin pedir la clave.
- Si la renovación se rechaza mientras se usa la app, vuelve sola al ingreso.
- Confirmar el correo y elegir una clave nueva se hacen desde el enlace del correo, en la web. Hasta que la web tenga esas páginas (#9), para probar la app se confirma a mano con el token del enlace que llega a Mailpit (http://localhost:8025):
  ```bash
  curl -X POST http://localhost:3000/api/auth/confirmar-correo -H "Content-Type: application/json" -d '{"token":"<token del enlace>"}'
  ```

### Avisos push

- La app usa `firebase_messaging` contra el proyecto de Firebase del servidor (el mismo de [`docs/api.md`](docs/api.md#avisos-al-vecino)). No se crea otro proyecto y no hace falta SHA-1.
- El `google-services.json` de la app es el mismo para todos: se baja de la consola de Firebase (Configuración del proyecto › la app de Android) con una cuenta de Editor y se guarda en `mobile/android/app/google-services.json`. No se versiona. En el repo queda `mobile/android/app/google-services.json.example` con la forma que tiene. Lo que es de cada uno es la clave del servidor (`FIREBASE_CREDENCIALES`).
- No se usa `flutterfire configure`: la app toma la configuración de Android de `google-services.json`. Si igual se corre, hay que elegir el proyecto existente, y `lib/firebase_options.dart` tampoco se versiona (está en el `.gitignore`).
- Sin el archivo la app compila y funciona igual: Firebase no inicializa, los avisos quedan guardados en el servidor y se ven en la lista, pero no llegan al celular. Por eso la CI no necesita el archivo real.
- Al ingresar, y cada vez que FCM renueva el token, la app hace `POST /api/dispositivos` con `{ tokenPush, plataforma: "ANDROID" }`. Al salir, manda el mismo `tokenPush` en `POST /api/auth/salir` para dar de baja el celular. El servidor espera el token de FCM (`getToken`), no el id de instalación.
- En Android 13 o superior se explica para qué son los avisos y recién ahí se pide el permiso del sistema. El servidor no manda un canal propio: se usa el de por defecto.
- Los avisos llegan con la app abierta (se muestran dentro de la app), en segundo plano o cerrada (los muestra Android). Tocar uno abre la ficha del incidente; si no es de un incidente, abre la lista. La lista sale de `GET /api/notificaciones` y se marca leída con `POST /api/notificaciones/:id/leida`.
- Qué avisos recibe cada vecino se elige en «Avisos y zonas» (desde la cuenta o desde la lista): el interruptor general, las categorías y las zonas habituales, con el centro y el radio en el mapa. Ahí también se ve si el teléfono tiene los avisos apagados. El botón «Seguir» está en la ficha del incidente, y el perfil de movilidad por defecto, en la cuenta.
- Para probar sin el servidor: correr la app en un celular real con la configuración de Firebase y, en la consola, *Messaging › Crear campaña › Enviar mensaje de prueba* con el token del celular. En modo debug el token queda en el log con el nombre `avisos`.

### Mapa

- Se ve sin sesión, con «Ver el mapa sin ingresar» desde el ingreso. Con sesión está en la pantalla principal.
- Usa `flutter_map` con las teselas de OpenStreetMap, así que necesita internet además del servidor.
- Al abrirlo pide la ubicación; Android deja elegir entre precisa y aproximada. Si se da el permiso se centra ahí (con la aproximada, Android la corre hasta un par de kilómetros); si no, en Neuquén. En el emulador, la ubicación se simula desde *Extended controls → Location*.

### Reportar

- Solo para vecinos, en la pestaña «Reportar». La foto se saca con la app de cámara del teléfono (SnapIt no pide el permiso de cámara) o se elige de la galería, y se manda el archivo original, sin achicar ni recomprimir: el servidor lee su EXIF y recién ahí lo convierte a WebP.
- El punto sale, en este orden, de: lo que el vecino eligió en el mapa; la ubicación que trae la foto en su EXIF (donde se sacó, aunque el vecino reporte después desde otro lado); o una lectura nueva del GPS, nunca la última conocida. El GPS no pisa el punto de la foto, y la foto no pisa uno elegido en el mapa. Sin permiso o con la ubicación apagada, y sin ubicación en la foto, no se puede enviar, y la pantalla dice qué hacer. «Mover el punto» abre un mapa donde el punto es el centro: se arrastra el mapa, no el pin. En Android 10 o más, la galería puede entregar la foto sin su ubicación si la app no tiene el permiso de leerla (ACCESS_MEDIA_LOCATION): entonces queda el GPS.
- Lo cargado vive en un borrador (`reporteEnCursoProvider`) que se manda con `RepositorioReportes`. Si el envío falla, sigue en pantalla y el reintento manda la misma fecha de registro. Al salir de la cuenta, se descarta.
- En el emulador, la cámara muestra una escena virtual y la ubicación se fija en *Extended controls → Location* (o con `adb emu geo fix <lon> <lat>`).

### Recorrido accesible

- Solo para vecinos, en la pestaña «Recorrido». El mapa muestra la zona piloto con borde gris: los recorridos se calculan solo adentro.
- El origen sale de la ubicación actual, de un punto marcado en el mapa o de una dirección buscada (`GET /geocodificacion`, al tocar «Buscar»); el destino, de las dos últimas.
- El perfil arranca en el del usuario (`perfilMovilidadId`); si no eligió ninguno, la pantalla pide elegirlo. Cambiar el perfil vuelve a pedir el recorrido (`recorridoProvider`, una consulta por origen, destino y perfil).
- Si un punto queda fuera de la zona o no hay camino, se muestra el mensaje del servidor. Cómo se calcula: «Recorrido accesible» en [`docs/calculos.md`](docs/calculos.md).

### Gestión de estado: Riverpod

Elegimos Riverpod en lugar de Provider porque sus providers no dependen del árbol de widgets: el cliente HTTP, la sesión y las rutas se leen sin `BuildContext`, y en los tests cualquier pieza se reemplaza con `overrides`. Se usa sin generación de código. Riverpod reintenta por su cuenta los providers que fallan; en la app eso está apagado (`retry` en `main.dart`) para que el error se muestre y el usuario decida si reintentar.

## Demo publicada

La demo para los cortes y la defensa (#118) corre en servicios gratuitos, separados:

| Pieza | Dónde | Configuración |
|---|---|---|
| Web | Vercel | `web/vercel.json`: reenvía `/api` al servidor (la API no habilita CORS) y manda cualquier otra ruta a `index.html` |
| Servidor | Render | `render.yaml`: el mismo `server/Dockerfile`, que aplica las migraciones al arrancar |
| Base y fotos | Supabase | PostgreSQL con PostGIS y pgRouting, y un bucket privado para las fotos (`FOTOS_ALMACEN=supabase`) |
| Despierto | UptimeRobot | Un pedido a `/api/salud` cada 5 minutos |

La web está en https://snapit-pi.vercel.app y la API en https://snapit-api-9wz7.onrender.com/api. La app va directo a Render, sin pasar por Vercel.

### Actualizarla

Se actualiza sola: cada merge a `main` que toca `server/` vuelve a publicar el servidor, que aplica las migraciones pendientes al arrancar, y cada uno que toca `web/` vuelve a publicar la web. Para publicarla a mano, por ejemplo si un merge no se publicó:

```bash
gh workflow run demo.yml
```

La semilla no se corre sola. Si un PR agrega categorías, perfiles o parámetros, se corre a mano (paso 4): agrega lo nuevo y no toca lo que ajustó el administrador. Si un PR cambia el valor de algo que ya existe, la semilla no lo aplica: se cambia desde la administración.

### Armarla desde cero

1. **Supabase.** Un proyecto en la región East US (North Virginia), cerca de Render.
   - Antes de la primera migración, en el SQL Editor:
     ```sql
     create extension if not exists postgis with schema extensions;
     create extension if not exists pgrouting with schema extensions;
     ```
     Así `0_init` no las crea en `public`, donde quedarían expuestas, y no hay que tocar ninguna migración: su `CREATE EXTENSION IF NOT EXISTS` no hace nada si ya están.
   - Apagar la Data API (Integrations › Data API). El servidor habla directo con la base; con la Data API prendida, las tablas sin RLS se podrían leer y escribir con la clave pública.
   - En Storage, un bucket **privado** `fotos`, con límite de 20 MB y tipos `image/jpeg` e `image/png`.
   - La `DATABASE_URL` es la del *session pooler* (Connect › Session pooler, puerto 5432) con `?connection_limit=5` al final: Render no sale por IPv6, que es lo que pide la conexión directa, y el pooler gratuito admite 15 conexiones. Sin `schema=public`: Prisma reemplazaría el `search_path` y no encontraría PostGIS.
   - La clave para las fotos es la secreta (`sb_secret_...`, en Project Settings › API Keys).
2. **Correo.** Render gratis bloquea los puertos 465 y 587, así que el correo sale por [Brevo](https://www.brevo.com) en el 2525. Se verifica el correo del grupo como remitente y se saca una clave SMTP (SMTP & API › SMTP).
3. **Render.** New › Blueprint, con este repo: pide los secretos que `render.yaml` marca con `sync: false`. Después, en el servicio:
   - Environment › Secret Files: `firebase.json`, la cuenta de servicio de Firebase.
   - Settings › Deploy Hook: la URL va al secreto `RENDER_DEPLOY_HOOK` del repo (`gh secret set RENDER_DEPLOY_HOOK`).
4. **Datos.** Con el servidor arriba (ya aplicó las migraciones), desde `server/` en la PC, con la `DATABASE_URL` del paso 1:
   ```bash
   DATABASE_URL="<session pooler>" NODE_ENV=production CLAVE_USUARIOS_DEMO="<clave>" npm run semilla
   DATABASE_URL="<session pooler>" npm run importar:puntos -- --sin-conexion
   DATABASE_URL="<session pooler>" npm run importar:red -- --sin-conexion
   ```
   Con `CLAVE_USUARIOS_DEMO` la semilla carga los usuarios de prueba con esa clave y no con la del repo, que es público. La clave se pasa al grupo y a los docentes por privado. Los comandos son para Git Bash; el resto de las variables las toman del `.env`.
5. **Vercel.** Add New › Project, con este repo y Root Directory `web` (detecta Vite solo).
   - `web/vercel.json` tiene la URL del servidor. Render le suma un sufijo al nombre (`snapit-api-9wz7`): si el servicio se vuelve a crear, se cambia ahí.
   - En Render, `URL_WEB` es la URL de Vercel: los links de los correos apuntan ahí.
   - Settings › Git › Deploy Hooks: uno para `main`, que va al secreto `VERCEL_DEPLOY_HOOK` del repo.
6. **UptimeRobot.** Un monitor HTTP(S) cada 5 minutos a `https://snapit-api-9wz7.onrender.com/api/salud`. Render duerme el servidor a los 15 minutos sin pedidos (y despertarlo tarda cerca de un minuto), y Supabase pausa el proyecto después de 7 días con poca actividad. `/api/salud` consulta la base, así que el mismo pedido sirve para los dos.
7. **App.** Se compila contra el servidor publicado:
   ```bash
   flutter build apk --release --dart-define=API_URL=https://snapit-api-9wz7.onrender.com/api
   ```

### Límites del plan gratuito

- **Render:**
  - 512 MB de RAM.
  - 750 horas por mes: alcanza para un servicio prendido todo el mes, no para dos.
  - 5 GB de tráfico saliente por mes, que incluyen las fotos que sirve la API y las que se mandan a la IA. Si se pasa, suspende el servicio hasta el mes siguiente.
  - Puede reiniciar el servicio en cualquier momento y borra el disco: por eso las fotos van a Supabase.
- **Supabase:**
  - 500 MB de base y 1 GB de fotos.
  - Sin copias de seguridad. Antes de cada entrega conviene guardar una (hace falta `pg_dump` 17, por eso con Docker):
    ```bash
    docker run --rm -v "$PWD:/copia" postgres:17 pg_dump "<session pooler>" -Fc -f /copia/snapit-demo.dump
    ```
- **Cuentas:** Vercel y Render gratis admiten una sola persona por cuenta. El resto del grupo actualiza la demo con `gh workflow run demo.yml`.
- **Correo:** Brevo reescribe el remitente, y los correos a Outlook pueden caer en spam.

## Integración continua

Cada PR y cada push a `main` corren [`.github/workflows/ci.yml`](.github/workflows/ci.yml) en GitHub Actions. Hay un trabajo por capa y cada uno corre solo si cambió su carpeta; un trabajo que no corre figura como omitido, no como fallido.

| Trabajo | Qué revisa | Lo mismo en local |
|---|---|---|
| **Modelo congelado** | Las migraciones aplicadas en orden dan exactamente el esquema de `db/schema.sql` (compara el `pg_dump` de las dos bases), y en un PR no se modifica ni se borra ninguna migración existente | Los pasos del trabajo `modelo` en [`ci.yml`](.github/workflows/ci.yml), con `docker compose exec db` en lugar de `docker exec` |
| **Servidor** | Lint, formato, tipos y tests contra PostGIS real (la misma imagen que `docker-compose.yml`) | En `server/`: `npm run lint`, `npm run format:check`, `npx tsc --noEmit` y `npm test` (con `docker compose up -d db`) |
| **Web** | Lint, formato, tests, tipos y build | En `web/`: `npm run lint`, `npm run format:check`, `npm test` y `npm run build` |
| **App** | `flutter analyze` y `flutter test`, con Flutter 3.44.1 | En `mobile/`: los mismos dos comandos, con esa versión |

Si un trabajo queda en rojo, en la pestaña **Checks** del PR se ve el paso que falló con su salida. Antes de pedir revisión, correr lo de la columna "en local" para la capa que se tocó.

En CI no hay `.env`: el trabajo del servidor copia `.env.example` y reemplaza solo la base y `JWT_SECRET`. Una variable nueva del servidor va en `.env.example`; si falta ahí, la CI queda en rojo.

## Cómo trabajamos

Ramas, commits y pull requests: ver [`CONTRIBUTING.md`](CONTRIBUTING.md).
