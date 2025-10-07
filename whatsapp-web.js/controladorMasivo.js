// // controladorMasivo.js

// // ======================
// // Configuración inicial
// // ======================
// const adminNumbers = process.env.ADMIN_NUMBERS
//   ? process.env.ADMIN_NUMBERS.split(",").map(n => n.trim())
//   : [];

// let fallaMasiva = {
//   activa: false,
//   zona: null,
//   expiraEn: null,
//   timeout: null
// };

// const MENSAJE_FALLA_MASIVA =
//   "⚠️ *Sistemas temporalmente inestables*\n\n" +
//   "No podemos procesar tickets en este momento. Por favor intenta más tarde.\n" +
//   "Tu reporte ha sido registrado para seguimiento.";

// // ======================
// // Utilidades
// // ======================
// function esAdmin(numero) {
//   return adminNumbers.includes(numero);
// }

// function convertirDuracion(duracion) {
//   if (!duracion) return 30 * 60 * 1000; // valor por defecto: 30 min

//   if (duracion.endsWith("m")) {
//     return parseInt(duracion) * 60 * 1000; // minutos
//   }
//   if (duracion.endsWith("h")) {
//     return parseInt(duracion) * 60 * 60 * 1000; // horas
//   }
//   return 30 * 60 * 1000; // fallback
// }

// // ======================
// // Controlador de comandos
// // ======================
// async function procesarComandoFalla(numero, comando, client) {
//   if (!esAdmin(numero)) {
//     await client.sendMessage(
//       numero,
//       "❌ No tienes permisos para gestionar fallas masivas."
//     );
//     return;
//   }

//   if (comando.startsWith("/activarFalla")) {
//     // Ejemplo de uso: /activarFalla Norte 1h
//     const [, zona, duracion] = comando.split(" ");
//     const ms = convertirDuracion(duracion);

//     // Si ya había un timeout corriendo, limpiarlo
//     if (fallaMasiva.timeout) clearTimeout(fallaMasiva.timeout);

//     fallaMasiva = {
//       activa: true,
//       zona,
//       expiraEn: Date.now() + ms,
//       timeout: setTimeout(() => {
//         fallaMasiva = { activa: false, zona: null, expiraEn: null, timeout: null };
//         notificarAdmins(client, "✅ Falla masiva desactivada automáticamente.");
//       }, ms)
//     };

//     await notificarAdmins(
//       client,
//       `🚨 Falla masiva activada en zona *${zona}* por ${duracion || "30m"}`
//     );
//     return;
//   }

//   if (comando === "/desactivarFalla") {
//     if (fallaMasiva.timeout) clearTimeout(fallaMasiva.timeout);
//     fallaMasiva = { activa: false, zona: null, expiraEn: null, timeout: null };

//     await notificarAdmins(client, "✅ Falla masiva desactivada manualmente.");
//     return;
//   }
// }

// // ======================
// // Manejo de tickets
// // ======================
// async function manejarIntentoTicket(client, numero) {
//   if (fallaMasiva.activa) {
//     await client
//       .sendMessage(numero, MENSAJE_FALLA_MASIVA)
//       .catch(err => console.error(`Error notificando a ${numero}:`, err));
//     return true; // indica que hay falla masiva
//   }
//   return false; // no hay falla masiva
// }

// // ======================
// // Notificaciones
// // ======================
// async function notificarAdmins(client, mensaje) {
//   for (const admin of adminNumbers) {
//     await client.sendMessage(admin, mensaje).catch(err =>
//       console.error(`Error notificando a admin ${admin}:`, err)
//     );
//   }
// }

// // ======================
// // Estado actual
// // ======================
// function getEstadoFalla() {
//   return {
//     activa: fallaMasiva.activa,
//     zona: fallaMasiva.zona,
//     expiraEn: fallaMasiva.expiraEn,
//     tiempoRestante: fallaMasiva.activa
//       ? Math.max(0, Math.ceil((fallaMasiva.expiraEn - Date.now()) / 60000))
//       : 0
//   };
// }

// // ======================
// // Exportar funciones
// // ======================
// module.exports = {
//   procesarComandoFalla,
//   manejarIntentoTicket,
//   getEstadoFalla,
//   fallaMasiva
// };

