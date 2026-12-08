import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../../compartido/errores/aviso_error.dart';
import '../../compartido/red/error_api.dart';
import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/sesion/sesion.dart';
import '../../compartido/sesion/usuario.dart';
import '../../compartido/tema/tema_app.dart';
import '../principal/seccion.dart';
import '../recorrido/confirmar_recorrido.dart';
import '../recorrido/pedido_recorrido.dart';
import 'consulta_interpretada.dart';
import 'filtros_interpretados.dart';
import 'filtros_mapa.dart';
import 'modelos.dart';
import 'ubicacion.dart';

/// Lo que se le puede pedir, para quien no sabe por dónde empezar. Los
/// lugares son de la zona piloto, donde también se calculan recorridos, y
/// ninguno depende de qué problemas haya cargados.
const ejemplosConsulta = [
  (texto: '¿Cómo llego al hospital en silla de ruedas?', recorrido: true),
  (texto: '¿Qué problemas hay cerca de la escuela 132?', recorrido: false),
  (
    texto: 'De la escuela 132 a la parada más cercana, con bastón',
    recorrido: true,
  ),
];

/// La consulta en lenguaje natural (F15): se escribe o se dicta lo que se
/// quiere ver en el mapa o a dónde se quiere ir.
class BarraConsulta extends ConsumerStatefulWidget {
  const BarraConsulta({
    super.key,
    required this.filtrosActuales,
    required this.alAplicar,
    this.alCentrar,
  });

  final FiltrosMapa filtrosActuales;
  final ValueChanged<FiltrosMapa> alAplicar;

  /// Cuando la consulta nombra un lugar («cerca del hospital»).
  final ValueChanged<LugarConsultado>? alCentrar;

  @override
  ConsumerState<BarraConsulta> createState() => _BarraConsultaState();
}

class _BarraConsultaState extends ConsumerState<BarraConsulta> {
  final _controlador = TextEditingController();
  final _foco = FocusNode();
  final _voz = SpeechToText();
  var _vozLista = false;

  /// El castellano que tenga el teléfono para dictar; null si no tiene
  /// ninguno (se usa el idioma del sistema).
  String? _idiomaVoz;
  var _escuchando = false;
  var _interpretando = false;
  String? _errorVoz;

  @override
  void initState() {
    super.initState();
    // Los ejemplos aparecen mientras el campo tiene el foco y está vacío.
    _foco.addListener(_alCambiar);
    _controlador.addListener(_alCambiar);
  }

  void _alCambiar() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    unawaited(_voz.stop());
    _foco.dispose();
    _controlador.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final conSesion = ref.watch(sesionProvider).value != null;

    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surfaceContainerLow,
        border: Border(bottom: BorderSide(color: tema.colorScheme.outline)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: Espacio.lg,
          vertical: Espacio.sm,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _campo(tema, conSesion),
            if (_interpretando) ...[
              const SizedBox(height: Espacio.sm),
              const LinearProgressIndicator(),
              const SizedBox(height: Espacio.xs),
              // Con la IA tarda unos segundos: la línea sola no alcanza para
              // saber que algo está pasando.
              Semantics(
                liveRegion: true,
                child: Text(
                  'Entendiendo tu pedido…',
                  style: tema.textTheme.bodyMedium?.copyWith(
                    color: tema.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
            if (conSesion &&
                !_interpretando &&
                _foco.hasFocus &&
                _controlador.text.isEmpty)
              // Tocar un ejemplo cuenta como tocar el campo: no le saca el
              // foco antes de que llegue el toque.
              TextFieldTapRegion(
                child: _Ejemplos(alElegir: (ejemplo) => _consultar(ejemplo)),
              ),
          ],
        ),
      ),
    );
  }

