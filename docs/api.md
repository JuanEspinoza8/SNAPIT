# API de SnapIt — convenciones

## Base
- Todas las rutas empiezan con `/api`. Ejemplo: `GET /api/salud`.
- Las peticiones y respuestas son JSON (`Content-Type: application/json`), con un límite de 1 MB por cuerpo.
- Los nombres de campos van en camelCase (`baseDeDatos`, `fechaAlta`).
- El servidor no habilita CORS. En desarrollo, la web llama a `/api` a través del proxy de Vite; en la demo, nginx reenvía `/api` al servidor. La app no lo necesita.

## Errores
Todas las respuestas de error tienen el mismo formato:

```json
{ "error": { "codigo": "RUTA_NO_ENCONTRADA", "mensaje": "No existe GET /api/xyz" } }
```

- `codigo`: identificador fijo en MAYÚSCULAS, para que los clientes decidan qué hacer.
- `mensaje`: texto en castellano que se le puede mostrar al usuario.
- `detalles` (opcional): lista de problemas puntuales de la entrada, uno por campo. Aparece sobre todo en los 400:

```json
{
  "error": {
    "codigo": "DATOS_INVALIDOS",
    "mensaje": "Hay datos inválidos",
    "detalles": [{ "campo": "email", "mensaje": "No es un correo válido" }]
  }
}
```

| Status | Cuándo |
|---|---|
| 400 | Datos inválidos, JSON mal formado (`JSON_INVALIDO`) o un link de un correo que ya no sirve (`ENLACE_*`) |
| 401 | Falta autenticación o el token no es válido |
| 403 | Autenticado, pero sin permiso para la acción |
| 404 | Ruta o recurso inexistente (`RUTA_NO_ENCONTRADA`) |
| 409 | Conflicto, por ejemplo un correo ya registrado |
| 413 | El cuerpo supera 1 MB (`CUERPO_DEMASIADO_GRANDE`) |
| 415 | Codificación o compresión del cuerpo no soportada (`FORMATO_NO_SOPORTADO`) |
| 422 | Los datos tienen la forma correcta, pero no se puede hacer lo pedido (por ejemplo, un recorrido sin camino posible o una pregunta que no se entiende) |
| 500 | Error inesperado (`ERROR_INTERNO`): nunca incluye detalles internos |
| 503 | Un servicio externo no responde: la IA (`IA_NO_DISPONIBLE`) o Nominatim (`GEOCODIFICACION_NO_DISPONIBLE`) |

En el servidor, los errores esperados se lanzan con `throw new ErrorApp(status, codigo, mensaje, detalles?)`.

## Seguimiento de peticiones
Cada respuesta incluye el encabezado `X-Request-Id`. Si el cliente manda uno (de hasta 100 caracteres), se respeta; si no, o si viene vacío, se genera. Al reportar un error, conviene pasar ese id: es el que se busca en los logs del servidor.

## Autenticación
La misma cuenta sirve en la web y en la app. Hay dos tokens:

| Token | Dura | Para qué |
|---|---|---|
| `tokenAcceso` | 15 minutos | Va en cada petición: `Authorization: Bearer <tokenAcceso>`. Es un JWT con el id, el rol, el organismo y el área. |
| `tokenRenovacion` | 30 días | Solo sirve para pedir tokens nuevos con `POST /api/auth/renovar`. Se puede usar **una sola vez**: cada renovación devuelve uno nuevo que reemplaza al anterior. |

Qué hace el cliente:

- Guarda los dos tokens: la app en almacenamiento seguro y la web en `localStorage`, para que la sesión siga al recargar o al volver a abrir el navegador. Nunca en logs.
- Ante un 401 en una petición que llevaba el token, pide tokens nuevos **una vez** con `POST /api/auth/renovar`, guarda **los dos** que vuelven y reintenta. Si la renovación también falla, vuelve a la pantalla de ingreso. No hace falta mirar si el código es `TOKEN_VENCIDO` o `TOKEN_INVALIDO`: si la sesión ya no sirve, la renovación falla.
- 403 (`SIN_PERMISO`) significa que la sesión es válida pero el rol no tiene permiso: no se renueva ni se reintenta.

| Código | Status | Cuándo |
|---|---|---|
| `NO_AUTENTICADO` | 401 | Falta el encabezado `Authorization: Bearer ...` |
| `TOKEN_VENCIDO` | 401 | El `tokenAcceso` pasó los 15 minutos: hay que renovar |
| `TOKEN_INVALIDO` | 401 | Token adulterado o mal formado. En `/api/auth/yo`, también si la cuenta fue dada de baja |
| `SIN_PERMISO` | 403 | El rol no puede usar esa ruta |

El `tokenAcceso` no se controla contra la base en cada petición: una cuenta dada de baja puede seguir usando las rutas protegidas hasta que venza su token (15 minutos como máximo). Después, la renovación falla.

En el servidor, una ruta protegida se arma con los middlewares de `src/compartido/autenticacion.ts`:

```ts
router.get('/bandeja', autenticar, permitirRoles('OPERADOR', 'ADMINISTRADOR'), async (req, res) => {
  // req.usuario = { id, rol, organismoId, areaId }
});
```

## Endpoints

### `GET /api/salud`
Indica si el servidor está activo y si llega a la base de datos. Siempre responde 200.

```json
{ "estado": "ok", "baseDeDatos": "ok" }
```

`baseDeDatos` vale `"error"` si la base no responde.

### El objeto `usuario`
Lo devuelven el registro, el ingreso, la renovación, `/yo` y la administración de usuarios. Nunca incluye la clave.

```json
{ "id": 7, "email": "ana@ejemplo.com", "nombre": "Ana", "rol": "VECINO", "organismoId": null, "areaId": null, "perfilMovilidadId": null, "notificacionesHabilitadas": true, "creadoEn": "2026-02-10T13:00:00.000Z" }
```

