import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:snapit/funcionalidades/mapa/historial.dart';

import '../../apoyo/servidor_falso.dart';
import 'mapa_incidentes_test.dart' hide main;

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('los días a los que se vuelve son los 7 anteriores, en hora de '
      'Argentina', () {
    // 3 de diciembre a la 1 de la madrugada en UTC: en Argentina todavía es
    // el 2 a la noche.
    final dias = diasAnteriores(DateTime.utc(2026, 12, 3, 1));

    expect(dias.map((d) => d.texto), [
      '2026-12-01',
      '2026-11-30',
      '2026-11-29',
      '2026-11-28',
      '2026-11-27',
      '2026-11-26',
      '2026-11-25',
    ]);
    expect(dias[0].etiqueta, 'Ayer');
    expect(dias[1].etiqueta, 'lun 30');
  });

  testWidgets('volver a un día anterior pide ese día, y «Ahora» vuelve al '
      'mapa de hoy', (tester) async {
    final servidor = servidorDelMapa();
    await abrirMapa(tester, servidor);
    final ayer = diasAnteriores().first;

    await tester.tap(find.widgetWithText(ChoiceChip, 'Ayer'));
    await esperarAlMapa(tester);
    expect(ultimaConsulta(servidor)['dia'], ayer.texto);

    await tester.tap(find.widgetWithText(ChoiceChip, 'Ahora'));
    await esperarAlMapa(tester);
    expect(ultimaConsulta(servidor).containsKey('dia'), isFalse);
  });

  testWidgets('la zona roja marca lo que reportaron muchos', (tester) async {
    final servidor = servidorDelMapa([
      {...incidenteJson(9, estado: 'VERIFICADO'), 'cantidadReportes': 4},
    ]);
    await abrirMapa(tester, servidor);

    final circulos = tester.widget<CircleLayer>(find.byType(CircleLayer));
    expect(circulos.circles, hasLength(1));
  });

  testWidgets('la ficha de algo que ya pasó lo avisa', (tester) async {
    final servidor = servidorDelMapa();
    final responder = servidor.responder;
    servidor.responder = (pedido) => pedido.path == '/incidentes/9'
        ? json(200, {...fichaJson(9), 'vigente': false})
        : responder(pedido);
    await abrirMapa(tester, servidor);

    await tocar(tester, find.bySemanticsLabel('Cordón sin rampa, En revisión'));

    expect(find.textContaining('Esto ya pasó.'), findsOneWidget);
  });
}
