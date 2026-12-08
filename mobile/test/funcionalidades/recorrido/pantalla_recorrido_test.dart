import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:snapit/compartido/tema/tema_app.dart';
import 'package:snapit/funcionalidades/recorrido/hoja_recorrido.dart';
import 'package:snapit/funcionalidades/recorrido/repositorio_recorrido.dart';
import 'package:snapit/funcionalidades/reportar/pantalla_elegir_punto.dart';

import '../../apoyo/app_de_prueba.dart';
import '../../apoyo/recorrido.dart';
import '../../apoyo/servidor_falso.dart';

/// Responde como el servidor. Con una vereda rota en el camino corto, la silla
/// de ruedas (perfil 1) tiene que dar la vuelta y el bastón (perfil 2) no.
class ServidorDeRecorridos extends ServidorFalso {
  ServidorDeRecorridos({this.perfilDelUsuario = 1})
    : super((_) => json(500, {}));

  final int? perfilDelUsuario;

  /// Si no es null, `/recorridos` responde este error.
  Future<ResponseBody> Function()? errorRecorrido;

  /// Los problemas del recomendado y el más corto, como los manda el
  /// servidor.
  List<Map<String, Object?>> problemas = const [];
  Map<String, Object?>? masCorto;
  bool transitable = true;
  Future<ResponseBody> Function()? respuestaBusqueda;

  List<Map<String, dynamic>> get consultasRecorrido => [
    for (final pedido in pedidos)
      if (pedido.ruta == '/recorridos') pedido.consulta,
  ];

  @override
  Future<ResponseBody> Function(RequestOptions pedido) get responder =>
      (pedido) => switch (pedido.path) {
        '/zona-piloto' => json(200, zonaPilotoJson),
        '/perfiles-movilidad' => json(200, perfilesJson),
        '/incidentes' => json(200, {'incidentes': <Object>[]}),
        '/geocodificacion' =>
          respuestaBusqueda?.call() ?? json(200, lugaresJson),
        '/recorridos' =>
          errorRecorrido?.call() ??
              json(
                200,
                recorridoJson(
                  metros: pedido.queryParameters['perfilId'] == '1' ? 650 : 450,
                  problemas: problemas,
                  masCorto: masCorto,
                  transitable: transitable,
                ),
              ),
        _ => json(200, {
          'usuario': usuarioJson(perfilMovilidadId: perfilDelUsuario),
        }),
      };
}

/// Abre la app con sesión de vecino, en un celular de 360 × 780, y entra a
/// la pestaña Recorrido.
Future<void> abrirRecorrido(
  WidgetTester tester,
  ServidorFalso servidor, {
  UbicacionFalsa? ubicacion,
}) async {
  tester.view.physicalSize = const Size(1080, 2340);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  guardarSesion();

  await abrirApp(
    tester,
    servidor,
    ubicacion: ubicacion ?? UbicacionFalsa(origenEnZona),
  );
  await tester.tap(find.text('Recorrido'));
  await tester.pumpAndSettle();
}

/// Un texto de la hoja del resultado (el mapa también nombra los incidentes).
Finder enLaHoja(String texto) =>
    find.descendant(of: find.byType(HojaRecorrido), matching: find.text(texto));

