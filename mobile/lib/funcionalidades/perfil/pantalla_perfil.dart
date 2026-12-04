import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../compartido/rutas/rutas_app.dart';
import '../../compartido/sesion/sesion.dart';
import '../../compartido/sesion/usuario.dart';
import '../rango/rango.dart';
import '../../compartido/tema/modo_tema.dart';
import '../../compartido/tema/tema_app.dart';
import '../mis_reportes/pantalla_mis_reportes.dart';
import '../mis_reportes/repositorio_mis_reportes.dart';
import '../recorrido/elegir_perfil_movilidad.dart';

const _meses = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/// «febrero 2026».
String mesYAnio(DateTime fecha) {
  final local = fecha.toLocal();
  return '${_meses[local.month - 1]} ${local.year}';
}

/// Las iniciales del nombre: de la primera y la última palabra, como en la web.
String iniciales(String nombre) {
  final palabras = nombre.trim().split(RegExp(r'\s+'));
  if (palabras.first.isEmpty) return '?';
  final primera = palabras.first[0];
  final ultima = palabras.length > 1 ? palabras.last[0] : '';
  return (primera + ultima).toUpperCase();
}

/// El amarillo del sol del logo: el aro de la foto del perfil.
const _amarilloMarca = Color(0xFFFFDE59);

/// «Mi perfil», una sección de la barra de abajo, como un perfil de Instagram:
/// la foto con la cantidad de reportes al lado, el nombre y los datos debajo,
/// «Editar perfil» y «Reportar», y los reportes en una grilla de fotos que se
/// desplaza junto con todo. Los ajustes de la cuenta (tema, avisos, movilidad
/// y salir) los abre la rueda de la barra de arriba ([mostrarAjustesCuenta]).
class ContenidoPerfil extends ConsumerWidget {
  const ContenidoPerfil({super.key, required this.alReportar});

  /// Lleva a la sección «Reportar».
  final VoidCallback alReportar;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final usuario = ref.watch(sesionProvider).value;
    // Sin sesión el router ya está llevando al ingreso.
    if (usuario == null) return const SizedBox.shrink();
    final esVecino = usuario.rol == Rol.vecino;
    final encabezado = _EncabezadoPerfil(
      usuario: usuario,
      alReportar: esVecino ? alReportar : null,
    );

    if (esVecino) {
      return PantallaMisReportes(
        alReportar: alReportar,
        encabezado: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [encabezado, const _PestanaReportes()],
        ),
      );
    }
    final tema = Theme.of(context);
    return ListView(
      children: [
        encabezado,
        Padding(
          padding: const EdgeInsets.all(Espacio.lg),
          child: Text(
            'Los reportes los hacen los vecinos: desde tu rol '
            'gestionás los de tu organismo.',
            style: tema.textTheme.bodyMedium?.copyWith(
              color: tema.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      ],
    );
  }
}

class _EncabezadoPerfil extends StatelessWidget {
  const _EncabezadoPerfil({required this.usuario, required this.alReportar});

  final Usuario usuario;

  /// Null para quien no reporta (operador y administrador).
  final VoidCallback? alReportar;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    final secundario = tema.textTheme.bodyMedium?.copyWith(
      color: tema.colorScheme.onSurfaceVariant,
    );
    final estiloBoton = FilledButton.styleFrom(
      backgroundColor: tema.colorScheme.surfaceContainerHighest,
      foregroundColor: tema.colorScheme.onSurface,
      visualDensity: VisualDensity.compact,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    );

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        Espacio.lg,
        Espacio.lg,
        Espacio.lg,
        Espacio.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              // La foto: las iniciales, con el aro amarillo de la marca.
              Container(
                padding: const EdgeInsets.all(3),
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  color: _amarilloMarca,
                ),
                child: Container(
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: tema.colorScheme.surface,
                  ),
                  child: CircleAvatar(
                    radius: 40,
                    backgroundColor: tema.colorScheme.primary,
                    child: Text(
                      iniciales(usuario.nombre),
                      style: tema.textTheme.headlineSmall?.copyWith(
                        color: tema.colorScheme.onPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: Espacio.xl),
              // Como los números de un perfil: el número arriba y qué cuenta.
              Expanded(
                child: alReportar == null
                    ? Text(
                        usuario.rol.etiqueta,
                        style: tema.textTheme.titleMedium,
                      )
                    : const _CantidadReportes(),
              ),
            ],
          ),
          const SizedBox(height: Espacio.md),
          Text(
            usuario.nombre,
            style: tema.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          Text(usuario.rol.etiqueta, style: tema.textTheme.labelLarge),
          Text(usuario.email, style: secundario),
          if (usuario.creadoEn case final alta?)
            Text('Miembro desde ${mesYAnio(alta)}', style: secundario),
          const SizedBox(height: Espacio.md),
          Row(
            children: [
              Expanded(
                child: FilledButton(
                  style: estiloBoton,
                  onPressed: () => context.push(Rutas.editarPerfil),
                  child: const Text('Editar perfil'),
                ),
              ),
              if (alReportar case final reportar?) ...[
                const SizedBox(width: Espacio.sm),
                Expanded(
                  child: FilledButton(
                    style: estiloBoton,
                    onPressed: reportar,
                    child: const Text('Reportar'),
                  ),
                ),
              ],
            ],
          ),
          // Solo el vecino tiene rango (el que reporta).
          if (alReportar != null) ...[
            const SizedBox(height: Espacio.sm),
            const TuRango(),
          ],
        ],
      ),
    );
  }
}

