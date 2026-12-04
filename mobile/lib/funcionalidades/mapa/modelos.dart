import 'package:flutter/foundation.dart';

// Formas que devuelve la API (docs/api.md, sección «Mapa público»).

/// Los estados que pueden aparecer en el mapa: los desestimados nunca llegan.
enum EstadoVisible {
  registrado('REGISTRADO'),
  verificado('VERIFICADO'),
  derivado('DERIVADO'),
  enEjecucion('EN_EJECUCION'),
  resuelto('RESUELTO');

  const EstadoVisible(this.valorApi);

  final String valorApi;

  static EstadoVisible desdeApi(String valor) {
    for (final estado in values) {
      if (estado.valorApi == valor) return estado;
    }
    throw FormatException('Estado de incidente desconocido: $valor');
  }
}

/// Gravedad consolidada de un incidente (`severidad` en la base).
enum Gravedad {
  leve('LEVE'),
  moderada('MODERADA'),
  grave('GRAVE');

  const Gravedad(this.valorApi);

  final String valorApi;

  static Gravedad desdeApi(String valor) {
    for (final gravedad in values) {
      if (gravedad.valorApi == valor) return gravedad;
    }
    throw FormatException('Gravedad desconocida: $valor');
  }
}

/// Un incidente en el mapa (`GET /incidentes`).
class PuntoMapa {
  const PuntoMapa({
    required this.id,
    required this.lat,
    required this.lon,
    required this.categoriaId,
    required this.categoriaNombre,
    required this.estado,
    required this.enRevision,
    required this.primerReporteEn,
    required this.cantidadReportes,
    this.vigente = true,
  });

  factory PuntoMapa.desdeJson(Map<String, dynamic> json) => PuntoMapa(
    id: json['id'] as int,
    lat: (json['lat'] as num).toDouble(),
    lon: (json['lon'] as num).toDouble(),
    categoriaId: json['categoriaId'] as int,
    categoriaNombre: json['categoriaNombre'] as String,
    estado: EstadoVisible.desdeApi(json['estado'] as String),
    enRevision: json['enRevision'] as bool,
    primerReporteEn: DateTime.parse(json['primerReporteEn'] as String),
    cantidadReportes: json['cantidadReportes'] as int,
    vigente: json['vigente'] as bool? ?? true,
  );

  final int id;
  final double lat;
  final double lon;
  final int categoriaId;
  final String categoriaNombre;
  final EstadoVisible estado;
  final bool enRevision;
  final DateTime primerReporteEn;
  final int cantidadReportes;

  /// False en lo que ya no está en el mapa de hoy: solo aparece al volver a
  /// un día anterior.
  final bool vigente;
}

/// Lo que se abre al tocar un punto (`GET /incidentes/:id`).
class FichaIncidente {
  const FichaIncidente({
    required this.id,
    required this.lat,
    required this.lon,
    required this.categoriaNombre,
    required this.estado,
    required this.enRevision,
    this.gravedad,
    required this.primerReporteEn,
    required this.cantidadVecinos,
    required this.cantidadConfirmaciones,
    required this.direccion,
    required this.fotoIds,
    this.fotoCierreId,
    this.resueltoEn,
    this.derivadoA,
    this.temporal,
    this.vigenteHasta,
    this.vigente = true,
  });

  factory FichaIncidente.desdeJson(Map<String, dynamic> json) => FichaIncidente(
    id: json['id'] as int,
    lat: (json['lat'] as num).toDouble(),
    lon: (json['lon'] as num).toDouble(),
    categoriaNombre: (json['categoria'] as Map)['nombre'] as String,
    estado: EstadoVisible.desdeApi(json['estado'] as String),
    enRevision: json['enRevision'] as bool,
    gravedad: switch (json['severidad']) {
      final String valor => Gravedad.desdeApi(valor),
      _ => null,
    },
    primerReporteEn: DateTime.parse(json['primerReporteEn'] as String),
    cantidadVecinos: json['cantidadVecinos'] as int,
    cantidadConfirmaciones: json['cantidadConfirmaciones'] as int,
    direccion: json['direccion'] as String?,
    fotoIds: [
      for (final foto in json['fotos'] as List) (foto as Map)['id'] as int,
    ],
    fotoCierreId: switch (json['fotoCierre']) {
      final Map foto => foto['id'] as int,
      _ => null,
    },
    resueltoEn: switch (json['resueltoEn']) {
      final String valor => DateTime.parse(valor),
      _ => null,
    },
    derivadoA: switch (json['derivadoA']) {
      final Map area => area['nombre'] as String,
      _ => null,
    },
    temporal: switch (json['tipoVigencia']) {
      final String tipo => tipo == 'TEMPORAL',
      _ => null,
    },
    vigenteHasta: switch (json['vigenteHasta']) {
      final String valor => DateTime.parse(valor),
      _ => null,
    },
    vigente: json['vigente'] as bool? ?? true,
  );

  final int id;
  final double lat;
  final double lon;
  final String categoriaNombre;
  final EstadoVisible estado;
  final bool enRevision;

  /// Null si el servidor es anterior a que la ficha la incluyera.
  final Gravedad? gravedad;
  final DateTime primerReporteEn;
  final int cantidadVecinos;

  /// Cuántos vecinos distintos confirmaron que sigue (F12), contando a los
  /// que lo reportaron y lo de los incidentes que se le unieron.
  final int cantidadConfirmaciones;
  final String? direccion;

