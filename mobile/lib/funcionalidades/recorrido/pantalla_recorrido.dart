import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../compartido/errores/mensaje_error.dart';
import '../../compartido/mapa/capa_osm.dart';
import '../../compartido/red/error_api.dart';
import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/sesion/sesion.dart';
import '../../compartido/tema/tema_app.dart';
import '../mapa/consulta_interpretada.dart';
import '../mapa/mapa_incidentes.dart';
import '../mapa/ubicacion.dart';
import '../reportar/pantalla_elegir_punto.dart';
import 'buscar_lugar.dart';
import 'hoja_recorrido.dart';
import 'modelos.dart';
import 'pedido_recorrido.dart';
import 'presentacion_recorrido.dart';
import 'repositorio_recorrido.dart';

enum _Forma { ubicacion, mapa, direccion }

/// Cuánto ocupa la hoja del resultado sobre el mapa: al aparecer, plegada y
/// estirada, como fracción del alto del mapa.
const _hojaInicial = 0.42;
const _hojaMinima = 0.16;
const _hojaMaxima = 0.9;

/// Recorrido peatonal accesible (F11): origen, destino y perfil de movilidad.
/// El servidor calcula el camino que evita lo intransitable para ese perfil y
/// el más corto para comparar; cambiar el perfil vuelve a pedirlo.
class PantallaRecorrido extends ConsumerStatefulWidget {
  const PantallaRecorrido({super.key});

  @override
  ConsumerState<PantallaRecorrido> createState() => _PantallaRecorridoState();
}

class _PantallaRecorridoState extends ConsumerState<PantallaRecorrido> {
  final _controlador = MapController();
  final _hoja = DraggableScrollableController();
  var _mapaListo = false;
  PuntoElegido? _origen;
  PuntoElegido? _destino;

  /// El que eligió en esta pantalla. Mientras sea null vale el del usuario.
  int? _perfilElegido;
  var _buscandoUbicacion = false;
  String? _avisoUbicacion;

  /// El último recorrido que se encuadró en el mapa.
  Recorrido? _encuadrado;

  /// El último recorrido que se mostró en la hoja.
  Recorrido? _mostrado;

  /// Si se está mirando el más corto en vez del recomendado.
  var _verMasCorto = false;

  /// El alto del mapa, para que el encuadre no quede debajo de la hoja.
  var _altoMapa = 0.0;

  /// Cómo se entendió el pedido hecho con palabras, mientras siga a la vista.
  String? _pedidoConPalabras;