// controladorMasivo.js

// ======================
// Configuración inicial
// ======================
const adminNumbers = process.env.ADMIN_NUMBERS
  ? process.env.ADMIN_NUMBERS.split(",").map(n => n.trim())
  : [];

let fallaMasiva = {
  activa: false,
  zona: null,
  expiraEn: null,
  timeout: null
};

// Estado temporal para administradores
const adminState = {};

const MENSAJE_FALLA_MASIVA =
  "⚠️ *Sistemas temporalmente inestables*\n\n" +
  "No podemos procesar tickets de SOPORTE TÉCNICO en este momento. \n" +
  "Por favor intenta más tarde.\n\n" +
  "Puedes usar otras opciones del menú principal.";

// ======================
// Zonas disponibles (iguales que en soporte técnico)
// ======================
const OPCIONES_ZONA = {
  '1': 'Ataco',
  '2': 'Rioblanco', 
  '3': 'Planadas',
  '4': 'Chaparral',
  '5': 'Ortega',
  '6': 'Coyaima',
  '7': 'Espinal',
  '8': 'Ibagué'
};

const TIPOS_ZONA = {
  '1': 'Urbana',
  '2': 'Rural'
};

// ======================
// Utilidades
// ======================
function esAdmin(numero) {
  return adminNumbers.includes(numero);
}

function convertirDuracion(duracion) {
  if (!duracion) return 30 * 60 * 1000; // valor por defecto: 30 min

  if (duracion.endsWith("m")) {
    return parseInt(duracion) * 60 * 1000; // minutos
  }
  if (duracion.endsWith("h")) {
    return parseInt(duracion) * 60 * 60 * 1000; // horas
  }
  return 30 * 60 * 1000; // fallback
}

// ======================
// Controlador de comandos
// ======================
// En controladorMasivo.js - modificar la función procesarComandoFalla
async function procesarComandoFalla(numero, comando, client) {
  if (!esAdmin(numero)) {
    await client.sendMessage(
      numero,
      "❌ No tienes permisos para gestionar fallas masivas."
    );
    return;
  }

  // Inicializar estado del admin si no existe
  if (!adminState[numero]) {
    adminState[numero] = { step: 'main' };
  }

  try {
    // Si el admin ya está en un flujo interactivo, procesar como respuesta
    if (adminState[numero].step !== 'main') {
      await procesarRespuestaAdmin(numero, comando, client);
      return;
    }

    // Comandos principales - manejar variaciones
    const comandoLower = comando.toLowerCase();
    
    if (comandoLower === '/activarfalla' || comandoLower.startsWith('/activarfalla ')) {
      adminState[numero] = { step: 'seleccionando_zona' };
      await client.sendMessage(
        numero,
        "🚨 *ACTIVAR FALLA MASIVA*\n\n" +
        "Selecciona la zona afectada:\n\n" +
        "1: Ataco\n" +
        "2: Rioblanco\n" + 
        "3: Planadas\n" +
        "4: Chaparral\n" +
        "5: Ortega\n" +
        "6: Coyaima\n" +
        "7: Espinal\n" +
        "8: Ibagué\n\n" +
        "Responde con el número de la zona:"
      );
      return;
    }

    if (comandoLower === '/desactivarfalla') {
      if (fallaMasiva.timeout) clearTimeout(fallaMasiva.timeout);
      fallaMasiva = { activa: false, zona: null, expiraEn: null, timeout: null };
      adminState[numero] = { step: 'main' };

      await notificarAdmins(client, "✅ Falla masiva desactivada manualmente.");
      await client.sendMessage(numero, "✅ Falla masiva desactivada correctamente.");
      return;
    }

    if (comandoLower === '/estadofalla' || comandoLower === '/estadofallas') {
      const estado = getEstadoFalla();
      if (estado.activa) {
        await client.sendMessage(
          numero,
          `🚨 *Falla Masiva Activa*\n\n` +
          `Zona afectada: ${estado.zona}\n` +
          `Tiempo restante: ${estado.tiempoRestante} minutos`
        );
      } else {
        await client.sendMessage(
          numero,
          "✅ No hay fallas masivas activas en este momento."
        );
      }
      return;
    }

    if (comandoLower === '/statsfalla' || comandoLower === '/statsfallas' || comandoLower === '/estadisticasfalla') {
      const estado = getEstadoFalla();
      let mensaje = "📊 *Estadísticas de Fallas Masivas*\n\n";
      
      if (estado.activa) {
        mensaje += `• Estado: 🚨 ACTIVA\n` +
                   `• Zona: ${estado.zona}\n` +
                   `• Tiempo restante: ${estado.tiempoRestante} min\n`;
      } else {
        mensaje += "• Estado: ✅ INACTIVA\n";
      }
      
      await client.sendMessage(numero, mensaje);
      return;
    }

    // Si llega aquí, es un comando no reconocido
    await client.sendMessage(
      numero,
      "❌ Comando no reconocido. Comandos disponibles:\n\n" +
      "• /activarFalla - Activar falla masiva\n" +
      "• /desactivarFalla - Desactivar falla masiva\n" +
      "• /estadoFalla - Ver estado actual\n" +
      "• /statsFalla - Ver estadísticas"
    );

  } catch (error) {
    console.error('Error procesando comando de falla:', error);
    await client.sendMessage(
      numero,
      "❌ Error procesando el comando. Intenta nuevamente."
    );
    adminState[numero] = { step: 'main' };
  }
}

