import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:snapit/compartido/mapa/capa_osm.dart';
import 'package:snapit/compartido/tema/tema_app.dart';
import 'package:snapit/funcionalidades/mapa/barra_consulta.dart';
import 'package:snapit/funcionalidades/mapa/consulta_interpretada.dart';
import 'package:snapit/funcionalidades/mapa/modelos.dart';
import 'package:snapit/funcionalidades/principal/seccion.dart';
import 'package:snapit/funcionalidades/recorrido/confirmar_recorrido.dart';
import 'package:snapit/funcionalidades/recorrido/pedido_recorrido.dart';

import '../../apoyo/app_de_prueba.dart';
import '../../apoyo/servidor_falso.dart';

const Map<String, Object?> _respuestaInterpretada = {
  'tipo': 'MAPA',
  'centro': null,
  'filtros': {
    'categoriaId': 3,
    'estado': 'VERIFICADO',
    'desde': '2026-10-01',
    'hasta': null,
    'barrio': 'Centro',
  },
  'descripcion': 'Pozos verificados en el Centro',
  'registroIaId': 42,
};

const _hospital = {
  'nombre': 'Hospital Bouquet Roldán',
  'lat': -38.9573,
  'lon': -68.0934,
  'ubicacionActual': false,
  'enZona': true,
};

const Map<String, Object?> _respuestaRecorrido = {
  'tipo': 'RECORRIDO',
  'origen': {
    'nombre': 'Tu ubicación',
    'lat': null,
    'lon': null,
    'ubicacionActual': true,
    'enZona': null,
  },
  'destino': _hospital,
  'perfil': {'id': 1, 'nombre': 'Silla de ruedas'},
  'descripcion':
      'Entendí: un recorrido a pie desde tu ubicación hasta Hospital '
      'Bouquet Roldán, para silla de ruedas.',
  'registroIaId': 43,
};

const _categoriasJson = {
  'categorias': [
    {'id': 3, 'nombre': 'Cordón sin rampa'},
  ],
};

ServidorFalso _servidorDeConsulta(
  Future<ResponseBody> Function(RequestOptions pedido) responderConsulta, {
  String rol = 'VECINO',
}) {
  return ServidorFalso(
    (pedido) => switch (pedido.path) {
      '/auth/yo' => json(200, {'usuario': usuarioJson(rol: rol)}),
      '/consultas/interpretar' => responderConsulta(pedido),
      '/categorias' => json(200, _categoriasJson),
      '/barrios' => json(200, {
        'barrios': ['Centro'],
      }),
      _ => errorApi(404, 'RUTA_NO_ENCONTRADA', 'No existe'),
    },
  );
}