  @override
  void initState() {
    super.initState();
    // La sección se arma recién la primera vez que se abre: si se abrió por
    // un pedido con palabras, ese pedido ya está esperando.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(pedidoRecorridoProvider) case final pedido?) {
        _cargarPedido(pedido);
      }
    });
  }

  /// Carga el origen, el destino y el perfil de un pedido hecho con palabras
  /// (F15). Lo que falta se elige con los campos de siempre.
  Future<void> _cargarPedido(RecorridoInterpretado pedido) async {
    ref.read(pedidoRecorridoProvider.notifier).limpiar();
    PuntoElegido? elegido(LugarConsultado? lugar) => switch (lugar?.punto) {
      final punto? => PuntoElegido(punto, lugar!.etiqueta),
      null => null,
    };
    setState(() {
      _origen = elegido(pedido.origen);
      _destino = elegido(pedido.destino);
      if (pedido.perfilId case final id?) _perfilElegido = id;
      _pedidoConPalabras = pedido.descripcion;
      _avisoUbicacion = null;
    });
    // «Acá» sin coordenadas: se lee la ubicación del teléfono.
    for (final esOrigen in [true, false]) {
      final lugar = esOrigen ? pedido.origen : pedido.destino;
      if (lugar == null || !lugar.ubicacionActual || lugar.punto != null) {
        continue;
      }
      final aqui = await _ubicacionActual();
      if (aqui == null || !mounted) return;
      setState(() => esOrigen ? _origen = aqui : _destino = aqui);
    }
  }

  @override
  void dispose() {
    _controlador.dispose();
    _hoja.dispose();
    super.dispose();
  }

  List<ZonaPiloto> get _zonas => ref.read(zonasPilotoProvider).value ?? [];

  void _alEstarListo() {
    _mapaListo = true;
    _encuadrarZona();
  }

  void _encuadrarZona() {
    final puntos = [for (final zona in _zonas) ...zona.contorno];
    if (_mapaListo && puntos.isNotEmpty) _encuadrar(puntos);
  }

  void _encuadrar(List<LatLng> puntos, {bool conHoja = false}) {
    if (!_mapaListo || puntos.isEmpty) return;
    _controlador.fitCamera(
      CameraFit.coordinates(
        coordinates: puntos,
        padding: EdgeInsets.fromLTRB(
          Espacio.xxl,
          Espacio.xxl,
          Espacio.xxl,
          Espacio.xxl + (conHoja ? _altoMapa * _hojaInicial : 0),
        ),
        maxZoom: 18,
      ),
    );
  }

  /// Lleva el mapa hasta el problema y pliega la hoja para que se vea.
  void _irAlProblema(ProblemaCamino problema) {
    final punto = problema.punto;
    if (punto == null || !_mapaListo) return;
    _controlador.move(punto, 18);
    if (_hoja.isAttached) {
      _hoja.animateTo(
        _hojaMinima + 0.06,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    }
  }

  void _elegirCamino(bool masCorto, Recorrido recorrido) {
    setState(() => _verMasCorto = masCorto);
    final camino = masCorto ? recorrido.masCorto : recorrido.recomendado;
    if (camino != null) _encuadrar(camino.traza, conHoja: true);
  }

  /// Donde arranca el mapa para marcar un punto: el ya elegido o la zona.
  LatLng _inicioParaMarcar(PuntoElegido? actual) {
    if (actual != null) return actual.punto;
    final puntos = [for (final zona in _zonas) ...zona.contorno];
    if (puntos.isEmpty) return centroInicial;
    return LatLngBounds.fromPoints(puntos).center;
  }

  Future<void> _elegir({required bool esOrigen}) async {
    final forma = await showModalBottomSheet<_Forma>(
      context: context,
      showDragHandle: true,
      builder: (contexto) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: Espacio.lg),
              child: Text(
                esOrigen ? '¿Desde dónde salís?' : '¿A dónde vas?',
                style: Theme.of(contexto).textTheme.titleMedium,
              ),
            ),
            const SizedBox(height: Espacio.sm),
            if (esOrigen)
              ListTile(
                leading: const Icon(Icons.my_location),
                title: const Text('Mi ubicación actual'),
                onTap: () => Navigator.of(contexto).pop(_Forma.ubicacion),
              ),
            ListTile(
              leading: const Icon(Icons.pin_drop_outlined),
              title: const Text('Marcar en el mapa'),
              onTap: () => Navigator.of(contexto).pop(_Forma.mapa),
            ),
            ListTile(
              leading: const Icon(Icons.search),
              title: const Text('Buscar una dirección'),
              onTap: () => Navigator.of(contexto).pop(_Forma.direccion),
            ),
          ],
        ),
      ),
    );
    if (forma == null || !mounted) return;

    final elegido = switch (forma) {
      _Forma.ubicacion => await _ubicacionActual(),
      _Forma.mapa => await _marcarEnMapa(esOrigen: esOrigen),
      _Forma.direccion => await _buscarDireccion(esOrigen: esOrigen),
    };
    if (elegido == null || !mounted) return;
    setState(() => esOrigen ? _origen = elegido : _destino = elegido);
  }

  Future<PuntoElegido?> _ubicacionActual() async {
    setState(() {
      _buscandoUbicacion = true;
      _avisoUbicacion = null;
    });
    final posicion = await ref.read(ubicacionProvider).actual();
    if (!mounted) return null;
    setState(() {
      _buscandoUbicacion = false;
      if (posicion == null) {
        _avisoUbicacion =
            'No pudimos leer tu ubicación. Revisá que esté activada y que '
            'SnapIt tenga permiso, o marcá el punto en el mapa.';
      }
    });
    return posicion == null ? null : PuntoElegido(posicion, 'Tu ubicación');
  }

  Future<PuntoElegido?> _marcarEnMapa({required bool esOrigen}) async {
    final lugar = esOrigen ? 'desde dónde salís' : 'a dónde vas';
    final punto = await context.push<LatLng>(
      Rutas.elegirPunto,
      extra: PedidoPunto(
        _inicioParaMarcar(esOrigen ? _origen : _destino),
        TextosElegirPunto(
          titulo: esOrigen ? 'Punto de partida' : 'Destino',
          mapa: 'Mapa. Arrastralo para marcar $lugar.',
          indicacion:
              'Mové el mapa hasta que el pin quede $lugar. Los recorridos se '
              'calculan dentro de la zona marcada.',
        ),
        zonas: [for (final zona in _zonas) zona.contorno],
      ),
    );
    return punto == null
        ? null
        : PuntoElegido(punto, 'Punto marcado en el mapa');
  }

  Future<PuntoElegido?> _buscarDireccion({required bool esOrigen}) async {
    final lugar = await buscarLugar(
      context,
      titulo: esOrigen ? 'Buscar el punto de partida' : 'Buscar el destino',
    );
    return lugar == null ? null : PuntoElegido(lugar.punto, lugar.nombre);
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(zonasPilotoProvider, (_, _) => _encuadrarZona());
    ref.listen(pedidoRecorridoProvider, (_, pedido) {
      if (pedido != null) _cargarPedido(pedido);
    });

    final zonas = ref.watch(zonasPilotoProvider);
    final perfiles = ref.watch(perfilesProvider);
    final delUsuario = ref.watch(
      sesionProvider.select((sesion) => sesion.value?.perfilMovilidadId),
    );
    final lista = perfiles.value ?? const <PerfilMovilidad>[];
    // El del usuario vale solo si sigue activo.
    final perfilId =
        _perfilElegido ??
        (lista.any((perfil) => perfil.id == delUsuario) ? delUsuario : null);
    final perfil = [
      for (final cada in lista)
        if (cada.id == perfilId) cada.nombre,
    ].firstOrNull;

    final (origen, destino) = (_origen, _destino);
    final consulta = origen == null || destino == null || perfilId == null
        ? null
        : (origen: origen.punto, destino: destino.punto, perfilId: perfilId);
    final recorrido = consulta == null
        ? null
        : ref.watch(recorridoProvider(consulta));
    final resultado = recorrido?.value;
    // Un recorrido nuevo arranca mostrando el recomendado.
    if (resultado != null && !identical(resultado, _mostrado)) {
      _mostrado = resultado;
      _verMasCorto = false;
    }

    final verMasCorto = _verMasCorto && resultado?.masCorto != null;
    final elegido = verMasCorto ? resultado!.masCorto : resultado?.recomendado;
    final otro = verMasCorto ? resultado!.recomendado : resultado?.masCorto;

    // Cada recorrido nuevo se encuadra una vez, con los dos caminos; después
    // la persona mueve el mapa como quiera.
    if (resultado != null && !identical(resultado, _encuadrado) && _mapaListo) {
      _encuadrado = resultado;
      final puntos = [
        ...resultado.recomendado.traza,
        ...?resultado.masCorto?.traza,
        origen!.punto,
        destino!.punto,
      ];
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _encuadrar(puntos, conHoja: true);
      });
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_pedidoConPalabras case final texto?)
          _PedidoConPalabras(
            texto: texto,
            alCerrar: () => setState(() => _pedidoConPalabras = null),
          ),
        _Panel(
          origen: _origen,
          destino: _destino,
          buscandoUbicacion: _buscandoUbicacion,
          avisoUbicacion: _avisoUbicacion,
          alElegirOrigen: () => _elegir(esOrigen: true),
          alElegirDestino: () => _elegir(esOrigen: false),
          perfiles: perfiles,
          perfilId: perfilId,
          alElegirPerfil: (id) => setState(() => _perfilElegido = id),
          alReintentarPerfiles: () => ref.invalidate(perfilesProvider),
          resultado: _Estado(
            recorrido: recorrido,
            falta: _queFalta(perfilId),
            alReintentar: consulta == null
                ? null
                : () => ref.invalidate(recorridoProvider(consulta)),
          ),
        ),
        if (zonas.hasError)
          Padding(
            padding: const EdgeInsets.all(Espacio.md),
            child: MensajeError(
              'No se pudo cargar la zona piloto: '
              '${ErrorApi.desde(zonas.error!).mensaje}',
            ),
          ),
        Expanded(
          child: LayoutBuilder(
            builder: (contexto, limites) {
              _altoMapa = limites.maxHeight;
              return Stack(
                children: [
                  Semantics(
                    label:
                        'Mapa del recorrido. La zona piloto, donde se pueden '
                        'pedir recorridos, tiene borde gris.',
                    child: FlutterMap(
                      mapController: _controlador,
                      options: MapOptions(
                        initialCenter: centroInicial,
                        initialZoom: 14,
                        minZoom: 12,
                        maxZoom: 19,
                        interactionOptions: const InteractionOptions(
                          flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
                        ),
                        onMapReady: _alEstarListo,
                      ),
                      children: [
                        const CapaOsm(),
                        if (zonas.value case final zonas?)
                          CapaZonas([for (final zona in zonas) zona.contorno]),
                        if (elegido != null)
                          _CapaCaminos(
                            elegido: elegido,
                            otro: otro,
                            origen: origen!.punto,
                            destino: destino!.punto,
                            evitados: verMasCorto
                                ? const []
                                : resultado?.masCorto?.evitados ?? const [],
                          ),
                        if (elegido != null)
                          _MarcasDelRecorrido(
                            elegido: elegido,
                            otro: otro,
                            extremos: [origen!.punto, destino!.punto],
                            evitados: verMasCorto
                                ? const []
                                : resultado?.masCorto?.evitados ?? const [],
                            alElegirOtro: () =>
                                _elegirCamino(!verMasCorto, resultado!),
                          ),
                        MarkerLayer(
                          markers: [
                            if (origen != null)
                              _marca(
                                origen.punto,
                                const _MarcaOrigen(),
                                'Origen',
                              ),
                            if (destino != null)
                              _marca(
                                destino.punto,
                                const _MarcaDestino(),
                                'Destino',
                              ),
                          ],
                        ),
                        const AtribucionOsm(),
                      ],
                    ),
                  ),
                  if (recorrido?.isLoading ?? false)
                    const Positioned(
                      top: 0,
                      left: 0,
                      right: 0,
                      child: LinearProgressIndicator(),
                    ),
                  if (resultado != null && perfil != null)
                    DraggableScrollableSheet(
                      key: ObjectKey(resultado),
                      controller: _hoja,
                      initialChildSize: _hojaInicial,
                      minChildSize: _hojaMinima,
                      maxChildSize: _hojaMaxima,
                      snap: true,
                      snapSizes: const [_hojaInicial],
                      builder: (contexto, desplazamiento) => HojaRecorrido(
                        recorrido: resultado,
                        perfil: perfil,
                        verMasCorto: verMasCorto,
                        alElegirCamino: (masCorto) =>
                            _elegirCamino(masCorto, resultado),
                        alTocarProblema: _irAlProblema,
                        alVerIncidente: (id) =>
                            context.push(Rutas.incidente(id)),
                        desplazamiento: desplazamiento,
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ],
    );
  }

  String? _queFalta(int? perfilId) {
    if (_origen == null && _destino == null) {
      return 'Elegí desde dónde salís y a dónde vas.';
    }
    if (_origen == null) return 'Elegí desde dónde salís.';
    if (_destino == null) return 'Elegí a dónde vas.';
    if (perfilId == null) {
      return 'Elegí tu perfil de movilidad para calcular el recorrido.';
    }
    return null;
  }

  Marker _marca(LatLng punto, Widget marca, String etiqueta) {
    return Marker(
      point: punto,
      width: altoTactil,
      height: altoTactil,
      child: Semantics(
        label: etiqueta,
        child: Center(child: marca),
      ),
    );
  }
}

/// Dónde arranca el recorrido: un anillo, como en los navegadores. Va sin
/// sombra difusa: en algunos Android la sombra de un ícono se dibuja corrida.
class _MarcaOrigen extends StatelessWidget {
  const _MarcaOrigen();

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    return Container(
      width: 22,
      height: 22,
      decoration: BoxDecoration(
        color: fijos.marcadorBorde,
        shape: BoxShape.circle,
        border: Border.all(color: fijos.marcadorTrazo, width: 6),
      ),
    );
  }
}

/// Dónde termina: una bandera en un círculo, del mismo estilo que los
/// problemas del camino.
class _MarcaDestino extends StatelessWidget {
  const _MarcaDestino();

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    return Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(
        color: fijos.marcadorTrazo,
        shape: BoxShape.circle,
        border: Border.all(color: fijos.marcadorBorde, width: 2),
      ),
      child: Icon(Icons.flag, size: 20, color: fijos.marcadorBorde),
    );
  }
}