// Función para procesar respuestas del admin en flujo interactivo
async function procesarRespuestaAdmin(numero, respuesta, client) {
  try {
    const estado = adminState[numero];

    if (estado.step === 'seleccionando_zona') {
      if (OPCIONES_ZONA[respuesta]) {
        adminState[numero] = { 
          step: 'seleccionando_tipo_zona', 
          zona: OPCIONES_ZONA[respuesta] 
        };
        await client.sendMessage(
          numero,
          `✅ Zona ${OPCIONES_ZONA[respuesta]} seleccionada.\n\n` +
          "Selecciona el tipo de zona:\n\n" +
          "1: Urbana\n" +
          "2: Rural\n\n" +
          "Responde con el número:"
        );
      } else {
        await client.sendMessage(
          numero,
          "❌ Opción inválida. Por favor, selecciona una zona del 1 al 8:"
        );
      }
      return;
    }

    if (estado.step === 'seleccionando_tipo_zona') {
      if (TIPOS_ZONA[respuesta]) {
        adminState[numero] = { 
          step: 'seleccionando_tiempo', 
          zona: estado.zona,
          tipo: TIPOS_ZONA[respuesta]
        };
        await client.sendMessage(
          numero,
          `✅ ${estado.zona} Zona ${TIPOS_ZONA[respuesta]} seleccionada.\n\n` +
          "¿Por cuánto tiempo activar la falla masiva?\n\n" +
          "Ejemplos:\n" +
          "• 30m (30 minutos)\n" +
          "• 1h (1 hora)\n" +
          "• 2h (2 horas)\n" +
          "• 4h (4 horas)\n\n" +
          "Responde con el tiempo (ej: 1h):"
        );
      } else {
        await client.sendMessage(
          numero,
          "❌ Opción inválida. Por favor, selecciona:\n\n1: Urbana\n2: Rural"
        );
      }
      return;
    }

    if (estado.step === 'seleccionando_tiempo') {
      const ms = convertirDuracion(respuesta);
      const nombreZona = `${estado.zona} Zona ${estado.tipo}`;

      // Si ya había un timeout corriendo, limpiarlo
      if (fallaMasiva.timeout) clearTimeout(fallaMasiva.timeout);

      fallaMasiva = {
        activa: true,
        zona: nombreZona,
        expiraEn: Date.now() + ms,
        timeout: setTimeout(() => {
          fallaMasiva = { activa: false, zona: null, expiraEn: null, timeout: null };
          notificarAdmins(client, "✅ Falla masiva desactivada automáticamente.");
        }, ms)
      };

      await notificarAdmins(
        client,
        `🚨 Falla masiva activada en:\n*${nombreZona}*\nDuración: ${respuesta}`
      );

      await client.sendMessage(
        numero,
        `✅ Falla masiva activada correctamente:\n\n` +
        `Zona: ${nombreZona}\n` +
        `Duración: ${respuesta}\n\n` +
        `La falla se desactivará automáticamente.`
      );

      // Resetear estado del admin
      adminState[numero] = { step: 'main' };
      return;
    }

  } catch (error) {
    console.error('Error procesando respuesta de admin:', error);
    await client.sendMessage(
      numero,
      "❌ Error procesando tu respuesta. Intenta nuevamente."
    );
    adminState[numero] = { step: 'main' };
  }
}

