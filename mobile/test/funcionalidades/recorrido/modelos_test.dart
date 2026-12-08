import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:snapit/funcionalidades/recorrido/modelos.dart';

import '../../apoyo/recorrido.dart';

void main() {
  test('la zona piloto pasa de [lon, lat] (GeoJSON) a LatLng', () {
    final [zona] = ZonaPiloto.desdeGeoJson(zonaPilotoJson);

    expect(zona.nombre, 'Bouquet Roldán y La Sirena');
    expect(zona.contorno.first, const LatLng(-38.96258, -68.09023));
    expect(zona.contorno, hasLength(5));
  });

  test('sin zonas activas, la lista queda vacía', () {
    expect(
      ZonaPiloto.desdeGeoJson({'type': 'FeatureCollection', 'features': []}),
      isEmpty,
    );
  });

  test('el recorrido trae la traza en orden, como LatLng', () {
    final recorrido = Recorrido.desdeJson(recorridoJson(metros: 650));
    final camino = recorrido.recomendado;

    expect(camino.distanciaMetros, 650);
    expect(camino.minutosEstimados, 13);
    expect(camino.traza.first, origenEnZona);
    expect(camino.traza.last, destinoEnZona);
    expect(camino.transitable, isTrue);
    expect(camino.problemas, isEmpty);
    expect(recorrido.masCorto, isNull);
  });

  test('lee los problemas del camino: incidentes y atributos', () {
    final camino = Recorrido.desdeJson(
      recorridoJson(
        metros: 650,
        problemas: [
          problemaIncidenteJson(bloquea: false, estado: 'REGISTRADO'),
          problemaAtributoJson(cuadras: 3),
        ],
      ),
    ).recomendado;

    final [incidente, atributo] = camino.problemas;
    expect(incidente.efecto, EfectoProblema.encarece);
    expect(incidente.incidente!.categoria, 'Vereda rota');
    expect(incidente.incidente!.enRevision, isTrue);
    expect(incidente.punto, const LatLng(-38.9592, -68.0878));
    expect(incidente.trazas.single, [
      const LatLng(-38.9590, -68.0870),
      const LatLng(-38.9595, -68.0885),
    ]);
    expect(atributo.incidente, isNull);
    expect(atributo.regla, 'sin_rampa');
    expect(atributo.cuadras, 3);
    expect(atributo.trazas, hasLength(3));
    // Un atributo se marca en el medio de su primera cuadra.
    expect(atributo.punto!.latitude, closeTo(-38.95875, 1e-9));
    expect(atributo.punto!.longitude, closeTo(-68.0865, 1e-9));
  });

  test('el más corto trae sus bloqueos y lo que el recomendado evita', () {
    final recorrido = Recorrido.desdeJson(
      recorridoJson(
        metros: 650,
        masCorto: masCortoJson(
          metros: 450,
          problemas: [
            problemaIncidenteJson(evitado: true),
            problemaAtributoJson(evitado: false),
          ],
        ),
      ),
    );
    final masCorto = recorrido.masCorto!;

    expect(masCorto.distanciaMetros, 450);
    expect(masCorto.transitable, isFalse);
    expect(masCorto.bloqueos, 1);
    expect(masCorto.evitados.map((p) => p.incidente?.id), [31]);
  });

  test('sin camino transitable, el recomendado viene con sus bloqueos', () {
    final recorrido = Recorrido.desdeJson(
      recorridoJson(
        metros: 450,
        transitable: false,
        problemas: [problemaIncidenteJson()],
      ),
    );

    expect(recorrido.recomendado.transitable, isFalse);
    expect(recorrido.recomendado.bloqueos, 1);
  });

  test('un servidor anterior, sin problemas ni más corto, se lee igual', () {
    final recorrido = Recorrido.desdeJson({
      'distanciaMetros': 450,
      'minutosEstimados': 9,
      'geometria': {'type': 'LineString', 'coordinates': <Object>[]},
      'evitados': <Object>[],
    });

    expect(recorrido.recomendado.transitable, isTrue);
    expect(recorrido.recomendado.problemas, isEmpty);
    expect(recorrido.masCorto, isNull);
  });

  test('el punto medio se mide a lo largo de la línea, no por cantidad de '
      'puntos', () {
    // Una L: 3 unidades hacia el norte y 1 hacia el este. La mitad (2) cae
    // sobre el primer tramo, aunque la línea tenga tres puntos.
    final medio = puntoMedio(const [
      LatLng(0, 0),
      LatLng(0.003, 0),
      LatLng(0.003, 0.001),
    ]);

    expect(medio.latitude, closeTo(0.002, 1e-9));
    expect(medio.longitude, closeTo(0, 1e-9));
    expect(puntoMedio(const [LatLng(1, 2)]), const LatLng(1, 2));
  });

  test('la distancia se muestra en metros o en kilómetros con coma', () {
    expect(formatoDistancia(450), '450 m');
    expect(formatoDistancia(999), '999 m');
    expect(formatoDistancia(1000), '1,0 km');
    expect(formatoDistancia(1260), '1,3 km');
  });

  test('el tiempo se muestra en minutos o en horas y minutos', () {
    expect(formatoMinutos(9), '9 min');
    expect(formatoMinutos(60), '1 h');
    expect(formatoMinutos(65), '1 h 5 min');
    const camino = Camino(
      distanciaMetros: 1260,
      minutosEstimados: 65,
      traza: [],
    );
    expect(camino.distancia, '1,3 km');
    expect(camino.tiempo, '1 h 5 min');
  });
}