/// Los caminos sobre el mapa, como en los navegadores: el que se mira, azul
/// con borde; el otro, gris debajo. Lo que reportaron los vecinos va pintado a
/// lo ancho de la línea (rojo si bloquea, naranja si encarece); los atributos
/// del tramo (sin rampa confirmada, de tierra), con una franja fina en el
/// medio, porque muchas veces son datos que nadie relevó y no tienen que tapar
/// al resto. En el gris también se pintan los problemas que el recomendado
/// evita: se ve por qué da la vuelta. Una línea de puntos une el punto
/// elegido con la esquina donde arranca y termina el recorrido.
class _CapaCaminos extends StatelessWidget {
  const _CapaCaminos({
    required this.elegido,
    required this.otro,
    required this.evitados,
    required this.origen,
    required this.destino,
  });

  final Camino elegido;
  final Camino? otro;
  final List<ProblemaCamino> evitados;
  final LatLng origen;
  final LatLng destino;

  static const _ancho = 7.0;

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    // Los que encarecen primero: donde se pisan, queda arriba lo que bloquea.
    List<ProblemaCamino> enOrden(Iterable<ProblemaCamino> problemas) => [
      ...problemas.where((p) => !p.bloquea),
      ...problemas.where((p) => p.bloquea),
    ];
    Iterable<Polyline> pintar(
      Iterable<ProblemaCamino> problemas,
      double ancho,
    ) => [
      for (final problema in enOrden(problemas))
        for (final traza in problema.trazas)
          Polyline(
            points: traza,
            color: problema.color(context),
            strokeWidth: ancho,
          ),
    ];
    Polyline hastaLaEsquina(LatLng desde, LatLng hasta) => Polyline(
      points: [desde, hasta],
      color: fijos.recorridoAlternativoBorde,
      strokeWidth: 4,
      pattern: const StrokePattern.dotted(spacingFactor: 1.6),
    );

