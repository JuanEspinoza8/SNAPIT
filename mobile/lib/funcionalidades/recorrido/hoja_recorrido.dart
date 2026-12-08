import 'package:flutter/material.dart';

import '../../compartido/tema/tema_app.dart';
import 'modelos.dart';
import 'presentacion_recorrido.dart';

/// El resultado del recorrido, en la hoja que se arrastra sobre el mapa: el
/// camino recomendado y el más corto para comparar, por qué da la vuelta y
/// qué va a encontrar la persona en cada uno.
class HojaRecorrido extends StatelessWidget {
  const HojaRecorrido({
    super.key,
    required this.recorrido,
    required this.perfil,
    required this.verMasCorto,
    required this.alElegirCamino,
    required this.alTocarProblema,
    required this.alVerIncidente,
    required this.desplazamiento,
  });

  final Recorrido recorrido;

  /// El nombre del perfil elegido: "Silla de ruedas".
  final String perfil;

  /// Si se está mirando el más corto en vez del recomendado.
  final bool verMasCorto;
  final ValueChanged<bool> alElegirCamino;
  final ValueChanged<ProblemaCamino> alTocarProblema;
  final ValueChanged<int> alVerIncidente;
  final ScrollController desplazamiento;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return Material(
      color: tema.colorScheme.surface,
      elevation: 8,
      shadowColor: Colors.black,
      borderRadius: const BorderRadius.vertical(
        top: Radius.circular(radioBorde),
      ),
      clipBehavior: Clip.antiAlias,
      child: SingleChildScrollView(
        controller: desplazamiento,
        padding: const EdgeInsets.fromLTRB(
          Espacio.lg,
          Espacio.sm,
          Espacio.lg,
          Espacio.xl,
        ),
        child: Semantics(
          liveRegion: true,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const _Manija(),
              const SizedBox(height: Espacio.sm),
              ..._contenido(context),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _contenido(BuildContext context) {
    final recomendado = recorrido.recomendado;
    final masCorto = recorrido.masCorto;
    final elegido = verMasCorto && masCorto != null ? masCorto : recomendado;
    return [
      // Ningún camino es transitable: se muestra igual el de menos bloqueos y
      // se avisa qué no se va a poder pasar.
      if (!recomendado.transitable) ...[
        _AvisoBloqueado(
          titulo: 'Ningún camino es transitable para $perfil',
          texto:
              'Te mostramos el que pasa por menos bloqueos: '
              '${cantidad(recomendado.bloqueos, 'lugar', 'lugares')} que no '
              'vas a poder pasar sin ayuda, marcados en rojo en el mapa y '
              'en la lista.',
        ),
        const SizedBox(height: Espacio.md),
      ],
      if (masCorto == null) ...[
        _Titular(elegido),
        const SizedBox(height: Espacio.md),
        _Explicacion(
          texto: !recomendado.transitable
              ? 'Es también el camino más corto.'
              : recomendado.problemas.isEmpty
              ? 'Es el camino más corto y no tiene nada reportado que le '
                    'complique el paso a $perfil.'
              : 'Es el camino más corto y también el mejor para $perfil: '
                    'cualquier otro le cuesta más.',
          icono: Icons.verified_outlined,
        ),
      ] else ...[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: _OpcionCamino(
                etiqueta: recomendado.transitable
                    ? 'Recomendado'
                    : 'Menos bloqueos',
                icono: iconoDePerfil(perfil),
                camino: recomendado,
                nota: recomendado.transitable
                    ? 'Para $perfil'
                    : cantidad(recomendado.bloqueos, 'bloqueo', 'bloqueos'),
                notaDePeligro: !recomendado.transitable,
                elegida: !verMasCorto,
                alTocar: () => alElegirCamino(false),
              ),
            ),
            const SizedBox(width: Espacio.sm),
            Expanded(
              child: _OpcionCamino(
                etiqueta: 'Más corto',
                icono: Icons.straighten,
                camino: masCorto,
                nota: masCorto.bloqueos > 0
                    ? cantidad(masCorto.bloqueos, 'bloqueo', 'bloqueos')
                    : cantidad(
                        masCorto.problemas.length,
                        'problema',
                        'problemas',
                      ),
                notaDePeligro: masCorto.bloqueos > 0,
                elegida: verMasCorto,
                alTocar: () => alElegirCamino(true),
              ),
            ),
          ],
        ),
        const SizedBox(height: Espacio.md),
        _Explicacion(
          texto: verMasCorto
              ? _porQueNoElMasCorto(recomendado, masCorto)
              : _porQueLaVuelta(recomendado, masCorto),
          icono: verMasCorto ? Icons.info_outline : Icons.alt_route,
        ),
      ],
      const SizedBox(height: Espacio.lg),
      ..._listaDeProblemas(
        context,
        titulo: 'En este camino',
        problemas: elegido.problemas,
        vacio:
            'Nada reportado en este camino que le complique el paso a '
            '$perfil.',
      ),
      if (!verMasCorto && masCorto != null && masCorto.evitados.isNotEmpty) ...[
        const SizedBox(height: Espacio.lg),
        ..._listaDeProblemas(
          context,
          titulo: 'Lo que evitamos',
          problemas: masCorto.evitados,
          evitados: true,
        ),
      ],
    ];
  }

