import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../compartido/errores/mensaje_error.dart';
import '../../compartido/mapa/capa_osm.dart';
import '../../compartido/red/error_api.dart';
import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/tema/tema_app.dart';
import '../../config/entorno.dart';
import '../feed/social.dart';
import 'agrupar.dart';
import 'barra_consulta.dart';
import 'consulta_interpretada.dart';
import 'estados.dart';
import 'iconos_categoria.dart';
import 'ficha_incidente.dart';
import 'filtros_mapa.dart';
import 'foco_mapa.dart';
import 'historial.dart';
import '../rango/rango.dart';
import 'lista_incidentes.dart';
import 'modelos.dart';
import 'referencias_mapa.dart';
import 'repositorio_mapa.dart';
import 'ubicacion.dart';

/// Centro de Neuquén capital, el mismo que en la web.
const centroInicial = LatLng(-38.9516, -68.0591);
const _zoomInicial = 14.0;
const _zoomUbicacion = 16.0;
const _zoomFoco = 17.0;

/// Desde cuántos reportes un incidente es zona roja: muchos vecinos vieron lo
/// mismo (un incendio, un choque).
const reportesZonaRoja = 3;

/// Desde este zoom (la cuadra) cada reporte se ve en su lugar, con su foto.
const zoomPines = 16.0;

// Para no pedir los reportes de media ciudad: a lo sumo los de estos
// incidentes a la vista.
const _maximoConPines = 8;

/// El rojo de la zona roja. El mapa es claro en los dos temas: no sigue al
/// tema, como los marcadores.
const colorZonaRoja = Color(0xFFDC2626);

/// Mapa público de incidentes (F03), con filtros y ficha. Se ve con o sin
/// sesión: lo usan la pantalla del visitante y la principal.
class MapaIncidentes extends ConsumerStatefulWidget {
  const MapaIncidentes({super.key});

  @override
  ConsumerState<MapaIncidentes> createState() => _MapaIncidentesState();
}