    return PolylineLayer(
      polylines: [
        if (otro case final otro?)
          Polyline(
            points: otro.traza,
            color: fijos.recorridoAlternativo,
            strokeWidth: _ancho - 1,
            borderColor: fijos.recorridoAlternativoBorde,
            borderStrokeWidth: 1.5,
          ),
        ...pintar(evitados, _ancho - 1),
        if (elegido.traza.isNotEmpty) ...[
          hastaLaEsquina(origen, elegido.traza.first),
          hastaLaEsquina(elegido.traza.last, destino),
        ],
        Polyline(
          points: elegido.traza,
          color: fijos.recorrido,
          strokeWidth: _ancho,
          borderColor: fijos.recorridoBorde,
          borderStrokeWidth: 2,
        ),
        // Sin borde propio: el de la línea de abajo los contornea, y la línea
        // se lee de punta a punta como una sola.
        ...pintar(elegido.problemas.where((p) => p.incidente == null), 3),
        ...pintar(elegido.problemas.where((p) => p.incidente != null), _ancho),
      ],
    );
  }
}

/// Lo que va sobre las líneas, de abajo hacia arriba: el ícono de cada
/// atributo, la etiqueta y el ícono de cada incidente (tocarlos abre el
/// incidente) y el tiempo de cada camino (tocar el del otro lo elige, como en
/// los navegadores). Las posiciones se deciden en pantalla, con la cámara del
/// mapa, para que nada tape a nada: se recalculan al acercar o alejar.
class _MarcasDelRecorrido extends StatelessWidget {
  const _MarcasDelRecorrido({
    required this.elegido,
    required this.otro,
    required this.extremos,
    required this.evitados,
    required this.alElegirOtro,
  });

