import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../../compartido/mapa/capa_osm.dart';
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
    final origen = consulta.origen?.punto;
    final destino = consulta.destino?.punto;
    return Padding(
      padding: const EdgeInsets.fromLTRB(Espacio.lg, 0, Espacio.lg, Espacio.lg),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Lo que se entendió se desplaza; los botones quedan siempre a la
          // vista, aunque la pantalla sea chica.
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Revisá el recorrido',
                    style: tema.textTheme.titleMedium,
                  ),
                  const SizedBox(height: Espacio.sm),
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      consulta.descripcion,
                      style: tema.textTheme.bodyMedium,
                    ),
                  ),
                  if (origen != null || destino != null) ...[
                    const SizedBox(height: Espacio.md),
                    MapaDelPedido(origen: origen, destino: destino),
                  ],
                  const SizedBox(height: Espacio.sm),
                  _Dato(
                    icono: Icons.trip_origin,
                    titulo: 'Desde',
                    lugar: consulta.origen,
                  ),
                  _Dato(
                    icono: Icons.place,
                    titulo: 'Hasta',
                    lugar: consulta.destino,
                  ),
                  _Dato(
                    icono: Icons.accessible,
                    titulo: 'Perfil de movilidad',
                    texto: consulta.perfilNombre,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: Espacio.md),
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

/// Dónde quedan el origen y el destino que se entendieron, para verlo de un
/// vistazo antes de calcular. Es solo para mirar: no se mueve ni se toca.
class MapaDelPedido extends StatelessWidget {
  const MapaDelPedido({super.key, this.origen, this.destino});

  final LatLng? origen;
  final LatLng? destino;

  static const alto = 160.0;

  @override
  Widget build(BuildContext context) {
    final puntos = [?origen, ?destino];
    return ClipRRect(
      borderRadius: BorderRadius.circular(radioBorde),
      child: SizedBox(
        height: alto,
        // Es solo una vista de lo que dicen los renglones de abajo: para el
        // lector de pantalla, un único elemento con su nombre.
        child: Semantics(
          container: true,
          label: switch ((origen, destino)) {
            (_?, _?) => 'Mapa con el origen y el destino',
            (_?, null) => 'Mapa con el origen',
            _ => 'Mapa con el destino',
          },
          child: ExcludeSemantics(
            child: FlutterMap(
              options: MapOptions(
                initialCameraFit: CameraFit.coordinates(
                  coordinates: puntos,
                  // Arriba, además, el alto del pin del destino, que se
                  // dibuja hacia arriba desde el punto.
                  padding: const EdgeInsets.fromLTRB(
                    Espacio.xxl,
                    Espacio.xxl + Espacio.xxl,
                    Espacio.xxl,
                    Espacio.xxl,
                  ),
                  // Con un solo punto, o dos muy cerca, que no se acerque de más.
                  maxZoom: 17,
                ),
                interactionOptions: const InteractionOptions(
                  flags: InteractiveFlag.none,
                ),
              ),
              children: [
                const CapaOsm(),
                MarkerLayer(
                  markers: [
                    if (origen case final punto?)
                      Marker(
                        point: punto,
                        width: altoTactil,
                        height: altoTactil,
                        child: const PinMapa(Icons.trip_origin),
                      ),
                    if (destino case final punto?)
                      Marker(
                        point: punto,
                        width: altoTactil,
                        height: altoTactil,
                        // La punta del pin toca el punto.
                        alignment: Alignment.topCenter,
                        child: const PinMapa(Icons.place),
                      ),
                  ],
                ),
                const AtribucionOsm(),
              ],
            ),
          ),
        ),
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