  String _porQueLaVuelta(Camino recomendado, Camino masCorto) {
    final metros = recomendado.distanciaMetros - masCorto.distanciaMetros;
    final minutos = recomendado.minutosEstimados - masCorto.minutosEstimados;
    final demora = minutos <= 0
        ? 'casi sin demora'
        : '${formatoMinutos(minutos)} más';
    final evitados = masCorto.evitados;
    if (!recomendado.transitable) {
      return 'Da ${formatoDistancia(metros)} más de vuelta ($demora) para '
          'pasar por menos bloqueos: el más corto tiene '
          '${cantidad(masCorto.bloqueos, 'bloqueo', 'bloqueos')}.';
    }
    if (evitados.isEmpty) {
      return 'Da ${formatoDistancia(metros)} más de vuelta ($demora), pero '
          'le cuesta menos a $perfil que el más corto.';
    }
    final vuelta = 'Da ${formatoDistancia(metros)} más de vuelta ($demora)';
    if (evitados.length > 1) {
      return '$vuelta para evitar '
          '${cantidad(evitados.length, 'problema', 'problemas')} del camino '
          'más corto.';
    }
    final evitado = evitados.single;
    final donde = evitado.incidente?.direccion;
    return '$vuelta para evitar lo que tiene el más corto: '
        '«${evitado.titulo}»${donde == null ? '' : ' en $donde'}.';
  }

  String _porQueNoElMasCorto(Camino recomendado, Camino masCorto) {
    final metros = recomendado.distanciaMetros - masCorto.distanciaMetros;
    if (!masCorto.transitable) {
      return 'Es ${formatoDistancia(metros)} más corto, pero con $perfil no se '
          'puede pasar: '
          '${cantidad(masCorto.bloqueos, 'bloqueo', 'bloqueos')} en el '
          'camino.';
    }
    return 'Es ${formatoDistancia(metros)} más corto, pero tiene más cosas '
        'que le complican el paso a $perfil.';
  }

  List<Widget> _listaDeProblemas(
    BuildContext context, {
    required String titulo,
    required List<ProblemaCamino> problemas,
    String? vacio,
    bool evitados = false,
  }) {
    final tema = Theme.of(context);
    return [
      Semantics(
        header: true,
        child: Text(
          problemas.isEmpty ? titulo : '$titulo (${problemas.length})',
          style: tema.textTheme.titleMedium,
        ),
      ),
      const SizedBox(height: Espacio.xs),
      if (problemas.isEmpty && vacio != null)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: Espacio.sm),
          child: Row(
            children: [
              Icon(Icons.check_circle_outline, color: tema.colorScheme.primary),
              const SizedBox(width: Espacio.sm),
              Expanded(child: Text(vacio, style: tema.textTheme.bodyMedium)),
            ],
          ),
        ),
      for (final problema in problemas)
        _FilaProblema(
          problema,
          evitado: evitados,
          alTocar: () => alTocarProblema(problema),
          alVerIncidente: problema.incidente == null
              ? null
              : () => alVerIncidente(problema.incidente!.id),
        ),
    ];
  }
}