  final Camino elegido;
  final Camino? otro;
  final List<LatLng> extremos;
  final List<ProblemaCamino> evitados;
  final VoidCallback alElegirOtro;

  /// El tamaño aproximado del tiempo sobre el mapa.
  static const _tiempo = Size(84, 32);

  @override
  Widget build(BuildContext context) {
    final camara = MapCamera.of(context);
    Offset enPantalla(LatLng punto) => camara.getOffsetFromOrigin(punto);
    final incidentes = [
      for (final problema in [...elegido.problemas, ...evitados])
        if (problema.incidente != null) problema,
    ];

    // Lo que ya ocupa lugar: los extremos y los íconos de los problemas.
    final ocupado = <Rect>[
      for (final punto in [
        ...extremos,
        for (final problema in [...elegido.problemas, ...evitados])
          ?problema.punto,
      ])
        Rect.fromCenter(center: enPantalla(punto), width: 36, height: 36),
    ];
    // Una etiqueta por incidente, a la derecha de su ícono; si ahí tapa algo,
    // a la izquierda. Si de los dos lados se pisa con otra etiqueta (dos
    // incidentes en la misma esquina), va una sola.
    final etiquetas = <Rect>[];
    final conEtiqueta = <(ProblemaCamino, bool)>[];
    for (final problema in incidentes) {
      final centro = enPantalla(problema.incidente!.punto);
      final ancho = min(148.0, 28 + problema.etiquetaCorta.length * 8.0);
      final derecha = Rect.fromLTWH(centro.dx + 20, centro.dy - 14, ancho, 28);
      final izquierda = derecha.translate(-ancho - 40, 0);
      bool libre(Rect caja) =>
          ![...etiquetas, ...ocupado].any((otra) => otra.overlaps(caja));
      if (libre(derecha)) {
        etiquetas.add(derecha);
        conEtiqueta.add((problema, true));
      } else if (libre(izquierda)) {
        etiquetas.add(izquierda);
        conEtiqueta.add((problema, false));
      } else if (!etiquetas.any((otra) => otra.overlaps(derecha))) {
        etiquetas.add(derecha);
        conEtiqueta.add((problema, true));
      }
    }
    ocupado.addAll(etiquetas);

    // El tiempo de cada camino, sobre el pedazo que no comparte con el otro y
    // donde no tape nada; si ahí no hay lugar, en cualquier parte del camino.
    // Si no hay lugar libre, donde tape menos.
    LatLng? lugarLibre(List<LatLng> propio, List<LatLng> todo) {
      if (todo.isEmpty) return null;
      const fracciones = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9];
      LatLng? mejor;
      var menorPisado = double.infinity;
      for (final punto in [
        for (final f in fracciones) puntoA(propio, f),
        for (final f in fracciones) puntoA(todo, f),
      ]) {
        final caja = Rect.fromCenter(
          center: enPantalla(punto),
          width: _tiempo.width,
          height: _tiempo.height,
        );
        var pisado = 0.0;
        for (final otra in ocupado) {
          final cruce = caja.intersect(otra);
          if (cruce.width > 0 && cruce.height > 0) {
            pisado += cruce.width * cruce.height;
          }
        }
        if (pisado < menorPisado) (menorPisado, mejor) = (pisado, punto);
        if (pisado == 0) break;
      }
      ocupado.add(
        Rect.fromCenter(
          center: enPantalla(mejor!),
          width: _tiempo.width,
          height: _tiempo.height,
        ),
      );
      return mejor;
    }

    final lugarOtro = otro == null
        ? null
        : lugarLibre(tramoPropio(otro!.traza, elegido.traza), otro!.traza);
    final lugarElegido = lugarLibre(
      otro == null ? elegido.traza : tramoPropio(elegido.traza, otro!.traza),
      elegido.traza,
    );