// ======================
// Manejo de tickets - MODIFICADO
// ======================
// controladorMasivo.js - modificar la función manejarIntentoTicket

// ======================
// Manejo de tickets - BLOQUEO POR ZONA ESPECÍFICA CORREGIDO
// ======================
async function manejarIntentoTicket(client, numero, userState = null) {
  if (!fallaMasiva.activa) {
    return false; // no hay falla masiva
  }

  // Si no hay userState, no podemos verificar el paso actual
  if (!userState || !userState[numero]) {
    return false;
  }

  const userStep = userState[numero].step;
  const userData = userState[numero].data;
  
  console.log('🔍 DEBUG manejarIntentoTicket:', {
    userStep,
    userDataZona: userData.zona,
    fallaMasivaZona: fallaMasiva.zona
  });

  // Solo bloquear en pasos específicos donde ya se conoce la zona completa
  const pasosConZona = [
    'soporte_tecnico_tipo_zona', 
    'soporte_tecnico_problema'
  ];

  if (pasosConZona.includes(userStep)) {
    let zonaUsuario = userData.zona;
    
    // Si está en el paso de seleccionar tipo de zona, construir la zona completa
    if (userStep === 'soporte_tecnico_tipo_zona' && userData.zona) {
      // En este punto, userData.zona es solo la base (ej: "Ataco")
      // Necesitamos esperar a que el usuario seleccione urbana/rural
      return false; // No bloquear todavía
    }
    
    // Si ya tiene zona completa (después de seleccionar urbana/rural)
    if (userStep === 'soporte_tecnico_problema' && userData.zona) {
      zonaUsuario = userData.zona; // Ejemplo: "Ataco Zona Urbana"
      
      // COMPARACIÓN EXACTA - esto es lo que estaba mal
      if (zonaUsuario === fallaMasiva.zona) {
        console.log('🚨 BLOQUEANDO TICKET - Zona con falla masiva:', {
          zonaUsuario,
          fallaMasivaZona: fallaMasiva.zona
        });
        
        await client
          .sendMessage(numero, getMensajeFallaMasiva(fallaMasiva.zona))
          .catch(err => console.error(`Error notificando a ${numero}:`, err));
        
        // Resetear estado del usuario
        userState[numero] = { step: 'main_menu', data: {} };
        return true;
      }
    }
  }

  return false; // permitir otros flujos y otras zonas
}

// ======================
// Notificaciones
// ======================
async function notificarAdmins(client, mensaje) {
  for (const admin of adminNumbers) {
    await client.sendMessage(admin, mensaje).catch(err =>
      console.error(`Error notificando a admin ${admin}:`, err)
    );
  }
}

// ======================
// Estado actual
// ======================
function getEstadoFalla() {
  return {
    activa: fallaMasiva.activa,
    zona: fallaMasiva.zona,
    expiraEn: fallaMasiva.expiraEn,
    tiempoRestante: fallaMasiva.activa
      ? Math.max(0, Math.ceil((fallaMasiva.expiraEn - Date.now()) / 60000))
      : 0
  };
}

// Función para verificar si un número está en flujo de admin
function estaEnFlujoAdmin(numero) {
  return adminState[numero] && adminState[numero].step !== 'main';
}

// ======================
// Exportar funciones
// ======================
module.exports = {
  procesarComandoFalla,
  manejarIntentoTicket,
  getEstadoFalla,
  fallaMasiva,
  OPCIONES_ZONA,
  TIPOS_ZONA,
  estaEnFlujoAdmin,
  esAdmin
};