Future<ProviderContainer> _abrirBarra(
  WidgetTester tester,
  ServidorFalso servidor,
  ValueChanged<FiltrosMapa> alAplicar, {
  ValueChanged<LugarConsultado>? alCentrar,
  UbicacionFalsa? ubicacion,
}) async {
  tester.view.physicalSize = const Size(1080, 2340);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);

  final contenedor = contenedorDePrueba(servidor, ubicacion: ubicacion);
  await tester.pumpWidget(
    UncontrolledProviderScope(
      container: contenedor,
      child: MaterialApp(
        theme: crearTema(),
        home: Scaffold(
          body: BarraConsulta(
            filtrosActuales: const FiltrosMapa(),
            alAplicar: alAplicar,
            alCentrar: alCentrar,
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  return contenedor;
}

Future<void> _preguntar(WidgetTester tester, String texto) async {
  await tester.enterText(find.byType(TextField), texto);
  await tester.tap(find.byTooltip('Buscar'));
  await tester.pumpAndSettle();
}

void main() {
  setUp(guardarSesion);

  test('las fechas de la IA se leen en hora local', () {
    final consulta =
        ConsultaInterpretada.desdeJson(_respuestaInterpretada)
            as MapaInterpretado;

    expect(
      consulta.filtros,
      FiltrosMapa(
        categoriaId: 3,
        estado: EstadoVisible.verificado,
        desde: DateTime(2026, 10, 1),
        barrio: 'Centro',
      ),
    );
    expect(consulta.descripcion, 'Pozos verificados en el Centro');
    expect(consulta.registroIaId, 42);
  });

  test('copyWith permite limpiar un filtro sin tocar los demás', () {
    final original = FiltrosMapa(
      categoriaId: 1,
      estado: EstadoVisible.registrado,
      desde: DateTime(2026, 1, 2),
      hasta: DateTime(2026, 1, 3),
      barrio: 'Centro',
    );

    expect(
      original.copyWith(barrio: null),
      FiltrosMapa(
        categoriaId: 1,
        estado: EstadoVisible.registrado,
        desde: DateTime(2026, 1, 2),
        hasta: DateTime(2026, 1, 3),
      ),
    );
    expect(original.barrio, 'Centro');
  });

  testWidgets('interpreta la consulta y aplica los filtros revisados', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaInterpretada),
    );
    FiltrosMapa? aplicados;
    await _abrirBarra(tester, servidor, (filtros) => aplicados = filtros);

    await tester.enterText(find.byType(TextField), '  pozos en el centro  ');
    await tester.tap(find.byTooltip('Buscar'));
    await tester.pumpAndSettle();

    final pedido = servidor.pedidos.singleWhere(
      (p) => p.ruta == '/consultas/interpretar',
    );
    expect(pedido.metodo, 'POST');
    expect(pedido.datos, {'texto': 'pozos en el centro'});
    expect(find.text('Revisá los filtros'), findsOneWidget);
    expect(find.text('Pozos verificados en el Centro'), findsOneWidget);
    expect(find.text('Barrio: Centro'), findsOneWidget);

    await tester.tap(find.text('Buscar con estos filtros'));
    await tester.pumpAndSettle();

    expect(
      aplicados,
      FiltrosMapa(
        categoriaId: 3,
        estado: EstadoVisible.verificado,
        desde: DateTime(2026, 10, 1),
        barrio: 'Centro',
      ),
    );
  });

  testWidgets('si la IA no entiende, avisa y ofrece los filtros comunes', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await errorApi(
        422,
        'CONSULTA_NO_ENTENDIDA',
        'No entendimos la consulta.',
      ),
    );
    FiltrosMapa? aplicados;
    await _abrirBarra(tester, servidor, (filtros) => aplicados = filtros);

    await tester.enterText(find.byType(TextField), 'no entiendo nada');
    await tester.tap(find.byTooltip('Buscar'));
    await tester.pumpAndSettle();

    expect(find.text('No entendimos la consulta.'), findsOneWidget);
    expect(find.text('Filtros'), findsOneWidget);

    await tester.tap(find.text('Limpiar filtros'));
    await tester.pumpAndSettle();

    expect(aplicados, const FiltrosMapa());
  });

  test('sin tipo se lee como una consulta del mapa (servidor anterior)', () {
    final json = {..._respuestaInterpretada}..remove('tipo');

    expect(ConsultaInterpretada.desdeJson(json), isA<MapaInterpretado>());
  });

  test('lee un recorrido: «acá» sin coordenadas, el destino y el perfil', () {
    final consulta =
        ConsultaInterpretada.desdeJson(_respuestaRecorrido)
            as RecorridoInterpretado;

    expect(consulta.origen!.ubicacionActual, isTrue);
    expect(consulta.origen!.punto, isNull);
    expect(consulta.origen!.etiqueta, 'Tu ubicación');
    expect(consulta.destino!.punto, const LatLng(-38.9573, -68.0934));
    expect(consulta.destino!.enZona, isTrue);
    expect(consulta.perfilId, 1);
    expect(consulta.perfilNombre, 'Silla de ruedas');
  });

  testWidgets('manda la ubicación del teléfono si la hay', (tester) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaInterpretada),
    );
    await _abrirBarra(
      tester,
      servidor,
      (_) {},
      ubicacion: UbicacionFalsa(const LatLng(-38.95, -68.08)),
    );

    await _preguntar(tester, '¿Qué hay cerca mío?');

    final pedido = servidor.pedidos.singleWhere(
      (p) => p.ruta == '/consultas/interpretar',
    );
    expect(pedido.datos, {
      'texto': '¿Qué hay cerca mío?',
      'ubicacion': {'lat': -38.95, 'lon': -68.08},
    });
  });

  testWidgets('un pedido de recorrido se confirma y abre la sección cargada', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaRecorrido),
    );
    final contenedor = await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, '¿Cómo llego al hospital en silla de ruedas?');

    expect(find.text('Revisá el recorrido'), findsOneWidget);
    expect(find.text('Tu ubicación'), findsOneWidget);
    expect(find.text('Hospital Bouquet Roldán'), findsOneWidget);
    expect(find.text('Silla de ruedas'), findsOneWidget);
    // «Acá» llegó sin coordenadas: el mapa de la hoja muestra solo el destino.
    expect(find.byType(MapaDelPedido), findsOneWidget);
    expect(find.byType(PinMapa), findsOneWidget);

    await tester.tap(find.text('Ver el recorrido'));
    await tester.pumpAndSettle();

    expect(contenedor.read(seccionProvider), Seccion.recorrido);
    expect(contenedor.read(pedidoRecorridoProvider)?.registroIaId, 43);
    expect(find.text('Revisá el recorrido'), findsNothing);
  });

  testWidgets('con el origen y el destino ubicados, el mapa marca los dos', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, {
        ..._respuestaRecorrido,
        'origen': {
          'nombre': 'Escuela Primaria N° 132',
          'lat': -38.9604,
          'lon': -68.0835,
          'ubicacionActual': false,
          'enZona': true,
        },
      }),
    );
    await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, 'De la escuela 132 al hospital');

    expect(find.byType(MapaDelPedido), findsOneWidget);
    expect(find.byType(PinMapa), findsNWidgets(2));
    expect(find.bySemanticsLabel('Mapa con el origen y el destino'), findsOne);
  });

  testWidgets('sin ningún punto ubicado la hoja no muestra mapa', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, {..._respuestaRecorrido, 'destino': null}),
    );
    await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, 'Quiero ir caminando');

    expect(find.text('Revisá el recorrido'), findsOneWidget);
    expect(find.byType(MapaDelPedido), findsNothing);
  });

  testWidgets('mientras interpreta dice que está entendiendo el pedido', (
    tester,
  ) async {
    final respuesta = Completer<ResponseBody>();
    final servidor = _servidorDeConsulta((_) => respuesta.future);
    await _abrirBarra(tester, servidor, (_) {});

    await tester.enterText(find.byType(TextField), '¿Cómo llego al hospital?');
    await tester.tap(find.byTooltip('Buscar'));
    // La barra de progreso no termina nunca: pumpAndSettle no sirve acá.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    expect(find.text('Entendiendo tu pedido…'), findsOneWidget);

    respuesta.complete(await json(200, _respuestaRecorrido));
    await tester.pumpAndSettle();

    expect(find.text('Entendiendo tu pedido…'), findsNothing);
    expect(find.text('Revisá el recorrido'), findsOneWidget);
  });

  testWidgets('cancelar el recorrido no cambia de sección', (tester) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaRecorrido),
    );
    final contenedor = await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, '¿Cómo llego al hospital?');
    await tester.tap(find.text('Cancelar'));
    await tester.pumpAndSettle();

    expect(contenedor.read(seccionProvider), Seccion.inicio);
    expect(contenedor.read(pedidoRecorridoProvider), isNull);
  });

  testWidgets('un destino fuera de la zona piloto se marca en la hoja', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, {
        ..._respuestaRecorrido,
        'destino': {..._hospital, 'enZona': false},
      }),
    );
    await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, '¿Cómo llego al hospital?');

    expect(find.text('Fuera de la zona piloto'), findsOneWidget);
  });

  testWidgets('un operador ve lo que se entendió, sin calcular el recorrido', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaRecorrido),
      rol: 'OPERADOR',
    );
    guardarSesion();
    await _abrirBarra(tester, servidor, (_) {});

    await _preguntar(tester, '¿Cómo llego al hospital?');

    expect(find.text('Ver el recorrido'), findsNothing);
    expect(
      find.text('Los recorridos se piden desde una cuenta de vecino.'),
      findsOneWidget,
    );
  });

  testWidgets('un lugar de la consulta se muestra y centra el mapa', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async =>
          await json(200, {..._respuestaInterpretada, 'centro': _hospital}),
    );
    FiltrosMapa? aplicados;
    LugarConsultado? centro;
    await _abrirBarra(
      tester,
      servidor,
      (filtros) => aplicados = filtros,
      alCentrar: (lugar) => centro = lugar,
    );

    await _preguntar(tester, '¿Qué pozos hay cerca del hospital?');

    expect(find.text('Cerca de: Hospital Bouquet Roldán'), findsOneWidget);
    await tester.tap(find.text('Buscar con estos filtros'));
    await tester.pumpAndSettle();

    expect(aplicados?.barrio, 'Centro');
    expect(centro?.punto, const LatLng(-38.9573, -68.0934));
  });

  testWidgets('sacar el lugar de la hoja no centra el mapa', (tester) async {
    final servidor = _servidorDeConsulta(
      (_) async =>
          await json(200, {..._respuestaInterpretada, 'centro': _hospital}),
    );
    LugarConsultado? centro;
    await _abrirBarra(tester, servidor, (_) {}, alCentrar: (l) => centro = l);

    await _preguntar(tester, '¿Qué pozos hay cerca del hospital?');
    await tester.tap(find.byTooltip('No centrar el mapa ahí'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Buscar con estos filtros'));
    await tester.pumpAndSettle();

    expect(centro, isNull);
  });

  testWidgets('con el campo vacío ofrece ejemplos y tocar uno lo consulta', (
    tester,
  ) async {
    final servidor = _servidorDeConsulta(
      (_) async => await json(200, _respuestaRecorrido),
    );
    await _abrirBarra(tester, servidor, (_) {});

    expect(find.text('Probá con'), findsNothing);
    await tester.tap(find.byType(TextField));
    await tester.pumpAndSettle();

    expect(find.text('Probá con'), findsOneWidget);
    expect(find.text(ejemplosConsulta.first.texto), findsOneWidget);
    // En la fuente de los tests el texto es muy ancho: se toca el chip cerca
    // de su ícono, que queda a la vista.
    final chip = find.byType(ActionChip).first;
    await tester.tapAt(tester.getTopLeft(chip) + const Offset(16, 16));
    await tester.pumpAndSettle();

    final pedido = servidor.pedidos.singleWhere(
      (p) => p.ruta == '/consultas/interpretar',
    );
    expect(pedido.datos, {'texto': ejemplosConsulta.first.texto});
    expect(find.text('Revisá el recorrido'), findsOneWidget);

    // Al cerrar la hoja el campo no recupera el foco: no vuelve el teclado.
    await tester.tap(find.text('Cancelar'));
    await tester.pumpAndSettle();
    final campo = tester.widget<TextField>(find.byType(TextField));
    expect(campo.focusNode!.hasFocus, isFalse);
  });
}
