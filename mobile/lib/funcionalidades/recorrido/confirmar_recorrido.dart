import 'package:flutter/material.dart';

import '../../compartido/tema/tema_app.dart';
import '../mapa/consulta_interpretada.dart';

/// Muestra cómo se entendió un pedido de recorrido hecho con palabras (F15),
/// antes de calcularlo. Devuelve true si la persona quiere verlo.
/// [puedeCalcular] es false para los roles que no tienen la sección de
/// recorridos: ven lo que se entendió, sin el botón.
Future<bool> confirmarRecorrido(
  BuildContext context,
  RecorridoInterpretado consulta, {
  required bool puedeCalcular,
}) async {
  final confirmado = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) =>
        _HojaRecorrido(consulta: consulta, puedeCalcular: puedeCalcular),
  );
  return confirmado ?? false;
}

class _HojaRecorrido extends StatelessWidget {
  const _HojaRecorrido({required this.consulta, required this.puedeCalcular});

  final RecorridoInterpretado consulta;
  final bool puedeCalcular;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(Espacio.lg, 0, Espacio.lg, Espacio.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Revisá el recorrido', style: tema.textTheme.titleMedium),
          const SizedBox(height: Espacio.sm),
          Semantics(
            liveRegion: true,
            child: Text(consulta.descripcion, style: tema.textTheme.bodyMedium),
          ),
          const SizedBox(height: Espacio.md),
          _Dato(
            icono: Icons.trip_origin,
            titulo: 'Desde',
            lugar: consulta.origen,
          ),
          _Dato(icono: Icons.place, titulo: 'Hasta', lugar: consulta.destino),
          _Dato(
            icono: Icons.accessible,
            titulo: 'Perfil de movilidad',
            texto: consulta.perfilNombre,
          ),
          const SizedBox(height: Espacio.lg),
          if (puedeCalcular) ...[
            FilledButton.icon(
              onPressed: () => Navigator.of(context).pop(true),
              icon: const Icon(Icons.directions_walk),
              label: const Text('Ver el recorrido'),
            ),
            const SizedBox(height: Espacio.sm),
            Text(
              'Lo que falte o quieras cambiar lo elegís en la pantalla del '
              'recorrido.',
              style: tema.textTheme.bodySmall?.copyWith(
                color: tema.colorScheme.onSurfaceVariant,
              ),
            ),
          ] else
            Text(
              'Los recorridos se piden desde una cuenta de vecino.',
              style: tema.textTheme.bodyMedium,
            ),
          const SizedBox(height: Espacio.sm),
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(puedeCalcular ? 'Cancelar' : 'Cerrar'),
          ),
        ],
      ),
    );
  }
}

/// Un renglón de la hoja: qué es, el valor y si hay algo que corregir.
class _Dato extends StatelessWidget {
  const _Dato({
    required this.icono,
    required this.titulo,
    this.lugar,
    this.texto,
  });

  final IconData icono;
  final String titulo;
  final LugarConsultado? lugar;
  final String? texto;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final valor = lugar?.etiqueta ?? texto;
    final fueraDeZona = lugar?.enZona == false;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Icon(icono),
      title: Text(titulo, style: tema.textTheme.bodySmall),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            valor ?? 'Lo elegís en la pantalla',
            style: tema.textTheme.bodyLarge?.copyWith(
              color: valor == null ? tema.colorScheme.onSurfaceVariant : null,
            ),
          ),
          if (fueraDeZona)
            Padding(
              padding: const EdgeInsets.only(top: Espacio.xs),
              child: Row(
                children: [
                  Icon(
                    Icons.warning_amber,
                    size: 16,
                    color: tema.colorScheme.error,
                  ),
                  const SizedBox(width: Espacio.xs),
                  Expanded(
                    child: Text(
                      'Fuera de la zona piloto',
                      style: tema.textTheme.bodySmall?.copyWith(
                        color: tema.colorScheme.error,
                      ),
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
