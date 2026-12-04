import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../compartido/errores/aviso_error.dart';
import '../../compartido/errores/mensaje_error.dart';
import '../../compartido/formato/fechas.dart';
import '../../compartido/red/error_api.dart';
import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/sesion/sesion.dart';
import '../../compartido/sesion/usuario.dart';
import '../../compartido/tema/tema_app.dart';
import 'estado_feed.dart';
import 'modelos.dart';
import 'social.dart';

/// El círculo con el número del vecino, que hace de foto de perfil. El de
/// SnapIt es su logo, cuadrado para que entre entero en el círculo.
class AvatarAutor extends StatelessWidget {
  const AvatarAutor(this.autor, {super.key, this.radio = 16});

  final Autor autor;
  final double radio;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    if (autor.sistema) {
      return ExcludeSemantics(
        child: CircleAvatar(
          radius: radio,
          backgroundImage: const AssetImage('assets/avatar-snapit.png'),
        ),
      );
    }
    return ExcludeSemantics(
      child: CircleAvatar(
        radius: radio,
        backgroundColor: esquema.primary,
        foregroundColor: esquema.onPrimary,
        child: Text('${autor.numero}', style: TextStyle(fontSize: radio * 0.9)),
      ),
    );
  }
}

/// Sin sesión, dar me gusta o comentar lleva al ingreso; al ingresar se
/// vuelve a esta pantalla (`volver`, en rutas_app.dart).
void irAlIngreso(BuildContext context) {
  final aca = GoRouterState.of(context).uri.toString();
  // Con go (no push): así la redirección ve `volver` en la dirección.
  context.go(
    Uri(path: Rutas.ingreso, queryParameters: {'volver': aca}).toString(),
  );
}

/// Quién puede hacer qué: el vecino da me gusta y comenta. El operador y el
/// administrador solo miran: moderan desde la web.
({bool conSesion, bool vecino}) _permisos(WidgetRef ref) {
  final usuario = ref.watch(sesionProvider).value;
  return (conSesion: usuario != null, vecino: usuario?.rol == Rol.vecino);
}

/// Después de dar me gusta o comentar: la publicación, la lista del problema
/// y el feed muestran los contadores nuevos.
void _refrescar(
  WidgetRef ref,
  int reporteId, {
  bool? yaMeGusta,
  int? cantidadMeGusta,
  int? cantidadComentarios,
}) {
  ref.invalidate(reporteProvider(reporteId));
  ref.invalidate(comentariosDeReporteProvider(reporteId));
  ref.invalidate(reportesDeIncidenteProvider);
  ref
      .read(feedProvider.notifier)
      .actualizar(
        reporteId,
        yaMeGusta: yaMeGusta,
        cantidadMeGusta: cantidadMeGusta,
        cantidadComentarios: cantidadComentarios,
      );
}

/// El corazón con el contador. El vecino lo toca para dar o quitar su me
/// gusta; sin sesión lleva al ingreso; el operador y el administrador solo
/// ven el número. Si el servidor lo rechaza, el contador queda como estaba y
/// se avisa por qué.
class BotonMeGusta extends ConsumerStatefulWidget {
  const BotonMeGusta(this.reporte, {super.key, this.cerrado = false});

  final ReportePublico reporte;

  /// Lo que ya pasó: solo muestra cuántos me gusta tiene.
  final bool cerrado;

  @override
  ConsumerState<BotonMeGusta> createState() => _BotonMeGustaState();
}

