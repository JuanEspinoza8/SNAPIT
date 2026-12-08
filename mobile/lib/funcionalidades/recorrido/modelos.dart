import 'dart:math';

import 'package:latlong2/latlong.dart';

// Formas que devuelve la API (docs/api.md, secciones «Zona piloto»,
// «Recorridos» y «Geocodificación»). GeoJSON guarda cada punto como
// [longitud, latitud], al revés que LatLng.

LatLng _desdeGeoJson(List<dynamic> coordenada) => LatLng(
  (coordenada[1] as num).toDouble(),
  (coordenada[0] as num).toDouble(),
);

/// Una forma de moverse (`GET /perfiles-movilidad`).
class PerfilMovilidad {
  const PerfilMovilidad({required this.id, required this.nombre});

  factory PerfilMovilidad.desdeJson(Map<String, dynamic> json) =>
      PerfilMovilidad(id: json['id'] as int, nombre: json['nombre'] as String);

  final int id;
  final String nombre;
}

/// Donde se pueden pedir recorridos (`GET /zona-piloto`).
class ZonaPiloto {
  const ZonaPiloto({required this.nombre, required this.contorno});

  final String nombre;

  /// El borde exterior del polígono.
  final List<LatLng> contorno;

  /// Las zonas activas del `FeatureCollection`.
  static List<ZonaPiloto> desdeGeoJson(Map<String, dynamic> json) => [
    for (final zona in json['features'] as List)
      ZonaPiloto(
        nombre:
            ((zona as Map<String, dynamic>)['properties'] as Map)['nombre']
                as String,
        contorno: [
          for (final punto
              in ((zona['geometry'] as Map)['coordinates'] as List).first
                  as List)
            _desdeGeoJson(punto as List),
        ],
      ),
  ];
}

/// Un incidente que aparece en un camino: qué es, dónde y en qué estado.
class IncidenteDelCamino {
  const IncidenteDelCamino({
    required this.id,
    required this.categoria,
    required this.direccion,
    required this.estado,
    required this.punto,
  });

  factory IncidenteDelCamino.desdeJson(Map<String, dynamic> json) =>
      IncidenteDelCamino(
        id: json['id'] as int,
        categoria: json['categoria'] as String,
        direccion: json['direccion'] as String?,
        estado: json['estado'] as String?,
        punto: LatLng(
          (json['lat'] as num).toDouble(),
          (json['lon'] as num).toDouble(),
        ),
      );

  final int id;
  final String categoria;
  final String? direccion;

  /// `REGISTRADO` es que todavía no se verificó.
  final String? estado;
  final LatLng punto;

  bool get enRevision => estado == 'REGISTRADO';
}

/// Si el problema impide pasar con ese perfil o solo le cuesta más.
enum EfectoProblema { intransitable, encarece }

/// Algo del camino que le estorba al perfil: un incidente que reportaron los
/// vecinos o un atributo del tramo (sin rampa, de tierra, una escalera).
class ProblemaCamino {
  const ProblemaCamino({
    required this.efecto,
    required this.cuadras,
    required this.metros,
    required this.trazas,
    this.incidente,
    this.regla,
    this.evitado = false,
  });

  factory ProblemaCamino.desdeJson(Map<String, dynamic> json) => ProblemaCamino(
    efecto: json['efecto'] == 'INTRANSITABLE'
        ? EfectoProblema.intransitable
        : EfectoProblema.encarece,
    incidente: json['incidente'] == null
        ? null
        : IncidenteDelCamino.desdeJson(
            json['incidente'] as Map<String, dynamic>,
          ),
    regla: json['regla'] as String?,
    cuadras: json['cuadras'] as int? ?? 1,
    metros: json['metros'] as int? ?? 0,
    trazas: [
      for (final linea
          in (json['geometria'] as Map?)?['coordinates'] as List? ?? const [])
        [for (final punto in linea as List) _desdeGeoJson(punto as List)],
    ],
    evitado: json['evitado'] as bool? ?? false,
  );

  final EfectoProblema efecto;

  /// Si es un incidente; si no, es un atributo y viene [regla].
  final IncidenteDelCamino? incidente;

  /// `escalera`, `sin_rampa`, `pendiente`, `sin_pavimentar`, `angosto` o
  /// `cruce_sin_senal`.
  final String? regla;
  final int cuadras;
  final int metros;

  /// Las cuadras del camino que toca, para pintarlas sobre el recorrido.
  final List<List<LatLng>> trazas;

  /// En el camino más corto: si el recomendado no lo tiene, porque lo evita.
  final bool evitado;

  bool get bloquea => efecto == EfectoProblema.intransitable;

  /// Dónde marcarlo en el mapa: el incidente, o el medio de su primera cuadra.
  LatLng? get punto {
    if (incidente case final incidente?) return incidente.punto;
    if (trazas.isEmpty || trazas.first.isEmpty) return null;
    return puntoMedio(trazas.first);
  }
}

/// El punto que queda a mitad de camino sobre la línea, medido a lo largo de
/// ella.
LatLng puntoMedio(List<LatLng> linea) => puntoA(linea, 0.5);

/// El punto que queda a esa fracción del largo de la línea (0 es el primero, 1
/// el último). En cuadras de pocos metros alcanza con tratar las coordenadas
/// como planas, corrigiendo la longitud por la latitud.
LatLng puntoA(List<LatLng> linea, double fraccion) {
  if (linea.length == 1) return linea.single;
  final tramos = [
    for (var i = 0; i < linea.length - 1; i++)
      metrosEntre(linea[i], linea[i + 1]),
  ];
  var falta = tramos.fold(0.0, (suma, t) => suma + t) * fraccion;
  for (var i = 0; i < tramos.length; i++) {
    if (falta <= tramos[i] && tramos[i] > 0) {
      final t = falta / tramos[i];
      final (a, b) = (linea[i], linea[i + 1]);
      return LatLng(
        a.latitude + (b.latitude - a.latitude) * t,
        a.longitude + (b.longitude - a.longitude) * t,
      );
    }
    falta -= tramos[i];
  }
  return linea.last;
}

