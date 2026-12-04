import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';

import '../../compartido/red/error_api.dart';
import '../../compartido/sesion/sesion.dart';
import '../../compartido/sesion/usuario.dart';
import '../../compartido/tema/tema_app.dart';
import '../avisos/modelos.dart';
import '../avisos/repositorio_avisos.dart';
import '../mapa/ubicacion.dart';

// El rango del vecino: el feed y el mapa le muestran solo lo que pasa a menos
// de esa distancia de donde está. Se guarda como una zona habitual llamada
// «Mi rango» (radio en metros), así viaja con la cuenta (es la misma que usa
// la web) y, de paso, le avisa lo nuevo que aparece ahí. La distancia se mide
// desde la ubicación actual; sin ella, desde la última guardada.

const nombreZonaRango = 'Mi rango';
const opcionesKm = [5, 10, 20, 50];
const _kmPorDefecto = 20;

/// Sin ubicación ni una guardada: el centro de Neuquén.
const _centroNeuquen = LatLng(-38.9516, -68.0591);

/// Desde cuántos metros de diferencia vale la pena guardar el centro nuevo.
const _movimientoMinimo = 500.0;

/// El rango con el que se filtra.
class RangoActivo {
  const RangoActivo({required this.centro, required this.radioMetros});

  final LatLng centro;
  final int radioMetros;

  int get km => (radioMetros / 1000).round();

  /// Como lo pide la API: `cerca=lat,lon,radio`.
  String get parametro => '${centro.latitude},${centro.longitude},$radioMetros';
}

/// Si se le pregunta el rango al vecino que no lo tiene. Los tests lo apagan,
/// para que el diálogo no aparezca en medio de otras pantallas.
final pedirRangoAlIngresarProvider = Provider<bool>((ref) => true);

/// La zona «Mi rango» del vecino; null si no la tiene o no es vecino. Si no
/// se pudo consultar, queda en error: no se filtra ni se le pregunta.
final miRangoProvider = FutureProvider<ZonaHabitual?>((ref) async {
  final usuario = ref.watch(sesionProvider).value;
  if (usuario?.rol != Rol.vecino) return null;
  final zonas = await ref.watch(repositorioAvisosProvider).zonas();
  return zonas.where((z) => z.nombre == nombreZonaRango).firstOrNull;
});

/// El rango activo: el radio guardado, medido desde donde está el vecino.
/// Null sin rango (o si no se pudo consultar): se ve todo.
final rangoProvider = FutureProvider<RangoActivo?>((ref) async {
  final ZonaHabitual? zona;
  try {
    zona = await ref.watch(miRangoProvider.future);
  } catch (_) {
    return null;
  }
  if (zona == null) return null;
  final aqui = await ref.read(ubicacionProvider).actual();
  // Si se movió lejos del centro guardado, se guarda el nuevo: la próxima
  // vez sin ubicación se parte de ahí.
  if (aqui != null &&
      const Distance().as(LengthUnit.Meter, aqui, zona.centro) >
          _movimientoMinimo) {
    ref
        .read(repositorioAvisosProvider)
        .actualizarZona(zona.id, zona.datos.copyWith(centro: aqui))
        .ignore();
  }
  final centro = aqui ?? zona.centro;
  // Redondeado (unos 100 m): pequeños cambios del GPS no vuelven a pedir.
  double redondear(double v) => (v * 1000).round() / 1000;
  return RangoActivo(
    centro: LatLng(redondear(centro.latitude), redondear(centro.longitude)),
    radioMetros: zona.radioMetros,
  );
});

/// Los límites del círculo del rango, para encuadrarlo en el mapa.
(LatLng, LatLng) limitesDelRango(RangoActivo rango) {
  final dLat = rango.radioMetros / 111320;
  final dLon =
      rango.radioMetros /
      (111320 * math.cos(rango.centro.latitude * math.pi / 180));
  return (
    LatLng(rango.centro.latitude - dLat, rango.centro.longitude - dLon),
    LatLng(rango.centro.latitude + dLat, rango.centro.longitude + dLon),
  );
}