class _BotonMeGustaState extends ConsumerState<BotonMeGusta>
    with SingleTickerProviderStateMixin {
  var _enviando = false;

  /// Optimista: lo que se ve mientras el servidor responde. Null es lo que
  /// dice el reporte.
  bool? _local;

  /// El latido del corazón y el estallido, al dar el me gusta. Se crean en
  /// initState: creados a demanda, el operador (que nunca los usa) los
  /// crearía recién al desmontar el botón.
  late final AnimationController _latido;
  late final Animation<double> _escala;

  @override
  void initState() {
    super.initState();
    _latido = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 550),
    );
    // Se achica un instante, crece de más y se acomoda.
    _escala = TweenSequence<double>([
      TweenSequenceItem(tween: Tween(begin: 1, end: 0.75), weight: 15),
      TweenSequenceItem(tween: Tween(begin: 0.75, end: 1.45), weight: 30),
      TweenSequenceItem(tween: Tween(begin: 1.45, end: 0.92), weight: 25),
      TweenSequenceItem(tween: Tween(begin: 0.92, end: 1), weight: 30),
    ]).animate(CurvedAnimation(parent: _latido, curve: Curves.easeOut));
  }

  @override
  void dispose() {
    _latido.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final permisos = _permisos(ref);
    final base = widget.reporte.yaMeGusta;
    final dado = _local ?? base;
    final cantidad =
        widget.reporte.cantidadMeGusta +
        (_local == null || _local == base ? 0 : (_local! ? 1 : -1));
    final texto = cantidad == 1 ? '1 me gusta' : '$cantidad me gusta';
    // El número sube desde abajo cuando cambia.
    final contador = AnimatedSwitcher(
      duration: const Duration(milliseconds: 250),
      transitionBuilder: (hijo, animacion) => SlideTransition(
        position: Tween(
          begin: const Offset(0, 0.4),
          end: Offset.zero,
        ).animate(animacion),
        child: FadeTransition(opacity: animacion, child: hijo),
      ),
      child: Text(
        '$cantidad',
        key: ValueKey(cantidad),
        style: tema.textTheme.labelLarge,
      ),
    );

    if ((permisos.conSesion && !permisos.vecino) || widget.cerrado) {
      return Semantics(
        container: true,
        label: texto,
        child: ExcludeSemantics(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.favorite_border,
                size: 22,
                color: tema.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(width: Espacio.xs),
              contador,
            ],
          ),
        ),
      );
    }
    final VoidCallback? alTocar = _enviando
        ? null
        : () => permisos.conSesion ? _cambiar() : irAlIngreso(context);
    final rojo = tema.colorScheme.error;
    // El botón queda fuera del árbol de TalkBack para que lea una sola cosa:
    // la acción de tocar va acá, si no TalkBack no lo puede activar.
    return Semantics(
      container: true,
      button: true,
      enabled: alTocar != null,
      toggled: dado,
      label: dado ? 'Quitar me gusta, $texto' : 'Me gusta, $texto',
      onTap: alTocar,
      child: ExcludeSemantics(
        child: TextButton.icon(
          // Mientras espera al servidor no se deshabilita: se vería gris.
          onPressed: alTocar ?? () {},
          icon: SizedBox.square(
            dimension: 26,
            child: AnimatedBuilder(
              animation: _latido,
              builder: (context, corazon) => CustomPaint(
                painter: _Estallido(
                  _latido.isAnimating ? _latido.value : 0,
                  rojo,
                  const Color(0xFFFFDE59),
                ),
                child: ScaleTransition(scale: _escala, child: corazon),
              ),
              child: Icon(
                dado ? Icons.favorite : Icons.favorite_border,
                color: dado ? rojo : tema.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          label: contador,
        ),
      ),
    );
  }

  Future<void> _cambiar() async {
    final reporte = widget.reporte;
    final dar = !(_local ?? reporte.yaMeGusta);
    // Cambia al tocarlo, sin esperar al servidor; si falla, vuelve.
    setState(() {
      _local = dar;
      _enviando = true;
    });
    if (dar && !MediaQuery.disableAnimationsOf(context)) {
      _latido.forward(from: 0);
    }
    try {
      final cantidad = await ref
          .read(repositorioSocialProvider)
          .meGusta(reporte.id, dar: dar);
      if (!mounted) return;
      _refrescar(ref, reporte.id, yaMeGusta: dar, cantidadMeGusta: cantidad);
    } catch (error) {
      if (mounted) mostrarError(context, error);
    } finally {
      if (mounted) {
        setState(() {
          _local = null;
          _enviando = false;
        });
      }
    }
  }
}

/// El estallido del me gusta: un anillo que se abre y seis chispas (rojas y
/// amarillas) que salen del corazón y se apagan. [progreso] va de 0 a 1; en 0
/// no dibuja nada.
class _Estallido extends CustomPainter {
  const _Estallido(this.progreso, this.rojo, this.amarillo);

  final double progreso;
  final Color rojo;
  final Color amarillo;

  @override
  void paint(Canvas canvas, Size size) {
    if (progreso <= 0 || progreso >= 1) return;
    final centro = size.center(Offset.zero);
    final radio = size.width / 2;
    final apagado = 1 - progreso;
    canvas.drawCircle(
      centro,
      radio * (0.3 + 1.6 * progreso),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2 * apagado
        ..color = rojo.withValues(alpha: 0.9 * apagado),
    );
    for (var i = 0; i < 6; i++) {
      final angulo = i * math.pi / 3 - math.pi / 2;
      final distancia = radio * (0.6 + 1.2 * progreso);
      canvas.drawCircle(
        centro + Offset(math.cos(angulo), math.sin(angulo)) * distancia,
        2.2 * apagado + 0.6,
        Paint()
          ..color = (i.isEven ? rojo : amarillo).withValues(alpha: apagado),
      );
    }
  }

  @override
  bool shouldRepaint(_Estallido anterior) => anterior.progreso != progreso;
}

/// De qué son los comentarios: la publicación de un vecino (su foto) o el
/// problema en general (el incidente). Cambia de dónde se leen, a dónde va uno
/// nuevo y qué se refresca después; editar y eliminar son iguales.
sealed class _Hilo {
  const _Hilo(this.id);

  final int id;

  FutureProvider<List<Comentario>> get comentarios;

  Future<void> comentar(RepositorioSocial repositorio, String texto);

  /// Después de comentar, editar o eliminar. [cambio] es cuántos comentarios
  /// hay de más (o de menos), para los contadores.
  void refrescar(WidgetRef ref, {int cambio = 0});
}

final class _DeReporte extends _Hilo {
  const _DeReporte(super.id);

  @override
  FutureProvider<List<Comentario>> get comentarios =>
      comentariosDeReporteProvider(id);

  @override
  Future<void> comentar(RepositorioSocial repositorio, String texto) =>
      repositorio.comentarReporte(id, texto);

  @override
  void refrescar(WidgetRef ref, {int cambio = 0}) {
    final reporte = ref.read(reporteProvider(id)).value;
    _refrescar(
      ref,
      id,
      cantidadComentarios: cambio == 0 || reporte == null
          ? null
          : reporte.cantidadComentarios + cambio,
    );
  }
}

final class _DeIncidente extends _Hilo {
  const _DeIncidente(super.id);

  @override
  FutureProvider<List<Comentario>> get comentarios =>
      comentariosDeIncidenteProvider(id);

  @override
  Future<void> comentar(RepositorioSocial repositorio, String texto) =>
      repositorio.comentarIncidente(id, texto);

  // Los del problema no suman en ningún contador: alcanza con la lista.
  @override
  void refrescar(WidgetRef ref, {int cambio = 0}) =>
      ref.invalidate(comentarios);
}

/// Los comentarios, del más viejo al más nuevo (el de SnapIt queda primero),
/// con la caja para comentar. Cada vecino edita o elimina los suyos; el
/// operador y el administrador solo los leen (moderan desde la web).
class SeccionComentarios extends ConsumerWidget {
  /// Los de la foto de un vecino, en su publicación.
  SeccionComentarios.deReporte(int reporteId, {super.key, this.cerrado = false})
    : _hilo = _DeReporte(reporteId);

  /// Los del problema en general, en su ficha.
  SeccionComentarios.deIncidente(
    int incidenteId, {
    super.key,
    this.cerrado = false,
  }) : _hilo = _DeIncidente(incidenteId);

  final _Hilo _hilo;

  /// Lo que ya pasó: los comentarios se leen, pero no se agregan.
  final bool cerrado;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context);
    final comentarios = ref.watch(_hilo.comentarios);
    final permisos = _permisos(ref);
    final secundario = tema.textTheme.bodySmall?.copyWith(
      color: tema.colorScheme.onSurfaceVariant,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          header: true,
          child: Text(switch (comentarios) {
            AsyncData(:final value) => 'Comentarios (${value.length})',
            _ => 'Comentarios',
          }, style: tema.textTheme.titleMedium),
        ),
        const SizedBox(height: Espacio.md),
        switch (comentarios) {
          AsyncData(:final value) when value.isEmpty => Text(
            'Todavía no hay comentarios.',
            style: secundario,
          ),
          AsyncData(:final value) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [for (final c in value) _FilaComentario(c, hilo: _hilo)],
          ),
          AsyncError(:final error) when !comentarios.isLoading => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              MensajeError(ErrorApi.desde(error).mensaje),
              const SizedBox(height: Espacio.sm),
              OutlinedButton(
                onPressed: () => ref.invalidate(_hilo.comentarios),
                child: const Text('Reintentar'),
              ),
            ],
          ),
          _ => const Padding(
            padding: EdgeInsets.all(Espacio.lg),
            child: Center(
              child: CircularProgressIndicator(
                semanticsLabel: 'Cargando los comentarios',
              ),
            ),
          ),
        },
        const SizedBox(height: Espacio.md),
        if (cerrado)
          Text('Ya pasó: no se puede comentar.', style: secundario)
        else if (permisos.vecino)
          _CajaComentario(_hilo)
        else if (!permisos.conSesion)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => irAlIngreso(context),
              child: const Text('Ingresá para comentar'),
            ),
          ),
      ],
    );
  }
}