class _Manija extends StatelessWidget {
  const _Manija();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        width: Espacio.xxl,
        height: Espacio.xs,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.onSurfaceVariant,
          borderRadius: BorderRadius.circular(Espacio.xs),
        ),
      ),
    );
  }
}

/// "650 m · 13 min caminando", del camino que se está mirando.
class _Titular extends StatelessWidget {
  const _Titular(this.camino);

  final Camino camino;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return Row(
      children: [
        Icon(Icons.directions_walk, color: tema.colorScheme.primary),
        const SizedBox(width: Espacio.sm),
        Expanded(
          child: Text(
            '${camino.distancia} · ${camino.tiempo} caminando',
            style: tema.textTheme.titleLarge,
          ),
        ),
      ],
    );
  }
}

/// Una de las dos opciones: el recomendado o el más corto. Tocarla la dibuja
/// arriba en el mapa y muestra sus problemas.
class _OpcionCamino extends StatelessWidget {
  const _OpcionCamino({
    required this.etiqueta,
    required this.icono,
    required this.camino,
    required this.nota,
    required this.elegida,
    required this.alTocar,
    this.notaDePeligro = false,
  });

  final String etiqueta;
  final IconData icono;
  final Camino camino;
  final String nota;
  final bool notaDePeligro;
  final bool elegida;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final fijos = tema.extension<ColoresFijos>()!;
    final colorNota = notaDePeligro
        ? tema.colorScheme.error
        : tema.colorScheme.onSurfaceVariant;
    // El color con el que se dibuja en el mapa: azul el que se mira, gris el
    // otro. La tarjeta lo repite para que se sepa cuál es cuál.
    final colorLinea = elegida ? fijos.recorrido : fijos.recorridoAlternativo;
    return Semantics(
      button: true,
      selected: elegida,
      label:
          '$etiqueta: ${camino.distancia}, ${camino.tiempo} caminando. $nota',
      excludeSemantics: true,
      onTap: alTocar,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        decoration: BoxDecoration(
          color: elegida
              ? tema.colorScheme.surfaceContainerHigh
              : tema.colorScheme.surface,
          borderRadius: BorderRadius.circular(radioBorde),
          border: Border.all(
            color: elegida ? fijos.recorrido : tema.colorScheme.outline,
            width: elegida ? 2 : 1,
          ),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            onTap: alTocar,
            borderRadius: BorderRadius.circular(radioBorde),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: Espacio.md,
                vertical: Espacio.sm,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: Espacio.xl,
                    height: Espacio.xs,
                    margin: const EdgeInsets.only(bottom: Espacio.xs),
                    decoration: BoxDecoration(
                      color: colorLinea,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                  Row(
                    children: [
                      Icon(icono, size: 18, color: tema.colorScheme.primary),
                      const SizedBox(width: Espacio.xs),
                      Flexible(
                        child: Text(
                          etiqueta,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: tema.textTheme.labelMedium,
                        ),
                      ),
                    ],
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${camino.distancia} · ${camino.tiempo}',
                          style: tema.textTheme.titleMedium,
                        ),
                      ),
                      // La elegida se nota por el borde y por el tilde, no
                      // solo por el color.
                      if (elegida)
                        Icon(
                          Icons.check_circle,
                          size: 20,
                          color: fijos.recorrido,
                        ),
                    ],
                  ),
                  Row(
                    children: [
                      if (notaDePeligro) ...[
                        Icon(Icons.block, size: 16, color: colorNota),
                        const SizedBox(width: Espacio.xs),
                      ],
                      Expanded(
                        child: Text(
                          nota,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: tema.textTheme.bodySmall?.copyWith(
                            color: colorNota,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Por qué el recomendado da la vuelta, o por qué no conviene el más corto.
class _Explicacion extends StatelessWidget {
  const _Explicacion({required this.texto, required this.icono});

  final String texto;
  final IconData icono;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(radioBorde),
      ),
      child: Padding(
        padding: const EdgeInsets.all(Espacio.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icono, color: tema.colorScheme.primary),
            const SizedBox(width: Espacio.sm),
            Expanded(child: Text(texto, style: tema.textTheme.bodyMedium)),
          ],
        ),
      ),
    );
  }
}

class _AvisoBloqueado extends StatelessWidget {
  const _AvisoBloqueado({required this.titulo, required this.texto});