/// «12 reportes», de la misma consulta que la grilla: no hace otro pedido.
class _CantidadReportes extends ConsumerWidget {
  const _CantidadReportes();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cantidad = ref.watch(misReportesProvider).value?.length;
    if (cantidad == null) return const SizedBox.shrink();
    final tema = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '$cantidad',
          style: tema.textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        Text(
          cantidad == 1 ? 'reporte' : 'reportes',
          style: tema.textTheme.bodyMedium,
        ),
      ],
    );
  }
}

/// La pestaña de la grilla, como en Instagram: el ícono con una raya debajo.
class _PestanaReportes extends StatelessWidget {
  const _PestanaReportes();

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: tema.dividerColor)),
      ),
      child: Center(
        child: Container(
          width: 96,
          padding: const EdgeInsets.symmetric(vertical: Espacio.md),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(color: tema.colorScheme.onSurface, width: 1.5),
            ),
          ),
          child: Semantics(
            header: true,
            label: 'Mis reportes',
            child: Icon(
              Icons.grid_on,
              color: tema.colorScheme.onSurface,
              semanticLabel: 'Mis reportes',
            ),
          ),
        ),
      ),
    );
  }
}

/// Los ajustes de la cuenta: tema, avisos, perfil de movilidad y salir.
void mostrarAjustesCuenta(
  BuildContext context,
  WidgetRef ref,
  Usuario usuario,
) {
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (contexto) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(
          Espacio.lg,
          0,
          Espacio.lg,
          Espacio.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Consumer(
              builder: (_, ref, _) => SwitchListTile(
                contentPadding: EdgeInsets.zero,
                secondary: const Icon(Icons.dark_mode_outlined),
                title: const Text('Tema oscuro'),
                value: ref.watch(modoTemaProvider) == ThemeMode.dark,
                onChanged: (oscuro) =>
                    ref.read(modoTemaProvider.notifier).elegir(oscuro: oscuro),
              ),
            ),
            if (usuario.rol == Rol.vecino) ...[
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.notifications_outlined),
                title: const Text('Avisos y zonas'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(contexto).pop();
                  context.push(Rutas.ajustesAvisos);
                },
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.directions_walk),
                title: const Text('Perfil de movilidad'),
                subtitle: const Text('Elegí cómo te movés en los recorridos.'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => mostrarElegirPerfilMovilidad(contexto),
              ),
            ],
            const SizedBox(height: Espacio.lg),
            OutlinedButton.icon(
              icon: const Icon(Icons.logout),
              label: const Text('Salir'),
              onPressed: () {
                Navigator.of(contexto).pop();
                ref.read(sesionProvider.notifier).salir();
              },
            ),
          ],
        ),
      ),
    ),
  );
}