/// El campo de un comentario, con el contador de caracteres. Pasado el máximo
/// se pone en rojo y no se puede enviar (no corta lo escrito).
class _CampoComentario extends StatelessWidget {
  const _CampoComentario({
    required this.controlador,
    required this.etiqueta,
    this.alCambiar,
    this.autofocus = false,
  });

  final TextEditingController controlador;
  final String etiqueta;
  final ValueChanged<String>? alCambiar;
  final bool autofocus;

  @override
  Widget build(BuildContext context) => TextField(
    controller: controlador,
    autofocus: autofocus,
    onChanged: alCambiar,
    minLines: 1,
    maxLines: 5,
    maxLength: maximoComentario,
    maxLengthEnforcement: MaxLengthEnforcement.none,
    textCapitalization: TextCapitalization.sentences,
    decoration: InputDecoration(labelText: etiqueta),
  );
}

bool _sePuedeEnviar(String texto) {
  final limpio = texto.trim();
  return limpio.isNotEmpty && limpio.length <= maximoComentario;
}

class _CajaComentario extends ConsumerStatefulWidget {
  const _CajaComentario(this.hilo);

  final _Hilo hilo;

  @override
  ConsumerState<_CajaComentario> createState() => _CajaComentarioState();
}

class _CajaComentarioState extends ConsumerState<_CajaComentario> {
  final _texto = TextEditingController();
  var _enviando = false;