    Widget abrir(ProblemaCamino problema, Widget hijo) => GestureDetector(
      onTap: () => context.push(Rutas.incidente(problema.incidente!.id)),
      child: hijo,
    );
    return MarkerLayer(
      markers: [
        for (final problema in elegido.problemas)
          if (problema.incidente == null && problema.punto != null)
            Marker(
              point: problema.punto!,
              width: 26,
              height: 26,
              child: Semantics(
                label: '${problema.efectoTexto}: ${problema.titulo}',
                child: InsigniaProblema(problema, tamanio: 26),
              ),
            ),
        for (final (problema, aLaDerecha) in conEtiqueta)
          Marker(
            point: problema.incidente!.punto,
            width: 168,
            height: altoTactil,
            // La caja queda al costado del punto: la etiqueta arranca después
            // del ícono.
            alignment: aLaDerecha
                ? Alignment.centerRight
                : Alignment.centerLeft,
            child: Semantics(
              button: true,
              label:
                  '${problema.evitado ? 'Evitado' : problema.efectoTexto}: '
                  '${problema.incidente!.categoria}. Tocá para ver el incidente',
              excludeSemantics: true,
              child: abrir(
                problema,
                Align(
                  alignment: aLaDerecha
                      ? Alignment.centerLeft
                      : Alignment.centerRight,
                  child: Padding(
                    padding: aLaDerecha
                        ? const EdgeInsets.only(left: 20)
                        : const EdgeInsets.only(right: 20),
                    child: _EtiquetaEnMapa(problema),
                  ),
                ),
              ),
            ),
          ),
        for (final problema in incidentes)
          Marker(
            point: problema.incidente!.punto,
            width: altoTactil,
            height: altoTactil,
            child: ExcludeSemantics(
              child: abrir(problema, Center(child: InsigniaProblema(problema))),
            ),
          ),
        if (lugarOtro != null)
          Marker(
            point: lugarOtro,
            width: 140,
            height: altoTactil,
            child: _TiempoEnMapa(otro!, elegido: false, alTocar: alElegirOtro),
          ),
        if (lugarElegido != null)
          Marker(
            point: lugarElegido,
            width: 140,
            height: altoTactil,
            child: _TiempoEnMapa(elegido, elegido: true),
          ),
      ],
    );
  }
}

/// El nombre corto de un incidente al lado de su ícono: «Vereda rota».
class _EtiquetaEnMapa extends StatelessWidget {
  const _EtiquetaEnMapa(this.problema);

  final ProblemaCamino problema;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final fijos = tema.extension<ColoresFijos>()!;
    return Container(
      constraints: const BoxConstraints(maxWidth: 148),
      padding: const EdgeInsets.fromLTRB(Espacio.md, 3, Espacio.sm, 3),
      decoration: BoxDecoration(
        color: fijos.marcadorBorde,
        borderRadius: BorderRadius.circular(radioBorde),
        border: Border.all(color: problema.color(context), width: 1.5),
      ),
      child: Text(
        problema.etiquetaCorta,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: tema.textTheme.labelMedium?.copyWith(color: fijos.marcadorTrazo),
      ),
    );
  }
}

/// El tiempo de cada camino sobre su línea, como en los navegadores. El del
/// que se mira va en azul; el del otro, en blanco, y tocarlo lo elige.
class _TiempoEnMapa extends StatelessWidget {
  const _TiempoEnMapa(this.camino, {required this.elegido, this.alTocar});