`rol` es `VECINO`, `OPERADOR` o `ADMINISTRADOR`. `organismoId` viene informado en los operadores y, si se le asignó uno, en los administradores. `areaId`, solo en los operadores. `perfilMovilidadId` es el perfil con el que la app arranca el [recorrido accesible](#get-apirecorridos); null mientras el usuario no eligió uno. `notificacionesHabilitadas` es el interruptor general de los [avisos](#avisos-al-vecino); arranca en `true`. Los dos se cambian con [`PATCH /api/usuarios/yo`](#patch-apiusuariosyo), igual que el `nombre`. `creadoEn` es la fecha de alta de la cuenta: el perfil la muestra como «Miembro desde».

### `POST /api/auth/registro`
Crea una cuenta de vecino. Pública.

```json
{ "email": "ana@ejemplo.com", "clave": "una-clave-segura", "nombre": "Ana" }
```

- `email`: se guarda en minúsculas y sin espacios. Hasta 150 caracteres.
- `clave`: de 8 a 72 caracteres. El límite real es de 72 bytes, porque es lo que usa bcrypt: una ñ o una vocal con tilde ocupan dos, así que con esas letras entran menos.
- `nombre`: de 1 a 120 caracteres.

Responde **201** con `{ "usuario": { ... } }`. La cuenta queda **sin confirmar** y se le manda un correo con el link de confirmación (ver [Links de los correos](#links-de-los-correos)). No puede ingresar hasta confirmar.

El correo sale sin demorar la respuesta. Si no se puede enviar, el registro responde 201 igual y el error queda en el log del servidor. En ese caso, o si el link vence, el vecino puede usar «Olvidé mi clave»: al elegir una clave nueva también se confirma el correo.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Algún campo no cumple; `detalles` dice cuál |
| 409 | `EMAIL_EN_USO` | Ya hay una cuenta con ese correo |

### `POST /api/auth/ingreso`
Pública.

```json
{ "email": "ana@ejemplo.com", "clave": "una-clave-segura" }
```

Responde **200**:

```json
{ "tokenAcceso": "eyJ...", "tokenRenovacion": "Qm9...", "usuario": { ... } }
```

| Status | Código | Cuándo |
|---|---|---|
| 401 | `CREDENCIALES_INVALIDAS` | El correo no existe o la clave no coincide. A propósito no dice cuál de las dos. |
| 403 | `CUENTA_SIN_CONFIRMAR` | La clave es correcta pero falta confirmar el correo |
| 403 | `CUENTA_DADA_DE_BAJA` | La clave es correcta pero la cuenta fue dada de baja |

### `POST /api/auth/renovar`
Pública (el `tokenAcceso` puede estar vencido).

```json
{ "tokenRenovacion": "Qm9..." }
```

Responde **200** con lo mismo que el ingreso: `tokenAcceso`, un `tokenRenovacion` **nuevo** y `usuario`. El token enviado deja de servir.

| Status | Código | Cuándo |
|---|---|---|
| 401 | `TOKEN_RENOVACION_INVALIDO` | No existe, ya se usó, venció, se cerró con `/salir` o la cuenta fue dada de baja |

### `POST /api/auth/salir`
Pública. Cierra la sesión de este dispositivo.

```json
{ "tokenRenovacion": "Qm9...", "tokenPush": "fMx3...:APA91b..." }
```

`tokenPush` es opcional: el token de avisos del celular (el mismo de [`POST /api/dispositivos`](#post-apidispositivos)). Si viene, ese dispositivo deja de recibir los avisos de esta cuenta. Solo se da de baja si `tokenRenovacion` era una sesión abierta y el dispositivo es de esa cuenta; si no, no pasa nada. Como usa el token de renovación, funciona aunque el de acceso haya vencido.

Responde **204** sin cuerpo, aunque el token no exista. El cliente igual borra los dos tokens.

### `GET /api/auth/yo`
Requiere sesión. Responde **200** con `{ "usuario": { ... } }`, leído de la base en ese momento.

### `PATCH /api/usuarios/yo`
El usuario cambia su nombre visible (desde el perfil), su interruptor general de avisos (F10) o su perfil de movilidad por defecto (F11). Requiere sesión, de cualquier rol. Se manda al menos uno de los campos:

```json
{ "nombre": "Ana Pérez", "notificacionesHabilitadas": false, "perfilMovilidadId": 2 }
```

- `nombre`: de 1 a 120 caracteres, sin los espacios de las puntas. El correo no se cambia: es con lo que se ingresa.

- `notificacionesHabilitadas`: con `false` no se crea ningún aviso, ni siquiera en la lista de la app.
- `perfilMovilidadId`: un perfil activo de `GET /api/perfiles-movilidad`, o `null` para no tener ninguno.

Responde **200** con `{ "usuario": { ... } }`, ya cambiado.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | No vino ningún campo, alguno tiene otro tipo, el nombre está vacío o es muy largo, o el perfil no existe o está dado de baja |
| 401 `TOKEN_INVALIDO` | La cuenta se dio de baja |

### `POST /api/auth/cambiar-clave`
El usuario cambia su clave desde el perfil, con la actual. Requiere sesión, de cualquier rol.

```json
{ "claveActual": "la-de-ahora", "claveNueva": "la-nueva-123" }
```

`claveNueva` sigue las mismas reglas que en el registro. Igual que al restablecerla, se cierran **todas** las sesiones abiertas (por si alguien entró con la clave vieja) y se anulan los links pendientes. Para que quien la cambió siga adentro, responde **200** como el ingreso, con una sesión nueva: `{ "tokenAcceso", "tokenRenovacion", "usuario" }`. El cliente reemplaza sus tokens.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | `claveActual` no es la clave de ahora (detalle en `claveActual`), o `claveNueva` no cumple las reglas |
| 401 | `TOKEN_INVALIDO` | La cuenta se dio de baja |

### Links de los correos
Los correos llevan un link a la web, armado con la variable `URL_WEB`:

| Correo | Link | Vence |
|---|---|---|
| Confirmación (al registrarse) | `{URL_WEB}/confirmar-correo?token=...` | 24 horas |
| Recuperación de clave | `{URL_WEB}/restablecer-clave?token=...` | 1 hora |

La web (#9) tiene que tener esas dos páginas: leen el `token` de la URL y llaman a `POST /api/auth/confirmar-correo` o `POST /api/auth/restablecer-clave`. Cada link sirve una sola vez. En la base se guarda el hash del token, no el token.

Errores de los dos endpoints que reciben un link:

| Status | Código | Cuándo |
|---|---|---|
| 400 | `ENLACE_INVALIDO` | El token no existe, es de otro tipo de link o la cuenta fue dada de baja |
| 400 | `ENLACE_USADO` | El link ya se usó |
| 400 | `ENLACE_VENCIDO` | El link venció: hay que pedir otro con «Olvidé mi clave» |

El `mensaje` explica qué hacer en cada caso, así que se le puede mostrar al usuario tal cual.

### `POST /api/auth/confirmar-correo`
Pública.

```json
{ "token": "Qm9..." }
```

Responde **204** sin cuerpo: la cuenta queda confirmada y ya puede ingresar. No abre sesión.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta el token |
| 400 | `ENLACE_*` | Ver [Links de los correos](#links-de-los-correos) |

### `POST /api/auth/recuperar-clave`
Pública.

```json
{ "email": "ana@ejemplo.com" }
```

Responde **204** sin cuerpo **siempre**, exista o no el correo. Responde antes de buscarlo, así que ni la respuesta ni lo que tarda dicen si hay una cuenta con ese correo. Si la cuenta existe y no está dada de baja, se le manda el correo con el link. Una cuenta sin confirmar también lo recibe.

Pedirlo varias veces genera varios links: el primero que se use anula los demás.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta el correo o no tiene formato de correo |

### `POST /api/auth/restablecer-clave`
Pública.

```json
{ "token": "Qm9...", "clave": "otra-clave-segura" }
```

`clave` sigue las mismas reglas que en el registro. Responde **204** sin cuerpo y, todo junto:

- Cambia la clave.
- Cierra todas las sesiones abiertas del usuario (sus `tokenRenovacion` dejan de servir) y anula los otros links pendientes.
- Confirma el correo si todavía no estaba confirmado, porque el link llegó a esa casilla.

No abre sesión: el cliente lleva al ingreso. El `tokenAcceso` que ya tenga otro dispositivo sigue sirviendo hasta que vence (15 minutos como máximo); después, la renovación falla y ese dispositivo vuelve al ingreso.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta el token o la clave no cumple. El link no se gasta: se puede volver a intentar |
| 400 | `ENLACE_*` | Ver [Links de los correos](#links-de-los-correos) |

## Catálogo
Rutas públicas: no piden sesión. Las listas cambian poco, así que los clientes pueden pedirlas una vez al abrir la pantalla.

### `GET /api/categorias`
Lo que el vecino puede elegir al reportar y los filtros del mapa. Responde **200** con las categorías **activas**, ordenadas por nombre:

```json
{
  "categorias": [
    {
      "id": 3,
      "nombre": "Cordón sin rampa",
      "descripcion": "Esquina sin rampa, o con la rampa rota",
      "tipoVigenciaDefault": "PERMANENTE",
      "area": { "id": 2, "nombre": "Veredas" }
    }
  ]
}
```

- `tipoVigenciaDefault`: `PERMANENTE` o `TEMPORAL`, la vigencia con la que nace un incidente de esa categoría. Uno temporal (por ejemplo, una obra) vence solo a los días que fija la categoría; cuando un vecino confirma que el problema sigue, la vigencia se renueva.
- `area`: quién lo atiende. Sirve para mostrarle al vecino a dónde va su reporte.
- Una categoría desactivada deja de aparecer acá, pero los reportes que ya la usan la conservan.

### `GET /api/perfiles-movilidad`
Los perfiles para calcular recorridos accesibles. Responde **200** con los perfiles **activos**, ordenados por nombre:

```json
{ "perfiles": [{ "id": 1, "nombre": "Silla de ruedas", "descripcion": "No puede subir cordones ni pasar por superficies rotas" }] }
```

### `GET /api/barrios`
Los barrios que tienen al menos un incidente en el mapa. Son los valores que acepta el filtro `barrio` de [`GET /api/incidentes`](#get-apiincidentes). Responde **200**, en orden alfabético:

```json
{ "barrios": ["Área Centro Este", "Sin barrio", "Villa Ceferino"] }
```

- El barrio sale de la `direccion` del incidente: lo que está después de la última coma (ver [`GET /api/incidentes/:id`](#get-apiincidentesid)).
- `"Sin barrio"` aparece si hay incidentes en un lugar donde OpenStreetMap no tiene barrio cargado.
- No cuentan los incidentes que no se ven en el mapa ni los que todavía no tienen dirección.

## Zona piloto

### `GET /api/zona-piloto`
Dónde se pueden pedir recorridos accesibles (F11). Ruta pública: la app dibuja la zona en el mapa antes de que el usuario elija origen y destino. Responde **200** con las zonas **activas** como un `FeatureCollection` de GeoJSON, listo para Leaflet o flutter_map:

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": 1,
      "properties": { "nombre": "Bouquet Roldán y La Sirena" },
      "geometry": {
        "type": "Polygon",
        "coordinates": [[[-68.09023, -38.96258], [-68.08277, -38.96258], [-68.08277, -38.95542], [-68.09023, -38.95542], [-68.09023, -38.96258]]]
      }
    }
  ]
}
```

- Como en todo GeoJSON, cada punto es `[longitud, latitud]`, al revés que los `lat` / `lon` del resto de la API.
- Hoy hay una sola zona. Si se desactiva, deja de aparecer acá y `features` queda vacío.
- Por qué se eligió esa zona: «Zona piloto» en [`calculos.md`](calculos.md).

## Recorridos

### `GET /api/recorridos`
El recorrido a pie entre dos puntos de la zona piloto para un perfil de movilidad (F11): evita los tramos intransitables para ese perfil y encarece los que le cuestan más, por los incidentes vigentes y por los atributos del tramo. Requiere sesión, de cualquier rol (sin sesión: 401). Cómo se calcula: «Recorrido accesible» en [`calculos.md`](calculos.md).

| Parámetro | Ejemplo | Qué es |
|---|---|---|
| `origen` | `-38.9584,-68.0859` | Desde dónde, como `lat,lon` |
| `destino` | `-38.9601,-68.0897` | Hasta dónde, como `lat,lon` |
| `perfilId` | `1` | Un perfil activo de [`GET /api/perfiles-movilidad`](#get-apiperfiles-movilidad) |

Los tres son obligatorios. Responde **200**:

```json
{
  "distanciaMetros": 478,
  "minutosEstimados": 10,
  "geometria": { "type": "LineString", "coordinates": [[-68.0859, -38.9584], [-68.0871, -38.9590], [-68.0897, -38.9601]] },
  "transitable": true,
  "problemas": [
    {
      "tipo": "ATRIBUTO",
      "efecto": "ENCARECE",
      "regla": "sin_rampa",
      "cuadras": 2,
      "metros": 196,
      "geometria": { "type": "MultiLineString", "coordinates": [[[-68.0859, -38.9584], [-68.0871, -38.9590]], [[-68.0871, -38.9590], [-68.0883, -38.9595]]] }
    }
  ],
  "masCorto": {
    "distanciaMetros": 352,
    "minutosEstimados": 8,
    "geometria": { "type": "LineString", "coordinates": [[-68.0859, -38.9584], [-68.0880, -38.9601], [-68.0897, -38.9601]] },
    "transitable": false,
    "problemas": [
      {
        "tipo": "INCIDENTE",
        "efecto": "INTRANSITABLE",
        "incidente": { "id": 31, "categoria": "Vereda rota", "direccion": "Lanín 200, Área Centro Este", "estado": "VERIFICADO", "lat": -38.9590, "lon": -68.0871 },
        "cuadras": 1,
        "metros": 98,
        "geometria": { "type": "MultiLineString", "coordinates": [[[-68.0880, -38.9601], [-68.0897, -38.9601]]] },
        "evitado": true
      }
    ]
  },
  "evitados": [{ "id": 31, "categoria": "Vereda rota", "direccion": "Lanín 200, Área Centro Este", "lat": -38.9590, "lon": -68.0871 }]
}
```

Lo de arriba es el **recomendado**, el de menor costo para el perfil:

- `distanciaMetros`: el largo real del camino, en metros enteros.
- `minutosEstimados`: la distancia a `ruteo.velocidad_m_por_min`, redondeada hacia arriba.
- `geometria`: la traza en GeoJSON, de la esquina más cercana al origen a la más cercana al destino. Cada punto es `[longitud, latitud]`.
- `transitable`: si se puede pasar con ese perfil. Si ningún camino lo es, igual se devuelve el que pasa por menos tramos bloqueados, con `transitable: false` y sus bloqueos en `problemas`: la app lo muestra con el aviso de qué no se va a poder pasar.
- `problemas`: lo que el camino tiene y le estorba al perfil (lo bloquea o lo encarece), en el orden en que aparece al caminarlo. Lo que tiene factor 1 para el perfil no aparece. Cada uno:
  - `tipo`: `INCIDENTE` (algo que reportaron los vecinos) o `ATRIBUTO` (cómo es el tramo: `regla` es `escalera`, `sin_rampa`, `pendiente`, `sin_pavimentar`, `angosto` o `cruce_sin_senal`, «Atributos del tramo por perfil» en [`calculos.md`](calculos.md)).
  - `efecto`: `INTRANSITABLE` o `ENCARECE`.
  - `incidente`: qué es, dónde está y en qué estado. Solo si `tipo` es `INCIDENTE`; un incidente en una esquina toca varias cuadras y aparece una sola vez.
  - `cuadras` y `metros`: cuántos tramos del camino toca y cuánto miden.
  - `geometria`: la traza de esos tramos, en el sentido en que se caminan, para pintarlos sobre el recorrido.
- `masCorto`: el camino más corto en metros, sin mirar el perfil, con los mismos campos. Viene `null` si no es más corto que el recomendado (es el mismo camino o mide lo mismo); si es más corto pero le cuesta lo mismo al perfil, pasa a ser el recomendado. En sus `problemas`, `evitado` dice si el recomendado no lo tiene: es lo que evita dando la vuelta.
- `evitados`: los incidentes de `masCorto` con `evitado`, con la forma anterior (`id`, `categoria`, `direccion`, `lat`, `lon`). Queda para las versiones de la app que no leen `masCorto`.
- Cambiar el perfil puede cambiar el camino: lo que bloquea a una silla de ruedas puede solo encarecerle el paso a un bastón.

| Status | `codigo` | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta un parámetro, un punto no es `lat,lon` o el perfil no existe o no está activo |
| 422 | `FUERA_DE_ZONA` | El origen, el destino o los dos quedan fuera de las zonas piloto activas. `detalles` dice cuál |
| 422 | `SIN_RED_CERCA` | No hay ninguna esquina de la red a menos de `ruteo.distancia_max_al_nodo_m` metros del punto. `detalles` dice cuál |
| 422 | `MISMO_PUNTO` | Los dos puntos quedan en la misma esquina |
| 422 | `SIN_RECORRIDO` | El origen y el destino no están conectados por la red, ni pasando por lo que bloquea: el mensaje es «No hay un recorrido transitable» |

```json
{
  "error": {
    "codigo": "FUERA_DE_ZONA",
    "mensaje": "El origen queda fuera de la zona piloto: por ahora los recorridos se calculan solo dentro de ella",
    "detalles": [{ "campo": "origen", "mensaje": "Está fuera de la zona piloto" }]
  }
}
```

### `GET /api/geocodificacion`
Busca una dirección o un lugar en Neuquén Capital, para elegir el origen o el destino de un recorrido escribiéndolo (F11). Requiere sesión (sin sesión: 401). Parámetro `texto`, de 3 a 200 caracteres, por ejemplo `?texto=Saavedra 500`. Responde **200** con hasta 5 lugares, en el orden de Nominatim:

```json
{ "lugares": [{ "nombre": "Cornelio Saavedra 500, La Sirena", "lat": -38.9601407, "lon": -68.0897074 }] }
```

- `nombre`: el nombre propio del lugar, si tiene (un hospital, una escuela), y la dirección con el barrio: `"Hospital Bouquet Roldán, Doctor Luis Teodoro Planas 1915, Bouquet Roldán"`.
- Solo devuelve lugares de Neuquén Capital: se le pide a Nominatim dentro del rectángulo del municipio y, de lo que responde, quedan solo los que su dirección marca como de la ciudad (el centro de Cipolletti cae dentro del rectángulo). Sin resultados, `lugares` viene vacía.
- Usa el mismo cliente de Nominatim que la dirección de los reportes: una consulta por segundo entre las dos y la misma caché. La app busca al confirmar el texto, no con cada letra.
- La cola no tiene tope de espera: con varias búsquedas a la vez, cada una espera su turno (con 10 en espera, la última tarda unos 10 s). Lo que está en la caché responde sin esperar.
- Si Nominatim falla o no responde a tiempo: **503** `GEOCODIFICACION_NO_DISPONIBLE`, con un mensaje que propone marcar el punto en el mapa. Texto de menos de 3 letras: **400**.

## Reportes

### `GET /api/reportes/mios`
"Mis reportes": lo que cargó el vecino de la sesión y en qué quedó cada uno. Requiere sesión de `VECINO` (otro rol: 403 `SIN_PERMISO`). Nunca devuelve reportes de otra persona.

Responde **200**, del más nuevo al más viejo (por `registradoEn`):

```json
{
  "reportes": [
    {
      "id": 15,
      "registradoEn": "2026-10-06T15:15:33.494Z",
      "categoria": { "id": 3, "nombre": "Cordón sin rampa" },
      "severidadDeclarada": "GRAVE",
      "descripcion": "Pozo grande frente a la escuela",
      "fotos": [{ "id": 1, "url": "/api/fotos/1" }],
      "estadoVerificacion": "PENDIENTE_REVISION",
      "incidente": { "id": 9, "estado": "REGISTRADO", "enRevision": true, "caducadoEn": null }
    }
  ]
}
```

- `estadoVerificacion`: qué pasó con **este reporte** (`VERIFICADO`, `PENDIENTE_REVISION` o `DESESTIMADO`).
- `incidente`: qué pasa con **el problema** (`REGISTRADO`, `VERIFICADO`, `DERIVADO`, `EN_EJECUCION`, `RESUELTO` o `DESESTIMADO`). Si un operador unió el incidente a otro, viene el **principal**, que es el que sigue avanzando: su `id` puede no coincidir con el `incidenteId` que devolvió el `POST`.
- `incidente` es `null` si el reporte quedó sin incidente.
- `incidente.caducadoEn`: cuándo caducó el incidente (el principal, si se unió a otro), o `null`. Si la tarea diaria ya lo marcó, es su `caducado_en`; si es un temporal vencido que todavía no marcó, cuándo venció (es la misma fecha). Un incidente resuelto o desestimado antes de vencer tiene `null`. Un incidente con fecha acá no está en el mapa y su ficha pública da 404, así que no conviene ofrecer abrirla.
- `fotos`: todas las del reporte. Se bajan de `GET /api/fotos/:id` **con la sesión** (`Authorization: Bearer ...`): así también se ven las de un reporte desestimado o las de un incidente que ya no está en el mapa, que sin sesión dan 404.
- Un vecino sin reportes recibe `{ "reportes": [] }`.
- Los que eliminó (`DELETE /api/reportes/:id`) no vienen.

### `DELETE /api/reportes/:id`
El vecino elimina su propio reporte (#150): baja lógica (`reporte.eliminado_en`). Requiere sesión de `VECINO` o de `ADMINISTRADOR`; el operador no elimina reportes (los pendientes los desestima en la revisión). Responde **204** sin cuerpo.

**Moderación.** El administrador puede quitar cualquier reporte, también uno publicado (por ejemplo, una foto con datos personales que la IA dejó pasar). Manda un motivo:

```json
{ "motivo": "Se ve una patente en la foto" }
```

- `motivo`: obligatorio, hasta 500 caracteres.
- Queda en la bitácora del incidente del reporte, a nombre del administrador, como `COMENTARIO` con el texto «Reporte #N quitado por un administrador: motivo». El modelo no guarda quién eliminó un reporte: este movimiento es el registro.
- Puede quitar el único reporte visible del incidente: si queda sin reportes válidos, el recálculo lo desestima. Si ya estaba derivado o en ejecución, sigue en la bandeja.
- Quien abra después el link de la publicación recibe **410** `REPORTE_QUITADO` (ver [`GET /api/social/reportes/:id`](#get-apisocialreportesid)).

Para el cálculo cuenta como un desestimado ([calculos.md](calculos.md#agrupación-de-reportes-en-incidentes)): se resta de `cantidad_reportes`, deja de pesar en la severidad y en el estado del incidente, y se recalcula la prioridad. La reputación del vecino no cambia. Si estaba pendiente, sale de la revisión y de la cola de la IA. Deja de verse en la ficha, el feed, lo social y Mis reportes.

| Caso | Respuesta |
|---|---|
| Un reporte de otro vecino, o con otro rol | **403** `SIN_PERMISO` |
| No existe o ya está eliminado | **404** `REPORTE_NO_ENCONTRADO` |
| Un administrador sin `motivo`, o con uno de más de 500 caracteres | **400** `DATOS_INVALIDOS` |
| Es el único reporte visible de su incidente (sin contar los unidos ni los marcados para desestimar) | **409** `UNICO_REPORTE` |
| Un desestimado | **204**: ya no contaba, solo deja de verse en Mis reportes |

### `POST /api/reportes`
Un vecino carga un reporte con una foto. Requiere sesión de `VECINO` (otro rol: 403 `SIN_PERMISO`).

Va como **`multipart/form-data`**, no como JSON, porque lleva un archivo. Todos los campos se mandan como texto:

| Campo | Obligatorio | Valor |
|---|---|---|
| `foto` | sí | Una foto JPG, PNG, WebP, AVIF o HEIC (la del iPhone) de hasta `FOTO_MAX_MB` (10 MB por defecto). Se reconoce por el contenido, no por la extensión. |
| `categoriaId` | sí | Id de una categoría activa (`GET /api/categorias`) |
| `severidadDeclarada` | sí | `LEVE`, `MODERADA` o `GRAVE` |
| `lat` / `lon` | sí | Grados decimales: `lat` entre -90 y 90, `lon` entre -180 y 180. Ejemplo: `-38.9516` / `-68.0591` |
| `origen` | sí | `APP_MOVIL` o `SITIO_WEB` |
| `descripcion` | no | Texto libre, hasta 1000 caracteres |
| `registradoEn` | no | Cuándo lo cargó el vecino, en ISO 8601 con zona (`2026-10-06T14:30:00-03:00`). Para la app sin señal: el reporte se guarda en el celular y se manda después. Si falta, se usa el momento de llegada. No puede ser futura. |
| `tomadaConCamaraApp` | no | `true` si la foto se sacó con la cámara de la app; `false` (por defecto) si se eligió de la galería. Con `origen` `SITIO_WEB` tiene que ser `false` |
| `categoriaSugeridaId`, `severidadSugerida`, `registroIaId` | no | Lo que devolvió [`POST /api/ia/clasificar-foto`](#post-apiiaclasificar-foto), tal cual. Van los tres o ninguno; uno vacío cuenta como que no vino. |

Si se manda la sugerencia, el servidor la compara con lo que quedó registrado: tiene que ser una clasificación exitosa pedida por el mismo vecino, sin usar en otro reporte, y con la misma categoría y severidad. El reporte guarda `sugerencia_aceptada`, que es verdadero solo si `categoriaId` y `severidadDeclarada` quedaron iguales a lo sugerido.

Si la sugerencia no vale (falta uno de sus tres datos, es de otro vecino o de un intento fallido, ya se usó o no coincide con lo que respondió la IA), **se descarta y el reporte se guarda igual**, sin sugerencia, y responde 201 como siempre (F06: el reporte se envía igual). Pasa, por ejemplo, si el cliente reintenta un envío cuya respuesta se perdió: la sugerencia ya figura como usada. El cliente no tiene que hacer nada distinto. Solo un dato con formato inválido (un id que no es número, una severidad que no existe) responde 400.

Responde **201**:

```json
{ "id": 15, "incidenteId": 9, "nivelConfianza": 33, "estadoVerificacion": "PENDIENTE_REVISION" }
```

- La foto **no se guarda tal cual llegó**: se leen su EXIF (para la verificación) y su hash, y se guarda en WebP, girada, achicada a 1920 px del lado mayor y sin metadatos (ver «Datos de cada foto» en `docs/calculos.md`).
- El reporte se suma al incidente de la misma categoría que más se le parece por cercanía, tiempo y foto, o abre uno nuevo en estado `REGISTRADO` si ninguno alcanza el umbral (ver "Agrupación de reportes en incidentes" en [`calculos.md`](calculos.md)). `incidenteId` puede ser el de un incidente que ya existía.
- `estadoVerificacion` es siempre `PENDIENTE_REVISION`: lo publica la verificación con IA o un operador. `nivelConfianza` (0 a 100) es el porcentaje de los controles automáticos que se cumplen (ver "Controles automáticos del reporte" en [`calculos.md`](calculos.md)). El cliente avisa que el reporte está en verificación.
- Si algo falla, no queda nada a medias: ni un reporte sin foto ni una foto suelta.
- El incidente nace sin área (`area_id` vacío): es el área a la que se deriva, y eso lo hace el operador.
- Si la categoría es temporal, el incidente vence a los días de la categoría contados desde que llega el reporte (no desde `registradoEn`).
- La dirección no se espera: el servidor responde y recién después se la pide a Nominatim (OpenStreetMap). La guarda en el reporte y, si todavía no tiene una, en el incidente, con el formato de [`direccion`](#get-apiincidentesid). Si Nominatim falla, el reporte queda igual y se vuelve a intentar cada 10 minutos.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta la foto o no es JPG/PNG, pesa de más, coordenadas fuera de rango, categoría inexistente o inactiva, o cualquier otro campo inválido. `detalles` los lista todos juntos. Si el formulario llegó cortado o trae demasiados campos, viene sin `detalles` y con el mensaje "No se pudo leer el formulario. Volvé a enviarlo." |
| 400 | `DATOS_INVALIDOS` | `origen` es `SITIO_WEB` y `tomadaConCamaraApp` es `true` (`detalles` en `tomadaConCamaraApp`) |

Ejemplo con `curl`:

```bash
curl -X POST http://localhost:3000/api/reportes \
  -H "Authorization: Bearer <tokenAcceso>" \
  -F foto=@pozo.jpg -F categoriaId=1 -F severidadDeclarada=GRAVE \
  -F lat=-38.9516 -F lon=-68.0591 -F origen=SITIO_WEB
```

### `GET /api/reportes/pendientes`
Los reportes que esperan la revisión de un operador (F04): todos llegan pendientes, y quedan acá hasta que los publica la IA o un operador. Los que la IA marcó para desestimar van aparte, en `GET /api/reportes/desestimados-pendientes`. Requiere sesión de `OPERADOR` o `ADMINISTRADOR` (otro rol: 403 `SIN_PERMISO`). Solo trae los de los incidentes de **su organismo**: el del área a la que se derivó el incidente o, si todavía no se derivó, el del área de su categoría.

Responde **200**, del más viejo al más nuevo (por `registradoEn`):

```json
{
  "reportes": [
    {
      "id": 12,
      "registradoEn": "2026-10-16T14:20:00.000Z",
      "categoria": { "id": 3, "nombre": "Cordón sin rampa" },
      "severidadDeclarada": "MODERADA",
      "descripcion": "Rampa rota",
      "direccion": "General Villegas 195, Villa Farrel",
      "lat": -38.9531,
      "lon": -68.0478,
      "origen": "SITIO_WEB",
      "nivelConfianza": 33,
      "senales": [
        { "tipo": "EXIF_AUSENTE", "valor": 0, "detalle": "La foto no trae la ubicación donde se sacó" },
        { "tipo": "FECHA_ANTIGUA", "valor": 0, "detalle": "La foto no trae la fecha en que se sacó" },
        { "tipo": "HASH_DUPLICADO", "valor": 1, "detalle": "La foto no se usó en otro reporte" }
      ],
      "fotos": [{ "id": 12, "url": "/api/fotos/12" }],
      "incidente": { "id": 9, "estado": "REGISTRADO", "cantidadReportes": 1, "propioId": 9, "caducadoEn": null },
      "vecino": { "reputacion": 50, "reportesConfirmados": 0, "reportesDesestimados": 0 },
      "propuestaIa": null
    }
  ]
}
```

- `senales`: los tres controles automáticos (ubicación, antigüedad y foto repetida), con `valor` 1 si se cumple, −1 si no y 0 si no hay con qué hacerlo (ver `docs/calculos.md`).
- `fotos`: se bajan de `GET /api/fotos/:id` **con la sesión del operador**, aunque el incidente no esté en el mapa.
- `vecino`: su historial, no quién es.
- `incidente`: si un operador unió el incidente del reporte a otro, viene el **principal**, y `propioId` es el incidente al que pertenece el reporte. Si `propioId` es distinto de `id`, el reporte llegó por una unión: es el id que se usa para deshacerla (`DELETE /api/incidentes/:propioId/union`). `caducadoEn` dice cuándo caducó o venció el principal, o `null`, como en `GET /api/reportes/mios`: «Unir» no propone los que tienen fecha.
- `propuestaIa`: si la IA ya lo procesó con la cola de verificación y lo dejó para revisión, su última respuesta: `{ categoriaId, severidad, explicacion, creadoEn, esProblemaViaPublica, mismoProblema, datosPersonales }`. `null` si todavía no lo procesó. Los tres últimos son `null` si la IA no los informó; `datosPersonales: true` quiere decir que en la foto se ve una cara o una patente, y la pantalla lo avisa antes de publicarla. `mismoProblema` es `null` también cuando no había foto de referencia.
- `direccion` es `null` mientras Nominatim no la completó; `incidente` es `null` si el reporte quedó sin incidente.
- No trae los pendientes de un incidente resuelto o desestimado: ya no se revisan (ver «Incidente cerrado» en `docs/calculos.md`). Siguen en `GET /api/reportes`, pendientes.
- Un operador sin organismo, o sin pendientes, recibe `{ "reportes": [] }`.

### `GET /api/reportes`
Todos los reportes de los incidentes del organismo de quien lo pide, en cualquier estado, del más nuevo al más viejo. Requiere sesión de `OPERADOR` o `ADMINISTRADOR` (otro rol: 403 `SIN_PERMISO`).

| Parámetro | Valor |
|---|---|
| `estado` | Opcional: `PENDIENTE_REVISION`, `VERIFICADO` o `DESESTIMADO` |
| `categoriaId` | Opcional: solo los de esa categoría |
| `limite` | Opcional: cuántos como máximo, de 1 a 500 (200 por defecto) |

Responde **200** con `{ "reportes": [...] }`: cada reporte tiene los mismos datos que en `GET /api/reportes/pendientes`, más:

- `estadoVerificacion`: `PENDIENTE_REVISION`, `VERIFICADO` (publicado) o `DESESTIMADO`.
- `publicadoPorIaEn`: cuándo lo publicó la IA al procesar la cola, o `null` si no fue ella (lo verificó un operador al revisarlo).
- `marcadoParaDesestimar`: si la IA lo marcó para desestimar y espera que un operador lo confirme.

Un filtro inválido responde 400 `DATOS_INVALIDOS`.

### `GET /api/reportes/desestimados-pendientes`
Los reportes que la IA **marcó para desestimar** porque su foto no muestra un problema de la vía pública (ver "Cola de verificación con IA" en `docs/calculos.md`). La IA nunca desestima: siguen `PENDIENTE_REVISION`, sin tocar la reputación del vecino ni avisarle nada, hasta que un operador decide. Mientras esperan **no se ven en público**: ni su foto, ni su incidente si no tiene otro reporte que se vea.

Mismos permisos, orden y forma que `GET /api/reportes/pendientes`. `propuestaIa.explicacion` dice qué vio la IA. Para cada uno, el operador:
- lo **rescata** si la IA se equivocó: `POST /api/reportes/:id/revision` con `VERIFICADO` (se publica, con el agradecimiento de SnapIt);
- lo **desestima** solo: la misma revisión con `DESESTIMADO`;
- o confirma varios a la vez con `POST /api/reportes/desestimados-pendientes/confirmacion`.

### `POST /api/reportes/desestimados-pendientes/confirmacion`
Desestima los desestimados pendientes del organismo: los de `ids`, o **todos** si no se manda `ids`. Cada uno, como una revisión con `DESESTIMADO` (reputación, incidente, bitácora y aviso al vecino), en su propia transacción.

```json
{ "ids": [16, 21] }
```

Responde **200**:

```json
{ "desestimados": [16], "omitidos": [{ "id": 21, "motivo": "Ya no está marcado para desestimar" }] }
```

- `omitidos`: los que no se desestimaron y por qué: ya no están marcados (otro operador lo revisó mientras tanto), son de otro organismo, no existen o su incidente se cerró.
- `ids` vacío, con algo que no es un id, o con más de 1000: **400** `DATOS_INVALIDOS`. Un operador sin organismo: **403** `SIN_PERMISO`.

### `POST /api/reportes/:id/revision`
El operador verifica o desestima un reporte pendiente. Requiere sesión de `OPERADOR` o `ADMINISTRADOR` del organismo del reporte.

```json
{ "decision": "DESESTIMADO", "comentario": "La foto es de otro lugar" }
```

| Campo | Obligatorio | Valor |
|---|---|---|
| `decision` | sí | `VERIFICADO` o `DESESTIMADO` |
| `comentario` | no | Texto libre, hasta 1000 caracteres. Queda en la bitácora del incidente |

Responde **200** con el resultado:

```json
{
  "id": 12,
  "estadoVerificacion": "DESESTIMADO",
  "incidente": { "id": 9, "estado": "DESESTIMADO" },
  "vecino": { "reputacion": 33.33 }
}
```

Actualiza la reputación del vecino, el estado del incidente, su cantidad de reportes (un desestimado deja de contar) y su bitácora, todo junto (ver "Resultado de la verificación y reputación del vecino" en `docs/calculos.md`). `incidente` es el principal si se unió a otro, y `null` si el reporte quedó sin incidente.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta la decisión, no es una de las dos, o el comentario es muy largo |
| 403 `SIN_PERMISO` | El reporte es de un incidente de otro organismo |
| 404 `REPORTE_NO_ENCONTRADO` | El reporte no existe |
| 409 `REPORTE_YA_REVISADO` | Ya no está pendiente: lo revisó otro operador o el sistema lo verificó al recibirlo |
| 409 `INCIDENTE_CERRADO` | Su incidente (el principal, si se unió a otro) ya está resuelto o desestimado. El reporte queda pendiente y la reputación no cambia |

### `POST /api/ia/clasificar-foto`
Sugiere la categoría y la gravedad a partir de la foto (F06), para precargarlas en el formulario de reporte. Requiere sesión de `VECINO`. El vecino siempre tiene la última palabra: puede cambiar lo sugerido.

Va como **`multipart/form-data`** con un solo campo, `foto` (mismos formatos y reglas que en `POST /api/reportes`; una foto a la que le faltan los últimos bytes se clasifica con lo que llegó, igual que la acepta el reporte). La foto **no se guarda**: solo se usa para la consulta.

La respuesta puede tardar hasta `IA_TIMEOUT_MS` (30 s por defecto). El cliente **no tiene que frenar el formulario** mientras espera: el vecino puede elegir la categoría a mano y enviar sin la sugerencia.

Responde **200**:

```json
{ "categoriaId": 3, "severidad": "GRAVE", "registroIaId": 41 }
```

Al enviar el reporte, se mandan los tres valores tal cual como `categoriaSugeridaId`, `severidadSugerida` y `registroIaId`.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta la foto o no es JPG/PNG |
| 503 | `IA_NO_DISPONIBLE` | La IA no respondió a tiempo (`IA_TIMEOUT_MS`), falló, no hay clave configurada o devolvió algo inválido (por ejemplo, una categoría que no existe). El cliente sigue sin sugerencia: el vecino elige a mano y el reporte se envía igual. |

Cada consulta, buena o mala, queda en `registro_ia` (modelo, duración, respuesta o motivo del fallo).

### `POST /api/reportes/:id/separacion`
Un operador saca un reporte que el sistema agrupó por error y lo deja solo en un incidente nuevo (F05). Requiere sesión de `OPERADOR` o `ADMINISTRADOR` del organismo del incidente.

```json
{ "comentario": "Es otro pozo, en la vereda de enfrente" }
```

`comentario` es opcional (hasta 1000 caracteres) y queda en la bitácora de los dos incidentes.

Responde **200**:

```json
{
  "reporteId": 15,
  "incidenteNuevo": { "id": 23, "estado": "REGISTRADO", "cantidadReportes": 1, "severidad": "LEVE" },
  "incidenteOriginal": { "id": 9, "estado": "VERIFICADO", "cantidadReportes": 2, "severidad": "GRAVE" }
}
```

- **Incidente nuevo:** toma la categoría, el punto, la dirección y la severidad del reporte, y la vigencia de su categoría contada desde que llegó el reporte (un temporal viejo puede nacer vencido). Queda sin área asignada (hay que derivarlo de nuevo).
- **Incidente original:** pierde un reporte y se recalculan su severidad consolidada y su primer reporte. Si estaba en el punto del reporte separado, pasa al punto y la dirección del reporte que llegó primero de los que le quedan.
- **Estado de los dos:** el que dicen sus reportes (ver "Estado del incidente según sus reportes" en `docs/calculos.md`). El nuevo queda `VERIFICADO` si el reporte estaba verificado y `REGISTRADO` si está pendiente; el original vuelve a `REGISTRADO` si se le fue el único verificado. Cada cambio deja un `CAMBIO_ESTADO` sin usuario.
- Los dos quedan con un movimiento `SEPARACION` que apunta al otro, y se recalcula su prioridad.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | El comentario es muy largo |
| 403 `SIN_PERMISO` | El incidente es de otro organismo |
| 404 `REPORTE_NO_ENCONTRADO` | El reporte no existe |
| 409 `UNICO_REPORTE` | Es el único reporte propio no desestimado del incidente: no hay de qué separarlo. Los de los incidentes unidos no cuentan, porque al deshacer la unión se van |
| 409 `REPORTE_DESESTIMADO` | El reporte está desestimado |
| 409 `INCIDENTE_UNIDO` | Su incidente está unido a otro: primero hay que deshacer la unión (`DELETE /api/incidentes/:id/union`) |
| 409 `REPORTE_SIN_INCIDENTE` | El reporte no está en ningún incidente |

### Cola de verificación con IA

El operador procesa con la IA los reportes pendientes de su organismo: la IA mira cada foto, publica sola los que muestran lo reportado con el lugar probado, marca para desestimar los que no muestran un problema de la vía pública y deja el resto para revisión manual. El avance se sigue en un log (ver "Cola de verificación con IA" en `docs/calculos.md`). Requiere sesión de `OPERADOR` o `ADMINISTRADOR`, de un usuario con organismo.

#### `POST /api/ia/procesar-cola`
Empieza a procesar los pendientes del organismo que la IA todavía no miró (los de `GET /api/reportes/pendientes`, sin los de incidentes cerrados ni los que ya tienen un paso `CLASIFICADO`; los que fallaron vuelven a entrar), del más viejo al más nuevo, y responde enseguida con **202**: el procesamiento sigue en segundo plano.

```json
{ "procesoId": "5b1c0e4e-8f7a-4c1e-9d3b-2a6f0c9e7d11", "total": 6 }
```

| Error | Cuándo |
|---|---|
| 409 `PROCESO_EN_CURSO` | Ya hay un procesamiento en curso en el organismo (uno a la vez) |
| 409 `COLA_VACIA` | No hay reportes pendientes que la IA no haya mirado |

#### `GET /api/ia/procesos/:id`
El log del procesamiento y su resumen. Mientras `enCurso` es `true`, conviene consultarlo cada 1 o 2 segundos.

```json
{
  "id": "5b1c0e4e-8f7a-4c1e-9d3b-2a6f0c9e7d11",
  "enCurso": false,
  "iniciadoEn": "2026-10-20T15:02:11.204Z",
  "eventos": [
    {
      "id": 41,
      "creadoEn": "2026-10-20T15:02:14.733Z",
      "estado": "CLASIFICADO",
      "detalle": "La IA ve Pozo en la calzada, GRAVE; el vecino eligió Pozo en la calzada, GRAVE. Se ve un pozo profundo en la calzada.",
      "reporte": {
        "id": 16,
        "categoria": { "id": 1, "nombre": "Pozo en la calzada" },
        "severidadDeclarada": "GRAVE",
        "foto": { "id": 16, "url": "/api/fotos/16" },
        "incidenteId": 13
      },
      "propuesta": {
        "registroIaId": 7,
        "esProblemaViaPublica": true,
        "categoriaId": 1,
        "severidad": "GRAVE",
        "mismoProblema": null,
        "datosPersonales": false,
        "explicacion": "Se ve un pozo profundo en la calzada."
      }
    }
  ],
  "resumen": { "total": 6, "procesados": 6, "publicados": 3, "publicadosConSugerencia": 1, "derivados": 1, "desestimados": 1, "errores": 1, "tiempoMedioMs": 3100, "costoUsd": 0.0013 }
}
```

- `estado` de cada evento: `EN_PROCESO`, `CLASIFICADO`, `PUBLICADO`, `REVISION_MANUAL` o `ERROR`. Cada reporte termina en uno de los tres últimos.
- `REVISION_MANUAL` dice en `detalle` por qué: la foto no muestra un problema de la vía pública (desestimar sugerido), la IA ve otra categoría o gravedad, se ve una cara o una patente, la foto está repetida, es vieja, se sacó lejos o no trae ubicación y nada la corrobora, o un operador lo revisó mientras la IA lo procesaba. `ERROR` es solo cuando la IA o la foto fallaron. La tabla completa está en `docs/calculos.md`.
- Un desestimar sugerido termina en `REVISION_MANUAL` y su `propuesta` dice `esProblemaViaPublica: false`. El reporte sigue `PENDIENTE_REVISION`: la IA nunca desestima, lo confirma un operador. En el resumen cuenta en `desestimados` y no en `derivados`.
- `resumen.publicadosConSugerencia`: de los publicados, en cuántos el vecino había aceptado la sugerencia de la IA al cargarlo (ahí la IA coincide consigo misma).
- `propuesta` viene solo en los `CLASIFICADO`: es lo que respondió la IA, para "ver la propuesta". `mismoProblema` es `null` si no había un reporte verificado del incidente para comparar. `reporte.incidenteId` es el incidente (el principal, si se unió a otro), para "ver el reporte".
- `resumen.costoUsd` es `null` si el modelo de `IA_MODELO` no tiene precio cargado.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | El id no es un UUID |
| 403 `SIN_PERMISO` | El procesamiento es de otro organismo |
| 404 `PROCESO_NO_ENCONTRADO` | No existe |

#### `GET /api/ia/procesos`
Los últimos 10 procesamientos del organismo, del más nuevo al más viejo. Sirve para que el panel retome el que está en curso.

```json
{ "procesos": [{ "id": "5b1c0e4e-…", "iniciadoEn": "2026-10-20T15:02:11.204Z", "reportes": 6, "publicados": 3, "derivados": 1, "desestimados": 1, "errores": 1, "enCurso": false }] }
```

## Mapa público
Rutas públicas: el mapa se ve sin iniciar sesión.

Lo que **nunca** aparece: incidentes desestimados, caducados (o temporales cuya vigencia ya pasó) y los que un operador unió a otro.

### `GET /api/incidentes`
Los puntos del mapa. Todos los filtros son opcionales y se combinan entre sí:

| Parámetro | Ejemplo | Qué filtra |
|---|---|---|
| `bbox` | `-68.1,-38.97,-68.03,-38.93` | El rectángulo que se ve en pantalla: **oeste,sur,este,norte** en grados. Conviene mandarlo siempre, para no traer toda la ciudad. Un punto justo sobre el borde cuenta como adentro. |
| `cerca` | `-38.95,-68.06,20000` | **El rango del vecino**: `lat,lon,radio` (radio en metros, hasta 100000). Solo lo que está a menos de esa distancia del punto. Se combina con `bbox` y con los demás filtros. El feed lo acepta igual. |
| `categoriaId` | `3` | Una categoría (`GET /api/categorias`) |
| `estado` | `REGISTRADO` | `REGISTRADO`, `VERIFICADO`, `DERIVADO`, `EN_EJECUCION` o `RESUELTO` |
| `desde` / `hasta` | `2026-10-01` | Fecha del primer reporte. Con solo la fecha se toma el día completo en hora de Argentina; también aceptan fecha y hora ISO 8601. |
| `dia` | `2026-11-28` | **El mapa de un día anterior**, de hoy hasta 7 días atrás (en hora de Argentina): los incidentes con algún reporte no desestimado registrado ese día, **aunque después hayan caducado o se hayan resuelto**. No se combina con `desde` ni `hasta`. |
| `barrio` | `Villa Ceferino` | Un barrio, escrito tal como lo devuelve [`GET /api/barrios`](#get-apibarrios) (incluido `Sin barrio`). Los incidentes que todavía no tienen dirección no entran en ningún barrio. |

Responde **200**, del más nuevo al más viejo:

```json
{
  "incidentes": [
    {
      "id": 9,
      "lat": -38.9516,
      "lon": -68.0591,
      "categoriaId": 3,
      "categoriaNombre": "Cordón sin rampa",
      "estado": "REGISTRADO",
      "enRevision": true,
      "primerReporteEn": "2026-10-06T15:15:33.494Z",
      "cantidadReportes": 1,
      "vigente": true
    }
  ]
}
```

`vigente` es `false` en lo que ya no está en el mapa de hoy (caducó o se le venció la vigencia): solo aparece pidiendo un `dia`.

`enRevision` es `true` mientras el incidente está `REGISTRADO` (todavía sin verificar): conviene mostrarlo distinto. `categoriaNombre` viene aunque la categoría esté desactivada (`GET /api/categorias` solo lista las activas). Un filtro inválido responde **400** `DATOS_INVALIDOS` con `detalles`.

### `GET /api/incidentes/:id`
La ficha que se abre al tocar un punto. Si el incidente se unió a otro, responde con el **principal** (el `id` de la respuesta puede ser distinto del pedido).

```json
{
  "id": 9,
  "lat": -38.9516,
  "lon": -68.0591,
  "categoria": { "id": 3, "nombre": "Cordón sin rampa" },
  "estado": "REGISTRADO",
  "enRevision": true,
  "severidad": "MODERADA",
  "primerReporteEn": "2026-10-06T15:15:33.494Z",
  "cantidadReportes": 1,
  "cantidadVecinos": 1,
  "cantidadConfirmaciones": 2,
  "direccion": "Lago Huechulafquen, Villa Ceferino",
  "fotos": [{ "id": 1, "url": "/api/fotos/1" }],
  "fotoCierre": null,
  "resueltoEn": null,
  "derivadoA": null,
  "tipoVigencia": "TEMPORAL",
  "vigenteHasta": "2026-12-01T19:02:11.000Z",
  "vigente": true
}
```

- `vigente`: si sigue en el mapa de hoy. Un incidente que caducó (o se le venció la vigencia) **se puede leer 7 días más**, con `vigente: false`, para volver a un día anterior y ver qué pasó: la ficha, sus reportes, cada publicación y los comentarios. Mientras tanto no se confirma, no se sigue, no se comenta ni se le da me gusta (**404**, como si no existiera).

- `tipoVigencia` y `vigenteHasta` (F12): `TEMPORAL` vence en `vigenteHasta`; `PERMANENTE` no vence y `vigenteHasta` es `null`. La ficha muestra «Vigente hasta el …» o «Permanente».
- `derivadoA`: el área que le corresponde, `{ "id": 4, "nombre": "Bacheo" }`, para mostrar «Le corresponde al área de Bacheo». Es la que le asignó el operador al derivarlo o, si todavía no lo derivó, la de su categoría: no quiere decir que ya se derivó (eso lo dice `estado`). `null` mientras está en revisión (`enRevision`).
- `severidad`: la gravedad consolidada del incidente (`LEVE`, `MODERADA` o `GRAVE`).
- `cantidadVecinos`: cuántas personas distintas lo reportaron, sumando los incidentes que se le unieron.
- `cantidadConfirmaciones`: cuántos vecinos distintos confirmaron que el problema sigue (el botón «Sigue estando»), sumando los incidentes que se le unieron. Cuenta también a los que lo reportaron.
- `fotos`: las de todos esos reportes, salvo las de reportes desestimados. `url` ya incluye `/api`: la web la usa tal cual (pasa por el proxy); la app, que tiene la base terminada en `/api`, arma `fotos/<id>` sobre esa base.
- `resueltoEn`: cuándo se resolvió (F09); `null` mientras no esté `RESUELTO`.
- `fotoCierre`: la foto del después (F09), la que cerró el incidente, para mostrarla junto a `fotos` (el antes). `null` mientras el incidente no esté `RESUELTO`: los intentos de cierre rechazados u observados no se publican.
- `direccion`: `"<calle> <altura>, <barrio>"`, según Nominatim (OpenStreetMap), del primer reporte del incidente. El barrio es lo que está después de la última coma. Si falta algo:
  - Sin altura (en Neuquén es lo más común): `"Lago Huechulafquen, Villa Ceferino"`.
  - Sin barrio: `"Ruta 22 1500, Sin barrio"`.
  - Sin calle: solo el barrio, `"Villa Ceferino"`.
  - Sin nada cargado cerca: `"Sin barrio"`.
  - `null` mientras todavía no se completó (unos segundos después de reportar, o más si Nominatim no respondía).

Desestimado, caducado hace más de 7 días o inexistente: **404** `INCIDENTE_NO_ENCONTRADO`. Un id que no es un entero positivo (o no entra en la base): **400** `DATOS_INVALIDOS`.

### `GET /api/incidentes/feed`
La pantalla de inicio: los mismos incidentes que el mapa, en el mismo orden (del más nuevo al más viejo), con sus fotos y de a páginas. Pública, sin sesión. Acepta los filtros de [`GET /api/incidentes`](#get-apiincidentes) y además:

| Parámetro | Ejemplo | Qué hace |
|---|---|---|
| `limite` | `20` | Cuántos incidentes trae la página, de 1 a 50 (20 por defecto) |
| `cursor` | `WzE3OTI0OTY4...` | Dónde sigue: el `siguiente` de la página anterior, tal cual. Sin él, trae la primera |

Responde **200**:

```json
{
  "incidentes": [
    {
      "id": 17,
      "lat": -38.9573,
      "lon": -68.0701,
      "categoria": { "id": 2, "nombre": "Vereda rota" },
      "estado": "VERIFICADO",
      "enRevision": false,
      "severidad": "LEVE",
      "primerReporteEn": "2026-10-20T11:46:46.380Z",
      "cantidadReportes": 2,
      "cantidadVecinos": 1,
      "direccion": "Domingo Faustino Sarmiento 765, Área Centro Sur",
      "resueltoEn": null,
      "derivadoA": { "id": 2, "nombre": "Veredas" },
      "fotos": [{ "id": 19, "url": "/api/fotos/19" }, { "id": 23, "url": "/api/fotos/23" }],
      "cantidadFotos": 2,
      "cantidadMeGusta": 11,
      "cantidadComentarios": 9
    }
  ],
  "siguiente": "WzE3OTI0OTY4MDYzODAwMDAsMTdd"
}
```

- `siguiente` es `null` en la última página. El cursor es opaco: no hay que armarlo ni interpretarlo.
- La paginación es por cursor y no por número de página: si entra un incidente nuevo mientras alguien scrollea, la página siguiente no repite el último que vio. Para ver los nuevos, se vuelve a pedir sin cursor.
- `fotos`: hasta 5, las primeras que se cargaron, con la misma regla que la ficha (sin las de reportes desestimados, sumando las de los incidentes unidos). `cantidadFotos` dice cuántas hay en total, para mostrar «+3» en el carrusel.
- `severidad` es la consolidada del incidente (`LEVE`, `MODERADA` o `GRAVE`). `cantidadVecinos`, `direccion` y `derivadoA` son los de la ficha.
- `cantidadMeGusta` suma los de todos sus reportes; `cantidadComentarios`, los de sus reportes más los del incidente y los de sus unidos. Con la misma regla que las fotos: sin reportes desestimados ni eliminados, y sin comentarios eliminados. El detalle de cada uno está en [Social](#social).

Un `cursor` que no se puede leer, un `limite` fuera de rango o un filtro inválido: **400** `DATOS_INVALIDOS` con `detalles`.

### `POST /api/incidentes/:id/confirmaciones` · `GET /api/incidentes/:id/confirmacion`
Un vecino confirma que el problema sigue (F12), una sola vez por incidente, y la ficha pregunta si ya lo hizo. Requieren sesión de `VECINO`: sin sesión, **401**; operador o administrador, **403**. Igual que la ficha, pedir un incidente unido a otro es pedir el principal.

`POST` no lleva cuerpo. Responde **201** con el principal, el contador nuevo y la vigencia de la ficha:

```json
{ "incidenteId": 9, "cantidadConfirmaciones": 3, "vigenteHasta": "2026-12-01T19:02:11.000Z" }
```

- En un incidente temporal renueva la vigencia: vence a los días de su categoría contados desde ahora, salvo que ya venciera más tarde. Uno permanente no cambia. `vigenteHasta` es la fecha que queda (`null` en uno permanente), para que la ficha la muestre sin volver a pedirla.
- Recalcula la prioridad. La confirmación de quien ya lo reportó renueva la vigencia pero no suma evidencia (EVIDENCIAS en [`calculos.md`](calculos.md)).
- Se puede confirmar uno pendiente de revisión (`enRevision`), porque se ve en el mapa.

| Status | Código | Cuándo |
|---|---|---|
| 404 | `INCIDENTE_NO_ENCONTRADO` | No existe |
| 409 | `INCIDENTE_CERRADO` | Está resuelto o desestimado |
| 409 | `INCIDENTE_CADUCADO` | Caducó o se le venció la vigencia, aunque la tarea diaria todavía no lo haya marcado |
| 409 | `YA_CONFIRMADO` | El vecino ya lo confirmó, o confirmó uno de los incidentes que se le unieron |

`GET` responde **200** con `{ "confirmado": true }`, contando también lo que confirmó en los incidentes que se le unieron. Inexistente: **404**.

### `POST /api/incidentes/:id/union`
Un operador marca que el incidente `:id` es el mismo problema que otro, el **principal** (F05). Requiere sesión de `OPERADOR` o `ADMINISTRADOR`, y los dos incidentes tienen que ser de su organismo.

```json
{ "principalId": 9, "comentario": "Es el mismo pozo" }
```

`comentario` es opcional (hasta 1000 caracteres) y queda en la bitácora de los dos.

Unir **no borra ni mueve nada**:
- El duplicado apunta al principal y conserva su estado, sus contadores y sus reportes. Deja de verse en el mapa, y su ficha (`GET /api/incidentes/:id`) muestra la del principal.
- El principal suma la cantidad de reportes del duplicado, y se recalculan su severidad consolidada y su primer reporte con los reportes de los dos. Su estado no cambia: por eso el duplicado no puede estar más avanzado que el principal (`REGISTRADO` < `VERIFICADO` < `DERIVADO` < `EN_EJECUCION`). Si lo está, hay que unir al revés.
- Se pueden unir incidentes de categorías distintas: el principal conserva la suya.
- Los dos quedan con un movimiento `FUSION` que apunta al otro, y se recalcula su prioridad.

Responde **200**:

```json
{ "id": 14, "principal": { "id": 9, "estado": "VERIFICADO", "cantidadReportes": 3, "severidad": "GRAVE" } }
```

Hay un solo nivel de unión: no se forman cadenas.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta `principalId` o no es un id válido |
| 403 `SIN_PERMISO` | Alguno de los dos es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | Alguno de los dos no existe |
| 409 `MISMO_INCIDENTE` | `principalId` es el mismo incidente |
| 409 `YA_UNIDO` | El incidente ya está unido a otro |
| 409 `PRINCIPAL_UNIDO` | El principal está unido a otro: hay que unir con ese |
| 409 `TIENE_UNIDOS` | El incidente tiene otros unidos, así que no puede unirse a otro |
| 409 `INCIDENTE_CERRADO` | Alguno de los dos está resuelto, desestimado o caducado |
| 409 `DUPLICADO_MAS_AVANZADO` | El duplicado está más avanzado en su gestión que el principal: hay que unir al revés |

### `DELETE /api/incidentes/:id/union`
Deshace la unión del incidente `:id` con su principal: el principal deja de contar los reportes del duplicado. Mismos permisos que unir. Los dos quedan con un movimiento `SEPARACION` que apunta al otro, y se recalcula su prioridad.

Si mientras estuvieron unidos no se revisó ningún reporte, los dos quedan exactamente como estaban antes de unirlos. Si se revisó alguno, cada uno toma el estado que dicen sus propios reportes (ver "Estado del incidente según sus reportes" en `docs/calculos.md`), con un `CAMBIO_ESTADO` sin usuario: por ejemplo, un duplicado cuyo único reporte se desestimó vuelve `DESESTIMADO`.

Responde **200** con el principal ya sin el duplicado:

```json
{ "id": 14, "principal": { "id": 9, "estado": "VERIFICADO", "cantidadReportes": 1, "severidad": "LEVE" } }
```

| Error | Cuándo |
|---|---|
| 403 `SIN_PERMISO` | Alguno de los dos es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `NO_UNIDO` | El incidente no está unido a otro |

### `GET /api/fotos/:id`
Pública, con sesión opcional. Devuelve el archivo de la foto con su `Content-Type`: `image/webp` para las guardadas desde que se convierten, o `image/jpeg` / `image/png` para las anteriores que todavía no se pasaron a WebP. Sale sin EXIF: los datos de la cámara quedan en la base.

Quién ve cada foto:

| Quién pide | Qué fotos ve |
|---|---|
| Cualquiera, sin sesión | Las que se ven en el mapa: las de un reporte **no desestimado ni eliminado por su autor** cuyo incidente (o su principal, si se unió a otro) aparece en `GET /api/incidentes`. |
| El dueño del reporte | Además, todas las de sus reportes, aunque estén desestimados o eliminados, o el incidente ya no esté en el mapa. |
| `OPERADOR` o `ADMINISTRADOR` | Además, todas las de los incidentes de su organismo, en cualquier estado. El organismo es el del área a la que se derivó el incidente o, si todavía no se derivó, el del área de su categoría. Si se unió a otro, manda el principal. Un administrador sin organismo ve solo las del mapa. |

Las fotos del cierre (`POST /api/incidentes/:id/cierre`) siguen otra regla: sin sesión se ve solo la que cerró un incidente `RESUELTO` y visible (la de `fotoCierre` en la ficha); el operador o administrador del organismo ve las de todos los intentos.

Cualquier otra responde igual que una que no existe: **404** `FOTO_NO_ENCONTRADA`.

- **Sin sesión** se puede usar directo en un `<img src="/api/fotos/7">` o en `Image.network`. Así la muestran el mapa y la ficha pública.
- **Con sesión**, el token va en el encabezado `Authorization: Bearer ...`, como en cualquier ruta protegida. Un `<img>` o `Image.network` no lo mandan: la web baja el archivo con su cliente y lo muestra desde una URL local (`FotoConSesion`), y la app lo baja con dio. Es lo que hace «mis reportes» y lo que va a usar la ficha de gestión del operador.
- Si el token venció o no es válido, responde **401** (`TOKEN_VENCIDO` o `TOKEN_INVALIDO`) aunque la foto sea del mapa: el cliente renueva la sesión y la vuelve a pedir.
- Caché de una hora: `Cache-Control: public, max-age=3600` sin sesión y `private, max-age=3600` con sesión (solo la guarda el navegador de quien la pidió). Todas llevan `Vary: Authorization`.

## Consulta en lenguaje natural

### `POST /api/consultas/interpretar`
Interpreta un pedido con palabras propias (F15): **ver problemas en el mapa** o **ir caminando de un lugar a otro**. Requiere sesión, de cualquier rol. La IA **solo dice qué pidió la persona**: no busca ni ve ningún incidente, coordenada ni ubicación. El servidor valida lo que propone contra las listas, ubica los lugares y la app muestra la `descripcion` para confirmar o corregir antes de buscar.

```json
{ "texto": "Necesito ir de acá al hospital en silla de ruedas", "ubicacion": { "lat": -38.9555, "lon": -68.0951 } }
```

- `texto` es obligatorio, de hasta 500 caracteres (sin contar los espacios de los bordes).
- `ubicacion` es opcional: dónde está el teléfono, si la persona dio permiso. Sirve para «acá», «cerca mío» y «el más cercano». No se le pasa a la IA.

La respuesta (**200**) tiene un `tipo`:

**`MAPA`**: los filtros de [`GET /api/incidentes`](#get-apiincidentes) y, si nombró un lugar, dónde centrar el mapa.

```json
{
  "tipo": "MAPA",
  "filtros": { "categoriaId": 1, "estado": null, "desde": "2026-12-01", "hasta": "2026-12-07", "barrio": null },
  "centro": { "nombre": "Escuela Especial N° 6", "lat": -38.9561, "lon": -68.0989, "ubicacionActual": false, "enZona": true },
  "descripcion": "Entendí: categoría Pozo en la calzada, cerca de Escuela Especial N° 6, reportados del 01/12/2026 al 07/12/2026.",
  "registroIaId": 52
}
```

**`RECORRIDO`**: el origen, el destino y el perfil para [`GET /api/recorridos`](#get-apirecorridos).

```json
{
  "tipo": "RECORRIDO",
  "origen": { "nombre": "Tu ubicación", "lat": -38.9555, "lon": -68.0951, "ubicacionActual": true, "enZona": true },
  "destino": { "nombre": "Hospital de Área Programa Neuquén \"Bouquet Roldán\"", "lat": -38.9573, "lon": -68.0934, "ubicacionActual": false, "enZona": true },
  "perfil": { "id": 1, "nombre": "Silla de ruedas" },
  "descripcion": "Entendí: un recorrido a pie desde tu ubicación hasta Hospital de Área Programa Neuquén \"Bouquet Roldán\", para silla de ruedas.",
  "registroIaId": 53
}
```

- **Filtros:** un filtro que no aplica va en `null`. Las fechas son días (`AAAA-MM-DD`). Lo que la IA propone se valida contra las categorías activas, los estados del mapa y los barrios de [`GET /api/barrios`](#get-apibarrios), sin distinguir mayúsculas ni tildes. Lo que no está se **descarta** y se avisa al final de `descripcion`.
- **Lugares** (`centro`, `origen`, `destino`), en este orden:
  1. «Acá», «mi ubicación», «cerca mío»: la `ubicacion` del pedido, con `ubicacionActual: true`. Sin `ubicacion`, `lat` y `lon` vienen en `null` y `enZona` también: la app pide la ubicación del teléfono.
  2. «La escuela más cercana», «un centro de salud»: el punto de interés de esa clase más cercano al otro punto del recorrido o a la `ubicacion`. Sin ninguno de los dos, uno de la zona piloto.
  3. Un nombre: primero un punto de interés con todas esas palabras («escuela 132» encuentra «Escuela Primaria N° 132 "Ceferino Namuncurá"»), con los de la zona piloto primero; si no hay, la primera dirección que encuentra [`GET /api/geocodificacion`](#get-apigeocodificacion).
  - `enZona` dice si el punto queda dentro de una zona piloto activa. Si no, la `descripcion` avisa que ahí no se calculan recorridos.
  - Un lugar que no se encuentra (o si Nominatim falla) vuelve en `null` con un aviso, y la app deja elegirlo en la pantalla.
- **Perfil:** el que nombró, de los activos de [`GET /api/perfiles-movilidad`](#get-apiperfiles-movilidad); si no nombró ninguno, el de la persona (la `descripcion` lo aclara); si no tiene, `null`.
- Sin destino, la `descripcion` avisa que falta. Si el origen y el destino son el mismo lugar, también.
- `descripcion` la arma el servidor con lo ya validado: nunca nombra algo descartado.
- Cada llamada a la IA queda en `registro_ia` (tipo `CONSULTA_NATURAL`) con el usuario, salga bien o mal.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta `texto`, no es un texto o tiene más de 500 caracteres, o `ubicacion` no tiene `lat` y `lon` válidos |
| 401 | `NO_AUTENTICADO` | Sin sesión |
| 422 | `CONSULTA_NO_ENTENDIDA` | El texto está vacío, no es un pedido sobre problemas de la vía pública ni sobre cómo llegar a un lugar, o la IA no respondió o respondió algo inválido. El mensaje sugiere usar los filtros: la app ofrece los filtros comunes. |

## Social
El feed de publicaciones, los me gusta y los comentarios. **Leer es público**, como el mapa; con sesión (opcional), cada reporte dice si ya le diste me gusta (`yaMeGusta`) y cada comentario si es tuyo (`esMio`). **Dar me gusta y comentar** es solo de vecinos con sesión (#149). Van bajo `/api/social` para no chocar con las del operador: `POST /api/incidentes/:id/comentarios` es la bitácora, no un comentario público. Lo de cada **reporte** (una foto de un vecino) va aparte de lo del **incidente** (el problema en general).

Valen las mismas reglas que en la ficha: un incidente unido a otro responde con el principal; los reportes desestimados o que su autor eliminó no se muestran, y los comentarios eliminados tampoco.

**Del autor no se publica nada que lo identifique**, ni el nombre ni el id. Dentro de cada incidente es `{ "numero": 2, "nombre": "Vecino 2", "sistema": false }`: los vecinos que participan (reportaron una foto visible o comentaron en el incidente, en uno de sus unidos o en una de sus fotos) se numeran por orden de llegada, y si llegaron en el mismo instante, por id. El mismo vecino tiene el mismo número en todo el incidente, así se sigue una conversación; en otro incidente puede tener otro número, así no se puede saber si dos incidentes los reportó la misma persona. Si se unen dos incidentes o se desestima un reporte, la numeración puede correrse.

**SnapIt también comenta**: cuando un reporte se publica, lo agradece en los comentarios del reporte («¡Gracias por tu reporte! Ya está publicado. Le corresponde al área de Bacheo.»), y cuando su incidente se resuelve lo cuenta en cada reporte publicado del problema («¡Listo! El área de Bacheo resolvió este problema. Gracias por reportarlo.»). Su autor es `{ "numero": null, "nombre": "SnapIt", "sistema": true }`: no se numera ni le corre el número a ningún vecino. Los clientes lo muestran con el logo.

### `GET /api/social/feed`
El feed de publicaciones: **cada reporte publicado** (`VERIFICADO`, sin eliminar) de un incidente que se ve es una publicación, del más nuevo al más viejo. Un mismo problema reportado por varios vecinos sale una vez por cada uno; la línea `incidente` lleva a la ficha del problema. Acepta los mismos filtros que `GET /api/incidentes/feed` (sobre el incidente de cada reporte) y la misma paginación (`limite`, de 1 a 50, 20 por defecto, y `cursor` con el `siguiente` de la página anterior).

```json
{
  "reportes": [
    {
      "id": 25,
      "incidenteId": 21,
      "descripcion": null,
      "creadoEn": "2026-11-19T11:24:22.226Z",
      "autor": { "numero": 1, "nombre": "Vecino 1", "sistema": false },
      "fotos": [{ "id": 25, "url": "/api/fotos/25" }],
      "cantidadMeGusta": 0,
      "cantidadComentarios": 1,
      "yaMeGusta": false,
      "comentariosRecientes": [
        { "id": 40, "texto": "Gracias por reportarlo…", "creadoEn": "2026-10-06T15:15:40.000Z", "editadoEn": null, "autor": { "numero": null, "nombre": "SnapIt", "sistema": true }, "esMio": false }
      ],
      "categoria": { "id": 1, "nombre": "Pozo en la calzada" },
      "severidad": "MODERADA",
      "direccion": "Antártida Argentina 3800, Huiliches",
      "lat": -38.947136,
      "lon": -68.111708,
      "derivadoA": { "id": 4, "nombre": "Bacheo" },
      "incidente": { "id": 21, "estado": "DERIVADO", "resueltoEn": null, "cantidadVecinos": 1 }
    }
  ],
  "siguiente": "WzE3OTI1MDMwNTM1MDc4MTYsMjNd"
}
```

- `categoria` es la del incidente (un operador la puede haber corregido); `severidad`, la que declaró el vecino; `direccion` y el punto, los del reporte.
- `derivadoA`: el área que atiende el problema, como en el feed de incidentes.
- `comentariosRecientes`: los dos comentarios más recientes de la publicación (o menos, si tiene menos), del más viejo al más nuevo y con la misma forma que en `GET /api/social/reportes/:id/comentarios`. Son una vista previa, como en Instagram: el resto se lee en la publicación. Se piden en una sola consulta para toda la página.
- `incidente.estado` dice en qué está el problema (`RESUELTO` con `resueltoEn` cuando se cerró) y `cantidadVecinos`, cuántos vecinos lo reportaron.

### `GET /api/social/incidentes/:id/reportes`
Los reportes que forman el incidente, del más viejo al más nuevo:

```json
{
  "incidenteId": 17,
  "reportes": [
    {
      "id": 19,
      "incidenteId": 17,
      "descripcion": "Una baldosa rota frente al kiosco",
      "lat": -38.9516,
      "lon": -68.0591,
      "creadoEn": "2026-10-20T11:46:46.388Z",
      "autor": { "numero": 1, "nombre": "Vecino 1", "sistema": false },
      "fotos": [{ "id": 19, "url": "/api/fotos/19" }],
      "cantidadMeGusta": 7,
      "cantidadComentarios": 3,
      "yaMeGusta": false
    }
  ]
}
```

`lat` y `lon` son el punto donde se sacó cada reporte: el mapa dibuja un pin por reporte al acercarse.

Incidente desestimado, caducado hace más de 7 días o inexistente: **404** `INCIDENTE_NO_ENCONTRADO`.

### `GET /api/social/incidentes/:id/comentarios`
Los comentarios sobre el incidente en general (no los de sus fotos), también los que se hicieron en un incidente que después se le unió, del más viejo al más nuevo:

```json
{
  "incidenteId": 17,
  "comentarios": [
    {
      "id": 108,
      "texto": "Hay una escuela a dos cuadras, es urgente.",
      "creadoEn": "2026-10-20T16:46:46.388Z",
      "editadoEn": null,
      "autor": { "numero": 4, "nombre": "Vecino 4", "sistema": false },
      "esMio": false
    }
  ]
}
```

`editadoEn` es `null` si nunca se editó. Mismos errores que la anterior.

### `GET /api/social/reportes/:id`
Un reporte suelto, con la misma forma que cada elemento de `GET /api/social/incidentes/:id/reportes`. `incidenteId` es el que ve el público: el principal, si el suyo se unió a otro. El número del autor es el de ese incidente.

Si lo quitó un administrador (moderación), responde **410** `REPORTE_QUITADO` con el mensaje «Esta publicación fue eliminada por un administrador. Motivo: …», para que quien siga un link viejo sepa qué pasó. Si lo eliminó su autor, **404** como cualquier reporte que no se ve.

### `GET /api/social/reportes/:id/comentarios`
Los comentarios de un reporte, con la misma forma que los del incidente (`{ "comentarios": [...] }`) y los números del incidente del reporte.

En las dos: un reporte desestimado, eliminado, de un incidente que no se ve o inexistente responde **404** `REPORTE_NO_ENCONTRADO`. Un id inválido, **400** `DATOS_INVALIDOS`.

### `POST` y `DELETE /api/social/reportes/:id/me-gusta`
Da o quita el me gusta del vecino de la sesión. Darlo dos veces no lo duplica, y quitar uno que no se dio no falla. Responde **200** con el contador nuevo:

```json
{ "reporteId": 25, "cantidadMeGusta": 4, "yaMeGusta": true }
```

### `POST /api/social/reportes/:id/comentarios`
Comenta un reporte. Cuerpo `{ "texto": "..." }`, de 1 a 1000 caracteres (se recortan los espacios de los bordes). Responde **201** con el comentario, con la misma forma que en la lista (`esMio: true`).

### `POST /api/social/incidentes/:id/comentarios`
Comenta el problema en general, en la ficha del incidente. Mismo cuerpo, mismas reglas y misma respuesta que el anterior. En un incidente unido a otro, el comentario va al **principal**, que es donde se lee. Un incidente desestimado, caducado o inexistente responde **404** `INCIDENTE_NO_ENCONTRADO`.

### `PATCH /api/social/comentarios/:id`
Su autor lo edita. Cuerpo `{ "texto": "..." }`, con las mismas reglas. Responde **200** con el comentario, con `editadoEn` completo.

### `DELETE /api/social/comentarios/:id`
Lo elimina su autor, o un operador o un administrador si es ofensivo (moderación). Baja lógica (`comentario.eliminado_en`). Responde **204**.

Errores de las cinco:

| Caso | Respuesta |
|---|---|
| Sin sesión | **401** `NO_AUTENTICADO` |
| Me gusta o comentar con un rol que no es `VECINO` | **403** `SIN_PERMISO` |
| Editar un comentario ajeno, o eliminarlo sin ser su autor, operador ni administrador | **403** `SIN_PERMISO` |
| Texto vacío o de más de 1000 caracteres | **400** `DATOS_INVALIDOS` |
| Un reporte que no se ve (como en la lectura) | **404** `REPORTE_NO_ENCONTRADO` |
| Un incidente que no se ve (como en la lectura) | **404** `INCIDENTE_NO_ENCONTRADO` |
| Un comentario eliminado, inexistente o de un reporte o incidente que ya no se ve | **404** `COMENTARIO_NO_ENCONTRADO` |

## Avisos al vecino
Avisos push al celular sobre lo que le importa al vecino (F10), con Firebase Cloud Messaging (FCM). Cada aviso queda guardado en la base y se ve en la lista de la app aunque no haya llegado al celular.

Un aviso **no se crea** si el usuario apagó todos los avisos (`notificacionesHabilitadas`), si apagó los de la categoría del incidente (`/api/preferencias-notificacion`) o si la cuenta está dada de baja. Si se crea, se manda a sus dispositivos activos:
- Si FCM lo acepta en al menos uno, se completa `enviadaEn`.
- Si FCM dice que un token ya no sirve (la app se desinstaló, el token venció o no es válido), ese dispositivo queda inactivo y no se le vuelve a mandar nada. Otras fallas (FCM caído, límite de envíos) no lo desactivan.
- Si FCM no responde, o el servidor no tiene `FIREBASE_CREDENCIALES`, el aviso queda guardado con `enviadaEn` en `null`.

El aviso que llega al celular tiene `notificacionId`, `tipo` y, si es de un incidente, `incidenteId` en sus datos, para abrir la ficha al tocarlo.

**Cuándo se avisa** (`server/src/modulos/avisos/disparar.ts`):

| `tipo` | Cuándo | A quién |
|---|---|---|
| `CAMBIO_ESTADO` | El incidente cambia de estado: lo deriva o lo desestima un operador, una revisión lo verifica, al unir, separar o deshacer una unión | A quienes lo reportaron y a quienes lo siguen, también en los incidentes unidos a él. Un reporte desestimado o eliminado por su autor no cuenta |
| `CIERRE` | El incidente queda `RESUELTO` | A quienes lo reportaron. Quienes solo lo siguen reciben el de `CAMBIO_ESTADO` |
| `VERIFICACION` | Un operador, o la IA desde la cola, verifica o desestima el reporte. También al crearlo, si queda pendiente de revisión («Tu reporte está en verificación») | Al autor del reporte. Verificado al llegar no se avisa: la pantalla de reportar ya lo dice |
| `NUEVO_EN_ZONA` | Se crea un incidente nuevo (un reporte que no se agrupó con otro) | A los vecinos con una zona habitual activa que lo contiene (`ST_DWithin(centro, ubicacion, radio_metros)`). Si cae en varias zonas del mismo vecino, un solo aviso |

- Nadie recibe dos avisos por el mismo hecho: quien reportó y además sigue el incidente recibe uno, y el autor de un reporte cuya revisión cambió el estado del incidente recibe solo el de verificación.
- Quien hizo la acción no se avisa a sí mismo: ni el operador que cambió el estado, ni el vecino de su propio reporte o del incidente nuevo en su zona.
- Los avisos salen **recién cuando se confirma la transacción** del cambio (`compartido/despuesDeConfirmar.ts`): si falla, no sale ninguno. Tampoco demoran la respuesta: se mandan en segundo plano.
- Si falla el aviso a un destinatario (por ejemplo, la base no responde), queda en el log y los demás reciben el suyo igual.
- `NUEVO_EN_ZONA` sale apenas se crea el incidente, aunque su reporte esté pendiente de revisión: el incidente ya se ve en el mapa. Casi siempre sale sin la dirección, porque Nominatim la completa después: dice la categoría y la zona, y la dirección está en la ficha.

### `POST /api/dispositivos`
Registra el celular para recibir avisos. Requiere sesión, de cualquier rol. La app lo llama al ingresar y cuando FCM le cambia el token.

```json
{ "tokenPush": "fMx3...:APA91b...", "plataforma": "ANDROID" }
```

- `tokenPush`: el token que entrega `firebase_messaging` (hasta 255 caracteres).
- `plataforma`: `ANDROID` o `WEB`.

Responde **204**. Si el token ya estaba registrado (otra cuenta en el mismo celular, o la misma que vuelve a ingresar), pasa a esta cuenta y vuelve a quedar activo: no se duplica. Con datos inválidos, **400** `DATOS_INVALIDOS`.

### `GET /api/notificaciones`
Los avisos del usuario, del más nuevo al más viejo, hasta 100. Requiere sesión.

```json
{
  "notificaciones": [
    {
      "id": 31,
      "tipo": "CAMBIO_ESTADO",
      "incidenteId": 9,
      "titulo": "Tu reporte avanzó",
      "cuerpo": "El pozo de Lago Huechulafquen pasó a En ejecución",
      "creadoEn": "2026-11-04T13:10:00.000Z",
      "enviadaEn": "2026-11-04T13:10:01.000Z",
      "leidaEn": null
    }
  ]
}
```

- `tipo`: `CAMBIO_ESTADO`, `NUEVO_EN_ZONA`, `CIERRE` o `VERIFICACION`.
- `incidenteId`: `null` si el aviso no es de un incidente.
- `enviadaEn`: `null` si no llegó a ningún celular. `leidaEn`: `null` si no se leyó.

### `POST /api/notificaciones/:id/leida`
Marca el aviso como leído. Requiere sesión. Responde **204**. Si ya estaba leído, conserva la primera hora de lectura. Un aviso de otro usuario o inexistente: **404** `NOTIFICACION_NO_ENCONTRADA`.

### `POST` · `DELETE` · `GET /api/incidentes/:id/seguimiento`
Seguir un incidente para enterarse de sus cambios, dejar de seguirlo y saber si se lo sigue (el botón «Seguir» de la ficha). Requieren sesión de `VECINO`. Igual que la ficha, pedir un incidente unido a otro es pedir el principal.

- `POST`: lo sigue. Responde **204**, también si ya lo seguía (no se duplica). Un incidente desestimado, caducado o inexistente: **404** `INCIDENTE_NO_ENCONTRADO`, como su ficha.
- `DELETE`: deja de seguirlo, incluido lo que seguía en un incidente que después se le unió. Responde **204**, también si no lo seguía o si el incidente ya no está en el mapa. Inexistente: **404**.
- `GET`: responde **200** con `{ "siguiendo": true }`. Cuenta también lo que sigue en los incidentes que se le unieron. Inexistente: **404**.

### `/api/zonas-habituales`
Las zonas de las que el vecino quiere enterarse cuando aparece un incidente nuevo. Requieren sesión de `VECINO`. Cada vecino ve y cambia solo las suyas: la zona de otro responde **404** `ZONA_NO_ENCONTRADA`, igual que una inexistente.

Una zona:

```json
{ "id": 4, "nombre": "Casa", "lat": -38.9516, "lon": -68.0591, "radioMetros": 300, "activa": true, "creadoEn": "2026-11-04T13:10:00.000Z" }
```

- `nombre`: hasta 80 caracteres.
- `lat` y `lon`: el centro.
- `radioMetros`: un entero mayor que 0.
- `activa`: con `false` la zona queda guardada pero no genera avisos.

| Ruta | Qué hace | Responde |
|---|---|---|
| `GET /api/zonas-habituales` | Lista las zonas, de la más vieja a la más nueva | **200** `{ "zonas": [ ... ] }` |
| `POST /api/zonas-habituales` | Crea una: `{ nombre, lat, lon, radioMetros, activa? }`. Sin `activa`, arranca activa | **201** con la zona |
| `PUT /api/zonas-habituales/:id` | La reemplaza: se mandan los cinco campos, `activa` incluido | **200** con la zona |
| `DELETE /api/zonas-habituales/:id` | La borra | **204** |

Con datos inválidos (por ejemplo, un radio de 0 o negativo): **400** `DATOS_INVALIDOS`.

### `GET` · `PUT /api/preferencias-notificacion`
De qué categorías quiere avisos el vecino. Requieren sesión de `VECINO`.

`GET` responde **200** con una fila por cada categoría activa, en el orden de `GET /api/categorias`. Una categoría que el vecino nunca tocó viene habilitada:

```json
{ "preferencias": [{ "categoriaId": 3, "habilitada": false }, { "categoriaId": 1, "habilitada": true }] }
```

`PUT` cambia solo las categorías que se mandan, con el mismo formato; las demás quedan como estaban. Responde **200** con la lista completa, como el `GET`. Una categoría inexistente, inactiva o repetida: **400** `DATOS_INVALIDOS`, y no se guarda ninguna.

## Prioridad

### `PUT /api/incidentes/:id/prioridad-manual`
Un operador fija a mano la prioridad del incidente, con un motivo (F07). Requiere sesión de `OPERADOR` o `ADMINISTRADOR`, y el incidente tiene que ser de su organismo (el del área a la que se derivó o, si todavía no se derivó, el del área de su categoría).

```json
{ "valor": 80, "motivo": "Obra programada para la semana que viene" }
```

- `valor`: número entre 0 y 9999,99. Se guarda con dos decimales.
- `motivo`: obligatorio, hasta 1000 caracteres.

La prioridad calculada no se pisa: `puntajePrioridad` sigue siendo la del sistema, el desglose suma un factor `AJUSTE_MANUAL` con la diferencia y la bandeja ordena por la manual. Si ya había un ajuste, lo reemplaza. Queda un movimiento `AJUSTE_PRIORIDAD` en la bitácora, con el autor, el valor, la calculada y el motivo.

Responde **200** con la prioridad y su desglose:

```json
{
  "id": 7,
  "puntajePrioridad": 46.25,
  "prioridadManual": 80,
  "motivoPrioridadManual": "Obra programada para la semana que viene",
  "ajustadaPor": { "id": 3, "nombre": "Juan Pérez" },
  "factores": [
    { "factor": "SEVERIDAD", "valor": 40, "detalle": "Gravedad moderada en Pozo en la calzada, una categoría que pesa ×1,5: +40" },
    { "factor": "EVIDENCIAS", "valor": 6.25, "detalle": "Lo reportaron 1 vez: +6,3" },
    { "factor": "ANTIGUEDAD", "valor": 0, "detalle": "Lleva menos de un día sin resolverse: +0" },
    { "factor": "CONTEXTO_URBANO", "valor": 0, "detalle": "Sin escuelas, centros de salud, paradas ni edificios públicos a menos de 150 m: +0" },
    { "factor": "AJUSTE_MANUAL", "valor": 33.75, "detalle": "Ajuste manual de Juan Pérez (Obra programada para la semana que viene): +33,8" }
  ]
}
```

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta el motivo o el valor, o el valor no es un número entre 0 y 9999,99 |
| 403 `SIN_PERMISO` | El incidente es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `INCIDENTE_UNIDO` | El incidente está unido a otro: se ajusta el principal |
| 409 `INCIDENTE_CERRADO` | El incidente está resuelto, desestimado o caducado |
| 409 `INCIDENTE_NO_VERIFICADO` | El incidente sigue `REGISTRADO`: solo se ajustan los `VERIFICADO`, `DERIVADO` o `EN_EJECUCION` |

### `DELETE /api/incidentes/:id/prioridad-manual`
Quita el ajuste: el incidente vuelve a ordenarse por la prioridad calculada y el desglose pierde el factor `AJUSTE_MANUAL`. Mismos permisos que fijarla. Se puede quitar aunque el incidente haya vuelto a `REGISTRADO`. Queda un movimiento `AJUSTE_PRIORIDAD` en la bitácora.

Responde **200** con la misma forma que el `PUT`, con `prioridadManual`, `motivoPrioridadManual` y `ajustadaPor` en `null`.

| Error | Cuándo |
|---|---|
| 403 `SIN_PERMISO` | El incidente es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `INCIDENTE_UNIDO` | El incidente está unido a otro |
| 409 `INCIDENTE_CERRADO` | El incidente está resuelto, desestimado o caducado |
| 409 `SIN_PRIORIDAD_MANUAL` | El incidente no tiene una prioridad fijada a mano |

## Bandeja y gestión del organismo
Todo requiere sesión de `OPERADOR` o `ADMINISTRADOR` (otro rol: 403 `SIN_PERMISO`) y trabaja solo con los incidentes de **su organismo**: el del área a la que se derivó el incidente o, si todavía no se derivó, el del área de su categoría.

### `GET /api/bandeja`
Lo que el organismo tiene que atender (F08): los incidentes `VERIFICADO`, `DERIVADO` y `EN_EJECUCION` que se ven en el mapa (ni unidos a otro, ni caducados, ni temporales vencidos). Primero el de mayor prioridad (la manual, si la hay; si no, la calculada) y, ante un empate, el que tiene el primer reporte más viejo.

| Parámetro | Ejemplo | Qué filtra |
|---|---|---|
| `areaId` | `2` | El área responsable. **Si no viene, la del operador.** `todas` trae todo el organismo. Tiene que ser un área del organismo (puede estar inactiva). Un administrador sin área ve todo el organismo |
| `estado` | `DERIVADO` | `VERIFICADO`, `DERIVADO` o `EN_EJECUCION` |
| `categoriaId` | `3` | Una categoría |
| `cierre` | `OBSERVADO` | Los que tienen un cierre en ese estado: `OBSERVADO` (por confirmar) o `RECHAZADO` |

Responde **200**:

```json
{
  "incidentes": [
    {
      "id": 7,
      "estado": "DERIVADO",
      "categoria": { "id": 1, "nombre": "Pozo en la calzada" },
      "area": { "id": 1, "nombre": "Bacheo" },
      "direccion": "Lanín 120, Villa Ceferino",
      "cantidadReportes": 3,
      "primerReporteEn": "2026-10-12T14:20:00.000Z",
      "puntajePrioridad": 94.49,
      "prioridadManual": null,
      "motivos": [
        { "factor": "SEVERIDAD", "valor": 60, "detalle": "Gravedad grave en Pozo en la calzada, una categoría que pesa ×1,5: +60" },
        { "factor": "EVIDENCIAS", "valor": 16.16, "detalle": "Lo reportaron 3 veces y lo confirmaron 2 vecinos: +16,2" },
        { "factor": "ANTIGUEDAD", "valor": 3.33, "detalle": "Lleva 10 días sin resolverse: +3,3" },
        { "factor": "CONTEXTO_URBANO", "valor": 15, "detalle": "A 80 m de Escuela N° 123 (escuela): +15" }
      ],
      "cierre": null
    }
  ]
}
```

- `cierre`: cómo quedó su último intento de cierre (`POST /api/incidentes/:id/cierre`): `OBSERVADO` (espera que otro operador lo confirme), `RECHAZADO` (hay que volver a intentar) o `null` si no tiene. Uno validado ya no está en la bandeja: quedó `RESUELTO`.
- `area`: el área responsable. Mientras el incidente está `VERIFICADO` es la de su categoría; desde que se deriva, la elegida.
- `motivos`: el desglose de la prioridad, en el orden en que se calculó (ver «Prioridad del incidente» en `docs/calculos.md`). Si hay prioridad manual, el último es `AJUSTE_MANUAL`.
- `cantidadReportes`: reportes no desestimados, sumando los de los incidentes unidos.
- Un administrador sin organismo recibe `{ "incidentes": [] }`.
- Un filtro inválido o un área de otro organismo: **400** `DATOS_INVALIDOS` con `detalles`.

### `GET /api/incidentes/:id/gestion`
La ficha del incidente para el operador, en cualquier estado. Si el incidente está unido a otro, responde con **ese** incidente (no con el principal, a diferencia de la ficha pública) y `incidentePrincipalId` dice a cuál está unido.

```json
{
  "id": 7,
  "estado": "DERIVADO",
  "categoria": { "id": 1, "nombre": "Pozo en la calzada" },
  "area": { "id": 1, "nombre": "Bacheo" },
  "severidad": "GRAVE",
  "direccion": "Lanín 120, Villa Ceferino",
  "lat": -38.9516,
  "lon": -68.0591,
  "tipoVigencia": "PERMANENTE",
  "vigenteHasta": null,
  "caducadoEn": null,
  "primerReporteEn": "2026-10-12T14:20:00.000Z",
  "resueltoEn": null,
  "cantidadReportes": 2,
  "incidentePrincipalId": null,
  "unidos": [{ "id": 14, "estado": "VERIFICADO" }],
  "prioridad": {
    "puntajePrioridad": 94.49,
    "prioridadManual": null,
    "motivoPrioridadManual": null,
    "ajustadaPor": null,
    "factores": [{ "factor": "SEVERIDAD", "valor": 60, "detalle": "Gravedad grave en Pozo en la calzada, una categoría que pesa ×1,5: +60" }]
  },
  "reportes": [
    {
      "id": 12,
      "incidenteId": 7,
      "registradoEn": "2026-10-12T14:20:00.000Z",
      "categoria": { "id": 1, "nombre": "Pozo en la calzada" },
      "severidadDeclarada": "GRAVE",
      "descripcion": "Pozo profundo",
      "direccion": "Lanín 120, Villa Ceferino",
      "lat": -38.9516,
      "lon": -68.0591,
      "origen": "APP_MOVIL",
      "nivelConfianza": 100,
      "estadoVerificacion": "VERIFICADO",
      "senales": [
        { "tipo": "EXIF_COINCIDE", "valor": 1, "detalle": "La foto se sacó a 12 m del punto reportado (máximo 100 m)" },
        { "tipo": "FECHA_ANTIGUA", "valor": 1, "detalle": "La foto se sacó el mismo día del reporte (máximo 7 días)" },
        { "tipo": "HASH_DUPLICADO", "valor": 1, "detalle": "La foto no se usó en otro reporte" }
      ],
      "fotos": [{ "id": 12, "url": "/api/fotos/12" }]
    }
  ],
  "bitacora": [
    {
      "id": 31,
      "tipo": "DERIVACION",
      "usuario": { "id": 3, "nombre": "Juan Pérez" },
      "area": { "id": 1, "nombre": "Bacheo" },
      "estadoAnterior": "VERIFICADO",
      "estadoNuevo": "DERIVADO",
      "comentario": "Derivado a Bacheo",
      "incidenteRelacionadoId": null,
      "creadoEn": "2026-10-13T09:00:00.000Z"
    }
  ],
  "cierre": null
}
```

- `unidos`: los incidentes que se le unieron.
- `prioridad`: igual que la respuesta de `PUT /api/incidentes/:id/prioridad-manual`.
- `reportes`: los del incidente y los de sus unidos (`incidenteId` dice de cuál es cada uno), **también los desestimados**, del más viejo al más nuevo. `categoria` es la que eligió el vecino, que puede no ser la del incidente.
- `fotos`: se bajan de `GET /api/fotos/:id` **con la sesión del operador**, aunque el reporte esté desestimado o el incidente no esté en el mapa.
- `bitacora`: todos los movimientos, en el orden en que pasaron. `usuario` es `null` si lo hizo el sistema; `area` es el área destino de una derivación.
- `cierre`: `null` mientras no se cerró. Si hay, `{ id, resultadoComparacion, distanciaMetros, detalleComparacion, creadoEn, usuario, fotos }`; sus fotos se sirven desde la issue del cierre (corte 75 %).

| Error | Cuándo |
|---|---|
| 403 `SIN_PERMISO` | El incidente es de otro organismo, o es un administrador sin organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |

### Acciones del operador
Cada acción deja un movimiento en la bitácora, que nunca se edita ni se borra, y lo devuelve en `movimiento` con la misma forma que en `bitacora`: así la ficha se actualiza sin volver a pedirla. Los estados que se pueden alcanzar están en «Transiciones de estado del incidente» (`docs/calculos.md`).

`comentario`, donde es opcional, es un texto de hasta 1000 caracteres y se agrega al texto del movimiento.

Errores comunes a derivar, cambiar el estado y cambiar la categoría:

| Error | Cuándo |
|---|---|
| 403 `SIN_PERMISO` | El incidente es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `INCIDENTE_UNIDO` | El incidente está unido a otro: se trabaja sobre el principal |
| 409 `INCIDENTE_CADUCADO` | El incidente caducó (o es temporal y venció su vigencia) |

### `POST /api/incidentes/:id/derivacion`
Deriva el incidente a un área de su organismo: pasa de `VERIFICADO` o `DERIVADO` a `DERIVADO`, con un movimiento `DERIVACION` que guarda el área. Se recalcula la prioridad.

```json
{ "areaId": 2, "comentario": "Lo atiende la cuadrilla de veredas" }
```

Responde **200**:

```json
{
  "id": 7,
  "estado": "DERIVADO",
  "area": { "id": 2, "nombre": "Veredas" },
  "movimiento": { "id": 32, "tipo": "DERIVACION", "comentario": "Derivado de Bacheo a Veredas: Lo atiende la cuadrilla de veredas", "...": "..." }
}
```

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta `areaId`, el área no existe, es de otro organismo o no está activa |
| 409 `TRANSICION_INVALIDA` | El incidente no está `VERIFICADO` ni `DERIVADO` |
| 409 `MISMA_AREA` | Ya está derivado a esa área |

### `POST /api/incidentes/:id/estado`
Registra el avance: pasa un incidente `DERIVADO` a `EN_EJECUCION`, o lo desestima. Deja un movimiento `CAMBIO_ESTADO` con el estado de antes y el nuevo, y se recalcula la prioridad (un desestimado conserva el desglose que tenía).

```json
{ "estado": "DESESTIMADO", "comentario": "Ya estaba arreglado" }
```

| Campo | Obligatorio | Valor |
|---|---|---|
| `estado` | sí | `EN_EJECUCION` o `DESESTIMADO`. Para derivar está la ruta de arriba; a `RESUELTO` se llega con el cierre |
| `comentario` | para desestimar | El motivo. Para `EN_EJECUCION` es opcional |

Responde **200** con `{ "id", "estado", "movimiento" }`.

Un incidente desestimado sale del mapa: su ficha pública y sus fotos sin sesión dan 404. Sus reportes no cambian, ni la reputación de los vecinos.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | `estado` no es uno de los dos, o falta el motivo para desestimar |
| 409 `TRANSICION_INVALIDA` | No se puede pasar a ese estado: por ejemplo, a `EN_EJECUCION` sin derivar antes, o desde `RESUELTO` o `DESESTIMADO` |

### `POST /api/incidentes/:id/comentarios`
Deja un comentario en la bitácora (movimiento `COMENTARIO`) sin cambiar nada del incidente. Se puede en cualquier estado, también si está cerrado o unido.

```json
{ "comentario": "La cuadrilla pasa el lunes" }
```

`comentario` es obligatorio, hasta 1000 caracteres. Responde **201** con `{ "id", "movimiento" }`.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta el comentario o es muy largo |
| 403 `SIN_PERMISO` | El incidente es de otro organismo |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |

### `POST /api/incidentes/:id/cierre`
Cierra un incidente `EN_EJECUCION` con la foto del después (F09). Multipart con la foto en el campo `foto` (mismos formatos que un reporte; se guarda igual, en WebP). Requiere sesión de `OPERADOR` o `ADMINISTRADOR` del organismo del incidente.

1. La distancia sale del GPS de la foto (EXIF) hasta el punto del incidente.
2. Si la foto está en el lugar (a `cierre.distancia_max_m` o menos), la IA compara las fotos del antes con la del después (`compararCierre`). Sin GPS o fuera del lugar no se le pregunta: el resultado ya está decidido.
3. `decidirCierre` da el resultado (tabla en `docs/calculos.md`, «Cierre del incidente»):
   - `VALIDADO`: el incidente pasa a `RESUELTO`, con `resuelto_en` y un movimiento `CAMBIO_ESTADO`.
   - `RECHAZADO`: sigue `EN_EJECUCION`. Se puede volver a intentar: el reintento corrige el **mismo** cierre (un incidente se cierra una sola vez) y suma su foto.
   - `OBSERVADO`: sigue `EN_EJECUCION` hasta que otro operador lo confirme o lo rechace (`POST /api/incidentes/:id/cierre/confirmacion`). Mientras tanto no se puede volver a cerrar.

Cada intento guarda su foto (ninguna se borra), deja un movimiento en la bitácora con `detalleComparacion` y se avisa a la prioridad.

Responde **201**:

```json
{
  "incidente": { "id": 7, "estado": "EN_EJECUCION" },
  "cierre": {
    "id": 3,
    "resultadoComparacion": "RECHAZADO",
    "distanciaMetros": 1112.08,
    "detalleComparacion": "La foto se sacó a 1112 m del incidente, y el máximo es 50 m: tiene que ser del mismo lugar.",
    "fotos": [{ "id": 41, "url": "/api/fotos/41" }]
  }
}
```

- `distanciaMetros`: `null` si la foto no trae GPS.
- `detalleComparacion`: por qué quedó así, en texto, para que el operador sepa qué corregir. Si la IA comparó, incluye su explicación.
- `fotos`: las de todos los intentos, de la primera a la última.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta la foto o no es JPG/PNG (campo `foto`) |
| 403 `SIN_PERMISO` | El incidente es de otro organismo, o quien lo pide es un vecino |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `INCIDENTE_NO_EN_EJECUCION` | El incidente no está `EN_EJECUCION` |
| 409 `CIERRE_OBSERVADO` | Ya tiene un cierre observado esperando confirmación |
| 409 `INCIDENTE_UNIDO` / `INCIDENTE_CADUCADO` | Está unido a otro (se cierra el principal) o caducó |

### `POST /api/incidentes/:id/cierre/confirmacion`
Confirma o rechaza un cierre `OBSERVADO`: el que la foto o la IA no pudieron decidir (F09). Lo confirma **otra persona** del organismo, `OPERADOR` o `ADMINISTRADOR`: nadie confirma su propio cierre, tampoco un administrador.

```json
{ "aceptar": false, "comentario": "La foto no muestra la esquina" }
```

| Campo | Obligatorio | Valor |
|---|---|---|
| `aceptar` | sí | `true` o `false` |
| `comentario` | para rechazar | Hasta 1000 caracteres. Al rechazar, le dice a quien cerró qué corregir |

- **Aceptar**: el cierre queda `VALIDADO` y el incidente pasa a `RESUELTO` (movimiento `CAMBIO_ESTADO`). Su foto del después se publica en la ficha.
- **Rechazar**: el cierre queda `RECHAZADO` y el incidente sigue `EN_EJECUCION` (movimiento `COMENTARIO`). Se puede volver a cerrar: el intento nuevo corrige el mismo cierre.
- En los dos casos, `detalleComparacion` del cierre pasa a decir quién lo decidió y por qué: «Lo confirmó Ana Pérez.», «Lo confirmó Ana Pérez: pasé y está tapado» o «Lo rechazó Ana Pérez: la foto no muestra la esquina». Es lo que muestra la ficha de gestión.

Responde **200** con `{ "incidente": { "id", "estado" }, "cierre": { "id", "resultadoComparacion" }, "movimiento" }`.

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta `aceptar`, o el motivo para rechazar |
| 403 `SIN_PERMISO` | El incidente es de otro organismo, o quien confirma es quien cerró |
| 404 `INCIDENTE_NO_ENCONTRADO` | El incidente no existe |
| 409 `CIERRE_NO_OBSERVADO` | El incidente no tiene un cierre observado esperando confirmación |
| 409 `INCIDENTE_UNIDO` / `INCIDENTE_CADUCADO` | Está unido a otro o caducó mientras esperaba |

### `PUT /api/incidentes/:id/categoria`
Corrige la categoría de un incidente abierto (F06), también si está en revisión. La categoría que eligió el vecino en cada reporte no cambia. Queda un movimiento `COMENTARIO` con el antes y el después («Categoría cambiada de Pozo en la calzada a Vereda rota»), y se recalcula la prioridad. Si el incidente todavía no se derivó, pasa al área de la categoría nueva. La vigencia pasa a ser la de la categoría nueva, contada desde el cambio: si es temporal vence a sus días, y si es permanente deja de vencer.

```json
{ "categoriaId": 2, "comentario": "Es la vereda, no la calle" }
```

Responde **200**:

```json
{
  "id": 7,
  "categoria": { "id": 2, "nombre": "Vereda rota" },
  "area": { "id": 2, "nombre": "Veredas" },
  "prioridad": {
    "puntajePrioridad": 59.58,
    "prioridadManual": null,
    "factores": [{ "factor": "SEVERIDAD", "valor": 53.33, "detalle": "Gravedad moderada en Vereda rota, una categoría que pesa ×2: +53,3" }]
  },
  "movimiento": { "id": 33, "tipo": "COMENTARIO", "comentario": "Categoría cambiada de Pozo en la calzada a Vereda rota: Es la vereda, no la calle", "...": "..." }
}
```

| Error | Cuándo |
|---|---|
| 400 `DATOS_INVALIDOS` | Falta `categoriaId`, la categoría no existe, no está activa o es de un área de otro organismo |
| 409 `INCIDENTE_CERRADO` | El incidente está resuelto o desestimado |
| 409 `MISMA_CATEGORIA` | Ya es de esa categoría |
| 409 `CATEGORIA_CAMBIADA` | Otro operador la cambió en ese mismo momento: hay que volver a intentar |

## Indicadores del organismo
El panel de indicadores (F13). Las dos rutas requieren sesión de `OPERADOR` o `ADMINISTRADOR` (sin sesión, 401; otro rol, 403 `SIN_PERMISO`) y miden solo **su organismo**. El área de un incidente es la responsable, igual que en la bandeja: la del área a la que se derivó o, si todavía no se derivó, la de su categoría. Un incidente unido a otro no cuenta aparte: lo suyo cuenta en el principal.

Las dos aceptan los mismos filtros, todos opcionales:

| Parámetro | Ejemplo | Qué filtra |
|---|---|---|
| `desde` / `hasta` | `2026-10-01` | El período, con el mismo formato que el mapa: con solo la fecha se toma el día completo en hora de Argentina; también aceptan fecha y hora ISO 8601. Cada indicador dice qué fecha mira |
| `areaId` | `2` | Un área del organismo (puede estar inactiva). **Si no viene, todo el organismo** |

Un filtro inválido, `hasta` anterior a `desde`, una fecha anterior al año 2000, un período de más de 3 años (de `desde` a `hasta`, o a hoy si falta `hasta`) o un área de otro organismo: **400** `DATOS_INVALIDOS` con `detalles`. Un administrador sin organismo recibe todo en 0 y las listas vacías.

**Abierto** quiere decir `REGISTRADO`, `VERIFICADO`, `DERIVADO` o `EN_EJECUCION` y visible en el mapa: no cuentan los unidos a otro, los caducados ni los temporales cuya vigencia ya pasó (aunque la tarea diaria todavía no los haya marcado).

### `GET /api/indicadores`
Responde **200**:

```json
{
  "abiertosPorEstado": [
    { "estado": "REGISTRADO", "cantidad": 1 },
    { "estado": "VERIFICADO", "cantidad": 2 },
    { "estado": "DERIVADO", "cantidad": 1 },
    { "estado": "EN_EJECUCION", "cantidad": 1 }
  ],
  "nuevosYResueltosPorSemana": [
    { "semana": "2026-01-05", "nuevos": 7, "resueltos": 2 },
    { "semana": "2026-01-12", "nuevos": 3, "resueltos": 3 },
    { "semana": "2026-01-19", "nuevos": 0, "resueltos": 0 }
  ],
  "tiempoDeResolucion": {
    "porCategoria": [{ "id": 1, "nombre": "Pozo en la calzada", "cantidad": 3, "medianaDias": 4, "promedioDias": 5 }],
    "porArea": [{ "id": 1, "nombre": "Bacheo", "cantidad": 3, "medianaDias": 4, "promedioDias": 5 }],
    "porBarrio": [{ "barrio": "Villa Ceferino", "cantidad": 2, "medianaDias": 6.5, "promedioDias": 6.5 }]
  },
  "barriosConMasAbiertos": [
    { "barrio": "Centro", "cantidad": 2 },
    { "barrio": "Villa Ceferino", "cantidad": 1 }
  ],
  "reportesDesestimados": { "total": 5, "desestimados": 3, "porcentaje": 60 }
}
```

- `abiertosPorEstado`: los incidentes abiertos **hoy** cuyo primer reporte cae en el período, por estado. Vienen siempre los cuatro estados, en el orden del circuito, aunque alguno esté en 0. Sin período, todos los abiertos.
- `nuevosYResueltosPorSemana`: cuántos incidentes entraron y cuántos se resolvieron cada semana, de lunes a domingo en hora de Argentina. `semana` es la fecha del lunes. **Nuevo** es un incidente cuyo primer reporte cae en esa semana, sin contar los unidos a otro ni los desestimados (no eran un problema real); los caducados y los que están en revisión sí cuentan. **Resuelto** es uno que pasó a `RESUELTO` en esa semana (`resuelto_en`). Vienen todas las semanas, también las que quedan en 0, desde la de `desde` (sin `desde`, la del dato más viejo) hasta la de `hasta` (sin `hasta`, la actual). La primera y la última pueden ser parciales: solo cuenta lo que cae dentro del período. Sin datos y sin `desde`, la lista viene vacía, y también si `desde` es posterior a hoy y no hay `hasta`.
- `tiempoDeResolucion`: cuánto tardaron en resolverse los incidentes que se resolvieron en el período (`resuelto_en`), contado desde el primer reporte (`resuelto_en − primer_reporte_en`), en días con un decimal (6 horas son 0,3 días). Por categoría, por área y por barrio; `cantidad` es cuántos resueltos entran en cada grupo. La **mediana** es el tiempo del medio (con una cantidad par, el promedio de los dos del medio): la mitad se resolvió en menos y la otra mitad en más, y un caso que tardó muchísimo no la mueve como al **promedio**. Primero el grupo con la mediana más alta (el que más tarda); ante un empate, por nombre. Un incidente sin dirección cuenta en su categoría y su área, pero en ningún barrio.
- `barriosConMasAbiertos`: los mismos abiertos de `abiertosPorEstado`, por barrio, de más a menos (ante un empate, por nombre). Vienen todos los barrios con algún abierto; el panel puede mostrar los primeros. El barrio sale de la dirección, como en [`GET /api/barrios`](#get-apibarrios): los incidentes que todavía no tienen dirección no entran en ninguno.
- `reportesDesestimados`: de los reportes cargados en el período (`registrado_en`), cuántos se desestimaron. `total` incluye **todos** los recibidos: también los que todavía esperan revisión y los que su autor eliminó. `porcentaje` es `desestimados / total × 100` con un decimal, y es `null` si no hay reportes. Un reporte es del área responsable del incidente que manda (el principal, si el suyo se unió a otro), como en `GET /api/reportes`.

### `GET /api/indicadores/calor`
Los puntos del mapa de calor: los mismos abiertos de `abiertosPorEstado` (abiertos hoy, con el primer reporte en el período), del primer reporte más viejo al más nuevo. Responde **200**:

```json
{
  "puntos": [
    { "lat": -38.9516, "lon": -68.0591, "peso": 1 },
    { "lat": -38.9551, "lon": -68.0632, "peso": 0.25 }
  ]
}
```

`peso` va de 0 a 1: la prioridad del incidente (la manual, si la hay; si no, la calculada) dividida por la mayor de la lista, con dos decimales. El más urgente pesa 1. No se divide por 100 porque la prioridad puede pasar de 100 (por el peso de la categoría o por una prioridad manual). Si todos tienen prioridad 0, todos pesan 1. Sirve tal cual como intensidad de leaflet.heat.

## Informes de estado y prioridades
Un análisis escrito por la IA a partir de los indicadores, para que el responsable del área lo lea en lugar de una tabla (F14). Las cuatro rutas requieren sesión de `OPERADOR` o `ADMINISTRADOR` (sin sesión, 401; otro rol, 403 `SIN_PERMISO`) y trabajan solo con **su organismo**. Responden con `Cache-Control: private, no-store`: en la demo publicada pasan por el reenvío de Vercel, que si no guardaría la respuesta 60 s.

### `POST /api/informes`
Genera un informe, lo guarda y lo devuelve. El pedido **espera la respuesta de la IA** (no hay cola), así que puede tardar varios segundos: la web tiene que mostrar que está esperando.

```json
{ "desde": "2026-10-01", "hasta": "2026-10-31", "areaId": 2, "barrio": "Centro" }
```

- `desde` y `hasta`: obligatorios, solo el día (`AAAA-MM-DD`), en hora de Argentina y completos. El período puede tener hasta 366 días.
- `areaId`: opcional. **Sin área, todo el organismo**; con área, queda guardada en el informe.
- `barrio`: opcional, escrito como en [`GET /api/barrios`](#get-apibarrios). Un incidente sin dirección no entra en ningún barrio.

Cómo se arma:

1. **Las métricas.** Son los mismos indicadores de [`GET /api/indicadores`](#get-apiindicadores), con el período, el área y el barrio. Las listas se recortan a las primeras 10 filas. Se agregan dos listas:
   - `categoriasFrecuentes`: las 10 categorías con más incidentes nuevos en el período (contados como en los indicadores), con cuántos siguen abiertos.
   - `masPrioritarios`: los 10 incidentes abiertos hoy con mayor prioridad, reportados **hasta** el fin del período. No hay límite hacia atrás: un incidente de antes del período que sigue abierto también hay que atenderlo. Cada uno trae categoría, área, estado, prioridad, dirección, barrio, días abierto y reportes (sin los eliminados).
2. **La IA redacta** usando solo esas métricas, que van en el pedido tal cual. Escribe cinco secciones: estado general, zonas críticas, categorías frecuentes, demoras y orden de intervención con su justificación. Las instrucciones le piden no inventar datos y están en [`server/src/modulos/ia/redactarInforme.ts`](../server/src/modulos/ia/redactarInforme.ts). La IA tiene su propio plazo, `IA_TIMEOUT_INFORME_MS` (60 s por defecto), porque escribe mucho más que en una clasificación.
3. **El servidor arma el texto.** En el orden de intervención, cada incidente se describe con sus datos (número, categoría, dirección, prioridad y días abierto), seguido de la justificación de la IA. Un incidente que no está en `masPrioritarios`, o que viene repetido, se descarta. Si la IA no propone ningún orden válido y hay abiertos, se listan de mayor a menor prioridad.
4. **Se guarda** en `informe` el contenido, las métricas exactas que se mandaron a la IA (incluidos los filtros), quién lo pidió y la llamada a la IA (`registro_ia`, tipo `INFORME`).

Responde **201**:

```json
{
  "informe": {
    "id": 4,
    "desde": "2026-10-01",
    "hasta": "2026-10-31",
    "area": { "id": 2, "nombre": "Bacheo" },
    "barrio": "Centro",
    "solicitante": { "id": 7, "nombre": "Olga" },
    "creadoEn": "2026-11-23T14:05:00.000Z",
    "contenido": "## Estado general\n\nQuedan 12 incidentes abiertos...\n\n## Zonas críticas\n\n...\n\n## Orden de intervención\n\n1. Incidente #31: Pozo en la calzada, Lanín 200, Centro (prioridad 90, 40,2 días abierto). Lleva más de un mes y tiene 6 reportes.",
    "metricas": {
      "filtros": { "organismoId": 1, "organismo": "Municipalidad", "areaId": 2, "area": "Bacheo", "barrio": "Centro", "desde": "2026-10-01", "hasta": "2026-10-31" },
      "abiertosPorEstado": [],
      "nuevosYResueltosPorSemana": [],
      "tiempoDeResolucion": { "porCategoria": [], "porArea": [], "porBarrio": [] },
      "barriosConMasAbiertos": [],
      "categoriasFrecuentes": [{ "id": 1, "nombre": "Pozo en la calzada", "nuevos": 9, "abiertos": 5 }],
      "reportesDesestimados": { "total": 20, "desestimados": 3, "porcentaje": 15 },
      "masPrioritarios": [{ "id": 31, "categoria": "Pozo en la calzada", "area": "Bacheo", "estado": "DERIVADO", "prioridad": 90, "direccion": "Lanín 200, Centro", "barrio": "Centro", "diasAbierto": 40.2, "reportes": 6 }]
    },
    "registroIaId": 88
  }
}
```

`contenido` va en secciones que empiezan con `## Título`, siempre las mismas cinco y en el mismo orden: así la web y el PDF lo pueden partir.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Falta el período, una fecha trae hora, `hasta` es anterior a `desde`, el período pasa de 366 días, una fecha es anterior al 2000 o el área es de otro organismo |
| 403 | `SIN_ORGANISMO` | Un administrador sin organismo: no hay datos para el informe |
| 503 | `IA_NO_DISPONIBLE` | La IA no respondió a tiempo o respondió algo que no sirve. **No se guarda ningún informe**; el intento queda en `registro_ia`. El mensaje invita a reintentar |

### `GET /api/informes`
El historial del organismo: los últimos 50, del más nuevo al más viejo, **sin** `contenido`, `metricas` ni `registroIaId`. Responde **200** con `{ "informes": [{ "id", "desde", "hasta", "area", "barrio", "solicitante", "creadoEn" }] }`. `solicitante` es `null` si su cuenta se borró. Un administrador sin organismo recibe la lista vacía.

### `GET /api/informes/:id`
Un informe completo, con la misma forma que la respuesta de `POST`. Si no existe o es de otro organismo, **404** `INFORME_NO_ENCONTRADO`. Un id que no es un número válido, **400**.

### `GET /api/informes/:id/pdf`
El informe en PDF (A4), para presentarlo o archivarlo. Responde **200** con `Content-Type: application/pdf` y `Content-Disposition: attachment; filename="informe-2026-10-01-al-2026-10-31.pdf"`: el nombre lleva el período.

- **Primera página:** el encabezado (organismo, área o «todas», período, barrio o «todos», fecha y hora de generación en hora de Argentina, y el número de informe) y el contenido. Cada `## Título` es un subtítulo.
- **Página aparte:** las métricas que se le pasaron a la IA, en tres tablas:
  - un resumen: abiertos por estado, nuevos, resueltos y reportes desestimados;
  - las categorías más frecuentes;
  - los incidentes más prioritarios.

Usa Helvetica, una de las fuentes estándar de PDF: no hace falta incrustar nada y cualquier visor la muestra. Su codificación (WinAnsi) tiene todo el castellano: acentos, eñes, diéresis, ¿, ¡, «», comillas tipográficas y rayas. Un carácter que no está en esa tabla se cambia por un equivalente (→ por ->, ≥ por >=) o se saca (un emoji). Los errores son los mismos que en `GET /api/informes/:id`.

## Administración
Todas las rutas de `/api/admin` requieren sesión de `ADMINISTRADOR`. Sin sesión responden 401; con otro rol, 403 `SIN_PERMISO`.

### `GET /api/admin/organismos`
Lo que se puede elegir al dar de alta un operador. Responde **200** con los organismos activos y, dentro de cada uno, sus áreas activas, los dos ordenados por nombre:

```json
{ "organismos": [{ "id": 1, "nombre": "Municipalidad de Neuquén", "areas": [{ "id": 3, "nombre": "Bacheo" }] }] }
```

Un organismo activo sin áreas activas viene con `"areas": []`: sirve para un administrador, no para un operador.

Con `?todos=true` es la lista de la administración de organismos y áreas (#165): todos los organismos, también los inactivos, y todas sus áreas, con más datos. `categoriasActivas` es cuántas categorías activas tiene el área: mientras tenga alguna, no se puede dar de baja.

```json
{
  "organismos": [{
    "id": 1, "nombre": "Municipalidad de Neuquén", "descripcion": null, "activo": true, "creadoEn": "2026-10-01T12:00:00.000Z",
    "areas": [{ "id": 3, "nombre": "Bacheo", "descripcion": "Calles y pavimento", "activa": true, "creadoEn": "2026-10-01T12:00:00.000Z", "categoriasActivas": 2 }]
  }]
}
```

Un `todos` que no sea `true` ni `false`: **400** `DATOS_INVALIDOS`.

### Organismos y áreas
Nada se borra: dar de baja es una **baja lógica** (`organismo.activo` y `area.activa` en false). Un área inactiva no recibe derivaciones (`POST /api/incidentes/:id/derivacion` responde 400) ni se ofrece al dar de alta operadores, pero sus incidentes siguen como estaban, con su área y su estado. Los operadores de un área o un organismo dados de baja no se tocan: se les cambia el destino desde los usuarios.

Los nombres se comparan sin importar mayúsculas ni los espacios de los costados: un organismo no repite el nombre de otro, y un área no repite el de otra **de su mismo organismo** (cualquiera de los dos, activo o no). La `descripcion` es opcional, hasta 1000 caracteres; vacía queda en `null`.

#### `POST /api/admin/organismos`
```json
{ "nombre": "Vialidad Provincial", "descripcion": "Rutas provinciales" }
```
`nombre`, hasta 150 caracteres. Responde **201** con `{ "organismo": { "id", "nombre", "descripcion", "activo", "creadoEn" } }`.

#### `PUT /api/admin/organismos/:id`
El mismo cuerpo, más `activo` opcional: si no viene, queda como está; `true` lo reactiva y `false` es la misma baja que el `DELETE`, con sus controles. Responde **200** con `{ "organismo": { ... } }`.

#### `DELETE /api/admin/organismos/:id`
Lo da de baja. Responde **204**; si ya estaba inactivo, no hace nada y también responde 204.

#### `POST /api/admin/areas`
```json
{ "organismoId": 1, "nombre": "Alumbrado", "descripcion": "Luminarias y columnas" }
```
`nombre`, hasta 120 caracteres. El organismo tiene que existir y estar activo. Responde **201** con `{ "area": { "id", "organismoId", "nombre", "descripcion", "activa", "creadoEn" } }`.

#### `PUT /api/admin/areas/:id`
`nombre`, `descripcion` y `activa` opcional, como en el organismo. El organismo de un área **no cambia**: sus incidentes y sus operadores son de ese organismo. Responde **200** con `{ "area": { ... } }`.

#### `DELETE /api/admin/areas/:id`
La da de baja. Responde **204**; si ya estaba inactiva, no hace nada.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Algún campo no cumple, o al crear un área el organismo no existe o está inactivo. `detalles` dice cuál |
| 404 | `ORGANISMO_NO_ENCONTRADO` / `AREA_NO_ENCONTRADA` | No existe |
| 409 | `NOMBRE_EN_USO` | Ya hay un organismo con ese nombre, o un área con ese nombre en el organismo |
| 409 | `ORGANISMO_CON_AREAS_ACTIVAS` | Dar de baja un organismo que tiene áreas activas. El mensaje dice cuáles |
| 409 | `AREA_CON_CATEGORIAS_ACTIVAS` | Dar de baja un área con categorías activas: los reportes de esas categorías seguirían llegando a un área que no recibe derivaciones. El mensaje dice cuáles; primero se pasan a otra área o se dan de baja |
| 409 | `ORGANISMO_INACTIVO` | Reactivar un área de un organismo inactivo: primero se reactiva el organismo |

### `POST /api/admin/usuarios`
Da de alta un operador o un administrador. Los vecinos no se crean acá: se registran solos.

```json
{ "email": "olga@ejemplo.com", "clave": "clave-inicial-1", "nombre": "Olga", "rol": "OPERADOR", "organismoId": 1, "areaId": 3 }
```

- `email`, `clave` y `nombre`: mismas reglas que en el registro. La clave es la inicial: el administrador se la pasa al operador, que después la puede cambiar con «Olvidé mi clave».
- `rol`: `OPERADOR` o `ADMINISTRADOR`.
- `organismoId`: obligatorio para un `OPERADOR`. `areaId` es opcional: un operador sin área ve todo su organismo. El organismo y el área tienen que existir y estar activos, y el área tiene que ser de ese organismo.
- Para un `ADMINISTRADOR`, `organismoId` es opcional y `areaId` no se manda (o va en `null`): solo los operadores tienen área.

Responde **201** con `{ "usuario": { ... } }`. El correo queda confirmado, así que la cuenta puede ingresar enseguida.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Algún campo no cumple, el organismo o el área no existen o están inactivos, o el área es de otro organismo. `detalles` dice cuál |
| 409 | `EMAIL_EN_USO` | Ya hay una cuenta con ese correo |

### `GET /api/admin/usuarios`
Responde **200** con `{ "usuarios": [ { ... } ] }`: todos los usuarios que no están dados de baja, de cualquier rol, ordenados por nombre. Cada uno tiene la forma del [objeto `usuario`](#el-objeto-usuario). No incluye al usuario de SnapIt (`sistema@snapit.invalid`), que firma los comentarios del sistema y no se administra.

### `PUT /api/admin/usuarios/:id`
Cambia el nombre, el rol y dónde trabaja un usuario. El correo y la clave no se tocan desde acá.

```json
{ "nombre": "Olga", "rol": "OPERADOR", "organismoId": 1, "areaId": null }
```

- `rol`: `VECINO`, `OPERADOR` o `ADMINISTRADOR`, con las mismas reglas que el alta para `organismoId` y `areaId`. Un `VECINO` no lleva organismo ni área.
- Si cambian el rol, el organismo o el área, se **cierran sus sesiones**: los permisos van en el token, así que tiene que volver a ingresar. Un token de acceso ya emitido sigue valiendo hasta que vence (minutos).

Responde **200** con `{ "usuario": { ... } }`.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Igual que en el alta |
| 404 | `USUARIO_NO_ENCONTRADO` | No existe o está dado de baja |
| 409 | `SOBRE_SI_MISMO` | Un administrador intenta quitarse su propio rol |
| 409 | `ULTIMO_ADMINISTRADOR` | Dejaría el sistema sin administradores |
| 409 | `USUARIO_DEL_SISTEMA` | Es el usuario de SnapIt |

### `DELETE /api/admin/usuarios/:id`
Da de baja a un usuario: **baja lógica** (`eliminado_en`). No puede volver a ingresar y se cierran sus sesiones, pero lo que hizo (reportes, revisiones, movimientos de la bitácora) sigue a su nombre. Responde **204**.

Mismos errores que la modificación: `USUARIO_NO_ENCONTRADO`, `SOBRE_SI_MISMO` (darse de baja a sí mismo), `ULTIMO_ADMINISTRADOR` y `USUARIO_DEL_SISTEMA`.

### Parámetros del sistema
Los valores con los que calculan la verificación, la agrupación, la prioridad, el cierre, la vigencia y los recorridos (`parametro_sistema`, #167). Están explicados en [`docs/calculos.md`](calculos.md).

#### `GET /api/admin/parametros`
Responde **200** con todos, ordenados por clave (así quedan juntos los de cada cálculo: `agrupacion.*`, `prioridad.*`…):

```json
{ "parametros": [{ "clave": "agrupacion.radio_m", "valor": "30", "tipo": "entero", "descripcion": "Distancia máxima, en metros, entre un reporte nuevo y un incidente candidato" }] }
```

`valor` es siempre texto. `tipo` es `entero`, `decimal` o `factor` (las reglas de los tramos por perfil, `ruteo.<regla>.perfil_<id>`: un número mayor que 0 o `intransitable`).

#### `PUT /api/admin/parametros`
Cambia el valor de uno o varios. Se guardan **todos o ninguno**: si uno no es válido, no se guarda ninguno.

```json
{ "parametros": [{ "clave": "agrupacion.radio_m", "valor": "40" }, { "clave": "ruteo.escalera.perfil_1", "valor": "intransitable" }] }
```

- `valor` puede ir como número o como texto. Se valida por su **tipo** (un `entero` sin decimales; un `decimal` con punto, no coma; un `factor` mayor que 0 o `intransitable`) y por la **regla de su clave**, la misma con la que la lee el cálculo (por ejemplo, un radio tiene que ser mayor que 0, un peso no puede ser negativo).
- La clave y el tipo no se cambian ni se crean desde acá: los parámetros nuevos los agrega la semilla.
- **El cambio se usa en el próximo cálculo**, sin reiniciar el servidor. Los cálculos leen los parámetros de una copia que dura 60 s (`PARAMETROS_CACHE_MS`) y que guardar invalida. Un cambio hecho a mano en la base se ve a lo sumo 60 s después.
- Lo ya calculado no se recalcula: la prioridad de cada incidente se pone al día con el próximo cambio o con la tarea diaria. La excepción es `ruteo.radio_obstruccion_m`: si cambia, se recalculan los tramos que obstruye cada incidente.

Responde **200** con `{ "parametros": [ ... ] }`: los guardados, con la forma del `GET`.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | La lista está vacía, una clave viene repetida o un valor no cumple. En `detalles`, `campo` es la **clave** del parámetro |
| 404 | `PARAMETRO_NO_ENCONTRADO` | Alguna clave no existe. El mensaje dice cuál |

### Categorías y perfiles de movilidad
Las categorías de problemas, los perfiles de movilidad y la matriz categoría × perfil (#166). Nada se borra: dar de baja es una **baja lógica** (`categoria.activa`, `perfil_movilidad.activo`). Los nombres no se repiten, sin importar mayúsculas: **409** `NOMBRE_EN_USO`. La `descripcion` es opcional, hasta 1000 caracteres; vacía queda en `null`.

#### `GET /api/admin/categorias`
Todas, también las inactivas, ordenadas por nombre, con su fila de la matriz:

```json
{
  "categorias": [{
    "id": 1, "nombre": "Pozo en la calzada", "descripcion": "...",
    "area": { "id": 3, "nombre": "Bacheo", "activa": true },
    "tipoVigenciaDefault": "PERMANENTE", "diasCaducidadDefault": null, "pesoSeveridadBase": 1.2, "activa": true,
    "perfiles": [{ "perfilMovilidadId": 1, "nombre": "Silla de ruedas", "activo": true, "intransitable": true, "factorPenalizacion": 1 }]
  }]
}
```

#### `POST /api/admin/categorias` y `PUT /api/admin/categorias/:id`
```json
{ "nombre": "Pozo en la calzada", "descripcion": "...", "areaId": 3, "tipoVigenciaDefault": "TEMPORAL", "diasCaducidadDefault": 30, "pesoSeveridadBase": 1.2 }
```

- `nombre`, hasta 80 caracteres. `areaId`: un área que exista y esté **activa**.
- `tipoVigenciaDefault`: `PERMANENTE` o `TEMPORAL`. `diasCaducidadDefault` solo para una temporal (entero de 1 a 3650); sin días, usa `vigencia.dias_default`.
- `pesoSeveridadBase`: mayor que 0, hasta 99,99, con dos decimales como máximo. Multiplica la gravedad en la prioridad.
- En el `PUT`, `activa` opcional: sin ella queda como está; `true` la reactiva (su área tiene que estar activa) y `false` es la baja.

El alta responde **201** con `{ "categoria": { ... } }` y crea su **fila de la matriz para cada perfil**, en factor 1 y transitable: sin efecto hasta que se ajuste. La modificación responde **200** con `{ "categoria": { ... }, "prioridadesRecalculadas": 4 }`:

- Si cambia el **peso**, se recalcula en el momento la prioridad de sus incidentes abiertos (los mismos que el recálculo diario). `prioridadesRecalculadas` dice cuántos.
- Si cambia la **vigencia**, vale para los incidentes nuevos: cada incidente guardó la suya al crearse.
- Si cambia el **área**, los incidentes que todavía no se derivaron pasan a la nueva, y a su organismo.

#### `DELETE /api/admin/categorias/:id`
La da de baja: deja de ofrecerse al reportar y a la IA. Sus incidentes y reportes siguen como estaban. Responde **204**, también si ya estaba inactiva.

#### `PUT /api/admin/categorias/:id/perfiles`
Cambia celdas de la matriz: cuánto le estorba un incidente de esta categoría a cada perfil en el [recorrido](#get-apirecorridos). Las que no vienen quedan como están.

```json
{ "perfiles": [{ "perfilMovilidadId": 1, "intransitable": true, "factorPenalizacion": 1 }, { "perfilMovilidadId": 2, "intransitable": false, "factorPenalizacion": 2.5 }] }
```

`factorPenalizacion`: mayor que 0, hasta 999,99, con dos decimales como máximo (1 no cambia el costo). Responde **200** con `{ "perfiles": [ ... ] }`: la fila entera de la categoría.

#### `GET /api/admin/perfiles-movilidad`
Todos, también los inactivos, ordenados por nombre, con sus **reglas de tramo** (`ruteo.<regla>.perfil_<id>`; `valor` en null si no tiene esa regla):

```json
{ "perfiles": [{ "id": 1, "nombre": "Silla de ruedas", "descripcion": "...", "activo": true, "reglas": [{ "regla": "escalera", "clave": "ruteo.escalera.perfil_1", "valor": "intransitable" }] }] }
```

Las reglas se cambian como cualquier parámetro, con [`PUT /api/admin/parametros`](#put-apiadminparametros).

#### `POST /api/admin/perfiles-movilidad` y `PUT /api/admin/perfiles-movilidad/:id`
```json
{ "nombre": "Muletas", "descripcion": "Camina con muletas" }
```

`nombre`, hasta 60 caracteres. En el `PUT`, `activo` opcional, como en las categorías. El alta responde **201** con `{ "perfil": { ... } }` y crea su **fila de la matriz para cada categoría** y sus **reglas de tramo**, todo en factor 1. La modificación responde **200** con `{ "perfil": { ... } }`; si cambia el nombre, se actualiza la descripción de sus reglas.

#### `DELETE /api/admin/perfiles-movilidad/:id`
Lo da de baja: deja de ofrecerse en los recorridos (pedir uno con este perfil da **400**) y quien lo tenía como perfil por defecto (`perfilMovilidadId`) queda sin perfil. Responde **204**.

| Status | Código | Cuándo |
|---|---|---|
| 400 | `DATOS_INVALIDOS` | Algún campo no cumple, el área no existe o está inactiva, o un perfil de la matriz no existe o viene repetido. `detalles` dice cuál |
| 404 | `CATEGORIA_NO_ENCONTRADA` / `PERFIL_NO_ENCONTRADO` | No existe |
| 409 | `NOMBRE_EN_USO` | Ya hay una categoría o un perfil con ese nombre |