  @override
  void dispose() {
    _texto.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final listo = _sePuedeEnviar(_texto.text) && !_enviando;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _CampoComentario(
          controlador: _texto,
          etiqueta: 'Escribí un comentario',
          alCambiar: (_) => setState(() {}),
        ),
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton(
            onPressed: listo ? _enviar : null,
            child: Text(_enviando ? 'Publicando…' : 'Comentar'),
          ),
        ),
      ],
    );
  }

  Future<void> _enviar() async {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _enviando = true);
    try {
      await widget.hilo.comentar(
        ref.read(repositorioSocialProvider),
        _texto.text.trim(),
      );
      if (!mounted) return;
      _texto.clear();
      widget.hilo.refrescar(ref, cambio: 1);
    } catch (error) {
      if (mounted) mostrarError(context, error);
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }
}

class _FilaComentario extends ConsumerWidget {
  const _FilaComentario(this.comentario, {required this.hilo});

  final Comentario comentario;
  final _Hilo hilo;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context);
    final secundario = tema.textTheme.labelSmall?.copyWith(
      color: tema.colorScheme.onSurfaceVariant,
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: Espacio.md),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          AvatarAutor(comentario.autor),
          const SizedBox(width: Espacio.md),
          // TalkBack lee el comentario entero de una vez: quién, cuándo y
          // qué dijo. El menú queda aparte.
          Expanded(
            child: MergeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: Espacio.sm,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      _NombreAutor(comentario.autor),
                      Text(
                        comentario.editado
                            ? '${haceCuanto(comentario.creadoEn)} · editado'
                            : haceCuanto(comentario.creadoEn),
                        style: secundario,
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(comentario.texto),
                ],
              ),
            ),
          ),
          if (comentario.esMio)
            PopupMenuButton<_Accion>(
              tooltip: 'Opciones de tu comentario',
              onSelected: (accion) => switch (accion) {
                _Accion.editar => _editar(context, ref),
                _Accion.eliminar => _eliminar(context, ref),
              },
              itemBuilder: (_) => const [
                PopupMenuItem(value: _Accion.editar, child: Text('Editar')),
                PopupMenuItem(value: _Accion.eliminar, child: Text('Eliminar')),
              ],
            ),
        ],
      ),
    );
  }

  Future<void> _editar(BuildContext context, WidgetRef ref) async {
    final texto = await showDialog<String>(
      context: context,
      builder: (_) => _DialogoEditar(comentario.texto),
    );
    if (texto == null || !context.mounted) return;
    try {
      await ref
          .read(repositorioSocialProvider)
          .editarComentario(comentario.id, texto);
      if (!context.mounted) return;
      hilo.refrescar(ref);
    } catch (error) {
      if (context.mounted) mostrarError(context, error);
    }
  }

  Future<void> _eliminar(BuildContext context, WidgetRef ref) async {
    final confirmado = await showDialog<bool>(
      context: context,
      builder: (contexto) => AlertDialog(
        title: const Text('¿Eliminar tu comentario?'),
        content: const Text('No se puede deshacer.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(contexto, false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(contexto, true),
            child: const Text('Eliminar'),
          ),
        ],
      ),
    );
    if (confirmado != true || !context.mounted) return;
    try {
      await ref
          .read(repositorioSocialProvider)
          .eliminarComentario(comentario.id);
      if (!context.mounted) return;
      hilo.refrescar(ref, cambio: -1);
    } catch (error) {
      if (context.mounted) mostrarError(context, error);
    }
  }
}