/// Abre el diálogo para elegir (o cambiar) el rango y lo guarda. Devuelve si
/// se guardó.
Future<bool> configurarRango(BuildContext context, WidgetRef ref) async {
  final zona = ref.read(miRangoProvider).value;
  final km = await showDialog<int>(
    context: context,
    builder: (_) => _DialogoRango(
      actual: zona == null ? null : (zona.radioMetros / 1000).round(),
    ),
  );
  if (km == null || !context.mounted) return false;
  try {
    // La ubicación se pide recién acá: el permiso aparece con el motivo a la
    // vista.
    final punto =
        await ref.read(ubicacionProvider).actual() ??
        zona?.centro ??
        _centroNeuquen;
    final datos = DatosZona(
      nombre: nombreZonaRango,
      centro: punto,
      radioMetros: km * 1000,
      activa: zona?.activa ?? true,
    );
    final repositorio = ref.read(repositorioAvisosProvider);
    if (zona == null) {
      await repositorio.crearZona(datos);
    } else {
      await repositorio.actualizarZona(zona.id, datos);
    }
    ref.invalidate(miRangoProvider);
    return true;
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(ErrorApi.desde(error).mensaje)));
    }
    return false;
  }
}

class _DialogoRango extends StatefulWidget {
  const _DialogoRango({required this.actual});

  /// Los km que tiene ahora, o null la primera vez.
  final int? actual;

  @override
  State<_DialogoRango> createState() => _DialogoRangoState();
}

class _DialogoRangoState extends State<_DialogoRango> {
  late var _km = widget.actual ?? _kmPorDefecto;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return AlertDialog(
      title: const Text('Tu rango'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            '¿Hasta qué distancia querés enterarte de lo que pasa? En el '
            'mapa y en el inicio vas a ver solo lo que está dentro de ese '
            'rango, contado desde donde estés.',
          ),
          const SizedBox(height: Espacio.md),
          Wrap(
            spacing: Espacio.sm,
            runSpacing: Espacio.sm,
            children: [
              for (final km in opcionesKm)
                ChoiceChip(
                  label: Text('$km km'),
                  selected: _km == km,
                  onSelected: (_) => setState(() => _km = km),
                ),
            ],
          ),
          const SizedBox(height: Espacio.md),
          Text(
            'Te vamos a pedir tu ubicación para medir la distancia. Si no la '
            'das, usamos el centro de Neuquén. Podés cambiarlo cuando quieras '
            'desde tu perfil.',
            style: tema.textTheme.bodySmall?.copyWith(
              color: tema.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(widget.actual == null ? 'Ahora no' : 'Cancelar'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, _km),
          child: const Text('Guardar'),
        ),
      ],
    );
  }
}

/// En el perfil: el rango y el botón para cambiarlo.
class TuRango extends ConsumerWidget {
  const TuRango({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context);
    final zona = ref.watch(miRangoProvider);
    final texto = switch (zona) {
      AsyncData(value: final z?) =>
        '${(z.radioMetros / 1000).round()} km a tu alrededor',
      AsyncData() => 'sin configurar (ves toda la ciudad)',
      AsyncError() => 'no se pudo consultar',
      _ => '…',
    };
    return Row(
      children: [
        Expanded(
          child: Text.rich(
            TextSpan(
              children: [
                const TextSpan(text: 'Tu rango: '),
                TextSpan(
                  text: texto,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ],
            ),
            style: tema.textTheme.bodyMedium,
          ),
        ),
        TextButton(
          onPressed: zona.hasValue ? () => configurarRango(context, ref) : null,
          child: Text(zona.value == null ? 'Configurar' : 'Cambiar'),
        ),
      ],
    );
  }
}