  Widget _campo(ThemeData tema, bool conSesion) {
    return TextField(
      controller: _controlador,
      focusNode: _foco,
      enabled: !_interpretando,
      readOnly: !conSesion || _interpretando,
      maxLength: 500,
      textInputAction: TextInputAction.search,
      onSubmitted: conSesion && !_interpretando ? (_) => _consultar() : null,
      onTap: !conSesion && !_interpretando
          ? () => context.go(Rutas.ingreso)
          : null,
      decoration: InputDecoration(
        labelText: conSesion
            ? 'Preguntá o pedí un recorrido'
            : 'Ingresá para consultar en lenguaje natural',
        hintText: conSesion ? 'Ej.: ¿cómo llego al hospital?' : null,
        errorText: _errorVoz,
        counterText: '',
        prefixIcon: const Icon(Icons.search),
        suffixIcon: conSesion
            ? Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: _escuchando
                        ? 'Detener dictado'
                        : 'Dictar consulta',
                    icon: Icon(_escuchando ? Icons.stop : Icons.mic),
                    onPressed: _interpretando ? null : _dictar,
                  ),
                  IconButton(
                    tooltip: 'Buscar',
                    icon: const Icon(Icons.arrow_forward),
                    onPressed: _interpretando ? null : _consultar,
                  ),
                ],
              )
            : null,
      ),
    );
  }

  Future<void> _consultar([String? ejemplo]) async {
    if (ejemplo != null) _controlador.text = ejemplo;
    // Buscar mientras se dicta corta el dictado y busca lo que ya se escuchó.
    if (_escuchando) {
      await _voz.stop();
      if (!mounted) return;
      setState(() => _escuchando = false);
    }
    final texto = _controlador.text.trim();
    if (texto.isEmpty || _interpretando) return;

    // Sobre el campo y no sobre la pantalla: si no, al cerrar la hoja de
    // confirmación la pantalla le devuelve el foco y vuelve el teclado.
    _foco.unfocus();
    setState(() => _interpretando = true);

    ConsultaInterpretada consulta;
    try {
      final ubicacion = await ref
          .read(ubicacionProvider)
          .actual()
          .timeout(const Duration(seconds: 4), onTimeout: () => null);
      consulta = await ref
          .read(repositorioConsultasProvider)
          .interpretar(texto, ubicacion: ubicacion);
    } on ErrorApi catch (e) {
      if (!mounted) return;
      setState(() => _interpretando = false);
      mostrarError(context, e);
      if (e.status == 401) return;

      final filtros = await elegirFiltros(context, widget.filtrosActuales);
      if (filtros != null && mounted) widget.alAplicar(filtros);
      return;
    }
    if (!mounted) return;
    setState(() => _interpretando = false);

    switch (consulta) {
      case MapaInterpretado():
        await _mostrarEnElMapa(consulta);
      case RecorridoInterpretado():
        await _pedirRecorrido(consulta);
    }
  }

  Future<void> _mostrarEnElMapa(MapaInterpretado consulta) async {
    final confirmada = await elegirFiltrosInterpretados(context, consulta);
    if (confirmada == null || !mounted) return;
    _controlador.clear();
    widget.alAplicar(confirmada.filtros);
    if (confirmada.centro case final centro?) widget.alCentrar?.call(centro);
  }

  /// El recorrido se calcula en su sección: se le pasa lo entendido y se abre.
  Future<void> _pedirRecorrido(RecorridoInterpretado consulta) async {
    final esVecino = ref.read(sesionProvider).value?.rol == Rol.vecino;
    final ver = await confirmarRecorrido(
      context,
      consulta,
      puedeCalcular: esVecino,
    );
    if (!ver || !mounted) return;
    _controlador.clear();
    ref.read(pedidoRecorridoProvider.notifier).pedir(consulta);
    ref.read(seccionProvider.notifier).abrir(Seccion.recorrido);
  }

  /// El castellano del teléfono para dictar: el de Argentina si está, si no
  /// cualquier otro. Android y iOS escriben el código con «_» o con «-».
  Future<String?> _castellano() async {
    final idiomas = await _voz.locales();
    String normalizar(String id) => id.replaceAll('-', '_').toLowerCase();
    for (final idioma in idiomas) {
      if (normalizar(idioma.localeId) == 'es_ar') return idioma.localeId;
    }
    for (final idioma in idiomas) {
      if (normalizar(idioma.localeId).startsWith('es')) return idioma.localeId;
    }
    return null;
  }

  Future<void> _dictar() async {
    if (_escuchando) {
      await _voz.stop();
      if (mounted) setState(() => _escuchando = false);
      return;
    }

    setState(() => _errorVoz = null);

    if (!_vozLista) {
      _vozLista = await _voz.initialize(
        onError: (error) {
          if (!mounted) return;
          setState(() {
            _escuchando = false;
            _errorVoz = error.errorMsg.contains('permission')
                ? 'El micrófono está denegado. Habilitá el permiso o escribí '
                      'la consulta.'
                : 'No se pudo usar el micrófono. Escribí la consulta.';
          });
        },
        onStatus: (estado) {
          if (!mounted) return;
          if (estado == SpeechToText.doneStatus ||
              estado == SpeechToText.notListeningStatus) {
            setState(() => _escuchando = false);
          }
        },
      );
    }

    if (_vozLista) _idiomaVoz ??= await _castellano();

    if (!_vozLista) {
      if (mounted) {
        setState(() {
          _errorVoz = 'No se pudo usar el micrófono. Escribí la consulta.';
        });
      }
      return;
    }

    if (!mounted) return;
    setState(() => _escuchando = true);
    try {
      await _voz.listen(
        onResult: (result) {
          if (!mounted) return;
          setState(() => _controlador.text = result.recognizedWords);
        },
        listenOptions: SpeechListenOptions(
          localeId: _idiomaVoz,
          listenMode: ListenMode.dictation,
          partialResults: true,
          cancelOnError: true,
          listenFor: const Duration(seconds: 20),
          pauseFor: const Duration(seconds: 3),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _escuchando = false;
        _errorVoz = 'No se pudo iniciar el dictado. Escribí la consulta.';
      });
    }
  }
}

/// Pedidos de ejemplo: tocar uno lo consulta.
class _Ejemplos extends StatelessWidget {
  const _Ejemplos({required this.alElegir});

  final ValueChanged<String> alElegir;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: Espacio.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Probá con',
            style: tema.textTheme.bodySmall?.copyWith(
              color: tema.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: Espacio.xs),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final ejemplo in ejemplosConsulta)
                  Padding(
                    padding: const EdgeInsets.only(right: Espacio.sm),
                    child: ActionChip(
                      avatar: Icon(
                        ejemplo.recorrido
                            ? Icons.directions_walk
                            : Icons.search,
                      ),
                      label: Text(ejemplo.texto),
                      onPressed: () => alElegir(ejemplo.texto),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