enum _Accion { editar, eliminar }

/// Editar un comentario propio: devuelve el texto nuevo, o null si se cancela.
class _DialogoEditar extends StatefulWidget {
  const _DialogoEditar(this.inicial);

  final String inicial;

  @override
  State<_DialogoEditar> createState() => _DialogoEditarState();
}

class _DialogoEditarState extends State<_DialogoEditar> {
  late final _texto = TextEditingController(text: widget.inicial);

  @override
  void dispose() {
    _texto.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Editar el comentario'),
    content: _CampoComentario(
      controlador: _texto,
      etiqueta: 'Comentario',
      autofocus: true,
      alCambiar: (_) => setState(() {}),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancelar'),
      ),
      FilledButton(
        onPressed: _sePuedeEnviar(_texto.text)
            ? () => Navigator.pop(context, _texto.text.trim())
            : null,
        child: const Text('Guardar'),
      ),
    ],
  );
}

/// El nombre de quien comentó. SnapIt lleva una marca de cuenta oficial, para
/// que no se confunda con un vecino.
class _NombreAutor extends StatelessWidget {
  const _NombreAutor(this.autor);

  final Autor autor;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final nombre = Text(autor.nombre, style: tema.textTheme.labelMedium);
    if (!autor.sistema) return nombre;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        nombre,
        const SizedBox(width: Espacio.xs),
        Icon(
          Icons.verified,
          size: 16,
          color: tema.colorScheme.primary,
          semanticLabel: 'cuenta oficial',
        ),
      ],
    );
  }
}

/// Los comentarios en el feed, como en Instagram: en una franja con el fondo
/// de la pantalla (un nivel más de la tarjeta), «Ver los N comentarios» si
/// hay más, los dos más recientes con su avatar, el nombre en negrita, el
/// texto y hace cuánto, y una caja para comentar sin salir del feed.
class ComentariosEnFeed extends ConsumerWidget {
  const ComentariosEnFeed(
    this.publicacion, {
    super.key,
    required this.fondo,
    required this.borde,
  });