/// Metros aproximados entre dos puntos cercanos.
double metrosEntre(LatLng a, LatLng b) {
  const metrosPorGrado = 111320.0;
  final dLat = (b.latitude - a.latitude) * metrosPorGrado;
  final dLon =
      (b.longitude - a.longitude) * metrosPorGrado * cos(a.latitude * pi / 180);
  return sqrt(dLat * dLat + dLon * dLon);
}

/// El pedazo más largo de [linea] que no comparte con [otra]: donde los dos
/// caminos se separan. Si comparten todo, la línea entera.
List<LatLng> tramoPropio(List<LatLng> linea, List<LatLng> otra) {
  String clave(LatLng p) =>
      '${p.latitude.toStringAsFixed(6)},${p.longitude.toStringAsFixed(6)}';
  final compartidos = {for (final p in otra) clave(p)};
  var mejor = <LatLng>[];
  var actual = <LatLng>[];
  for (var i = 0; i < linea.length; i++) {
    final propio = !compartidos.contains(clave(linea[i]));
    if (propio) {
      // Arranca en el último punto compartido: el pedazo sigue la línea.
      if (actual.isEmpty && i > 0) actual.add(linea[i - 1]);
      actual.add(linea[i]);
    } else if (actual.isNotEmpty) {
      actual.add(linea[i]);
      if (actual.length > mejor.length) mejor = actual;
      actual = [];
    }
  }
  if (actual.length > mejor.length) mejor = actual;
  return mejor.length >= 2 ? mejor : linea;
}

/// Un camino entre el origen y el destino, con lo que tiene para el perfil.
class Camino {
  const Camino({
    required this.distanciaMetros,
    required this.minutosEstimados,
    required this.traza,
    this.transitable = true,
    this.problemas = const [],
  });

  factory Camino.desdeJson(Map<String, dynamic> json) => Camino(
    distanciaMetros: json['distanciaMetros'] as int,
    minutosEstimados: json['minutosEstimados'] as int,
    traza: [
      for (final punto in (json['geometria'] as Map)['coordinates'] as List)
        _desdeGeoJson(punto as List),
    ],
    transitable: json['transitable'] as bool? ?? true,
    problemas: [
      for (final problema in json['problemas'] as List? ?? const [])
        ProblemaCamino.desdeJson(problema as Map<String, dynamic>),
    ],
  );

  final int distanciaMetros;
  final int minutosEstimados;

  /// Los puntos del camino, del origen al destino.
  final List<LatLng> traza;

  /// Si se puede pasar con el perfil. El recomendado siempre lo es.
  final bool transitable;

  /// Lo que le estorba al perfil, en el orden en que aparece al caminarlo.
  final List<ProblemaCamino> problemas;

  int get bloqueos => problemas.where((p) => p.bloquea).length;

  /// Lo que el recomendado evita (solo en el más corto).
  List<ProblemaCamino> get evitados => [
    for (final problema in problemas)
      if (problema.evitado) problema,
  ];

  /// "450 m" o "1,2 km", para mostrar y para el lector de pantalla.
  String get distancia => formatoDistancia(distanciaMetros);

  /// "9 min" o "1 h 5 min".
  String get tiempo => formatoMinutos(minutosEstimados);
}

String formatoDistancia(int metros) => metros < 1000
    ? '$metros m'
    : '${(metros / 1000).toStringAsFixed(1).replaceAll('.', ',')} km';

String formatoMinutos(int minutos) {
  if (minutos < 60) return '$minutos min';
  final horas = minutos ~/ 60;
  final resto = minutos % 60;
  return resto == 0 ? '$horas h' : '$horas h $resto min';
}

/// Lo que responde `GET /recorridos`: el camino recomendado para el perfil y,
/// si es más corto, el que se haría sin mirar el perfil, para comparar.
class Recorrido {
  const Recorrido({required this.recomendado, this.masCorto});

  factory Recorrido.desdeJson(Map<String, dynamic> json) => Recorrido(
    recomendado: Camino.desdeJson(json),
    masCorto: json['masCorto'] == null
        ? null
        : Camino.desdeJson(json['masCorto'] as Map<String, dynamic>),
  );

  /// El mejor para el perfil. Si ningún camino es transitable, el que pasa
  /// por menos bloqueos, con `transitable` en false.
  final Camino recomendado;

  /// null si el recomendado ya es el más corto.
  final Camino? masCorto;
}

/// Un resultado de la búsqueda de direcciones (`GET /geocodificacion`).
class LugarEncontrado {
  const LugarEncontrado({required this.nombre, required this.punto});

  factory LugarEncontrado.desdeJson(Map<String, dynamic> json) =>
      LugarEncontrado(
        nombre: json['nombre'] as String,
        punto: LatLng(
          (json['lat'] as num).toDouble(),
          (json['lon'] as num).toDouble(),
        ),
      );

  final String nombre;
  final LatLng punto;
}

/// El origen o el destino elegido, con cómo se eligió para mostrarlo.
class PuntoElegido {
  const PuntoElegido(this.punto, this.descripcion);

  final LatLng punto;

  /// "Tu ubicación", "Punto marcado en el mapa" o la dirección encontrada.
  final String descripcion;
}