  /// La app pide cada foto a `fotos/<id>` sobre su URL base, que ya termina
  /// en `/api`.
  final List<int> fotoIds;

  /// La foto del después (F09), la que cerró el incidente. Null mientras no
  /// esté resuelto: los intentos rechazados u observados no se publican.
  final int? fotoCierreId;

  /// Null mientras no esté resuelto.
  final DateTime? resueltoEn;

  /// El nombre del área que le corresponde. Null mientras está en revisión.
  final String? derivadoA;

  /// F12: si vence (temporal) o no (permanente). Null si el servidor es
  /// anterior a que la ficha lo incluyera.
  final bool? temporal;

  /// Hasta cuándo está vigente un temporal. Null en uno permanente.
  final DateTime? vigenteHasta;

  /// False si ya caducó: se lee una semana más (al volver a un día
  /// anterior), pero no se confirma, se sigue ni se comenta.
  final bool vigente;
}

class Categoria {
  const Categoria({required this.id, required this.nombre});

  factory Categoria.desdeJson(Map<String, dynamic> json) =>
      Categoria(id: json['id'] as int, nombre: json['nombre'] as String);

  final int id;
  final String nombre;
}

/// Filtros del mapa. Las fechas son días: el servidor los toma completos, en
/// hora de Argentina.
@immutable
class FiltrosMapa {
  static const _sinCambio = Object();

  const FiltrosMapa({
    this.categoriaId,
    this.estado,
    this.desde,
    this.hasta,
    this.barrio,
    this.dia,
    this.cerca,
  });

  final int? categoriaId;
  final EstadoVisible? estado;
  final DateTime? desde;
  final DateTime? hasta;
  final String? barrio;

  /// Un día anterior (AAAA-MM-DD), hasta 7 atrás: lo que se reportó ese día,
  /// aunque ya haya pasado. Null es el mapa de ahora. No cuenta como filtro:
  /// se elige arriba del mapa, en «Cuándo».
  final String? dia;

  /// El rango del vecino (`lat,lon,radio`): lo pone el mapa, no el vecino en
  /// los filtros, así que tampoco cuenta como filtro.
  final String? cerca;

  int get cantidadActivos => [
        categoriaId,
        estado,
        desde,
        hasta,
        barrio,
      ].where((f) => f != null).length;

  FiltrosMapa copyWith({
    Object? categoriaId = _sinCambio,
    Object? estado = _sinCambio,
    Object? desde = _sinCambio,
    Object? hasta = _sinCambio,
    Object? barrio = _sinCambio,
    Object? dia = _sinCambio,
    Object? cerca = _sinCambio,
  }) =>
      FiltrosMapa(
        categoriaId: identical(categoriaId, _sinCambio)
            ? this.categoriaId
            : categoriaId as int?,
        estado: identical(estado, _sinCambio)
            ? this.estado
            : estado as EstadoVisible?,
        desde:
            identical(desde, _sinCambio) ? this.desde : desde as DateTime?,
        hasta:
            identical(hasta, _sinCambio) ? this.hasta : hasta as DateTime?,
        barrio:
            identical(barrio, _sinCambio) ? this.barrio : barrio as String?,
        dia: identical(dia, _sinCambio) ? this.dia : dia as String?,
        cerca: identical(cerca, _sinCambio) ? this.cerca : cerca as String?,
      );

  @override
  bool operator ==(Object other) =>
      other is FiltrosMapa &&
      other.categoriaId == categoriaId &&
      other.estado == estado &&
      other.desde == desde &&
      other.hasta == hasta &&
      other.barrio == barrio &&
      other.dia == dia &&
      other.cerca == cerca;

  @override
  int get hashCode =>
      Object.hash(categoriaId, estado, desde, hasta, barrio, dia, cerca);
}

/// El rectángulo visible del mapa, en grados.
@immutable
class Rectangulo {
  const Rectangulo({
    required this.oeste,
    required this.sur,
    required this.este,
    required this.norte,
  });

  /// Redondea a 4 decimales (unos 10 m) para no volver a pedir los puntos por
  /// un movimiento mínimo. Redondea hacia afuera, para que nunca quede sin
  /// pedir algo que se ve en el borde. Recorta a los límites que acepta el
  /// servidor: muy alejado, el mapa se pasa de ±180 y ±90.
  factory Rectangulo.paraConsulta({
    required double oeste,
    required double sur,
    required double este,
    required double norte,
  }) {
    double haciaAbajo(double valor, double limite) =>
        (valor.clamp(-limite, limite) * 10000).floorToDouble() / 10000;
    double haciaArriba(double valor, double limite) =>
        (valor.clamp(-limite, limite) * 10000).ceilToDouble() / 10000;
    return Rectangulo(
      oeste: haciaAbajo(oeste, 180),
      sur: haciaAbajo(sur, 90),
      este: haciaArriba(este, 180),
      norte: haciaArriba(norte, 90),
    );
  }

  final double oeste;
  final double sur;
  final double este;
  final double norte;

  @override
  bool operator ==(Object other) =>
      other is Rectangulo &&
      other.oeste == oeste &&
      other.sur == sur &&
      other.este == este &&
      other.norte == norte;

  @override
  int get hashCode => Object.hash(oeste, sur, este, norte);
}