Future<void> tocar(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> origenEnMiUbicacion(WidgetTester tester) async {
  await tocar(tester, find.text('Elegí desde dónde salís'));
  await tocar(tester, find.text('Mi ubicación actual'));
}

Future<void> destinoPorDireccion(WidgetTester tester) async {
  await tocar(tester, find.text('Elegí a dónde vas'));
  await tocar(tester, find.text('Buscar una dirección'));
  await tester.enterText(find.byType(TextField), 'Saavedra 500');
  await tocar(tester, find.text('Buscar'));
  await tocar(tester, find.text('Cornelio Saavedra 500, La Sirena'));
}

Future<void> elegirPerfil(
  WidgetTester tester,
  String actual,
  String nuevo,
) async {
  await tocar(tester, find.text(actual));
  await tocar(tester, find.text(nuevo).last);
}

void main() {
  testWidgets('dibuja la zona piloto y arranca con el perfil del usuario', (
    tester,
  ) async {
    await abrirRecorrido(tester, ServidorDeRecorridos());

    expect(find.byType(PolygonLayer), findsOneWidget);
    final silla = tester.widget<ChoiceChip>(
      find.widgetWithText(ChoiceChip, 'Silla de ruedas'),
    );
    expect(silla.selected, isTrue);
    expect(find.text('Elegí desde dónde salís y a dónde vas.'), findsOneWidget);
  });

  testWidgets(
    'con origen, destino y perfil dibuja el recorrido con distancia y '
    'tiempo',
    (tester) async {
      final servidor = ServidorDeRecorridos();
      await abrirRecorrido(tester, servidor);

      await origenEnMiUbicacion(tester);
      await destinoPorDireccion(tester);

      expect(find.bySemanticsLabel('Desde: Tu ubicación'), findsOneWidget);
      expect(
        find.bySemanticsLabel('Hasta: Cornelio Saavedra 500, La Sirena'),
        findsOneWidget,
      );
      expect(find.text('650 m · 13 min caminando'), findsOneWidget);
      expect(find.byType(PolylineLayer), findsOneWidget);
      // La app arranca en oscuro, pero el mapa es claro: la línea y las
      // marcas no usan el primario del tema, que casi no se vería encima.
      final lineas = tester
          .widget<PolylineLayer>(find.byType(PolylineLayer))
          .polylines;
      final linea = lineas.singleWhere((l) => l.borderStrokeWidth > 0);
      expect(linea.color, ColoresFijos.valores.recorrido);
      expect(linea.borderColor, ColoresFijos.valores.recorridoBorde);
      // Y una línea de puntos une cada punto con su esquina.
      expect(
        lineas.where((l) => l.pattern.spacingFactor != null),
        hasLength(2),
      );
      for (final marca in ['Origen', 'Destino']) {
        expect(
          find.byWidgetPredicate(
            (w) => w is Semantics && w.properties.label == marca,
          ),
          findsOneWidget,
        );
      }
      expect(servidor.consultasRecorrido.single, {
        'origen': puntoApi(origenEnZona),
        'destino': puntoApi(destinoEnZona),
        'perfilId': '1',
      });
    },
  );

  testWidgets('muestra el más corto al lado y explica por qué da la vuelta', (
    tester,
  ) async {
    final servidor = ServidorDeRecorridos()
      ..masCorto = masCortoJson(
        metros: 450,
        problemas: [
          problemaIncidenteJson(
            categoria: 'Incendio',
            direccion: 'Lanín 200',
            evitado: true,
          ),
        ],
      );
    await abrirRecorrido(tester, servidor);

    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    expect(find.text('Recomendado'), findsOneWidget);
    expect(find.text('650 m · 13 min'), findsOneWidget);
    expect(find.text('Más corto'), findsOneWidget);
    expect(find.text('450 m · 9 min'), findsOneWidget);
    expect(find.text('1 bloqueo'), findsOneWidget);
    expect(
      find.text(
        'Da 200 m más de vuelta (4 min más) para evitar lo que tiene el más '
        'corto: «Incendio» en Lanín 200.',
      ),
      findsOneWidget,
    );
    expect(find.text('Lo que evitamos (1)'), findsOneWidget);
    expect(find.text('Lo evitamos: no se puede pasar'), findsOneWidget);
    // El fuego, en la lista y en el mapa, sobre lo que esquivó.
    expect(find.byIcon(Icons.local_fire_department), findsNWidgets(2));
    // Los dos caminos y lo que bloquea al más corto, pintado encima.
    final lineas = tester
        .widget<PolylineLayer>(find.byType(PolylineLayer))
        .polylines;
    // El más corto va en gris, con lo que lo bloquea pintado en rojo.
    expect(
      lineas.map((l) => l.color),
      containsAll([
        ColoresFijos.valores.recorrido,
        ColoresFijos.valores.recorridoAlternativo,
        ColoresGravedad.claro.grave,
      ]),
    );
    // Y el tiempo de cada uno sobre su línea; tocar el del otro lo elige.
    await tocar(tester, find.bySemanticsLabel(RegExp('^Ver el otro camino')));
    expect(
      find.text(
        'Es 200 m más corto, pero con Silla de ruedas no se '
        'puede pasar: 1 bloqueo en el camino.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('tocar el más corto muestra lo que lo bloquea', (tester) async {
    final servidor = ServidorDeRecorridos()
      ..masCorto = masCortoJson(
        metros: 450,
        problemas: [problemaIncidenteJson(evitado: true)],
      );
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    await tocar(tester, find.text('Más corto'));

    expect(
      tester.getSemantics(find.bySemanticsLabel(RegExp('^Más corto:'))),
      matchesSemantics(
        isButton: true,
        isSelected: true,
        hasTapAction: true,
        hasSelectedState: true,
      ),
    );
    expect(
      find.text(
        'Es 200 m más corto, pero con Silla de ruedas no se puede pasar: '
        '1 bloqueo en el camino.',
      ),
      findsOneWidget,
    );
    expect(find.text('En este camino (1)'), findsOneWidget);
    expect(enLaHoja('Vereda rota'), findsOneWidget);
    expect(find.text('No se puede pasar'), findsOneWidget);
    expect(find.text('Lo que evitamos (1)'), findsNothing);
  });

  testWidgets('avisa lo que el recomendado tiene aunque no lo pueda evitar', (
    tester,
  ) async {
    final servidor = ServidorDeRecorridos()
      ..problemas = [
        problemaIncidenteJson(bloquea: false, estado: 'REGISTRADO'),
        problemaAtributoJson(cuadras: 2),
      ];
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    expect(find.text('En este camino (2)'), findsOneWidget);
    expect(enLaHoja('Vereda rota'), findsOneWidget);
    expect(find.text('Lanín 200 · En revisión'), findsOneWidget);
    expect(find.text('Cuadras sin rampa confirmada'), findsOneWidget);
    expect(find.text('2 cuadras · 200 m'), findsOneWidget);
    expect(find.text('Cuesta más'), findsNWidgets(2));
    expect(find.textContaining('Es el camino más corto'), findsOneWidget);
    // El incidente se puede abrir.
    expect(find.byTooltip('Ver el incidente'), findsOneWidget);
  });

  testWidgets('sin camino transitable muestra igual el recorrido y avisa qué '
      'lo bloquea', (tester) async {
    final servidor = ServidorDeRecorridos()
      ..transitable = false
      ..problemas = [
        problemaIncidenteJson(categoria: 'Obra que interrumpe el paso'),
      ];
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    expect(
      find.text('Ningún camino es transitable para Silla de ruedas'),
      findsOneWidget,
    );
    expect(
      find.textContaining('1 lugar que no vas a poder pasar'),
      findsOneWidget,
    );
    // El recorrido se ve igual, con su distancia y su tiempo.
    expect(find.text('650 m · 13 min caminando'), findsOneWidget);
    expect(find.byType(PolylineLayer), findsOneWidget);
    expect(enLaHoja('Obra que interrumpe el paso'), findsOneWidget);
    expect(find.text('No se puede pasar'), findsOneWidget);
    // Y en el mapa, con su nombre corto.
    expect(find.text('Obra'), findsOneWidget);
  });

  testWidgets('cambiar de perfil recalcula el recorrido y se nota la '
      'diferencia', (tester) async {
    final servidor = ServidorDeRecorridos();
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);
    expect(find.text('650 m · 13 min caminando'), findsOneWidget);

    await elegirPerfil(tester, 'Silla de ruedas', 'Bastón o andador');

    expect(find.text('450 m · 9 min caminando'), findsOneWidget);
    expect(servidor.consultasRecorrido.map((c) => c['perfilId']), ['1', '2']);
  });

  testWidgets('sin perfil elegido pide elegirlo antes de calcular', (
    tester,
  ) async {
    final servidor = ServidorDeRecorridos(perfilDelUsuario: null);
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    expect(
      find.text('Elegí tu perfil de movilidad para calcular el recorrido.'),
      findsOneWidget,
    );
    expect(servidor.consultasRecorrido, isEmpty);

    await elegirPerfil(tester, 'Elegí cómo te movés', 'Bastón o andador');

    expect(find.text('450 m · 9 min caminando'), findsOneWidget);
  });

  for (final (codigo, mensaje) in [
    (
      'FUERA_DE_ZONA',
      'El destino queda fuera de la zona piloto: por ahora los recorridos se '
          'calculan solo dentro de ella',
    ),
    ('SIN_RECORRIDO', 'No hay un recorrido transitable'),
  ]) {
    testWidgets('$codigo: muestra el mensaje del servidor, sin reintentar', (
      tester,
    ) async {
      final servidor = ServidorDeRecorridos()
        ..errorRecorrido = () => errorApi(422, codigo, mensaje);
      await abrirRecorrido(tester, servidor);
      await origenEnMiUbicacion(tester);
      await destinoPorDireccion(tester);

      expect(find.text(mensaje), findsOneWidget);
      expect(find.text('Reintentar'), findsNothing);
      expect(find.byType(PolylineLayer), findsNothing);
    });
  }

  testWidgets('sin conexión deja reintentar', (tester) async {
    final servidor = ServidorDeRecorridos()
      ..errorRecorrido = () async =>
          sinConexion(RequestOptions(path: '/recorridos'));
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    servidor.errorRecorrido = null;
    await tocar(tester, find.text('Reintentar'));

    expect(find.text('650 m · 13 min caminando'), findsOneWidget);
  });

  testWidgets('sin ubicación avisa y deja elegir el origen de otra forma', (
    tester,
  ) async {
    await abrirRecorrido(
      tester,
      ServidorDeRecorridos(),
      ubicacion: UbicacionFalsa(),
    );

    await origenEnMiUbicacion(tester);

    expect(find.textContaining('No pudimos leer tu ubicación'), findsOneWidget);
    expect(find.text('Elegí desde dónde salís'), findsOneWidget);
  });

  testWidgets('marcar en el mapa muestra la zona y usa el punto elegido', (
    tester,
  ) async {
    await abrirRecorrido(tester, ServidorDeRecorridos());

    await tocar(tester, find.text('Elegí a dónde vas'));
    await tocar(tester, find.text('Marcar en el mapa'));

    expect(find.byType(PantallaElegirPunto), findsOneWidget);
    expect(find.widgetWithText(AppBar, 'Destino'), findsOneWidget);
    expect(find.byType(PolygonLayer), findsOneWidget);
    await tocar(tester, find.text('Usar este punto'));

    expect(
      find.bySemanticsLabel('Hasta: Punto marcado en el mapa'),
      findsOneWidget,
    );
  });

  group('buscar una dirección', () {
    Future<void> buscar(WidgetTester tester, String texto) async {
      await tocar(tester, find.text('Elegí a dónde vas'));
      await tocar(tester, find.text('Buscar una dirección'));
      await tester.enterText(find.byType(TextField), texto);
      await tocar(tester, find.text('Buscar'));
    }

    testWidgets('pide al menos 3 letras sin consultar', (tester) async {
      final servidor = ServidorDeRecorridos();
      await abrirRecorrido(tester, servidor);

      await buscar(tester, 'ab');

      expect(find.text('Escribí al menos 3 letras'), findsOneWidget);
      expect(servidor.cantidad('/geocodificacion'), 0);
    });

    testWidgets('sin resultados dice qué hacer', (tester) async {
      final servidor = ServidorDeRecorridos()
        ..respuestaBusqueda = () => json(200, {'lugares': <Object>[]});
      await abrirRecorrido(tester, servidor);

      await buscar(tester, 'xyzzy');

      expect(
        find.textContaining('No encontramos ese lugar en Neuquén'),
        findsOneWidget,
      );
    });

    testWidgets('con el servicio caído muestra el mensaje del servidor', (
      tester,
    ) async {
      const mensaje =
          'No se pudo buscar la dirección porque el servicio de mapas no '
          'responde. Probá de nuevo en un rato o marcá el punto en el mapa';
      final servidor = ServidorDeRecorridos()
        ..respuestaBusqueda = () =>
            errorApi(503, 'GEOCODIFICACION_NO_DISPONIBLE', mensaje);
      await abrirRecorrido(tester, servidor);

      await buscar(tester, 'Saavedra 500');

      expect(find.text(mensaje), findsOneWidget);
    });

    testWidgets('después de una falla, buscar el mismo texto vuelve a '
        'consultar', (tester) async {
      var fallas = 1;
      final servidor = ServidorDeRecorridos()
        ..respuestaBusqueda = () => fallas-- > 0
            ? errorApi(503, 'GEOCODIFICACION_NO_DISPONIBLE', 'Sin servicio')
            : json(200, lugaresJson);
      await abrirRecorrido(tester, servidor);

      await buscar(tester, 'Saavedra 500');
      expect(find.text('Sin servicio'), findsOneWidget);

      await tocar(tester, find.text('Buscar'));

      expect(servidor.cantidad('/geocodificacion'), 2);
      expect(find.text('Sin servicio'), findsNothing);
      expect(find.text('Cornelio Saavedra 500, La Sirena'), findsOneWidget);
    });
  });

  testWidgets('botones de 48 dp o más, con nombre para el lector de pantalla '
      'y texto con contraste', (tester) async {
    final semantica = tester.ensureSemantics();
    // Con los dos caminos y problemas de los dos tipos: la hoja completa.
    final servidor = ServidorDeRecorridos()
      ..problemas = [problemaAtributoJson()]
      ..masCorto = masCortoJson(
        metros: 450,
        problemas: [problemaIncidenteJson(evitado: true)],
      );
    await abrirRecorrido(tester, servidor);
    await origenEnMiUbicacion(tester);
    await destinoPorDireccion(tester);

    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    await expectLater(tester, meetsGuideline(textContrastGuideline));

    await tocar(tester, find.text('Más corto'));

    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(textContrastGuideline));
    semantica.dispose();
  });

  testWidgets(
    'un recorrido pedido con palabras en el mapa llega cargado y se calcula',
    (tester) async {
      final servidor = _ServidorConConsulta();
      tester.view.physicalSize = const Size(1080, 2340);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      guardarSesion();
      await abrirApp(tester, servidor, ubicacion: UbicacionFalsa(origenEnZona));
      await tocar(tester, find.text('Mapa'));

      await tester.enterText(
        find.widgetWithText(TextField, 'Preguntá o pedí un recorrido'),
        '¿Cómo llego a la escuela 132 con bastón?',
      );
      await tocar(tester, find.byTooltip('Buscar'));
      await tocar(tester, find.text('Ver el recorrido'));

      // «Acá» llegó sin coordenadas: la pantalla leyó la ubicación del
      // teléfono, y usó el perfil pedido en vez del del usuario.
      expect(servidor.consultasRecorrido.single, {
        'origen': puntoApi(origenEnZona),
        'destino': puntoApi(destinoEnZona),
        'perfilId': '2',
      });
      expect(find.text(_descripcionPedido), findsOneWidget);
      expect(find.text('Bastón o andador'), findsOneWidget);
      expect(find.byType(PolylineLayer), findsOneWidget);

      // El cartel ocupa dos renglones para no achicar el mapa; tocándolo se
      // lee entero.
      Text cartel() => tester.widget<Text>(find.text(_descripcionPedido));
      expect(cartel().maxLines, 2);
      await tocar(tester, find.text(_descripcionPedido));
      expect(cartel().maxLines, isNull);

      await tocar(tester, find.byTooltip('Ocultar'));
      expect(find.text(_descripcionPedido), findsNothing);
    },
  );
}

const _descripcionPedido =
    'Entendí: un recorrido a pie desde tu ubicación hasta Escuela Primaria '
    'N° 132, para bastón o andador.';

/// El de recorridos, que además interpreta una consulta como un pedido de
/// recorrido a la Escuela 132 con bastón.
class _ServidorConConsulta extends ServidorDeRecorridos {
  @override
  Future<ResponseBody> Function(RequestOptions pedido) get responder =>
      (pedido) => pedido.path == '/consultas/interpretar'
      ? json(200, {
          'tipo': 'RECORRIDO',
          'origen': {
            'nombre': 'Tu ubicación',
            'lat': null,
            'lon': null,
            'ubicacionActual': true,
            'enZona': null,
          },
          'destino': {
            'nombre': 'Escuela Primaria N° 132',
            'lat': destinoEnZona.latitude,
            'lon': destinoEnZona.longitude,
            'ubicacionActual': false,
            'enZona': true,
          },
          'perfil': {'id': 2, 'nombre': 'Bastón o andador'},
          'descripcion': _descripcionPedido,
          'registroIaId': 9,
        })
      : super.responder(pedido);
}