  final Camino camino;
  final bool elegido;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final fijos = tema.extension<ColoresFijos>()!;
    final gravedad = tema.extension<ColoresGravedad>()!;
    final texto = elegido ? fijos.marcadorBorde : fijos.marcadorTrazo;
    final caja = Container(
      padding: const EdgeInsets.symmetric(horizontal: Espacio.sm, vertical: 4),
      decoration: BoxDecoration(
        color: elegido ? fijos.recorridoBorde : fijos.marcadorBorde,
        borderRadius: BorderRadius.circular(radioBorde),
        border: Border.all(
          color: elegido
              ? fijos.marcadorBorde
              : fijos.recorridoAlternativoBorde,
          width: 1.5,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (!camino.transitable) ...[
            Icon(
              Icons.block,
              size: 16,
              color: elegido ? texto : gravedad.grave,
            ),
            const SizedBox(width: Espacio.xs),
          ],
          Flexible(
            child: Text(
              camino.tiempo,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: tema.textTheme.labelMedium?.copyWith(color: texto),
            ),
          ),
        ],
      ),
    );
    final bloqueo = camino.transitable ? '' : ', con bloqueos';
    return Semantics(
      button: alTocar != null,
      label: elegido
          ? 'Camino elegido: ${camino.tiempo}, ${camino.distancia}$bloqueo'
          : 'Ver el otro camino: ${camino.tiempo}, ${camino.distancia}'
                '$bloqueo',
      excludeSemantics: true,
      onTap: alTocar,
      child: GestureDetector(
        onTap: alTocar,
        // El del que se mira no se toca: deja arrastrar el mapa por encima.
        behavior: alTocar == null
            ? HitTestBehavior.deferToChild
            : HitTestBehavior.opaque,
        child: Center(child: caja),
      ),
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({
    required this.origen,
    required this.destino,
    required this.buscandoUbicacion,
    required this.avisoUbicacion,
    required this.alElegirOrigen,
    required this.alElegirDestino,
    required this.perfiles,
    required this.perfilId,
    required this.alElegirPerfil,
    required this.alReintentarPerfiles,
    required this.resultado,
  });

  final PuntoElegido? origen;
  final PuntoElegido? destino;
  final bool buscandoUbicacion;
  final String? avisoUbicacion;
  final VoidCallback alElegirOrigen;
  final VoidCallback alElegirDestino;
  final AsyncValue<List<PerfilMovilidad>> perfiles;
  final int? perfilId;
  final ValueChanged<int> alElegirPerfil;
  final VoidCallback alReintentarPerfiles;
  final Widget resultado;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surface,
        border: Border(bottom: BorderSide(color: tema.colorScheme.outline)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Espacio.lg,
          Espacio.md,
          Espacio.lg,
          Espacio.sm,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _CampoPunto(
              etiqueta: 'Desde',
              icono: Icons.trip_origin,
              punto: origen,
              vacio: buscandoUbicacion
                  ? 'Buscando tu ubicación…'
                  : 'Elegí desde dónde salís',
              alTocar: buscandoUbicacion ? null : alElegirOrigen,
            ),
            if (avisoUbicacion case final aviso?) ...[
              const SizedBox(height: Espacio.sm),
              MensajeError(aviso),
            ],
            const SizedBox(height: Espacio.sm),
            _CampoPunto(
              etiqueta: 'Hasta',
              icono: Icons.place_outlined,
              punto: destino,
              vacio: 'Elegí a dónde vas',
              alTocar: alElegirDestino,
            ),
            const SizedBox(height: Espacio.sm),
            switch (perfiles) {
              AsyncValue(:final value?) => _ElegirPerfil(
                perfiles: value,
                perfilId: perfilId,
                alElegir: alElegirPerfil,
              ),
              AsyncValue(:final error?) => Row(
                children: [
                  Expanded(
                    child: MensajeError(
                      'No se pudieron cargar los perfiles: '
                      '${ErrorApi.desde(error).mensaje}',
                    ),
                  ),
                  const SizedBox(width: Espacio.sm),
                  OutlinedButton(
                    onPressed: alReintentarPerfiles,
                    child: const Text('Reintentar'),
                  ),
                ],
              ),
              _ => const LinearProgressIndicator(),
            },
            resultado,
          ],
        ),
      ),
    );
  }
}

/// Los perfiles como chips de un toque: cambiar de perfil y ver cómo cambia
/// el camino es lo que muestra que el recorrido depende de quién camina.
class _ElegirPerfil extends StatelessWidget {
  const _ElegirPerfil({
    required this.perfiles,
    required this.perfilId,
    required this.alElegir,
  });

  final List<PerfilMovilidad> perfiles;
  final int? perfilId;
  final ValueChanged<int> alElegir;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          perfilId == null ? 'Elegí cómo te movés' : 'Perfil de movilidad',
          style: tema.textTheme.bodySmall?.copyWith(
            color: tema.colorScheme.onSurfaceVariant,
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final perfil in perfiles) ...[
                _ChipPerfil(
                  perfil: perfil,
                  elegido: perfil.id == perfilId,
                  alElegir: () => alElegir(perfil.id),
                ),
                const SizedBox(width: Espacio.sm),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _ChipPerfil extends StatelessWidget {
  const _ChipPerfil({
    required this.perfil,
    required this.elegido,
    required this.alElegir,
  });

  final PerfilMovilidad perfil;
  final bool elegido;
  final VoidCallback alElegir;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    final color = elegido ? esquema.onPrimary : esquema.onSurface;
    return ChoiceChip(
      avatar: Icon(iconoDePerfil(perfil.nombre), color: color, size: 20),
      label: Text(perfil.nombre),
      labelStyle: Theme.of(
        context,
      ).textTheme.labelMedium?.copyWith(color: color),
      selected: elegido,
      showCheckmark: false,
      selectedColor: esquema.primary,
      backgroundColor: esquema.surface,
      side: BorderSide(color: elegido ? esquema.primary : esquema.outline),
      onSelected: (_) => alElegir(),
    );
  }
}

/// Un campo que se toca para elegir el origen o el destino.
class _CampoPunto extends StatelessWidget {
  const _CampoPunto({
    required this.etiqueta,
    required this.icono,
    required this.punto,
    required this.vacio,
    required this.alTocar,
  });

