import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../compartido/errores/aviso_error.dart';
import '../../compartido/errores/mensaje_error.dart';
import '../../compartido/formato/fechas.dart';
import '../../compartido/red/error_api.dart';
import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/tema/tema_app.dart';
import '../feed/estado_feed.dart';
import '../mapa/estados.dart';
import '../mapa/ficha_incidente.dart';
import '../mapa/modelos.dart';
import 'modelos.dart';
import 'repositorio_mis_reportes.dart';

/// Los reportes del vecino con el estado de cada uno. Tocar uno publicado abre
/// su publicación, con el agradecimiento de SnapIt y los comentarios a su
/// foto; uno que todavía no se publicó, la ficha de su incidente, la misma
/// del mapa. Cada uno se puede eliminar (#152).
class PantallaMisReportes extends ConsumerWidget {
  const PantallaMisReportes({
    super.key,
    required this.alReportar,
    this.encabezado,
  });

  /// Lleva a la pestaña «Reportar», desde el mensaje de la lista vacía.
  final VoidCallback alReportar;

  /// Lo que va arriba de la grilla y se desplaza con ella: el encabezado del
  /// perfil, como en Instagram.
  final Widget? encabezado;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reportes = ref.watch(misReportesProvider);
    // Mientras recarga, y si la recarga falla, se sigue viendo la grilla que
    // ya estaba.
    final Widget contenido;
    if (reportes.value case final lista?) {
      contenido = lista.isEmpty
          ? SliverFillRemaining(
              hasScrollBody: false,
              child: _SinReportes(alReportar),
            )
          : _Grilla(lista);
    } else if (reportes.hasError && !reportes.isLoading) {
      contenido = SliverToBoxAdapter(
        child: _Error(
          reportes.error!,
          alReintentar: () => ref.invalidate(misReportesProvider),
        ),
      );
    } else {
      contenido = const _Esqueleto();
    }

    return RefreshIndicator(
      onRefresh: () => _recargar(context, ref),
      child: CustomScrollView(
        // Con pocos reportes no hay scroll, y sin esto no se podría deslizar
        // para recargar.
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          if (encabezado case final arriba?) SliverToBoxAdapter(child: arriba),
          contenido,
        ],
      ),
    );
  }

  Future<void> _recargar(BuildContext context, WidgetRef ref) async {
    ref.invalidate(misReportesProvider);
    try {
      await ref.read(misReportesProvider.future);
    } catch (e) {
      if (context.mounted) mostrarError(context, e);
    }
  }
}

/// Tres fotos por fila, cuadradas y casi pegadas, como un perfil de Instagram.
class _Grilla extends StatelessWidget {
  const _Grilla(this.reportes);

  final List<ReporteMio> reportes;

  @override
  Widget build(BuildContext context) {
    return SliverGrid.builder(
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 3,
        mainAxisSpacing: 2,
        crossAxisSpacing: 2,
      ),
      itemCount: reportes.length,
      itemBuilder: (_, i) => _FotoReporte(reportes[i]),
    );
  }
}

/// Un reporte en la grilla: la foto cuadrada, el estado chiquito arriba, y
/// abajo, sobre un degradé, la categoría y la fecha, con el menú para
/// eliminarlo. Tocarlo abre su publicación o la ficha de su incidente.
class _FotoReporte extends ConsumerWidget {
  const _FotoReporte(this.reporte);

  final ReporteMio reporte;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context);
    final VoidCallback? alTocar = reporte.publicado
        ? () => context.push(Rutas.reporte(reporte.id))
        : reporte.tieneFicha
        ? () => mostrarFicha(context, reporte.incidenteId!)
        : null;
    const sobreFoto = Colors.white;

    return Stack(
      fit: StackFit.expand,
      children: [
        // TalkBack lee la foto entera de una vez: categoría, fecha y estado.
        MergeSemantics(
          child: InkWell(
            onTap: alTocar,
            child: Stack(
              fit: StackFit.expand,
              children: [
                _Foto(reporte.fotoIds.firstOrNull),
                // El degradé de abajo, para que el texto se lea sobre la foto.
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Colors.transparent, Color(0xB3000000)],
                      stops: [0.45, 1],
                    ),
                  ),
                ),
                Positioned(
                  top: 4,
                  right: 4,
                  left: 4,
                  child: Align(
                    alignment: Alignment.topRight,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: _EtiquetaReporte(reporte),
                    ),
                  ),
                ),
                Positioned(
                  left: 6,
                  right: 28,
                  bottom: 4,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        reporte.categoriaNombre,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: tema.textTheme.labelMedium?.copyWith(
                          color: sobreFoto,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        fechaLarga(reporte.registradoEn),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: tema.textTheme.labelSmall?.copyWith(
                          color: sobreFoto.withValues(alpha: 0.85),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        Positioned(
          right: 0,
          bottom: 0,
          child: PopupMenuButton<String>(
            tooltip: 'Opciones de tu reporte de ${reporte.categoriaNombre}',
            iconColor: sobreFoto,
            iconSize: 18,
            padding: EdgeInsets.zero,
            onSelected: (_) => _eliminar(context, ref),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'eliminar', child: Text('Eliminar')),
            ],
          ),
        ),
      ],
    );
  }

  /// Con confirmación. Si el servidor no deja (es el único reporte de su
  /// problema), se muestra su explicación y el reporte queda.
  Future<void> _eliminar(BuildContext context, WidgetRef ref) async {
    final confirmado = await showDialog<bool>(
      context: context,
      builder: (contexto) => AlertDialog(
        title: Text('¿Eliminar tu reporte de ${reporte.categoriaNombre}?'),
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
      await ref.read(repositorioMisReportesProvider).eliminar(reporte.id);
      if (!context.mounted) return;
      ref.invalidate(misReportesProvider);
      ref.invalidate(feedProvider);
    } catch (error) {
      if (context.mounted) mostrarError(context, error);
    }
  }
}

