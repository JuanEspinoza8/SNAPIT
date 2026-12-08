import 'package:latlong2/latlong.dart';

// Respuestas de la API para el recorrido accesible (docs/api.md).

const zonaPilotoJson = {
  'type': 'FeatureCollection',
  'features': [
    {
      'type': 'Feature',
      'id': 1,
      'properties': {'nombre': 'Bouquet Roldán y La Sirena'},
      'geometry': {
        'type': 'Polygon',
        'coordinates': [
          [
            [-68.09023, -38.96258],
            [-68.08277, -38.96258],
            [-68.08277, -38.95542],
            [-68.09023, -38.95542],
            [-68.09023, -38.96258],
          ],
        ],
      },
    },
  ],
};

const perfilesJson = {
  'perfiles': [
    {'id': 1, 'nombre': 'Silla de ruedas', 'descripcion': null},
    {'id': 2, 'nombre': 'Bastón o andador', 'descripcion': null},
  ],
};

/// Dentro de la zona: cerca del hospital y de la Escuela Primaria N° 132.
const origenEnZona = LatLng(-38.9584, -68.0859);
const destinoEnZona = LatLng(-38.9601, -68.0897);

/// Un camino de [metros] por el medio de la zona. Sin [problemas], el
/// servidor lo manda con la lista vacía.
Map<String, Object?> recorridoJson({
  required int metros,
  List<Map<String, Object?>> problemas = const [],
  bool transitable = true,
  Map<String, Object?>? masCorto,
}) => {
  'distanciaMetros': metros,
  'minutosEstimados': (metros / 50).ceil(),
  'geometria': {
    'type': 'LineString',
    'coordinates': [
      [origenEnZona.longitude, origenEnZona.latitude],
      [-68.0880, -38.9590],
      [destinoEnZona.longitude, destinoEnZona.latitude],
    ],
  },
  'transitable': transitable,
  'problemas': problemas,
  'masCorto': masCorto,
};

/// El más corto: derecho por la diagonal.
Map<String, Object?> masCortoJson({
  required int metros,
  List<Map<String, Object?>> problemas = const [],
}) => {
  'distanciaMetros': metros,
  'minutosEstimados': (metros / 50).ceil(),
  'geometria': {
    'type': 'LineString',
    'coordinates': [
      [origenEnZona.longitude, origenEnZona.latitude],
      [destinoEnZona.longitude, destinoEnZona.latitude],
    ],
  },
  'transitable': !problemas.any((p) => p['efecto'] == 'INTRANSITABLE'),
  'problemas': problemas,
};

/// Un incidente en un camino, como lo manda el servidor.
Map<String, Object?> problemaIncidenteJson({
  int id = 31,
  String categoria = 'Vereda rota',
  String? direccion = 'Lanín 200',
  String estado = 'VERIFICADO',
  bool bloquea = true,
  bool? evitado,
}) => {
  'tipo': 'INCIDENTE',
  'efecto': bloquea ? 'INTRANSITABLE' : 'ENCARECE',
  'incidente': {
    'id': id,
    'categoria': categoria,
    'direccion': direccion,
    'estado': estado,
    'lat': -38.9592,
    'lon': -68.0878,
  },
  'cuadras': 1,
  'metros': 98,
  'geometria': {
    'type': 'MultiLineString',
    'coordinates': [
      [
        [-68.0870, -38.9590],
        [-68.0885, -38.9595],
      ],
    ],
  },
  'evitado': ?evitado,
};

/// Un atributo de los tramos del camino (`sin_rampa`, `sin_pavimentar`...).
Map<String, Object?> problemaAtributoJson({
  String regla = 'sin_rampa',
  int cuadras = 2,
  bool? evitado,
}) => {
  'tipo': 'ATRIBUTO',
  'efecto': 'ENCARECE',
  'regla': regla,
  'cuadras': cuadras,
  'metros': cuadras * 100,
  'geometria': {
    'type': 'MultiLineString',
    'coordinates': [
      for (var i = 0; i < cuadras; i++)
        [
          [-68.0860 - i * 0.001, -38.9585],
          [-68.0870 - i * 0.001, -38.9590],
        ],
    ],
  },
  'evitado': ?evitado,
};

const lugaresJson = {
  'lugares': [
    {
      'nombre': 'Cornelio Saavedra 500, La Sirena',
      'lat': -38.9601,
      'lon': -68.0897,
    },
  ],
};