  final String titulo;
  final String texto;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.errorContainer,
        borderRadius: BorderRadius.circular(radioBorde),
      ),
      child: Padding(
        padding: const EdgeInsets.all(Espacio.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.block, color: tema.colorScheme.onErrorContainer),
            const SizedBox(width: Espacio.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    titulo,
                    style: tema.textTheme.titleMedium?.copyWith(
                      color: tema.colorScheme.onErrorContainer,
                    ),
                  ),
                  const SizedBox(height: Espacio.xs),
                  Text(
                    texto,
                    style: tema.textTheme.bodyMedium?.copyWith(
                      color: tema.colorScheme.onErrorContainer,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Un problema del camino: qué es, dónde, y si bloquea o encarece. Tocarlo
/// lleva el mapa hasta ahí; la flecha abre el incidente.
class _FilaProblema extends StatelessWidget {
  const _FilaProblema(
    this.problema, {
    required this.evitado,
    required this.alTocar,
    required this.alVerIncidente,
  });

  final ProblemaCamino problema;
  final bool evitado;
  final VoidCallback alTocar;
  final VoidCallback? alVerIncidente;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final fijos = tema.extension<ColoresFijos>()!;
    final color = problema.color(context);
    final efecto = evitado
        ? 'Lo evitamos: ${problema.efectoTexto.toLowerCase()}'
        : problema.efectoTexto;
    return Row(
      children: [
        Expanded(
          child: Semantics(
            button: true,
            label:
                '${problema.titulo}. ${problema.detalle}. $efecto. '
                'Tocá para verlo en el mapa',
            excludeSemantics: true,
            child: InkWell(
              onTap: alTocar,
              borderRadius: BorderRadius.circular(radioBorde),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: altoTactil),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: Espacio.sm),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      InsigniaProblema(problema, tamanio: 40),
                      const SizedBox(width: Espacio.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              problema.titulo,
                              style: tema.textTheme.titleMedium,
                            ),
                            Text(
                              problema.detalle,
                              style: tema.textTheme.bodySmall?.copyWith(
                                color: tema.colorScheme.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: Espacio.xs),
                            DecoratedBox(
                              decoration: BoxDecoration(
                                color: color,
                                borderRadius: BorderRadius.circular(Espacio.xs),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: Espacio.sm,
                                  vertical: 2,
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      evitado
                                          ? Icons.check
                                          : problema.efectoIcono,
                                      size: 14,
                                      color: fijos.sobreEstado,
                                    ),
                                    const SizedBox(width: Espacio.xs),
                                    Flexible(
                                      child: Text(
                                        efecto,
                                        style: tema.textTheme.labelMedium
                                            ?.copyWith(
                                              color: fijos.sobreEstado,
                                            ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
        if (alVerIncidente case final alVerIncidente?)
          IconButton(
            tooltip: 'Ver el incidente',
            icon: const Icon(Icons.chevron_right),
            onPressed: alVerIncidente,
          ),
      ],
    );
  }
}

/// El círculo con el ícono del problema, rojo si bloquea y naranja si
/// encarece. Es el mismo en la lista y sobre el mapa.
class InsigniaProblema extends StatelessWidget {
  const InsigniaProblema(this.problema, {super.key, this.tamanio = 34});

  final ProblemaCamino problema;
  final double tamanio;

  @override
  Widget build(BuildContext context) {
    final fijos = Theme.of(context).extension<ColoresFijos>()!;
    return Container(
      width: tamanio,
      height: tamanio,
      decoration: BoxDecoration(
        color: problema.color(context),
        shape: BoxShape.circle,
        border: Border.all(color: fijos.marcadorBorde, width: 2),
      ),
      child: Icon(
        problema.icono,
        size: tamanio * 0.58,
        color: fijos.sobreEstado,
      ),
    );
  }
}