/// Los mismos textos, íconos y colores que el mapa, más «Desestimado», que el
/// mapa nunca muestra. Si el incidente caducó, en vez de su estado va cuándo
/// caducó: es lo que explica que ya no se pueda abrir. Si el reporte propio se
/// desestimó, gana «Desestimado».
class _EtiquetaReporte extends StatelessWidget {
  const _EtiquetaReporte(this.reporte);

  final ReporteMio reporte;

  @override
  Widget build(BuildContext context) {
    final estado = reporte.estado;
    if (estado == EstadoIncidente.desestimado) {
      return Etiqueta(
        texto: 'Desestimado',
        icono: Icons.block,
        color: Theme.of(context).extension<ColoresEstado>()!.desestimado,
      );
    }
    // Caducar no es un estado del incidente: va sin color de estado.
    if (reporte.caducadoEn case final caducadoEn?) {
      return Etiqueta.neutra(
        texto: 'Caducó el ${fechaLarga(caducadoEn)}',
        icono: Icons.event_busy,
      );
    }
    return EtiquetaEstado(EstadoVisible.desdeApi(estado.valorApi));
  }
}

/// La foto se baja con la sesión ([fotoMiaProvider]): así el vecino ve también
/// la de un reporte desestimado o la de un incidente que salió del mapa.
class _Foto extends ConsumerWidget {
  const _Foto(this.fotoId);

  final int? fotoId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context);
    // Sin foto, o si no se pudo bajar o mostrar, queda este recuadro.
    final noDisponible = ColoredBox(
      color: tema.colorScheme.surfaceContainerLow,
      child: Center(
        child: Icon(
          Icons.hide_image_outlined,
          color: tema.colorScheme.onSurfaceVariant,
          semanticLabel: 'Foto no disponible',
        ),
      ),
    );

    return switch (fotoId) {
      null => noDisponible,
      final id =>
        ref
            .watch(fotoMiaProvider(id))
            .when(
              data: (archivo) => LayoutBuilder(
                builder: (_, medidas) => Image.memory(
                  archivo,
                  fit: BoxFit.cover,
                  excludeFromSemantics: true,
                  // La foto llega entera (varios MB): se decodifica al
                  // tamaño del cuadrado, para no llenar la memoria.
                  cacheWidth:
                      ((medidas.maxWidth.isFinite ? medidas.maxWidth : 200) *
                              2 *
                              MediaQuery.devicePixelRatioOf(context))
                          .round(),
                  errorBuilder: (_, _, _) => noDisponible,
                ),
              ),
              loading: () =>
                  ColoredBox(color: tema.colorScheme.surfaceContainerLow),
              error: (_, _) => noDisponible,
            ),
    };
  }
}

class _SinReportes extends StatelessWidget {
  const _SinReportes(this.alReportar);

  final VoidCallback alReportar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(Espacio.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.grid_on_outlined,
              size: Espacio.xxxl,
              color: tema.colorScheme.onSurfaceVariant,
            ),
            const SizedBox(height: Espacio.lg),
            Text(
              'Todavía no hiciste reportes',
              textAlign: TextAlign.center,
              style: tema.textTheme.titleMedium,
            ),
            const SizedBox(height: Espacio.xs),
            Text(
              'Cuando reportes un problema, acá vas a ver en qué estado '
              'está.',
              textAlign: TextAlign.center,
              style: tema.textTheme.bodyMedium?.copyWith(
                color: tema.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: Espacio.xl),
            FilledButton.icon(
              icon: const Icon(Icons.add_a_photo_outlined),
              label: const Text('Reportar un problema'),
              onPressed: alReportar,
            ),
          ],
        ),
      ),
    );
  }
}

class _Error extends StatelessWidget {
  const _Error(this.error, {required this.alReintentar});

  final Object error;
  final VoidCallback alReintentar;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(Espacio.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MensajeError(ErrorApi.desde(error).mensaje),
          const SizedBox(height: Espacio.lg),
          OutlinedButton(
            onPressed: alReintentar,
            child: const Text('Reintentar'),
          ),
        ],
      ),
    );
  }
}

class _Esqueleto extends StatelessWidget {
  const _Esqueleto();

  @override
  Widget build(BuildContext context) {
    final color = Theme.of(context).colorScheme.surfaceContainerLow;
    return SliverSemantics(
      label: 'Cargando tus reportes',
      sliver: SliverGrid.builder(
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 3,
          mainAxisSpacing: 2,
          crossAxisSpacing: 2,
        ),
        itemCount: 6,
        itemBuilder: (_, _) => ColoredBox(color: color),
      ),
    );
  }
}