class _MapaIncidentesState extends ConsumerState<MapaIncidentes>
    with TickerProviderStateMixin {
  final _controlador = MapController();

  /// El lugar que nombró la última consulta («cerca del hospital»).
  ({LatLng punto, String nombre})? _lugarConsultado;
  AnimationController? _vuelo;
  var _filtros = const FiltrosMapa();
  Rectangulo? _vista;
  Timer? _espera;
  var _movidoPorLaPersona = false;

  /// Lo último que llegó del servidor. Null hasta la primera respuesta.
  List<PuntoMapa>? _puntos;
  Agrupador _agrupar = crearAgrupador(const []);

  @override
  void dispose() {
    _vuelo?.dispose();
    _espera?.cancel();
    _controlador.dispose();
    super.dispose();
  }

  void _alEstarListo() {
    // El mapa de la principal se arma recién al abrirlo: si otra pantalla
    // pidió mostrar un punto justo antes, ese pedido ya está esperando.
    if (ref.read(focoMapaProvider) case final punto?) {
      _movidoPorLaPersona = true;
      _controlador.move(punto, _zoomFoco);
      ref.read(focoMapaProvider.notifier).limpiar();
    }
    _actualizarVista();
    _centrarEnUbicacion();
  }

  void _alMover(MapCamera _, bool porGesto) {
    if (porGesto) _movidoPorLaPersona = true;
    // Se piden los puntos cuando el mapa se queda quieto, no en cada cuadro
    // del movimiento.
    _espera?.cancel();
    _espera = Timer(const Duration(milliseconds: 300), _actualizarVista);
  }

  void _actualizarVista() {
    final limites = _controlador.camera.visibleBounds;
    final vista = Rectangulo.paraConsulta(
      oeste: limites.west,
      sur: limites.south,
      este: limites.east,
      norte: limites.north,
    );
    if (mounted && vista != _vista) setState(() => _vista = vista);
  }

  /// Encuadra el círculo del rango, si la persona todavía no movió el mapa.
  void _encuadrarRango(RangoActivo rango) {
    if (_movidoPorLaPersona) return;
    _movidoPorLaPersona = true;
    final (suroeste, noreste) = limitesDelRango(rango);
    _controlador.fitCamera(
      CameraFit.bounds(
        bounds: LatLngBounds(suroeste, noreste),
        padding: const EdgeInsets.all(Espacio.lg),
      ),
    );
  }

  Future<void> _centrarEnUbicacion() async {
    // Con rango, el mapa encuadra el rango en vez de acercarse a la cuadra.
    if (ref.read(rangoProvider).value case final rango?) {
      _encuadrarRango(rango);
      return;
    }
    final posicion = await ref.read(ubicacionProvider).actual();
    // Si mientras tanto la persona ya movió el mapa, no se lo cambiamos.
    if (!mounted || posicion == null || _movidoPorLaPersona) return;
    _controlador.move(posicion, _zoomUbicacion);
  }

  /// Centra el mapa en el lugar que nombró la consulta. «Acá» sin
  /// coordenadas se lee del teléfono.
  Future<void> _centrarEn(LugarConsultado lugar) async {
    final punto = lugar.punto ?? await ref.read(ubicacionProvider).actual();
    if (!mounted) return;
    if (punto == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'No pudimos leer tu ubicación: el mapa queda donde está.',
          ),
        ),
      );
      return;
    }
    _movidoPorLaPersona = true;
    setState(
      () => _lugarConsultado = lugar.ubicacionActual
          ? null
          : (punto: punto, nombre: lugar.nombre),
    );
    _volarA(punto, _zoomFoco);
  }

  /// Lleva la cámara al punto con un movimiento corto, para que se entienda
  /// a dónde fue. Sin animaciones (accesibilidad), salta directo.
  void _volarA(LatLng destino, double zoom) {
    _vuelo?.dispose();
    _vuelo = null;
    if (MediaQuery.disableAnimationsOf(context)) {
      _controlador.move(destino, zoom);
      return;
    }
    final camara = _controlador.camera;
    final lat = Tween(begin: camara.center.latitude, end: destino.latitude);
    final lon = Tween(begin: camara.center.longitude, end: destino.longitude);
    final acercar = Tween(begin: camara.zoom, end: zoom);
    final vuelo = _vuelo = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    );
    final curva = CurvedAnimation(parent: vuelo, curve: Curves.easeInOutCubic);
    vuelo.addListener(
      () => _controlador.move(
        LatLng(lat.evaluate(curva), lon.evaluate(curva)),
        acercar.evaluate(curva),
      ),
    );
    vuelo.forward();
  }

  Future<void> _abrirFiltros() async {
    final filtros = await elegirFiltros(context, _filtros);
    if (filtros != null && mounted) _aplicar(filtros);
  }

  /// Los filtros nuevos conservan el día elegido, salvo que traigan un rango
  /// de fechas: son dos formas de mirar el tiempo y no se mezclan.
  void _aplicar(FiltrosMapa filtros) {
    final conFechas = filtros.desde != null || filtros.hasta != null;
    setState(
      () => _filtros = filtros.copyWith(dia: conFechas ? null : _filtros.dia),
    );
  }

  /// Volver a un día anterior (o a «Ahora», con null) deja afuera el rango de
  /// fechas.
  void _elegirDia(String? dia) => setState(
    () => _filtros = _filtros.copyWith(dia: dia, desde: null, hasta: null),
  );

  @override
  Widget build(BuildContext context) {
    // Otra pantalla pide mostrar un punto (un reporte recién enviado): se
    // muestra aunque la persona haya movido el mapa.
    ref.listen(focoMapaProvider, (_, punto) {
      if (punto == null) return;
      _movidoPorLaPersona = true;
      _controlador.move(punto, _zoomFoco);
      ref.read(focoMapaProvider.notifier).limpiar();
    });

    // El rango del vecino: la primera vez que se conoce, el mapa lo encuadra.
    ref.listen(rangoProvider, (_, rango) {
      if (rango.value case final r?) _encuadrarRango(r);
    });
    final rango = ref.watch(rangoProvider).value;

    final vista = _vista;
    final consulta = vista == null
        ? null
        : (filtros: _filtros.copyWith(cerca: rango?.parametro), vista: vista);
    final incidentes = consulta == null
        ? null
        : ref.watch(incidentesProvider(consulta));

    // Mientras llegan los puntos de la vista nueva se siguen dibujando los
    // anteriores: así el mapa no parpadea al moverlo.
    if (incidentes?.value case final puntos? when !identical(puntos, _puntos)) {
      _puntos = puntos;
      _agrupar = crearAgrupador(puntos);
    }

    final cargando = incidentes == null || incidentes.isLoading;
    final error = cargando ? null : incidentes.error;
    final vacio = !cargando && error == null && _puntos!.isEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Barra(
          texto: switch (_puntos?.length) {
            null => error == null ? 'Cargando…' : '',
            1 => '1 incidente en esta zona',
            final n => '$n incidentes en esta zona',
          },
          filtrosActivos: _filtros.cantidadActivos,
          alAbrirFiltros: _abrirFiltros,
        ),
        BarraConsulta(
          filtrosActuales: _filtros,
          alAplicar: _aplicar,
          alCentrar: _centrarEn,
        ),
        _SelectorDia(elegido: _filtros.dia, alElegir: _elegirDia),
        if (error != null)
          _AvisoError(
            mensaje: ErrorApi.desde(error).mensaje,
            alReintentar: () => ref.invalidate(incidentesProvider(consulta!)),
          ),
        Expanded(
          child: Stack(
            children: [
              FlutterMap(
                mapController: _controlador,
                options: MapOptions(
                  initialCenter: centroInicial,
                  initialZoom: _zoomInicial,
                  minZoom: 3,
                  maxZoom: zoomMaximo.toDouble(),
                  // Sin rotar, el rectángulo visible es el que se pide.
                  interactionOptions: const InteractionOptions(
                    flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
                  ),
                  onMapReady: _alEstarListo,
                  onPositionChanged: _alMover,
                ),
                children: [
                  const CapaOsm(),
                  if (rango != null) _CirculoRango(rango),
                  _ZonasRojas(_puntos ?? const []),
                  _PinesDeReportes(_puntos ?? const []),
                  _Marcadores(
                    agrupar: _agrupar,
                    alTocarGrupo: (grupo) => _controlador.move(
                      grupo.posicion,
                      grupo.zoomParaAbrir.toDouble(),
                    ),
                  ),
                  if (_lugarConsultado case final lugar?)
                    MarkerLayer(
                      markers: [
                        Marker(
                          point: lugar.punto,
                          width: altoTactil,
                          height: altoTactil,
                          // La punta del pin toca el lugar.
                          alignment: Alignment.topCenter,
                          child: Semantics(
                            label: 'Lugar consultado: ${lugar.nombre}',
                            child: const PinMapa(Icons.place),
                          ),
                        ),
                      ],
                    ),
                  const AtribucionOsm(),
                ],
              ),
              if (cargando)
                const Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: LinearProgressIndicator(),
                ),
              if (vacio)
                Positioned(
                  top: Espacio.md,
                  left: Espacio.md,
                  right: Espacio.md,
                  child: _AvisoVacio(
                    conFiltros: _filtros.cantidadActivos > 0,
                    alLimpiar: () =>
                        setState(() => _filtros = const FiltrosMapa()),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Barra extends StatelessWidget {
  const _Barra({
    required this.texto,
    required this.filtrosActivos,
    required this.alAbrirFiltros,
  });

  final String texto;
  final int filtrosActivos;
  final VoidCallback alAbrirFiltros;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surface,
        border: Border(bottom: BorderSide(color: tema.colorScheme.outline)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: Espacio.lg,
          vertical: Espacio.xs,
        ),
        child: Row(
          children: [
            Expanded(
              child: Semantics(
                liveRegion: true,
                child: Text(
                  texto,
                  maxLines: 2,
                  style: tema.textTheme.bodySmall?.copyWith(
                    color: tema.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ),
            // Ícono para que la barra entre en un celular angosto aun con la
            // letra agrandada; TalkBack lo lee como «Referencias».
            IconButton(
              tooltip: 'Referencias',
              icon: const Icon(Icons.info_outline),
              onPressed: () => mostrarReferencias(context),
            ),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: Espacio.md),
              ),
              onPressed: alAbrirFiltros,
              icon: const Icon(Icons.filter_list),
              label: Text(
                filtrosActivos == 0 ? 'Filtros' : 'Filtros ($filtrosActivos)',
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Dibuja lo que corresponde a la vista actual. Se vuelve a armar con cada
/// cambio de la cámara: acercar o alejar reagrupa en el momento.
class _Marcadores extends StatelessWidget {
  const _Marcadores({required this.agrupar, required this.alTocarGrupo});

  final Agrupador agrupar;
  final ValueChanged<Grupo> alTocarGrupo;

  @override
  Widget build(BuildContext context) {
    final camara = MapCamera.of(context);
    final limites = camara.visibleBounds;
    // El mismo rectángulo que se le pide al servidor: se dibuja todo lo que se
    // cuenta, también lo que cae justo en el borde.
    final elementos = agrupar(
      Rectangulo.paraConsulta(
        oeste: limites.west,
        sur: limites.south,
        este: limites.east,
        norte: limites.north,
      ),
      camara.zoom,
    );

    return MarkerLayer(
      markers: [
        for (final elemento in elementos)
          switch (elemento) {
            PuntoSuelto(:final punto) => Marker(
              point: elemento.posicion,
              width: altoTactil,
              height: altoTactil,
              child: _Tocable(
                etiqueta: '${punto.categoriaNombre}, ${punto.estado.etiqueta}',
                alTocar: () => mostrarFicha(context, punto.id),
                // Adentro, el ícono de la categoría: qué pasó, de un vistazo.
                child: _MarcaPunto(punto),
              ),
            ),
            Grupo(:final cantidad) => Marker(
              point: elemento.posicion,
              width: 56,
              height: 56,
              child: _Tocable(
                etiqueta: '$cantidad incidentes juntos. Tocá para acercar.',
                alTocar: () => alTocarGrupo(elemento),
                child: MarcaGrupo(cantidad),
              ),
            ),
            Superpuestos(:final puntos) => Marker(
              point: elemento.posicion,
              width: 56,
              height: 56,
              child: _Tocable(
                etiqueta:
                    '${puntos.length} incidentes en el mismo lugar. Tocá '
                    'para ver la lista.',
                alTocar: () => mostrarListaIncidentes(context, puntos),
                child: MarcaGrupo(puntos.length),
              ),
            ),
          },
      ],
    );
  }
}

/// El punto de un incidente. Con muchos reportes lleva un anillo rojo (zona
/// roja); lo de un día anterior que ya pasó se ve más tenue.
class _MarcaPunto extends StatelessWidget {
  const _MarcaPunto(this.punto);

  final PuntoMapa punto;

  @override
  Widget build(BuildContext context) {
    Widget marca = MarcaEstado(
      punto.estado,
      icono: iconoDeCategoria(punto.categoriaNombre),
    );
    if (punto.cantidadReportes >= reportesZonaRoja) {
      marca = DecoratedBox(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          boxShadow: [
            BoxShadow(
              color: colorZonaRoja.withValues(alpha: 0.6),
              spreadRadius: 4,
            ),
          ],
        ),
        child: marca,
      );
    }
    return punto.vigente ? marca : Opacity(opacity: 0.6, child: marca);
  }
}

/// El rango del vecino: un círculo con el borde oscuro y un punto amarillo
/// donde está.
class _CirculoRango extends StatelessWidget {
  const _CirculoRango(this.rango);

  final RangoActivo rango;

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    return CircleLayer(
      circles: [
        CircleMarker(
          point: rango.centro,
          radius: rango.radioMetros.toDouble(),
          useRadiusInMeter: true,
          color: Colors.transparent,
          borderColor: fijos.marcadorTrazo,
          borderStrokeWidth: 2,
        ),
        CircleMarker(
          point: rango.centro,
          radius: 7,
          color: const Color(0xFFFFDE59),
          borderColor: fijos.marcadorBorde,
          borderStrokeWidth: 3,
        ),
      ],
    );
  }
}

/// La zona roja: un círculo alrededor de lo que reportaron muchos. Crece con
/// los reportes.
class _ZonasRojas extends StatelessWidget {
  const _ZonasRojas(this.puntos);

  final List<PuntoMapa> puntos;

  @override
  Widget build(BuildContext context) {
    return CircleLayer(
      circles: [
        for (final punto in puntos)
          if (punto.cantidadReportes >= reportesZonaRoja)
            CircleMarker(
              point: LatLng(punto.lat, punto.lon),
              radius: math
                  .min(80 + 25 * punto.cantidadReportes, 300)
                  .toDouble(),
              useRadiusInMeter: true,
              color: colorZonaRoja.withValues(alpha: 0.18),
              borderColor: colorZonaRoja,
              borderStrokeWidth: 1,
            ),
      ],
    );
  }
}

/// Al acercarse (la cuadra), los reportes de cada incidente a la vista, cada
/// uno en su lugar con su foto: el mismo incendio visto desde varios lados.
/// Tocar uno abre esa publicación.
class _PinesDeReportes extends ConsumerWidget {
  const _PinesDeReportes(this.puntos);

  final List<PuntoMapa> puntos;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final camara = MapCamera.of(context);
    if (camara.zoom < zoomPines) return const SizedBox.shrink();
    final limites = camara.visibleBounds;
    final conPines = puntos
        .where(
          (p) =>
              p.cantidadReportes > 1 && limites.contains(LatLng(p.lat, p.lon)),
        )
        .take(_maximoConPines);

    return MarkerLayer(
      markers: [
        for (final punto in conPines)
          for (final reporte
              in ref.watch(reportesDeIncidenteProvider(punto.id)).value ??
                  const <ReportePublico>[])
            if (reporte case ReportePublico(
              ubicacion: (:final lat, :final lon),
              fotoIds: [final fotoId, ...],
            ))
              Marker(
                point: LatLng(lat, lon),
                width: altoTactil,
                height: altoTactil,
                child: _Tocable(
                  etiqueta:
                      'Foto de un vecino: ${punto.categoriaNombre}. Tocá para '
                      'ver la publicación.',
                  alTocar: () => context.push(Rutas.reporte(reporte.id)),
                  child: _PinFoto(fotoId),
                ),
              ),
      ],
    );
  }
}

/// La foto del vecino en un círculo con borde blanco.
class _PinFoto extends StatelessWidget {
  const _PinFoto(this.fotoId);

  final int fotoId;

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    return Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: fijos.marcadorTrazo,
        border: Border.all(color: fijos.marcadorBorde, width: 3),
        boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 6)],
      ),
      child: ClipOval(
        child: Image.network(
          '${Entorno.apiUrl}/fotos/$fotoId',
          fit: BoxFit.cover,
          excludeFromSemantics: true,
          errorBuilder: (_, _, _) => const SizedBox.shrink(),
        ),
      ),
    );
  }
}

/// «Cuándo»: el mapa de ahora o el de uno de los 7 días anteriores, con lo
/// que se reportó ese día aunque ya haya pasado.
class _SelectorDia extends StatelessWidget {
  const _SelectorDia({required this.elegido, required this.alElegir});

  final String? elegido;
  final ValueChanged<String?> alElegir;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    Widget chip(String etiqueta, String? dia) => Padding(
      padding: const EdgeInsets.only(right: Espacio.sm),
      child: ChoiceChip(
        label: Text(etiqueta),
        selected: elegido == dia,
        onSelected: (_) => alElegir(dia),
      ),
    );
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surface,
        border: Border(bottom: BorderSide(color: tema.colorScheme.outline)),
      ),
      child: Semantics(
        container: true,
        label: 'Cuándo',
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(
            horizontal: Espacio.lg,
            vertical: Espacio.xs,
          ),
          child: Row(
            children: [
              chip('Ahora', null),
              for (final dia in diasAnteriores()) chip(dia.etiqueta, dia.texto),
            ],
          ),
        ),
      ),
    );
  }
}