  final Publicacion publicacion;
  final Color fondo;
  final Color borde;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = publicacion;
    final vecino = _permisos(ref).vecino;
    final recientes = p.comentariosRecientes;
    if (p.cantidadComentarios == 0 && !vecino) return const SizedBox.shrink();
    final tema = Theme.of(context);
    final secundario = tema.textTheme.bodySmall?.copyWith(
      color: tema.colorScheme.onSurfaceVariant,
    );

    return DecoratedBox(
      decoration: BoxDecoration(
        color: fondo,
        border: Border(top: BorderSide(color: borde)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Espacio.md,
          Espacio.sm,
          Espacio.md,
          Espacio.md,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (p.cantidadComentarios > recientes.length)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  style: TextButton.styleFrom(
                    padding: EdgeInsets.zero,
                    visualDensity: VisualDensity.compact,
                  ),
                  onPressed: () => context.push(Rutas.reporte(p.id)),
                  child: Text('Ver los ${p.cantidadComentarios} comentarios'),
                ),
              ),
            for (final comentario in recientes)
              Padding(
                padding: const EdgeInsets.only(top: Espacio.sm),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AvatarAutor(comentario.autor, radio: 14),
                    const SizedBox(width: Espacio.sm),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text.rich(
                            TextSpan(
                              children: [
                                TextSpan(
                                  text: '${comentario.autor.nombre} ',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                TextSpan(text: comentario.texto),
                              ],
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: tema.textTheme.bodyMedium,
                          ),
                          Text(
                            comentario.editado
                                ? '${haceCuanto(comentario.creadoEn)} · editado'
                                : haceCuanto(comentario.creadoEn),
                            style: secundario,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            if (vecino) ...[
              const SizedBox(height: Espacio.md),
              _ComentarRapido(p),
            ],
          ],
        ),
      ),
    );
  }
}

/// La caja de una línea del feed: «Agregá un comentario…» y «Publicar». Al
/// enviar, el comentario aparece enseguida en la tarjeta.
class _ComentarRapido extends ConsumerStatefulWidget {
  const _ComentarRapido(this.publicacion);

  final Publicacion publicacion;

  @override
  ConsumerState<_ComentarRapido> createState() => _ComentarRapidoState();
}

class _ComentarRapidoState extends ConsumerState<_ComentarRapido> {
  final _texto = TextEditingController();
  bool _enviando = false;

  @override
  void dispose() {
    _texto.dispose();
    super.dispose();
  }

  Future<void> _publicar() async {
    final texto = _texto.text.trim();
    if (texto.isEmpty || _enviando) return;
    setState(() => _enviando = true);
    final p = widget.publicacion;
    try {
      final nuevo = await ref
          .read(repositorioSocialProvider)
          .comentarReporte(p.id, texto);
      _texto.clear();
      // Los dos más recientes ahora terminan en el nuevo.
      final recientes = [...p.comentariosRecientes, nuevo];
      ref.invalidate(comentariosDeReporteProvider(p.id));
      ref.invalidate(reporteProvider(p.id));
      ref
          .read(feedProvider.notifier)
          .actualizar(
            p.id,
            cantidadComentarios: p.cantidadComentarios + 1,
            comentariosRecientes: recientes.sublist(
              recientes.length > 2 ? recientes.length - 2 : 0,
            ),
          );
      if (mounted) FocusScope.of(context).unfocus();
    } catch (error) {
      if (mounted) mostrarError(context, error);
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    return TextField(
      controller: _texto,
      maxLength: maximoComentario,
      minLines: 1,
      maxLines: 3,
      textInputAction: TextInputAction.send,
      onSubmitted: (_) => _publicar(),
      onChanged: (_) => setState(() {}),
      decoration: InputDecoration(
        hintText: 'Agregá un comentario…',
        counterText: '',
        isDense: true,
        filled: true,
        fillColor: esquema.surfaceContainerLow,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: Espacio.lg,
          vertical: Espacio.sm,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: esquema.outline),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: esquema.outline),
        ),
        suffixIcon: _texto.text.trim().isEmpty
            ? null
            : TextButton(
                onPressed: _enviando ? null : _publicar,
                child: Text(_enviando ? 'Publicando…' : 'Publicar'),
              ),
      ),
    );
  }
}
