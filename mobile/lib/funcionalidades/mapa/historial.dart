import 'package:flutter/material.dart';

/// Cuántos días se puede volver atrás en el mapa: lo de un día anterior se
/// sigue viendo aunque ya haya caducado.
const diasDeHistorial = 7;

/// Un día al que se puede volver en el mapa (`GET /incidentes?dia=`).
typedef DiaAnterior = ({String texto, String etiqueta});

const _diasSemana = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

/// De ayer hasta 7 días atrás, en hora de Argentina (UTC−3, sin horario de
/// verano). «Ahora», sin día, es el mapa de siempre: lo que sigue vigente.
List<DiaAnterior> diasAnteriores([DateTime? ahora]) {
  final hoy = (ahora ?? DateTime.now()).toUtc().subtract(
    const Duration(hours: 3),
  );
  return [
    for (var i = 1; i <= diasDeHistorial; i++)
      () {
        final dia = hoy.subtract(Duration(days: i));
        final texto =
            '${dia.year.toString().padLeft(4, '0')}-'
            '${dia.month.toString().padLeft(2, '0')}-'
            '${dia.day.toString().padLeft(2, '0')}';
        return (
          texto: texto,
          etiqueta: i == 1
              ? 'Ayer'
              : '${_diasSemana[dia.weekday - 1]} ${dia.day}',
        );
      }(),
  ];
}

/// Un incidente que ya no está en el mapa de hoy (caducó o se le venció la
/// vigencia), abierto desde un día anterior: se lee una semana más, pero ya
/// no se confirma, se sigue ni se comenta.
class AvisoYaPaso extends StatelessWidget {
  const AvisoYaPaso({super.key});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tema.colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: tema.colorScheme.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              Icons.history,
              size: 20,
              color: tema.colorScheme.onSurfaceVariant,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text.rich(
                const TextSpan(
                  children: [
                    TextSpan(
                      text: 'Esto ya pasó. ',
                      style: TextStyle(fontWeight: FontWeight.bold),
                    ),
                    TextSpan(
                      text:
                          'Dejó de estar en el mapa de hoy: lo ves porque '
                          'volviste a ese día. Ya no se puede confirmar, '
                          'seguir ni comentar.',
                    ),
                  ],
                ),
                style: tema.textTheme.bodySmall,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