/// El área táctil (48 dp o más) es más grande que el círculo que se ve.
class _Tocable extends StatelessWidget {
  const _Tocable({
    required this.etiqueta,
    required this.alTocar,
    required this.child,
  });

  final String etiqueta;
  final VoidCallback alTocar;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    // Nodo propio y con su acción, para que TalkBack lo lea solo y lo pueda
    // activar.
    return Semantics(
      container: true,
      button: true,
      label: etiqueta,
      onTap: alTocar,
      excludeSemantics: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: alTocar,
        child: Center(child: child),
      ),
    );
  }
}

class _AvisoError extends StatelessWidget {
  const _AvisoError({required this.mensaje, required this.alReintentar});

  final String mensaje;
  final VoidCallback alReintentar;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        Espacio.lg,
        Espacio.md,
        Espacio.lg,
        Espacio.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          MensajeError(mensaje),
          const SizedBox(height: Espacio.sm),
          OutlinedButton(
            onPressed: alReintentar,
            child: const Text('Reintentar'),
          ),
        ],
      ),
    );
  }
}

class _AvisoVacio extends StatelessWidget {
  const _AvisoVacio({required this.conFiltros, required this.alLimpiar});

  final bool conFiltros;
  final VoidCallback alLimpiar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surface,
        border: Border.all(color: tema.colorScheme.outline),
        borderRadius: BorderRadius.circular(radioBorde),
      ),
      child: Padding(
        padding: const EdgeInsets.all(Espacio.md),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              conFiltros
                  ? 'No hay incidentes en esta zona con estos filtros. Mové '
                        'el mapa o cambiá los filtros.'
                  : 'No hay incidentes en esta zona. Mové el mapa para ver '
                        'otra.',
            ),
            if (conFiltros)
              TextButton(
                onPressed: alLimpiar,
                child: const Text('Limpiar filtros'),
              ),
          ],
        ),
      ),
    );
  }
}
