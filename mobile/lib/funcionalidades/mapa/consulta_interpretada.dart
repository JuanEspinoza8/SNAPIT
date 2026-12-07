import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';

import '../../compartido/red/cliente_api.dart';
import '../../compartido/red/error_api.dart';
import 'modelos.dart';

final repositorioConsultasProvider = Provider<RepositorioConsultas>(
  (ref) => RepositorioConsultas(ref.watch(clienteApiProvider)),
);

/// Un lugar que nombró la persona, ya ubicado por el servidor.
@immutable
class LugarConsultado {
  const LugarConsultado({
    required this.nombre,
    required this.punto,
    required this.ubicacionActual,
    required this.enZona,
  });

  factory LugarConsultado.desdeJson(Map<String, dynamic> json) {
    final lat = json['lat'] as num?;
    final lon = json['lon'] as num?;
    return LugarConsultado(
      nombre: json['nombre'] as String,
      punto: lat == null || lon == null
          ? null
          : LatLng(lat.toDouble(), lon.toDouble()),
      ubicacionActual: json['ubicacionActual'] as bool? ?? false,
      enZona: json['enZona'] as bool?,
    );
  }

  final String nombre;

  /// Null solo si es «acá» y el servidor no recibió la ubicación: la app la
  /// lee del teléfono.
  final LatLng? punto;
  final bool ubicacionActual;

  /// Si queda en la zona piloto, donde se calculan los recorridos.
  final bool? enZona;

  /// Cómo se nombra en la pantalla.
  String get etiqueta => ubicacionActual ? 'Tu ubicación' : nombre;
}

/// Lo que entendió el servidor de una consulta en lenguaje natural (F15):
/// buscar problemas en el mapa o ir de un lugar a otro.
@immutable
sealed class ConsultaInterpretada {
  const ConsultaInterpretada({
    required this.descripcion,
    required this.registroIaId,
  });

  factory ConsultaInterpretada.desdeJson(Map<String, dynamic> json) {
    LugarConsultado? lugar(Object? valor) => valor == null
        ? null
        : LugarConsultado.desdeJson(valor as Map<String, dynamic>);
    final descripcion = json['descripcion'] as String;
    final registroIaId = json['registroIaId'] as int;

    if (json['tipo'] == 'RECORRIDO') {
      final perfil = json['perfil'] as Map<String, dynamic>?;
      return RecorridoInterpretado(
        origen: lugar(json['origen']),
        destino: lugar(json['destino']),
        perfilId: perfil?['id'] as int?,
        perfilNombre: perfil?['nombre'] as String?,
        descripcion: descripcion,
        registroIaId: registroIaId,
      );
    }

    final datos = json['filtros'] as Map<String, dynamic>;
    DateTime? dia(Object? valor) =>
        valor == null ? null : DateTime.parse('${valor}T00:00:00');
    return MapaInterpretado(
      filtros: FiltrosMapa(
        categoriaId: (datos['categoriaId'] as num?)?.toInt(),
        estado: datos['estado'] == null
            ? null
            : EstadoVisible.desdeApi(datos['estado'] as String),
        desde: dia(datos['desde']),
        hasta: dia(datos['hasta']),
        barrio: datos['barrio'] as String?,
      ),
      centro: lugar(json['centro']),
      descripcion: descripcion,
      registroIaId: registroIaId,
    );
  }

  /// Cómo se entendió, con los avisos de lo que no se pudo usar.
  final String descripcion;
  final int registroIaId;
}

/// Ver problemas en el mapa: filtros y, si nombró un lugar, dónde centrarlo.
class MapaInterpretado extends ConsultaInterpretada {
  const MapaInterpretado({
    required this.filtros,
    required this.centro,
    required super.descripcion,
    required super.registroIaId,
  });

  final FiltrosMapa filtros;
  final LugarConsultado? centro;
}

/// Ir caminando de un lugar a otro: lo que hace falta para el recorrido.
class RecorridoInterpretado extends ConsultaInterpretada {
  const RecorridoInterpretado({
    required this.origen,
    required this.destino,
    required this.perfilId,
    required this.perfilNombre,
    required super.descripcion,
    required super.registroIaId,
  });

  final LugarConsultado? origen;
  final LugarConsultado? destino;
  final int? perfilId;
  final String? perfilNombre;
}

class RepositorioConsultas {
  RepositorioConsultas(this._dio);

  final Dio _dio;

  static const _tiempoEspera = Duration(seconds: 35);

  /// [ubicacion] es dónde está el teléfono, para «acá» y «el más cercano».
  Future<ConsultaInterpretada> interpretar(String texto, {LatLng? ubicacion}) =>
      _pedir(() async {
        final respuesta = await _dio.post<Map<String, dynamic>>(
          '/consultas/interpretar',
          data: {
            'texto': texto.trim(),
            if (ubicacion != null)
              'ubicacion': {
                'lat': ubicacion.latitude,
                'lon': ubicacion.longitude,
              },
          },
          options: Options(receiveTimeout: _tiempoEspera),
        );
        return ConsultaInterpretada.desdeJson(respuesta.data!);
      });

  Future<T> _pedir<T>(Future<T> Function() pedido) async {
    try {
      return await pedido();
    } catch (e) {
      throw ErrorApi.desde(e);
    }
  }
}