  final String etiqueta;
  final IconData icono;
  final PuntoElegido? punto;
  final String vacio;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final texto = punto?.descripcion ?? vacio;
    // Un solo nodo para TalkBack, con su acción: lee la etiqueta y lo elegido.
    return Semantics(
      button: true,
      enabled: alTocar != null,
      label: '$etiqueta: $texto',
      hint: punto == null ? null : 'Tocá para cambiarlo',
      onTap: alTocar,
      excludeSemantics: true,
      child: OutlinedButton(
        onPressed: alTocar,
        style: OutlinedButton.styleFrom(
          alignment: Alignment.centerLeft,
          padding: const EdgeInsets.symmetric(horizontal: Espacio.md),
        ),
        child: Row(
          children: [
            Icon(icono, size: 20),
            const SizedBox(width: Espacio.sm),
            SizedBox(
              width: 52,
              child: Text(
                etiqueta,
                style: tema.textTheme.bodySmall?.copyWith(
                  color: tema.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
            Expanded(
              child: Text(
                texto,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: tema.textTheme.bodyLarge?.copyWith(
                  color: punto == null
                      ? tema.colorScheme.onSurfaceVariant
                      : tema.colorScheme.onSurface,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Lo que todavía falta elegir, el cálculo en curso o el error. El
/// resultado va en la hoja sobre el mapa.
class _Estado extends StatelessWidget {
  const _Estado({
    required this.recorrido,
    required this.falta,
    required this.alReintentar,
  });

  final AsyncValue<Recorrido>? recorrido;

  /// Qué le falta elegir a la persona, si le falta algo.
  final String? falta;
  final VoidCallback? alReintentar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final Widget? contenido = switch (recorrido) {
      _ when falta != null => Text(
        falta!,
        style: tema.textTheme.bodyMedium?.copyWith(
          color: tema.colorScheme.onSurfaceVariant,
        ),
      ),
      AsyncValue(:final error?, isLoading: false) => _ErrorRecorrido(
        ErrorApi.desde(error),
        alReintentar: alReintentar,
      ),
      AsyncValue(isLoading: true) => const Text('Calculando el recorrido…'),
      _ => null,
    };
    if (contenido == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: Espacio.sm),
      child: Semantics(liveRegion: true, child: contenido),
    );
  }
}

class _ErrorRecorrido extends StatelessWidget {
  const _ErrorRecorrido(this.error, {required this.alReintentar});

  final ErrorApi error;
  final VoidCallback? alReintentar;

  @override
  Widget build(BuildContext context) {
    // Fuera de la zona, sin camino o sin vereda cerca: reintentar daría lo
    // mismo, hay que cambiar un punto o el perfil.
    final sePuedeReintentar = error.status == null || error.status! >= 500;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        MensajeError(error.mensaje),
        if (sePuedeReintentar && alReintentar != null) ...[
          const SizedBox(height: Espacio.sm),
          OutlinedButton(
            onPressed: alReintentar,
            child: const Text('Reintentar'),
          ),
        ],
      ],
    );
  }
}

/// Cómo se entendió el pedido hecho con palabras, arriba del panel: así se
/// ve de dónde salieron el origen, el destino y el perfil. Ocupa dos
/// renglones para no achicar el mapa; si es más largo, se toca para leerlo.
class _PedidoConPalabras extends StatefulWidget {
  const _PedidoConPalabras({required this.texto, required this.alCerrar});

  final String texto;
  final VoidCallback alCerrar;

  @override
  State<_PedidoConPalabras> createState() => _PedidoConPalabrasState();
}

class _PedidoConPalabrasState extends State<_PedidoConPalabras> {
  static const _renglones = 2;
  var _completo = false;

  @override
  void didUpdateWidget(_PedidoConPalabras anterior) {
    super.didUpdateWidget(anterior);
    if (anterior.texto != widget.texto) _completo = false;
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final estilo = tema.textTheme.bodyMedium;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surfaceContainerLow,
        border: Border(bottom: BorderSide(color: tema.colorScheme.outline)),
      ),
      child: Padding(
        padding: const EdgeInsets.only(left: Espacio.lg),
        child: Row(
          children: [
            const Icon(Icons.record_voice_over_outlined),
            const SizedBox(width: Espacio.md),
            Expanded(
              child: LayoutBuilder(
                builder: (context, limites) {
                  final medida = TextPainter(
                    text: TextSpan(text: widget.texto, style: estilo),
                    maxLines: _renglones,
                    textDirection: Directionality.of(context),
                    textScaler: MediaQuery.textScalerOf(context),
                  )..layout(maxWidth: limites.maxWidth);
                  final largo = medida.didExceedMaxLines;
                  medida.dispose();

                  final texto = Text(
                    widget.texto,
                    style: estilo,
                    maxLines: _completo ? null : _renglones,
                    overflow: _completo ? null : TextOverflow.ellipsis,
                  );
                  if (!largo) {
                    return Semantics(liveRegion: true, child: texto);
                  }
                  return Semantics(
                    liveRegion: true,
                    button: true,
                    hint: _completo ? 'Mostrar menos' : 'Mostrar completo',
                    child: InkWell(
                      onTap: () => setState(() => _completo = !_completo),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: Espacio.sm,
                        ),
                        child: texto,
                      ),
                    ),
                  );
                },
              ),
            ),
            IconButton(
              tooltip: 'Ocultar',
              icon: const Icon(Icons.close),
              onPressed: widget.alCerrar,
            ),
          ],
        ),
      ),
    );
  }
}
