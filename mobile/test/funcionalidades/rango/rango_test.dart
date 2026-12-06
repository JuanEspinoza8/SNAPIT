import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';

import '../../apoyo/app_de_prueba.dart';
import '../../apoyo/servidor_falso.dart';

const _aqui = LatLng(-38.95, -68.06);

/// Una sesión de vecino con el feed vacío y sus zonas habituales en memoria.
class _ServidorRango {
  _ServidorRango([List<Map<String, Object?>>? zonas]) : zonas = zonas ?? [] {
    servidor = ServidorFalso((pedido) {
      switch ((pedido.method, pedido.path)) {
        case ('GET', '/auth/yo'):
          return json(200, {'usuario': usuarioJson()});
        case ('GET', '/zonas-habituales'):
          return json(200, {'zonas': this.zonas});
        case ('POST', '/zonas-habituales'):
          final zona = {
            'id': 1,
            ...(pedido.data as Map<String, dynamic>),
            'creadoEn': '2026-12-04T12:00:00.000Z',
          };
          this.zonas.add(zona);
          return json(201, zona);
        case ('GET', '/social/feed'):
          return json(200, {'reportes': <Object>[], 'siguiente': null});
        case ('GET', '/avisos'):
          return json(200, {'avisos': <Object>[]});
        default:
          return errorApi(404, 'RUTA_NO_ENCONTRADA', 'No existe');
      }
    });
  }

  late final ServidorFalso servidor;
  final List<Map<String, Object?>> zonas;

  Iterable<Map<String, dynamic>> get consultasFeed => [
    for (final p in servidor.pedidos)
      if (p.ruta == '/social/feed') p.consulta,
  ];
}

void main() {
  setUp(guardarSesion);

  testWidgets('la primera vez lo pregunta y lo guarda como zona habitual con '
      'su ubicación', (tester) async {
    final falso = _ServidorRango();
    await abrirApp(
      tester,
      falso.servidor,
      ubicacion: UbicacionFalsa(_aqui),
      conRango: true,
    );

    expect(find.text('Tu rango'), findsOneWidget);
    await tester.tap(find.widgetWithText(ChoiceChip, '10 km'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Guardar'));
    await tester.pumpAndSettle();

    expect(find.text('Tu rango'), findsNothing);
    final guardada = falso.servidor.pedidos.lastWhere(
      (p) => p.metodo == 'POST' && p.ruta == '/zonas-habituales',
    );
    expect(guardada.datos, {
      'nombre': 'Mi rango',
      'lat': _aqui.latitude,
      'lon': _aqui.longitude,
      'radioMetros': 10000,
      'activa': true,
    });
    // Desde ahí el feed pide solo lo que está a 10 km.
    expect(falso.consultasFeed.last['cerca'], '-38.95,-68.06,10000');
  });

  testWidgets('con el rango guardado no pregunta y el feed lo usa', (
    tester,
  ) async {
    final falso = _ServidorRango([
      {
        'id': 1,
        'nombre': 'Mi rango',
        'lat': _aqui.latitude,
        'lon': _aqui.longitude,
        'radioMetros': 20000,
        'activa': true,
      },
    ]);
    await abrirApp(
      tester,
      falso.servidor,
      ubicacion: UbicacionFalsa(_aqui),
      conRango: true,
    );

    expect(find.text('Tu rango'), findsNothing);
    expect(falso.consultasFeed, isNotEmpty);
    expect(
      falso.consultasFeed.every((c) => c['cerca'] == '-38.95,-68.06,20000'),
      isTrue,
    );
  });

  testWidgets('«Ahora no» no guarda nada y el feed muestra todo', (
    tester,
  ) async {
    final falso = _ServidorRango();
    await abrirApp(
      tester,
      falso.servidor,
      ubicacion: UbicacionFalsa(_aqui),
      conRango: true,
    );

    await tester.tap(find.text('Ahora no'));
    await tester.pumpAndSettle();

    expect(find.text('Tu rango'), findsNothing);
    expect(falso.servidor.pedidos.where((p) => p.metodo == 'POST'), isEmpty);
    expect(falso.consultasFeed.last.containsKey('cerca'), isFalse);
  });
}
